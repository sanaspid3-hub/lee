'use strict';

/**
 * Серверная логика мини-игры «Гонка».
 * Сервер — единственный источник истины: клиенты присылают только газ/тормоз/нитро,
 * а сервер 30 раз в секунду считает физику и рассылает состояние.
 */

const DISTANCE = 800; // длина трассы в метрах
const COUNTDOWN = 3; // секунды обратного отсчёта

// Скорости храним в м/с, на клиенте показываем в км/ч.
const MAX_SPEED = 280 / 3.6; // 280 км/ч
const NITRO_MAX_SPEED = 380 / 3.6; // 380 км/ч с нитро
const ACCEL = 42; // ускорение, м/с²
const NITRO_ACCEL = 30; // дополнительное ускорение от нитро
const BRAKE = 75; // замедление при торможении
const DRAG = 0.35; // сопротивление среды
const NITRO_DRAIN = 30; // расход нитро в секунду
const NITRO_REGEN = 10; // восстановление нитро в секунду

function createGame(players) {
  const cars = players.map((player) => ({
    id: player.id,
    name: player.name,
    color: player.color,
    progress: 0, // пройденная дистанция, м
    speed: 0, // скорость, м/с
    nitro: 100, // запас нитро, 0..100
    throttle: false,
    brake: false,
    nitroOn: false,
    finished: false,
    finishTime: null,
    place: null,
  }));

  let phase = 'countdown';
  let countdown = COUNTDOWN;
  let time = 0;
  let finished = false;
  let finishReason = null;
  let winnerId = null;

  function tick(dt) {
    if (finished) return;

    // Обратный отсчёт: машины стоят, ввод можно держать зажатым.
    if (phase === 'countdown') {
      countdown -= dt;
      if (countdown <= 0) {
        countdown = 0;
        phase = 'racing';
      }
      return;
    }

    time += dt;

    for (const car of cars) {
      if (car.finished) continue;

      const throttle = car.throttle ? 1 : 0;
      const brake = car.brake ? 1 : 0;
      const useNitro = car.nitroOn && throttle === 1 && car.nitro > 0;

      if (useNitro) {
        car.nitro = Math.max(0, car.nitro - NITRO_DRAIN * dt);
      } else {
        car.nitro = Math.min(100, car.nitro + NITRO_REGEN * dt);
      }

      const acceleration = throttle * ACCEL + (useNitro ? NITRO_ACCEL : 0) - brake * BRAKE;
      car.speed += acceleration * dt;
      car.speed -= car.speed * DRAG * dt;

      const maxSpeed = useNitro ? NITRO_MAX_SPEED : MAX_SPEED;
      if (car.speed > maxSpeed) car.speed = maxSpeed;
      if (car.speed < 0) car.speed = 0;

      car.progress += car.speed * dt;

      // Первый, кто пересёк финиш, сразу завершает заезд.
      if (car.progress >= DISTANCE) {
        car.progress = DISTANCE;
        car.finished = true;
        car.finishTime = time;
        car.place = 1;
        car.speed = 0;
        finished = true;
        finishReason = 'finish';
        winnerId = car.id;
        phase = 'finished';
        break;
      }
    }
  }

  function input(playerId, payload) {
    if (finished || typeof payload !== 'object' || payload === null) return;
    const car = cars.find((item) => item.id === playerId);
    if (!car) return;

    if (typeof payload.throttle === 'boolean') car.throttle = payload.throttle;
    if (typeof payload.brake === 'boolean') car.brake = payload.brake;
    if (typeof payload.nitro === 'boolean') car.nitroOn = payload.nitro;
  }

  function removePlayer(playerId) {
    const index = cars.findIndex((item) => item.id === playerId);
    if (index === -1) return;
    cars.splice(index, 1);

    if (finished) return;

    if (cars.length === 0) {
      finished = true;
      finishReason = 'empty';
      winnerId = null;
      phase = 'finished';
      return;
    }

    // Если остался один игрок — он побеждает без продолжения заезда.
    if (cars.length === 1) {
      const only = cars[0];
      only.place = 1;
      finished = true;
      finishReason = 'opponent_left';
      winnerId = only.id;
      phase = 'finished';
    }
  }

  function getState() {
    return {
      gameId: 'race',
      phase,
      countdown: Math.max(0, countdown),
      time,
      distance: DISTANCE,
      winnerId,
      finishReason,
      players: cars.map((car) => ({
        id: car.id,
        name: car.name,
        color: car.color,
        progress: car.progress,
        speed: car.speed,
        nitro: car.nitro,
        finished: car.finished,
        finishTime: car.finishTime,
        place: car.place,
      })),
    };
  }

  function getResults() {
    const sorted = [...cars].sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });

    return sorted.map((car, index) => {
      let value;
      let detail;

      if (car.id === winnerId && finishReason === 'opponent_left') {
        value = 'Победа';
        detail = 'Соперник вышел';
      } else if (car.finished) {
        value = `${car.finishTime.toFixed(2)} с`;
        detail = 'Финиш';
      } else {
        value = `${Math.round(car.progress)} м`;
        detail = `из ${DISTANCE} м`;
      }

      return {
        playerId: car.id,
        name: car.name,
        color: car.color,
        place: index + 1,
        value,
        detail,
        winner: car.id === winnerId,
      };
    });
  }

  return {
    id: 'race',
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
  id: 'race',
  title: 'Гонка',
  createGame,
  DISTANCE,
  COUNTDOWN,
};
