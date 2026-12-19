// Devices — future-ready connected-device hub with a modular adapter interface (demo pairing).
import { store } from '../store.js';
import { h, card, pageHeader, toast, modal } from '../ui.js';

const DEVICES = [
  { id: 'wearable', icon: '⌚', name: 'Wearable activity tracker', desc: 'Collar clip that estimates movement and rest.', pair: 'Bluetooth LE',
    caps: [['Active minutes', 'min/day'], ['Step-like movement count', 'count'], ['Rest / sleep time', 'hr'], ['Scratching episodes (motion pattern)', 'count']] },
  { id: 'gps', icon: '📍', name: 'GPS collar', desc: 'Location, walks and safe-zone alerts.', pair: 'Bluetooth + cellular',
    caps: [['Location', 'lat/long'], ['Walk distance', 'km'], ['Safe-zone exits', 'events']] },
  { id: 'health', icon: '💓', name: 'Health sensor', desc: 'Contact sensor for resting vitals at home.', pair: 'Bluetooth LE',
    caps: [['Resting heart rate', 'bpm'], ['Resting respiratory rate', 'breaths/min'], ['Skin-surface temperature', '°C']] },
  { id: 'feeder', icon: '🥣', name: 'Smart feeder', desc: 'Portion dispensing and meal logging.', pair: 'Wi-Fi',
    caps: [['Food dispensed', 'g'], ['Food left in bowl', 'g'], ['Meal times', 'time'], ['Water bowl level', 'ml']] },
  { id: 'camera', icon: '🎥', name: 'Smart camera', desc: 'Home camera — clips only when you start them.', pair: 'Wi-Fi', note: 'Never records continuously in PetOS — every clip starts with your tap.',
    caps: [['Owner-started video clip', 'clip'], ['Motion events', 'events']] },
  { id: 'lab', icon: '🧪', name: 'Veterinary lab integration', desc: 'Results released by your vet’s laboratory.', pair: 'Secure clinic authorisation', validated: true,
    caps: [['Complete blood count', 'panel'], ['Serum biochemistry', 'panel'], ['Urinalysis', 'panel'], ['Thyroid (T4)', 'nmol/L']] },
];

const ADAPTER = `// Every device plugs in through the same small adapter.
/** @typedef {{ value: number|string, unit: string, validated: boolean, at: string }} Reading */
export const exampleAdapter = {
  id: 'wearable',                       // unique device-type id
  capabilities: ['activityMin', 'restHr'], // ONLY metrics this device can measure
  async connect() { /* pair, authorise, return true */ },
  async read(metric) {                  // => Reading
    return { value: 72, unit: 'min', validated: false, at: new Date().toISOString() };
  },
};`;

export default function render(root, ctx) {
  const pet = store.pet;
  pet.devices ||= {};
  const wrap = h('div', { class: 'm-devices stack' });
  root.append(wrap);
  const draw = () => wrap.replaceChildren(
    pageHeader('Connected devices', `Bring trackers, feeders and lab results into ${pet.name}'s timeline — each labelled by how trustworthy it is.`),
    h('div', { class: 'dv-legend' },
      h('span', { class: 'row' }, consumerBadge(), h('span', { class: 'small muted' }, 'Consumer estimate — useful for trends, not clinical decisions.')),
      h('span', { class: 'row' }, validatedBadge(), h('span', { class: 'small muted' }, 'Clinically validated — released by a veterinary laboratory.'))),
    h('div', { class: 'dv-grid' }, DEVICES.map((d) => deviceCard(d, pet, draw))),
    card('Adapter interface', h('div', { class: 'stack' },
      h('p', { class: 'small muted' }, 'PetOS is device-agnostic. A new brand only needs an adapter that declares its capabilities and returns readings with a validation flag — PetOS never shows a metric a device cannot measure, and never presents a consumer estimate as clinical.'),
      h('pre', { class: 'dv-code' }, h('code', {}, ADAPTER))), { action: h('span', { class: 'badge' }, 'Developer') }));
  draw();
}

const consumerBadge = () => h('span', { class: 'badge prov-device' }, 'Consumer estimate');
const validatedBadge = () => h('span', { class: 'badge prov-vet' }, 'Clinically validated');

function deviceCard(d, pet, draw) {
  const conn = pet.devices[d.id];
  return h('article', { class: `dv-card ${conn ? 'is-on' : ''}` },
    h('div', { class: 'spread' },
      h('div', { class: 'dv-icon', 'aria-hidden': 'true' }, d.icon),
      h('span', { class: `pill ${conn ? 'pill-ok' : ''}` }, conn ? '● Connected' : '○ Not connected')),
    h('h3', {}, d.name), h('p', { class: 'small muted' }, d.desc),
    h('ul', { class: 'dv-caps' }, d.caps.map(([m, u]) => h('li', {}, h('span', {}, m, h('span', { class: 'small muted' }, ` · ${u}`)), d.validated ? validatedBadge() : consumerBadge()))),
    d.note ? h('p', { class: 'small dv-note' }, d.note) : null,
    conn ? h('div', { class: 'spread' }, h('span', { class: 'small muted' }, `Paired ${conn.at} · demo data`),
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { delete pet.devices[d.id]; store.save(); store.audit(`Disconnected ${d.name} for ${pet.name}`); toast(`${d.name} disconnected`); draw(); } }, 'Disconnect'))
      : h('button', { class: 'btn btn-primary', onclick: () => pair(d, pet, draw) }, 'Connect'));
}

function pair(d, pet, draw) {
  const status = h('div', { class: 'dv-pair' }, h('div', { class: 'dv-spin', 'aria-hidden': 'true' }), h('span', {}, `Searching via ${d.pair}…`));
  const body = h('div', { class: 'stack' },
    h('p', {}, `Demo pairing for ${d.name}. No real device is contacted.`), status,
    h('div', { class: 'notice small' }, h('strong', {}, 'PetOS will receive only: '), d.caps.map((c) => c[0]).join(', '), '.'),
    d.validated ? h('p', { class: 'small muted' }, 'Lab results appear only after your veterinarian releases them.') : h('p', { class: 'small muted' }, 'Readings will be labelled “Consumer estimate” everywhere in PetOS.'));
  let timer = setTimeout(() => { status.replaceChildren(h('span', { class: 'dv-ok' }, '✓'), h('span', {}, `Found “PetOS ${d.name} (demo)” — ready to pair.`)); status.classList.add('found'); }, 1100);
  modal(`Connect ${d.name}`, body, [
    { label: 'Cancel', onClick: () => clearTimeout(timer) },
    { label: 'Pair device', primary: true, onClick: () => {
      clearTimeout(timer);
      pet.devices[d.id] = { at: new Date().toISOString().slice(0, 10) };
      store.save(); store.audit(`Connected ${d.name} (demo) for ${pet.name}`); toast(`${d.name} connected (demo)`, 'ok'); draw();
    } },
  ]);
}
