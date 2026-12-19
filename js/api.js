// PetOS backend client. The app works fully offline; the backend adds Claude-generated explanations
// constrained to the same retrieved evidence. Override the URL with localStorage 'petos.api'.
const DEFAULT_API = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
  ? 'http://localhost:8787'
  : 'https://petos-api.onrender.com';
export const API_BASE = (localStorage.getItem('petos.api') || DEFAULT_API).replace(/\/$/, '');

let health = null;
export async function backendStatus() {
  if (health) return health;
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

// ---------- Accounts & cloud sync (free Render backend) ----------
function token() {
  try { return JSON.parse(localStorage.getItem('petos.session'))?.token || null; } catch { return null; }
}

// Render's free tier sleeps; the first request can take ~40s. Auth calls use 60s.
export const AUTH_TIMEOUT = 60000;
export const DEFAULT_TIMEOUT = 12000;

async function call(path, { method = 'GET', body, timeout = DEFAULT_TIMEOUT, auth = true } = {}) {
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
