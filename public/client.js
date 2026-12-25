/* burmaldiloq4d.com — клиентская логика: экраны, лобби, Socket.IO, игры. */
(function () {
  'use strict';

  // Один и тот же путь работает локально и на Vercel: там функция доступна
  // по /api/socket-io, а Vercel срезает префикс перед передачей в Socket.IO.
  // Только WebSocket — обязательное требование Vercel Functions для realtime.
  const socket = io({
    autoConnect: true,
    path: '/api/socket-io/socket.io',
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
    timeout: 20000,
  });

  const $ = (id) => document.getElementById(id);

  const els = {
    connectionStatus: $('connection-status'),
    connectionText: $('connection-text'),
    toastContainer: $('toast-container'),

    screenLanding: $('screen-landing'),
    screenLobby: $('screen-lobby'),
    screenGame: $('screen-game'),
    screenResults: $('screen-results'),

    landingForm: $('landing-form'),
    nameInput: $('name-input'),
    codeInput: $('code-input'),
    createBtn: $('create-btn'),
    joinBtn: $('join-btn'),
    landingError: $('landing-error'),

    lobbyCode: $('lobby-code'),
    copyCodeBtn: $('copy-code-btn'),
    copyLinkBtn: $('copy-link-btn'),
    playersCount: $('players-count'),
    playersList: $('players-list'),
    gameLockHint: $('game-lock-hint'),
    gameSelectedBadge: $('game-selected-badge'),
    gameOptions: Array.from(document.querySelectorAll('.game-option')),
    lobbyStatus: $('lobby-status'),
    readyBtn: $('ready-btn'),
    hostControls: $('host-controls'),
    startBtn: $('start-btn'),
    startHint: $('start-hint'),
    waitHost: $('wait-host'),
    leaveBtn: $('leave-btn'),

    gameTitle: $('game-title'),
    gameRoomCode: $('game-room-code'),
    gameLeaveBtn: $('game-leave-btn'),
    gameStage: document.querySelector('.game-stage'),
    gameCanvas: $('game-canvas'),
    gameHud: $('game-hud'),
    gameControls: $('game-controls'),
    gameHint: $('game-hint'),

    resultsIcon: $('results-icon'),
    resultsTitle: $('results-title'),
    resultsSubtitle: $('results-subtitle'),
    resultsList: $('results-list'),
    returnLobbyBtn: $('return-lobby-btn'),
    resultsLeaveBtn: $('results-leave-btn'),
  };

  const GAME_TITLES = {
    race: 'Гонка',
    clickduel: 'Клик-дуэль',
  };

  const state = {
    screen: 'landing',
    lobby: null,
    gameId: null,
    gameState: null,
    results: null,
    renderer: null,
    hud: null,
    input: null,
    rafId: null,
    pending: false,
    readyPending: false,
    selecting: false,
    starting: false,
    returning: false,
    leaving: false,
    wasDisconnected: false,
    connectErrorShown: false,
  };

  /* ---------- Утилиты ---------- */

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function firstLetter(name) {
    const chars = Array.from(String(name || '').trim());
    return (chars[0] || '?').toUpperCase();
  }

  function playerWord(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return 'игрок';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'игрока';
    return 'игроков';
  }

  function saveName(name) {
    try {
      localStorage.setItem('burmaldiloq4d:name', name);
    } catch (error) {
      /* localStorage может быть недоступен — не страшно */
    }
  }

  function loadName() {
    try {
      return localStorage.getItem('burmaldiloq4d:name') || '';
    } catch (error) {
      return '';
    }
  }

  function toast(message, type = 'info') {
    if (!message) return;

    while (els.toastContainer.children.length >= 4) {
      els.toastContainer.firstElementChild.remove();
    }

    const item = make('div', `toast toast--${type}`);
    item.append(make('span', 'toast__dot'), make('span', '', message));
    els.toastContainer.append(item);

    window.setTimeout(() => {
      item.classList.add('is-leaving');
      window.setTimeout(() => item.remove(), 260);
    }, 4600);
  }

  function setConnection(online, text) {
    els.connectionStatus.classList.toggle('is-online', online);
    els.connectionStatus.classList.toggle('is-offline', !online);
    els.connectionText.textContent = text;
  }

  function emitAck(event, payload) {
    return new Promise((resolve) => {
      // Если соединения нет, не ждём 8 секунд, а сразу говорим, что делать.
      if (!socket.connected) {
        resolve({ ok: false, error: 'Нет связи с сервером. Обнови страницу (Ctrl+F5) и попробуй снова.' });
        return;
      }

      let finished = false;
      const timer = window.setTimeout(() => {
        if (finished) return;
        finished = true;
        resolve({ ok: false, error: 'Сервер не отвечает. Попробуй ещё раз.' });
      }, 8000);

      socket.emit(event, payload, (response) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        resolve(response && typeof response === 'object' ? response : { ok: false, error: 'Некорректный ответ сервера.' });
      });
    });
  }

  /* ---------- Экраны ---------- */

  function showScreen(name) {
    const changed = state.screen !== name;
    state.screen = name;

    els.screenLanding.hidden = name !== 'landing';
    els.screenLobby.hidden = name !== 'lobby';
    els.screenGame.hidden = name !== 'game';
    els.screenResults.hidden = name !== 'results';

    if (changed) window.scrollTo(0, 0);
  }

  function cleanupGame() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.input) {
      state.input.destroy();
      state.input = null;
    }
    if (state.hud) {
      state.hud.destroy();
      state.hud = null;
    }
    if (state.renderer) {
      state.renderer.destroy();
      state.renderer = null;
    }

    state.gameId = null;
    state.gameState = null;
    els.gameHud.innerHTML = '';
    els.gameControls.innerHTML = '';
    els.gameHint.textContent = '';
    els.gameStage.classList.remove('is-clickduel');
  }

  function showLanding() {
    cleanupGame();
    state.lobby = null;
    state.results = null;
    state.leaving = false;
    state.returning = false;
    state.starting = false;
    state.readyPending = false;
    state.selecting = false;
    showScreen('landing');
    setLandingError('');
  }

  function showLobby() {
    cleanupGame();
    state.results = null;
    showScreen('lobby');
    renderLobby();
  }

  function showGame(payload) {
    cleanupGame();

    const module = window.Games && window.Games[payload.gameId];
    if (!module) {
      toast('Не удалось загрузить выбранную игру.', 'error');
      return;
    }

    state.gameId = payload.gameId;
    state.gameState = payload.state;
    state.results = null;

    els.gameTitle.textContent = module.title || GAME_TITLES[payload.gameId] || 'Мини-игра';
    els.gameRoomCode.textContent = state.lobby ? state.lobby.code : '-----';
    els.gameHint.textContent = module.hint || '';
    els.gameStage.classList.toggle('is-clickduel', payload.gameId === 'clickduel');

    state.renderer = module.createRenderer(els.gameCanvas);
    state.hud = module.createHud(els.gameHud);
    state.hud.update(payload.state, socket.id);

    state.input = module.attachInput({
      canvas: els.gameCanvas,
      controlsEl: els.gameControls,
      sendInput(input) {
        if (state.screen === 'game' && state.gameId) socket.emit('game:input', input);
      },
      getState() {
        return state.gameState;
      },
      isActive() {
        return state.screen === 'game' && Boolean(state.gameId);
      },
    });

    showScreen('game');

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    const frame = () => {
      if (state.screen !== 'game' || !state.renderer || !state.gameState) return;
      state.renderer.render(state.gameState, socket.id);
      state.rafId = requestAnimationFrame(frame);
    };
    state.rafId = requestAnimationFrame(frame);
  }

  function showResults(payload) {
    cleanupGame();
    state.results = payload;
    renderResults(payload);
    showScreen('results');
  }

  /* ---------- Главная ---------- */

  function setLandingError(message) {
    if (message) {
      els.landingError.textContent = message;
      els.landingError.hidden = false;
    } else {
      els.landingError.textContent = '';
      els.landingError.hidden = true;
    }
  }

  function setLandingBusy(busy, mode) {
    els.createBtn.disabled = busy;
    els.joinBtn.disabled = busy;

    const createLabel = els.createBtn.querySelector('span');
    const joinLabel = els.joinBtn.querySelector('span');
    if (createLabel) createLabel.textContent = busy && mode === 'create' ? 'Создаём…' : 'Создать лобби';
    if (joinLabel) joinLabel.textContent = busy && mode === 'join' ? 'Входим…' : 'Войти в лобби';
  }

  function readName() {
    const name = els.nameInput.value.replace(/\s+/g, ' ').trim();
    if (!name) {
      setLandingError('Введи имя — его увидят другие игроки.');
      els.nameInput.focus();
      return null;
    }
    if (name.length > 16) {
      setLandingError('Имя не должно быть длиннее 16 символов.');
      els.nameInput.focus();
      return null;
    }
    return name;
  }

  async function createLobby() {
    if (state.pending) return;

    const name = readName();
    if (!name) return;

    setLandingError('');
    state.pending = true;
    setLandingBusy(true, 'create');

    const response = await emitAck('lobby:create', { name });

    state.pending = false;
    setLandingBusy(false);

    if (!response.ok) {
      setLandingError(response.error || 'Не удалось создать лобби.');
      return;
    }

    saveName(name);
    state.lobby = response.lobby;
    showLobby();
  }

  async function joinLobby() {
    if (state.pending) return;

    const name = readName();
    if (!name) return;

    const code = els.codeInput.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) {
      setLandingError('Введи код лобби из 5 букв или цифр.');
      els.codeInput.focus();
      return;
    }

    setLandingError('');
    state.pending = true;
    setLandingBusy(true, 'join');

    const response = await emitAck('lobby:join', { name, code });

    state.pending = false;
    setLandingBusy(false);

    if (!response.ok) {
      setLandingError(response.error || 'Не удалось войти в лобби.');
      return;
    }

    saveName(name);
    state.lobby = response.lobby;
    showLobby();
  }

  /* ---------- Лобби ---------- */

  function renderLobby() {
    const lobby = state.lobby;
    if (!lobby) return;

    const localId = socket.id;
    const me = lobby.players.find((player) => player.id === localId);
    if (!me) {
      showLanding();
      return;
    }

    const isHost = lobby.hostId === localId;
    const players = [...lobby.players].sort((a, b) => Number(b.isHost) - Number(a.isHost));
    const readyCount = players.filter((player) => player.ready).length;
    const missing = Math.max(0, lobby.minPlayers - players.length);

    els.lobbyCode.textContent = lobby.code;
    els.playersCount.textContent = `${players.length} / ${lobby.maxPlayers}`;

    // Список игроков.
    els.playersList.innerHTML = '';
    players.forEach((player) => {
      const card = make(
        'div',
        `player-card${player.ready ? ' is-ready' : ''}${player.id === localId ? ' is-local' : ''}`,
      );

      const avatar = make('div', 'player-avatar', firstLetter(player.name));
      avatar.style.background = player.color;

      const info = make('div', 'player-info');
      const name = make('div', 'player-name', player.name);
      const tags = make('div', 'player-tags');

      if (player.isHost) tags.append(make('span', 'tag tag--host', '♛ создатель'));
      if (player.id === localId) tags.append(make('span', 'tag tag--you', 'ты'));

      info.append(name, tags);

      const status = make(
        'span',
        `player-status ${player.ready ? 'is-ready' : 'is-waiting'}`,
        player.ready ? 'Готов' : 'Не готов',
      );

      card.append(avatar, info, status);
      els.playersList.append(card);
    });

    // Выбор мини-игры.
    els.gameOptions.forEach((button) => {
      const selected = lobby.gameId === button.dataset.gameId;
      button.classList.toggle('is-selected', selected);
      button.disabled = !isHost;
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });

    els.gameLockHint.textContent = isHost
      ? 'Ты создатель: выбери игру, которая понравится всем.'
      : 'Игру выбирает создатель лобби.';

    if (lobby.gameId) {
      els.gameSelectedBadge.className = 'badge badge--selected';
      els.gameSelectedBadge.textContent = GAME_TITLES[lobby.gameId] || lobby.gameId;
    } else {
      els.gameSelectedBadge.className = 'badge badge--muted';
      els.gameSelectedBadge.textContent = 'не выбрана';
    }

    // Статус готовности.
    if (missing > 0) {
      els.lobbyStatus.textContent = missing === 1
        ? 'Нужен ещё 1 игрок, чтобы стартовать. Отметь готовность заранее.'
        : `Нужно ещё ${missing} ${playerWord(missing)}, чтобы стартовать. Отметь готовность заранее.`;
    } else if (lobby.allReady) {
      els.lobbyStatus.textContent = isHost
        ? 'Все готовы! Можно запускать игру.'
        : 'Все готовы! Ждём старта от создателя.';
    } else {
      els.lobbyStatus.textContent = me.ready
        ? `Ты готов. Ждём остальных: ${readyCount} из ${players.length}.`
        : `Готовы ${readyCount} из ${players.length}. Отметь готовность, когда будешь на месте.`;
    }

    els.readyBtn.textContent = me.ready ? 'Отменить готовность' : 'Я готов';
    els.readyBtn.classList.toggle('btn--primary', !me.ready);
    els.readyBtn.classList.toggle('btn--secondary', me.ready);

    // Управление создателя.
    els.hostControls.hidden = !isHost;
    els.waitHost.hidden = isHost;

    if (isHost) {
      els.startBtn.disabled = !lobby.canStart || state.starting;

      if (!lobby.gameId) {
        els.startHint.textContent = 'Выбери мини-игру выше.';
      } else if (missing > 0) {
        els.startHint.textContent = missing === 1
          ? 'Нужен ещё хотя бы один игрок.'
          : `Нужно ещё ${missing} ${playerWord(missing)}.`;
      } else if (!lobby.allReady) {
        els.startHint.textContent = 'Старт откроется, когда все нажмут «Готов».';
      } else {
        els.startHint.textContent = 'Всё готово — жми «Старт»!';
      }
    }
  }

  async function toggleReady() {
    if (state.readyPending || !state.lobby) return;
    const me = state.lobby.players.find((player) => player.id === socket.id);
    if (!me) return;

    state.readyPending = true;
    const response = await emitAck('lobby:ready', { ready: !me.ready });
    state.readyPending = false;

    if (!response.ok) toast(response.error || 'Не удалось изменить готовность.', 'error');
  }

  async function selectGame(gameId) {
    if (state.selecting || !state.lobby) return;
    if (state.lobby.hostId !== socket.id) return;

    state.selecting = true;
    const response = await emitAck('lobby:selectGame', { gameId });
    state.selecting = false;

    if (!response.ok) toast(response.error || 'Не удалось выбрать игру.', 'error');
  }

  async function startGame() {
    if (state.starting || !state.lobby) return;

    state.starting = true;
    els.startBtn.disabled = true;

    const response = await emitAck('lobby:start', {});
    state.starting = false;

    if (!response.ok) {
      toast(response.error || 'Не удалось запустить игру.', 'error');
      if (state.screen === 'lobby') renderLobby();
    }
  }

  async function leaveLobby() {
    if (state.leaving) return;

    if (state.screen === 'game') {
      const ok = window.confirm('Выйти из лобби? Игра продолжится без тебя.');
      if (!ok) return;
    }

    state.leaving = true;
    await emitAck('lobby:leave', {});
    state.leaving = false;
    showLanding();
  }

  async function returnToLobby() {
    if (state.returning) return;

    state.returning = true;
    els.returnLobbyBtn.disabled = true;

    const response = await emitAck('lobby:returnToLobby', {});

    state.returning = false;
    els.returnLobbyBtn.disabled = false;

    if (!response.ok && state.screen === 'results') {
      toast(response.error || 'Не удалось вернуться в лобби.', 'error');
    }
  }

  /* ---------- Результаты ---------- */

  function renderResults(payload) {
    const localId = socket.id;
    const results = Array.isArray(payload.results) ? payload.results : [];
    const winnerId = payload.winnerId || null;
    const localWon = Boolean(winnerId && winnerId === localId);
    const isDraw = !winnerId;
    const title = GAME_TITLES[payload.gameId] || 'Мини-игра';

    let heading;
    let subtitle;

    if (localWon) {
      heading = 'Победа!';
      subtitle = `Ты забираешь раунд в игре «${title}»!`;
    } else if (isDraw) {
      heading = 'Ничья!';
      subtitle = 'Раунд закончился вничью. Можно сразу устроить реванш.';
    } else {
      heading = 'Игра окончена';
      const winner = results.find((item) => item.winner) || results.find((item) => item.playerId === winnerId);
      subtitle = winner
        ? `Победитель — ${winner.name}. В следующий раз получится!`
        : 'Раунд завершён.';
    }

    els.resultsTitle.textContent = heading;
    els.resultsSubtitle.textContent = subtitle;
    els.resultsIcon.className = `results-icon${localWon ? '' : isDraw ? ' is-draw' : ' is-lose'}`;

    els.resultsList.innerHTML = '';
    results.forEach((result) => {
      const row = make('div', `result-row${result.winner ? ' is-winner' : ''}`);

      const place = make('div', 'result-place', String(result.place));
      const avatar = make('div', 'result-avatar', firstLetter(result.name));
      avatar.style.background = result.color || '#b8ff3d';

      const info = make('div', 'result-info');
      const name = make('div', 'result-name', result.name);
      const tags = make('div', 'player-tags');

      if (result.playerId === localId) tags.append(make('span', 'tag tag--you', 'ты'));
      if (result.winner) tags.append(make('span', 'tag tag--host', 'победитель'));
      if (tags.children.length > 0) name.append(tags);

      info.append(name, make('div', 'result-detail', result.detail || ''));

      const value = make('div', 'result-value', result.value || '');

      row.append(place, avatar, info, value);
      els.resultsList.append(row);
    });

    els.returnLobbyBtn.disabled = false;
  }

  /* ---------- Копирование ---------- */

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('copy failed');
  }

  async function copyText(text, successMessage) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
      toast(successMessage, 'success');
    } catch (error) {
      try {
        fallbackCopy(text);
        toast(successMessage, 'success');
      } catch (fallbackError) {
        toast('Не удалось скопировать. Выдели и скопируй вручную.', 'error');
      }
    }
  }

  /* ---------- Socket.IO ---------- */

  socket.on('connect', () => {
    const wasDisconnected = state.wasDisconnected;
    state.wasDisconnected = false;
    state.connectErrorShown = false;
    setConnection(true, 'на связи');
    if (wasDisconnected) toast('Соединение восстановлено.', 'success');
  });

  socket.on('disconnect', () => {
    state.wasDisconnected = true;
    setConnection(false, 'нет связи');

    if (state.screen !== 'landing') {
      showLanding();
      toast('Связь с сервером потеряна. Переподключаемся…', 'error');
    }
  });

  socket.on('connect_error', () => {
    setConnection(false, 'нет связи');
    if (!state.connectErrorShown) {
      state.connectErrorShown = true;
      toast('Не удалось подключиться к серверу. Проверь интернет и обнови страницу.', 'error');
    }
  });

  socket.on('lobby:update', (lobby) => {
    if (!lobby || typeof lobby !== 'object') return;

    // Если ответ на create/join потерялся, но сервер уже добавил нас в лобби.
    if (state.screen === 'landing') {
      const inLobby = Array.isArray(lobby.players) && lobby.players.some((player) => player.id === socket.id);
      if (inLobby && lobby.phase === 'lobby') {
        state.lobby = lobby;
        showLobby();
      }
      return;
    }

    state.lobby = lobby;

    if (lobby.phase === 'lobby') {
      if (state.screen !== 'lobby') {
        showLobby();
      } else {
        renderLobby();
      }
    }
    // Фазы playing/results обрабатываются событиями game:start / game:over.
    // lobby:update в этих фазах обновляет только state.lobby (например, нового создателя).
  });

  socket.on('lobby:notice', (notice) => {
    if (!notice || typeof notice !== 'object') return;
    const type = notice.type === 'leave' ? 'warn' : notice.type === 'game' ? 'info' : 'info';
    toast(notice.message, type);
  });

  socket.on('game:start', (payload) => {
    if (!payload || !payload.gameId || !payload.state) return;
    showGame(payload);
  });

  socket.on('game:state', (payload) => {
    if (state.screen !== 'game' || !state.gameId || !payload) return;
    state.gameState = payload;
    if (state.hud) state.hud.update(payload, socket.id);
  });

  socket.on('game:over', (payload) => {
    if (!payload || state.screen === 'landing' || state.screen === 'results') return;
    showResults(payload);
  });

  /* ---------- События интерфейса ---------- */

  els.landingForm.addEventListener('submit', (event) => {
    event.preventDefault();
    createLobby();
  });

  els.joinBtn.addEventListener('click', () => {
    joinLobby();
  });

  els.codeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      joinLobby();
    }
  });

  els.codeInput.addEventListener('input', () => {
    els.codeInput.value = els.codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    setLandingError('');
  });

  els.nameInput.addEventListener('input', () => {
    setLandingError('');
  });

  els.readyBtn.addEventListener('click', () => {
    toggleReady();
  });

  els.startBtn.addEventListener('click', () => {
    startGame();
  });

  els.leaveBtn.addEventListener('click', () => {
    leaveLobby();
  });

  els.gameLeaveBtn.addEventListener('click', () => {
    leaveLobby();
  });

  els.returnLobbyBtn.addEventListener('click', () => {
    returnToLobby();
  });

  els.resultsLeaveBtn.addEventListener('click', () => {
    leaveLobby();
  });

  els.copyCodeBtn.addEventListener('click', () => {
    if (!state.lobby) return;
    copyText(state.lobby.code, `Код скопирован: ${state.lobby.code}`);
  });

  els.copyLinkBtn.addEventListener('click', () => {
    if (!state.lobby) return;
    const link = `${window.location.origin}${window.location.pathname}?join=${state.lobby.code}`;
    copyText(link, 'Ссылка-приглашение скопирована.');
  });

  els.gameOptions.forEach((button) => {
    button.addEventListener('click', () => {
      selectGame(button.dataset.gameId);
    });
  });

  /* ---------- Старт ---------- */

  function init() {
    const savedName = loadName();
    if (savedName) els.nameInput.value = savedName;

    try {
      const params = new URLSearchParams(window.location.search);
      const joinCode = (params.get('join') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      if (joinCode) els.codeInput.value = joinCode;
    } catch (error) {
      /* ignore */
    }

    showScreen('landing');
  }

  init();
})();
