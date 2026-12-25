# Универсальный образ для любого Docker-хостинга (VPS, Coolify, Dokploy, Fly.io, Koyeb, Cloud Run и т.п.).
# Порт берётся из переменной PORT, которую обычно задаёт сам хостинг (по умолчанию 3000).
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Сначала только манифесты — слой с зависимостями кэшируется между сборками.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Только то, что нужно серверу в рантайме.
COPY local-server.js ./
COPY src ./src
COPY public ./public

# Приложение не пишет на диск, поэтому работаем не от root.
USER node

ENV HOST=0.0.0.0
ENV PORT=3000
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

CMD ["node", "local-server.js"]
