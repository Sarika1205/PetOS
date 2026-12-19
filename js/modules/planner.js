// PetOS — Personal AI Pet Care Planner.
// Generates a routine from species, age, breed, health, activity baseline, the owner's schedule and
// vet instructions. Everything is "AI-suggested" until the owner confirms. Medication items NEVER show doses.
import { store, ageOf, trend } from '../store.js';
import { h, card, prov, pageHeader, toast, modal, AI_NOTICE } from '../ui.js';
import { retrieve, cite } from '../engine.js';

const CATS = {
  feeding: ['🍽️', 'Feeding'], water: ['💧', 'Water'], exercise: ['🏃', 'Exercise'], play: ['🎾', 'Play'],
  grooming: ['🪮', 'Grooming'], training: ['🎓', 'Training'], medication: ['💊', 'Medication'],
  preventive: ['🛡️', 'Preventive care'], vet: ['🩺', 'Vet appointment'], rest: ['😴', 'Rest'],
};
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; // local date
const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const toMin = (t) => { const [a, b] = String(t || '0:0').split(/[:.]/).map(Number); return (a || 0) * 60 + (b || 0); };
const toTime = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
const uid = () => 'p' + Math.random().toString(36).slice(2, 9);
const ageYears = (p) => (Date.now() - new Date(p.dob).getTime()) / 3.156e10;

