// PetOS alerts: computes reminders across all pets, renders the header bell,
// browser notifications and .ics calendar export. Never invents schedules —
// only uses dates/times the owner entered from the vet card or prescription.
import { store } from './store.js';
import { h, toast } from './ui.js';
import { occursOn } from './health-tools.js';

const DAY = 86400000;
export const todayStr = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
const parseDay = (s) => { if (!s) return null; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? null : d; };
export const daysUntil = (s) => { const d = parseDay(s); if (!d) return null; return Math.round((d - parseDay(todayStr())) / DAY); };
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const hmToMin = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };

export function medActiveToday(m, day = todayStr()) {
  if (!m || m.active === false) return false;
  if (m.startDate && m.startDate > day) return false;
  if (m.endDate && m.endDate < day) return false;
  return true;
}

export function computeAlerts(state) {
  const out = [];
  try {
    const pets = Array.isArray(state?.pets) ? state.pets : [];
    const today = todayStr();
    const nowMin = hmToMin(nowHM());
    for (const p of pets) {
      if (!p) continue;
      const base = { petId: p.id, petName: p.name || 'Pet', href: '#/records' };
      (p.vaccines || []).forEach((v, i) => {
        const n = daysUntil(v?.due);
        if (n == null) return;
        const vid = v.id || `v${i}`;
        if (n < 0) out.push({ ...base, id: `vac-${p.id}-${vid}-${v.due}`, level: 'overdue', kind: 'vaccine', title: `${v.name || 'Vaccine'} overdue by ${-n} day${n === -1 ? '' : 's'}`, when: v.due });
        else if (n === 0) out.push({ ...base, id: `vac-${p.id}-${vid}-${v.due}`, level: 'today', kind: 'vaccine', title: `${v.name || 'Vaccine'} due today`, when: v.due });
        else if (n <= 30) out.push({ ...base, id: `vac-${p.id}-${vid}-${v.due}`, level: 'due-soon', kind: 'vaccine', title: `${v.name || 'Vaccine'} due in ${n} day${n === 1 ? '' : 's'}`, when: v.due });
      });
      (p.medications || []).forEach((m, i) => {
        if (!medActiveToday(m, today)) return;
        const mid = m.id || `m${i}`;
        const given = (m.taken && m.taken[today]) || [];
        for (const t of m.times || []) {
          if (given.includes(t)) continue;
          const tm = hmToMin(t);
          const late = tm != null && nowMin > tm + 60;
          out.push({ ...base, id: `med-${p.id}-${mid}-${today}-${t}`, level: late ? 'overdue' : 'today', kind: 'medication', title: `${m.name || 'Medication'} at ${t} — not marked given`, when: `${today} ${t}` });
        }
        if (m.endDate) {
          const n = daysUntil(m.endDate);
          if (n != null && n >= 0 && n <= 3) out.push({ ...base, id: `medend-${p.id}-${mid}-${m.endDate}`, level: 'info', kind: 'medication', title: `${m.name || 'Medication'} course ends ${n === 0 ? 'today' : `in ${n} day${n === 1 ? '' : 's'}`} — ask your vet before stopping or refilling`, when: m.endDate });
        }
      });
      (p.reminders || []).forEach((r) => {
        if (!occursOn(r, today) || r.done?.[today]) return;
        const tm = hmToMin(r.time);
        out.push({ ...base, id: `rem-${p.id}-${r.id}-${today}`, level: tm != null && nowMin > tm + 60 ? 'overdue' : 'today', kind: 'reminder', title: `${r.title}${r.time ? ' at ' + r.time : ''}`, when: `${today} ${r.time || ''}`, reminder: r });
      });
      const weights = [
        ...(p.records || []).filter((r) => r?.type === 'weight').map((r) => r.date),
        ...(p.logs || []).filter((l) => l?.weightKg && l.source !== 'device').map((l) => l.date),
      ].filter(Boolean).sort();
      const last = weights[weights.length - 1];
      const since = last ? -daysUntil(last) : null;
      if (since == null || since > 60) out.push({ ...base, id: `wt-${p.id}`, level: 'info', kind: 'record', title: last ? `No weight recorded in ${since} days` : 'No weight recorded yet', when: last || '' });
    }
  } catch (e) { console.warn('computeAlerts failed', e); }
  const rank = { overdue: 0, today: 1, 'due-soon': 2, info: 3 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || String(a.when).localeCompare(String(b.when)));
}

