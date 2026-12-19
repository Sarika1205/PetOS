# PetOS module brief (for build agents)

PetOS is a no-build vanilla JS (ES modules) web app at d:\summa\PetOS. Served statically (GitHub Pages). No npm, no frameworks. External CDNs allowed only for: Google Fonts, Leaflet (unpkg), WebLLM (esm.run).

READ FIRST: js/store.js, js/ui.js, js/engine.js, js/kb.js. They are the shared core. DO NOT EDIT THEM, and do not edit index.html, js/app.js or css/app.css — the lead owns them.

## Module contract
- File: js/modules/<id>.js
- `export default function render(root, ctx)` where root is an empty <div> you fill, ctx = { store, navigate(hash) }.
  Also fine to `import { store, ageOf, trend } from '../store.js'` and `import { h, card, prov, pageHeader, toast, modal, emergencyBanner, sparkline, dropzone, AI_NOTICE } from '../ui.js'` and `import { answer, detectEmergency, retrieve, cite, ABSTAIN } from '../engine.js'`.
- The router re-calls render on pet switch. If you start camera/mic/timers, return a cleanup function: `return () => stream.getTracks().forEach(t=>t.stop())`.
- Module CSS: put it in css/<id>.css (the lead links css/<id>.css for every module id). Prefix selectors with `.m-<id>` and add that class to your root wrapper.
- Persist via mutating `store.pet.<field>` then `store.save()`. Pet fields: id,name,species('dog'|'cat'),breed,dob,weightKg,avatar,conditions[],allergies[],medications[{name,dose,schedule,source}],vaccines[],vet{name,clinic,phone},baseline{activityMin,appetitePct,waterMl,sleepHr,playMin,aloneHr,weightKg},logs[30 x {date,activityMin,appetitePct,waterMl,sleepHr,playMin,aloneHr,weightKg,source}],memory[{id,category,text,source,confirmed,at}],timeline[{date,type,title,source}],sounds[],analyses[],chats[],plan,training[]. You may add new fields with sensible defaults (`pet.x ||= []`). store.state.consent = {memory,camera,microphone,shareWithVet,retentionDays}; store.audit(action) logs to audit trail; store.addMemory({category,text,source:'ai'}) — AI items stay unconfirmed.

## Design system (css/app.css, already provided — use these classes)
Variables: --bg --surface --surface-2 --text --muted --line --primary --primary-soft --accent --accent-soft --ok --warn --danger --radius --shadow.
Classes: .card .card-head  .grid (auto-fit 260px) .grid-2 .grid-3  .row (flex wrap gap) .stack (column gap) .spread (space-between)
.btn .btn-primary .btn-danger .btn-ghost .btn-icon .btn-sm  .chip (.active)  .badge  .prov-vet .prov-owner .prov-observed .prov-device .prov-ai (use prov(kind))
.muted .small .page-head  .emergency  .dropzone  .stat > .stat-value + .stat-label  .pill .pill-ok .pill-warn .pill-alert
.tabs > .tab(.active)  .list > li  .kv (dl grid)  .notice (soft info box)  .ai-notice  .empty  .meter > span (width % fill)
Inputs/selects/textarea are globally styled. Tone: warm, calm, premium; generous spacing; emoji icons ok sparingly.

## NON-NEGOTIABLE safety rules (the product's core)
- Always label AI output as AI interpretation; separate: Observed / Owner-reported / AI interpretation / Vet-confirmed (use prov()).
- Never claim a diagnosis, never claim a photo proves health or disease, never translate animal sounds into sentences, never infer an emotion from a single signal, never output drug dosages, never invent citations — only cite entries from js/kb.js via cite(doc), and show doc.reviewStatus + doc.lastVerified.
- When evidence is insufficient, show ABSTAIN text exactly.
- Emergency signs → emergencyBanner() shown FIRST, above everything.
- Camera/mic only after an explicit user click + consent dialog; show a visible "recording" indicator; never auto-record. Call store.audit() on consent/upload/delete.
- Analysis of media is a transparent, on-device heuristic demo (e.g. real audio features via Web Audio, real image colour/brightness stats via canvas) — say so in the UI ("On-device demo analysis — production uses a validated vision/audio model"). Do not pretend to have a model you don't.
- Always offer "Talk to a vet" → navigate('#/vets').

Finish FAST (target ≤ 15 minutes). Write only your own files. Do not run git. Quick self-check: `node --check js/modules/<id>.js`.
