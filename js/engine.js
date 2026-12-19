// PetOS evidence-grounded reasoning engine (local, deterministic demo).
// Pipeline for every medical answer: detect emergency → classify intent → retrieve evidence →
// check species applicability → compose answer from retrieved evidence only → cite → abstain if insufficient.
// Swap `compose()` for an LLM call constrained to `evidence` to go to production.
import { KB } from './kb.js';

export const ABSTAIN = "I don't have enough verified veterinary information to answer this safely. Please consult a veterinarian.";

const EMERGENCY = [
  [/not breathing|can'?t breathe|struggl\w* to breathe|gasping|blue gums|choking/i, 'breathing difficulty'],
  [/seiz|convuls|fitting/i, 'seizure'],
  [/collaps|unconscious|unresponsive|can'?t (stand|get up)/i, 'collapse'],
  [/bleed\w* (a lot|heavily|won'?t stop)|heavy bleeding/i, 'heavy bleeding'],
  [/(ate|eaten|swallowed|licked).*(chocolate|grape|raisin|xylitol|rat poison|onion|garlic|lily|lilies|paracetamol|ibuprofen|antifreeze|medicine|tablet)/i, 'possible poisoning'],
  [/bloat|swollen (belly|abdomen)|retch\w* (but|without) (nothing|vomit)/i, 'possible bloat (GDV)'],
  [/hit by (a )?(car|vehicle|bike)|fell from/i, 'trauma'],
  [/(can'?t|unable to|straining to) (pee|urinate)/i, 'urinary blockage'],
  [/heat ?stroke|overheat/i, 'heatstroke'],
  [/vomit\w* blood|blood in vomit|black (tarry )?stool/i, 'internal bleeding signs'],
];

export function detectEmergency(text) {
  return EMERGENCY.filter(([re]) => re.test(text)).map(([, label]) => label);
}

const tok = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);

// Whole-word / stem match only (min 4 chars for prefix matches) — avoids spurious hits like "eat" in "turmeric".
const match = (t, w) => w === t || (w.startsWith(t) && (t.length >= 4 || w.length - t.length <= 3)) || (w.length >= 4 && t.startsWith(w) && t.length - w.length <= 3);

export function retrieve(query, species, k = 3) {
  const q = new Set(tok(query));
  const lower = ' ' + query.toLowerCase() + ' ';
  return KB.map((doc) => {
    let score = 0;
    for (const t of doc.keywords) {
      if (t.includes(' ') || t.includes("'")) { if (lower.includes(t)) score += 2; }
      else if ([...q].some((w) => match(t, w))) score += 2;
    }
    for (const w of tok(doc.summary)) if (q.has(w)) score += 0.3;
    const applies = doc.species.includes('all') || doc.species.includes(species);
    return { doc, score: applies ? score : score * 0.2, applies };
  }).filter((r) => r.score >= 2).sort((a, b) => b.score - a.score).slice(0, k);
}

// Answer = established evidence + possible interpretations + unknowns. Never invents facts.
export function answer(query, pet) {
  const emergency = detectEmergency(query);
  const hits = retrieve(query, pet.species);
  let applicable = hits.filter((r) => r.applies);
  // Treatment / dosing questions: only answer if a retrieved source is about that exact substance; never give doses.
  if (/\b(give|dose|dosage|how much|mg|supplement|medicate|treat (him|her|it) with)\b/i.test(query)) {
    const subjectCovered = applicable.some((r) => r.doc.risk === 'high' && r.score >= 4);
    if (!subjectCovered) applicable = [];
  }
  const res ={ emergency, evidence: applicable.map((r) => r.doc), abstained: false, established: [], interpretations: [], unknowns: [], followUps: [] };
  if (!applicable.length) {
    res.abstained = !emergency.length;
    res.unknowns.push(`No verified source in the PetOS library matched this question for a ${pet.species}.`);
    return res;
  }
  for (const d of applicable) {
    res.established.push({ text: d.summary, source: d });
    if (d.interpretations) res.interpretations.push(...d.interpretations);
    if (d.followUps) res.followUps.push(...d.followUps);
  }
  if (hits.some((r) => !r.applies)) res.unknowns.push(`Some matching sources cover other species and were excluded for ${pet.name}.`);
  res.unknowns.push('PetOS cannot examine your pet. Observations here are not a diagnosis.');
  return res;
}

export function cite(doc) {
  return `${doc.title} — ${doc.org}${doc.edition ? `, ${doc.edition}` : ''} (${doc.year})`;
}
