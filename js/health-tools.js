// Health tools: scan a report (OCR on device) → classify → suggest entries; calendar + reminders; print options.
import { store } from './store.js';
import { h, toast, modal } from './ui.js';
import { todayStr } from './alerts.js';

const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const loadScript = (src) => new Promise((res, rej) => {
  if (document.querySelector(`script[src="${src}"]`)) return res();
  const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load failed')); document.head.append(s);
});

// ---------------- custom reminders ----------------
export function occursOn(r, day) {
  if (!r?.date || day < r.date) return false;
  if (r.until && day > r.until) return false;
  if (r.date === day) return true;
  const a = new Date(r.date + 'T00:00:00'), b = new Date(day + 'T00:00:00');
  if (r.repeat === 'daily') return true;
  if (r.repeat === 'weekly') return Math.round((b - a) / 864e5) % 7 === 0;
  if (r.repeat === 'monthly') return a.getDate() === b.getDate();
  if (r.repeat === 'yearly') return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();
  return false;
}
const waLink = (text, phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
export function whatsappReminder(pet, r, day) {
  const phone = store.state.whatsapp || '';
  return waLink(`🐾 PetOS reminder for ${pet.name}: ${r.title}${r.time ? ' at ' + r.time : ''} (${day})`, phone);
}

// ---------------- calendar ----------------
function eventsOn(pet, day) {
  const ev = [];
  (pet.vaccines || []).forEach((v) => { if (v.due === day) ev.push({ icon: '💉', title: `${v.name} due`, kind: 'vac' }); if (v.date === day) ev.push({ icon: '💉', title: `${v.name} given`, kind: 'done' }); });
  (pet.medications || []).forEach((m) => {
    if (m.active === false || (m.startDate && day < m.startDate) || (m.endDate && day > m.endDate) || !(m.times || []).length) return;
    ev.push({ icon: '💊', title: `${m.name} · ${(m.times || []).join(', ')}`, kind: 'med' });
  });
  (pet.records || []).forEach((r) => { if (r.date === day) ev.push({ icon: '📄', title: r.title || r.type, kind: 'done' }); });
  (pet.reminders || []).forEach((r) => { if (occursOn(r, day)) ev.push({ icon: '🔔', title: `${r.time ? r.time + ' ' : ''}${r.title}`, kind: 'rem', r }); });
  return ev;
}

export function calendarView(pet, onChange) {
  pet.reminders ||= [];
  let cur = new Date(); cur.setDate(1);
  let sel = todayStr();
  const wrap = h('div', { class: 'cal' });
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

  function addReminder(day) {
    const title = h('input', { placeholder: 'e.g. Deworming, bath, nail trim' });
    const date = h('input', { type: 'date', value: day }), time = h('input', { type: 'time', value: '09:00' });
    const rep = h('select', {}, [['none', 'Once'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year']].map(([v, t]) => h('option', { value: v }, t)));
    modal('New reminder', h('div', { class: 'stack' }, title, h('div', { class: 'row' }, date, time), rep,
      h('div', { class: 'row' }, ['Deworming', 'Flea/tick', 'Bath', 'Nail trim', 'Vet visit', 'Grooming'].map((s) => h('button', { class: 'chip', type: 'button', onclick: () => { title.value = s; } }, s)))),
    [{ label: 'Save', primary: true, onClick: () => {
      if (!title.value.trim()) return toast('Add a title');
      pet.reminders.push({ id: uid('rm'), title: title.value.trim(), date: date.value || day, time: time.value, repeat: rep.value });
      store.save(); toast('Reminder saved', 'ok'); sel = date.value || day; draw(); onChange?.();
    } }]);
  }

  function draw() {
    const y = cur.getFullYear(), m = cur.getMonth();
    const first = new Date(y, m, 1), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
    const today = todayStr();
    const dayEv = eventsOn(pet, sel);
    wrap.replaceChildren(
      h('div', { class: 'cal-head' },
        h('button', { class: 'btn-icon', 'aria-label': 'Previous month', onclick: () => { cur.setMonth(m - 1); draw(); } }, '‹'),
        h('b', {}, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
        h('button', { class: 'btn-icon', 'aria-label': 'Next month', onclick: () => { cur.setMonth(m + 1); draw(); } }, '›')),
      h('div', { class: 'cal-grid' },
        ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'cal-dow' }, d)),
        days.map((d) => {
          const k = iso(d), ev = eventsOn(pet, k);
          return h('button', { class: `cal-day ${d.getMonth() !== m ? 'out' : ''} ${k === today ? 'today' : ''} ${k === sel ? 'sel' : ''}`, onclick: () => { sel = k; draw(); } },
            h('span', {}, d.getDate()), ev.length ? h('i', { class: `cal-dot ${ev.some((e) => e.kind === 'vac') ? 'vac' : ev.some((e) => e.kind === 'rem' || e.kind === 'med') ? 'rem' : ''}` }) : null);
        })),
      h('div', { class: 'cal-list' },
        h('div', { class: 'spread' }, h('b', {}, new Date(sel + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })),
          h('button', { class: 'btn btn-sm btn-primary', onclick: () => addReminder(sel) }, '+ Reminder')),
        dayEv.length ? h('ul', { class: 'cal-ev' }, dayEv.map((e) => h('li', {}, h('span', {}, `${e.icon} ${e.title}`),
          e.r ? h('span', { class: 'row' },
            h('a', { class: 'btn btn-sm', href: whatsappReminder(pet, e.r, sel), target: '_blank', rel: 'noopener', title: 'Send on WhatsApp' }, 'WhatsApp'),
            h('button', { class: 'btn-icon', 'aria-label': 'Delete reminder', onclick: () => { pet.reminders = pet.reminders.filter((x) => x.id !== e.r.id); store.save(); draw(); onChange?.(); } }, '✕')) : null)))
          : h('p', { class: 'muted small' }, 'Nothing on this day.')),
      waSettings());
  }

  function waSettings() {
    const inp = h('input', { type: 'tel', placeholder: 'WhatsApp number, e.g. +91 98…', value: store.state.whatsapp || '' });
    return h('details', { class: 'cal-wa' }, h('summary', { class: 'small' }, '📲 WhatsApp reminders'),
      h('p', { class: 'small muted' }, 'Reminders pop up as notifications while PetOS is open. Tap “WhatsApp” on any reminder to send it to yourself or family.'),
      h('div', { class: 'row' }, inp, h('button', { class: 'btn btn-sm', onclick: () => { store.state.whatsapp = inp.value.trim(); store.save(); toast('Saved', 'ok'); draw(); } }, 'Save')),
      h('a', { class: 'btn btn-sm', target: '_blank', rel: 'noopener', href: waLink(`🐾 ${pet.name} today:\n` + (eventsOn(pet, todayStr()).map((e) => `• ${e.title}`).join('\n') || 'Nothing due'), store.state.whatsapp) }, 'Send today’s list'));
  }
  draw();
  return wrap;
}

// ---------------- print options ----------------
export function printDialog(onPrint) {
  const secs = [['vaccines', 'Vaccinations'], ['meds', 'Medicines'], ['history', 'Health history'], ['profile', 'Allergies & conditions']];
  const boxes = secs.map(([id, label]) => h('label', { class: 'row' }, h('input', { type: 'checkbox', value: id, checked: true }), label));
  const range = h('select', {}, [['all', 'All time'], ['365', 'Last 12 months'], ['90', 'Last 3 months'], ['30', 'Last 30 days']].map(([v, t]) => h('option', { value: v }, t)));
  modal('Print health report', h('div', { class: 'stack' }, h('b', {}, 'Include'), boxes, h('b', {}, 'Time period'), range),
    [{ label: 'Print', primary: true, onClick: () => {
      const opts = { sections: boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value), days: range.value === 'all' ? null : +range.value };
      if (!opts.sections.length) return toast('Pick at least one section');
      onPrint(opts); setTimeout(() => window.print(), 50);
    } }]);
}

