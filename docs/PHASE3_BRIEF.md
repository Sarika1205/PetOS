# PetOS phase 3 brief — accounts, pets, records, alerts, map, on-device SLM. ZERO COST.

Read docs/MODULE_CONTRACT.md first (module contract, design system, safety rules). Then js/store.js, js/app.js, js/ui.js.
HARD DEADLINE: finish within 10 minutes. Write only your own files. No git. `node --check` your JS.
This is animal health: be cautious, never invent medical facts or doses; label provenance.

## Store (already implemented in js/store.js — do NOT edit it)
- `session` (export) = JSON from localStorage 'petos.session' = { token|null, user:{id, username, email, phone, displayName}, mode:'cloud'|'local'|'demo' } or null.
- `store.session`, `store.isDemo`, `store.pet` (may be NULL when the account has no pets), `store.state.pets`.
- `store.addPet(data)` → creates via `newPet(data)` (fields below), sets active, audits. `store.updatePet(id, patch)`, `store.removePet(id)`, `store.setPet(id)`.
- `store.replaceState(nextState)` (used by sync), `store.login(sess)` (saves session + reload), `store.logout()`.
- `newPet` fields: id,name,species('dog'|'cat'|'bird'|'rabbit'|'fish'|'other'),breed,sex,dob,weightKg,avatar,color,microchip,photo(dataURL|null),notes,diet,
  conditions[],allergies[],medications[],vaccines[],records[],vet{name,clinic,phone},baseline,baselineSource,logs[],memory[],timeline[],sounds[],analyses[],chats[],plan,training[],createdAt.
- Data shapes for health (records agent owns the UI; others read them):
  - vaccines[]: { id, name, date (given, YYYY-MM-DD), due (next due), batch?, clinic?, vet?, source:'owner'|'vet', notes? }
  - medications[]: { id, name, purpose?, dose (free text EXACTLY as written by the vet — PetOS never suggests doses), schedule (text), times:['08:00','20:00'], startDate, endDate?, prescribedBy?, active:true, source:'vet'|'owner', taken:{ 'YYYY-MM-DD': ['08:00'] } }
  - records[]: { id, date, type:'vet-visit'|'lab'|'surgery'|'symptom'|'weight'|'deworming'|'flea-tick'|'dental'|'other', title, details, vet?, attachments:[{name, type, dataUrl}], source:'owner'|'vet' }
  - also push a summary to pet.timeline when adding a record/vaccine.

## Backend API contract (Render, Express) — base URL from js/api.js `API_BASE`
- POST /api/auth/register {username, email, phone, password, displayName?} → 201 {token, user}
- POST /api/auth/login {login (username OR email), password} → {token, user}
- GET /api/me (Authorization: Bearer) → {user};  PUT /api/me {displayName,email,phone} → {user};  DELETE /api/me → {ok}
- GET /api/data → {data|null, updatedAt};  PUT /api/data {data, updatedAt} → {updatedAt}   (data = whole store.state; last-write-wins; max 4 MB)
- GET /api/health, GET /api/kb, POST /api/ask (local evidence engine only — no paid AI).
- Errors: {error:'message'} with 4xx.

## New routes (app.js already wired; module files are yours): auth, account, pets, records, places
CSS file per module: css/<id>.css (already linked in index.html). `js/alerts.js` must export `mountBell(el)` (app.js calls it on every route) and `computeAlerts(state)`.
