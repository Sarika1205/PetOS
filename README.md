# PetOS

**A local-first pet health companion that keeps every answer tied to cited veterinary sources.**

PetOS keeps a pet's health records, vaccinations, medicines, daily logs and observations in one place, and compares each pet against its own recorded baseline. Its assistant answers questions only from a curated, cited knowledge base, flags emergencies first and declines to answer when the evidence is insufficient. It never generates drug doses or diagnoses.

[![CI](https://github.com/Sarika1205/PetOS/actions/workflows/ci.yml/badge.svg)](https://github.com/Sarika1205/PetOS/actions/workflows/ci.yml)

**Live demo:** https://petos-amber.vercel.app. Choose **Explore the demo** to load two sample pets, or **Use PetOS on this device** to start with your own data. The public deployment has no backend, so cloud accounts and sync are turned off there. Everything else runs in the browser.

> PetOS is not a veterinarian and does not diagnose. In an emergency, contact a veterinarian immediately.

---

## Features

| Area | What it does | Code |
|---|---|---|
| **Home** | One-tap daily log (food, walk, potty, mood), walk tracker, today's to-do list, ask box | `js/modules/today.js` |
| **Ask AI** | Text and voice chat (Web Speech API) in English, Tamil and Hindi. Emergency detection runs first, answers cite their sources, and the assistant abstains when no source applies | `js/modules/companion.js`, `js/engine.js` |
| **Health records** | Vaccinations with due and overdue status, medicine checklist (doses copied from the prescription, never suggested), visit and lab history, printable vet summary | `js/modules/records.js`, `js/health-tools.js` |
| **Report scanning** | On-device OCR of a vet report (Tesseract.js), which suggests record entries for the owner to confirm | `js/health-tools.js` |
| **Alerts** | Alerts bell, browser reminders, `.ics` calendar export | `js/alerts.js` |
| **Nearby** | Vets, pet shops, grooming, boarding and parks from OpenStreetMap (Overpass and Nominatim) on a Leaflet map. Google Places results are added when the backend has a key | `js/modules/places.js` |
| **Insights** | Baseline-deviation detection (±15% for 3 or more consecutive days), a multi-metric trend chart, co-occurring signals and a unified timeline | `js/modules/insights.js`, `js/insights-core.js` |
| **Wellbeing, planner, diet, food check, training coach** | Indicators built from the daily logs, owner-confirmed care routines, species-specific toxic-food checks and reward-based training plans | `js/modules/*.js` |
| **Photo and sound check** | Heuristic analysis that runs on the device: image colour and brightness statistics, and Web Audio acoustic features. The UI labels it as a demo, not a validated model | `js/modules/vision.js`, `js/modules/sounds.js` |
| **On-device language model (optional)** | Qwen2.5 Instruct runs in the browser via WebLLM and WebGPU. It can only rephrase evidence that was already retrieved, and code-level filters discard answers that contain doses or diagnoses | `js/slm.js` |
| **Privacy** | Consent toggles, retention settings, data export and deletion, audit trail | `js/modules/privacy.js` |
| **Accounts and sync (needs the backend)** | Username and password accounts (bcrypt and JWT), last-write-wins sync of the whole app state | `backend/server.js`, `js/sync.js` |

Every observation carries a provenance label: observed, owner-reported, device estimate, AI interpretation or vet-confirmed. AI interpretations stay unconfirmed until the owner accepts them.

## Architecture

```
Browser (static site, no build step)
 ├── index.html + js/app.js       hash router, 5-tab shell, lazy-loaded page modules (js/modules/*)
 ├── js/store.js                  app state in localStorage; photos in IndexedDB
 ├── js/engine.js + js/kb.js      evidence pipeline: emergency check → retrieve → species check → compose → cite → abstain
 ├── js/slm.js                    optional in-browser LLM (WebLLM), gated by the engine
 └── js/api.js / js/sync.js       optional backend client; disabled when no backend URL is configured

Optional backend (backend/, Node.js + Express 5)
 ├── /api/auth/*, /api/me         accounts: bcrypt (cost 10), JWT (30-day)
 ├── /api/data                    per-user JSON document (≤ 4 MB), last-write-wins
 ├── /api/ask                     the same evidence engine, server-side (imports ../js/engine.js)
 ├── /api/places                  Google Places proxy with a 6-hour cache (only if a key is set)
 └── storage                      Postgres when DATABASE_URL is set, otherwise a local JSON file

training/ (offline, Python)        dataset building, LoRA fine-tuning and a safety evaluation gate for a future model
```

The frontend works without the backend. Without one it runs in demo mode or device-only mode, and no requests go to any PetOS server.

## Tech stack

- **Frontend:** vanilla JavaScript (ES modules), HTML, CSS. No framework and no bundler.
- **Browser APIs:** Web Speech, Web Audio, MediaDevices, Canvas, IndexedDB, Notifications, WebGPU.
- **Libraries loaded from CDNs at runtime:** Leaflet, Tesseract.js, WebLLM.
- **Backend:** Node.js 22, Express 5, bcryptjs, jsonwebtoken, pg (PostgreSQL).
- **Training pipeline:** Python, Hugging Face Transformers and PEFT (LoRA).
- **Tooling:** `node:test` for tests, GitHub Actions for CI, Vercel for hosting.

## Getting started

### Frontend only (demo or device-only mode)

Requires Python 3 or Node.js 20+. Any static file server works.

```bash
git clone https://github.com/Sarika1205/PetOS.git
cd PetOS
python -m http.server 8080        # or: npx serve -l 8080 .
```

Open http://localhost:8080. Voice and camera features need Chrome or Edge on a secure context (localhost or HTTPS).

### With the backend (accounts and sync)

```bash
cd backend
npm ci
cp .env.example .env               # then edit the values
node --env-file=.env server.js     # API on http://localhost:8787
```

When the frontend is served from `localhost`, it uses `http://localhost:8787` automatically. If `DATABASE_URL` is empty, data is stored in `backend/data/db.json`.

## Configuration

**Backend** (environment variables, see [`backend/.env.example`](backend/.env.example)):

| Variable | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | Yes in production | Signs session tokens. If unset, a random secret is generated and sessions end on restart. |
| `DATABASE_URL` | No | PostgreSQL connection string. If unset, a local JSON file is used. |
| `ALLOWED_ORIGINS` | No | Comma-separated CORS origins (default `*`). |
| `GOOGLE_MAPS_API_KEY` | No | Turns on Google Places results in **Nearby**. |
| `PORT` | No | Listen port (default `8787`). |
| `DATA_FILE` | No | Location of the JSON file store (used by tests). |

**Frontend backend URL**, checked in this order:

1. `localStorage['petos.api']`: a per-browser override for testing.
2. `<meta name="petos-api" content="https://…">` in `index.html`: set this when you deploy a backend.
3. `http://localhost:8787` when the page is served from localhost.
4. Otherwise none: demo and device-only modes only.

## Tests

```bash
node --test "tests/*.test.mjs"     # frontend logic: evidence engine and insights maths
cd backend && npm ci && npm test   # API integration: boots the server with a temp file store
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push and pull request. It syntax-checks every frontend module, runs both test suites, and byte-compiles the Python training scripts.

## Deployment

- **Frontend:** Vercel serves the repository root as a static site and redeploys on every push to `main`. `.vercelignore` keeps the backend, training code and tests out of the deployment.
- **Backend (optional):** [`render.yaml`](render.yaml) defines a Render web service (`petos-api`) that takes `JWT_SECRET`, `DATABASE_URL`, `GOOGLE_MAPS_API_KEY` and `ALLOWED_ORIGINS` from the host's environment. Any Node 20+ host works. After deploying, put the URL in the `petos-api` meta tag and add the frontend origin to `ALLOWED_ORIGINS`. Detailed steps and the API reference are in [`backend/README.md`](backend/README.md).

## Project structure

```
.
├── index.html             app shell
├── css/                   global styles and one stylesheet per page module
├── js/
│   ├── app.js             router and navigation
│   ├── store.js           state, demo seed data, persistence
│   ├── engine.js, kb.js   evidence engine and curated knowledge base
│   ├── insights-core.js   pure baseline/deviation maths (unit-tested)
│   ├── api.js, sync.js    optional backend client and cloud sync
│   ├── slm.js             optional in-browser LLM
│   └── modules/           one file per page (today, companion, records, places, insights, ...)
├── backend/               Express API, its README, .env.example and integration tests
├── tests/                 frontend unit tests (node:test)
├── training/              offline fine-tuning and safety-evaluation pipeline (Python)
├── render.yaml            Render blueprint for the backend
└── vercel.json            security headers for the static deployment
```

## Limitations

- **No public backend.** The live demo runs without a server, so accounts, cross-device sync, server-side `/api/ask` and Google Places results are unavailable there. All data stays in the visitor's browser.
- **Photo and sound analysis are heuristics,** not validated models. The UI says so.
- **Knowledge-base summaries are paraphrases** of published sources (WSAVA, AAHA/AAFP, Merck Veterinary Manual, ASPCA APCC and others), marked *pending veterinary review*. They have not been clinically validated.
- **No fine-tuned model ships.** The `training/` pipeline is gated on a 100% pass on the safety test set plus review by a licensed veterinarian. Neither has happened yet, so the app uses stock Qwen2.5 models.
- **Sync is last-write-wins** on the whole app state. Concurrent edits on two devices can overwrite each other.
- **Test coverage is limited** to the evidence engine, the insights maths and the backend API. There are no browser end-to-end tests.

## License

No license file is included, so all rights are reserved by the author. Open an issue if you would like to use the code.
