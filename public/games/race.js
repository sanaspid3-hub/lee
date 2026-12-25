/* Клиентская отрисовка и управление для мини-игры «Гонка». */
(function () {
  'use strict';

  const W = 1000;
  const H = 600;
  const TRACK_LEFT = 64;
  const TRACK_RIGHT = 936;
  const TRACK_TOP = 58;
  const TRACK_BOTTOM = 542;
  const START_X = TRACK_LEFT + 34;
  const FINISH_X = TRACK_RIGHT - 34;
  const CAR_START_X = START_X + 42;
  const CAR_FINISH_X = FINISH_X;
  const NITRO_SPEED_THRESHOLD = 280 / 3.6 + 0.8;

  function roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function drawCar(ctx, x, y, w, h, color, speed, nitroActive) {
    const halfW = w / 2;
    const halfH = h / 2;

    // Скоростные линии позади машины.
    if (speed > 55) {
      const alpha = clamp((speed - 55) / 70, 0, 0.55);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i += 1) {
        const offsetY = -halfH * 0.65 + (i * halfH * 1.3) / 3;
        const len = 16 + i * 7 + (speed - 55) * 0.35;
        ctx.beginPath();
        ctx.moveTo(x - halfW - 8 - i * 3, y + offsetY);
        ctx.lineTo(x - halfW - 8 - len, y + offsetY);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Пламя нитро.
    if (nitroActive) {
      ctx.save();
      const flame = 18 + Math.sin(performance.now() / 45) * 5;
      const gradient = ctx.createLinearGradient(x - halfW - flame, 0, x - halfW, 0);
      gradient.addColorStop(0, 'rgba(77, 216, 255, 0)');
      gradient.addColorStop(0.45, 'rgba(255, 200, 87, 0.85)');
      gradient.addColorStop(1, 'rgba(255, 107, 107, 0.95)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x - halfW + 2, y - halfH * 0.38);
      ctx.lineTo(x - halfW - flame, y);
      ctx.lineTo(x - halfW + 2, y + halfH * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Тень.
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    roundRect(ctx, x - halfW + 4, y - halfH + 7, w, h, Math.min(10, h * 0.35));
    ctx.fill();
    ctx.restore();

    // Колёса.
    ctx.fillStyle = '#05070b';
    const wheelW = w * 0.2;
    const wheelH = Math.max(4, h * 0.2);
    roundRect(ctx, x - halfW + w * 0.12, y - halfH - wheelH * 0.35, wheelW, wheelH, 3);
    ctx.fill();
    roundRect(ctx, x + halfW - w * 0.12 - wheelW, y - halfH - wheelH * 0.35, wheelW, wheelH, 3);
    ctx.fill();
    roundRect(ctx, x - halfW + w * 0.12, y + halfH - wheelH * 0.65, wheelW, wheelH, 3);
    ctx.fill();
    roundRect(ctx, x + halfW - w * 0.12 - wheelW, y + halfH - wheelH * 0.65, wheelW, wheelH, 3);
    ctx.fill();

    // Кузов.
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = nitroActive ? 22 : 10;
    ctx.fillStyle = color;
    roundRect(ctx, x - halfW, y - halfH, w, h, Math.min(10, h * 0.34));
    ctx.fill();
    ctx.restore();

    // Тёмная крыша и лобовое стекло.
    ctx.fillStyle = 'rgba(5, 9, 16, 0.82)';
    roundRect(ctx, x - w * 0.12, y - halfH * 0.62, w * 0.3, h * 0.62, Math.min(5, h * 0.18));
    ctx.fill();
    ctx.fillStyle = 'rgba(5, 9, 16, 0.55)';
    roundRect(ctx, x + w * 0.2, y - halfH * 0.52, w * 0.12, h * 0.52, 3);
    ctx.fill();

    // Полоса на капоте и фары.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(x - w * 0.02, y - 1.5, w * 0.2, 3);
    ctx.fillStyle = '#fff7c2';
    roundRect(ctx, x + halfW - 5, y - halfH * 0.62, 4, Math.max(3, h * 0.22), 2);
    ctx.fill();
    roundRect(ctx, x + halfW - 5, y + halfH * 0.62 - Math.max(3, h * 0.22), 4, Math.max(3, h * 0.22), 2);
    ctx.fill();
  }

  function createRenderer(canvas) {
    const ctx = canvas.getContext('2d');
    let resizeObserver = null;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    }

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);
    }
    resize();

    function render(state, localId) {
      if (!state) return;

      const scaleX = canvas.width / W;
      const scaleY = canvas.height / H;
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // Фон.
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#070b13');
      bg.addColorStop(1, '#0b1220');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Декоративные полосы по краям.
      ctx.save();
      ctx.globalAlpha = 0.06;
      ctx.strokeStyle = '#b8ff3d';
      ctx.lineWidth = 2;
      for (let x = -H; x < W + H; x += 34) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + H, H);
        ctx.stroke();
      }
      ctx.restore();

      // Трасса.
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = '#141c29';
      roundRect(ctx, TRACK_LEFT, TRACK_TOP, TRACK_RIGHT - TRACK_LEFT, TRACK_BOTTOM - TRACK_TOP, 28);
      ctx.fill();
      ctx.restore();

      ctx.save();
      roundRect(ctx, TRACK_LEFT, TRACK_TOP, TRACK_RIGHT - TRACK_LEFT, TRACK_BOTTOM - TRACK_TOP, 28);
      ctx.clip();

      const players = Array.isArray(state.players) ? state.players : [];
      const laneCount = Math.max(1, players.length);
      const laneH = (TRACK_BOTTOM - TRACK_TOP) / laneCount;

      // Лёгкое чередование полос.
      for (let i = 0; i < laneCount; i += 1) {
        if (i % 2 === 0) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
          ctx.fillRect(TRACK_LEFT, TRACK_TOP + i * laneH, TRACK_RIGHT - TRACK_LEFT, laneH);
        }
      }

      // Разделительные линии.
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 2;
      ctx.setLineDash([18, 18]);
      for (let i = 1; i < laneCount; i += 1) {
        const y = TRACK_TOP + i * laneH;
        ctx.beginPath();
        ctx.moveTo(TRACK_LEFT + 14, y);
        ctx.lineTo(TRACK_RIGHT - 14, y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Стартовая линия.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.fillRect(START_X - 2, TRACK_TOP, 4, TRACK_BOTTOM - TRACK_TOP);

      // Клетчатая финишная линия.
      const cell = 12;
      for (let row = 0; row < Math.ceil((TRACK_BOTTOM - TRACK_TOP) / cell); row += 1) {
        for (let col = 0; col < 2; col += 1) {
          ctx.fillStyle = (row + col) % 2 === 0 ? '#f4f7fb' : '#0a0d14';
          ctx.fillRect(FINISH_X - cell + col * cell, TRACK_TOP + row * cell, cell, cell);
        }
      }

      // Машины.
      const carW = 62;
      const carH = clamp(laneH * 0.46, 18, 34);
      const nameSize = clamp(laneH * 0.21, 10, 13);

      players.forEach((player, index) => {
        const laneY = TRACK_TOP + (index + 0.5) * laneH;
        const progress = clamp(player.progress / state.distance, 0, 1);
        const carX = CAR_START_X + (CAR_FINISH_X - CAR_START_X) * progress;
        const nitroActive = player.speed > NITRO_SPEED_THRESHOLD;

        drawCar(ctx, carX, laneY, carW, carH, player.color || '#b8ff3d', player.speed || 0, nitroActive);

        // Имя над машиной.
        ctx.save();
        ctx.font = `700 ${nameSize}px "Segoe UI", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(5, 8, 14, 0.85)';
        ctx.strokeText(player.name, carX, laneY - carH / 2 - 5);
        ctx.fillStyle = player.id === localId ? '#ffffff' : '#dbe4f0';
        ctx.fillText(player.name, carX, laneY - carH / 2 - 5);
        ctx.restore();
      });

      ctx.restore();

      // Рамка трассы.
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 2;
      roundRect(ctx, TRACK_LEFT, TRACK_TOP, TRACK_RIGHT - TRACK_LEFT, TRACK_BOTTOM - TRACK_TOP, 28);
      ctx.stroke();

      // Подписи старта и финиша.
      ctx.save();
      ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.fillText('СТАРТ', START_X, TRACK_TOP - 18);
      ctx.fillStyle = '#b8ff3d';
      ctx.fillText('ФИНИШ', FINISH_X, TRACK_TOP - 18);
      ctx.restore();

      // Разметка дистанции.
      ctx.save();
      ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let meters = 0; meters <= state.distance; meters += 200) {
        const ratio = meters / state.distance;
        const x = CAR_START_X + (CAR_FINISH_X - CAR_START_X) * ratio;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, TRACK_BOTTOM);
        ctx.lineTo(x, TRACK_BOTTOM + 7);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
        ctx.fillText(`${meters} м`, x, TRACK_BOTTOM + 12);
      }
      ctx.restore();

      // Обратный отсчёт и старт.
      if (state.phase === 'countdown') {
        ctx.save();
        ctx.fillStyle = 'rgba(4, 7, 12, 0.52)';
        roundRect(ctx, TRACK_LEFT, TRACK_TOP, TRACK_RIGHT - TRACK_LEFT, TRACK_BOTTOM - TRACK_TOP, 28);
        ctx.fill();

        const number = Math.max(1, Math.ceil(state.countdown));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 20px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fillText('ПРИГОТОВЬСЯ', W / 2, H / 2 - 104);

        ctx.save();
        ctx.shadowColor = 'rgba(184, 255, 61, 0.55)';
        ctx.shadowBlur = 34;
        ctx.font = '900 168px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#b8ff3d';
        ctx.fillText(String(number), W / 2, H / 2 + 18);
        ctx.restore();
        ctx.restore();
      } else if (state.phase === 'racing' && state.time < 0.85) {
        const alpha = clamp(1 - state.time / 0.85, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(77, 216, 255, 0.55)';
        ctx.shadowBlur = 30;
        ctx.font = '900 112px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#4dd8ff';
        ctx.fillText('СТАРТ!', W / 2, H / 2);
        ctx.restore();
      } else if (state.phase === 'finished') {
        ctx.save();
        ctx.fillStyle = 'rgba(4, 7, 12, 0.42)';
        roundRect(ctx, TRACK_LEFT, TRACK_TOP, TRACK_RIGHT - TRACK_LEFT, TRACK_BOTTOM - TRACK_TOP, 28);
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(184, 255, 61, 0.55)';
        ctx.shadowBlur = 30;
        ctx.font = '900 108px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#b8ff3d';
        ctx.fillText('ФИНИШ!', W / 2, H / 2);
        ctx.restore();
      }
    }

    return {
      render,
      resize,
      destroy() {
        if (resizeObserver) resizeObserver.disconnect();
      },
    };
  }

  function createHud(container) {
    container.innerHTML = '';

    const speedCard = make('div', 'hud-card');
    speedCard.append(make('div', 'hud-label', 'Скорость'));
    const speedRow = make('div', 'hud-row');
    const speedValue = make('div', 'hud-value hud-value--lime', '0');
    speedRow.append(speedValue, make('span', 'hud-unit', 'км/ч'));
    speedCard.append(speedRow);

    const distanceCard = make('div', 'hud-card');
    distanceCard.append(make('div', 'hud-label', 'Дистанция'));
    const distanceRow = make('div', 'hud-row');
    const distanceValue = make('div', 'hud-value', '0');
    const distanceUnit = make('span', 'hud-unit', '/ 800 м');
    distanceRow.append(distanceValue, distanceUnit);
    const distanceBar = make('div', 'hud-bar');
    const distanceFill = make('div', 'hud-bar__fill');
    distanceBar.append(distanceFill);
    distanceCard.append(distanceRow, distanceBar);

    const nitroCard = make('div', 'hud-card hud-card--wide');
    nitroCard.append(make('div', 'hud-label', 'Нитро'));
    const nitroRow = make('div', 'hud-row');
    const nitroValue = make('div', 'hud-value hud-value--yellow', '100%');
    nitroRow.append(nitroValue, make('span', 'hud-unit', 'Space / W / ↑'));
    const nitroBar = make('div', 'hud-bar');
    const nitroFill = make('div', 'hud-bar__fill hud-bar__fill--nitro');
    nitroBar.append(nitroFill);
    nitroCard.append(nitroRow, nitroBar);

    const standingsCard = make('div', 'hud-card hud-card--wide');
    standingsCard.append(make('div', 'hud-label', 'Позиции'));
    const list = make('div', 'hud-list');
    standingsCard.append(list);

    container.append(speedCard, distanceCard, nitroCard, standingsCard);

    let listSignature = '';
    let rows = [];

    function rebuildList(players, localId) {
      list.innerHTML = '';
      rows = players.map((player, index) => {
        const row = make('div', 'hud-player' + (player.id === localId ? ' is-local' : ''));
        const place = make('span', 'hud-player__place', String(index + 1));
        const dot = make('span', 'hud-player__dot');
        dot.style.background = player.color || '#b8ff3d';
        const name = make('span', 'hud-player__name', player.name + (player.id === localId ? ' (ты)' : ''));
        const value = make('span', 'hud-player__value', '0 м');
        row.append(place, dot, name, value);
        list.append(row);
        return { place, value };
      });
    }

    function update(state, localId) {
      if (!state) return;

      const players = Array.isArray(state.players) ? state.players : [];
      const local = players.find((player) => player.id === localId);

      if (local) {
        speedValue.textContent = String(Math.round(local.speed * 3.6));
        distanceValue.textContent = String(Math.round(local.progress));
        distanceUnit.textContent = `/ ${state.distance} м`;
        distanceFill.style.width = `${clamp((local.progress / state.distance) * 100, 0, 100)}%`;
        nitroValue.textContent = `${Math.round(local.nitro)}%`;
        nitroFill.style.width = `${clamp(local.nitro, 0, 100)}%`;
      }

      const sorted = [...players].sort((a, b) => {
        if (a.finished && b.finished) return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity);
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.progress - a.progress;
      });

      const signature = sorted.map((player) => player.id).join('|');
      if (signature !== listSignature) {
        listSignature = signature;
        rebuildList(sorted, localId);
      }

      sorted.forEach((player, index) => {
        const row = rows[index];
        if (!row) return;
        row.place.textContent = String(index + 1);
        row.value.textContent = player.finished && player.finishTime != null
          ? `${player.finishTime.toFixed(2)} с`
          : `${Math.round(player.progress)} м`;
      });
    }

    return {
      update,
      destroy() {
        container.innerHTML = '';
      },
    };
  }

  function attachInput({ controlsEl, sendInput, isActive }) {
    const keys = new Set();
    const touch = { throttle: false, brake: false, nitro: false };
    let lastSent = { throttle: false, brake: false, nitro: false };
    let destroyed = false;

    const keyMap = {
      ArrowRight: 'throttle',
      KeyD: 'throttle',
      ArrowLeft: 'brake',
      KeyA: 'brake',
      Space: 'nitro',
      ArrowUp: 'nitro',
      KeyW: 'nitro',
    };

    function compute() {
      return {
        throttle: touch.throttle || keys.has('ArrowRight') || keys.has('KeyD'),
        brake: touch.brake || keys.has('ArrowLeft') || keys.has('KeyA'),
        nitro: touch.nitro || keys.has('Space') || keys.has('ArrowUp') || keys.has('KeyW'),
      };
    }

    function send(force) {
      if (destroyed) return;
      const next = compute();
      if (!force && next.throttle === lastSent.throttle && next.brake === lastSent.brake && next.nitro === lastSent.nitro) {
        return;
      }
      lastSent = next;
      sendInput(next);
    }

    function resetAll() {
      keys.clear();
      touch.throttle = false;
      touch.brake = false;
      touch.nitro = false;
      if (controlsEl) {
        controlsEl.querySelectorAll('.touch-btn').forEach((btn) => btn.classList.remove('is-active'));
      }
      send(true);
    }

    function onKeyDown(event) {
      if (!isActive()) return;
      const tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const action = keyMap[event.code];
      if (!action) return;
      event.preventDefault();
      if (keys.has(event.code)) return;
      keys.add(event.code);
      send(false);
    }

    function onKeyUp(event) {
      const action = keyMap[event.code];
      if (!action) return;
      if (isActive()) event.preventDefault();
      if (!keys.has(event.code)) return;
      keys.delete(event.code);
      send(false);
    }

    function onBlur() {
      resetAll();
    }

    function onVisibility() {
      if (document.hidden) resetAll();
    }

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);

    // Экранные кнопки для телефона.
    if (controlsEl) {
      controlsEl.innerHTML = '';
      const wrap = make('div', 'touch-controls');

      const buttons = [
        { action: 'brake', label: 'Тормоз', hint: '← / A', className: 'touch-btn--brake' },
        { action: 'nitro', label: 'Нитро', hint: 'Space / W', className: 'touch-btn--nitro' },
        { action: 'throttle', label: 'Газ', hint: '→ / D', className: '' },
      ];

      buttons.forEach((item) => {
        const btn = make('button', `touch-btn ${item.className}`.trim());
        btn.type = 'button';
        btn.append(make('span', '', item.label), make('small', '', item.hint));

        const press = (event) => {
          event.preventDefault();
          if (!isActive()) return;
          touch[item.action] = true;
          btn.classList.add('is-active');
          if (event.pointerId !== undefined && btn.setPointerCapture) {
            try { btn.setPointerCapture(event.pointerId); } catch (error) { /* ignore */ }
          }
          send(false);
        };

        const release = (event) => {
          if (event) event.preventDefault();
          if (!touch[item.action]) return;
          touch[item.action] = false;
          btn.classList.remove('is-active');
          send(false);
        };

        btn.addEventListener('pointerdown', press);
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('lostpointercapture', release);
        btn.addEventListener('contextmenu', (event) => event.preventDefault());
        wrap.append(btn);
      });

      controlsEl.append(wrap);
    }

    // Начальное состояние — всё отпущено.
    send(true);

    return {
      destroy() {
        if (destroyed) return;
        resetAll();
        destroyed = true;
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('visibilitychange', onVisibility);
        if (controlsEl) controlsEl.innerHTML = '';
      },
    };
  }

  window.Games = window.Games || {};
  window.Games.race = {
    id: 'race',
    title: 'Гонка',
    hint: 'Управление: → / D — газ, ← / A — тормоз, Space / W / ↑ — нитро. На телефоне — кнопки под полем.',
    createRenderer,
    createHud,
    attachInput,
  };
})();
