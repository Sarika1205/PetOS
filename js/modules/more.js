// More — every other feature as a simple, labelled tile. One line each, no jargon.
import { h } from '../ui.js';

const GROUPS = [
  ['Your pets', [
    ['pets', '🐾', 'My pets', 'Add or edit pets'],
    ['gallery', '📸', 'Memories', 'Photos from day one'],
    ['vets', '🩺', 'My vet', 'Book, call, share records'],
  ]],
  ['Understand your pet', [
    ['vision', '📷', 'Photo & video check', 'Body language and visible signs'],
    ['sounds', '🔊', 'Sounds', 'What is my pet saying?'],
    ['profile', '📇', 'Pet passport', 'ID, vet, microchip'],
  ]],
  ['Daily care', [
    ['food', '🥕', 'Food check', 'What and how much'],
    ['coach', '🎾', 'Training', 'Fix common problems'],
    ['nutrition', '🥣', 'Diet', 'Meals and weight'],
    ['wellbeing', '📈', 'Health trends', 'From your daily logs'],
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
