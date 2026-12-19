// Vets — Veterinary professional escalation: emergency, directory, booking, health-summary sharing, feedback inbox.
import { store, trend } from '../store.js';
import { h, card, prov, pageHeader, toast, modal, AI_NOTICE } from '../ui.js';

const VETS = [
  { id: 'v1', name: 'Dr. Priya Raman', clinic: 'Adyar Pet Care Clinic', specialty: 'General practice · Dermatology', km: 1.2, slot: 'Today, 5:30 pm', langs: ['English', 'Tamil'], modes: ['In-clinic', 'Video'], rating: 4.9, emergency: false },
  { id: 'v2', name: 'Dr. Arjun Mehta', clinic: 'Chennai Animal Emergency Centre', specialty: '24/7 Emergency & critical care', km: 3.8, slot: 'Walk-in · open now', langs: ['English', 'Hindi', 'Tamil'], modes: ['In-clinic'], rating: 4.8, emergency: true },
  { id: 'v3', name: 'Dr. Kavitha Subramanian', clinic: 'Feline Friendly Clinic', specialty: 'Feline medicine', km: 4.5, slot: 'Tomorrow, 10:00 am', langs: ['English', 'Tamil'], modes: ['In-clinic', 'Video'], rating: 4.9, emergency: false },
  { id: 'v4', name: 'Dr. Rohan Iyer', clinic: 'PawsMind Behaviour Practice', specialty: 'Veterinary behaviour', km: 6.1, slot: 'Mon, 4:00 pm', langs: ['English', 'Hindi'], modes: ['Video'], rating: 4.7, emergency: false },
  { id: 'v5', name: 'Dr. Fatima Sheikh', clinic: 'Besant Nagar Vet Hospital', specialty: 'Internal medicine · Nutrition', km: 2.9, slot: 'Tomorrow, 6:15 pm', langs: ['English', 'Hindi', 'Tamil'], modes: ['In-clinic', 'Video'], rating: 4.8, emergency: false },
];

const today = () => new Date().toISOString().slice(0, 10);

export default function render(root, ctx) {
  const pet = store.pet;
  pet.consults ||= [];
  pet.vetInbox ||= [{
    id: 'r1', from: pet.vet?.name || 'Dr. Priya Raman', at: '2026-12-18', read: false, saved: false,
    subject: `Re: ${pet.name}'s recent changes`,
    body: `Thank you for sharing ${pet.name}'s summary. The recent dip in activity and appetite is worth a closer look. Please continue logging meals daily and book a check-up this week if it does not improve within 48 hours, or sooner if vomiting, lethargy or refusal of water develops.`,
    recommendation: `Continue daily meal logging; book a check-up if appetite has not improved within 48 hours.`,
  }];
  const wrap = h('div', { class: 'm-vets stack' });
  root.append(wrap);

  const draw = () => {
    wrap.replaceChildren(
      emergencyStrip(pet),
      pageHeader('Veterinary care', `Connect ${pet.name} with a real veterinary professional — PetOS is AI, not a vet.`,
        h('button', { class: 'btn btn-primary', onclick: () => openShare(pet, draw) }, '📤 Share health summary')),
      h('p', { class: 'ai-notice small' }, AI_NOTICE),
      h('div', { class: 'vets-layout' },
        h('div', { class: 'stack' }, directory(pet, draw), consultsCard(pet, draw)),
        h('div', { class: 'stack' }, inboxCard(pet, draw), myVetCard(pet))));
  };
  draw();
}

function emergencyStrip(pet) {
  const tel = (pet.vet?.phone || '').replace(/\s/g, '');
  return h('div', { class: 'vets-emergency', role: 'region', 'aria-label': 'Emergency help' },
    h('div', { class: 'vets-em-icon' }, '🚨'),
    h('div', { class: 'vets-em-text' },
      h('strong', {}, 'Emergency? Don’t wait for an app.'),
      h('span', {}, 'Breathing difficulty, collapse, seizures, suspected poisoning, a swollen belly with retching, heavy bleeding or inability to urinate need a vet now — 24/7.')),
    h('div', { class: 'row' },
      h('a', { class: 'btn btn-danger', href: `tel:${tel}` }, `📞 Call ${pet.vet?.name || 'my vet'}`),
      h('button', { class: 'btn', onclick: () => emergencyGuide(pet) }, 'Emergency guidance')));
}