function occursOn(it, d) {
  if (it.repeat === 'daily') return true;
  if (it.repeat === 'weekly') return (it.days || []).includes(d.getDay());
  if (it.repeat === 'monthly') return d.getDate() === Math.min(it.dom || 1, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
  if (it.repeat === 'once') return it.date === key(d);
  return false;
}
const itemsOn = (plan, d) => plan.items.filter((it) => occursOn(it, d));

// --- Generation ---------------------------------------------------------------------------------
function generate(p, sch) {
  const items = [];
  const add = (cat, time, text, why, repeat = 'daily', extra = {}) => items.push({ id: uid(), cat, time, text, why, repeat, source: 'ai', ...extra });
  const dog = p.species === 'dog';
  const yrs = ageYears(p);
  const stage = yrs < 1 ? 'young' : (dog ? yrs >= 8 : yrs >= 11) ? 'senior' : 'adult';
  const wake = toMin(sch.wake || '06:30');
  const away = sch.awayStart && sch.awayEnd ? [toMin(sch.awayStart), toMin(sch.awayEnd)] : null;
  const awayHrs = away ? (away[1] - away[0]) / 60 : 0;
  const windows = String(sch.walks || '').split(',').map((s) => s.split('-').map((x) => x.trim())).filter((w) => w[0]);
  const routine = (p.memory || []).find((m) => /routine/i.test(m.category) && m.confirmed)?.text || '';
  const fromRoutine = (re) => { const m = routine.match(re); return m ? toTime(toMin(m[1])) : null; };
  const actDip = p.logs?.length > 10 ? trend(p, 'activityMin', 5).change < -0.15 : false;
  const condTxt = (p.conditions || []).join('; ');
  const skin = /derma|skin|allerg/i.test(condTxt);
  const base = p.baseline || {};

  // Feeding
  const meals = stage === 'young' ? 3 : 2;
  const bf = fromRoutine(/breakfast\s*(\d{1,2}[:.]\d{2})/i) || toTime(wake + 45);
  const dn = fromRoutine(/dinner\s*(\d{1,2}[:.]\d{2})/i) || toTime(away ? away[1] + 75 : wake + 12 * 60);
  const allergyNote = (p.allergies || []).length ? ` Avoid: ${p.allergies.map((a) => a.split('(')[0].trim()).join(', ')}.` : '';
  add('feeding', bf, `Breakfast${stage === 'senior' ? ' (smaller, easily digestible portion)' : ''}.${allergyNote}`, routine.match(/breakfast/i) ? 'From your confirmed daily routine' : `${meals} meals/day suits a ${stage} ${p.species}; timed after wake-up`);
  if (meals === 3) add('feeding', toTime((toMin(bf) + toMin(dn)) / 2), 'Midday meal (growing pets need smaller, more frequent meals)', `${p.name} is ${ageOf(p)} old`);
  add('feeding', dn, `Dinner.${allergyNote}`, routine.match(/dinner/i) ? 'From your confirmed daily routine' : 'Timed after you get home');

  // Water
  add('water', toTime(wake + 5), dog ? 'Fresh water — wash and refill bowl' : 'Fresh water — refill bowl / clean fountain', `Usual intake ~${base.waterMl || '?'} ml/day`);
  if (away) add('water', toTime(away[0] - 10), 'Check water bowls are full before leaving', `You're away ~${awayHrs.toFixed(1)} h`);

  // Exercise
  if (dog) {
    const wins = windows.length ? windows : [[toTime(wake), toTime(wake + 45)], [toTime(away ? away[1] : 18 * 60), toTime((away ? away[1] : 18 * 60) + 45)]];
    const per = Math.round((base.activityMin || 60) / wins.length);
    const activityPref = (p.memory || []).find((m) => /activity pref/i.test(m.category) && m.confirmed)?.text;
    wins.forEach(([s], i) => add('exercise', toTime(toMin(s)),
      `${i === 0 ? 'Morning' : i === wins.length - 1 ? 'Evening' : 'Midday'} walk · ~${per} min${stage === 'senior' ? ' at a gentle pace' : ''}${i === wins.length - 1 && /sniff/i.test(activityPref || '') ? ' — include sniff time' : ''}`,
      `Splits ${p.name}'s usual ${base.activityMin || '?'} min/day across your walk windows${actDip ? '; activity has dipped recently, so keep it enjoyable rather than longer' : ''}`));
    if (awayHrs > 6) add('exercise', toTime((away[0] + away[1]) / 2), 'Midday toilet break / dog-walker visit', `${awayHrs.toFixed(1)} h away is long for most dogs`);
  } else {
    add('exercise', toTime(wake + 20), 'Climbing & exploration — rotate a box or open a new perch', 'Indoor cats need daily vertical exploration');
  }

  // Play
  const playAt = away ? away[1] + 30 : 17 * 60;
  if (dog) add('play', toTime(playAt), `Play session · ~${base.playMin || 20} min (fetch / find-it)`, `Matches ${p.name}'s usual play baseline`);
  else {
    add('play', toTime(wake + 60), 'Wand-toy "hunt" · 10 min, end with a treat', 'Cats are most active at dawn and dusk');
    add('play', toTime(Math.max(playAt, 19 * 60)), 'Evening hunt-play · 10 min before dinner', 'Hunt → eat → groom → sleep mirrors natural rhythm');
  }

  // Grooming
  if (dog) {
    add('grooming', toTime(toMin(dn) + 60), `Brush coat${skin ? ' and check skin for redness or scratching (per vet monitoring)' : ''}`, `${p.breed || 'Coat type'}${skin ? '; dermatitis on record' : ''}`, 'weekly', { days: [3, 0] });
    add('grooming', '10:00', 'Nail, ear & paw check', 'Routine weekly check', 'weekly', { days: [6] });
  } else {
    add('grooming', toTime(wake + 15), 'Scoop litter box', 'Cats can avoid a dirty litter box', 'daily');
    add('grooming', '20:30', 'Gentle brush & coat check', `${p.breed || 'Coat'} — weekly brushing reduces hairballs`, 'weekly', { days: [0] });
  }

  // Training
  if (dog) add('training', toTime(toMin(dn) - 20), `Training · 5–10 min (${stage === 'young' ? 'basic cues & socialisation' : 'refresh a cue or learn a trick'})`, 'Short, reward-based sessions before a meal work well');
  else add('training', '19:00', 'Clicker / target training · 5 min', 'Mental enrichment for cats', 'weekly', { days: [2, 5] });

  // Medication — per vet instructions only, never a dose.
  (p.medications || []).forEach((m) => add('medication', bf, `${m.name} — per vet instructions${m.schedule ? ` (${m.schedule})` : ''}`,
    `From vet record${p.vet?.name ? ` (${p.vet.name})` : ''}. PetOS never shows or changes doses.`, /seasonal|as needed|prn/i.test(m.schedule || '') ? 'weekly' : 'daily',
    /seasonal|as needed|prn/i.test(m.schedule || '') ? { days: [1], text2: 'Check with your vet whether it is currently needed' } : {}));

  // Preventive care
  add('preventive', '09:00', 'Parasite prevention (flea/tick/worm) — product & schedule per vet', 'Monthly reminder; confirm interval with your vet', 'monthly', { dom: 1 });
  add('preventive', '09:00', `Weigh-in (usual ${base.weightKg || p.weightKg || '?'} kg) — log it in Wellbeing`, 'Monthly weight helps catch gradual change', 'monthly', { dom: 15 });
  add('preventive', '21:00', dog ? 'Dental care — brush teeth / dental chew' : 'Dental check — look at gums & teeth', 'Dental disease is common in adult pets', 'weekly', { days: [2, 5] });
  (p.vaccines || []).forEach((v) => {
    add('preventive', '10:00', `${v.name} vaccination due`, 'From vet vaccination record', 'once', { date: v.due });
    const remind = addDays(parseKey(v.due), -14);
    add('vet', '10:00', `Book appointment with ${p.vet?.name || 'your vet'} for ${v.name} booster`, `Due ${v.due}`, 'once', { date: key(remind) });
  });
  if ((p.conditions || []).length) add('vet', '18:00', `Note any changes to share with your vet: ${p.conditions[0].split('(')[0].trim()}`, 'Condition on record; follow-up timing per vet', 'monthly', { dom: 28 });
  if (stage === 'senior') add('vet', '10:00', 'Senior wellness check — ask your vet about timing (often every 6 months)', 'Life-stage guidance', 'monthly', { dom: 5 });

  // Rest
  if (away) add('rest', toTime(away[0]), dog ? 'Quiet rest while you\'re away — safe chew, comfy bed' : 'Nap time — window perch & hiding spot available', `${p.name} usually sleeps ~${base.sleepHr || '?'} h/day`);
  add('rest', toTime(toMin(dn) + 120), 'Wind-down · calm, dim space for the night', 'Consistent bedtime supports good sleep');

  return items.sort((a, b) => toMin(a.time) - toMin(b.time));
}

// --- Render -------------------------------------------------------------------------------------
let view = 'daily';
let cursor = new Date();

export default function render(root, ctx) {
  const p = store.pet;
  const plan = p.plan && Array.isArray(p.plan.items) ? p.plan : null;
  const rerender = () => { root.innerHTML = ''; render(root, ctx); };
  const wrap = h('div', { class: 'm-planner stack' });
  root.append(wrap);

  wrap.append(pageHeader(`🗓️ ${p.name}'s care plan`, `A personal routine built from ${p.name}'s species, age (${ageOf(p)}), breed, health records, activity baseline, your schedule and vet instructions.`,
    h('div', { class: 'row' },
      plan ? h('button', { class: 'btn btn-ghost', onclick: () => openSchedule(p, rerender) }, '⚙️ My schedule') : null,
      h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet'))));

  if (!plan) { wrap.append(setupCard(p, rerender)); return; }
  plan.done ||= {};

  // Status bar
  const aiCount = plan.items.filter((i) => i.source === 'ai').length;
  wrap.append(h('div', { class: `pl-status ${plan.confirmed ? 'ok' : ''}` },
    h('div', {}, plan.confirmed
      ? [h('strong', {}, '✓ Plan confirmed by you'), h('span', { class: 'muted small' }, ` on ${plan.confirmedAt}. Edits are saved as your plan.`)]
      : [h('strong', {}, 'Draft — AI-suggested plan'), h('span', { class: 'muted small' }, ` ${aiCount} items suggested. Review, edit, reorder or delete, then confirm.`)]),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-sm', onclick: () => openSchedule(p, rerender) }, '↻ Regenerate'),
      plan.confirmed ? null : h('button', { class: 'btn btn-primary', onclick: () => {
        plan.confirmed = true; plan.confirmedAt = key(new Date());
        store.save(); store.audit(`Care plan confirmed for ${p.name}`); toast('Plan confirmed', 'ok'); rerender();
      } }, '✓ Confirm plan'))));

  wrap.append(h('p', { class: 'ai-notice small' }, prov('ai'), ' ', AI_NOTICE, ' Medication items follow your vet\'s instructions — PetOS never shows or changes doses.'));

  const tabs = h('div', { class: 'tabs', role: 'tablist' }, ['daily', 'weekly', 'monthly'].map((v) =>
    h('button', { class: `tab ${view === v ? 'active' : ''}`, role: 'tab', 'aria-selected': String(view === v), onclick: () => { view = v; rerender(); } }, v[0].toUpperCase() + v.slice(1))));
  wrap.append(tabs);

  const go = (d) => { cursor = d; rerender(); };
  if (view === 'daily') wrap.append(daily(p, plan, rerender, go));
  else if (view === 'weekly') wrap.append(weekly(p, plan, (d) => { view = 'daily'; go(d); }, go));
  else wrap.append(monthly(p, plan, (d) => { view = 'daily'; go(d); }, go));

  const ev = retrieve(`${p.species} preventive care life stage vaccines`, p.species, 2).filter((r) => r.applies);
  if (ev.length) wrap.append(card('Evidence used for preventive items', h('ul', { class: 'list small' }, ev.map(({ doc }) =>
    h('li', {}, cite(doc), h('span', { class: 'muted' }, ` · ${doc.reviewStatus} · last verified ${doc.lastVerified}`))))));
}

function scheduleForm(p, sch, onSave, submitLabel) {
  const f = h('form', { class: 'pl-sched', onsubmit: (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    onSave({ wake: fd.get('wake'), awayStart: fd.get('awayStart'), awayEnd: fd.get('awayEnd'), walks: fd.get('walks') });
  } },
  h('label', {}, h('span', { class: 'small muted' }, 'I wake up at'), h('input', { type: 'time', name: 'wake', value: sch.wake, required: true })),
  h('label', {}, h('span', { class: 'small muted' }, 'Away from home from'), h('input', { type: 'time', name: 'awayStart', value: sch.awayStart })),
  h('label', {}, h('span', { class: 'small muted' }, 'until'), h('input', { type: 'time', name: 'awayEnd', value: sch.awayEnd })),
  p.species === 'dog' ? h('label', { class: 'pl-wide' }, h('span', { class: 'small muted' }, 'Walk windows (comma separated)'), h('input', { name: 'walks', value: sch.walks, placeholder: '06:30-07:15, 18:00-19:00' })) : h('input', { type: 'hidden', name: 'walks', value: '' }),
  h('div', { class: 'pl-wide row' }, h('button', { class: 'btn btn-primary', type: 'submit' }, submitLabel)));
  return f;
}

const defaultSched = (p) => {
  const r = (p.memory || []).find((m) => /routine/i.test(m.category))?.text || '';
  const w = [...r.matchAll(/(\d{1,2}[:.]\d{2})/g)].map((m) => m[1].replace('.', ':'));
  return { wake: '06:15', awayStart: '09:30', awayEnd: '17:30', walks: /walk/i.test(r) && w.length >= 3 ? `${w[1].padStart(5, '0')}-${toTime(toMin(w[1]) + 45)}, ${w[2].padStart(5, '0')}-${toTime(toMin(w[2]) + 45)}` : '06:30-07:15, 18:00-19:00' };
};

function savePlan(p, sch, rerender) {
  const owner = (p.plan?.items || []).filter((i) => i.source === 'owner');
  p.plan = { schedule: sch, items: [...generate(p, sch), ...owner], confirmed: false, generatedAt: new Date().toISOString(), done: p.plan?.done || {} };
  store.save(); store.audit(`Care plan generated for ${p.name}`);
  toast('AI-suggested plan ready — review and confirm', 'ok');
  rerender();
}

function setupCard(p, rerender) {
  const sch = defaultSched(p);
  const inputs = [
    ['Species & breed', `${p.species}, ${p.breed || '—'}`, 'owner'], ['Age', ageOf(p), 'owner'],
    ['Health', (p.conditions || []).join('; ') || 'No conditions recorded', 'vet'],
    ['Medications', (p.medications || []).map((m) => m.name).join(', ') || 'None', 'vet'],
    ['Activity baseline', `${p.baseline?.activityMin ?? '?'} min/day`, 'owner'],
    ['Vaccines', (p.vaccines || []).map((v) => `${v.name} due ${v.due}`).join('; ') || 'None recorded', 'vet'],
  ];
  return h('div', { class: 'grid-2 pl-setup' },
    card('Your schedule', h('div', { class: 'stack' }, h('p', { class: 'muted small' }, `Tell PetOS when you're around so ${p.name}'s routine fits your day.`), scheduleForm(p, sch, (s) => savePlan(p, s, rerender), '✨ Generate plan'))),
    card(`What PetOS will use for ${p.name}`, h('dl', { class: 'kv' }, inputs.flatMap(([k, v, s]) => [h('dt', {}, k), h('dd', {}, v, ' ', prov(s))]))));
}

function openSchedule(p, rerender) {
  let close;
  const f = scheduleForm(p, p.plan?.schedule || defaultSched(p), (s) => { close(); savePlan(p, s, rerender); }, 'Regenerate plan');
  close = modal('Your schedule', h('div', { class: 'stack' }, h('p', { class: 'small muted' }, 'Regenerating replaces AI-suggested items. Items you added yourself are kept. The plan returns to draft until you confirm.'), f));
}

// Progress ring SVG
function ring(pct) {
  const r = 34, c = 2 * Math.PI * r;
  return h('div', { class: 'pl-ring', html: `<svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label="${pct}% complete"><circle cx="44" cy="44" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="9"/><circle cx="44" cy="44" r="${r}" fill="none" stroke="var(--primary)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}" transform="rotate(-90 44 44)" style="transition:stroke-dashoffset .5s"/><text x="44" y="49" text-anchor="middle" font-size="17" font-weight="700" fill="var(--text)">${pct}%</text></svg>` });
}

function label(it, plan) {
  if (it.source === 'owner') return h('span', { class: 'badge prov-owner' }, 'Owner-added');
  return plan.confirmed ? h('span', { class: 'badge prov-owner' }, it.edited ? 'Owner-edited' : 'Owner-confirmed') : h('span', { class: 'badge prov-ai' }, it.edited ? 'AI-suggested · edited' : 'AI-suggested');
}

function daily(p, plan, rerender, go) {
  const d = new Date(cursor); d.setHours(0, 0, 0, 0);
  const k = key(d);
  const list = itemsOn(plan, d);
  const done = new Set(plan.done[k] || []);
  const pct = list.length ? Math.round((list.filter((i) => done.has(i.id)).length / list.length) * 100) : 0;
  const isToday = k === key(new Date());
  const save = () => store.save();

  const head = h('div', { class: 'pl-dayhead' },
    ring(pct),
    h('div', {}, h('h2', {}, isToday ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'long' }), h('span', { class: 'muted' }, ' · ', d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }))),
      h('p', { class: 'muted small' }, `${list.filter((i) => done.has(i.id)).length} of ${list.length} done`)),
    h('div', { class: 'row pl-nav' },
      h('button', { class: 'btn btn-icon', 'aria-label': 'Previous day', onclick: () => go(addDays(d, -1)) }, '‹'),
      h('button', { class: 'btn btn-sm', onclick: () => go(new Date()) }, 'Today'),
      h('button', { class: 'btn btn-icon', 'aria-label': 'Next day', onclick: () => go(addDays(d, 1)) }, '›'),
      h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { plan.items.sort((a, b) => toMin(a.time) - toMin(b.time)); save(); rerender(); } }, 'Sort by time')));

  const move = (it, dir) => {
    const idx = list.indexOf(it), other = list[idx + dir];
    if (!other) return;
    const a = plan.items.indexOf(it), b = plan.items.indexOf(other);
    [plan.items[a], plan.items[b]] = [plan.items[b], plan.items[a]];
    save(); rerender();
  };

  const tl = h('ol', { class: 'pl-timeline' }, list.length ? list.map((it, i) => {
    const [ico, catName] = CATS[it.cat] || ['•', it.cat];
    const checked = done.has(it.id);
    return h('li', { class: `pl-item cat-${it.cat} ${checked ? 'done' : ''}` },
      h('input', { type: 'checkbox', class: 'pl-check', checked, 'aria-label': `Mark ${it.text} done`, onchange: (e) => {
        const s = new Set(plan.done[k] || []); e.target.checked ? s.add(it.id) : s.delete(it.id);
        plan.done[k] = [...s]; save(); rerender();
      } }),
      h('input', { type: 'time', class: 'pl-time', value: it.time, 'aria-label': 'Time', onchange: (e) => { it.time = e.target.value; it.edited = true; save(); } }),
      h('div', { class: 'pl-body' },
        h('div', { class: 'row pl-meta' }, h('span', { class: 'pl-cat' }, ico, ' ', catName), label(it, plan), it.repeat !== 'daily' ? h('span', { class: 'badge' }, it.repeat === 'weekly' ? `Weekly · ${(it.days || []).map((x) => DOW[x]).join(', ')}` : it.repeat === 'monthly' ? `Monthly · day ${it.dom}` : 'One-off') : null),
        h('div', { class: 'pl-text', contenteditable: 'true', spellcheck: 'false', role: 'textbox', 'aria-label': 'Plan item text',
          onblur: (e) => { const t = e.target.textContent.trim(); if (t && t !== it.text) { it.text = t; it.edited = true; save(); toast('Item updated'); } },
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } } }, it.text),
        it.text2 ? h('div', { class: 'small muted' }, it.text2) : null,
        it.why ? h('div', { class: 'small muted pl-why' }, 'Why: ', it.why) : null),
      h('div', { class: 'pl-actions' },
        h('button', { class: 'btn-icon', title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(it, -1) }, '↑'),
        h('button', { class: 'btn-icon', title: 'Move down', 'aria-label': 'Move down', disabled: i === list.length - 1, onclick: () => move(it, 1) }, '↓'),
        h('button', { class: 'btn-icon', title: 'Delete', 'aria-label': 'Delete item', onclick: () => {
          plan.items = plan.items.filter((x) => x !== it); save(); store.audit(`Plan item deleted: ${it.text}`); rerender();
        } }, '🗑')));
  }) : h('li', { class: 'empty' }, 'Nothing planned for this day.'));

  return h('div', { class: 'stack' }, card(null, h('div', { class: 'stack' }, head, tl), { class: 'pl-day' }), addForm(p, plan, d, rerender));
}

