'use strict';

/**
 * Серверная логика мини-игры «Клик-дуэль».
 * На общем поле появляется мишень. Кто первым попал по ней — получает очко.
 * Первый, набравший WIN_SCORE очков, побеждает. Если время вышло — побеждает
 * игрок с наибольшим числом очков (при равенстве фиксируется ничья).
 */

const ARENA_WIDTH = 1000;
const ARENA_HEIGHT = 600;
const TARGET_RADIUS = 58;
const WIN_SCORE = 7;
const ROUND_TIME = 60; // секунд
const COUNTDOWN = 3;
const MISS_COOLDOWN = 0.35; // пауза после промаха, чтобы нельзя было спамить
const TARGET_MARGIN = TARGET_RADIUS + 42;
const MIN_TARGET_DISTANCE = 170;

function createGame(players) {
  const participants = new Map();
  for (const player of players) {
    participants.set(player.id, {
      id: player.id,
      name: player.name,
      color: player.color,
      score: 0,
      cooldown: 0,
    });
  }

  let phase = 'countdown';
  let countdown = COUNTDOWN;
  let time = 0;
  let timeLeft = ROUND_TIME;
  let target = null;
  let targetSeq = 0;
  let finished = false;
  let finishReason = null;
  let winnerId = null;
  let lastEvent = null;
  let eventSeq = 0;

  function spawnTarget() {
    let x = ARENA_WIDTH / 2;
    let y = ARENA_HEIGHT / 2;

    // Стараемся не ставить новую мишень слишком близко к предыдущей.
    for (let attempt = 0; attempt < 30; attempt += 1) {
      x = TARGET_MARGIN + Math.random() * (ARENA_WIDTH - TARGET_MARGIN * 2);
      y = TARGET_MARGIN + Math.random() * (ARENA_HEIGHT - TARGET_MARGIN * 2);
      if (!target || Math.hypot(x - target.x, y - target.y) >= MIN_TARGET_DISTANCE) break;
    }

    target = {
      id: (targetSeq += 1),
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      r: TARGET_RADIUS,
    };
  }

  spawnTarget();

  function finish(reason, winner = null) {
    if (finished) return;
    finished = true;
    finishReason = reason;
    phase = 'finished';

    if (reason === 'time') {
      const list = [...participants.values()];
      if (list.length === 0) {
        winnerId = null;
        return;
      }
      const topScore = Math.max(...list.map((player) => player.score));
      const leaders = list.filter((player) => player.score === topScore);
      winnerId = leaders.length === 1 ? leaders[0].id : null;
    } else {
      winnerId = winner;
    }
  }

  function tick(dt) {
    if (finished) return;

    if (phase === 'countdown') {
      countdown -= dt;
      if (countdown <= 0) {
        countdown = 0;
        phase = 'playing';
      }
      return;
    }

    time += dt;
    timeLeft = Math.max(0, timeLeft - dt);

    for (const player of participants.values()) {
      if (player.cooldown > 0) {
        player.cooldown = Math.max(0, player.cooldown - dt);
      }
    }

    if (timeLeft <= 0) finish('time');
  }

  function input(playerId, payload) {
    if (finished || phase !== 'playing' || typeof payload !== 'object' || payload === null) return;

    const player = participants.get(playerId);
    if (!player || player.cooldown > 0 || !target) return;

    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < 0 || x > ARENA_WIDTH || y < 0 || y > ARENA_HEIGHT) return;

    const hitX = target.x;
    const hitY = target.y;
    const isHit = Math.hypot(x - hitX, y - hitY) <= target.r;

    if (isHit) {
      player.score += 1;
      lastEvent = {
        seq: (eventSeq += 1),
        type: 'hit',
        playerId: player.id,
        name: player.name,
        x: hitX,
        y: hitY,
        time,
      };

      if (player.score >= WIN_SCORE) {
        finish('score', player.id);
      } else {
        spawnTarget();
      }
    } else {
      player.cooldown = MISS_COOLDOWN;
      lastEvent = {
        seq: (eventSeq += 1),
        type: 'miss',
        playerId: player.id,
        name: player.name,
        x,
        y,
        time,
      };
    }
  }

  function removePlayer(playerId) {
    if (!participants.has(playerId)) return;
    participants.delete(playerId);

    if (finished) return;

    if (participants.size === 0) {
      finish('empty', null);
      return;
    }

    if (participants.size === 1) {
      const only = participants.values().next().value;
      finish('opponent_left', only.id);
    }
  }

  function getState() {
    return {
      gameId: 'clickduel',
      phase,
      countdown: Math.max(0, countdown),
      time,
      timeLeft,
      winScore: WIN_SCORE,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      target: target ? { ...target } : null,
      winnerId,
      finishReason,
      lastEvent: lastEvent ? { ...lastEvent } : null,
      players: [...participants.values()].map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        score: player.score,
        cooldown: player.cooldown,
      })),
    };
  }

  function getResults() {
    const sorted = [...participants.values()].sort((a, b) => b.score - a.score);

    let previousScore = null;
    let previousPlace = 0;

    return sorted.map((player, index) => {
      const place = previousScore !== null && player.score === previousScore ? previousPlace : index + 1;
      previousScore = player.score;
      previousPlace = place;

      let value = `${player.score} очк.`;
      let detail;

      if (player.id === winnerId && finishReason === 'opponent_left') {
        value = 'Победа';
        detail = 'Соперник вышел';
      } else if (finishReason === 'time') {
        detail = 'Время вышло';
      } else {
        detail = `до ${WIN_SCORE} очков`;
      }

      return {
        playerId: player.id,
        name: player.name,
        color: player.color,
        place,
        value,
        detail,
        winner: player.id === winnerId,
      };
    });
  }

  return {
    id: 'clickduel',
    tick,
    input,
    removePlayer,
    getState,
    getResults,
    get finished() {
      return finished;
    },
    get finishReason() {
      return finishReason;
    },
    get winnerId() {
      return winnerId;
    },
  };
}

module.exports = {
  id: 'clickduel',
  title: 'Клик-дуэль',
  createGame,
  ARENA_WIDTH,
  ARENA_HEIGHT,
  TARGET_RADIUS,
  WIN_SCORE,
  ROUND_TIME,
  COUNTDOWN,
};