function emergencyGuide(pet) {
  modal('24/7 emergency guidance', h('div', { class: 'stack' },
    h('ol', { class: 'vets-steps' },
      h('li', {}, 'Keep yourself and ', pet.name, ' safe — injured animals may bite out of pain.'),
      h('li', {}, 'Call your vet or the nearest 24/7 emergency clinic and tell them you are coming.'),
      h('li', {}, 'Suspected poisoning: bring the packaging or plant. Do not induce vomiting unless a vet tells you to.'),
      h('li', {}, 'Heat exposure: move to shade and cool gently with room-temperature water while travelling.'),
      h('li', {}, 'Do not give human medicines.')),
    h('div', { class: 'notice small' }, 'Nearest open emergency clinic (sample listing): Chennai Animal Emergency Centre · 3.8 km · walk-in open now.'),
    h('p', { class: 'muted small' }, 'This is general first-response guidance, not treatment. A veterinarian must assess your pet.')),
    [{ label: 'Close' }]);
}

function directory(pet, draw) {
  let lang = 'All', mode = 'All';
  const list = h('div', { class: 'stack' });
  const fill = () => list.replaceChildren(...VETS
    .filter((v) => (lang === 'All' || v.langs.includes(lang)) && (mode === 'All' || v.modes.includes(mode)))
    .map((v) => vetRow(v, pet, draw)));
  const chips = (opts, get, set) => h('div', { class: 'row' }, opts.map((o) => {
    const b = h('button', { class: `chip ${get() === o ? 'active' : ''}`, onclick: () => { set(o); b.parentNode.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === b)); fill(); } }, o);
    return b;
  }));
  fill();
  return card('Find a veterinarian', h('div', { class: 'stack' },
    h('div', { class: 'row vets-filters' },
      h('span', { class: 'small muted' }, 'Language'), chips(['All', 'English', 'Tamil', 'Hindi'], () => lang, (v) => (lang = v)),
      h('span', { class: 'small muted' }, 'Mode'), chips(['All', 'In-clinic', 'Video'], () => mode, (v) => (mode = v))),
    list), { action: h('span', { class: 'badge vets-sample' }, 'Sample listings') });
}

function vetRow(v, pet, draw) {
  return h('article', { class: `vets-row ${v.emergency ? 'is-emergency' : ''}` },
    h('div', { class: 'vets-avatar', 'aria-hidden': 'true' }, v.name.split(' ').slice(-1)[0][0]),
    h('div', { class: 'vets-info' },
      h('div', { class: 'spread' }, h('strong', {}, v.name), h('span', { class: 'small muted' }, `★ ${v.rating} · ${v.km} km`)),
      h('div', { class: 'small' }, v.clinic, ' — ', h('span', { class: 'muted' }, v.specialty)),
      h('div', { class: 'row vets-tags' },
        h('span', { class: `pill ${v.emergency ? 'pill-alert' : 'pill-ok'}` }, `⏱ ${v.slot}`),
        v.modes.map((m) => h('span', { class: 'chip' }, m === 'Video' ? '🎥 Video' : '🏥 In-clinic')),
        h('span', { class: 'small muted' }, '🗣 ', v.langs.join(' · ')))),
    h('div', { class: 'vets-actions' },
      h('button', { class: 'btn btn-primary btn-sm', onclick: () => book(v, pet, draw, 'appointment') }, 'Book'),
      v.modes.includes('Video') ? h('button', { class: 'btn btn-sm', onclick: () => book(v, pet, draw, 'consultation') }, 'Consult') : null));
}