// ---------------- scan a report ----------------
const VACC = ['rabies', 'dhpp', 'dhppi', 'dhlpp', 'dapp', 'da2pp', 'parvo', 'distemper', 'lepto', 'leptospirosis', 'kennel cough', 'bordetella', 'corona', 'fvrcp', 'felv', 'nobivac', 'vanguard', 'canigen', 'megavac', 'raksharab', 'defensor'];
const KINDS = [
  ['vaccine', '💉 Vaccination card', /vaccin|booster|rabies|dhpp|nobivac|fvrcp|immuni[sz]/gi],
  ['lab', '🧪 Lab report', /haemoglobin|hemoglobin|\bwbc\b|\brbc\b|platelet|\balt\b|\bsgpt\b|creatinine|\bbun\b|urea|glucose|reference|range|\bcbc\b|biochem/gi],
  ['prescription', '💊 Prescription', /\brx\b|\btab\b|tablet|syrup|capsule|\bcap\b|\binj\b|drops|ointment|twice|daily|\bbid\b|\bod\b|\btid\b|after food|before food/gi],
  ['imaging', '🩻 X-ray / scan', /radiograph|x-?ray|ultrasound|usg|ecg|echo/gi],
  ['bill', '🧾 Bill', /invoice|bill|receipt|total|amount|gst|₹|rs\.?\s?\d/gi],
];
function classify(text) {
  const scores = KINDS.map(([id, label, re]) => [id, label, (text.match(re) || []).length]).sort((a, b) => b[2] - a[2]);
  return scores[0][2] ? scores[0] : ['other', '📄 Other document', 0];
}
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function dates(text) {
  const out = [];
  const pad = (n) => String(n).padStart(2, '0');
  const yy = (y) => (y.length === 2 ? '20' + y : y);
  for (const m of text.matchAll(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/g)) { const d = +m[1], mo = +m[2]; if (d <= 31 && mo <= 12) out.push(`${yy(m[3])}-${pad(mo)}-${pad(d)}`); }
  for (const m of text.matchAll(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{2,4})\b/gi)) out.push(`${yy(m[3])}-${pad(MON[m[2].toLowerCase()])}-${pad(+m[1])}`);
  return [...new Set(out)].filter((d) => !isNaN(new Date(d)));
}
function findItems(kind, text) {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter((l) => l.length > 2);
  const items = [];
  if (kind === 'vaccine' || kind === 'other') for (const l of lines) {
    const v = VACC.find((k) => l.toLowerCase().includes(k)); if (!v) continue;
    const ds = dates(l);
    items.push({ type: 'vaccine', label: `Vaccine: ${l.slice(0, 60)}`, data: { name: l.replace(/\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}/g, '').trim().slice(0, 50), date: ds[0] || '', due: ds[1] || '' } });
  }
  if (kind === 'prescription') for (const l of lines) {
    if (!/\b(tab|tablet|cap|capsule|syrup|susp|inj|drops?|ointment|gel|spray)\b/i.test(l)) continue;
    // Dose is copied EXACTLY from the prescription text — PetOS never suggests one.
    items.push({ type: 'med', label: `Medicine: ${l.slice(0, 70)}`, data: { name: l.split(/\s{2,}|\s-\s|,/)[0].slice(0, 50), dose: l, schedule: 'As written on prescription' } });
  }
  if (kind === 'lab') for (const l of lines) {
    const m = l.match(/^([A-Za-z][A-Za-z .()\/%-]{1,30})\s+([\d.]+)\s*([a-zA-Z\/%µ^0-9.]*)?.*?\b(H|L|High|Low)?\s*$/);
    if (m) items.push({ type: 'lab', label: `${m[1].trim()}: ${m[2]} ${m[3] || ''}${m[4] ? ' (' + m[4] + ')' : ''}`, data: null });
  }
  return items.slice(0, 20);
}
async function shrink(file) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 1000 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: img.width * s, height: img.height * s });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
async function readText(file, progress) {
  if (file.type === 'application/pdf') {
    const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 5); i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let rows = {}; tc.items.forEach((it) => { const y = Math.round(it.transform[5]); (rows[y] ||= []).push(it.str); });
      text += Object.keys(rows).sort((a, b) => b - a).map((y) => rows[y].join(' ')).join('\n') + '\n';
    }
    if (text.trim().length > 30) return text;
    progress('Scanned PDF — reading the image…');
    const page = await doc.getPage(1); const vp = page.getViewport({ scale: 2 });
    const c = Object.assign(document.createElement('canvas'), { width: vp.width, height: vp.height });
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    file = await new Promise((r) => c.toBlob(r, 'image/png'));
  }
  await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
  const { data } = await window.Tesseract.recognize(file, 'eng', { logger: (m) => m.status === 'recognizing text' && progress(`Reading… ${Math.round(m.progress * 100)}%`) });
  return data.text;
}

