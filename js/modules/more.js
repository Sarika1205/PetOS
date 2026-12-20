// More — every other feature as a simple, labelled tile. One line each, no jargon.
import { h } from '../ui.js';

const GROUPS = [
  ['Your pets', [
    ['pets', '🐾', 'My pets', 'Add or edit pets'],
    ['profile', '📇', 'Pet profile', 'Passport & what PetOS knows'],
    ['vets', '🩺', 'My vet', 'Book, call, share records'],
  ]],
  ['Understand your pet', [
    ['vision', '📷', 'Photo & video check', 'Body language and visible signs'],
    ['sounds', '🔊', 'Sounds', 'Record barks, meows, coughs'],
    ['insights', '📈', 'Trends', 'Changes over weeks'],
  ]],
  ['Daily care', [
    ['wellbeing', '📝', 'Daily log', 'Food, water, activity, sleep'],
    ['planner', '🗓', 'Care plan', 'Routines and reminders'],
    ['nutrition', '🥣', 'Food safety', 'Is this food safe?'],
    ['coach', '🎾', 'Training', 'Behaviour help'],
  ]],
  ['Settings', [
    ['account', '👤', 'Account', 'Login and profile'],
    ['privacy', '🔒', 'Privacy', 'Your data, export, delete'],
    ['devices', '📡', 'Devices', 'Trackers and feeders'],
    ['knowledge', '📚', 'Sources', 'Where answers come from'],
  ]],
];

export default function render(root) {
  root.append(h('h1', {}, 'More'));
  for (const [group, items] of GROUPS) {
    root.append(h('h3', { class: 'more-group' }, group),
      h('div', { class: 'more-grid' }, items.map(([id, icon, label, sub]) =>
        h('a', { class: 'more-tile', href: `#/${id}` }, h('span', { class: 'more-icon' }, icon), h('span', {}, h('b', {}, label), h('small', {}, sub))))));
  }
}