function book(v, pet, draw, kind) {
  const reason = h('textarea', { rows: 3, placeholder: `What’s happening with ${pet.name}? e.g. eating less for 3 mornings` });
  const urgency = h('select', {}, ['Routine (within a week)', 'Soon (24–48 hours)', 'Urgent (today)'].map((u) => h('option', {}, u)));
  const slots = [v.slot, 'Tomorrow, 9:30 am', 'Tomorrow, 7:00 pm', 'Sat, 11:00 am'];
  const slot = h('select', {}, slots.map((s) => h('option', {}, s)));
  const modeSel = h('select', {}, v.modes.map((m) => h('option', { selected: kind === 'consultation' && m === 'Video' }, m)));
  modal(kind === 'appointment' ? `Book with ${v.name}` : `Request video consultation — ${v.name}`, h('div', { class: 'stack' },
    h('label', { class: 'stack vets-field' }, h('span', { class: 'small' }, 'Reason'), reason),
    h('div', { class: 'grid-2' },
      h('label', { class: 'stack vets-field' }, h('span', { class: 'small' }, 'Urgency'), urgency),
      h('label', { class: 'stack vets-field' }, h('span', { class: 'small' }, 'Time slot'), slot)),
    h('label', { class: 'stack vets-field' }, h('span', { class: 'small' }, 'Visit type'), modeSel),
    h('p', { class: 'small muted' }, 'If this is an emergency, call instead of booking. Demo: no real booking is sent.')),
    [{ label: 'Cancel' }, {
      label: kind === 'appointment' ? 'Confirm booking' : 'Send request', primary: true, onClick: () => {
        pet.consults.unshift({ id: 'c' + Date.now(), kind, vet: v.name, clinic: v.clinic, reason: reason.value.trim() || 'General check-up', urgency: urgency.value, slot: slot.value, mode: modeSel.value, status: 'Requested', at: today() });
        store.save(); store.audit(`Requested ${kind} with ${v.name} for ${pet.name}`);
        toast(`${kind === 'appointment' ? 'Booking' : 'Consultation'} requested with ${v.name}`, 'ok'); draw();
        if (urgency.value.startsWith('Urgent')) toast('Urgent? Please also phone the clinic directly.', 'warn');
      },
    }]);
}

function consultsCard(pet, draw) {
  if (!pet.consults.length) return card('Your requests', h('div', { class: 'empty' }, 'No appointments or consultations yet.'));
  return card('Your requests', h('ul', { class: 'list' }, pet.consults.map((c) => h('li', { class: 'spread' },
    h('div', {}, h('strong', {}, `${c.kind === 'appointment' ? '📅' : '🎥'} ${c.vet}`), h('div', { class: 'small muted' }, `${c.slot} · ${c.mode} · ${c.urgency}`), h('div', { class: 'small' }, c.reason)),
    h('div', { class: 'row' }, h('span', { class: `pill ${c.status === 'Cancelled' ? '' : 'pill-warn'}` }, c.status),
      c.status === 'Requested' ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { c.status = 'Cancelled'; store.save(); store.audit(`Cancelled ${c.kind} with ${c.vet}`); draw(); } }, 'Cancel') : null)))));
}

function inboxCard(pet, draw) {
  return card('Professional feedback', h('div', { class: 'stack' }, pet.vetInbox.map((m) => h('article', { class: `vets-msg ${m.read ? '' : 'unread'}` },
    h('div', { class: 'spread' }, h('strong', {}, m.from), h('span', { class: 'small muted' }, m.at)),
    h('div', { class: 'small' }, m.subject), prov('vet'),
    h('p', {}, m.body),
    h('div', { class: 'vets-rec' }, h('span', { class: 'small muted' }, 'Recommendation'), h('div', {}, m.recommendation)),
    m.saved ? h('span', { class: 'pill pill-ok' }, '✓ Saved to timeline as vet-confirmed')
      : h('button', { class: 'btn btn-primary btn-sm', onclick: () => {
        store.addTimeline({ type: 'vet', title: `Vet recommendation (${m.from}): ${m.recommendation}`, source: 'vet' });
        m.saved = true; m.read = true; store.save(); store.audit(`Saved vet-confirmed recommendation from ${m.from}`);
        toast('Saved as a vet-confirmed recommendation', 'ok'); draw();
      } }, 'Save as vet-confirmed recommendation')))),
  { action: h('span', { class: 'badge' }, `${pet.vetInbox.filter((m) => !m.read).length} new`) });
}

function myVetCard(pet) {
  return card('Your vet', h('dl', { class: 'kv' },
    h('dt', {}, 'Vet'), h('dd', {}, pet.vet?.name || '—'),
    h('dt', {}, 'Clinic'), h('dd', {}, pet.vet?.clinic || '—'),
    h('dt', {}, 'Phone'), h('dd', {}, h('a', { href: `tel:${(pet.vet?.phone || '').replace(/\s/g, '')}` }, pet.vet?.phone || '—'))));
}

