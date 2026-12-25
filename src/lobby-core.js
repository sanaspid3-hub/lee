'use strict';

/**
 * Ядро игрового сервера: лобби в Map, события Socket.IO и игровой цикл 30 Гц.
 * Не зависит от Express и от способа запуска — используется и локальным сервером
 * (local-server.js), и serverless-функцией Vercel (api/socket-io.mjs).
 */

const crypto = require('crypto');
const { performance } = require('node:perf_hooks');
const { Server } = require('socket.io');

const raceGame = require('./games/race');
const clickDuelGame = require('./games/clickduel');

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const NAME_MAX = 16;
const CODE_LENGTH = 5;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без похожих 0/O, 1/I

const COLORS = [
  '#b8ff3d',
  '#4dd8ff',
  '#ff6b6b',
  '#ffc857',
  '#c084fc',
  '#3ddc97',
  '#ff7ad9',
  '#ffe14d',
];

const GAMES = {
  race: raceGame,
  clickduel: clickDuelGame,
};

const TICK_DT = 1 / 30; // шаг игровой логики: 30 тиков в секунду
const TICK_INTERVAL_MS = 8; // частота проверки планировщика (на Windows таймеры грубее)

/** Приводит имя к безопасному виду. Возвращает null, если имя не подходит. */
function normalizeName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (name.length < 1 || name.length > NAME_MAX) return null;
  return name;
}

/** Нормализует код лобби: 5 латинских букв или цифр в верхнем регистре. */
function normalizeCode(raw) {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z0-9]{5}$/.test(code) ? code : null;
}

/** Генерирует уникальный код, которого ещё нет в Map лобби. */
function generateCode(lobbies) {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i += 1) {
      code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    }
    if (!lobbies.has(code)) return code;
  }
  throw new Error('Не удалось сгенерировать уникальный код лобби');
}

/** Берёт первый свободный цвет из палитры. */
function pickColor(lobby) {
  const used = new Set([...lobby.players.values()].map((player) => player.color));
  return COLORS.find((color) => !used.has(color)) || COLORS[lobby.players.size % COLORS.length];
}

/** Снимок лобби, который безопасно отправлять всем клиентам. */
function lobbySnapshot(lobby) {
  const players = [...lobby.players.values()].map((player) => ({
    id: player.id,
    name: player.name,
    color: player.color,
    ready: player.ready,
    isHost: player.id === lobby.hostId,
  }));

  const allReady = players.length > 0 && players.every((player) => player.ready);

  return {
    code: lobby.code,
    hostId: lobby.hostId,
    gameId: lobby.gameId,
    phase: lobby.phase,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    players,
    allReady,
    canStart: players.length >= MIN_PLAYERS && allReady && Boolean(lobby.gameId),
  };
}

/** Поддерживает и emit(event, data, ack), и emit(event, ack). */
function normalizeArgs(payload, callback) {
  if (typeof payload === 'function') return [{}, payload];
  return [payload && typeof payload === 'object' ? payload : {}, callback];
}

/**
 * Подключает Socket.IO и всю игровую логику к готовому HTTP-серверу.
 * options.path — путь Socket.IO (локально и на Vercel он разный, см. точки входа).
 * options.serveClient — отдавать ли браузерный клиент Socket.IO (у нас он лежит в public/vendor).
 */
