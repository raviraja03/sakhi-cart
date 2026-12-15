#!/usr/bin/env node
// Starts a throwaway local PostgreSQL (real PostgreSQL binaries via the embedded-postgres package) for
// developers who do not have Docker or a system PostgreSQL. Data lives in apps/api/.local-postgres (git-ignored).
//   npm run db:local -w apps/api            -> listens on 127.0.0.1:55432 (override with LOCAL_PG_PORT)
// Matches .env.example: DATABASE_URL=postgres://sakhi:sakhi_local_dev@127.0.0.1:55432/sakhi_cart
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '..', '.local-postgres');
const port = Number(process.env.LOCAL_PG_PORT ?? 55432);
const database = process.env.LOCAL_PG_DATABASE ?? 'sakhi_cart';
const initialised = fs.existsSync(path.join(dataDir, 'PG_VERSION'));

const pgServer = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'sakhi',
  password: 'sakhi_local_dev', // local development only; never reuse outside this machine
  port,
  persistent: true,
  // UTF-8 regardless of the machine's locale (on Windows initdb would otherwise pick WIN1252).
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
  onError: (e) => console.error(e),
});

if (!initialised) await pgServer.initialise();
await pgServer.start();
if (!initialised) {
  const client = pgServer.getPgClient();
  await client.connect();
  await client.query(`CREATE DATABASE "${database}" WITH ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
  await client.end();
}

console.log(`Local PostgreSQL ready: postgres://sakhi:***@127.0.0.1:${port}/${database}  (Ctrl+C to stop)`);

const stop = async () => {
  await pgServer.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
