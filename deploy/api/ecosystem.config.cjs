// PM2 process file for the Sakhi Cart API and its background worker on a Linux server (no Docker).
// Installed with each release at /srv/sakhicart/api/current/deploy/api/ecosystem.config.cjs; started by
// deploy/api/remote-release.sh with `pm2 startOrReload`. See docs/PRODUCTION_DEPLOYMENT.md.
//
//   sakhicart-api      the HTTP API on 127.0.0.1:4000 (Nginx proxies to it). RUN_JOBS=false: it answers requests only.
//   sakhicart-worker   the background jobs (stock holds, payment sweep, ledger, notifications, reminders). One instance.
//
// Secrets are NOT here: the API reads apps/api/.env, which each release links to /etc/sakhicart/api.env (mode 600).
// Values set below override that file.
//
// Why fork mode with one API instance: the rate limiter counts in memory per process, so several instances would each
// allow the full limit. One Node process comfortably serves the expected MVP traffic; Nginx adds its own limit on the
// sign-in endpoints. To scale out, move the rate-limit store to Redis first (docs/OPERATIONS_CHECKLIST.md, known issues).
const path = require('node:path');

const API_DIR = path.resolve(__dirname, '../../apps/api');

module.exports = {
  apps: [
    {
      name: 'sakhicart-api',
      cwd: API_DIR,
      script: 'src/server.js',
      exec_mode: 'fork',
      instances: 1,
      env: { NODE_ENV: 'production', RUN_JOBS: 'false', PORT: '4000', HOST: '127.0.0.1' },
      // server.js drains connections and closes the database pool on SIGINT/SIGTERM within 10 s.
      kill_timeout: 15_000,
      listen_timeout: 20_000,
      max_memory_restart: '600M',
      restart_delay: 2_000,
      exp_backoff_restart_delay: 200,
      max_restarts: 20,
      time: true,
      merge_logs: true,
      out_file: '/var/log/sakhicart/api.out.log',
      error_file: '/var/log/sakhicart/api.err.log',
    },
    {
      name: 'sakhicart-worker',
      cwd: API_DIR,
      script: 'src/worker.js',
      exec_mode: 'fork',
      instances: 1,
      env: { NODE_ENV: 'production', WORKER_HEALTH_PORT: '4001' },
      // worker.js waits up to 30 s for a running job (a payment sweep, a batch of e-mails) before exiting.
      kill_timeout: 35_000,
      max_memory_restart: '400M',
      restart_delay: 5_000,
      exp_backoff_restart_delay: 500,
      max_restarts: 20,
      time: true,
      merge_logs: true,
      out_file: '/var/log/sakhicart/worker.out.log',
      error_file: '/var/log/sakhicart/worker.err.log',
    },
  ],
};
