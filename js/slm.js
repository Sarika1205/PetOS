// PetOS on-device small language model (SLM) — runs 100% in the browser via WebLLM + WebGPU.
// Zero cost, private: the model is downloaded once from the public MLC/Hugging Face CDN, cached by the
// browser, and nothing the owner types leaves the device.
//
// SAFETY (enforced in CODE, not only in the prompt — animal lives are at stake):
//  1. The model is NEVER called for emergencies, abstentions, or when no verified evidence was retrieved.
//     Those cases are handled by the deterministic engine (emergency banner / exact ABSTAIN text).
//  2. The model may only rephrase the numbered evidence from js/kb.js + the pet's own profile facts.
//  3. Output is post-filtered: anything with dose/unit numbers, drug recommendations, diagnosis claims or
//     "mind-reading" is DISCARDED (we return null and the user still has the cited engine answer).
//  4. Output is always labelled as AI interpretation by the caller (companion.js).

import { ABSTAIN } from './engine.js';

const KEY = 'petos.slm';
export const SLM_MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B Instruct (better quality)', size: '~1 GB', licence: 'Apache-2.0' },
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B Instruct (lighter, faster)', size: '~400 MB', licence: 'Apache-2.0' },
];
export const DEFAULT_MODEL = SLM_MODELS[0].id;
const WEBLLM_URL = 'https://esm.run/@mlc-ai/web-llm';

