'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: createClient } = require('socket.io-client');

const { createServer, SOCKET_PATH } = require('../local-server');

async function setup(t) {
  const instance = createServer();
  await new Promise((resolve, reject) => {
    instance.httpServer.once('error', reject);
    instance.httpServer.listen(0, '127.0.0.1', resolve);
  });

  const port = instance.httpServer.address().port;
  const sockets = [];

  t.after(async () => {
    for (const socket of sockets) {
      if (socket.connected) socket.disconnect();
    }
    await instance.close();
  });

  async function connect() {
    const socket = createClient(`http://127.0.0.1:${port}`, {
      path: SOCKET_PATH,
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Не удалось подключиться к тестовому серверу')), 3000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      socket.once('connect_error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    return socket;
  }

  return { instance, port, connect };
}

function emitAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Нет ответа на ${event}`)), 3000);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

function waitFor(socket, event, predicate = () => true, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Не дождались события ${event}`));
    }, timeout);

    function handler(data) {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    }

    socket.on(event, handler);
  });
}

test('Полный цикл Клик-дуэли, возврат в лобби и смена создателя', async (t) => {
  const { instance, connect } = await setup(t);
  const host = await connect();
  const guest = await connect();
  const extra = await connect();

  // Создание лобби.
  const created = await emitAck(host, 'lobby:create', { name: 'Хозяин' });
  assert.equal(created.ok, true);
  assert.match(created.lobby.code, /^[A-Z0-9]{5}$/);
  assert.equal(created.lobby.players.length, 1);
  assert.equal(created.lobby.hostId, host.id);
  const code = created.lobby.code;

  // Неверный код.
  const wrongCode = await emitAck(guest, 'lobby:join', { name: 'Гость', code: 'ZZZZZ' });
  assert.equal(wrongCode.ok, false);

  // Вход второго игрока.
  const joined = await emitAck(guest, 'lobby:join', { name: 'Гость', code });
  assert.equal(joined.ok, true);
  assert.equal(joined.lobby.players.length, 2);

  // Дубликат имени.
  const duplicate = await emitAck(extra, 'lobby:join', { name: 'гость', code });
  assert.equal(duplicate.ok, false);

  // Выбор игры только создателем.
  const guestSelect = await emitAck(guest, 'lobby:selectGame', { gameId: 'clickduel' });
  assert.equal(guestSelect.ok, false);

  const selectUpdate = waitFor(host, 'lobby:update', (lobby) => lobby.gameId === 'clickduel');
  const selected = await emitAck(host, 'lobby:selectGame', { gameId: 'clickduel' });
  assert.equal(selected.ok, true);
  await selectUpdate;

  // Старт без готовности невозможен.
  const earlyStart = await emitAck(host, 'lobby:start', {});
  assert.equal(earlyStart.ok, false);

  // Готовность обоих игроков.
  assert.equal((await emitAck(host, 'lobby:ready', { ready: true })).ok, true);
  const readyUpdate = waitFor(host, 'lobby:update', (lobby) => lobby.canStart === true);
  assert.equal((await emitAck(guest, 'lobby:ready', { ready: true })).ok, true);
  const readyLobby = await readyUpdate;
  assert.equal(readyLobby.allReady, true);

  // Старт.
  const startPromise = waitFor(host, 'game:start');
  const started = await emitAck(host, 'lobby:start', {});
  assert.equal(started.ok, true);
  const gameStart = await startPromise;
  assert.equal(gameStart.gameId, 'clickduel');
  assert.equal(gameStart.state.phase, 'countdown');

  // Ждём начало раунда и получаем актуальное состояние.
  let latest = gameStart.state;
  host.on('game:state', (state) => {
    latest = state;
  });
  await waitFor(host, 'game:state', (state) => state.phase === 'playing', 6000);

  // Семь точных кликов подряд.
  for (let hit = 1; hit <= 7; hit += 1) {
    const target = latest.target;
    assert.ok(target, 'На поле должна быть мишень');

    if (hit < 7) {
      const scorePromise = waitFor(
        host,
        'game:state',
        (state) => state.players.find((player) => player.id === host.id).score === hit,
      );
      host.emit('game:input', { x: target.x, y: target.y });
      latest = await scorePromise;
    } else {
      const hostOver = waitFor(host, 'game:over');
      const guestOver = waitFor(guest, 'game:over');
      host.emit('game:input', { x: target.x, y: target.y });
      const [overHost, overGuest] = await Promise.all([hostOver, guestOver]);

      assert.equal(overHost.gameId, 'clickduel');
      assert.equal(overHost.winnerId, host.id);
      assert.equal(overHost.reason, 'score');
      assert.equal(overHost.results[0].playerId, host.id);
      assert.equal(overHost.results[0].value, '7 очк.');
      assert.equal(overGuest.winnerId, host.id);
    }
  }

  // Возврат в то же лобби любым игроком.
  const returnUpdate = waitFor(guest, 'lobby:update', (lobby) => lobby.phase === 'lobby');
  const returned = await emitAck(host, 'lobby:returnToLobby', {});
  assert.equal(returned.ok, true);
  const lobbyAfterReturn = await returnUpdate;
  assert.equal(lobbyAfterReturn.code, code);
  assert.equal(lobbyAfterReturn.gameId, 'clickduel');
  assert.equal(lobbyAfterReturn.players.every((player) => player.ready === false), true);

  // Выход создателя: права переходят гостю, остальные уведомлены.
  const noticePromise = waitFor(guest, 'lobby:notice', (notice) => notice.type === 'leave');
  const hostUpdate = waitFor(guest, 'lobby:update', (lobby) => lobby.hostId === guest.id);
  host.disconnect();

  const notice = await noticePromise;
  const migrated = await hostUpdate;
  assert.match(notice.message, /Новый создатель/);
  assert.equal(migrated.players.length, 1);
  assert.equal(migrated.players[0].id, guest.id);
  assert.equal(migrated.players[0].isHost, true);

  // После выхода последнего игрока лобби удаляется из памяти.
  guest.disconnect();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(instance.lobbies.size, 0);
});