function attachLobbyServer(httpServer, options = {}) {
  const io = new Server(httpServer, {
    path: options.path || '/socket.io',
    serveClient: options.serveClient === true,
    pingInterval: 10000,
    pingTimeout: 5000,
    maxHttpBufferSize: 1e5,
  });

  /** @type {Map<string, object>} */
  const lobbies = new Map();

  function getLobbyForSocket(socket) {
    const code = socket.data.lobbyCode;
    if (!code) return null;
    const lobby = lobbies.get(code);
    if (!lobby || !lobby.players.has(socket.id)) return null;
    return lobby;
  }

  function stopGameLoop(lobby) {
    if (lobby.timer) {
      clearInterval(lobby.timer);
      lobby.timer = null;
    }
  }

  function stopAllGameLoops() {
    for (const lobby of lobbies.values()) stopGameLoop(lobby);
  }

  function finishGame(lobby) {
    if (lobby.phase !== 'playing' || !lobby.game) return;

    stopGameLoop(lobby);
    lobby.phase = 'results';

    const game = lobby.game;
    const payload = {
      gameId: lobby.gameId,
      winnerId: game.winnerId,
      results: game.getResults(),
      reason: game.finishReason,
      state: game.getState(),
    };

    io.to(lobby.code).emit('game:over', payload);
    io.to(lobby.code).emit('lobby:update', lobbySnapshot(lobby));
  }

  function startGameLoop(lobby) {
    stopGameLoop(lobby);

    // Планировщик с накоплением времени: даже если системный таймер на Windows
    // срабатывает грубее, игровая логика и рассылка идут ровно 30 раз в секунду.
    lobby.lastTickAt = performance.now();
    lobby.accumulator = 0;

    lobby.timer = setInterval(() => {
      if (lobby.phase !== 'playing' || !lobby.game) {
        stopGameLoop(lobby);
        return;
      }

      const now = performance.now();
      const elapsed = Math.min(0.25, Math.max(0, (now - lobby.lastTickAt) / 1000));
      lobby.lastTickAt = now;
      lobby.accumulator += elapsed;

      let ticked = false;
      while (lobby.accumulator >= TICK_DT) {
        lobby.accumulator -= TICK_DT;
        lobby.game.tick(TICK_DT);
        ticked = true;
        if (lobby.game.finished) break;
      }

      if (!ticked) return;

      io.to(lobby.code).emit('game:state', lobby.game.getState());

      if (lobby.game.finished) finishGame(lobby);
    }, TICK_INTERVAL_MS);
  }

  /** Убирает игрока из лобби: при выходе, отключении или потере связи. */
  function handleLeave(socket, reason) {
    const code = socket.data.lobbyCode;
    if (!code) return;

    socket.data.lobbyCode = null;
    const lobby = lobbies.get(code);
    if (!lobby) return;

    const player = lobby.players.get(socket.id);
    if (!player) return;

    lobby.players.delete(socket.id);
    if (reason !== 'disconnect') socket.leave(code);

    // Пустое лобби удаляем вместе с таймером игры.
    if (lobby.players.size === 0) {
      stopGameLoop(lobby);
      lobbies.delete(code);
      return;
    }

    // Если ушёл создатель — передаём права первому оставшемуся игроку.
    let hostChanged = false;
    if (lobby.hostId === socket.id) {
      lobby.hostId = lobby.players.keys().next().value;
      hostChanged = true;
    }

    const newHost = lobby.players.get(lobby.hostId);
    const noticeMessage = hostChanged
      ? `Игрок ${player.name} покинул лобби. Новый создатель — ${newHost.name}.`
      : `Игрок ${player.name} покинул лобби.`;

    io.to(code).emit('lobby:notice', { message: noticeMessage, type: 'leave' });

    if (lobby.phase === 'playing' && lobby.game) {
      lobby.game.removePlayer(socket.id);

      if (lobby.game.finished) {
        io.to(code).emit('game:state', lobby.game.getState());
        finishGame(lobby);
      } else {
        io.to(code).emit('lobby:update', lobbySnapshot(lobby));
      }
      return;
    }

    io.to(code).emit('lobby:update', lobbySnapshot(lobby));
  }

  io.on('connection', (socket) => {
    socket.data.lobbyCode = null;

    const reply = (callback, payload) => {
      if (typeof callback === 'function') callback(payload);
    };

    // Создание лобби.
    socket.on('lobby:create', (rawPayload, rawCallback) => {
      const [data, callback] = normalizeArgs(rawPayload, rawCallback);

      if (socket.data.lobbyCode) {
        return reply(callback, { ok: false, error: 'Ты уже находишься в лобби.' });
      }

      const name = normalizeName(data.name);
      if (!name) {
        return reply(callback, { ok: false, error: `Введи имя от 1 до ${NAME_MAX} символов.` });
      }

      let code;
      try {
        code = generateCode(lobbies);
      } catch (error) {
        return reply(callback, { ok: false, error: 'Не удалось создать лобби. Попробуй ещё раз.' });
      }

      const lobby = {
        code,
        hostId: socket.id,
        players: new Map(),
        gameId: null,
        phase: 'lobby',
        game: null,
        timer: null,
        createdAt: Date.now(),
      };

      lobby.players.set(socket.id, {
        id: socket.id,
        name,
        color: COLORS[0],
        ready: false,
        joinedAt: Date.now(),
      });

      lobbies.set(code, lobby);
      socket.data.lobbyCode = code;
      socket.join(code);

      const snapshot = lobbySnapshot(lobby);
      reply(callback, { ok: true, lobby: snapshot });
      io.to(code).emit('lobby:update', snapshot);
    });

    // Вход в лобби по коду.
    socket.on('lobby:join', (rawPayload, rawCallback) => {
      const [data, callback] = normalizeArgs(rawPayload, rawCallback);

      if (socket.data.lobbyCode) {
        return reply(callback, { ok: false, error: 'Ты уже находишься в лобби.' });
      }

      const name = normalizeName(data.name);
      if (!name) {
        return reply(callback, { ok: false, error: `Введи имя от 1 до ${NAME_MAX} символов.` });
      }

      const code = normalizeCode(data.code);
      if (!code) {
        return reply(callback, { ok: false, error: 'Код лобби состоит из 5 букв или цифр.' });
      }

      const lobby = lobbies.get(code);
      if (!lobby) {
        return reply(callback, { ok: false, error: 'Лобби с таким кодом не найдено.' });
      }

      if (lobby.phase !== 'lobby') {
        return reply(callback, { ok: false, error: 'В этом лобби уже идёт игра. Попробуй войти позже.' });
      }

      if (lobby.players.size >= MAX_PLAYERS) {
        return reply(callback, { ok: false, error: `Лобби заполнено: максимум ${MAX_PLAYERS} игроков.` });
      }

      const duplicate = [...lobby.players.values()].some(
        (player) => player.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) {
        return reply(callback, { ok: false, error: 'Игрок с таким именем уже в лобби. Выбери другое имя.' });
      }

      const player = {
        id: socket.id,
        name,
        color: pickColor(lobby),
        ready: false,
        joinedAt: Date.now(),
      };

      lobby.players.set(socket.id, player);
      socket.data.lobbyCode = code;
      socket.join(code);

      const snapshot = lobbySnapshot(lobby);
      reply(callback, { ok: true, lobby: snapshot });
      socket.to(code).emit('lobby:notice', {
        message: `${name} присоединился к лобби.`,
        type: 'join',
      });
      io.to(code).emit('lobby:update', snapshot);
    });

    // Выход из лобби по кнопке.
    socket.on('lobby:leave', (rawPayload, rawCallback) => {
      const [, callback] = normalizeArgs(rawPayload, rawCallback);
      handleLeave(socket, 'leave');
      reply(callback, { ok: true });
    });

    // Готовность игрока.
    socket.on('lobby:ready', (rawPayload, rawCallback) => {
      const [data, callback] = normalizeArgs(rawPayload, rawCallback);
      const lobby = getLobbyForSocket(socket);

      if (!lobby) return reply(callback, { ok: false, error: 'Лобби не найдено.' });
      if (lobby.phase !== 'lobby') {
        return reply(callback, { ok: false, error: 'Сейчас нельзя менять готовность.' });
      }
      if (typeof data.ready !== 'boolean') {
        return reply(callback, { ok: false, error: 'Некорректное значение готовности.' });
      }

      const player = lobby.players.get(socket.id);
      if (!player) return reply(callback, { ok: false, error: 'Игрок не найден в лобби.' });

      player.ready = data.ready;
      reply(callback, { ok: true });
      io.to(lobby.code).emit('lobby:update', lobbySnapshot(lobby));
    });

    // Выбор мини-игры (только создатель).
    socket.on('lobby:selectGame', (rawPayload, rawCallback) => {
      const [data, callback] = normalizeArgs(rawPayload, rawCallback);
      const lobby = getLobbyForSocket(socket);

      if (!lobby) return reply(callback, { ok: false, error: 'Лобби не найдено.' });
      if (lobby.phase !== 'lobby') {
        return reply(callback, { ok: false, error: 'Сейчас нельзя менять игру.' });
      }
      if (lobby.hostId !== socket.id) {
        return reply(callback, { ok: false, error: 'Выбирать игру может только создатель лобби.' });
      }
      if (typeof data.gameId !== 'string' || !GAMES[data.gameId]) {
        return reply(callback, { ok: false, error: 'Неизвестная игра.' });
      }

      lobby.gameId = data.gameId;
      reply(callback, { ok: true });
      io.to(lobby.code).emit('lobby:update', lobbySnapshot(lobby));
      socket.to(lobby.code).emit('lobby:notice', {
        message: `Создатель выбрал игру «${GAMES[lobby.gameId].title}».`,
        type: 'game',
      });
    });

    // Старт игры (только создатель, когда все готовы и игроков >= 2).
    socket.on('lobby:start', (rawPayload, rawCallback) => {
      const [, callback] = normalizeArgs(rawPayload, rawCallback);
      const lobby = getLobbyForSocket(socket);

      if (!lobby) return reply(callback, { ok: false, error: 'Лобби не найдено.' });
      if (lobby.phase !== 'lobby') {
        return reply(callback, { ok: false, error: 'Игра уже запущена.' });
      }
      if (lobby.hostId !== socket.id) {
        return reply(callback, { ok: false, error: 'Запускать игру может только создатель лобби.' });
      }
      if (!lobby.gameId) {
        return reply(callback, { ok: false, error: 'Сначала выбери мини-игру.' });
      }

      const players = [...lobby.players.values()];
      if (players.length < MIN_PLAYERS) {
        return reply(callback, { ok: false, error: `Нужно минимум ${MIN_PLAYERS} игрока.` });
      }
      if (!players.every((player) => player.ready)) {
        return reply(callback, { ok: false, error: 'Не все игроки готовы.' });
      }

      const gameModule = GAMES[lobby.gameId];
      lobby.phase = 'playing';
      lobby.game = gameModule.createGame(
        players.map((player) => ({ id: player.id, name: player.name, color: player.color })),
      );

      reply(callback, { ok: true });
      io.to(lobby.code).emit('game:start', {
        gameId: lobby.gameId,
        state: lobby.game.getState(),
      });
      io.to(lobby.code).emit('lobby:update', lobbySnapshot(lobby));
      startGameLoop(lobby);
    });

    // Возврат всех игроков из результатов в то же лобби.
    socket.on('lobby:returnToLobby', (rawPayload, rawCallback) => {
      const [, callback] = normalizeArgs(rawPayload, rawCallback);
      const lobby = getLobbyForSocket(socket);

      if (!lobby) return reply(callback, { ok: false, error: 'Лобби не найдено.' });
      if (lobby.phase !== 'results') {
        return reply(callback, { ok: false, error: 'Сейчас нельзя вернуться в лобби.' });
      }

      stopGameLoop(lobby);
      lobby.phase = 'lobby';
      lobby.game = null;
      for (const player of lobby.players.values()) player.ready = false;

      reply(callback, { ok: true });
      io.to(lobby.code).emit('lobby:update', lobbySnapshot(lobby));
      io.to(lobby.code).emit('lobby:notice', {
        message: 'Все вернулись в лобби. Можно выбрать игру и начать новый раунд.',
        type: 'info',
      });
    });

    // Ввод во время игры: сервер сам проверяет и применяет его.
    socket.on('game:input', (payload) => {
      const lobby = getLobbyForSocket(socket);
      if (!lobby || lobby.phase !== 'playing' || !lobby.game) return;
      lobby.game.input(socket.id, payload);
    });

    socket.on('disconnect', () => {
      handleLeave(socket, 'disconnect');
    });
  });

  return { io, lobbies, stopAllGameLoops };
}

module.exports = {
  attachLobbyServer,
  normalizeName,
  normalizeCode,
};
