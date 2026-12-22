# PetOS API (zero cost)

Express 5 backend for PetOS. No paid AI: `/api/ask` runs only the local evidence engine (`../js/engine.js`).
Accounts use bcrypt (cost 10) + JWT (30-day expiry). Each user's whole app state is stored as one JSON document (last-write-wins, max 4 MB).

## Endpoints
All errors are `{ "error": "message" }` with a 4xx/5xx status. Authenticated routes need `Authorization: Bearer <token>`.

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/health` | – | `{ ok, ai:false, mode:'local', storage:'postgres'\|'file', sources }` |
| GET | `/api/kb` | – | evidence library (array) |
| POST | `/api/ask` | `{ question, pet:{species,name} }` | `{ mode:'local', emergency[], abstained, sources[], unknowns[], text }` (text = abstain message or null) |
| POST | `/api/auth/register` | `{ username, email, phone?, password, displayName? }` | 201 `{ token, user }` |
| POST | `/api/auth/login` | `{ login (username or email), password }` | `{ token, user }` |
| GET | `/api/me` | – | `{ user }` |
| PUT | `/api/me` | `{ displayName?, email?, phone? }` | `{ user }` |
| DELETE | `/api/me` | – | `{ ok:true }` (deletes the account and all its data) |
| GET | `/api/data` | – | `{ data \| null, updatedAt }` |
| PUT | `/api/data` | `{ data, updatedAt }` | `{ updatedAt }` |

`user` = `{ id, username, email, phone, displayName, createdAt }`.

Validation: username 3-30 chars `[a-z0-9_.]` (lower-cased), valid email, phone optional 7-15 digits with optional leading `+` (spaces/dashes stripped), password at least 8 chars. Username and email are unique (case-insensitive) → 409 on clash.
Limits: login 10 attempts / 15 min / IP, register 10 / 15 min / IP, ask 60 / 10 min / IP, JSON body 5 MB.

## Environment
| Var | Purpose |
|---|---|
| `PORT` | set by Render (default 8787 locally) |
| `JWT_SECRET` | token signing secret (render.yaml generates it). If unset, a random one is used and tokens die on restart. |
| `DATABASE_URL` | Postgres connection string. If unset, data goes to `backend/data/db.json`, which is **wiped on every Render free restart/redeploy**. |
| `ALLOWED_ORIGINS` | comma-separated CORS origins, or `*` |
| `GOOGLE_MAPS_API_KEY` | optional. Enables Google Places results (ratings, phones, open-now) in **Nearby**. In Google Cloud: enable "Places API (New)", restrict the key to that API, and set a daily quota cap so you stay in the free monthly allowance. Results are cached 6 h. |

Tables (`users`, `user_data`) are created automatically on boot.

## Free Postgres with Neon (so accounts survive restarts)
1. Go to https://neon.tech and sign up (free plan, no card).
2. Create a project (any name, pick the region nearest you, e.g. Singapore / AWS ap-southeast-1).
3. On the project dashboard click **Connect**, and copy the connection string (`postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require`).
4. Render dashboard → service **petos-api** → **Environment** → add `DATABASE_URL` = that string → Save (Render redeploys).
5. Check `https://<your-service>.onrender.com/api/health` shows `"storage":"postgres"`.

## Deploy on Render (free)
1. Push the repo to GitHub.
2. Render → **New → Blueprint** → pick the repo; it reads `render.yaml` (service `petos-api`, free plan, Node 22).
3. When asked, paste `DATABASE_URL` (from Neon). `JWT_SECRET` is generated automatically.
4. After deploy, set the service URL in the frontend's `<meta name="petos-api" content="…">` tag in `index.html` and redeploy Vercel. Until then the frontend runs in demo / device-only mode.
Note: free Render services sleep after ~15 min idle; the first request then takes about 30-60 s.

## Run locally
```
cd backend
npm install
JWT_SECRET=dev PORT=8787 node server.js
```

## Tests
```
cd backend
npm ci
npm test   # boots the server on a random port with a temp file store and exercises the HTTP API
```
