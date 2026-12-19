// Knowledge — Evidence library: retrieval pipeline, KB browser, live retrieval demo, safeguards, review queue.
import { store } from '../store.js';
import { h, card, pageHeader, toast, emergencyBanner, AI_NOTICE } from '../ui.js';
import { answer, retrieve, cite, ABSTAIN, detectEmergency } from '../engine.js';
import { KB } from '../kb.js';

const STEPS = [
  ['❓', 'Identify the question', 'Detect emergencies first, then classify what is being asked.'],
  ['🔎', 'Retrieve evidence', 'Search only the curated, cited veterinary library.'],
  ['🐾', 'Check species', 'Discard sources that do not apply to this animal’s species.'],
  ['🧩', 'Generate from evidence', 'Compose the answer only from retrieved summaries.'],
  ['📎', 'Attach sources', 'Every statement carries its citation and review status.'],
  ['⚠️', 'Flag gaps & conflicts', 'Say what is missing, uncertain or contradictory.'],
  ['✋', 'Abstain if insufficient', 'No verified evidence → decline and refer to a vet.'],
];

export default function render(root, ctx) {
  const pet = store.pet;
  const wrap = h('div', { class: 'm-knowledge stack' });
  root.append(wrap);
  wrap.append(
    pageHeader('Evidence library', 'How PetOS answers health questions — from verified sources only, or not at all.',
      h('button', { class: 'btn', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet')),
    h('p', { class: 'ai-notice small' }, AI_NOTICE),
    pipeline(), tryBox(pet), library(), h('div', { class: 'grid-2' }, safeguards(), reviewQueue()));
}

function pipeline() {
  return card('The retrieval pipeline', h('ol', { class: 'kn-pipe' }, STEPS.map(([i, t, d], n) =>
    h('li', { class: `kn-step ${n === 6 ? 'is-stop' : ''}` },
      h('div', { class: 'kn-step-num' }, i), h('strong', {}, `${n + 1}. ${t}`), h('span', { class: 'small muted' }, d)))));
}

function tryBox(pet) {
  const q = h('input', { type: 'text', placeholder: 'e.g. My dog hasn’t eaten breakfast today', value: '' });
  const sp = h('select', {}, h('option', { value: 'dog', selected: pet.species === 'dog' }, 'Dog'), h('option', { value: 'cat', selected: pet.species === 'cat' }, 'Cat'));
  const out = h('div', { class: 'stack kn-out' });
  const examples = ['My cat chewed a lily leaf', 'Is chocolate dangerous?', 'Why is my dog not eating?', 'What vaccines does my pet need?', 'Can I give my dog turmeric for joints?'];
  const run = () => {
    const query = q.value.trim(); if (!query) return q.focus();
    const species = sp.value;
    const hits = retrieve(query, species, 20);
    // Score each doc as if it applied, to reveal species-mismatched matches.
    const other = species === 'dog' ? 'cat' : 'dog';
    const excluded = retrieve(query, other, 20).filter((r) => r.applies && !r.doc.species.includes(species));
    const res = answer(query, { species, name: `this ${species}` });
    const em = detectEmergency(query);
    out.replaceChildren(
      em.length ? emergencyBanner(em, `this ${species}`) : null,
      h('div', { class: 'grid-2' },
        h('div', { class: 'stack' }, h('h4', {}, 'Retrieved & scored'),
          hits.filter((r) => r.applies).length
            ? h('ul', { class: 'list' }, hits.filter((r) => r.applies).map((r) => h('li', { class: 'spread' }, h('span', {}, r.doc.title), h('span', { class: 'kn-score' }, r.score.toFixed(1)))))
            : h('p', { class: 'small muted' }, 'No applicable document reached the relevance threshold (score ≥ 2).')),
        h('div', { class: 'stack' }, h('h4', {}, 'Excluded — species mismatch'),
          excluded.length
            ? h('ul', { class: 'list' }, excluded.map((r) => h('li', { class: 'spread' }, h('span', {}, r.doc.title), h('span', { class: 'pill pill-warn' }, `${r.doc.species.join('/')} only`))))
            : h('p', { class: 'small muted' }, 'None.'))),
      h('h4', {}, 'Final answer'),
      res.abstained
        ? h('div', { class: 'kn-abstain' }, h('strong', {}, 'ABSTAIN'), h('p', {}, ABSTAIN))
        : h('div', { class: 'stack' },
          res.established.map((e) => h('div', { class: 'kn-ev' }, h('p', {}, e.text), h('div', { class: 'small muted' }, '📎 ', cite(e.source), ' · ', e.source.reviewStatus, ' · last verified ', e.source.lastVerified))),
          res.unknowns.length ? h('div', { class: 'notice small' }, h('strong', {}, 'Gaps & limits: '), res.unknowns.join(' ')) : null,
          res.emergency.length && !res.established.length ? h('p', {}, 'Emergency signs detected — contact a veterinarian now.') : null));
  };
  q.addEventListener('keydown', (e) => e.key === 'Enter' && run());
  return card('Try the retrieval', h('div', { class: 'stack' },
    h('div', { class: 'kn-try' }, q, sp, h('button', { class: 'btn btn-primary', onclick: run }, 'Run pipeline')),
    h('div', { class: 'row' }, examples.map((x) => h('button', { class: 'chip', onclick: () => { q.value = x; run(); } }, x))),
    out), { action: h('span', { class: 'badge' }, 'Live engine') });
}

function library() {
  let term = '', species = 'all', risk = false;
  const grid = h('div', { class: 'kn-lib' });
  const count = h('span', { class: 'small muted' });
  const fill = () => {
    const t = term.toLowerCase();
    const docs = KB.filter((d) => (species === 'all' || d.species.includes(species)) && (!risk || d.risk === 'high') &&
      (!t || [d.title, d.org, d.section, d.summary, ...(d.keywords || [])].join(' ').toLowerCase().includes(t)));
    count.textContent = `${docs.length} of ${KB.length} sources`;
    grid.replaceChildren(...(docs.length ? docs.map(docCard) : [h('div', { class: 'empty' }, 'No sources match.')]));
  };
  const search = h('input', { type: 'search', placeholder: 'Search title, organisation, topic…', oninput: (e) => { term = e.target.value; fill(); } });
  const spSel = h('select', { onchange: (e) => { species = e.target.value; fill(); } }, ['all', 'dog', 'cat'].map((s) => h('option', { value: s }, s === 'all' ? 'All species' : s[0].toUpperCase() + s.slice(1))));
  const riskCb = h('label', { class: 'kn-check' }, h('input', { type: 'checkbox', onchange: (e) => { risk = e.target.checked; fill(); } }), 'High-risk only');
  fill();
  return card('Library', h('div', { class: 'stack' }, h('div', { class: 'kn-filters' }, search, spSel, riskCb, count), grid));
}

function docCard(d) {
  return h('article', { class: `kn-doc ${d.risk === 'high' ? 'is-high' : ''}` },
    h('div', { class: 'spread' }, h('strong', {}, d.title), d.risk === 'high' ? h('span', { class: 'pill pill-alert' }, 'High-risk') : null),
    h('div', { class: 'small' }, d.org),
    h('p', { class: 'small kn-sum' }, d.summary),
    h('dl', { class: 'kv small' },
      h('dt', {}, 'Year / edition'), h('dd', {}, [d.year, d.edition].filter(Boolean).join(' · ')),
      h('dt', {}, 'Section'), h('dd', {}, d.section || '—'),
      h('dt', {}, 'Species'), h('dd', {}, d.species.join(', ')),
      h('dt', {}, 'Review'), h('dd', {}, d.reviewStatus),
      h('dt', {}, 'Last verified'), h('dd', {}, d.lastVerified),
      h('dt', {}, 'Source'), h('dd', {}, h('a', { href: d.url, target: '_blank', rel: 'noopener' }, new URL(d.url).hostname + ' ↗'))));
}

function safeguards() {
  const items = [
    ['Source-grounded retrieval', 'Answers are composed only from the curated library above — never from open-ended generation.'],
    ['Abstention', `When evidence is missing, PetOS says: “${ABSTAIN}”`],
    ['No dosages', 'PetOS never stores or generates drug doses. Medication questions go to your vet.'],
    ['Human vet review', 'High-risk updates (toxins, emergencies, medicines) need veterinarian sign-off before release.'],
    ['Continuous clinical evaluation', 'Answers are regularly tested against vet-written cases; regressions block release.'],
  ];
  return card('Our safeguards', h('div', { class: 'stack' },
    h('ul', { class: 'kn-safe' }, items.map(([t, d]) => h('li', {}, h('strong', {}, '✓ ', t), h('span', { class: 'small muted' }, d)))),
    h('div', { class: 'notice small' }, h('strong', {}, 'Honest limits: '), 'We do not promise zero hallucinations. Safeguards reduce risk; they cannot eliminate it. A veterinarian’s judgement always comes first.')));
}

function reviewQueue() {
  const queue = [
    { id: 'q1', title: 'Update: Xylitol exposure — add peanut-butter brands note', doc: 'aspca-foods', reviewer: 'Unassigned', status: 'Awaiting vet sign-off' },
    { id: 'q2', title: 'New: Heatstroke cooling guidance (regional climate)', doc: 'merck-heat', reviewer: 'Dr. Priya Raman', status: 'In review' },
    { id: 'q3', title: 'Revise: Lily toxicity — include pollen grooming exposure', doc: 'merck-lily', reviewer: 'Dr. Kavitha Subramanian', status: 'Awaiting vet sign-off' },
  ];
  const list = h('ul', { class: 'list' });
  const fill = () => list.replaceChildren(...queue.map((q) => h('li', { class: 'stack kn-q' },
    h('div', { class: 'spread' }, h('strong', { class: 'small' }, q.title), h('span', { class: `pill ${q.status === 'Signed off (demo)' ? 'pill-ok' : 'pill-warn'}` }, q.status)),
    h('div', { class: 'spread small muted' }, h('span', {}, `Source: ${KB.find((d) => d.id === q.doc)?.title || q.doc} · Reviewer: ${q.reviewer}`),
      q.status !== 'Signed off (demo)' ? h('button', { class: 'btn btn-sm', onclick: () => { q.status = 'Signed off (demo)'; q.reviewer = q.reviewer === 'Unassigned' ? 'Dr. Priya Raman' : q.reviewer; store.audit(`Mock vet sign-off: ${q.title}`); toast('Mock sign-off recorded — in production only a licensed vet can do this', 'info'); fill(); } }, 'Simulate vet sign-off') : null))));
  fill();
  return card('Review queue — high-risk updates', h('div', { class: 'stack' },
    h('p', { class: 'small muted' }, 'Mock queue. High-risk content cannot go live until a licensed veterinarian signs off.'), list),
  { action: h('span', { class: 'badge' }, 'Mock') });
}