// ---------- Share health summary ----------
function openShare(pet, draw) {
  const analyses = pet.analyses || [], sounds = pet.sounds || [], memory = pet.memory || [];
  const sel = { profile: true, conditions: true, meds: true, trends: true, analyses: new Set(), sounds: new Set(), memory: new Set(memory.filter((m) => m.confirmed).map((m) => m.id)) };
  const cb = (checked, onChange, label, extra) => h('label', { class: 'vets-check' }, h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }), h('span', {}, label), extra || null);
  const setToggle = (set, id) => (on) => (on ? set.add(id) : set.delete(id));
  const label = (x) => x.title || x.summary || x.label || x.type || x.kind || 'Record';
  const group = (title, items, set, fmt) => h('fieldset', { class: 'vets-group' }, h('legend', {}, title),
    items.length ? items.map((x, i) => cb(set.has(x.id ?? i), setToggle(set, x.id ?? i), fmt(x), x.source ? prov(x.source) : prov('ai'))) : h('span', { class: 'small muted' }, 'None recorded yet'));
  const body = h('div', { class: 'stack vets-share' },
    h('p', { class: 'small muted' }, 'Choose exactly what to share. Nothing is sent without your consent.'),
    h('fieldset', { class: 'vets-group' }, h('legend', {}, 'Health record'),
      cb(true, (v) => (sel.profile = v), 'Profile (species, breed, age, weight)'),
      cb(true, (v) => (sel.conditions = v), 'Conditions & allergies'),
      cb(true, (v) => (sel.meds = v), 'Medications & vaccines'),
      cb(true, (v) => (sel.trends = v), 'Recent trends vs baseline (last 5 days)')),
    group('Photo / video analyses', analyses, sel.analyses, (a) => `${a.date || a.at || ''} ${label(a)}`),
    group('Sound records', sounds, sel.sounds, (s) => `${s.date || s.at || ''} ${label(s)}`),
    group('Memory items', memory, sel.memory, (m) => `${m.category}: ${m.text}`));
  modal(`Share ${pet.name}'s health summary`, body, [{ label: 'Cancel' }, { label: 'Preview summary', primary: true, onClick: () => ensureConsent(() => preview(pet, sel, draw)) }]);
}

function ensureConsent(next) {
  if (store.state.consent.shareWithVet) return next();
  modal('Allow sharing with a veterinarian?', h('div', { class: 'stack' },
    h('p', {}, 'PetOS will prepare a summary containing only the items you selected, for a veterinarian you choose.'),
    h('p', { class: 'small muted' }, 'You can withdraw this consent at any time in Privacy & Consent. Every share is logged in your audit trail.')),
    [{ label: 'Not now' }, { label: 'Allow & continue', primary: true, onClick: () => { store.state.consent.shareWithVet = true; store.audit('Consent granted: share with vet'); next(); } }]);
}