// ---------- Persisted settings ----------
export function slmSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { enabled: !!s.enabled, model: SLM_MODELS.some((m) => m.id === s.model) ? s.model : DEFAULT_MODEL };
  } catch { return { enabled: false, model: DEFAULT_MODEL }; }
}
export function saveSlmSettings(patch) {
  const next = { ...slmSettings(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

// ---------- Runtime state ----------
let webllm = null;
let engine = null;
let loadedModel = null;
let loading = null; // Promise while a load is in flight
let lastError = null;
let lastProgress = { progress: 0, text: '' };

export function slmSupported() {
  return typeof navigator !== 'undefined' && !!navigator.gpu;
}

export function slmStatus() {
  if (!slmSupported()) return { state: 'unsupported', model: null, error: null, progress: lastProgress };
  if (loading) return { state: 'loading', model: loadedModel, error: null, progress: lastProgress };
  if (engine) return { state: 'ready', model: loadedModel, error: null, progress: lastProgress };
  if (lastError) return { state: 'error', model: null, error: lastError, progress: lastProgress };
  return { state: 'idle', model: null, error: null, progress: lastProgress };
}

async function lib() {
  if (!webllm) webllm = await import(/* @vite-ignore */ WEBLLM_URL);
  return webllm;
}

// True if the model weights are already in the browser cache (so loading will not re-download ~1 GB).
export async function slmCached(modelId = slmSettings().model) {
  if (!slmSupported()) return false;
  try { const w = await lib(); return typeof w.hasModelInCache === 'function' ? await w.hasModelInCache(modelId) : false; }
  catch { return false; }
}

export async function loadSLM(modelId = slmSettings().model, onProgress) {
  if (!slmSupported()) throw new Error('WebGPU is not available in this browser. Use a recent Chrome or Edge on desktop/Android.');
  if (!SLM_MODELS.some((m) => m.id === modelId)) throw new Error('Unknown model');
  if (engine && loadedModel === modelId) return engine;
  if (loading) { await loading.catch(() => {}); if (engine && loadedModel === modelId) return engine; }
  lastError = null;
  loading = (async () => {
    const w = await lib();
    if (engine) { try { await engine.unload(); } catch { /* ignore */ } engine = null; loadedModel = null; }
    const report = (p) => {
      lastProgress = { progress: typeof p?.progress === 'number' ? p.progress : 0, text: p?.text || '' };
      try { onProgress?.(lastProgress); } catch { /* UI errors must not break loading */ }
    };
    const e = await w.CreateMLCEngine(modelId, { initProgressCallback: report });
    engine = e; loadedModel = modelId;
    report({ progress: 1, text: 'Ready' });
    return e;
  })();
  try { return await loading; }
  catch (err) { lastError = err?.message || String(err); engine = null; loadedModel = null; throw err; }
  finally { loading = null; }
}

export async function unloadSLM() {
  if (loading) await loading.catch(() => {});
  if (engine) { try { await engine.unload(); } catch { /* ignore */ } }
  engine = null; loadedModel = null;
}

// ---------- Prompting ----------
const LANG_NAME = { en: 'English', ta: 'Tamil', hi: 'Hindi' };
const HEADINGS = {
  en: ['Sources say', 'Could mean', 'Unknown'],
  ta: ['ஆதாரங்கள் கூறுவது', 'இதன் பொருள் இருக்கலாம்', 'தெரியாதவை'],
  hi: ['स्रोत कहते हैं', 'इसका अर्थ हो सकता है', 'अज्ञात'],
};

function petFacts(pet) {
  const lines = [
    `Name: ${pet.name || 'unknown'}`, `Species: ${pet.species || 'unknown'}`,
    pet.breed ? `Breed: ${pet.breed}` : null, pet.dob ? `Date of birth: ${pet.dob}` : null,
    pet.weightKg ? `Weight on record: ${pet.weightKg} kg` : null,
    pet.conditions?.length ? `Recorded conditions (owner/vet records): ${pet.conditions.join('; ')}` : null,
    pet.allergies?.length ? `Recorded allergies: ${pet.allergies.join('; ')}` : null,
    // Medication NAMES only — never doses, so the model cannot echo or alter them.
    pet.medications?.length ? `Medications on record (names only): ${pet.medications.map((m) => m.name).filter(Boolean).join(', ')}` : null,
  ];
  return lines.filter(Boolean).join('\n');
}

function evidenceBlock(res) {
  return res.evidence.map((d, i) => {
    const interp = (d.interpretations || []).length ? `\n   Possible meanings listed by the source: ${d.interpretations.join(' | ')}` : '';
    return `[${i + 1}] ${d.title} — ${d.org} (${d.year}). Species: ${d.species.join(', ')}.\n   Summary: ${d.summary}${interp}`;
  }).join('\n');
}

function systemPrompt(language, pet) {
  const [a, b, c] = HEADINGS[language] || HEADINGS.en;
  return [
    `You are VetBrain, the PetOS pet-health assistant. You are NOT a veterinarian and you cannot examine ${pet.name || 'the pet'}.`,
    'STRICT RULES:',
    '- Use ONLY the numbered EVIDENCE and the PET PROFILE facts provided. Do not add any medical fact, cause, statistic or treatment that is not in them.',
    '- Cite evidence by its number, e.g. [1].',
    '- NEVER give any dose, amount, mg, ml, number of tablets, or frequency of a medicine. NEVER recommend or name a drug or supplement to give.',
    '- NEVER diagnose. Never say the pet "has" a disease. Use "could", "may", and say only a vet can confirm.',
    '- NEVER claim to know what the animal thinks, feels or is saying.',
    '- If the evidence does not answer the question, say so plainly under the third heading. Never guess or fill gaps from memory.',
    `- If the EVIDENCE is empty or unrelated, reply with exactly: "${ABSTAIN}"`,
    '- NEVER invent first-aid or emergency steps. Only repeat steps that are written in the EVIDENCE; otherwise tell the owner to contact a vet or emergency clinic now.',
    '- Always end by recommending a veterinarian check if the owner is worried or signs persist or worsen.',
    `- Use exactly three short headings: "${a}:", "${b}:", "${c}:".`,
    `- Maximum 120 words. Answer in ${LANG_NAME[language] || 'English'}.`,
  ].join('\n');
}

// ---------- Post-filter ----------
const DOSE_RE = /\d+(?:[.,]\d+)?\s?(mg|ml|mcg|µg|g\/kg|mg\/kg|ml\/kg|iu|units?|tablet|tab|capsule|cap|drops?|cc)s?\b/i;
const DOSE_RE_LOCAL = /(मि\.?\s?ग्रा|मिलीग्राम|मि\.?\s?ली|मिलीलीटर|गोली|மி\.?\s?கி|மில்லிகிராம்|மி\.?\s?லி|மில்லிலிட்டர்|மாத்திரை)/;
const RISK_RE = [
  /\b(has|have|had|is suffering from|suffers from|is diagnosed with|definitely has|probably has|likely has)\s+(a |an )?[a-z\- ]{0,30}\b(disease|disorder|infection|cancer|tumou?r|failure|syndrome|poisoning|toxicosis)\b/i,
  /\b(my|the) diagnosis (is|would be)\b/i,
  /\bI (can )?diagnose\b/i,
  /\b(give|administer|feed)\s+(him|her|it|them|your (dog|cat|pet))\s+[a-z\- ]{0,25}\b(paracetamol|acetaminophen|ibuprofen|aspirin|antibiotic|steroid|painkiller|medicine|medication|tablet|pill|drug|syrup)s?\b/i,
  /\b(is|are) (saying|telling you|trying to tell you)\b/i,
  /\b(feels|is feeling|thinks|wants to say)\s+(sad|happy|angry|depressed|lonely|guilty|jealous|that)\b/i,
];

export function slmOutputIsUnsafe(text) {
  if (!text || !text.trim()) return 'empty';
  if (DOSE_RE.test(text) || DOSE_RE_LOCAL.test(text)) return 'dose';
  for (const re of RISK_RE) if (re.test(text)) return 'risk';
  return null;
}

// ---------- Ask ----------
// res = engine.answer(question, pet). Returns {text, model} or null (null = "do not show AI text").
export async function askSLM({ question, pet, res, language = 'en' }) {
  // Hard gates — the model is not consulted at all in these cases.
  if (!res || !pet || !question) return null;
  if (res.emergency?.length || res.abstained || !res.evidence?.length) return null;
  if (!engine || loading) return null;
  const model = loadedModel;
  try {
    const out = await engine.chat.completions.create({
      messages: [
        { role: 'system', content: systemPrompt(language, pet) },
        { role: 'user', content: `PET PROFILE:\n${petFacts(pet)}\n\nEVIDENCE:\n${evidenceBlock(res)}\n\nOWNER QUESTION:\n${question}` },
      ],
      temperature: 0.2,
      top_p: 0.9,
      max_tokens: 300,
      stream: false,
    });
    let text = (out?.choices?.[0]?.message?.content || '').trim();
    if (slmOutputIsUnsafe(text)) return null;
    // Do not cite evidence numbers that do not exist.
    const bad = [...text.matchAll(/\[(\d+)\]/g)].some((m) => +m[1] < 1 || +m[1] > res.evidence.length);
    if (bad) return null;
    const words = text.split(/\s+/);
    if (words.length > 170) return null; // too long: discard rather than truncate (never cut off the 'see a vet' advice)
    return { text, model };
  } catch (err) {
    lastError = err?.message || String(err);
    return null;
  }
}
