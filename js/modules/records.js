// Health Records & Alerts — vaccinations, medications, health history, alerts.
// Safety: PetOS never computes vaccine schedules and never suggests doses.
// Everything here is entered by the owner from the vet card / prescription label.
import { store } from '../store.js';
import { h, card, prov, pageHeader, toast, modal } from '../ui.js';
import { computeAlerts, exportICS, todayStr, daysUntil, medActiveToday } from '../alerts.js';
import { scanReport, calendarView, printDialog } from '../health-tools.js';

const TAB_KEY = 'petos.recordsTab';
const TABS = [['alerts', 'To do'], ['calendar', 'Calendar'], ['vaccines', 'Vaccines'], ['meds', 'Medicines'], ['history', 'Reports & history']];
const VACCINE_SUGGEST = {
  dog: ['DHPPi', 'Rabies', 'Leptospirosis', 'Bordetella (kennel cough)', 'Coronavirus'],
  cat: ['FVRCP', 'Rabies', 'FeLV'],
};
const REC_TYPES = [['vet-visit', 'Vet visit', '🩺'], ['lab', 'Lab result', '🧪'], ['surgery', 'Surgery', '🏥'], ['symptom', 'Symptom', '🤒'], ['weight', 'Weight', '⚖️'], ['deworming', 'Deworming', '🪱'], ['flea-tick', 'Flea / tick', '🐜'], ['dental', 'Dental', '🦷'], ['other', 'Other', '📄']];
const REC_LABEL = Object.fromEntries(REC_TYPES.map(([k, l, i]) => [k, `${i} ${l}`]));
const MED_KINDS = [['medication', 'Medication'], ['deworming', 'Deworming (preventive)'], ['flea-tick', 'Flea / tick (preventive)']];
const MAX_FILE = 1024 * 1024;

const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmt = (s) => { if (!s) return '—'; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? s : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return todayStr(d); };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const hmToMin = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };

