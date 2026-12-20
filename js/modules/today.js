// Home — ask box, one-tap daily log, walk tracker, today's to-do, latest memory. Nothing here duplicates the menu.
import { store, ageOf, trend } from '../store.js';
import { h, toast } from '../ui.js';
import { computeAlerts, todayStr } from '../alerts.js';
import { latestPhoto } from './gallery.js';

const WATCH = [['activityMin', 'activity'], ['appetitePct', 'appetite']];
const QUICK = [
  ['food', '🍽 Food', [['Ate all', { appetitePct: 100 }], ['Ate some', { appetitePct: 60 }], ['Didn’t eat', { appetitePct: 0 }]]],
  ['walk', '🚶 Walk', [['None', { activityMin: 0 }], ['Short', { activityMin: 20 }], ['Long', { activityMin: 50 }]]],
  ['potty', '💩 Potty', [['Normal', { poop: 'normal' }], ['Loose', { poop: 'loose' }], ['None', { poop: 'none' }]]],
  ['mood', '🙂 Mood', [['Low', { mood: 'low' }], ['Normal', { mood: 'normal' }], ['Playful', { mood: 'playful' }]]],
];
let walk = null; // survives page switches while the app is open

function todayLog(p) {
  p.logs ||= [];
  const d = todayStr();
  let l = p.logs.find((x) => x.date === d);
  if (!l) { l = { date: d, source: 'owner', quick: {} }; p.logs.push(l); }
  l.quick ||= {};
  return l;
}
const km = (a, b) => { const R = 6371, r = (x) => x * Math.PI / 180, dLa = r(b.latitude - a.latitude), dLo = r(b.longitude - a.longitude);
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };

