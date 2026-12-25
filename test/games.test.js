'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const race = require('../src/games/race');
const clickDuel = require('../src/games/clickduel');

const PLAYERS = [
  { id: 'a', name: 'Аня', color: '#b8ff3d' },
  { id: 'b', name: 'Боря', color: '#4dd8ff' },
];

function advanceUntil(game, predicate, maxTicks = 5000) {
  for (let i = 0; i < maxTicks; i += 1) {
    if (predicate(game.getState())) return true;
    game.tick(1 / 30);
  }
  return predicate(game.getState());
}

test('Гонка: обратный отсчёт, ускорение, финиш и результаты', () => {
  const game = race.createGame(PLAYERS);

  assert.equal(game.getState().phase, 'countdown');
  assert.equal(advanceUntil(game, (state) => state.phase === 'racing'), true);

  game.input('a', { throttle: true, brake: false, nitro: true });
  game.input('b', { throttle: true, brake: false, nitro: false });

  game.tick(1 / 30);
  const afterTick = game.getState();
  assert.ok(afterTick.players.find((player) => player.id === 'a').progress > 0);
  assert.ok(afterTick.players.find((player) => player.id === 'a').speed > 0);

  assert.equal(advanceUntil(game, () => game.finished, 3000), true);
  assert.equal(game.finishReason, 'finish');
  assert.equal(game.winnerId, 'a');

  const results = game.getResults();
  assert.equal(results.length, 2);
  assert.equal(results[0].playerId, 'a');
  assert.equal(results[0].place, 1);
  assert.equal(results[0].winner, true);
  assert.match(results[0].value, /с$/);
  assert.equal(results[1].playerId, 'b');
  assert.equal(results[1].winner, false);
});

test('Гонка: если соперник вышел, оставшийся побеждает', () => {
  const game = race.createGame(PLAYERS);
  game.removePlayer('b');

  assert.equal(game.finished, true);
  assert.equal(game.finishReason, 'opponent_left');
  assert.equal(game.winnerId, 'a');

  const results = game.getResults();
  assert.equal(results.length, 1);
  assert.equal(results[0].value, 'Победа');
  assert.equal(results[0].detail, 'Соперник вышел');
});

test('Клик-дуэль: семь попаданий подряд приносят победу', () => {
  const game = clickDuel.createGame(PLAYERS);
  assert.equal(advanceUntil(game, (state) => state.phase === 'playing'), true);

  for (let hit = 1; hit <= clickDuel.WIN_SCORE; hit += 1) {
    const target = game.getState().target;
    game.input('a', { x: target.x, y: target.y });

    const score = game.getState().players.find((player) => player.id === 'a').score;
    assert.equal(score, hit);
  }

  assert.equal(game.finished, true);
  assert.equal(game.finishReason, 'score');
  assert.equal(game.winnerId, 'a');

  const results = game.getResults();
  assert.equal(results[0].playerId, 'a');
  assert.equal(results[0].place, 1);
  assert.equal(results[0].winner, true);
  assert.equal(results[0].value, '7 очк.');
});

test('Клик-дуэль: промах даёт короткую паузу, а мишень остаётся на месте', () => {
  const game = clickDuel.createGame(PLAYERS);
  assert.equal(advanceUntil(game, (state) => state.phase === 'playing'), true);

  const targetBefore = game.getState().target;
  game.input('a', { x: 0, y: 0 });

  let state = game.getState();
  assert.equal(state.players.find((player) => player.id === 'a').score, 0);
  assert.ok(state.players.find((player) => player.id === 'a').cooldown > 0);
  assert.deepEqual(state.target, targetBefore);
  assert.equal(state.lastEvent.type, 'miss');

  // Клик во время паузы игнорируется.
  game.input('a', { x: targetBefore.x, y: targetBefore.y });
  assert.equal(game.getState().players.find((player) => player.id === 'a').score, 0);

  // После паузы попадание засчитывается.
  game.tick(0.4);
  game.input('a', { x: targetBefore.x, y: targetBefore.y });
  state = game.getState();
  assert.equal(state.players.find((player) => player.id === 'a').score, 1);
  assert.notEqual(state.target.id, targetBefore.id);
});

test('Клик-дуэль: по времени при равенстве очков фиксируется ничья', () => {
  const game = clickDuel.createGame(PLAYERS);
  assert.equal(advanceUntil(game, (state) => state.phase === 'playing'), true);

  game.tick(clickDuel.ROUND_TIME + 0.1);

  assert.equal(game.finished, true);
  assert.equal(game.finishReason, 'time');
  assert.equal(game.winnerId, null);

  const results = game.getResults();
  assert.equal(results.length, 2);
  assert.equal(results[0].place, 1);
  assert.equal(results[1].place, 1);
  assert.equal(results.every((item) => item.winner === false), true);
});

test('Клик-дуэль: если соперник вышел, оставшийся побеждает', () => {
  const game = clickDuel.createGame(PLAYERS);
  game.removePlayer('b');

  assert.equal(game.finished, true);
  assert.equal(game.finishReason, 'opponent_left');
  assert.equal(game.winnerId, 'a');
  assert.equal(game.getResults()[0].value, 'Победа');
});