function field(label, input, help) {
  return h('label', { class: 'rec-field' }, h('span', { class: 'rec-label' }, label), input, help ? h('span', { class: 'small muted' }, help) : null);
}
const inp = (attrs) => h('input', attrs);
const sel = (value, opts, attrs = {}) => h('select', attrs, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
const sourceSel = (v) => sel(v || 'owner', [['owner', 'Owner-reported'], ['vet', 'Vet-confirmed (from vet record)']]);

export function vaccineStatus(v) {
  const n = daysUntil(v?.due);
  if (n == null) return h('span', { class: 'pill' }, 'No due date');
  if (n < 0) return h('span', { class: 'pill pill-alert' }, `Overdue ${-n}d`);
  if (n === 0) return h('span', { class: 'pill pill-alert' }, 'Due today');
  if (n <= 30) return h('span', { class: 'pill pill-warn' }, `Due in ${n} day${n === 1 ? '' : 's'}`);
  return h('span', { class: 'pill pill-ok' }, 'Up to date');
}

function storageWarn() {
  try {
    const kb = Math.round(JSON.stringify(store.state).length / 1024);
    if (kb > 3500) toast(`Device storage is nearly full (~${kb} KB). Remove large attachments or the latest changes may not save.`, 'warn');
  } catch {}
}

export default function render(root, ctx) {
  root.classList.add('m-records');
  const pet = store.pet;
  if (!pet) {
    root.replaceChildren(pageHeader('Health Records & Alerts', 'Vaccinations, medications and health history for each pet.'),
      h('div', { class: 'card empty' }, h('h2', {}, 'No pet yet'), h('p', { class: 'muted' }, 'Add a pet to start keeping health records and reminders.'),
        h('a', { class: 'btn btn-primary', href: '#/pets' }, '+ Add a pet')));
    return;
  }
  pet.vaccines ||= []; pet.medications ||= []; pet.records ||= []; pet.timeline ||= [];
  pet.vaccines.forEach((v) => { v.id ||= uid('v'); });
  pet.medications.forEach((m) => { m.id ||= uid('md'); m.times ||= []; m.taken ||= {}; if (m.active == null) m.active = true; });
  pet.records.forEach((r) => { r.id ||= uid('r'); r.attachments ||= []; });

  let tab = sessionStorage.getItem(TAB_KEY) || 'alerts';
  let filter = 'all';
  let printOpts = { sections: ['vaccines', 'meds', 'history', 'profile'], days: null };
  const commit = (msg) => { store.save(); if (msg) store.audit(msg); storageWarn(); draw(); };
  const timeline = (date, type, title, source) => { pet.timeline.unshift({ date: date || todayStr(), type, title, source }); };

  function draw() {
    const alerts = computeAlerts(store.state);
    const mine = alerts.filter((a) => a.petId === pet.id);
    const urgent = mine.filter((a) => a.level !== 'info').length;
    const head = h('div', { class: 'page-head' }, h('h1', {}, `${pet.name}'s health`),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', onclick: () => scanReport(pet, () => { tab = 'history'; draw(); }) }, '📄 Upload report'),
        h('button', { class: 'btn', onclick: () => printDialog((o) => { printOpts = o; draw(); }) }, '🖨 Print'),
        h('button', { class: 'btn btn-ghost', onclick: () => exportICS([pet]) }, '📅 Phone calendar')));
    const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label]) => h('button', {
      class: `tab ${tab === id ? 'active' : ''}`, role: 'tab', 'aria-selected': tab === id ? 'true' : 'false',
      onclick: () => { tab = id; sessionStorage.setItem(TAB_KEY, id); draw(); },
    }, label, id === 'alerts' && urgent ? h('span', { class: 'rec-count' }, String(urgent)) : null)));
    const body = tab === 'calendar' ? calendarView(pet) : tab === 'vaccines' ? vaccinesView() : tab === 'meds' ? medsView() : tab === 'history' ? historyView() : alertsView(alerts);
    root.replaceChildren(head, tabs, body,
      printSummary());
  }

  // ---------- Alerts ----------
  function alertsView(alerts) {
    const others = alerts.filter((a) => a.petId !== pet.id);
    const mine = alerts.filter((a) => a.petId === pet.id);
    const item = (a) => h('li', { class: `rec-alert lvl-${a.level}` },
      h('span', { class: `bell-dot lvl-${a.level}` }),
      h('div', { class: 'grow' }, h('b', {}, a.title), h('div', { class: 'small muted' }, `${a.petName} · ${a.kind}${a.when ? ' · ' + a.when : ''}`)),
      a.petId !== pet.id ? h('button', { class: 'btn btn-sm', onclick: () => { store.setPet(a.petId); ctx.navigate('#/records'); window.dispatchEvent(new HashChangeEvent('hashchange')); } }, 'Open') :
        a.kind === 'medication' ? h('button', { class: 'btn btn-sm', onclick: () => { tab = 'meds'; draw(); } }, 'View') :
        a.kind === 'vaccine' ? h('button', { class: 'btn btn-sm', onclick: () => { tab = 'vaccines'; draw(); } }, 'View') :
        h('button', { class: 'btn btn-sm', onclick: () => recordForm({ type: 'weight' }) }, 'Log weight'));
    return h('div', { class: 'stack' },
      card(`For ${pet.name}`, mine.length ? h('ul', { class: 'list rec-alerts' }, mine.map(item)) : h('p', { class: 'muted' }, `Nothing due for ${pet.name}. All caught up.`)),
      others.length ? card('Other pets', h('ul', { class: 'list rec-alerts' }, others.map(item))) : null,
      h('div', { class: 'notice small' }, 'Alerts are built only from due dates and dose times you entered. Vaccine schedules vary by region, lifestyle and health — your vet decides them. Use the 🔔 bell to enable browser reminders (they work while PetOS is open).'));
  }

  // ---------- Vaccinations ----------
  function vaccinesView() {
    const list = [...pet.vaccines].sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
    return card('Vaccinations', list.length ? h('div', { class: 'rec-table-wrap' }, h('table', { class: 'rec-table' },
      h('thead', {}, h('tr', {}, ['Vaccine', 'Given', 'Next due', 'Status', 'Clinic', 'Source', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, list.map((v) => h('tr', {},
        h('td', { 'data-l': 'Vaccine' }, h('b', {}, v.name), v.batch ? h('div', { class: 'small muted' }, `Batch ${v.batch}`) : null),
        h('td', { 'data-l': 'Given' }, fmt(v.date)), h('td', { 'data-l': 'Next due' }, fmt(v.due)),
        h('td', { 'data-l': 'Status' }, vaccineStatus(v)), h('td', { 'data-l': 'Clinic' }, v.clinic || '—'),
        h('td', { 'data-l': 'Source' }, prov(v.source || 'owner')),
        h('td', { class: 'rec-actions' }, h('button', { class: 'btn btn-sm btn-ghost', onclick: () => vaccineForm(v) }, 'Edit'),
          h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { if (confirm(`Delete ${v.name}?`)) { pet.vaccines = pet.vaccines.filter((x) => x.id !== v.id); commit(`Vaccine deleted: ${v.name} (${pet.name})`); } } }, 'Delete'))))))) :
      h('p', { class: 'muted' }, 'No vaccinations recorded yet. Copy them from your vet card or vaccination booklet.'),
    { action: h('button', { class: 'btn btn-primary btn-sm', onclick: () => vaccineForm() }, '+ Add vaccination') });
  }

  function vaccineForm(v) {
    const edit = !!v; v = v || {};
    const sugg = VACCINE_SUGGEST[pet.species] || [];
    const name = inp({ value: v.name || '', list: 'rec-vac-sugg', placeholder: 'e.g. as written on the vet card', required: true });
    const dl = h('datalist', { id: 'rec-vac-sugg' }, sugg.map((s) => h('option', { value: s })));
    const date = inp({ type: 'date', value: v.date || '' }), due = inp({ type: 'date', value: v.due || '' });
    const batch = inp({ value: v.batch || '' }), clinic = inp({ value: v.clinic || pet.vet?.clinic || '' }), vet = inp({ value: v.vet || pet.vet?.name || '' });
    const notes = h('textarea', { rows: 2 }, v.notes || ''), source = sourceSel(v.source);
    const err = h('p', { class: 'small rec-err' });
    const body = h('div', { class: 'stack rec-form' },
      field('Vaccine name *', h('div', {}, name, dl), sugg.length ? `Suggestions for ${pet.species}s are common names only — your vet decides which vaccines and schedule.` : 'Type the name exactly as on the vet card.'),
      sugg.length ? h('div', { class: 'row' }, sugg.map((s) => h('button', { type: 'button', class: 'chip', onclick: () => { name.value = s; } }, s))) : null,
      h('div', { class: 'grid-2' }, field('Date given', date), field('Next due date', due, 'Enter the date your vet wrote. PetOS never calculates it.')),
      h('div', { class: 'grid-2' }, field('Batch / lot no.', batch), field('Clinic', clinic)),
      h('div', { class: 'grid-2' }, field('Vet', vet), field('Source', source)),
      field('Notes', notes), err);
    const close = modal(edit ? 'Edit vaccination' : 'Add vaccination', body, [
      { label: 'Cancel' },
      { label: 'Save', primary: true, keepOpen: true, onClick: () => {
        if (!name.value.trim()) { err.textContent = 'Please enter the vaccine name.'; return; }
        if (date.value && due.value && due.value < date.value) { err.textContent = 'Next due date is before the date given — please check the vet card.'; return; }
        const data = { name: name.value.trim(), date: date.value, due: due.value, batch: batch.value.trim(), clinic: clinic.value.trim(), vet: vet.value.trim(), notes: notes.value.trim(), source: source.value };
        if (edit) Object.assign(v, data);
        else { pet.vaccines.push({ id: uid('v'), ...data }); timeline(data.date, 'vaccine', `Vaccination: ${data.name}`, data.source); }
        close(); commit(`Vaccine ${edit ? 'updated' : 'added'}: ${data.name} (${pet.name})`); toast('Vaccination saved', 'ok');
      } }]);
  }

  // ---------- Medications ----------
  function adherence(m) {
    const today = todayStr(); let exp = 0, got = 0;
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      if (m.startDate && m.startDate > d) continue;
      if (m.endDate && m.endDate < d) continue;
      for (const t of m.times || []) {
        if (d === today && (hmToMin(t) ?? 0) > nowMin()) continue;
        exp++; if ((m.taken?.[d] || []).includes(t)) got++;
      }
    }
    return exp ? Math.round((got / exp) * 100) : null;
  }

  function medsView() {
    const today = todayStr();
    const todays = pet.medications.filter((m) => medActiveToday(m, today) && (m.times || []).length);
    const doses = todays.flatMap((m) => m.times.map((t) => ({ m, t }))).sort((a, b) => a.t.localeCompare(b.t));
    const checklist = card(`Today's doses · ${fmt(today)}`, doses.length ? h('ul', { class: 'list rec-doses' }, doses.map(({ m, t }) => {
      const given = (m.taken[today] || []).includes(t);
      const late = !given && (hmToMin(t) ?? 0) + 60 < nowMin();
      return h('li', { class: given ? 'done' : late ? 'late' : '' },
        h('span', { class: 'rec-time' }, t),
        h('div', { class: 'grow' }, h('b', {}, m.name), h('div', { class: 'small muted' }, m.dose || 'Dose: see prescription label')),
        given ? h('span', { class: 'pill pill-ok' }, '✓ Given') : late ? h('span', { class: 'pill pill-warn' }, 'Not marked') : null,
        h('button', { class: `btn btn-sm ${given ? 'btn-ghost' : 'btn-primary'}`, onclick: () => {
          const arr = (m.taken[today] ||= []);
          if (given) m.taken[today] = arr.filter((x) => x !== t); else arr.push(t);
          commit(); if (!given) toast(`${m.name} ${t} marked given`, 'ok');
        } }, given ? 'Undo' : 'Mark given'));
    })) : h('p', { class: 'muted' }, 'No doses scheduled for today.'));

    const list = card('Medications & preventives', pet.medications.length ? h('div', { class: 'grid' }, pet.medications.map((m) => {
      const adh = adherence(m);
      const ends = m.endDate ? daysUntil(m.endDate) : null;
      return h('div', { class: `rec-med ${m.active === false ? 'inactive' : ''}` },
        h('div', { class: 'spread' }, h('b', {}, m.name), prov(m.source || 'owner')),
        h('div', { class: 'small muted' }, (MED_KINDS.find(([k]) => k === (m.kind || 'medication')) || [])[1], m.purpose ? ` · ${m.purpose}` : ''),
        h('dl', { class: 'kv small' },
          h('dt', {}, 'Dose'), h('dd', {}, m.dose || '—'),
          h('dt', {}, 'Schedule'), h('dd', {}, m.schedule || '—'),
          h('dt', {}, 'Times'), h('dd', {}, (m.times || []).join(', ') || '—'),
          h('dt', {}, 'Course'), h('dd', {}, `${fmt(m.startDate)} → ${m.endDate ? fmt(m.endDate) : 'ongoing'}`),
          m.prescribedBy ? [h('dt', {}, 'Prescribed by'), h('dd', {}, m.prescribedBy)] : null),
        adh != null ? h('div', { class: 'small' }, `Adherence (last 7 days): ${adh}%`, h('div', { class: 'meter' }, h('span', { style: { width: adh + '%' } }))) : null,
        ends != null && ends >= 0 && ends <= 3 ? h('p', { class: 'small rec-err' }, `Course ends ${ends === 0 ? 'today' : `in ${ends} day(s)`}. Ask your vet before stopping or refilling.`) : null,
        h('div', { class: 'row' },
          h('label', { class: 'small rec-toggle' }, h('input', { type: 'checkbox', checked: m.active !== false, onchange: (e) => { m.active = e.target.checked; commit(`Medication ${m.active ? 'activated' : 'paused'}: ${m.name} (${pet.name})`); } }), ' Active'),
          h('button', { class: 'btn btn-sm btn-ghost', onclick: () => medForm(m) }, 'Edit'),
          h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { if (confirm(`Delete ${m.name}?`)) { pet.medications = pet.medications.filter((x) => x.id !== m.id); commit(`Medication deleted: ${m.name} (${pet.name})`); } } }, 'Delete')));
    })) : h('p', { class: 'muted' }, 'No medications or preventives recorded.'),
    { action: h('div', { class: 'row' }, h('button', { class: 'btn btn-sm', onclick: () => medForm({ kind: 'deworming' }) }, '+ Deworming / flea-tick'), h('button', { class: 'btn btn-primary btn-sm', onclick: () => medForm() }, '+ Add medication')) });
    return h('div', { class: 'stack' }, h('div', { class: 'notice small' }, '💊 PetOS never suggests, calculates or changes doses. Never give human medicines to pets. If a dose is missed, ask your vet or the label — do not double up.'), checklist, list);
  }

  function medForm(m) {
    const edit = !!m?.id; m = m || {};
    const kind = sel(m.kind || 'medication', MED_KINDS);
    const name = inp({ value: m.name || '', placeholder: 'Name as on the label' }), purpose = inp({ value: m.purpose || '', placeholder: 'e.g. as explained by your vet' });
    const dose = inp({ value: m.dose || '', placeholder: 'e.g. exactly as printed on the label' });
    const schedule = inp({ value: m.schedule || '', placeholder: 'e.g. twice daily with food / monthly on the 1st' });
    const start = inp({ type: 'date', value: m.startDate || todayStr() }), end = inp({ type: 'date', value: m.endDate || '' });
    const by = inp({ value: m.prescribedBy || pet.vet?.name || '' }), source = sourceSel(m.source || 'vet');
    const active = h('input', { type: 'checkbox', checked: m.active !== false });
    const timesBox = h('div', { class: 'row' });
    const addTime = (v = '') => { const row = h('span', { class: 'rec-timein' }, inp({ type: 'time', value: v }), h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Remove time', onclick: () => row.remove() }, '✕')); timesBox.append(row); };
    (m.times?.length ? m.times : ['']).forEach(addTime);
    const err = h('p', { class: 'small rec-err' });
    const body = h('div', { class: 'stack rec-form' },
      h('div', { class: 'grid-2' }, field('Type', kind), field('Name *', name)),
      field('Purpose', purpose),
      field('Dose exactly as prescribed *', dose, 'Copy from the prescription label. PetOS never suggests doses.'),
      field('Schedule (text)', schedule, 'For monthly / quarterly preventives write the schedule your vet gave.'),
      field('Times of day (for reminders)', h('div', { class: 'stack' }, timesBox, h('button', { type: 'button', class: 'btn btn-sm', style: { width: 'fit-content' }, onclick: () => addTime() }, '+ Add time'))),
      h('div', { class: 'grid-2' }, field('Start date', start), field('End date', end, 'Leave empty if ongoing.')),
      h('div', { class: 'grid-2' }, field('Prescribed by', by), field('Source', source)),
      h('label', { class: 'rec-toggle' }, active, ' Active'), err);
    const close = modal(edit ? 'Edit medication' : 'Add medication / preventive', body, [
      { label: 'Cancel' },
      { label: 'Save', primary: true, keepOpen: true, onClick: () => {
        if (!name.value.trim()) { err.textContent = 'Please enter the name.'; return; }
        if (!dose.value.trim()) { err.textContent = 'Please copy the dose exactly from the prescription label (or write "as directed by vet").'; return; }
        if (end.value && start.value && end.value < start.value) { err.textContent = 'End date is before start date.'; return; }
        const times = [...new Set([...timesBox.querySelectorAll('input')].map((i) => i.value).filter(Boolean))].sort();
        const data = { kind: kind.value, name: name.value.trim(), purpose: purpose.value.trim(), dose: dose.value.trim(), schedule: schedule.value.trim(), times, startDate: start.value, endDate: end.value, prescribedBy: by.value.trim(), source: source.value, active: active.checked };
        if (edit) Object.assign(m, data);
        else { pet.medications.push({ id: uid('md'), taken: {}, ...data }); timeline(data.startDate, 'medication', `Started: ${data.name}`, data.source); }
        close(); commit(`Medication ${edit ? 'updated' : 'added'}: ${data.name} (${pet.name})`); toast('Saved', 'ok');
      } }]);
  }

  // ---------- Health history ----------
  function historyView() {
    const recs = [...pet.records].filter((r) => filter === 'all' || r.type === filter).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const chips = h('div', { class: 'row' }, [['all', 'All'], ...REC_TYPES.map(([k, l, i]) => [k, `${i} ${l}`])].map(([k, l]) =>
      h('button', { class: `chip ${filter === k ? 'active' : ''}`, onclick: () => { filter = k; draw(); } }, l)));
    return card('Health history', h('div', { class: 'stack' }, chips,
      recs.length ? h('ol', { class: 'rec-timeline' }, recs.map((r) => h('li', {},
        h('div', { class: 'rec-tl-date' }, fmt(r.date)),
        h('div', { class: 'rec-tl-body' },
          h('div', { class: 'spread' }, h('div', {}, h('span', { class: 'badge' }, REC_LABEL[r.type] || r.type), ' ', h('b', {}, r.title)), prov(r.source || 'owner')),
          r.details ? h('p', { class: 'rec-details' }, r.details) : null,
          r.vet ? h('div', { class: 'small muted' }, `Vet: ${r.vet}`) : null,
          r.attachments?.length ? h('div', { class: 'row rec-atts' }, r.attachments.map((a) =>
            String(a.type).startsWith('image/') ? h('a', { href: a.dataUrl, download: a.name, title: a.name }, h('img', { src: a.dataUrl, alt: a.name })) :
              h('a', { class: 'chip', href: a.dataUrl, download: a.name }, `📎 ${a.name}`))) : null,
          h('div', { class: 'row' }, h('button', { class: 'btn btn-sm btn-ghost', onclick: () => recordForm(r) }, 'Edit'),
            h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { if (confirm(`Delete "${r.title}"?`)) { pet.records = pet.records.filter((x) => x.id !== r.id); commit(`Health record deleted: ${r.title} (${pet.name})`); } } }, 'Delete')))))) :
        h('p', { class: 'muted' }, filter === 'all' ? 'No health records yet. Add vet visits, lab results, symptoms and weights to build a history your vet can use.' : 'No records of this type.')),
    { action: h('button', { class: 'btn btn-primary btn-sm', onclick: () => recordForm() }, '+ Add record') });
  }

  function recordForm(r) {
    const edit = !!r?.id; r = r || {};
    const type = sel(r.type || 'vet-visit', REC_TYPES.map(([k, l]) => [k, l]));
    const date = inp({ type: 'date', value: r.date || todayStr(), max: todayStr() });
    const title = inp({ value: r.title || '', placeholder: 'e.g. Annual check-up' });
    const details = h('textarea', { rows: 4, placeholder: 'What the vet said / what you observed. Write it as it happened.' }, r.details || '');
    const vet = inp({ value: r.vet || '' }), source = sourceSel(r.source);
    const weight = inp({ type: 'number', step: '0.01', min: '0', value: r.weightKg ?? '' });
    const weightRow = field('Weight (kg)', weight, 'Also updates the pet profile weight.');
    const syncType = () => { weightRow.hidden = type.value !== 'weight'; };
    type.addEventListener('change', syncType); syncType();
    let atts = [...(r.attachments || [])];
    const attList = h('div', { class: 'row' });
    const drawAtts = () => attList.replaceChildren(...atts.map((a, i) => h('span', { class: 'chip' }, `📎 ${a.name}`, h('button', { type: 'button', class: 'btn-icon', 'aria-label': `Remove ${a.name}`, onclick: () => { atts.splice(i, 1); drawAtts(); } }, '✕'))));
    drawAtts();
    const file = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, onchange: async (e) => {
      for (const f of e.target.files) {
        if (f.size > MAX_FILE) { toast(`${f.name} is over 1 MB — please compress or photograph at lower resolution`, 'warn'); continue; }
        if (!(f.type.startsWith('image/') || f.type === 'application/pdf')) { toast(`${f.name}: only images or PDF`, 'warn'); continue; }
        const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(f); });
        atts.push({ name: f.name, type: f.type, dataUrl });
      }
      e.target.value = ''; drawAtts();
    } });
    const err = h('p', { class: 'small rec-err' });
    const body = h('div', { class: 'stack rec-form' },
      h('div', { class: 'grid-2' }, field('Type', type), field('Date', date)),
      field('Title *', title), weightRow, field('Details', details),
      h('div', { class: 'grid-2' }, field('Vet', vet), field('Source', source)),
      field('Attachments (images / PDF, max 1 MB each)', h('div', { class: 'stack' }, file, attList), 'Files are stored on this device (and in your account backup if signed in). Device storage is limited to a few MB — keep attachments small.'),
      err);
    const close = modal(edit ? 'Edit health record' : 'Add health record', body, [
      { label: 'Cancel' },
      { label: 'Save', primary: true, keepOpen: true, onClick: () => {
        const w = parseFloat(weight.value);
        if (type.value === 'weight' && !(w > 0)) { err.textContent = 'Please enter a weight in kg.'; return; }
        const t = title.value.trim() || (type.value === 'weight' ? `Weight ${w} kg` : '');
        if (!t) { err.textContent = 'Please add a title.'; return; }
        const data = { type: type.value, date: date.value || todayStr(), title: t, details: details.value.trim(), vet: vet.value.trim(), source: source.value, attachments: atts };
        if (type.value === 'weight') data.weightKg = w;
        if (edit) Object.assign(r, data);
        else { pet.records.push({ id: uid('r'), ...data }); timeline(data.date, data.type, t, data.source); }
        if (type.value === 'weight') {
          const latest = [...pet.records].filter((x) => x.type === 'weight' && x.weightKg > 0).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
          if (latest) pet.weightKg = latest.weightKg;
        }
        if (atts.length && atts !== r.attachments) store.audit(`Attachment(s) stored for ${pet.name}`);
        close(); commit(`Health record ${edit ? 'updated' : 'added'}: ${t} (${pet.name})`); toast('Record saved', 'ok');
      } }]);
  }

  // ---------- Printable summary ----------
  function printSummary() {
    const meds = pet.medications.filter((m) => m.active !== false);
    const since = printOpts.days ? new Date(Date.now() - printOpts.days * 864e5).toISOString().slice(0, 10) : '';
    const inRange = (d) => !since || !d || d >= since;
    const has = (k) => printOpts.sections.includes(k);
    const recs = [...pet.records].filter((r) => inRange(r.date)).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 50);
    const table = (cols, rows) => h('table', { class: 'rec-ptable' }, h('thead', {}, h('tr', {}, cols.map((c) => h('th', {}, c)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c ?? '—'))))));
    return h('section', { class: 'rec-print', 'aria-hidden': 'true' },
      h('h1', {}, `Health summary — ${pet.name}`),
      h('p', {}, `${pet.species || ''}${pet.breed ? ' · ' + pet.breed : ''}${pet.sex ? ' · ' + pet.sex : ''}${pet.dob ? ' · born ' + fmt(pet.dob) : ''}${pet.weightKg ? ' · ' + pet.weightKg + ' kg' : ''}${pet.microchip ? ' · microchip ' + pet.microchip : ''}`),
      !has('profile') ? null : h('p', {}, `Conditions: ${(pet.conditions || []).join(', ') || 'none recorded'}. Allergies: ${(pet.allergies || []).join(', ') || 'none recorded'}.`),
      !has('vaccines') ? null : h('h2', {}, 'Vaccinations'), !has('vaccines') ? null : pet.vaccines.filter((v) => inRange(v.date) || inRange(v.due)).length ? table(['Vaccine', 'Given', 'Next due', 'Batch', 'Clinic', 'Source'], pet.vaccines.filter((v) => inRange(v.date) || inRange(v.due)).map((v) => [v.name, fmt(v.date), fmt(v.due), v.batch, v.clinic, v.source === 'vet' ? 'Vet-confirmed' : 'Owner-reported'])) : h('p', {}, 'None recorded.'),
      !has('meds') ? null : h('h2', {}, 'Current medications & preventives'), !has('meds') ? null : meds.length ? table(['Name', 'Dose (as prescribed)', 'Schedule / times', 'Course', 'Prescribed by'], meds.map((m) => [m.name, m.dose, [m.schedule, (m.times || []).join(', ')].filter(Boolean).join(' · '), `${fmt(m.startDate)} → ${m.endDate ? fmt(m.endDate) : 'ongoing'}`, m.prescribedBy])) : h('p', {}, 'None recorded.'),
      !has('history') ? null : h('h2', {}, `Health history${printOpts.days ? ` (last ${printOpts.days} days)` : ''}`), !has('history') ? null : recs.length ? table(['Date', 'Type', 'Title', 'Details', 'Source'], recs.map((r) => [fmt(r.date), (REC_LABEL[r.type] || r.type).replace(/^\S+\s/, ''), r.title, r.details, r.source === 'vet' ? 'Vet-confirmed' : 'Owner-reported'])) : h('p', {}, 'None recorded.'),
      h('p', { class: 'small' }, `Generated by PetOS on ${fmt(todayStr())}. Owner-maintained record; please verify against clinic records. Not a diagnosis.`));
  }

  draw();
}
