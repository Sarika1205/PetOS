# 🐾 PetOS 2.0

**An evidence-grounded, multimodal, connected lifetime health and wellbeing ecosystem for animals. It is not a chatbot with pet features.**

Open PetOS and ask *"How is my dog doing today?"* PetOS combines the pet's health history, activity, symptoms, behaviour and care records into a single summary. Each observation shows where it came from.

## Modules

| Area | Module | What it does |
|---|---|---|
| Home | **Today** | Daily summary, today vs the pet's own baseline, what to watch, quick capture |
| | **AI Companion** | Text + voice conversation (speech-to-text, spoken replies you can interrupt), English / Tamil / Hindi, emergency interruption, cited answers, abstention |
| | **Pet Intelligence** | Personal AI companion profile, digital passport, pet memory (confirm / correct / remove) |
| Understand | **Vision & Body Language** | Photo, video and live-camera analysis as a structured 7-step report; multi-signal body-language interpretation |
| | **Sound Intelligence** | Records or uploads vocalisations, extracts acoustic features on the device, gives context-based interpretations (never "translations"), keeps a history per pet |
| | **Long-term Insights** | Baseline deviation detection, supporting observations, unified timeline |
| Care | **Wellbeing** | Physical, mental and lifestyle indicators, deliberately **without** a single happiness score |
| | **Care Planner** | Daily, weekly and monthly AI-suggested routines; the owner confirms them |
| | **Nutrition & Food** | Ingredient and toxic-food checks per species, poisoning escalation |
| | **Behaviour Coach** | Reward-based training plans, progress tracking, referral to a professional |
| Trust | **Vets & Escalation** | Booking, consultations, consent-gated health-summary sharing, vet-confirmed findings |
| | **Evidence Library** | Curated source index with full metadata, a live retrieval demo, safeguards |
| | **Privacy & Consent** | Consent toggles, retention, deletion, export, audit trail |
| | **Devices** | Adapters for wearables, GPS, sensors, feeders, cameras and labs; consumer estimates are labelled separately from validated measurements |

## Safety architecture

- **Evidence pipeline** ([js/engine.js](js/engine.js)): detect emergency → retrieve evidence → check species → compose an answer from the evidence only → cite → flag unknowns → **abstain** when evidence is insufficient.
- **Knowledge index** ([js/kb.js](js/kb.js)): short paraphrased summaries that point to real published sources (WSAVA, AAHA/AAFP, Merck Veterinary Manual, ASPCA APCC, peer-reviewed studies). Each entry carries its review status and last-verified date. The demo summaries are marked *pending veterinary review*.
- **No drug dosages** are generated anywhere.
- **Provenance on everything**: observed, owner-reported, device estimate, AI interpretation or vet-confirmed.
- **AI interpretations never become facts** until the owner confirms them.
- **Camera and microphone** start only after an explicit tap and consent, and show a visible recording indicator.
- We do not promise zero hallucinations. We build measurable safeguards to minimise unsupported answers.

## Run locally

No build step:

```bash
npx serve .        # or: python -m http.server 8080
```

Open http://localhost:8080. Voice features need Chrome or Edge and a secure context (localhost or https).

## Status

- **This is a front-end prototype.** All data stays in `localStorage`.
- **Media analysis is a transparent on-device heuristic demo.** The UI says so. Production would plug validated vision and audio models and an LLM in behind the `engine.js` interface, limited to the retrieved evidence.

> PetOS is an AI assistant, not a licensed veterinarian. In an emergency, contact a veterinarian immediately.

## Deployment

| Part | Host | Config |
|---|---|---|
| Frontend (static) | **Vercel**: https://petos-amber.vercel.app | `vercel.json`, `.vercelignore` |
| Backend API | **Render**: `petos-api` web service | `render.yaml` (Blueprint) |

**Backend** ([backend/server.js](backend/server.js)): Node + Express.
- `GET /api/health`
- `GET /api/kb`
- `POST /api/ask`

It reuses the same evidence engine as the frontend.
- **Emergencies and abstentions** never reach the model; the fixed safe reply is returned.
- **Claude** (`claude-opus-5-5`) is called only when verified evidence exists, and is instructed to use **only** that evidence, in English, Tamil or Hindi.
- **Without `ANTHROPIC_API_KEY`** the API still runs in local evidence mode.

**Deploy the backend on Render:**
1. In Render, choose **New → Blueprint** and select this repo. It reads `render.yaml`.
2. Set `ANTHROPIC_API_KEY` in the service's environment variables.
3. If your service URL differs from `https://petos-api.onrender.com`, open the site and run this in the browser console:
   `localStorage.setItem('petos.api', 'https://<your-service>.onrender.com')`

**Run the backend locally:**

```bash
cd backend && npm install
ANTHROPIC_API_KEY=... npm start   # http://localhost:8787
```