function preview(pet, sel, draw) {
  const age = ((Date.now() - new Date(pet.dob)) / 3.156e10).toFixed(1);
  const vetItems = [], ownerItems = [], aiItems = [], observedItems = [];
  if (sel.profile) observedItems.push(`${pet.species === 'dog' ? 'Dog' : 'Cat'} · ${pet.breed} · ${pet.sex || ''} · ${age} yrs · ${pet.weightKg} kg`);
  if (sel.conditions) {
    pet.conditions.forEach((c) => vetItems.push(`Condition: ${c}`));
    pet.allergies.forEach((a) => (/owner/i.test(a) ? ownerItems : vetItems).push(`Allergy: ${a}`));
  }
  if (sel.meds) {
    pet.medications.forEach((m) => (m.source === 'vet' ? vetItems : ownerItems).push(`Medication: ${m.name} — ${m.schedule}`));
    pet.vaccines.forEach((v) => vetItems.push(`Vaccine: ${v.name} (${v.date}, due ${v.due})`));
    pet.timeline.filter((t) => t.source === 'vet').slice(0, 4).forEach((t) => vetItems.push(`${t.date}: ${t.title}`));
  }
  if (sel.trends) [['activityMin', 'Activity', 'min'], ['appetitePct', 'Appetite', '%'], ['waterMl', 'Water', 'ml'], ['playMin', 'Play', 'min']].forEach(([k, n, u]) => {
    const t = trend(pet, k); const pct = Math.round(t.change * 100);
    observedItems.push(`${n}: ${Math.round(t.recent)} ${u}/day last ${t.days} days vs ${Math.round(t.baseline)} ${u} baseline (${pct >= 0 ? '+' : ''}${pct}%) — owner/device logs`);
  });
  const lbl = (x) => x.title || x.summary || x.label || x.type || 'Record';
  (pet.analyses || []).forEach((a, i) => sel.analyses.has(a.id ?? i) && aiItems.push(`Media analysis ${a.date || a.at || ''}: ${lbl(a)}`));
  (pet.sounds || []).forEach((s, i) => sel.sounds.has(s.id ?? i) && aiItems.push(`Sound record ${s.date || s.at || ''}: ${lbl(s)}`));
  pet.memory.forEach((m) => sel.memory.has(m.id) && (m.source === 'ai' && !m.confirmed ? aiItems : m.source === 'vet' ? vetItems : ownerItems).push(`${m.category}: ${m.text}${m.source === 'ai' && !m.confirmed ? ' (unconfirmed)' : ''}`));

  const section = (title, kind, items, note) => h('section', { class: `vets-sum-sec sec-${kind}` },
    h('div', { class: 'spread' }, h('h4', {}, title), prov(kind)), note ? h('p', { class: 'small muted' }, note) : null,
    items.length ? h('ul', {}, items.map((i) => h('li', {}, i))) : h('p', { class: 'small muted' }, 'Nothing selected.'));
  const doc = h('div', { class: 'vets-summary', id: 'vets-print' },
    h('header', { class: 'spread' }, h('div', {}, h('h3', {}, `${pet.avatar} ${pet.name} — Health summary`), h('div', { class: 'small muted' }, `Prepared by owner via PetOS · ${today()} · for ${pet.vet?.name || 'veterinarian'}`)), h('span', { class: 'small muted' }, `Microchip ${pet.microchip || '—'}`)),
    section('Vet-confirmed findings', 'vet', vetItems, 'From veterinary records.'),
    section('Measured / logged data', 'observed', observedItems, 'Daily logs entered by owner or captured by devices.'),
    section('Owner-reported', 'owner', ownerItems),
    section('AI observations — not a diagnosis', 'ai', aiItems, 'On-device heuristic interpretations for the vet to verify. These are not clinical findings.'),
    h('footer', { class: 'small muted' }, AI_NOTICE));
  modal('Summary preview', doc, [
    { label: 'Print', keepOpen: true, onClick: () => printDoc(doc) },
    { label: 'Share with vet', primary: true, onClick: () => {
      store.audit(`Shared health summary of ${pet.name} with ${pet.vet?.name || 'vet'} (${vetItems.length + observedItems.length + ownerItems.length + aiItems.length} items)`);
      pet.consults.unshift({ id: 'c' + Date.now(), kind: 'summary', vet: pet.vet?.name, clinic: pet.vet?.clinic, reason: 'Health summary shared', urgency: '—', slot: '—', mode: 'Secure share', status: 'Sent', at: today() });
      store.save(); toast('Summary shared securely (demo)', 'ok'); draw();
    } },
  ]);
}

function printDoc(doc) {
  const w = window.open('', '_blank', 'width=800,height=900');
  if (!w) return toast('Allow pop-ups to print', 'warn');
  w.document.write(`<!doctype html><title>Health summary</title><style>body{font:14px/1.5 system-ui,sans-serif;padding:32px;color:#222}h3{margin:0}h4{margin:16px 0 4px}section{border-left:4px solid #ccc;padding:4px 12px;margin:12px 0}.sec-vet{border-color:#2a7}.sec-ai{border-color:#a6c;background:#faf5ff}.sec-owner{border-color:#e90}.sec-observed{border-color:#38c}.badge{font-size:11px;border:1px solid #999;border-radius:99px;padding:1px 8px}.spread{display:flex;justify-content:space-between;align-items:center}.small{font-size:12px}.muted{color:#666}</style>${doc.outerHTML}`);
  w.document.close(); w.focus(); w.print();
}