// ---------- Bell ----------
let docHandler = null, unsub = null;
export function mountBell(el) {
  if (!el) return;
  const draw = () => {
    const alerts = computeAlerts(store.state);
    const urgent = alerts.filter((a) => a.level !== 'info').length;
    const wasOpen = el.querySelector('.bell-panel:not([hidden])');
    const panel = h('div', { class: 'bell-panel', hidden: !wasOpen, role: 'dialog', 'aria-label': 'Health alerts' },
      h('div', { class: 'bell-head' }, h('strong', {}, 'Health alerts'), h('a', { href: '#/records', class: 'small', onclick: () => close() }, 'Open records')),
      alerts.length ? h('ul', { class: 'bell-list' }, alerts.slice(0, 12).map((a) => h('li', {},
        h('a', { href: a.href, class: `bell-item lvl-${a.level}`, onclick: (e) => { e.preventDefault(); close(); if (store.state.activePetId !== a.petId) store.setPet(a.petId); if (location.hash === '#/records') window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = '#/records'; } },
          h('span', { class: `bell-dot lvl-${a.level}` }), h('span', {}, h('b', {}, a.petName), ' · ', a.title))))) : h('p', { class: 'muted small', style: { padding: '8px 12px' } }, store.state.pets?.length ? 'Nothing due. You are all caught up.' : 'Add a pet to see reminders.'),
      h('div', { class: 'bell-foot' },
        notifButton(),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: () => exportICS() }, '📅 Add to calendar')),
      h('p', { class: 'small muted', style: { padding: '0 12px 10px', margin: 0 } }, 'Reminders use only dates your vet gave you. Always follow your vet’s schedule.'));
    const close = () => { panel.hidden = true; };
    const btn = h('button', { class: 'btn-icon bell-btn', 'aria-label': `Alerts (${urgent} need attention)`, title: 'Health alerts', onclick: (e) => { e.stopPropagation(); panel.hidden = !panel.hidden; } },
      '🔔', urgent ? h('span', { class: 'bell-count' }, urgent > 99 ? '99+' : String(urgent)) : null);
    el.replaceChildren(h('div', { class: 'bell-wrap' }, btn, panel));
    panel.addEventListener('click', (e) => e.stopPropagation());
  };
  draw();
  if (!docHandler) { docHandler = () => el.querySelectorAll('.bell-panel').forEach((p) => { p.hidden = true; }); document.addEventListener('click', docHandler); }
  unsub?.(); unsub = store.subscribe?.(() => { try { draw(); } catch {} }) || null;
  startReminders();
}

function notifButton() {
  if (!('Notification' in window)) return h('span', { class: 'small muted' }, 'Notifications not supported');
  if (Notification.permission === 'granted') return h('span', { class: 'pill pill-ok' }, 'Reminders on');
  if (Notification.permission === 'denied') return h('span', { class: 'small muted', title: 'Allow notifications in browser settings' }, 'Notifications blocked');
  return h('button', { class: 'btn btn-sm btn-primary', onclick: async (e) => {
    try { const r = await Notification.requestPermission(); if (r === 'granted') { toast('Reminders enabled while PetOS is open', 'ok'); startReminders(true); e.target.replaceWith(h('span', { class: 'pill pill-ok' }, 'Reminders on')); } else toast('Notifications were not allowed'); } catch { toast('Could not enable notifications'); }
  } }, 'Enable reminders');
}