export function scanReport(pet, onDone) {
  const input = h('input', { type: 'file', accept: 'image/*,application/pdf', hidden: true });
  input.onchange = async () => {
    const file = input.files[0]; if (!file) return;
    const msg = h('p', { class: 'muted' }, 'Reading your report on this device…');
    const close = modal('Scanning report', h('div', { class: 'stack' }, msg));
    try {
      const text = await readText(file, (t) => { msg.textContent = t; });
      const thumb = file.type.startsWith('image/') ? await shrink(file).catch(() => null) : null;
      close();
      review(pet, file, text, thumb, onDone);
    } catch (e) { msg.textContent = 'Could not read this file. Try a clearer photo or a PDF.'; console.warn(e); }
  };
  input.click();
}

function review(pet, file, text, thumb, onDone) {
  const [kind0] = classify(text);
  const typeSel = h('select', {}, [...KINDS.map(([id, label]) => [id, label]), ['other', '📄 Other document']].map(([id, label]) => h('option', { value: id, selected: id === kind0 }, label)));
  const ds = dates(text);
  const date = h('input', { type: 'date', value: ds[0] && ds[0] <= todayStr() ? ds[0] : todayStr() });
  const title = h('input', { value: `${(KINDS.find((k) => k[0] === kind0)?.[1] || 'Document').replace(/^\S+\s/, '')} — ${file.name.replace(/\.[^.]+$/, '')}`.slice(0, 80) });
  const box = h('div', { class: 'stack' });
  let items = [];
  const drawItems = () => {
    items = findItems(typeSel.value, text);
    box.replaceChildren(items.length ? h('b', {}, 'Found in the report — tick what to add:') : h('p', { class: 'small muted' }, 'No items recognised. The report is still saved.'),
      ...items.map((it, i) => h('label', { class: 'row scan-item' }, it.data ? h('input', { type: 'checkbox', checked: true, 'data-i': i }) : h('span', {}, '•'), it.label)));
  };
  typeSel.onchange = drawItems; drawItems();
  modal('Check & save', h('div', { class: 'stack' },
    h('div', { class: 'row' }, typeSel, date), title, box,
    h('details', {}, h('summary', { class: 'small' }, 'Text read from the report'), h('pre', { class: 'scan-text' }, text.slice(0, 4000))),
    h('p', { class: 'small muted' }, 'Read on your device. Please check — reading can make mistakes. Doses are copied exactly, never suggested.')),
  [{ label: 'Save', primary: true, onClick: () => {
    pet.records ||= []; pet.vaccines ||= []; pet.medications ||= [];
    const picked = [...box.querySelectorAll('input[type=checkbox]:checked')].map((c) => items[+c.dataset.i]);
    const labs = typeSel.value === 'lab' ? items.map((i) => i.label) : [];
    pet.records.unshift({ id: uid('r'), type: typeSel.value === 'vaccine' ? 'visit' : typeSel.value === 'lab' ? 'lab' : 'visit', date: date.value, title: title.value,
      details: labs.length ? labs.join('; ') : `Scanned ${file.name}`, source: 'owner', attachments: thumb ? [{ name: file.name, type: 'image/jpeg', dataUrl: thumb }] : [], ocrText: text.slice(0, 6000) });
    for (const it of picked) {
      if (it.type === 'vaccine') pet.vaccines.push({ id: uid('v'), ...it.data, date: it.data.date || date.value, source: 'owner' });
      if (it.type === 'med') pet.medications.push({ id: uid('md'), ...it.data, times: [], taken: {}, active: true, startDate: date.value, source: 'owner' });
    }
    store.save(); store.audit(`Report scanned and saved (${pet.name})`);
    toast(`Saved${picked.length ? ` + ${picked.length} item${picked.length > 1 ? 's' : ''}` : ''}`, 'ok'); onDone?.();
  } }]);
}
