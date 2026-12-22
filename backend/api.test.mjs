// Integration test: boots the real server with file storage in a temp dir and exercises the HTTP API.
// Run with `npm test` inside backend/ (needs `npm ci` first).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(path.join(tmpdir(), 'petos-api-'));
let server;

async function api(p, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}

before(async () => {
  const env = { ...process.env, PORT: String(PORT), JWT_SECRET: 'test-only-secret', DATA_FILE: path.join(dir, 'db.json') };
  delete env.DATABASE_URL;
  delete env.GOOGLE_MAPS_API_KEY;
  server = spawn(process.execPath, [path.join(here, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

after(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

test('health reports file storage and no paid AI', async () => {
  const { status, json } = await api('/api/health');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.ai, false);
  assert.equal(json.storage, 'file');
});

test('register → login → me → data round-trip', async () => {
  const user = { username: 'priya', email: 'priya@example.com', phone: '+91 98765 43210', password: 'correct horse' };
  const reg = await api('/api/auth/register', { method: 'POST', body: user });
  assert.equal(reg.status, 201);
  assert.equal(reg.json.user.username, 'priya');
  assert.equal(reg.json.user.passHash, undefined, 'password hash is never returned');

  const dup = await api('/api/auth/register', { method: 'POST', body: user });
  assert.equal(dup.status, 409);

  const bad = await api('/api/auth/login', { method: 'POST', body: { login: 'priya', password: 'wrong password' } });
  assert.equal(bad.status, 401);

  const { json: { token } } = await api('/api/auth/login', { method: 'POST', body: { login: 'PRIYA@example.com', password: user.password } });
  assert.ok(token);

  const me = await api('/api/me', { token });
  assert.equal(me.json.user.email, 'priya@example.com');

  const stamp = '2026-12-01T10:00:00.000Z';
  const put = await api('/api/data', { method: 'PUT', token, body: { data: { pets: [{ name: 'Bruno' }] }, updatedAt: stamp } });
  assert.equal(put.json.updatedAt, stamp);
  const get = await api('/api/data', { token });
  assert.deepEqual(get.json, { data: { pets: [{ name: 'Bruno' }] }, updatedAt: stamp });

  const del = await api('/api/me', { method: 'DELETE', token });
  assert.equal(del.status, 200);
  assert.equal((await api('/api/me', { token })).status, 401);
});

test('protected routes reject missing or forged tokens', async () => {
  assert.equal((await api('/api/data')).status, 401);
  assert.equal((await api('/api/data', { token: 'not-a-jwt' })).status, 401);
});

test('input validation', async () => {
  const r = await api('/api/auth/register', { method: 'POST', body: { username: 'x', email: 'bad', password: 'short' } });
  assert.equal(r.status, 400);
  assert.equal((await api('/api/ask', { method: 'POST', body: { question: '' } })).status, 400);
});

test('/api/ask uses the local evidence engine', async () => {
  const r = await api('/api/ask', { method: 'POST', body: { question: 'my dog ate chocolate', pet: { species: 'dog', name: 'Bruno' } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, 'local');
  assert.ok(r.json.emergency.includes('possible poisoning'));
});
