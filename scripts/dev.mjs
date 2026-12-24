#!/usr/bin/env node
/**
 * `npm run dev`: starts the API, the storefront and the admin panel together, with labelled output.
 *
 *   api         http://localhost:<PORT> (node --watch, uses apps/api/.env; PORT there, default 4000)
 *   storefront  http://localhost:5173   (Vite, proxies /api to the API)
 *   admin       http://localhost:5175   (Vite, proxies /api and /media to the API)
 *
 * Both Vite servers are pointed at the API's real port (VITE_DEV_API_TARGET), so a PORT other than
 * 4000 in apps/api/.env no longer leaves the storefront and admin talking to nothing.
 *
 * Start a subset with: npm run dev -- api storefront
 * Ctrl+C stops all of them. If one server stops, the others keep running.
 *
 * Deliberately not started: the background worker (npm run worker -w apps/api) and any database command.
 * They act on whatever database apps/api/.env names, so run them yourself when you mean to.
 */
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { apiPort } from './dev-api-target.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const isWindows = process.platform === 'win32';

const API_PORT = apiPort();
const API_TARGET = process.env.VITE_DEV_API_TARGET || `http://localhost:${API_PORT}`;

const APPS = [
  { name: 'api', workspace: 'apps/api', port: API_PORT, color: 36 },
  { name: 'storefront', workspace: 'apps/storefront', port: 5173, color: 35 },
  { name: 'admin', workspace: 'apps/admin', port: 5175, color: 33 },
];

const wanted = process.argv.slice(2);
const unknown = wanted.filter((n) => !APPS.some((a) => a.name === n));
if (unknown.length) {
  console.error(`Unknown app: ${unknown.join(', ')}. Choose from: ${APPS.map((a) => a.name).join(', ')}.`);
  process.exit(1);
}
const apps = wanted.length ? APPS.filter((a) => wanted.includes(a.name)) : APPS;
const width = Math.max(...apps.map((a) => a.name.length));
const tag = (app) => `\x1b[${app.color}m${app.name.padEnd(width)}\x1b[0m |`;

/** True when something already listens on the port (IPv4 or IPv6 localhost). */
function portInUse(port) {
  const probe = (host) =>
    new Promise((resolve) => {
      const socket = net.connect({ port, host });
      socket.setTimeout(500);
      socket.once('connect', () => (socket.destroy(), resolve(true)));
      socket.once('timeout', () => (socket.destroy(), resolve(false)));
      socket.once('error', () => resolve(false));
    });
  return Promise.all([probe('127.0.0.1'), probe('::1')]).then((r) => r.some(Boolean));
}

// A busy port makes Vite silently move to the next one (which the API's CORS list does not allow)
// and makes the API fail to start, so stop early with a clear message instead.
const busy = [];
for (const app of apps) if (await portInUse(app.port)) busy.push(app);
if (busy.length) {
  for (const app of busy) console.error(`Port ${app.port} (${app.name}) is already in use. Stop whatever is using it, or start the others with: npm run dev -- <names>`);
  process.exit(1);
}

const children = new Map();
let stopping = false;

function pipeLines(stream, app, out) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop();
    for (const line of lines) out.write(`${tag(app)} ${line}\n`);
  });
  stream.on('end', () => pending && out.write(`${tag(app)} ${pending}\n`));
}

for (const app of apps) {
  // FORCE_COLOR keeps Vite's colours even though its output is piped.
  // On Windows npm is a .cmd file, which needs a shell; pass one command string (fixed text, no user input).
  const command = `npm run dev -w ${app.workspace}`;
  const child = spawn(isWindows ? command : 'npm', isWindows ? [] : command.split(' ').slice(1), {
    cwd: root,
    shell: isWindows,
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? '1', VITE_DEV_API_TARGET: API_TARGET },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.set(app.name, child);
  pipeLines(child.stdout, app, process.stdout);
  pipeLines(child.stderr, app, process.stderr);
  child.on('exit', (code, signal) => {
    children.delete(app.name);
    if (!stopping) {
      console.error(`${tag(app)} stopped (${signal ?? `exit code ${code}`}). The other servers keep running; Ctrl+C stops them.`);
    }
    if (children.size === 0) process.exit(stopping ? 0 : 1);
  });
}

console.log(apps.map((a) => `${tag(a)} http://localhost:${a.port}`).join('\n'));
console.log(`Storefront and admin send /api to ${API_TARGET}`);

function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const child of children.values()) {
    if (isWindows) {
      // npm runs through cmd.exe on Windows; end the whole process tree so no server is left behind.
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
