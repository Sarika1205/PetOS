// PetOS API — zero-cost backend (Render free tier).
// - Accounts (bcrypt + JWT), per-user data sync (whole app state, last-write-wins).
// - Storage: Postgres when DATABASE_URL is set (e.g. Neon free tier), else a local JSON file
//   (EPHEMERAL on Render free — wiped on every redeploy/restart).
// - /api/ask uses ONLY the local evidence engine (../js/engine.js). No paid AI, no external calls.
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { answer, ABSTAIN, cite } from '../js/engine.js';
import { KB } from '../js/kb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8787;
const ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_DATA_BYTES = 4 * 1024 * 1024;

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[warn] JWT_SECRET not set — using a random secret; all tokens become invalid on restart.');
}

// ---------------------------------------------------------------- storage adapters
function publicUser(u) {
  return u ? { id: u.id, username: u.username, email: u.email, phone: u.phone || '', displayName: u.displayName || u.username, createdAt: u.createdAt } : null;
}

class ConflictError extends Error {}

async function makePgStore(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 5 });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      display_name TEXT,
      pass_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS user_data (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );`);
  const row = (r) => r && { id: r.id, username: r.username, email: r.email, phone: r.phone, displayName: r.display_name, passHash: r.pass_hash, createdAt: new Date(r.created_at).toISOString() };
  return {
    kind: 'postgres',
    async findByLogin(login) {
      const r = await pool.query('SELECT * FROM users WHERE username = $1 OR email = $1 LIMIT 1', [login]);
      return row(r.rows[0]);
    },
    async byId(id) { return row((await pool.query('SELECT * FROM users WHERE id = $1', [id])).rows[0]); },
    async exists(username, email, exceptId = '') {
      const r = await pool.query('SELECT username, email FROM users WHERE (username = $1 OR email = $2) AND id <> $3', [username, email, exceptId]);
      return r.rows[0] ? (r.rows[0].username === username ? 'username' : 'email') : null;
    },
    async create(u) {
      try {
        await pool.query('INSERT INTO users (id, username, email, phone, display_name, pass_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [u.id, u.username, u.email, u.phone, u.displayName, u.passHash, u.createdAt]);
      } catch (e) { if (e.code === '23505') throw new ConflictError('username or email already registered'); throw e; }
      return u;
    },
    async update(id, p) {
      try {
        await pool.query('UPDATE users SET display_name = $2, email = $3, phone = $4 WHERE id = $1', [id, p.displayName, p.email, p.phone]);
      } catch (e) { if (e.code === '23505') throw new ConflictError('email already registered'); throw e; }
      return this.byId(id);
    },
    async remove(id) { await pool.query('DELETE FROM users WHERE id = $1', [id]); },
    async getData(id) {
      const r = (await pool.query('SELECT data, updated_at FROM user_data WHERE user_id = $1', [id])).rows[0];
      return r ? { data: r.data, updatedAt: new Date(r.updated_at).toISOString() } : { data: null, updatedAt: null };
    },
    async putData(id, data, updatedAt) {
      await pool.query(`INSERT INTO user_data (user_id, data, updated_at) VALUES ($1, $2, $3)
        ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`, [id, JSON.stringify(data), updatedAt]);
    },
  };
}

async function makeFileStore(file) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  let db = { users: [], data: {} };
  try { db = JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  db.users ||= []; db.data ||= {};
  let chain = Promise.resolve();
  const save = () => (chain = chain.then(async () => {
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db));
    await fs.rename(tmp, file);
  }));
  return {
    kind: 'file',
    async findByLogin(login) { return db.users.find((u) => u.username === login || u.email === login) || null; },
    async byId(id) { return db.users.find((u) => u.id === id) || null; },
    async exists(username, email, exceptId = '') {
      const u = db.users.find((x) => x.id !== exceptId && (x.username === username || x.email === email));
      return u ? (u.username === username ? 'username' : 'email') : null;
    },
    async create(u) {
      if (await this.exists(u.username, u.email)) throw new ConflictError('username or email already registered');
      db.users.push(u); await save(); return u;
    },
    async update(id, p) {
      const u = db.users.find((x) => x.id === id); if (!u) return null;
      if (await this.exists('\u0000', p.email, id)) throw new ConflictError('email already registered');
      Object.assign(u, { displayName: p.displayName, email: p.email, phone: p.phone }); await save(); return u;
    },
    async remove(id) { db.users = db.users.filter((u) => u.id !== id); delete db.data[id]; await save(); },
    async getData(id) { return db.data[id] || { data: null, updatedAt: null }; },
    async putData(id, data, updatedAt) { db.data[id] = { data, updatedAt }; await save(); },
  };
}

const store = process.env.DATABASE_URL
  ? await makePgStore(process.env.DATABASE_URL)
  : await makeFileStore(process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json'));
if (store.kind === 'file') console.warn('[warn] DATABASE_URL not set — using backend/data/db.json. This is EPHEMERAL on Render free (lost on redeploy/restart). Set DATABASE_URL (e.g. Neon free Postgres).');

// ---------------------------------------------------------------- validation
const RE_USER = /^[a-z0-9_.]{3,30}$/;
const RE_EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
const RE_PHONE = /^\+?\d{7,15}$/;
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const normPhone = (v) => str(v).replace(/[\s\-()]/g, '');

function validateProfile({ email, phone, displayName }) {
  if (!RE_EMAIL.test(email) || email.length > 254) return 'valid email required';
  if (phone && !RE_PHONE.test(phone)) return 'phone must be 7-15 digits (optional leading +)';
  if (displayName.length > 60) return 'displayName max 60 characters';
  return null;
}

// ---------------------------------------------------------------- app
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Strict-Transport-Security': 'max-age=15552000; includeSubDomains',
    'Cache-Control': 'no-store',
  });
  next();
});
app.use(cors({ origin: ORIGINS.includes('*') ? true : ORIGINS, allowedHeaders: ['Content-Type', 'Authorization'], methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'] }));
app.use(express.json({ limit: '5mb' }));

function rateLimiter(max, windowMs) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.every((t) => now - t > windowMs)) hits.delete(k); }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    const list = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
    list.push(now); hits.set(req.ip, list);
    if (list.length > max) return res.status(429).json({ error: 'too many attempts, try again later' });
    next();
  };
}
const loginLimit = rateLimiter(10, 15 * 60 * 1000);
const registerLimit = rateLimiter(10, 15 * 60 * 1000);
const askLimit = rateLimiter(60, 10 * 60 * 1000);

const DUMMY_HASH = bcrypt.hashSync('petos-dummy-password', 10); // equalises timing for unknown users
const sign = (u) => jwt.sign({ sub: u.id }, JWT_SECRET, { expiresIn: '30d' });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const auth = wrap(async (req, res, next) => {
  const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  if (!m) return res.status(401).json({ error: 'not signed in' });
  let payload;
  try { payload = jwt.verify(m[1], JWT_SECRET); } catch { return res.status(401).json({ error: 'session expired, please sign in again' }); }
  const user = await store.byId(payload.sub);
  if (!user) return res.status(401).json({ error: 'account not found' });
  req.user = user;
  next();
});

app.get('/', (_req, res) => res.json({ name: 'PetOS API', docs: 'see backend/README.md', health: '/api/health' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, ai: false, mode: 'local', storage: store.kind, sources: KB.length, places: !!process.env.GOOGLE_MAPS_API_KEY }));
app.get('/api/kb', (_req, res) => res.json(KB));

// ---- auth
app.post('/api/auth/register', registerLimit, wrap(async (req, res) => {
  const b = req.body || {};
  const username = str(b.username).toLowerCase();
  const email = str(b.email).toLowerCase();
  const phone = normPhone(b.phone);
  const password = typeof b.password === 'string' ? b.password : '';
  const displayName = str(b.displayName) || username;
  if (!RE_USER.test(username)) return res.status(400).json({ error: 'username must be 3-30 characters: a-z, 0-9, _ or .' });
  const bad = validateProfile({ email, phone, displayName });
  if (bad) return res.status(400).json({ error: bad });
  if (password.length < 8 || password.length > 200) return res.status(400).json({ error: 'password must be at least 8 characters' });
  const taken = await store.exists(username, email);
  if (taken) return res.status(409).json({ error: `${taken} already registered` });
  const user = { id: crypto.randomUUID(), username, email, phone, displayName, passHash: await bcrypt.hash(password, 10), createdAt: new Date().toISOString() };
  try { await store.create(user); } catch (e) { if (e instanceof ConflictError) return res.status(409).json({ error: e.message }); throw e; }
  res.status(201).json({ token: sign(user), user: publicUser(user) });
}));

app.post('/api/auth/login', loginLimit, wrap(async (req, res) => {
  const b = req.body || {};
  const login = str(b.login ?? b.username ?? b.email).toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  if (!login || !password) return res.status(400).json({ error: 'login and password required' });
  const user = await store.findByLogin(login);
  const ok = user ? await bcrypt.compare(password, user.passHash) : (await bcrypt.compare(password, DUMMY_HASH), false);
  if (!ok) return res.status(401).json({ error: 'wrong username/email or password' });
  res.json({ token: sign(user), user: publicUser(user) });
}));

// ---- account
app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.put('/api/me', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const next = {
    displayName: b.displayName !== undefined ? str(b.displayName) || req.user.username : req.user.displayName,
    email: b.email !== undefined ? str(b.email).toLowerCase() : req.user.email,
    phone: b.phone !== undefined ? normPhone(b.phone) : req.user.phone || '',
  };
  const bad = validateProfile(next);
  if (bad) return res.status(400).json({ error: bad });
  try { res.json({ user: publicUser(await store.update(req.user.id, next)) }); }
  catch (e) { if (e instanceof ConflictError) return res.status(409).json({ error: e.message }); throw e; }
}));

app.delete('/api/me', auth, wrap(async (req, res) => { await store.remove(req.user.id); res.json({ ok: true }); }));

// ---- data sync (whole app state, last-write-wins)
app.get('/api/data', auth, wrap(async (req, res) => res.json(await store.getData(req.user.id))));

app.put('/api/data', auth, wrap(async (req, res) => {
  const { data, updatedAt } = req.body || {};
  if (data === undefined || typeof data !== 'object') return res.status(400).json({ error: 'data object required' });
  if (Buffer.byteLength(JSON.stringify(data)) > MAX_DATA_BYTES) return res.status(413).json({ error: 'data too large (max 4 MB) — remove some photos/attachments' });
  const t = updatedAt ? new Date(updatedAt) : new Date();
  const stamp = (isNaN(t) ? new Date() : t).toISOString();
  await store.putData(req.user.id, data, stamp);
  res.json({ updatedAt: stamp });
}));

// ---- ask: local evidence engine only (no paid AI)
app.post('/api/ask', askLimit, (req, res) => {
  const { question, pet = {} } = req.body || {};
  if (typeof question !== 'string' || !question.trim() || question.length > 2000) return res.status(400).json({ error: 'question required (max 2000 chars)' });
  const species = pet.species === 'cat' ? 'cat' : 'dog';
  const local = answer(question, { species, name: String(pet.name || 'your pet').slice(0, 40) });
  const sources = local.evidence.map((d, i) => ({ n: i + 1, id: d.id, citation: cite(d), url: d.url, reviewStatus: d.reviewStatus, lastVerified: d.lastVerified }));
  res.json({ mode: 'local', emergency: local.emergency, abstained: local.abstained, sources, unknowns: local.unknowns, text: local.abstained ? ABSTAIN : null });
});

// ---- nearby places: Google Places API (New), only if GOOGLE_MAPS_API_KEY is set.
// Results are cached ~6 h per (category, ~1 km cell) to stay inside Google's free monthly quota.
// The client always also queries OpenStreetMap, so the app works with no key at all.
const GKEY = process.env.GOOGLE_MAPS_API_KEY || '';
const placesLimit = rateLimiter(40, 10 * 60 * 1000);
const placesCache = new Map();
const PLACE_QUERIES = {
  vet: [{ type: 'veterinary_care' }, { text: 'veterinary hospital' }, { text: 'pet clinic' }],
  meds: [{ text: 'veterinary medical store' }, { text: 'pet pharmacy' }, { text: 'veterinary medicines shop' }],
  shop: [{ type: 'pet_store' }, { text: 'pet food shop' }],
  groom: [{ text: 'pet grooming' }],
  board: [{ text: 'pet boarding' }, { text: 'dog daycare' }],
};
const FIELDS = ['id', 'displayName', 'formattedAddress', 'location', 'rating', 'userRatingCount', 'nationalPhoneNumber',
  'internationalPhoneNumber', 'googleMapsUri', 'websiteUri', 'currentOpeningHours.openNow', 'regularOpeningHours.weekdayDescriptions', 'businessStatus'];
const distKm = (a, b) => { const R = 6371, r = (d) => d * Math.PI / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };

async function gPlaces(q, lat, lng, radiusM) {
  const circle = { center: { latitude: lat, longitude: lng }, radius: radiusM };
  const url = q.type ? 'https://places.googleapis.com/v1/places:searchNearby' : 'https://places.googleapis.com/v1/places:searchText';
  const body = q.type
    ? { includedTypes: [q.type], maxResultCount: 20, rankPreference: 'DISTANCE', locationRestriction: { circle } }
    : { textQuery: q.text, pageSize: 20, locationBias: { circle } };
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(12000), headers: {
    'Content-Type': 'application/json', 'X-Goog-Api-Key': GKEY, 'X-Goog-FieldMask': FIELDS.map((f) => 'places.' + f).join(',') }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`google ${r.status}`);
  return (await r.json()).places || [];
}

app.get('/api/places', placesLimit, wrap(async (req, res) => {
  if (!GKEY) return res.json({ configured: false, places: [] });
  const lat = +req.query.lat, lng = +req.query.lng, cat = String(req.query.cat || 'vet');
  const km = Math.min(Math.max(+req.query.km || 10, 1), 40);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !PLACE_QUERIES[cat]) return res.status(400).json({ error: 'lat, lng, cat required' });
  const key = `${cat}:${lat.toFixed(2)}:${lng.toFixed(2)}:${km}`;
  const hit = placesCache.get(key);
  if (hit && Date.now() - hit.t < 6 * 3600e3) return res.json({ configured: true, cached: true, places: hit.places });
  const results = await Promise.allSettled(PLACE_QUERIES[cat].map((q) => gPlaces(q, lat, lng, km * 1000)));
  const seen = new Map();
  for (const r of results) if (r.status === 'fulfilled') for (const p of r.value) {
    if (!p.location || seen.has(p.id) || p.businessStatus === 'CLOSED_PERMANENTLY') continue;
    const loc = { lat: p.location.latitude, lng: p.location.longitude };
    const dist = distKm({ lat, lng }, loc);
    if (dist > km) continue; // never return far-away places (e.g. another city)
    seen.set(p.id, { id: 'g/' + p.id, source: 'google', name: p.displayName?.text || 'Unnamed', ...loc, dist,
      address: p.formattedAddress || '', phone: p.internationalPhoneNumber || p.nationalPhoneNumber || '',
      rating: p.rating ?? null, reviews: p.userRatingCount ?? 0, openNow: p.currentOpeningHours?.openNow ?? null,
      hours: p.regularOpeningHours?.weekdayDescriptions || [], website: p.websiteUri || '', mapsUrl: p.googleMapsUri || '' });
  }
  if (!seen.size && results.every((r) => r.status === 'rejected')) return res.status(502).json({ error: 'places provider unavailable' });
  const places = [...seen.values()].sort((a, b) => a.dist - b.dist);
  placesCache.set(key, { t: Date.now(), places });
  if (placesCache.size > 2000) placesCache.delete(placesCache.keys().next().value);
  res.json({ configured: true, places });
}));

app.use((_req, res) => res.status(404).json({ error: 'not found' }));
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'request too large (max 5 MB)' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'server error' });
});

app.listen(PORT, () => console.log(`PetOS API on :${PORT} (storage: ${store.kind}, AI: local evidence engine only)`));