// ---------- Browser notifications ----------
let timer = null;
const SENT_KEY = 'petos.notified';
function startReminders(force) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (timer && !force) return;
  clearInterval(timer);
  checkNow();
  timer = setInterval(checkNow, 60000);
}
function checkNow() {
  try {
    if (Notification.permission !== 'granted') return;
    const today = todayStr(); const now = hmToMin(nowHM());
    let sent = {}; try { sent = JSON.parse(localStorage.getItem(SENT_KEY)) || {}; } catch {}
    for (const k of Object.keys(sent)) if (!k.endsWith(today)) delete sent[k];
    const fire = (key, title, body) => { if (sent[key]) return; sent[key] = 1; try { new Notification(title, { body, tag: key }); } catch {} };
    for (const p of store.state.pets || []) {
      (p.medications || []).forEach((m, i) => {
        if (!medActiveToday(m, today)) return;
        const given = (m.taken && m.taken[today]) || [];
        for (const t of m.times || []) {
          const tm = hmToMin(t);
          if (tm == null || given.includes(t) || Math.abs(now - tm) > 1) continue;
          fire(`med|${p.id}|${m.id || i}|${t}|${today}`, `${p.name}: ${m.name} (${t})`, `Dose as prescribed: ${m.dose || 'see label'}. Mark it given in PetOS.`);
        }
      });
      (p.reminders || []).forEach((r) => {
        const tm = hmToMin(r.time);
        if (occursOn(r, today) && !r.done?.[today] && tm != null && Math.abs(now - tm) <= 1) fire(`rem|${p.id}|${r.id}|${today}`, `${p.name}: ${r.title}`, r.time ? `Reminder for ${r.time}` : 'Reminder');
      });
      (p.vaccines || []).forEach((v, i) => {
        if (v?.due === today) fire(`vac|${p.id}|${v.id || i}|${today}`, `${p.name}: ${v.name} due today`, 'Contact your vet clinic to book if you have not already.');
      });
    }
    localStorage.setItem(SENT_KEY, JSON.stringify(sent));
  } catch (e) { console.warn('reminder check failed', e); }
}

// ---------- Calendar export ----------
const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (s) => String(s).slice(0, 10).replace(/-/g, '');
export function exportICS(pets) {
  const list = pets || store.state.pets || [];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ev = [];
  for (const p of list) {
    (p.vaccines || []).forEach((v, i) => {
      if (!parseDay(v?.due)) return;
      const d = icsDate(v.due); const next = icsDate(todayStr(new Date(parseDay(v.due).getTime() + DAY)));
      ev.push(['BEGIN:VEVENT', `UID:petos-vac-${p.id}-${v.id || i}-${d}@petos`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
        `SUMMARY:${icsEsc(`${p.name}: ${v.name} vaccine due`)}`, `DESCRIPTION:${icsEsc(`Due date entered from vet card. Clinic: ${v.clinic || '-'}. Confirm with your vet.`)}`,
        'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(`${p.name} vaccine due soon`)}`, 'END:VALARM', 'END:VEVENT']);
    });
    (p.medications || []).forEach((m, i) => {
      if (m.active === false) return;
      const start = m.startDate && parseDay(m.startDate) ? m.startDate : todayStr();
      for (const t of m.times || []) {
        const tm = hmToMin(t); if (tm == null) continue;
        const hh = String(Math.floor(tm / 60)).padStart(2, '0'), mm = String(tm % 60).padStart(2, '0');
        const until = m.endDate && parseDay(m.endDate) ? `;UNTIL=${icsDate(m.endDate)}T235959` : '';
        ev.push(['BEGIN:VEVENT', `UID:petos-med-${p.id}-${m.id || i}-${hh}${mm}@petos`, `DTSTAMP:${stamp}`, `DTSTART:${icsDate(start)}T${hh}${mm}00`, 'DURATION:PT15M',
          `RRULE:FREQ=DAILY${until}`, `SUMMARY:${icsEsc(`${p.name}: ${m.name}`)}`, `DESCRIPTION:${icsEsc(`Dose exactly as prescribed: ${m.dose || 'see label'}. ${m.schedule || ''}`)}`,
          'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(`${p.name}: ${m.name}`)}`, 'END:VALARM', 'END:VEVENT']);
      }
    });
  }
  if (!ev.length) { toast('No vaccine due dates or medication times to export yet'); return; }
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PetOS//Health reminders//EN', 'CALSCALE:GREGORIAN', ...ev.flat(), 'END:VCALENDAR'].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = h('a', { href: url, download: 'petos-reminders.ics' }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Exported ${ev.length} calendar event${ev.length === 1 ? '' : 's'}`, 'ok');
}
