// PetOS shell: router, navigation, pet switcher, global ask bar.
import { store, ageOf } from './store.js';
import { h } from './ui.js';

const NAV = [
  ['Home', [['today', 'Today', '☀️'], ['companion', 'AI Companion', '✦'], ['profile', 'Pet Intelligence', '🐾']]],
  ['Understand', [['vision', 'Vision & Body Language', '📷'], ['sounds', 'Sound Intelligence', '🔊'], ['insights', 'Long-term Insights', '📈']]],
  ['Care', [['wellbeing', 'Wellbeing', '💚'], ['planner', 'Care Planner', '🗓'], ['nutrition', 'Nutrition & Food', '🥣'], ['coach', 'Behaviour Coach', '🎾']]],
  ['Trust', [['vets', 'Vets & Escalation', '🩺'], ['knowledge', 'Evidence Library', '📚'], ['privacy', 'Privacy & Consent', '🔒'], ['devices', 'Devices', '📡']]],
];
const IDS = NAV.flatMap(([, items]) => items.map(([id]) => id));
let cleanup = null;

function renderNav(active) {
  const nav = document.getElementById('nav');
  nav.replaceChildren(...NAV.map(([group, items]) => h('div', { class: 'nav-group' },
    h('div', { class: 'nav-label' }, group),
    items.map(([id, label, icon]) => h('a', { href: `#/${id}`, class: `nav-item ${id === active ? 'active' : ''}`, 'aria-current': id === active ? 'page' : null },
      h('span', { class: 'nav-icon' }, icon), label)))));
}

function renderSwitcher() {
  const p = store.pet;
  const el = document.getElementById('pet-switcher');
  el.replaceChildren(h('div', { class: 'pet-switch' },
    store.state.pets.map((pet) => h('button', {
      class: `pet-chip ${pet.id === p.id ? 'active' : ''}`, title: `Switch to ${pet.name}`,
      style: { '--pet': pet.color }, onclick: () => { store.setPet(pet.id); route(); },
    }, h('span', { class: 'pet-ava' }, pet.avatar), h('span', {}, h('b', {}, pet.name), h('small', {}, `${pet.species} · ${ageOf(pet)}`))))));
}

async function route() {
  const id = (location.hash.match(/^#\/([\w-]+)/) || [])[1] || 'today';
  const page = IDS.includes(id) ? id : 'today';
  renderNav(page); renderSwitcher();
  document.body.classList.remove('nav-open');
  if (typeof cleanup === 'function') { try { cleanup(); } catch {} } cleanup = null;
  const main = document.getElementById('main');
  const root = h('div', { class: `page m-${page}` });
  main.replaceChildren(root);
  try {
    const mod = await import(`./modules/${page}.js`);
    cleanup = await mod.default(root, { store, navigate: (hash) => { location.hash = hash; } });
  } catch (err) {
    console.error(err);
    root.replaceChildren(h('div', { class: 'card empty' }, h('h2', {}, 'This module is still being prepared'), h('p', { class: 'muted' }, String(err.message || err))));
  }
  main.focus({ preventScroll: true }); window.scrollTo(0, 0);
}

document.getElementById('ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('ask-input').value.trim(); if (!q) return;
  sessionStorage.setItem('petos.pendingAsk', q);
  document.getElementById('ask-input').value = '';
  if (location.hash === '#/companion') route(); else location.hash = '#/companion';
});
document.getElementById('menu-btn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
window.addEventListener('hashchange', route);
route();
