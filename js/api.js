// PetOS backend client. The app works fully offline; the optional backend adds cloud accounts, sync
// and Google Places results.
//
// Backend URL resolution (first match wins):
//   1. localStorage 'petos.api'          — per-browser override, e.g. for testing a self-hosted API
//   2. <meta name="petos-api" content>   — set at deploy time in index.html
//   3. http://localhost:8787             — when the frontend itself is served from localhost
// If none applies, API_BASE is '' and the app runs in demo / device-only mode: no network calls are
// made to any backend and cloud accounts are disabled in the UI.
function resolveApiBase() {
  try {
    const override = localStorage.getItem('petos.api');
    if (override) return override;
  } catch { /* storage unavailable */ }
  const meta = typeof document !== 'undefined' ? document.querySelector('meta[name="petos-api"]')?.content?.trim() : '';
  if (meta) return meta;
  const host = typeof location !== 'undefined' ? location.hostname : '';
  if (host === 'localhost' || host === '127.0.0.1') return 'http://localhost:8787';
  return '';
}
export const API_BASE = resolveApiBase().replace(/\/$/, '');
/** True when a PetOS backend is configured for this deployment. */
export const CLOUD_ENABLED = API_BASE !== '';
export const CLOUD_DISABLED_MESSAGE = 'Cloud accounts are disabled in this public demo because no PetOS backend is deployed.';

let health = null;
export async function backendStatus() {
  if (health) return health;
  if (!CLOUD_ENABLED) return (health = { ok: false, disabled: true });
  try {
    const r = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(6000) });
    health = r.ok ? await r.json() : { ok: false };
  } catch { health = { ok: false }; }
  return health;
}

export async function askBackend(question, pet, language) {
  const s = await backendStatus();
  if (!s.ok || !s.ai) return null;
  const petSummary = {
    name: pet.name, species: pet.species, breed: pet.breed, dob: pet.dob, weightKg: pet.weightKg,
    conditions: pet.conditions, allergies: pet.allergies, medications: pet.medications.map((m) => m.name),
  };
  try {
    const r = await fetch(`${API_BASE}/api/ask`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, pet: petSummary, language }),
      signal: AbortSignal.timeout(60000),
    });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// ---------- Accounts & cloud sync (optional backend) ----------
function token() {
  try { return JSON.parse(localStorage.getItem('petos.session'))?.token || null; } catch { return null; }
}

// Render's free tier sleeps; the first request can take ~40s. Auth calls use 60s.
export const AUTH_TIMEOUT = 60000;
export const DEFAULT_TIMEOUT = 12000;

async function call(path, { method = 'GET', body, timeout = DEFAULT_TIMEOUT, auth = true } = {}) {
  if (!CLOUD_ENABLED) {
    const err = new Error(CLOUD_DISABLED_MESSAGE);
    err.network = true;
    err.disabled = true;
    throw err;
  }
  const headers = { 'Content-Type': 'application/json' };
  const t = auth ? token() : null;
  if (t) headers.Authorization = `Bearer ${t}`;
  let r;
  try {
    r = await fetch(`${API_BASE}${path}`, {
      method, headers, body: body != null ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    const err = new Error(e?.name === 'TimeoutError' ? 'The server took too long to respond. Please try again.' : 'Could not reach the PetOS server. Check your connection.');
    err.network = true;
    throw err;
  }
  let json = null;
  try { json = await r.json(); } catch {}
  if (!r.ok) {
    const err = new Error(json?.error || `Request failed (${r.status})`);
    err.status = r.status;
    throw err;
  }
  return json || {};
}

export const register = ({ username, email, phone, password, displayName }) =>
  call('/api/auth/register', { method: 'POST', body: { username, email, phone, password, displayName }, timeout: AUTH_TIMEOUT, auth: false });
export const login = ({ login: id, password }) =>
  call('/api/auth/login', { method: 'POST', body: { login: id, password }, timeout: AUTH_TIMEOUT, auth: false });
export const me = () => call('/api/me');
export const updateMe = (patch) => call('/api/me', { method: 'PUT', body: patch });
export const deleteMe = () => call('/api/me', { method: 'DELETE', timeout: AUTH_TIMEOUT });
export const getData = () => call('/api/data', { timeout: AUTH_TIMEOUT });
export const putData = (data, updatedAt) => call('/api/data', { method: 'PUT', body: { data, updatedAt } });
