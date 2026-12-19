// PetOS API — evidence-grounded AI backend (deploy on Render).
// Same pipeline as the frontend engine: detect emergency → retrieve verified evidence → abstain if insufficient.
// Claude is only called when verified evidence exists, and is instructed to use ONLY that evidence.
import express from 'express';
import cors from 'cors';
import Anthropic from '@anthropic-ai/sdk';
import { answer, ABSTAIN, cite } from '../js/engine.js';
import { KB } from '../js/kb.js';

const PORT = process.env.PORT || 8787;
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim());
const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const client = hasKey ? new Anthropic() : null;

const LANG = { en: 'English', ta: 'Tamil (simple, everyday words)', hi: 'Hindi (simple, everyday words)' };

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use(cors({ origin: ORIGINS.includes('*') ? true : ORIGINS }));

// Minimal in-memory rate limit: 20 AI requests / 10 min / IP.
const hits = new Map();
function limited(ip) {
  const now = Date.now(), win = 10 * 60 * 1000;
  const list = (hits.get(ip) || []).filter((t) => now - t < win);
  list.push(now); hits.set(ip, list);
  return list.length > 20;
}

app.get('/', (_req, res) => res.json({ name: 'PetOS API', docs: '/api/health, /api/kb, POST /api/ask' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, ai: hasKey, model: hasKey ? MODEL : null, sources: KB.length }));
app.get('/api/kb', (_req, res) => res.json(KB));

const SYSTEM = `You are PetOS, an AI pet-health assistant. You are NOT a veterinarian and must never diagnose.
Rules (non-negotiable):
- Use ONLY the facts inside <evidence>. Never add medical facts, research, guidelines, or citations that are not in it.
- Never give drug names as recommendations or any dosage.
- Clearly separate: what the sources say, possible interpretations (hedged), and what is unknown.
- Never claim to know what the animal is thinking or feeling.
- If the evidence does not answer the question, reply exactly: "${ABSTAIN}"
- Refer to sources by their number, e.g. [1]. Be calm, warm and brief (under 150 words). Plain text, no markdown headings.
- Always end by suggesting a veterinarian check if signs persist or worsen.`;

app.post('/api/ask', async (req, res) => {
  const { question, pet = {}, language = 'en' } = req.body || {};
  if (typeof question !== 'string' || !question.trim() || question.length > 2000) return res.status(400).json({ error: 'question required (max 2000 chars)' });
  const species = pet.species === 'cat' ? 'cat' : 'dog';
  const local = answer(question, { species, name: String(pet.name || 'your pet').slice(0, 40) });
  const sources = local.evidence.map((d, i) => ({ n: i + 1, id: d.id, citation: cite(d), url: d.url, reviewStatus: d.reviewStatus, lastVerified: d.lastVerified }));
  const base = { emergency: local.emergency, abstained: local.abstained, sources, unknowns: local.unknowns };

  // Emergencies and abstentions never go to the model: the safe, fixed response wins.
  if (local.emergency.length) return res.json({ ...base, mode: 'emergency', text: 'This may be an emergency. Please contact a veterinarian or emergency clinic now.' });
  if (local.abstained || !sources.length) return res.json({ ...base, mode: 'abstain', text: ABSTAIN });
  if (!client) return res.json({ ...base, mode: 'local', text: null });
  if (limited(req.ip)) return res.status(429).json({ ...base, mode: 'local', text: null, error: 'rate limited' });

  const evidence = local.evidence.map((d, i) => `[${i + 1}] ${cite(d)}\n${d.summary}`).join('\n\n');
  const profile = `Pet: ${pet.name || 'unknown'}, ${species}, ${pet.breed || ''}, born ${pet.dob || '?'}; conditions: ${(pet.conditions || []).join('; ') || 'none'}; allergies: ${(pet.allergies || []).join('; ') || 'none'}; medications on record: ${(pet.medications || []).join(', ') || 'none'}.`;
  try {
    const msg = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system: SYSTEM,
      messages: [{ role: 'user', content: `<evidence>\n${evidence}\n</evidence>\n\n<pet_profile>${profile}</pet_profile>\n\nAnswer in ${LANG[language] || LANG.en}. Keep veterinary terms accurate when translating.\n\nOwner's question: ${question}` }],
    });
    if (msg.stop_reason === 'refusal') return res.json({ ...base, mode: 'abstain', text: ABSTAIN });
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    res.json({ ...base, mode: text ? 'claude' : 'local', model: msg.model, text: text || null });
  } catch (err) {
    console.error('Claude error', err?.status, err?.message);
    res.json({ ...base, mode: 'local', text: null, error: 'ai_unavailable' });
  }
});

app.listen(PORT, () => console.log(`PetOS API on :${PORT} (AI ${hasKey ? 'enabled: ' + MODEL : 'disabled — set ANTHROPIC_API_KEY'})`));
