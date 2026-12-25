/**
 * WebSocket-функция для Vercel.
 *
 * Vercel вызывает её ровно по адресу /api/socket-io (вложенные пути вроде
 * /api/socket-io/socket.io платформа не маршрутизирует — проверено на деплое).
 * Поэтому Socket.IO и клиент используют один и тот же путь /api/socket-io:
 * браузер шлёт /api/socket-io/?EIO=4&transport=websocket, а Vercel передаёт
 * этот запрос функции. Только WebSocket — HTTP long-polling на Vercel не нужен.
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
  path: '/api/socket-io',
  serveClient: false,
});

// Vercel принимает экспортированный http.Server и сам обслуживает WebSocket upgrade.
export default httpServer;
