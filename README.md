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

- Accounts and data sync go through the free Render backend. Each account's data is also cached on the device.
- **Media analysis is a transparent on-device heuristic demo.** The UI says so. Production would plug validated vision and audio models and an LLM in behind the `engine.js` interface, limited to the retrieved evidence.

> PetOS is an AI assistant, not a licensed veterinarian. In an emergency, contact a veterinarian immediately.

## What's new: accounts, pets, records, alerts, map, on-device AI (₹0)

- **Login**: username, display name, email and contact number. Passwords are bcrypt-hashed and sessions use JWT. "This device only" and demo modes are also available.
- **My Pets**: any number of pets (dog, cat, bird, rabbit, fish, other) with photo, breed, DOB, weight, microchip, diet, conditions, allergies and vet contact.
- **Health Records & Alerts**:
  - Vaccinations with due and overdue status.
  - Medicines with a dose checklist. Doses are copied from the prescription; PetOS never suggests one.
  - Health history: visits, labs, surgery, deworming, flea/tick, weight, attachments.
  - Printable vet summary.
  - Alerts bell, browser reminders and `.ics` calendar export.
- **Pet Places Map**: vets, pet shops and food, grooming, boarding, shelters and dog parks from OpenStreetMap (free), plus Google Maps directions links and a keyless Google Maps search.
- **Personal AI per pet (free, private)**: an open model (Qwen2.5, Apache-2.0) runs in the browser via WebLLM.
  - It only receives the verified evidence and that pet's records.
  - Code-level guards discard any answer containing doses, diagnoses or mind-reading.
  - For emergencies or when evidence is missing, it is never called.
- **Our own fine-tuning pipeline**: [training/](training/), which you run on free Colab or Kaggle GPUs. No model ships unless `eval_safety.py` passes 100% on the safety cases and a licensed vet reviews samples.

## Deploy (₹0)

| Part | Host | Free tier |
|---|---|---|
| Frontend | Vercel: https://petos-amber.vercel.app (auto-deploys from `main`) | Hobby |
| Backend API | Render web service `petos-api` (`render.yaml`) | Free |
| Database | Neon Postgres (`DATABASE_URL`) | Free |
| Map data | OpenStreetMap (Overpass + Nominatim) | Free |
| AI | Runs in the user's browser (WebGPU) | Free |

### Step by step

1. **Database.** On neon.tech, sign up and create a project (region: Singapore). Copy the connection string (`postgresql://…?sslmode=require`).
2. **Backend.** On dashboard.render.com:
   - Choose **New → Blueprint** and connect GitHub repo `Sarika1205/PetOS`. Render reads `render.yaml`.
   - When asked, paste the Neon string into `DATABASE_URL`. `JWT_SECRET` is generated automatically.
   - Click **Apply** and wait for the deploy.
   - Open `https://<service>.onrender.com/api/health`. It should show `"ok":true,"storage":"postgres"`.
3. **Connect the frontend.** If the Render URL is not `https://petos-api.onrender.com`, change `DEFAULT_API` in `js/api.js` to your URL and push. Vercel redeploys automatically.
4. **CORS.** If you use another frontend domain, add it to `ALLOWED_ORIGINS` in Render's environment settings.

Free Render services sleep after 15 minutes idle. The first request then takes about 40 seconds, and the login screen shows "Waking the server…".

> PetOS is an AI assistant, not a licensed veterinarian. In an emergency, contact a veterinarian immediately.
