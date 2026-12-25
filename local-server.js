'use strict';

/**
 * Локальный/обычный Node.js-сервер: Express + статика + Socket.IO.
 * Именно этот файл запускается через `npm start` на VPS, Render, Docker и т.п.
 *
 * На Vercel он не используется: там статику отдаёт CDN из public/,
 * а Socket.IO обслуживает функция api/socket-io.mjs.
 */

const path = require('path');
const os = require('os');
const http = require('http');
const express = require('express');

const { attachLobbyServer, normalizeName, normalizeCode } = require('./src/lobby-core');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// Единый путь Socket.IO для локального сервера и Vercel.
// На Vercel функция доступна ровно по /api/socket-io (без вложенных путей),
// поэтому Socket.IO работает прямо на этом адресе: /api/socket-io/?EIO=4...
const SOCKET_PATH = '/api/socket-io';

function createServer() {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  const httpServer = http.createServer(app);
  const { io, lobbies, stopAllGameLoops } = attachLobbyServer(httpServer, {
    path: SOCKET_PATH,
    serveClient: false,
  });

  app.get('/healthz', (req, res) => {
    res.json({ ok: true, lobbies: lobbies.size, uptime: Math.round(process.uptime()) });
  });

  // no-cache заставляет браузер перепроверять JS/CSS при каждом запуске,
  // чтобы после обновления проекта не оставалась старая версия страницы.
  app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders(res) {
      res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  function close() {
    stopAllGameLoops();
    return new Promise((resolve) => {
      io.close(() => resolve());
    });
  }

  return { app, httpServer, io, lobbies, close, socketPath: SOCKET_PATH };
}

/** Печатает локальный и сетевые адреса, чтобы можно было зайти с телефона по IP. */
function printAddresses(port) {
  console.log(`\n  burmaldiloq4d.com — сервер запущен`);
  console.log(`  Локально:  http://localhost:${port}`);

  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name] || []) {
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      if (isIPv4 && !net.internal) {
        console.log(`  По сети:   http://${net.address}:${port}  (${name})`);
      }
    }
  }
  console.log('');
}

if (require.main === module) {
  const instance = createServer();

  instance.httpServer.listen(PORT, HOST, () => {
    printAddresses(PORT);
  });

  instance.httpServer.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`Порт ${PORT} уже занят. Запусти с другим портом: PORT=3001 npm start`);
    } else {
      console.error('Ошибка сервера:', error);
    }
    process.exit(1);
  });

  const shutdown = () => {
    instance.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createServer, normalizeName, normalizeCode, SOCKET_PATH };
