// PetOS — Pet Wellbeing Engine.
// Deliberately NO single "happiness score": wellbeing is shown as separate indicators, each compared
// against the pet's OWN baseline, each with the exact observations it is based on.
import { store, trend } from '../store.js';
import { h, card, prov, pageHeader, toast, emergencyBanner, sparkline, AI_NOTICE } from '../ui.js';
import { detectEmergency, retrieve, cite } from '../engine.js';

// Same date convention as store.js seed logs so "today" updates the right entry.
const isoDay = (offset = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const fmt = (v, unit) => `${Math.round(v * 10) / 10}${unit}`;

const STATUS = {
  thriving: ['Thriving', 'pill-ok'],
  steady: ['Steady', ''],
  attention: ['Needs attention', 'pill-warn'],
  nodata: ['Not enough data', ''],
};
const pill = (s) => h('span', { class: `pill ${STATUS[s][1]} wb-pill wb-${s}` }, STATUS[s][0]);

const pron = (p) => (/^female/i.test(p.sex || '') ? ['she', 'her'] : /^male/i.test(p.sex || '') ? ['he', 'his'] : ['they', 'their']);
const memOf = (p, re) => (p.memory || []).filter((m) => re.test(m.category));

// --- Metric indicators (from daily logs vs baseline) -------------------------------------------
const METRICS = {
  activityMin: { label: 'Exercise & activity', icon: '🏃', unit: ' min', dir: 'up' },
  weightKg: { label: 'Weight', icon: '⚖️', unit: ' kg', dir: 'both', tight: true },
  sleepHr: { label: 'Sleep & rest', icon: '😴', unit: ' h', dir: 'both' },
  appetitePct: { label: 'Nutrition & appetite', icon: '🍽️', unit: '%', dir: 'up' },
  waterMl: { label: 'Hydration', icon: '💧', unit: ' ml', dir: 'both' },
  playMin: { label: 'Play', icon: '🎾', unit: ' min', dir: 'up' },
  aloneHr: { label: 'Time alone', icon: '🏠', unit: ' h', dir: 'down' },
};

function metricStatus(p, key) {
  const m = METRICS[key];
  const logs = (p.logs || []).filter((l) => typeof l[key] === 'number');
  if (logs.length < 7 || !p.baseline?.[key]) return { status: 'nodata', logs };
  const recent = avg(logs.slice(-7).map((l) => l[key]));
  const base = p.baseline[key];
  const change = (recent - base) / base;
  const [warnAt, watchAt] = m.tight ? [0.05, 0.025] : [0.2, 0.1];
  const bad = m.dir === 'up' ? -change : m.dir === 'down' ? change : Math.abs(change);
  const status = bad > warnAt ? 'attention' : bad > watchAt ? 'steady' : 'thriving';
  return { status, recent, base, change, logs };
}

function metricCard(p, key) {
  const m = METRICS[key];
  const r = metricStatus(p, key);
  const series = r.logs.slice(-30).map((l) => l[key]);
  const last = r.logs[r.logs.length - 1];
  const srcCounts = r.logs.slice(-30).reduce((acc, l) => ((acc[l.source || 'owner'] = (acc[l.source || 'owner'] || 0) + 1), acc), {});
  const based = Object.entries(srcCounts).map(([src, n]) =>
    h('li', {}, prov(src), ` ${n} daily ${src === 'device' ? 'device readings' : 'logs'} (${r.logs.slice(-30)[0]?.date} → ${last?.date})`));
  based.push(h('li', {}, prov('owner'), ` Personal baseline: ${fmt(p.baseline?.[key] ?? 0, m.unit)} (from ${p.name}'s profile)`));
  if (key === 'weightKg' && p.weightKg) based.push(h('li', {}, prov('vet'), ` Profile weight ${p.weightKg} kg`));
  if (key === 'appetitePct') memOf(p, /food/i).forEach((x) => based.push(memLi(x)));
  return h('article', { class: 'wb-ind' },
    h('div', { class: 'spread' }, h('h4', {}, h('span', { class: 'wb-ico' }, m.icon), m.label), pill(r.status)),
    r.status === 'nodata'
      ? h('p', { class: 'muted small' }, 'Log at least 7 days to compare against the baseline.')
      : h('div', { class: 'wb-metric' },
        h('div', {}, h('div', { class: 'wb-big' }, fmt(r.recent, m.unit)), h('div', { class: 'muted small' }, `7-day avg · usual ${fmt(r.base, m.unit)} (${r.change >= 0 ? '+' : ''}${Math.round(r.change * 100)}%)`)),
        h('div', { class: 'wb-spark', title: '30 days vs personal baseline (dashed)' }, sparkline(series, { w: 140, hgt: 36, baseline: r.base, color: r.status === 'attention' ? 'var(--warn)' : 'var(--primary)' }), h('span', { class: 'muted small' }, '30 days · dashed = usual'))),
    basedOn(based));
}

const memLi = (x) => h('li', {}, prov(x.source), ` "${x.text}"`, x.confirmed ? null : h('em', { class: 'muted small' }, ' (unconfirmed — not treated as fact)'));
const basedOn = (items) => h('details', { class: 'wb-based' }, h('summary', {}, `Based on (${items.length})`), items.length ? h('ul', {}, items) : h('p', { class: 'muted small' }, 'No observations recorded yet.'));

function qualCard({ icon, label, status, summary, based }) {
  return h('article', { class: 'wb-ind' },
    h('div', { class: 'spread' }, h('h4', {}, h('span', { class: 'wb-ico' }, icon), label), pill(status)),
    h('p', { class: 'small wb-sum' }, summary), basedOn(based));
}

// --- Qualitative indicators ---------------------------------------------------------------------
function vetCare(p) {
  const vs = p.vaccines || [];
  if (!vs.length) return { icon: '🩺', label: 'Veterinary care', status: 'nodata', summary: 'No vaccination records yet. Add them from your vet records.', based: [] };
  const today = new Date();
  const days = vs.map((v) => ({ v, d: Math.round((new Date(v.due) - today) / 864e5) }));
  const soonest = days.sort((a, b) => a.d - b.d)[0];
  const status = soonest.d < 0 ? 'attention' : soonest.d <= 30 ? 'steady' : 'thriving';
  const summary = soonest.d < 0 ? `${soonest.v.name} was due ${-soonest.d} days ago — please book with ${p.vet?.name || 'your vet'}.`
    : `Next due: ${soonest.v.name} on ${soonest.v.due} (in ${soonest.d} days).`;
  const based = days.map(({ v, d }) => h('li', {}, prov(v.source || 'vet'), ` ${v.name}: given ${v.date}, due ${v.due}${d < 0 ? ' (overdue)' : ''}`));
  (p.timeline || []).filter((t) => t.type === 'vet').slice(0, 2).forEach((t) => based.push(h('li', {}, prov('vet'), ` ${t.date}: ${t.title}`)));
  return { icon: '🩺', label: 'Veterinary care', status, summary, based };
}

function enrichmentDays(p, days = 7) {
  const since = isoDay(-days + 1);
  const fromLib = (p.enrichment || []).filter((e) => e.date >= since);
  const fromLogs = (p.logs || []).filter((l) => l.date >= since && l.enrichment);
  return { fromLib, fromLogs, n: new Set([...fromLib.map((e) => e.date), ...fromLogs.map((l) => l.date)]).size };
}

function enrichmentInd(p) {
  const e = enrichmentDays(p);
  const ever = (p.enrichment || []).length || (p.logs || []).some((l) => l.enrichment);
  const status = !ever ? 'nodata' : e.n >= 4 ? 'thriving' : e.n >= 2 ? 'steady' : 'attention';
  return {
    icon: '🧩', label: 'Enrichment', status,
    summary: ever ? `Enrichment on ${e.n} of the last 7 days.` : 'No enrichment recorded yet — try one from the idea library below.',
    based: [...e.fromLib.slice(0, 6).map((x) => h('li', {}, prov('owner'), ` ${x.date}: ${x.title}`)), ...e.fromLogs.map((l) => h('li', {}, prov('owner'), ` ${l.date}: enrichment logged`))],
  };
}

function memoryInd(p, { icon, label, re, empty }) {
  const ms = memOf(p, re);
  const confirmed = ms.filter((m) => m.confirmed);
  return {
    icon, label, status: confirmed.length ? 'steady' : 'nodata',
    summary: confirmed.length ? `${confirmed.length} confirmed observation${confirmed.length > 1 ? 's' : ''}. This is descriptive — PetOS does not score it.` : empty,
    based: ms.map(memLi),
  };
}

function trainingInd(p) {
  const t = p.training || [];
  const recent = t.filter((x) => (x.date || x.at || '') >= isoDay(-13));
  const memT = memOf(p, /training/i);
  const status = !t.length && !memT.length ? 'nodata' : recent.length >= 3 ? 'thriving' : recent.length ? 'steady' : 'attention';
  return {
    icon: '🎓', label: 'Training', status,
    summary: t.length ? `${recent.length} training session${recent.length === 1 ? '' : 's'} logged in the last 14 days.` : 'No training sessions logged yet.',
    based: [...recent.slice(0, 5).map((x) => h('li', {}, prov('owner'), ` ${x.date || x.at}: ${x.title || x.skill || x.name || 'session'}`)), ...memT.map(memLi)],
  };
}

function behaviourInd(p) {
  const since = isoDay(-14);
  const events = (p.timeline || []).filter((t) => t.date >= since && /symptom|ai|behav/i.test(t.type));
  const aiMem = (p.memory || []).filter((m) => !m.confirmed && m.at >= since);
  const dips = ['activityMin', 'appetitePct', 'playMin'].filter((k) => metricStatus(p, k).status === 'attention');
  const status = !(p.logs || []).length ? 'nodata' : events.length || dips.length >= 2 ? 'attention' : dips.length || aiMem.length ? 'steady' : 'thriving';
  const based = [
    ...events.map((t) => h('li', {}, prov(t.source || 'owner'), ` ${t.date}: ${t.title}`)),
    ...dips.map((k) => h('li', {}, prov('owner'), ` ${METRICS[k].label} below ${p.name}'s usual (daily logs)`)),
    ...aiMem.map(memLi),
  ];
  return {
    icon: '🔍', label: 'Behaviour changes', status,
    summary: status === 'attention' ? `Recent changes compared with ${p.name}'s own pattern. Changes are worth watching — they are not a diagnosis.`
      : status === 'thriving' ? 'No recent changes recorded against the usual pattern.' : 'Minor or unconfirmed changes only.',
    based,
  };
}

function routineInd(p) {
  const since = isoDay(-6);
  const logged = (p.logs || []).filter((l) => l.date >= since).length;
  const ms = memOf(p, /routine/i);
  const status = !logged && !ms.length ? 'nodata' : logged >= 6 ? 'thriving' : logged >= 3 ? 'steady' : 'attention';
  return {
    icon: '🕰️', label: 'Routines', status,
    summary: `Logged on ${logged} of the last 7 days${ms.length ? '; a documented daily routine exists' : ''}. Predictable routines help many pets feel secure.`,
    based: [h('li', {}, prov('owner'), ` ${logged} daily logs in the last 7 days`), ...ms.map(memLi)],
  };
}

function exerciseOpp(p) {
  const r = metricStatus(p, 'activityMin');
  if (r.status === 'nodata') return { icon: '🌳', label: 'Exercise opportunities', status: 'nodata', summary: 'Not enough activity logs yet.', based: [] };
  const last7 = r.logs.slice(-7);
  const good = last7.filter((l) => l.activityMin >= p.baseline.activityMin * 0.8).length;
  return {
    icon: '🌳', label: 'Exercise opportunities', status: good >= 5 ? 'thriving' : good >= 3 ? 'steady' : 'attention',
    summary: `${good} of the last 7 days reached at least 80% of ${p.name}'s usual activity.`,
    based: [h('li', {}, prov('owner'), ` Daily activity logs, ${last7[0].date} → ${last7[last7.length - 1].date}`), ...memOf(p, /activity/i).map(memLi)],
  };
}

function indoorOutdoor(p) {
  const ms = memOf(p, /environment|routine|activity/i);
  return {
    icon: p.species === 'cat' ? '🪟' : '🏞️', label: 'Indoor / outdoor balance', status: ms.some((m) => m.confirmed) ? 'steady' : 'nodata',
    summary: p.species === 'cat' ? 'Indoor cats benefit from vertical space, window views and safe outdoor access (e.g. catio) where possible.'
      : 'Dogs benefit from varied outdoor environments to sniff and explore, plus a calm indoor resting place.',
    based: ms.map(memLi),
  };
}

// --- Personalised suggestions -------------------------------------------------------------------
function suggestions(p) {
  const out = [];
  const [he, his] = pron(p);
  const He = he[0].toUpperCase() + he.slice(1);
  const actPref = memOf(p, /activity pref/i).find((m) => m.confirmed);
  const envPref = memOf(p, /environment/i).find((m) => m.confirmed);
  const foodPref = memOf(p, /food/i).find((m) => m.confirmed);
  const act = metricStatus(p, 'activityMin');
  if (act.status === 'attention' || act.status === 'steady') {
    const base = `${p.name} has had less activity this week (avg ${Math.round(act.recent)} min vs usual ${Math.round(act.base)}).`;
    let idea;
    if (p.species === 'dog') {
      const place = actPref?.text.match(/sniff walks? (on|at|in|by) (the )?([^;.,]+)/i);
      idea = place ? `Consider a sniff walk on the ${place[3].trim()} — ${he} enjoys those.`
        : actPref ? `Consider an activity ${he} already enjoys: "${actPref.text}"` : 'Consider a slow, sniff-led walk somewhere new.';
    } else {
      idea = `Consider short climbing and exploration sessions — ${envPref ? `${his} favourite spot is noted: "${envPref.text}" ` : ''}try a cat tree, cardboard boxes or a wand toy across levels.`;
    }
    out.push({ icon: '🏃', text: `${base} ${idea}`, from: ['Daily activity logs', actPref || envPref ? 'Confirmed activity/environment preferences' : null] });
  }
  const app = metricStatus(p, 'appetitePct');
  if (app.status === 'attention') {
    const lowDays = (p.logs || []).slice(-5).filter((l) => l.appetitePct < p.baseline.appetitePct * 0.8).length;
    out.push({ icon: '🍽️', vet: lowDays >= 3, text: `Appetite has been lower than usual (avg ${Math.round(app.recent)}% vs ${Math.round(app.base)}%)${lowDays >= 3 ? ` on ${lowDays} of the last 5 days` : ''}. ${foodPref ? `${He} prefers: "${foodPref.text}". ` : ''}Keep logging meals; a reduced appetite lasting more than a day or two is worth discussing with your vet.`, from: ['Daily appetite logs', foodPref ? 'Confirmed food preferences' : null] });
  }
  const play = metricStatus(p, 'playMin');
  if (play.status === 'attention') {
    out.push({ icon: '🎾', text: p.species === 'dog' ? `Play time is down (avg ${Math.round(play.recent)} min vs ${Math.round(play.base)}). A few short fetch or find-it games may suit ${him(p)} better than one long session.` : `Play time is down (avg ${Math.round(play.recent)} min vs ${Math.round(play.base)}). Two or three 5-minute wand-toy "hunts" ending with a treat often work well for cats.`, from: ['Daily play logs'] });
  }
  const alone = metricStatus(p, 'aloneHr');
  if (alone.status === 'attention' || (alone.recent ?? 0) > (p.species === 'dog' ? 6 : 9)) {
    out.push({ icon: '🏠', text: `${p.name} has been alone ~${Math.round(alone.recent)} h a day. ${p.species === 'dog' ? 'A midday visit, food puzzle or lick mat before you leave can help.' : 'A puzzle feeder and a window perch can make solo time more interesting.'}`, from: ['Daily time-alone logs'] });
  }
  const water = metricStatus(p, 'waterMl');
  if (water.status === 'attention') out.push({ icon: '💧', vet: true, text: `Water intake differs from usual (${Math.round(water.recent)} ml vs ${Math.round(water.base)} ml). ${p.species === 'cat' ? 'A water fountain or wet food may help; ' : ''}Big changes in drinking — up or down — are worth mentioning to your vet.`, from: ['Daily water logs'] });
  const enr = enrichmentDays(p);
  if (enr.n < 2) out.push({ icon: '🧩', text: `Only ${enr.n} enrichment day${enr.n === 1 ? '' : 's'} this week. Pick one ${p.species} idea from the library below — even 10 minutes counts.`, from: ['Enrichment records'] });
  const vc = vetCare(p);
  if (vc.status === 'steady' || vc.status === 'attention') out.push({ icon: '💉', vet: true, text: vc.summary, from: ['Vet vaccination records'] });
  return out;
}
const him = (p) => (pron(p)[0] === 'she' ? 'her' : pron(p)[0] === 'he' ? 'him' : 'them');

// --- Enrichment library -------------------------------------------------------------------------
const IDEAS = {
  dog: [
    { id: 'd1', title: 'Sniff walk', min: 20, kind: 'Sensory', text: 'Let your dog lead and sniff at their own pace — nose work is mentally tiring.' },
    { id: 'd2', title: 'Snuffle mat breakfast', min: 10, kind: 'Food', text: 'Scatter part of a meal in a snuffle mat or towel.' },
    { id: 'd3', title: 'Find-it game', min: 10, kind: 'Mental', text: 'Hide treats around a room and cue "find it".' },
    { id: 'd4', title: 'Frozen lick mat', min: 15, kind: 'Calm', text: 'Spread a safe food on a lick mat and freeze — calming licking.' },
    { id: 'd5', title: 'Learn a new trick', min: 5, kind: 'Mental', text: 'Short reward-based session: spin, touch, or settle on a mat.' },
    { id: 'd6', title: 'Cardboard shred box', min: 10, kind: 'Food', text: 'Treats inside a box with paper — supervised tearing fun.' },
    { id: 'd7', title: 'Playdate with a familiar dog', min: 30, kind: 'Social', text: 'Calm off-lead play with a known, compatible dog.' },
  ],
  cat: [
    { id: 'c1', title: 'Wand-toy hunt', min: 10, kind: 'Play', text: 'Mimic prey: stalk, chase, pounce, then end with a treat "catch".' },
    { id: 'c2', title: 'Climbing circuit', min: 10, kind: 'Physical', text: 'Encourage exploration across shelves, cat tree and perches.' },
    { id: 'c3', title: 'Puzzle feeder', min: 15, kind: 'Food', text: 'Serve kibble from a puzzle feeder or egg box.' },
    { id: 'c4', title: 'Cardboard box castle', min: 5, kind: 'Exploration', text: 'A new box with holes to explore and hide in.' },
    { id: 'c5', title: 'Window bird-watching', min: 20, kind: 'Sensory', text: 'Open the blinds at a safe window perch.' },
    { id: 'c6', title: 'Cat-safe herbs to sniff', min: 5, kind: 'Sensory', text: 'Offer catnip or silver vine (if your cat enjoys it).' },
    { id: 'c7', title: 'Clicker target training', min: 5, kind: 'Mental', text: 'Teach nose-touch to a target stick with treats.' },
  ],
};

// --- Render -------------------------------------------------------------------------------------
export default function render(root, ctx) {
  const p = store.pet;
  p.enrichment ||= [];
  p.logs ||= [];
  const rerender = () => { root.innerHTML = ''; render(root, ctx); };
  const wrap = h('div', { class: 'm-wellbeing stack' });
  root.append(wrap);

  // Emergency signs in recent owner/AI notes are shown FIRST.
  const recentText = (p.timeline || []).filter((t) => t.date >= isoDay(-2)).map((t) => t.title).join('. ');
  const em = detectEmergency(recentText);
  if (em.length) wrap.append(emergencyBanner(em, p.name));

  wrap.append(pageHeader(`${p.avatar || ''} ${p.name}'s wellbeing`, `Physical, mental and lifestyle indicators — each compared with ${p.name}'s own baseline, not other pets.`,
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary', onclick: () => wrap.querySelector('#wb-log')?.scrollIntoView({ behavior: 'smooth' }) }, '＋ Log today'),
      h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet'))));

  wrap.append(h('div', { class: 'notice wb-noscore' },
    h('strong', {}, 'Why there is no single happiness score. '),
    `Wellbeing can't be reduced to one number. A score would hide which area changed, mix strong and weak evidence, and imply PetOS can read ${p.name}'s feelings — it can't. Instead you see separate indicators, how sure we are, and exactly what each is based on.`));

  // Personalised suggestions
  const sug = suggestions(p);
  wrap.append(card('Personalised suggestions', h('div', { class: 'stack' },
    h('p', { class: 'ai-notice small' }, prov('ai'), ' Generated from ', p.name, "'s logs and confirmed memories. ", AI_NOTICE),
    sug.length ? h('ul', { class: 'wb-sug' }, sug.map((s) => h('li', {},
      h('span', { class: 'wb-sug-ico' }, s.icon),
      h('div', {}, h('p', {}, s.text),
        h('div', { class: 'row small muted' }, 'From: ', s.from.filter(Boolean).join(' · '),
          s.vet ? h('button', { class: 'btn btn-sm btn-ghost', onclick: () => ctx.navigate('#/vets') }, 'Talk to a vet →') : null)))))
      : h('p', { class: 'empty' }, `Nothing stands out against ${p.name}'s usual pattern right now. Keep logging to stay ahead of changes.`)),
  { class: 'wb-sug-card' }));

  const section = (title, sub, cards) => h('section', { class: 'wb-section' },
    h('div', { class: 'wb-sec-head' }, h('h2', {}, title), h('p', { class: 'muted small' }, sub)),
    h('div', { class: 'grid wb-grid' }, cards));

  wrap.append(section('Physical', 'Body, nutrition and veterinary care', [
    metricCard(p, 'activityMin'), metricCard(p, 'weightKg'), metricCard(p, 'sleepHr'),
    metricCard(p, 'appetitePct'), metricCard(p, 'waterMl'), qualCard(vetCare(p)),
  ]));
  wrap.append(section('Mental & behavioural', 'Play, enrichment, social life and learning', [
    metricCard(p, 'playMin'), qualCard(enrichmentInd(p)),
    qualCard(memoryInd(p, { icon: '🤝', label: 'Social interaction', re: /personality|social/i, empty: 'No social observations recorded yet. Add them in Pet Memory.' })),
    qualCard(trainingInd(p)),
    qualCard(memoryInd(p, { icon: '🌿', label: 'Environmental stimulation', re: /environment|fears/i, empty: 'No environment observations yet.' })),
    qualCard(behaviourInd(p)),
  ]));
  wrap.append(section('Lifestyle', 'The shape of everyday life', [
    metricCard(p, 'aloneHr'), qualCard(routineInd(p)), qualCard(exerciseOpp(p)), qualCard(indoorOutdoor(p)),
    qualCard(memoryInd(p, { icon: '🐾', label: 'Socialisation', re: /social|personality|fears/i, empty: 'No socialisation observations yet.' })),
  ]));

  wrap.append(h('div', { class: 'grid-2 wb-bottom' }, logForm(p, rerender), library(p, rerender)));

  // Evidence footer — only real KB entries.
  const ev = retrieve(`${p.species} preventive care life stage behaviour enrichment nutrition`, p.species, 3).filter((r) => r.applies);
  if (ev.length) wrap.append(card('Evidence behind these indicators', h('ul', { class: 'list small' }, ev.map(({ doc }) =>
    h('li', {}, cite(doc), h('span', { class: 'muted' }, ` · ${doc.reviewStatus} · last verified ${doc.lastVerified}`))))));
}

function logForm(p, rerender) {
  const today = isoDay();
  const t = p.logs.find((l) => l.date === today) || {};
  const b = p.baseline || {};
  const field = (name, label, unit, val, attrs = {}) => h('label', { class: 'wb-field' }, h('span', { class: 'small muted' }, label),
    h('div', { class: 'wb-input' }, h('input', { type: 'number', name, value: val ?? '', placeholder: b[name] ?? '', min: 0, step: 'any', ...attrs }), h('span', { class: 'small muted' }, unit)));
  const form = h('form', { class: 'wb-form', onsubmit: (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const num = (k) => (fd.get(k) === '' ? undefined : +fd.get(k));
    const entry = { date: today, source: 'owner' };
    ['activityMin', 'appetitePct', 'waterMl', 'playMin', 'sleepHr', 'aloneHr'].forEach((k) => { const v = num(k); if (v !== undefined && !Number.isNaN(v)) entry[k] = v; });
    entry.enrichment = fd.get('enrichment') === 'on';
    const i = p.logs.findIndex((l) => l.date === today);
    if (i >= 0) p.logs[i] = { ...p.logs[i], ...entry };
    else {
      // Other modules expect every numeric field; blanks fall back to the baseline and are flagged as such.
      const keys = ['activityMin', 'appetitePct', 'waterMl', 'playMin', 'sleepHr', 'aloneHr'];
      const defaulted = keys.filter((k) => entry[k] === undefined);
      p.logs.push({ weightKg: p.weightKg, ...Object.fromEntries(keys.map((k) => [k, entry[k] ?? b[k]])), ...entry, defaulted });
    }
    p.logs.sort((x, y) => x.date.localeCompare(y.date));
    store.save(); store.audit(`Wellbeing log saved for ${p.name} (${today})`);
    toast(`Saved today's log for ${p.name}`, 'ok');
    rerender();
  } },
  h('div', { class: 'wb-fields' },
    field('activityMin', 'Activity', 'min', t.activityMin),
    field('appetitePct', 'Appetite (portion eaten)', '%', t.appetitePct, { max: 100 }),
    field('waterMl', 'Water', 'ml', t.waterMl),
    field('playMin', 'Play', 'min', t.playMin),
    field('sleepHr', 'Sleep', 'h', t.sleepHr, { max: 24 }),
    field('aloneHr', 'Time alone', 'h', t.aloneHr, { max: 24 })),
  h('label', { class: 'row wb-check' }, h('input', { type: 'checkbox', name: 'enrichment', checked: !!t.enrichment }), 'Enrichment activity done today'),
  h('div', { class: 'spread' }, h('span', { class: 'small muted' }, prov('owner'), ' Saved as owner-reported. Placeholders show the usual values.'), h('button', { class: 'btn btn-primary', type: 'submit' }, t.date ? 'Update today' : 'Save today')));
  const c = card(`Log today · ${today}`, form, { class: 'wb-log' });
  c.id = 'wb-log';
  return c;
}

function library(p, rerender) {
  const today = isoDay();
  const doneToday = new Set(p.enrichment.filter((e) => e.date === today).map((e) => e.ideaId));
  const ideas = IDEAS[p.species] || IDEAS.dog;
  let filter = 'All';
  const kinds = ['All', ...new Set(ideas.map((i) => i.kind))];
  const list = h('ul', { class: 'wb-lib' });
  const chips = h('div', { class: 'row' });
  const draw = () => {
    chips.replaceChildren(...kinds.map((k) => h('button', { class: `chip ${k === filter ? 'active' : ''}`, onclick: () => { filter = k; draw(); } }, k)));
    list.replaceChildren(...ideas.filter((i) => filter === 'All' || i.kind === filter).map((i) => {
      const done = doneToday.has(i.id);
      return h('li', { class: done ? 'done' : '' },
        h('div', {}, h('strong', {}, i.title), h('span', { class: 'badge' }, `${i.min} min · ${i.kind}`), h('p', { class: 'small muted' }, i.text)),
        h('button', { class: `btn btn-sm ${done ? '' : 'btn-primary'}`, onclick: () => {
          if (done) p.enrichment = p.enrichment.filter((e) => !(e.date === today && e.ideaId === i.id));
          else p.enrichment.unshift({ ideaId: i.id, title: i.title, date: today, at: new Date().toISOString(), source: 'owner' });
          store.save(); store.audit(`Enrichment ${done ? 'unmarked' : 'done'}: ${i.title} (${p.name})`);
          if (!done) toast(`Nice! ${i.title} logged for ${p.name}`, 'ok');
          rerender();
        } }, done ? '✓ Done today' : 'Done today'));
    }));
  };
  draw();
  return card(`${p.species === 'cat' ? '🐈' : '🐕'} Enrichment ideas for ${p.name}`, h('div', { class: 'stack' }, chips, list,
    h('p', { class: 'small muted' }, `${p.enrichment.length} enrichment activities recorded in total.`)));
}
