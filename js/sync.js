// PetOS cloud sync — only for session.mode === 'cloud'. Last-write-wins on whole state. Never throws.
import { store } from './store.js';
import { getData, putData, CLOUD_ENABLED } from './api.js';

let status = { state: 'idle', text: '', at: null };
const listeners = new Set();
let started = false, timer = null, applying = false, inFlight = null;

function setStatus(state, text) {
  status = { state, text, at: new Date().toISOString() };
  try {
    const el = document.getElementById('sync-status');
    if (el) { el.textContent = text; el.dataset.state = state; el.title = `Sync: ${text}`; }
  } catch {}
  listeners.forEach((f) => { try { f(status); } catch {} });
}
export const getSyncStatus = () => status;
export function onSyncStatus(f) { listeners.add(f); return () => listeners.delete(f); }
const isCloud = () => CLOUD_ENABLED && store.session?.mode === 'cloud' && !!store.session?.token;

async function push() {
  if (!isCloud()) return false;
  if (inFlight) { try { await inFlight; } catch {} }
  setStatus('saving', 'Saving…');
  inFlight = (async () => {
    try {
      const st = store.state;
      if (!st.updatedAt) st.updatedAt = new Date().toISOString();
      await putData(st, st.updatedAt);
      setStatus('ok', 'Synced');
      return true;
    } catch (e) {
      if (e?.status === 401) setStatus('error', 'Session expired — sign in again');
      else if (e?.status === 413) setStatus('error', 'Data too large to sync (photos?)');
      else setStatus('offline', navigator.onLine === false ? 'Offline — saved on device' : 'Not synced — will retry');
      return false;
    } finally { inFlight = null; }
  })();
  return inFlight;
}

async function pull() {
  setStatus('saving', 'Checking cloud…');
  const res = await getData();
  const server = res?.data;
  const serverAt = res?.updatedAt || server?.updatedAt || null;
  const localAt = store.state.updatedAt || null;
  if (server && serverAt && (!localAt || new Date(serverAt) > new Date(localAt))) {
    applying = true;
    try { store.replaceState({ ...server, updatedAt: serverAt }); } finally { applying = false; }
    setStatus('ok', 'Synced');
    try { window.dispatchEvent(new HashChangeEvent('hashchange')); } catch {}
    return 'pulled';
  }
  if (!server || !serverAt || new Date(localAt) > new Date(serverAt)) { await push(); return 'pushed'; }
  setStatus('ok', 'Synced');
  return 'same';
}

/** Manual "Sync now": pull newer server data, otherwise push local. Resolves to a short result string. */
export async function syncNow() {
  if (!isCloud()) return 'not-cloud';
  try { return await pull(); } catch (e) {
    setStatus(e?.status === 401 ? 'error' : 'offline', e?.status === 401 ? 'Session expired — sign in again' : 'Not synced — will retry');
    return 'error';
  }
}

export function startSync() {
  try {
    if (started) return;
    started = true;
    const mode = store.session?.mode;
    if (mode === 'cloud' && !CLOUD_ENABLED) { setStatus('local', 'Cloud sync unavailable — saved on this device'); return; }
    if (mode !== 'cloud') { setStatus('local', mode === 'demo' ? 'Demo — not synced' : mode === 'local' ? 'This device only' : ''); return; }
    syncNow();
    store.subscribe(() => {
      if (applying) return;
      clearTimeout(timer);
      setStatus('pending', 'Unsaved changes…');
      timer = setTimeout(() => { push(); }, 2000);
    });
    window.addEventListener('online', () => push());
  } catch { /* never throw */ }
}
