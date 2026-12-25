/* Клиентская отрисовка и управление для мини-игры «Клик-дуэль». */
(function () {
  'use strict';

  const W = 1000;
  const H = 600;
  const ROUND_TIME = 60;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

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

      // Фон арены.
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#07101c');
      bg.addColorStop(0.55, '#0a1220');
      bg.addColorStop(1, '#0d0b1a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Сетка.
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      for (let x = 50; x < W; x += 50) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 50; y < H; y += 50) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      ctx.restore();

      // Мягкое свечение в центре.
      const glow = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 420);
      glow.addColorStop(0, 'rgba(77, 216, 255, 0.08)');
      glow.addColorStop(1, 'rgba(77, 216, 255, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      // Внутренняя рамка.
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 2;
      roundRect(ctx, 10, 10, W - 20, H - 20, 22);
      ctx.stroke();

      // Мишень.
      const target = state.target;
      if (target) {
        const now = performance.now();
        const pulse = (now / 900) % 1;
        const pulseRadius = target.r + pulse * 34;
        const pulseAlpha = (1 - pulse) * 0.35;

        ctx.save();
        ctx.strokeStyle = `rgba(255, 200, 87, ${pulseAlpha})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(target.x, target.y, pulseRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Прицельные линии вокруг мишени.
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        const inner = target.r * 1.18;
        const outer = target.r * 1.62;
        ctx.beginPath();
        ctx.moveTo(target.x - outer, target.y);
        ctx.lineTo(target.x - inner, target.y);
        ctx.moveTo(target.x + inner, target.y);
        ctx.lineTo(target.x + outer, target.y);
        ctx.moveTo(target.x, target.y - outer);
        ctx.lineTo(target.x, target.y - inner);
        ctx.moveTo(target.x, target.y + inner);
        ctx.lineTo(target.x, target.y + outer);
        ctx.stroke();
        ctx.restore();

        // Основное тело мишени.
        ctx.save();
        ctx.shadowColor = 'rgba(255, 200, 87, 0.65)';
        ctx.shadowBlur = 30;
        const body = ctx.createRadialGradient(
          target.x - target.r * 0.25,
          target.y - target.r * 0.25,
          target.r * 0.1,
          target.x,
          target.y,
          target.r,
        );
        body.addColorStop(0, '#fff3b0');
        body.addColorStop(0.35, '#ffc857');
        body.addColorStop(1, '#ff6b3d');
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.arc(target.x, target.y, target.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Кольца.
        ctx.save();
        ctx.strokeStyle = 'rgba(8, 11, 18, 0.72)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(target.x, target.y, target.r * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(target.x, target.y, target.r * 0.36, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ff5d5d';
        ctx.beginPath();
        ctx.arc(target.x, target.y, target.r * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Всплеск от последнего клика.
      const event = state.lastEvent;
      if (event) {
        const age = state.time - event.time;
        if (age >= 0 && age < 0.45) {
          const alpha = 1 - age / 0.45;
          const radius = 12 + age * 190;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = event.type === 'hit' ? '#b8ff3d' : '#ff6b6b';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(event.x, event.y, radius, 0, Math.PI * 2);
          ctx.stroke();

          if (event.type === 'miss') {
            ctx.lineWidth = 4;
            ctx.lineCap = 'round';
            const size = 12 + age * 26;
            ctx.beginPath();
            ctx.moveTo(event.x - size, event.y - size);
            ctx.lineTo(event.x + size, event.y + size);
            ctx.moveTo(event.x + size, event.y - size);
            ctx.lineTo(event.x - size, event.y + size);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Обратный отсчёт.
      if (state.phase === 'countdown') {
        ctx.save();
        ctx.fillStyle = 'rgba(4, 7, 12, 0.58)';
        ctx.fillRect(0, 0, W, H);

        const number = Math.max(1, Math.ceil(state.countdown));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 20px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fillText('ПРИГОТОВЬСЯ', W / 2, H / 2 - 104);

        ctx.save();
        ctx.shadowColor = 'rgba(77, 216, 255, 0.55)';
        ctx.shadowBlur = 34;
        ctx.font = '900 168px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#4dd8ff';
        ctx.fillText(String(number), W / 2, H / 2 + 18);
        ctx.restore();
        ctx.restore();
      } else if (state.phase === 'playing' && state.time < 0.8) {
        const alpha = clamp(1 - state.time / 0.8, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(184, 255, 61, 0.55)';
        ctx.shadowBlur = 30;
        ctx.font = '900 108px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#b8ff3d';
        ctx.fillText('ЖМИ!', W / 2, H / 2);
        ctx.restore();
      } else if (state.phase === 'finished') {
        ctx.save();
        ctx.fillStyle = 'rgba(4, 7, 12, 0.5)';
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(184, 255, 61, 0.55)';
        ctx.shadowBlur = 30;
        ctx.font = '900 104px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = '#b8ff3d';
        ctx.fillText('ГОТОВО!', W / 2, H / 2);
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

    const timerCard = make('div', 'hud-card hud-card--wide');
    timerCard.append(make('div', 'hud-label', 'Время раунда'));
    const timerRow = make('div', 'hud-row');
    const timerValue = make('div', 'hud-value hud-value--cyan', '60');
    timerRow.append(timerValue, make('span', 'hud-unit', 'сек'));
    const timerBar = make('div', 'hud-bar');
    const timerFill = make('div', 'hud-bar__fill hud-bar__fill--time');
    timerBar.append(timerFill);
    timerCard.append(timerRow, timerBar);

    const scoreCard = make('div', 'hud-card hud-card--wide');
    const scoreHead = make('div', 'hud-row');
    scoreHead.append(make('div', 'hud-label', 'Счёт'), make('span', 'hud-unit', 'до 7 очков'));
    const scoreList = make('div', 'hud-list');
    scoreCard.append(scoreHead, scoreList);

    const feedCard = make('div', 'hud-card hud-card--wide');
    feedCard.append(make('div', 'hud-label', 'Лента'));
    const feed = make('div', 'hud-feed', 'Кликай по мишени быстрее всех.');
    feedCard.append(feed);

    container.append(timerCard, scoreCard, feedCard);

    let listSignature = '';
    let rows = [];
    let lastEventSeq = 0;

    function rebuildList(players, localId) {
      scoreList.innerHTML = '';
      rows = players.map((player, index) => {
        const row = make('div', 'hud-player' + (player.id === localId ? ' is-local' : ''));
        const place = make('span', 'hud-player__place', String(index + 1));
        const dot = make('span', 'hud-player__dot');
        dot.style.background = player.color || '#4dd8ff';
        const name = make('span', 'hud-player__name', player.name + (player.id === localId ? ' (ты)' : ''));
        const value = make('span', 'hud-player__value', '0 очк.');
        row.append(place, dot, name, value);
        scoreList.append(row);
        return { place, value };
      });
    }

    function updateFeed(event) {
      feed.innerHTML = '';
      if (!event) {
        feed.textContent = 'Кликай по мишени быстрее всех.';
        return;
      }
      if (event.type === 'hit') {
        feed.append(document.createTextNode('Игрок '));
        const strong = make('strong', '', event.name);
        feed.append(strong, document.createTextNode(' забирает мишень!'));
      } else {
        feed.append(document.createTextNode('Игрок '), make('strong', '', event.name), document.createTextNode(' промахнулся.'));
      }
    }

    function update(state, localId) {
      if (!state) return;

      const timeLeft = Math.max(0, state.timeLeft);
      timerValue.textContent = String(Math.ceil(timeLeft));
      timerFill.style.width = `${clamp((timeLeft / ROUND_TIME) * 100, 0, 100)}%`;

      const players = Array.isArray(state.players) ? state.players : [];
      const sorted = [...players].sort((a, b) => b.score - a.score);
      const signature = sorted.map((player) => player.id).join('|');

      if (signature !== listSignature) {
        listSignature = signature;
        rebuildList(sorted, localId);
      }

      sorted.forEach((player, index) => {
        const row = rows[index];
        if (!row) return;
        row.place.textContent = String(index + 1);
        row.value.textContent = `${player.score} очк.`;
      });

      if (state.lastEvent && state.lastEvent.seq !== lastEventSeq) {
        lastEventSeq = state.lastEvent.seq;
        updateFeed(state.lastEvent);
      }
    }

    return {
      update,
      destroy() {
        container.innerHTML = '';
      },
    };
  }

  function attachInput({ canvas, controlsEl, sendInput, getState, isActive }) {
    if (controlsEl) controlsEl.innerHTML = '';

    function onPointerDown(event) {
      if (!isActive()) return;
      const state = getState();
      if (!state || state.phase !== 'playing') return;
      if (event.button !== undefined && event.button !== 0) return;

      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const x = clamp(((event.clientX - rect.left) / rect.width) * W, 0, W);
      const y = clamp(((event.clientY - rect.top) / rect.height) * H, 0, H);
      sendInput({ x, y });
    }

    function onContextMenu(event) {
      event.preventDefault();
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('contextmenu', onContextMenu);

    return {
      destroy() {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('contextmenu', onContextMenu);
      },
    };
  }

  window.Games = window.Games || {};
  window.Games.clickduel = {
    id: 'clickduel',
    title: 'Клик-дуэль',
    hint: 'Кликай или тапай по мишени раньше всех. Первый, кто наберёт 7 очков, побеждает. Промах — короткая пауза.',
    createRenderer,
    createHud,
    attachInput,
  };
})();