function addForm(p, plan, d, rerender) {
  const f = h('form', { class: 'pl-add', onsubmit: (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const text = String(fd.get('text') || '').trim();
    if (!text) return;
    const repeat = fd.get('repeat');
    plan.items.push({ id: uid(), source: 'owner', cat: fd.get('cat'), time: fd.get('time') || '12:00', text, repeat,
      ...(repeat === 'weekly' ? { days: [d.getDay()] } : repeat === 'monthly' ? { dom: d.getDate() } : repeat === 'once' ? { date: key(d) } : {}) });
    store.save(); store.audit(`Plan item added: ${text}`); toast('Added to plan', 'ok'); rerender();
  } },
  h('input', { type: 'time', name: 'time', value: '12:00', 'aria-label': 'Time' }),
  h('input', { name: 'text', placeholder: `Add something to ${p.name}'s plan…`, required: true, 'aria-label': 'Item' }),
  h('select', { name: 'cat', 'aria-label': 'Category' }, Object.entries(CATS).map(([k, [ico, n]]) => h('option', { value: k }, `${ico} ${n}`))),
  h('select', { name: 'repeat', 'aria-label': 'Repeat' },
    h('option', { value: 'daily' }, 'Every day'), h('option', { value: 'weekly' }, `Every ${DOW[d.getDay()]}`),
    h('option', { value: 'monthly' }, `Monthly (day ${d.getDate()})`), h('option', { value: 'once' }, 'Only this day')),
  h('button', { class: 'btn btn-primary', type: 'submit' }, '＋ Add'));
  return card('Add an item', f);
}

