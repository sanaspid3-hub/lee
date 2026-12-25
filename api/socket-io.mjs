/**
 * WebSocket-функция для Vercel.
 *
 * Vercel вызывает её по адресу /api/socket-io и срезает префикс /api/socket-io,
 * поэтому внутри функции Socket.IO работает с обычным путём /socket.io.
 * Клиент (public/client.js) подключается к path: '/api/socket-io/socket.io'
 * только через WebSocket — Vercel Functions не поддерживают HTTP long-polling.
 *
 * Лобби хранятся в памяти инстанса функции. Это ок для игры с друзьями,
 * но на бесплатном тарифе Vercel соединение живёт до 300 секунд (лимит функции).
 */

import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { attachLobbyServer } = require('../src/lobby-core');

const httpServer = http.createServer((request, response) => {
  // Обычный HTTP-запрос к функции (не WebSocket upgrade) — короткий JSON-ответ.
  response.statusCode = 200;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify({ ok: true, service: 'socket-io', transport: 'websocket' }));
});

attachLobbyServer(httpServer, {
  path: '/socket.io',
  serveClient: false,
});

// Vercel принимает экспортированный http.Server и сам обслуживает WebSocket upgrade.
export default httpServer;
