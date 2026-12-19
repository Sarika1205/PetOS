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
