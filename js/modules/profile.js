// PetOS — Individual Pet Intelligence Dashboard + Digital Passport + Pet Memory manager.
import { store, ageOf, trend } from '../store.js';
import { h, card, prov, pageHeader, toast, modal, emergencyBanner, AI_NOTICE } from '../ui.js';
import { answer, detectEmergency, cite, ABSTAIN } from '../engine.js';
import { METRICS, BAND, deviations, fmtDate, pron } from './insights.js';

const CATEGORIES = ['Personality', 'Behavioural patterns', 'Daily routine', 'Food preferences', 'Activity preferences', 'Social behaviour',
  'Fears & triggers', 'Training progress', 'Medical history', 'Previous symptoms', 'Vocalisation', 'Environmental preferences'];
const CAT_ICON = { Personality: '🌟', 'Behavioural patterns': '🔁', 'Daily routine': '🕖', 'Food preferences': '🍲', 'Activity preferences': '🎾', 'Social behaviour': '🤝',
  'Fears & triggers': '⚡', 'Training progress': '🎓', 'Medical history': '🩺', 'Previous symptoms': '📝', Vocalisation: '🔊', 'Environmental preferences': '🪟' };
const today = () => new Date().toISOString().slice(0, 10);
const daysUntil = (d) => Math.round((new Date(d + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 864e5);
const pct = (x) => `${x > 0 ? '+' : ''}${Math.round(x * 100)}%`;

function vaccineStatus(v) {
  if (!v.due) return h('span', { class: 'pill' }, 'No due date');
  const n = daysUntil(v.due);
  if (n < 0) return h('span', { class: 'pill pill-alert' }, `Overdue by ${-n} days`);
  if (n <= 60) return h('span', { class: 'pill pill-warn' }, `Due in ${n} days`);
  return h('span', { class: 'pill pill-ok' }, 'Up to date');
}

// ---------- Local, record-grounded answers for "Ask about <pet>" ----------
function mem(p, cats, onlyConfirmed = false) {
  return (p.memory || []).filter((m) => cats.includes(m.category) && (!onlyConfirmed || m.confirmed));
}
function askLocal(p, q) {
  const s = q.toLowerCase();
  const memOn = store.state.consent?.memory !== false;
  const used = []; const lines = [];
  const [, his] = pron(p);
  const useMem = (items) => { if (!memOn) return []; items.forEach((m) => used.push({ kind: m.confirmed ? m.source : 'ai', text: `Memory · ${m.category}: “${m.text}”${m.confirmed ? '' : ' (unconfirmed)'}` })); return items; };
  const emergency = detectEmergency(q);

  if (/doing|month|overall|how (is|has)/.test(s)) {
    const devs = deviations(p);
    const keys = ['activityMin', 'appetitePct', 'waterMl', 'sleepHr', 'playMin'];
    const changed = keys.map((k) => ({ k, t: trend(p, k, 5) })).filter(({ t }) => Math.abs(t.change) > BAND);
    used.push({ kind: 'owner', text: `Daily logs · ${p.logs.length} days (${fmtDate(p.logs[0].date)} – ${fmtDate(p.logs.at(-1).date)})` });
    if (!changed.length) lines.push(`Over the last 30 days, ${p.name}'s logged activity, appetite, water, sleep and play have stayed within ±15% of ${his} own baseline.`);
    else lines.push(`Most of the month looked typical for ${p.name}, but in the last 5 days: ${changed.map(({ k, t }) => `${METRICS[k].noun} ${pct(t.change)} vs baseline`).join('; ')}.`);
    if (devs.length >= 2) lines.push(`${devs.length} measures changed together — PetOS treats that as a higher-priority pattern and suggests a veterinary assessment.`);
    const recent = (p.timeline || []).filter((e) => daysUntil(e.date) >= -30);
    recent.forEach((e) => used.push({ kind: e.source || 'owner', text: `Timeline · ${fmtDate(e.date)} — ${e.title}` }));
    if (recent.length) lines.push(`Records from this month: ${recent.map((e) => e.title.toLowerCase()).join('; ')}.`);
  } else if (/uncomfortable|scared|fear|afraid|stress|anxious|trigger/.test(s)) {
    const items = useMem(mem(p, ['Fears & triggers', 'Previous symptoms', 'Environmental preferences']));
    if (!items.length) lines.push(memOn ? `No fears or triggers are recorded for ${p.name} yet. You can add an observation below.` : 'Pet memory is paused, so PetOS is not using remembered observations.');
    else {
      const c = items.filter((m) => m.confirmed), u = items.filter((m) => !m.confirmed);
      if (c.length) lines.push(`From observations you confirmed: ${c.map((m) => m.text).join(' ')}`);
      if (u.length) lines.push(`Unconfirmed AI interpretations (not facts): ${u.map((m) => m.text).join(' ')}`);
      lines.push('These are recorded situations, not a reading of what ' + p.name + ' feels. Ask your vet or a qualified behaviourist if discomfort seems frequent.');
    }
  } else if (/enjoy|like|love|activit|play|fun/.test(s)) {
    const items = useMem(mem(p, ['Activity preferences', 'Food preferences', 'Social behaviour', 'Personality']));
    const t = trend(p, 'playMin', 5);
    used.push({ kind: 'owner', text: `Daily logs · play minutes, last 5 days vs baseline (${pct(t.change)})` });
    if (items.length) lines.push(`Recorded preferences: ${items.map((m) => m.text + (m.confirmed ? '' : ' (unconfirmed AI interpretation)')).join(' ')}`);
    else lines.push(memOn ? `No activity preferences are recorded yet for ${p.name}.` : 'Pet memory is paused.');
    lines.push(Math.abs(t.change) > BAND ? `Play time has recently been ${t.change < 0 ? 'lower' : 'higher'} than usual (${pct(t.change)}).` : 'Play time has been close to the usual level recently.');
  } else if (/week|attention|watch|focus|should i/.test(s)) {
    const devs = deviations(p);
    devs.forEach((d) => used.push({ kind: 'owner', text: `Daily logs · ${METRICS[d.key].label} ${d.dir} for ${d.days} days (${pct(d.change)})` }));
    if (devs.length) lines.push(`${devs.map((d) => `${METRICS[d.key].noun} (${d.dir} for ${d.days} days)`).join(', ')} — ${devs.length >= 2 ? 'concurrent changes; consider arranging a veterinary assessment' : 'keep logging and contact your vet if it continues'}.`);
    else lines.push(`No sustained changes from ${p.name}'s baseline right now.`);
    (p.vaccines || []).filter((v) => v.due && daysUntil(v.due) <= 60).forEach((v) => { used.push({ kind: v.source || 'vet', text: `Vaccine record · ${v.name} due ${v.due}` }); lines.push(`${v.name} is due ${daysUntil(v.due) < 0 ? 'already (overdue)' : 'on ' + fmtDate(v.due)}.`); });
    const un = memOn ? (p.memory || []).filter((m) => !m.confirmed) : [];
    if (un.length) { lines.push(`${un.length} AI interpretation${un.length > 1 ? 's' : ''} in ${p.name}'s memory await your review.`); un.forEach((m) => used.push({ kind: 'ai', text: `Memory · ${m.category}: “${m.text}” (unconfirmed)` })); }
    const fears = memOn ? mem(p, ['Fears & triggers'], true) : [];
    if (fears.length) { lines.push(`Known triggers to plan around: ${fears.map((m) => m.text).join(' ')}`); fears.forEach((m) => used.push({ kind: m.source, text: `Memory · Fears & triggers: “${m.text}”` })); }
  } else {
    const r = answer(q, p);
    return { emergency, lines: r.abstained ? [ABSTAIN] : r.established.map((e) => e.text), evidence: r.evidence, used, abstained: r.abstained };
  }
  return { emergency, lines, used, evidence: [] };
}

export default function render(root, ctx) {
  root.classList.add('m-profile');
  const ui = { memFilter: 'All', asked: null, editing: null };

  const draw = () => {
    const p = store.pet;
    p.memory ||= [];
    const memOn = store.state.consent?.memory !== false;
    const [he, his] = pron(p);
    const devs = deviations(p);
    const unconfirmed = p.memory.filter((m) => !m.confirmed);

    // ---- Hero / digital passport ----
    const hero = h('section', { class: 'pf-hero card', style: { '--pc': p.color || 'var(--primary)' } },
      h('div', { class: 'pf-avatar', 'aria-hidden': 'true' }, p.avatar || '🐾'),
      h('div', { class: 'pf-id' },
        h('span', { class: 'pf-eyebrow' }, 'Digital pet passport'),
        h('h1', {}, p.name),
        h('p', { class: 'pf-sub' }, `${p.species === 'cat' ? 'Cat' : 'Dog'} · ${p.breed || 'Breed not recorded'}${p.sex ? ' · ' + p.sex : ''}`),
        h('dl', { class: 'pf-facts' },
          h('div', {}, h('dt', {}, 'Age'), h('dd', {}, p.dob ? ageOf(p) : '—')),
          h('div', {}, h('dt', {}, 'Weight'), h('dd', {}, p.weightKg ? `${p.weightKg} kg` : '—')),
          h('div', {}, h('dt', {}, 'Microchip'), h('dd', { class: 'pf-mono' }, p.microchip || 'Not recorded')),
          h('div', {}, h('dt', {}, 'Veterinarian'), h('dd', {}, p.vet ? `${p.vet.name}, ${p.vet.clinic}` : 'Not set')))),
      h('div', { class: 'pf-hero-actions stack' },
        devs.length ? h('span', { class: `pill ${devs.length >= 2 ? 'pill-alert' : 'pill-warn'}` }, `${devs.length} change${devs.length > 1 ? 's' : ''} from baseline`) : h('span', { class: 'pill pill-ok' }, 'Within usual range'),
        h('button', { class: 'btn btn-primary', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet'),
        h('button', { class: 'btn', onclick: () => ctx.navigate('#/insights') }, '📈 View insights')));

    // ---- Health overview ----
    const health = card('Health overview', h('div', { class: 'stack' },
      h('div', {}, h('h4', {}, 'Conditions'), p.conditions?.length ? h('ul', { class: 'list' }, p.conditions.map((c) => h('li', {}, c, ' ', prov(/vet/i.test(c) ? 'vet' : 'owner')))) : h('p', { class: 'muted small' }, 'None recorded')),
      h('div', {}, h('h4', {}, 'Allergies'), p.allergies?.length ? h('ul', { class: 'list' }, p.allergies.map((a) => h('li', {}, a, ' ', prov(/owner|suspected/i.test(a) ? 'owner' : 'vet')))) : h('p', { class: 'muted small' }, 'None recorded')),
      h('div', {}, h('h4', {}, 'Medications'), p.medications?.length ? h('ul', { class: 'list' }, p.medications.map((m) => h('li', {}, h('strong', {}, m.name), h('span', { class: 'muted small' }, ` — per vet instructions${m.schedule ? ` (${m.schedule})` : ''}`), ' ', prov(m.source || 'owner')))) : h('p', { class: 'muted small' }, 'None recorded'),
        h('p', { class: 'small muted' }, 'PetOS never suggests doses. Follow your veterinarian’s prescription.')),
      h('div', {}, h('h4', {}, 'Vaccinations'), p.vaccines?.length ? h('ul', { class: 'list' }, p.vaccines.map((v) => h('li', { class: 'spread' },
        h('span', {}, h('strong', {}, v.name), h('span', { class: 'muted small' }, ` given ${v.date}${v.due ? ` · due ${v.due}` : ''}`), ' ', prov(v.source || 'vet')), vaccineStatus(v)))) : h('p', { class: 'muted small' }, 'None recorded'))));

    // ---- Behaviour profile ----
    const behaviourCats = ['Personality', 'Behavioural patterns', 'Social behaviour', 'Fears & triggers', 'Training progress'];
    const behaviour = card('Behaviour profile', memOn ? (() => {
      const items = mem(p, behaviourCats);
      return items.length ? h('ul', { class: 'list pf-bul' }, items.map((m) => h('li', {}, h('span', { class: 'small muted' }, `${CAT_ICON[m.category] || ''} ${m.category}`), h('div', {}, m.text), h('div', { class: 'row' }, prov(m.source), m.confirmed ? null : h('span', { class: 'pill pill-warn' }, 'Unconfirmed')))))
        : h('p', { class: 'muted' }, 'No behaviour observations yet. Add one in Pet memory below.');
    })() : h('p', { class: 'muted' }, 'Memory is paused — behaviour profile hidden.'));

    // ---- Recent changes ----
    const recent = card('Recent changes', h('div', { class: 'stack' },
      h('p', { class: 'small muted' }, `Last 5 days vs ${p.name}'s own earlier days.`),
      h('div', { class: 'pf-trends' }, ['activityMin', 'appetitePct', 'waterMl', 'sleepHr', 'playMin', 'weightKg'].map((k) => {
        const t = trend(p, k, 5); const out = Math.abs(t.change) > BAND;
        return h('div', { class: `pf-trend ${out ? 'out' : ''}` }, h('span', { class: 'small' }, METRICS[k].label),
          h('strong', {}, pct(t.change)), h('div', { class: 'meter' }, h('span', { style: { width: Math.min(100, Math.max(4, (t.recent / (t.baseline || 1)) * 50)) + '%' } })));
      })),
      h('div', { class: 'row small' }, prov('owner'), h('span', { class: 'muted' }, 'Measured from daily logs; a change is a pattern, not a diagnosis.'))));

    // ---- Wellbeing observations ----
    const wb = [];
    const sl = trend(p, 'sleepHr', 5), al = trend(p, 'aloneHr', 5), pl = trend(p, 'playMin', 5), ac = trend(p, 'activityMin', 5);
    wb.push({ k: 'observed', t: `Sleep averaged ${sl.recent.toFixed(1)} h/day recently (usual ${sl.baseline.toFixed(1)} h).` });
    wb.push({ k: 'observed', t: `Time alone averaged ${al.recent.toFixed(1)} h/day (usual ${al.baseline.toFixed(1)} h).` });
    wb.push({ k: 'observed', t: `Play ${Math.round(pl.recent)} min/day (usual ${Math.round(pl.baseline)}); activity ${Math.round(ac.recent)} min/day (usual ${Math.round(ac.baseline)}).` });
    if (pl.change < -BAND && ac.change < -BAND) wb.push({ k: 'ai', t: `Lower play and activity together may reflect reduced energy or discomfort, or simply a change in routine — a single pattern can’t tell which.` });
    const wellbeing = card('Wellbeing observations', h('ul', { class: 'list' }, wb.map((w) => h('li', { class: 'row' }, prov(w.k), h('span', {}, w.t)))));

    // ---- Care recommendations ----
    const recs = [];
    if (devs.length >= 2) recs.push({ i: '🩺', t: `Arrange a veterinary assessment — ${devs.map((d) => METRICS[d.key].noun).join(' and ')} changed together.`, a: ['Book vet', '#/vets'] });
    else if (devs.length) recs.push({ i: '👀', t: `Keep logging ${METRICS[devs[0].key].noun}; contact your vet if the change continues.`, a: ['See insight', '#/insights'] });
    const actPref = memOn ? mem(p, ['Activity preferences'], true)[0] : null;
    if (actPref) recs.push({ i: '🎾', t: `Enrichment built on what ${p.name} enjoys: ${actPref.text}${devs.some((d) => d.key === 'activityMin') ? ' Keep sessions short and gentle while activity is below usual.' : ''}` });
    const fear = memOn ? mem(p, ['Fears & triggers'], true)[0] : null;
    if (fear) recs.push({ i: '🛋️', t: `Prepare a quiet safe space ahead of known triggers (${fear.text.replace(/\.$/, '').toLowerCase()}).` });
    const routine = memOn ? mem(p, ['Daily routine'], true)[0] : null;
    if (routine) recs.push({ i: '🕖', t: `Keep the familiar routine: ${routine.text}` });
    (p.vaccines || []).filter((v) => v.due && daysUntil(v.due) <= 60).forEach((v) => recs.push({ i: '💉', t: `${v.name} due ${fmtDate(v.due)} — schedule with ${p.vet?.name || 'your vet'}.`, a: ['Book vet', '#/vets'] }));
    recs.push({ i: '📅', t: `Routine preventive check-up at least yearly, as life-stage guidelines recommend.` });
    const care = card('Care recommendations', h('div', { class: 'stack' },
      h('ul', { class: 'list pf-recs' }, recs.map((r) => h('li', {}, h('span', { class: 'pf-rec-i' }, r.i), h('span', {}, r.t), r.a ? h('button', { class: 'btn btn-sm', onclick: () => ctx.navigate(r.a[1]) }, r.a[0]) : null))),
      h('div', { class: 'row small' }, prov('ai'), h('span', { class: 'muted' }, 'General suggestions from your records — not medical advice.'))));

    // ---- Communication history ----
    const sounds = p.sounds || [];
    const voc = memOn ? mem(p, ['Vocalisation']) : [];
    const comm = card('Communication history', h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, sounds.length), h('div', { class: 'stat-label' }, 'sound recordings')),
        h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, voc.length), h('div', { class: 'stat-label' }, 'vocalisation notes'))),
      sounds.slice(0, 4).map((so) => h('div', { class: 'row small' }, prov(so.source || 'observed'), h('span', {}, `${so.date || (so.at || '').slice(0, 10)} — ${so.title || so.label || so.summary || 'Recording'}`))),
      voc.map((m) => h('div', { class: 'row small' }, prov(m.source), m.confirmed ? null : h('span', { class: 'pill pill-warn' }, 'Unconfirmed'), h('span', {}, m.text))),
      h('p', { class: 'small muted' }, `PetOS records patterns in sounds; it never translates them into words or claims to know what ${p.name} is thinking.`)));

    // ---- Important medical events ----
    const medEvents = (p.timeline || []).filter((e) => e.type === 'vet' || e.type === 'vaccine').sort((a, b) => b.date.localeCompare(a.date));
    const events = card('Important medical events', medEvents.length ? h('ol', { class: 'pf-events' }, medEvents.map((e) => h('li', {},
      h('span', { class: 'small muted' }, fmtDate(e.date) + ' ' + e.date.slice(0, 4)), h('span', {}, `${e.type === 'vaccine' ? '💉' : '🩺'} ${e.title}`), prov(e.source || 'vet')))) : h('p', { class: 'muted' }, 'No vet or vaccine events recorded.'));

    root.replaceChildren(
      hero,
      h('div', { class: 'ai-notice' }, AI_NOTICE),
      h('div', { class: 'grid-2' }, health, h('div', { class: 'stack' }, recent, wellbeing)),
      h('div', { class: 'grid-2' }, behaviour, care),
      h('div', { class: 'grid-2' }, comm, events),
      askBox(p),
      memoryManager(p, memOn, unconfirmed));
  };

  // ---------- Ask about <pet> ----------
  const askBox = (p) => {
    const sp = p.species === 'cat' ? 'cat' : 'dog';
    const chips = [`How has my ${sp} been doing this month?`, `What makes my ${sp} uncomfortable?`, `What activities does my ${sp} enjoy?`, 'What should I pay attention to this week?'];
    const input = h('input', { type: 'text', placeholder: `Ask anything about ${p.name}…`, 'aria-label': `Ask about ${p.name}` });
    const ask = (q) => { if (!q.trim()) return; ui.asked = { q, r: askLocal(p, q) }; draw(); };
    const r = ui.asked?.r;
    return card(`Ask about ${p.name}`, h('div', { class: 'stack' },
      h('div', { class: 'row' }, chips.map((c) => h('button', { class: 'chip', onclick: () => ask(c) }, c))),
      h('form', { class: 'row pf-ask', onsubmit: (e) => { e.preventDefault(); ask(input.value); } }, input, h('button', { class: 'btn btn-primary' }, 'Ask')),
      r ? h('div', { class: 'pf-answer stack' },
        r.emergency.length ? emergencyBanner(r.emergency, p.name) : null,
        h('p', { class: 'small muted' }, `You asked: “${ui.asked.q}”`),
        h('div', { class: 'row' }, prov('ai'), h('span', { class: 'small muted' }, 'Answered on-device from your records')),
        r.lines.map((l) => h('p', {}, l)),
        (r.evidence || []).map((d) => h('p', { class: 'small' }, '📚 ', h('a', { href: d.url, target: '_blank', rel: 'noopener' }, cite(d)), h('span', { class: 'muted' }, ` · ${d.reviewStatus} · last verified ${d.lastVerified}`))),
        h('details', { open: true }, h('summary', {}, `Records used (${r.used.length})`),
          r.used.length ? h('ul', { class: 'list pf-used' }, r.used.map((u) => h('li', { class: 'row small' }, prov(u.kind), h('span', {}, u.text)))) : h('p', { class: 'small muted' }, 'No pet records — general library only.')),
        h('div', { class: 'row' }, h('a', { class: 'btn btn-sm', href: '#/companion' }, '💬 Continue in Companion'), h('a', { class: 'btn btn-sm btn-ghost', href: '#/vets' }, '🩺 Talk to a vet'))) : null));
  };

  // ---------- Pet memory manager ----------
  const memoryManager = (p, memOn, unconfirmed) => {
    const catSel = h('select', { 'aria-label': 'Category' }, CATEGORIES.map((c) => h('option', { value: c }, c)));
    const text = h('textarea', { rows: 2, placeholder: `e.g. ${p.name} sleeps by the balcony door in the afternoon.`, 'aria-label': 'Observation' });
    const add = (e) => {
      e.preventDefault();
      if (!text.value.trim()) return toast('Write the observation first.', 'warn');
      store.addMemory({ category: catSel.value, text: text.value.trim(), source: 'owner' });
      store.audit(`Owner added memory (${catSel.value}) for ${p.name}`);
      toast('Observation saved to memory.'); draw();
    };
    const confirm = (m) => { m.confirmed = true; m.confirmedAt = today(); store.audit(`Owner confirmed memory for ${p.name}: “${m.text}”`); toast('Confirmed — now part of the profile.'); draw(); };
    const remove = (m) => {
      modal('Remove from memory?', h('p', {}, `“${m.text}” will be removed from ${p.name}'s memory.`), [
        { label: 'Cancel' },
        { label: 'Remove', primary: true, onClick: () => { p.memory = p.memory.filter((x) => x.id !== m.id); store.audit(`Owner removed memory for ${p.name}: “${m.text}”`); toast('Removed.'); draw(); } }]);
    };
    const edit = (m) => {
      const ta = h('textarea', { rows: 3 }, m.text);
      const cs = h('select', {}, CATEGORIES.map((c) => h('option', { value: c, selected: c === m.category }, c)));
      modal('Correct this memory', h('div', { class: 'stack' }, h('label', { class: 'small muted' }, 'Category'), cs, h('label', { class: 'small muted' }, 'What is accurate?'), ta,
        h('p', { class: 'small muted' }, 'Your correction is saved as an owner-reported, confirmed observation.')), [
        { label: 'Cancel' },
        { label: 'Save correction', primary: true, onClick: () => {
          if (!ta.value.trim()) return;
          const was = m.text; Object.assign(m, { text: ta.value.trim(), category: cs.value, source: 'owner', confirmed: true, corrected: true, at: today() });
          store.audit(`Owner corrected memory for ${p.name}: “${was}” → “${m.text}”`); toast('Correction saved.'); draw();
        } }]);
    };
    const cats = ['All', 'Needs review', ...CATEGORIES.filter((c) => p.memory.some((m) => m.category === c))];
    const shown = p.memory.filter((m) => ui.memFilter === 'All' || (ui.memFilter === 'Needs review' ? !m.confirmed : m.category === ui.memFilter));
    const grouped = CATEGORIES.map((c) => [c, shown.filter((m) => m.category === c)]).filter(([, l]) => l.length);
    const other = shown.filter((m) => !CATEGORIES.includes(m.category));
    if (other.length) grouped.push(['Other', other]);

    return card(`${p.name}'s memory`, h('div', { class: 'stack' },
      !memOn ? h('div', { class: 'notice pf-paused' }, h('strong', {}, '⏸ Pet memory is paused. '),
        'PetOS is not adding to or using remembered observations. You can still review and remove what is stored. Turn memory back on in Privacy settings.') : null,
      h('div', { class: 'notice' }, '🔒 PetOS never turns an uncertain AI interpretation into a fact without your confirmation.'),
      unconfirmed.length ? h('p', { class: 'small' }, h('span', { class: 'pill pill-warn' }, `${unconfirmed.length} awaiting your review`)) : null,
      h('div', { class: 'row' }, cats.map((c) => h('button', { class: `chip ${ui.memFilter === c ? 'active' : ''}`, onclick: () => { ui.memFilter = c; draw(); } }, c))),
      grouped.length ? h('div', { class: 'pf-memgrid' }, grouped.map(([c, items]) => h('div', { class: 'pf-memcat' },
        h('h4', {}, `${CAT_ICON[c] || '•'} ${c}`),
        items.map((m) => h('div', { class: `pf-mem ${m.confirmed ? '' : 'unconfirmed'}` },
          h('p', {}, m.text),
          h('div', { class: 'row small' }, prov(m.source),
            m.confirmed ? h('span', { class: 'pill pill-ok' }, m.corrected ? 'Corrected by you' : 'Confirmed') : h('span', { class: 'pill pill-warn' }, 'Unconfirmed AI interpretation'),
            h('span', { class: 'muted' }, m.at || '')),
          h('div', { class: 'row pf-mem-actions' },
            !m.confirmed ? h('button', { class: 'btn btn-sm btn-primary', onclick: () => confirm(m), disabled: !memOn }, '✓ Confirm') : null,
            h('button', { class: 'btn btn-sm', onclick: () => edit(m) }, '✎ Edit / correct'),
            h('button', { class: 'btn btn-sm btn-ghost', onclick: () => remove(m) }, 'Remove'))))))) : h('p', { class: 'empty muted' }, 'Nothing here yet.'),
      h('form', { class: 'pf-add stack', onsubmit: add },
        h('h4', {}, '＋ Add an observation'),
        h('div', { class: 'pf-add-row' }, catSel, text),
        h('div', { class: 'spread' }, h('div', { class: 'row small' }, prov('owner'), h('span', { class: 'muted' }, 'Saved as your own confirmed observation.')),
          h('button', { class: 'btn btn-primary', disabled: !memOn }, 'Save to memory')))));
  };

  draw();
}