test('Гонка: состояние приходит ~30 раз в секунду, ввод ускоряет машину, выход соперника завершает заезд', async (t) => {
  const { connect } = await setup(t);
  const host = await connect();
  const guest = await connect();

  const created = await emitAck(host, 'lobby:create', { name: 'Гонщик 1' });
  assert.equal(created.ok, true);
  const code = created.lobby.code;

  assert.equal((await emitAck(guest, 'lobby:join', { name: 'Гонщик 2', code })).ok, true);
  assert.equal((await emitAck(host, 'lobby:selectGame', { gameId: 'race' })).ok, true);
  assert.equal((await emitAck(host, 'lobby:ready', { ready: true })).ok, true);
  assert.equal((await emitAck(guest, 'lobby:ready', { ready: true })).ok, true);

  const startPromise = waitFor(host, 'game:start');
  assert.equal((await emitAck(host, 'lobby:start', {})).ok, true);
  const gameStart = await startPromise;
  assert.equal(gameStart.gameId, 'race');
  assert.equal(gameStart.state.phase, 'countdown');

  // Ждём старт заезда, затем считаем частоту рассылки состояния в течение секунды.
  await waitFor(host, 'game:state', (state) => state.phase === 'racing', 6000);

  let stateCount = 0;
  const countHandler = () => {
    stateCount += 1;
  };
  host.on('game:state', countHandler);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  host.off('game:state', countHandler);
  assert.ok(stateCount >= 25 && stateCount <= 36, `Ожидали ~30 состояний в секунду, получили ${stateCount}`);

  // Газ ускоряет машину.
  const movedPromise = waitFor(
    host,
    'game:state',
    (state) => {
      const player = state.players.find((item) => item.id === host.id);
      return player && player.progress > 1 && player.speed > 1;
    },
    3000,
  );
  host.emit('game:input', { throttle: true, brake: false, nitro: true });
  const moved = await movedPromise;
  assert.ok(moved.players.find((item) => item.id === host.id).progress > 1);

  // Соперник выходит — оставшийся побеждает.
  const overPromise = waitFor(host, 'game:over', () => true, 3000);
  guest.disconnect();
  const over = await overPromise;
  assert.equal(over.gameId, 'race');
  assert.equal(over.reason, 'opponent_left');
  assert.equal(over.winnerId, host.id);
  assert.equal(over.results[0].value, 'Победа');
});