function weekly(p, plan, openDay, go) {
  const start = new Date(cursor); start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
  const days = [...Array(7)].map((_, i) => addDays(start, i));
  const todayK = key(new Date());
  return card(null, h('div', { class: 'stack' },
    h('div', { class: 'spread' }, h('h2', {}, `Week of ${start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-icon', 'aria-label': 'Previous week', onclick: () => go(addDays(start, -7)) }, '‹'),
        h('button', { class: 'btn btn-sm', onclick: () => go(new Date()) }, 'This week'),
        h('button', { class: 'btn btn-icon', 'aria-label': 'Next week', onclick: () => go(addDays(start, 7)) }, '›'))),
    h('div', { class: 'pl-week' }, days.map((d) => {
      const k = key(d), its = itemsOn(plan, d), dn = new Set(plan.done[k] || []);
      const pct = its.length ? Math.round((its.filter((i) => dn.has(i.id)).length / its.length) * 100) : 0;
      return h('div', { class: `pl-wcol ${k === todayK ? 'today' : ''}` },
        h('button', { class: 'pl-whead', onclick: () => openDay(d) }, h('strong', {}, DOW[d.getDay()]), h('span', {}, d.getDate()),
          h('div', { class: 'meter', title: `${pct}% done` }, h('span', { style: { width: pct + '%' } }))),
        h('ul', {}, its.map((it) => h('li', { class: `cat-${it.cat} ${dn.has(it.id) ? 'done' : ''}`, title: it.text },
          h('span', { class: 'pl-wt' }, it.time), ' ', (CATS[it.cat] || ['•'])[0], ' ', it.text))));
    })),
    h('p', { class: 'small muted' }, 'Tap a day to open it and tick items off.')));
}

function monthly(p, plan, openDay, go) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7;
  const nDays = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const todayK = key(new Date());
  const notable = (it) => ['preventive', 'vet'].includes(it.cat) || it.repeat === 'once' || it.repeat === 'monthly';
  const cells = [...Array(lead)].map(() => h('div', { class: 'pl-mcell blank' }));
  const upcoming = [];
  for (let i = 1; i <= nDays; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), i), k = key(d);
    const all = itemsOn(plan, d), ev = all.filter(notable), dn = new Set(plan.done[k] || []);
    const pct = all.length && k <= todayK ? Math.round((all.filter((x) => dn.has(x.id)).length / all.length) * 100) : null;
    ev.forEach((it) => upcoming.push([d, it]));
    cells.push(h('button', { class: `pl-mcell ${k === todayK ? 'today' : ''}`, onclick: () => openDay(d), 'aria-label': `${d.toDateString()}, ${ev.length} events` },
      h('span', { class: 'pl-mday' }, i),
      pct != null && pct > 0 ? h('span', { class: 'pl-mdot', style: { opacity: 0.25 + pct / 130 }, title: `${pct}% done` }) : null,
      h('div', { class: 'pl-mev' }, ev.slice(0, 3).map((it) => h('span', { class: `pl-chip cat-${it.cat}`, title: it.text }, (CATS[it.cat] || ['•'])[0], ' ', it.text.split(/[—(·]/)[0].trim())))));
  }
  return h('div', { class: 'stack' },
    card(null, h('div', { class: 'stack' },
      h('div', { class: 'spread' }, h('h2', {}, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-icon', 'aria-label': 'Previous month', onclick: () => go(new Date(first.getFullYear(), first.getMonth() - 1, 1)) }, '‹'),
          h('button', { class: 'btn btn-sm', onclick: () => go(new Date()) }, 'This month'),
          h('button', { class: 'btn btn-icon', 'aria-label': 'Next month', onclick: () => go(new Date(first.getFullYear(), first.getMonth() + 1, 1)) }, '›'))),
      h('div', { class: 'pl-month' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => h('div', { class: 'pl-mdow' }, x)), cells),
      h('div', { class: 'row small muted' }, '🛡️ Preventive care · 🩺 Vet appointments · 💊 Medication reminders · dot = daily completion'))),
    card('Coming up this month', upcoming.length ? h('ul', { class: 'list' }, upcoming.map(([d, it]) =>
      h('li', { class: 'spread' }, h('span', {}, (CATS[it.cat] || ['•'])[0], ' ', it.text), h('span', { class: 'muted small' }, d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), ' · ', it.time)))) : h('p', { class: 'empty' }, 'No preventive care or appointments this month.')));
}
