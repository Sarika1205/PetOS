// PetOS shell: 5 simple tabs, pet switcher, router.
import { store, ageOf } from './store.js';
import { h } from './ui.js';

// The only navigation people see. Everything else lives under "More".
const TABS = [
  ['today', 'Home', '🏠'],
  ['companion', 'Ask AI', '💬'],
  ['records', 'Health', '💉'],
  ['places', 'Nearby', '📍'],
  ['more', 'More', '☰'],
];
// Pages reachable from "More" (highlight the More tab while on them).
const MORE_PAGES = ['pets', 'gallery', 'food', 'profile', 'vision', 'sounds', 'insights', 'wellbeing', 'planner', 'nutrition', 'coach', 'vets', 'knowledge', 'privacy', 'devices', 'account'];
const IDS = [...TABS.map(([id]) => id), ...MORE_PAGES, 'auth'];
// Wordy pages: keep the first few blocks, fold the rest behind "Show more".
const COMPACT = { profile: 2, account: 2, vision: 3, sounds: 3, wellbeing: 3, vets: 3, privacy: 2, devices: 2, knowledge: 2, insights: 3 };
const NO_PET_OK = ['auth', 'pets', 'account', 'places', 'knowledge', 'more'];
let cleanup = null;

function renderNav(active) {
  const current = MORE_PAGES.includes(active) ? 'more' : active;
  const items = () => TABS.map(([id, label, icon]) => h('a', {
    href: `#/${id}`, class: `nav-item ${id === current ? 'active' : ''}`, 'aria-current': id === current ? 'page' : null,
  }, h('span', { class: 'nav-icon' }, icon), h('span', { class: 'nav-text' }, label)));
  document.getElementById('nav').replaceChildren(...items());
  document.getElementById('tabbar').replaceChildren(...items());
}

function renderSwitcher() {
  const el = document.getElementById('pet-switcher');
  const pets = store.state?.pets || [];
  const p = store.pet;
  if (!p) { el.replaceChildren(h('a', { class: 'btn btn-primary btn-sm', href: '#/pets' }, '+ Add your pet')); return; }
  const face = (pet) => pet.photo ? h('img', { src: pet.photo, alt: '' }) : pet.avatar;
  el.replaceChildren(h('div', { class: 'pets-bar', role: 'group', 'aria-label': 'Your pets' },
    pets.map((pet) => h('button', {
      class: `pet-bub ${pet.id === p.id ? 'on' : ''}`, style: `--pet:${pet.color || '#3AA597'}`, title: pet.name, 'aria-pressed': pet.id === p.id,
      onclick: () => { if (pet.id !== p.id) { store.setPet(pet.id); route(); } },
    }, h('span', { class: 'pet-face' }, face(pet)), pet.id === p.id ? h('b', {}, pet.name) : null)),
    h('a', { class: 'pet-add', href: '#/pets', title: 'Add or edit pets', 'aria-label': 'Add or edit pets' }, '+')));
}

async function route() {
  const id = (location.hash.match(/^#\/([\w-]+)/) || [])[1] || 'today';
  let page = IDS.includes(id) ? id : 'today';
  if (!store.session && page !== 'auth') page = 'auth';
  else if (store.session && !store.pet && !NO_PET_OK.includes(page)) page = 'pets';
  document.body.classList.toggle('auth-mode', page === 'auth');
  renderNav(page); renderSwitcher();
  import('./alerts.js').then((m) => m.mountBell?.(document.getElementById('alerts-bell'))).catch(() => {});
  if (typeof cleanup === 'function') { try { cleanup(); } catch {} } cleanup = null;
  const main = document.getElementById('main');
  const root = h('div', { class: `page m-${page}` });
  main.replaceChildren(root);
  try {
    const mod = await import(`./modules/${page}.js`);
    cleanup = await mod.default(root, { store, navigate: (hash) => { location.hash = hash; } });
  } catch (err) {
    console.error(err);
    root.replaceChildren(h('div', { class: 'card empty' }, h('h2', {}, 'Something went wrong'), h('p', { class: 'muted' }, String(err.message || err)), h('a', { class: 'btn', href: '#/today' }, 'Go home')));
  }
  if (COMPACT[page] && root.children.length > COMPACT[page] + 1) {
    const rest = [...root.children].slice(COMPACT[page]);
    root.append(h('details', { class: 'show-more' }, h('summary', { class: 'btn' }, 'Show more'), h('div', { class: 'stack' }, rest)));
  }
  if (MORE_PAGES.includes(page)) root.prepend(h('a', { class: 'back-link', href: '#/more' }, '← More'));
  main.focus({ preventScroll: true }); window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();
import('./sync.js').then((m) => m.startSync()).catch(() => {});
