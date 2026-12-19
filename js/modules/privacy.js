// Privacy — consent centre, retention, data inventory with deletion, export, audit trail, demo reset.
import { store } from '../store.js';
import { h, card, pageHeader, toast, modal } from '../ui.js';

const CONSENTS = [
  ['memory', '🧠', 'Pet memory', 'Lets PetOS remember confirmed facts about your pet (routines, fears, preferences) so it doesn’t ask again. AI guesses stay unconfirmed until you approve them.'],
  ['camera', '📷', 'Camera', 'Allows photo/video capture for visual check-ins — only after you tap “Start”. Uploading existing files does not need this.'],
  ['microphone', '🎙️', 'Microphone', 'Allows voice conversations and sound recordings — only while you hold or tap record, with a visible indicator.'],
  ['shareWithVet', '🩺', 'Share with a veterinarian', 'Lets you send selected health summaries to a vet you choose. You pick every item; each share is logged.'],
];

const CATEGORIES = [
  ['analyses', 'Photo & video analyses', '📸'],
  ['sounds', 'Sound recordings', '🔊'],
  ['chats', 'Conversations', '💬'],
  ['memory', 'Memory items', '🧠'],
];

export default function render(root) {
  const wrap = h('div', { class: 'm-privacy stack' });
  root.append(wrap);
  const draw = () => {
    const pet = store.pet, st = store.state;
    wrap.replaceChildren(
      pageHeader('Privacy & consent', 'You decide what PetOS sees, remembers and shares. Change your mind any time.',
        h('button', { class: 'btn', onclick: exportAll }, '⬇ Export all data')),
      h('div', { class: 'pv-promise' }, h('span', { class: 'pv-dot', 'aria-hidden': 'true' }),
        h('div', {}, h('strong', {}, 'PetOS never records continuously.'), h('span', {}, ' Every recording starts with your tap and stops when you say so. A red indicator is always visible while recording.'))),
      h('div', { class: 'grid-2' },
        card('Permissions', h('div', { class: 'stack' }, CONSENTS.map(([k, icon, title, desc]) => toggleRow(st, k, icon, title, desc, draw)))),
        h('div', { class: 'stack' },
          card('Retention', h('div', { class: 'stack' },
            h('label', { class: 'stack pv-field' }, h('span', { class: 'small' }, 'Keep media & recordings for'),
              h('select', { onchange: (e) => { st.consent.retentionDays = +e.target.value; store.save(); store.audit(`Retention set to ${e.target.selectedOptions[0].text}`); toast('Retention updated', 'ok'); } },
                [[30, '30 days'], [90, '90 days'], [365, '1 year'], [0, 'Until I delete']].map(([v, l]) => h('option', { value: v, selected: (st.consent.retentionDays ?? 365) === v }, l)))),
            h('p', { class: 'small muted' }, 'Older photos, videos and sound files are removed automatically. Vet-confirmed records and your own notes are kept until you delete them.'))),
          card(`Your data — ${pet.name}`, h('div', { class: 'pv-inv' }, CATEGORIES.map(([k, label, icon]) => {
            const n = (pet[k] || []).length;
            return h('div', { class: 'pv-inv-item' },
              h('div', { class: 'pv-inv-icon' }, icon),
              h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, String(n)), h('div', { class: 'stat-label' }, label)),
              h('button', { class: 'btn btn-ghost btn-sm', disabled: !n, onclick: () => confirmDelete(pet, k, label, n, draw) }, 'Delete'));
          })), { action: h('span', { class: 'small muted' }, 'Stored on this device') }))),
      card('Audit trail', auditTable(st.audit), { action: h('span', { class: 'badge' }, `${st.audit.length} events`) }),
      card('Demo data', h('div', { class: 'spread pv-reset' },
        h('p', { class: 'small muted' }, 'Restore the sample pets, logs and settings. This erases everything you have added on this device.'),
        h('button', { class: 'btn btn-danger', onclick: resetDemo }, 'Reset demo data'))));
  };
  draw();
}

function toggleRow(st, k, icon, title, desc, draw) {
  const on = !!st.consent[k];
  return h('div', { class: 'pv-toggle' },
    h('div', { class: 'pv-t-icon' }, icon),
    h('div', { class: 'pv-t-text' }, h('strong', {}, title), h('span', { class: 'small muted' }, desc)),
    h('button', {
      class: `pv-switch ${on ? 'on' : ''}`, role: 'switch', 'aria-checked': String(on), 'aria-label': title,
      onclick: () => { st.consent[k] = !on; store.save(); store.audit(`Consent ${!on ? 'granted' : 'withdrawn'}: ${title}`); toast(`${title}: ${!on ? 'on' : 'off'}`, 'ok'); draw(); },
    }, h('span', {})));
}

function confirmDelete(pet, k, label, n, draw) {
  modal(`Delete ${label.toLowerCase()}?`, h('div', { class: 'stack' },
    h('p', {}, `This permanently removes ${n} item${n > 1 ? 's' : ''} for ${pet.name} from this device.`),
    k === 'memory' ? h('p', { class: 'small muted' }, 'PetOS will stop using these facts in conversations and recommendations.') : null,
    h('p', { class: 'small muted' }, 'This cannot be undone. Export first if you want a copy.')),
    [{ label: 'Cancel' }, { label: 'Delete permanently', primary: true, onClick: () => { pet[k] = []; store.save(); store.audit(`Deleted ${n} ${label.toLowerCase()} for ${pet.name}`); toast(`${label} deleted`, 'ok'); draw(); } }]);
}

function auditTable(audit) {
  if (!audit.length) return h('div', { class: 'empty' }, 'No events yet.');
  return h('div', { class: 'pv-table-wrap' }, h('table', { class: 'pv-table' },
    h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Action'), h('th', {}, 'By'))),
    h('tbody', {}, audit.map((a) => h('tr', {},
      h('td', { class: 'small muted' }, new Date(a.at).toLocaleString()), h('td', {}, a.action), h('td', { class: 'small' }, a.actor))))));
}

function exportAll() {
  store.audit('Exported all data (JSON)');
  const blob = new Blob([JSON.stringify(store.state, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `petos-export-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Export downloaded', 'ok');
}

function resetDemo() {
  modal('Reset demo data?', h('p', {}, 'All pets, logs, recordings, consents and the audit trail will be replaced with the original sample data.'),
    [{ label: 'Cancel' }, { label: 'Reset', primary: true, onClick: () => { store.reset(); location.reload(); } }]);
}
