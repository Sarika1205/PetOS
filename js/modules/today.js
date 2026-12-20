// Home — one clear screen: how is my pet, what needs doing, and big buttons for the main things.
import { store, ageOf, trend } from '../store.js';
import { h } from '../ui.js';
import { computeAlerts } from '../alerts.js';

const WATCH = [['activityMin', 'activity'], ['appetitePct', 'appetite'], ['waterMl', 'water intake'], ['sleepHr', 'sleep']];

export default function render(root, ctx) {
  const p = store.pet;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // Status line — only from the owner's own logs; never invented.
  let status = `Start logging ${p.name}'s day to see how they're doing.`;
  let mood = 'neutral';
  if (p.logs?.length >= 7) {
    const off = WATCH.map(([k, label]) => ({ label, ...trend(p, k, 5) })).filter((t) => Math.abs(t.change) >= 0.15);
    if (off.length) { status = `${p.name}'s ${off.map((o) => o.label).join(' and ')} ${off.length > 1 ? 'are' : 'is'} different from usual this week. Worth watching.`; mood = 'warn'; }
    else { status = `${p.name} is doing well. Everything is in their usual range.`; mood = 'ok'; }
  }

  const todo = computeAlerts(store.state).filter((a) => a.petId === p.id).slice(0, 4);

  const askInput = h('input', { placeholder: `Ask anything about ${p.name}…`, 'aria-label': 'Ask PetOS', autocomplete: 'off' });
  const ask = h('form', { class: 'home-ask', onsubmit: (e) => {
    e.preventDefault();
    const q = askInput.value.trim(); if (!q) return;
    sessionStorage.setItem('petos.pendingAsk', q);
    ctx.navigate('#/companion');
  } }, askInput, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Ask'));

  const tile = (href, icon, label) => h('a', { class: 'home-tile', href }, h('span', { class: 'home-tile-icon' }, icon), h('span', {}, label));

  root.append(
    h('section', { class: `home-hero mood-${mood}` },
      h('div', { class: 'home-pet' },
        h('span', { class: 'home-ava' }, p.photo ? h('img', { src: p.photo, alt: '' }) : p.avatar),
        h('div', {}, h('div', { class: 'small home-greet' }, `${greet}`), h('h1', {}, p.name), h('div', { class: 'small home-meta' }, [p.breed || p.species, ageOf(p)].filter(Boolean).join(' · ')))),
      h('p', { class: 'home-status' }, status),
      ask),

    h('div', { class: 'home-tiles' },
      tile('#/places?emergency=1', '🚨', 'Emergency vet'),
      tile('#/places', '📍', 'Vets & pet stores near me'),
      tile('#/records', '💉', 'Vaccines & medicines'),
      tile('#/wellbeing', '📝', 'Log today'),
      tile('#/vision', '📷', 'Check a photo'),
      tile('#/nutrition', '🥣', 'Is this food safe?')),

    h('section', { class: 'card' },
      h('h3', {}, 'To do'),
      todo.length
        ? h('ul', { class: 'home-todo' }, todo.map((a) => h('li', { class: `lvl-${a.level}` }, h('a', { href: a.href || '#/records' }, a.title))))
        : h('p', { class: 'muted' }, 'Nothing due. ', h('a', { href: '#/records' }, 'Add vaccines or medicines'), ' to get reminders.')),

    h('p', { class: 'small muted home-foot' }, 'PetOS helps you notice changes. It is not a vet and cannot diagnose.'));
}