export default function render(root, ctx) {
  const p = store.pet;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  let status = `Tap below to log ${p.name}'s day — takes 5 seconds.`, mood = 'neutral';
  if ((p.logs || []).filter((l) => Number.isFinite(l.activityMin)).length >= 7) {
    const off = WATCH.map(([k, label]) => ({ label, ...trend(p, k, 5) })).filter((t) => t.change <= -0.15);
    if (off.length) { status = `${p.name}'s ${off.map((o) => o.label).join(' and ')} ${off.length > 1 ? 'are' : 'is'} lower than usual this week.`; mood = 'warn'; }
    else { status = `${p.name} is doing well — all in the usual range.`; mood = 'ok'; }
  }

  const askInput = h('input', { placeholder: `Ask anything about ${p.name}…`, 'aria-label': 'Ask PetOS', autocomplete: 'off' });
  const ask = h('form', { class: 'home-ask', onsubmit: (e) => {
    e.preventDefault(); const q = askInput.value.trim(); if (!q) return;
    sessionStorage.setItem('petos.pendingAsk', q); ctx.navigate('#/companion');
  } }, askInput, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Ask'));

  // ---- one-tap log ----
  const logCard = h('section', { class: 'card home-log' });
  function drawLog() {
    const l = todayLog(p);
    logCard.replaceChildren(
      h('div', { class: 'spread' }, h('h3', {}, 'Today'), h('span', { class: 'small muted' }, Object.keys(l.quick).length ? `${Object.keys(l.quick).length}/4 logged` : 'Tap to log')),
      ...QUICK.map(([id, label, opts]) => h('div', { class: 'ql-row' }, h('span', { class: 'ql-label' }, label),
        h('div', { class: 'ql-opts' }, opts.map(([t, patch]) => h('button', { class: `chip ${l.quick[id] === t ? 'active' : ''}`, onclick: () => {
          Object.assign(l, patch); l.quick[id] = t; store.save(); drawLog();
        } }, t))))),
      walkRow(l));
  }
  function walkRow(l) {
    if (!walk) return h('div', { class: 'ql-walk' },
      h('button', { class: 'btn', onclick: startWalk }, '▶ Track a walk with GPS'),
      l.walkKm ? h('span', { class: 'small muted' }, `${l.walkKm.toFixed(2)} km today`) : null);
    const min = Math.round((Date.now() - walk.start) / 60000);
    return h('div', { class: 'ql-walk live' }, h('b', {}, `🟢 Walking · ${min} min · ${walk.dist.toFixed(2)} km`),
      h('button', { class: 'btn btn-primary', onclick: stopWalk }, '■ Finish'));
  }
  function startWalk() {
    if (!navigator.geolocation) return toast('GPS not available on this device', 'warn');
    walk = { start: Date.now(), dist: 0, last: null, petId: p.id };
    walk.watch = navigator.geolocation.watchPosition((pos) => {
      if (pos.coords.accuracy > 50) return; // ignore jumpy fixes
      if (walk.last) { const d = km(walk.last, pos.coords); if (d > 0.005) { walk.dist += d; walk.last = pos.coords; } } else walk.last = pos.coords;
    }, () => toast('Allow location to track the walk', 'warn'), { enableHighAccuracy: true, maximumAge: 5000 });
    walk.tick = setInterval(() => document.body.contains(logCard) && drawLog(), 15000);
    toast('Walk started — keep PetOS open', 'ok'); drawLog();
  }
  function stopWalk() {
    navigator.geolocation.clearWatch(walk.watch); clearInterval(walk.tick);
    const pet = store.state.pets.find((x) => x.id === walk.petId) || p;
    const l = todayLog(pet), min = Math.round((Date.now() - walk.start) / 60000);
    l.activityMin = (Number.isFinite(l.activityMin) && l.quick.walk === 'GPS' ? l.activityMin : 0) + min;
    l.walkKm = (l.walkKm || 0) + walk.dist; l.quick.walk = 'GPS';
    store.save(); toast(`Walk saved: ${min} min, ${walk.dist.toFixed(2)} km`, 'ok'); walk = null; drawLog();
  }
  drawLog();

  // ---- to-do with Done ----
  const todoCard = h('section', { class: 'card' });
  function drawTodo() {
    const todo = computeAlerts(store.state).filter((a) => a.petId === p.id && a.level !== 'info').slice(0, 6);
    todoCard.replaceChildren(h('div', { class: 'spread' }, h('h3', {}, 'To do'), h('a', { class: 'small', href: '#/records' }, 'Calendar →')),
      todo.length ? h('ul', { class: 'home-todo' }, todo.map((a) => h('li', { class: `lvl-${a.level}` }, h('span', {}, a.title), done(a))))
        : h('p', { class: 'muted' }, 'All done 🎉'));
  }
  function done(a) {
    const d = todayStr();
    let act = null;
    if (a.kind === 'reminder' && a.reminder) act = () => { (a.reminder.done ||= {})[d] = true; };
    if (a.kind === 'medication') {
      const t = String(a.when).split(' ')[1];
      const m = (p.medications || []).find((x) => a.title.startsWith(`${x.name || 'Medication'} at ${t}`));
      if (m) act = () => { m.taken ||= {}; (m.taken[d] ||= []).push(t); };
    }
    return act ? h('button', { class: 'btn btn-sm', onclick: () => { act(); store.save(); toast('Done ✓', 'ok'); drawTodo(); } }, '✓ Done') : h('a', { class: 'btn btn-sm btn-ghost', href: a.href || '#/records' }, 'Open');
  }
  drawTodo();

  // ---- latest memory ----
  const memCard = h('a', { class: 'card home-mem', href: '#/gallery' }, h('span', { class: 'home-mem-ph' }, '📸'), h('div', {}, h('b', {}, 'Memories'), h('div', { class: 'small muted' }, `Add a photo of ${p.name} today`)));
  latestPhoto(p.id).then((ph) => {
    if (!ph) return;
    memCard.replaceChildren(h('img', { src: ph.url, alt: '' }), h('div', {}, h('b', {}, 'Memories'), h('div', { class: 'small muted' }, ph.caption || new Date(ph.date).toLocaleDateString())));
  }).catch(() => {});

  root.append(
    h('section', { class: `home-hero mood-${mood}` },
      h('div', { class: 'home-pet' },
        h('span', { class: 'home-ava' }, p.photo ? h('img', { src: p.photo, alt: '' }) : p.avatar),
        h('div', {}, h('div', { class: 'small home-greet' }, greet), h('h1', {}, p.name), h('div', { class: 'small home-meta' }, [p.breed || p.species, ageOf(p)].filter(Boolean).join(' · ')))),
      h('p', { class: 'home-status' }, status), ask),
    h('div', { class: 'home-cols' }, logCard, h('div', { class: 'stack' }, todoCard, memCard)));

  return () => {}; // walk keeps running across pages on purpose
}
