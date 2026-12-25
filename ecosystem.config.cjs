// pm2-конфиг для запуска на VPS: pm2 start ecosystem.config.cjs
// Важно: только один процесс (fork), потому что лобби хранятся в памяти.
module.exports = {
  apps: [
    {
      name: 'burmaldiloq4d',
      script: 'local-server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '300M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        HOST: '127.0.0.1',
      },
    },
  ],
};
