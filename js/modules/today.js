// Today — "How is my pet doing today?" One summary combining health, activity, behaviour and care.
import { store, ageOf, trend } from '../store.js';
import { h, card, prov, sparkline, AI_NOTICE } from '../ui.js';

const METRICS = [
  ['activityMin', 'Activity', 'min', '🏃'], ['appetitePct', 'Appetite', '%', '🥣'], ['waterMl', 'Water', 'ml', '💧'],
  ['sleepHr', 'Sleep', 'h', '😴'], ['playMin', 'Play', 'min', '🎾'], ['aloneHr', 'Time alone', 'h', '🏠'],
];

export default function render(root) {
  const p = store.pet;
  if (!p.logs?.length) return renderFresh(root, p);
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const changes = METRICS.map(([k, label, unit]) => ({ k, label, unit, ...trend(p, k, 5) }))
    .filter((t) => Math.abs(t.change) >= 0.15 && t.k !== 'aloneHr');
  const today = p.logs[p.logs.length - 1];
  const dueSoon = p.vaccines.filter((v) => (new Date(v.due) - Date.now()) / 864e5 < 60);
  const pending = p.memory.filter((m) => !m.confirmed);

  const summary = changes.length
    ? `${p.name}'s ${changes.map((c) => c.label.toLowerCase()).join(' and ')} ${changes.length > 1 ? 'have' : 'has'} been ${changes[0].change < 0 ? 'lower' : 'higher'} than ${p.species === 'dog' ? 'his' : 'her'} own recorded baseline for the last 5 days. This is a pattern worth watching, not a diagnosis.`
    : `${p.name}'s activity, appetite and routine are within ${p.species === 'dog' ? 'his' : 'her'} usual range based on the last 30 days of logs.`;

  root.append(
    h('div', { class: 'hero' },
      h('section', { class: 'card hero-main' },
        h('div', { class: 'row', style: { marginBottom: '10px' } }, h('span', { class: 'badge' }, `${p.avatar} ${p.name} · ${p.breed} · ${ageOf(p)}`)),
        h('p', { class: 'muted', style: { margin: 0 } }, `${greet}. You asked: “How is ${p.name} doing today?”`),
        h('h1', { style: { margin: '6px 0 12px', fontSize: '26px' } }, changes.length ? `${p.name} seems a little off this week.` : `${p.name} is doing well today.`),
        h('p', {}, summary),
        h('div', { class: 'row', style: { marginTop: '14px' } },
          h('a', { class: 'btn', href: '#/companion' }, '✦ Talk it through'),
          changes.length ? h('a', { class: 'btn btn-ghost', style: { color: '#fff' }, href: '#/insights' }, 'See supporting observations →') : null)),
      card('Show or tell PetOS', h('div', { class: 'quick' },
        [['#/companion', '🎙', 'Talk to AI'], ['#/vision', '📷', 'Show via camera'], ['#/vision', '🖼', 'Upload photo'],
          ['#/vision', '🎬', 'Upload video'], ['#/sounds', '🔊', 'Record a sound'], ['#/nutrition', '🥣', 'Check a food']]
          .map(([href, icon, label]) => h('a', { href }, h('span', {}, icon), label))))),

    h('div', { class: 'grid-3' },
      card('Today vs usual', h('div', {},
        METRICS.map(([k, label, unit, icon]) => {
          const t = trend(p, k, 5); const pct = Math.round(t.change * 100);
          return h('div', { class: 'metric' },
            h('div', {}, h('div', { style: { fontWeight: 600 } }, `${icon} ${label}`), h('div', { class: 'small muted' }, `Today ${today[k]} ${unit} · usual ${k === 'sleepHr' || k === 'aloneHr' ? t.baseline.toFixed(1) : Math.round(t.baseline)} ${unit}`)),
            sparkline(p.logs.map((l) => l[k]), { w: 90, hgt: 28, baseline: t.baseline, color: Math.abs(pct) >= 15 ? 'var(--accent)' : 'var(--primary)' }),
            h('span', { class: Math.abs(pct) < 15 ? 'small muted' : pct < 0 ? 'delta-down small' : 'delta-up small' }, `${pct > 0 ? '+' : ''}${pct}%`));
        }),
        h('div', { class: 'row', style: { marginTop: '10px' } }, prov('owner'), h('span', { class: 'small muted' }, 'Daily logs · 5-day average vs earlier 25 days')))),

      card('What to pay attention to', h('ul', { class: 'list' },
        changes.map((c) => h('li', {}, h('span', { class: 'pill pill-warn' }, 'Watch'),
          h('div', {}, h('b', {}, `${c.label} ${Math.round(Math.abs(c.change) * 100)}% ${c.change < 0 ? 'below' : 'above'} baseline`),
            h('div', { class: 'small muted' }, `Avg ${c.recent.toFixed(0)} ${c.unit} vs usual ${c.baseline.toFixed(0)} ${c.unit}`), prov('observed')))),
        dueSoon.map((v) => h('li', {}, h('span', { class: 'pill' }, 'Due'), h('div', {}, h('b', {}, v.name), h('div', { class: 'small muted' }, `Due ${v.due}`), prov('vet')))),
        pending.length ? h('li', {}, h('span', { class: 'pill' }, 'Review'), h('div', {}, h('b', {}, `${pending.length} AI interpretation${pending.length > 1 ? 's' : ''} need your confirmation`), h('div', {}, h('a', { href: '#/profile', class: 'small' }, 'Review in Pet Intelligence →')))) : null,
        !changes.length && !dueSoon.length && !pending.length ? h('li', {}, h('span', { class: 'pill pill-ok' }, 'All clear'), 'Nothing unusual in the records.') : null),
        { action: changes.length >= 2 ? h('a', { class: 'btn btn-sm btn-primary', href: '#/vets' }, 'Book a vet') : null }),

      card(`Recent in ${p.name}'s life`, h('ul', { class: 'list' },
        p.timeline.slice(0, 5).map((e) => h('li', {}, h('div', { style: { flex: 1 } }, h('b', {}, e.title), h('div', { class: 'small muted' }, e.date)), prov(e.source)))),
        { action: h('a', { class: 'small', href: '#/insights' }, 'Timeline →') })),

    h('div', { class: 'grid-2', style: { marginTop: '18px' } },
      card('Care today', h('ul', { class: 'list' },
        (p.species === 'dog'
          ? [['Morning', 'Breakfast & fresh water'], ['Evening', 'Walk or sniff walk'], ['Night', 'Dinner + a short enrichment game'], ['Anytime', 'Fresh water check']]
          : [['08:00', 'Breakfast'], ['14:00', 'Window-shelf time & wand play'], ['19:00', 'Dinner + puzzle feeder'], ['Anytime', 'Fresh water & clean litter']])
          .map(([t, x]) => h('li', {}, h('span', { class: 'pill' }, t), h('span', {}, x)))),
        { action: h('a', { class: 'small', href: '#/planner' }, 'Personalise in planner →') }),
      card('Health passport', h('dl', { class: 'kv' },
        h('dt', {}, 'Conditions'), h('dd', {}, p.conditions.join('; ') || 'None recorded'),
        h('dt', {}, 'Allergies'), h('dd', {}, p.allergies.join('; ') || 'None recorded'),
        h('dt', {}, 'Medications'), h('dd', {}, p.medications.map((m) => `${m.name} — ${m.schedule}`).join('; ') || 'None'),
        h('dt', {}, 'Vet'), h('dd', {}, p.vet?.name ? `${p.vet.name}${p.vet.clinic ? ', ' + p.vet.clinic : ''}` : 'Not added')),
        { action: h('a', { class: 'small', href: '#/profile' }, 'Full profile →') })),
    h('p', { class: 'ai-notice', style: { marginTop: '18px' } }, AI_NOTICE));
}

// New pet with no daily logs yet: never invent numbers — guide the owner to start.
function renderFresh(root, p) {
  const vacc = (p.vaccines || []).filter((v) => v.due).sort((a, b) => a.due.localeCompare(b.due))[0];
  const meds = (p.medications || []).filter((m) => m.active !== false);
  root.append(
    h('section', { class: 'card hero-main', style: { marginBottom: '18px' } },
      h('span', { class: 'badge' }, `${p.avatar} ${p.name} · ${p.species}${p.breed ? ' · ' + p.breed : ''} · ${ageOf(p)}`),
      h('h1', { style: { margin: '10px 0', fontSize: '26px' } }, `Welcome, ${p.name}! Let's build ${p.name}'s health picture.`),
      h('p', {}, `PetOS learns ${p.name}'s own normal from your daily logs and records. Until then we won't guess — no numbers are shown that you haven't recorded.`)),
    h('div', { class: 'grid' },
      [['#/records', '💉', 'Add vaccinations', vacc ? `Next due: ${vacc.name} on ${vacc.due}` : 'Copy them from the vaccination card'],
        ['#/records', '💊', 'Add medicines & reminders', meds.length ? `${meds.length} active` : 'Exactly as prescribed — we never suggest doses'],
        ['#/wellbeing', '📝', 'Log today', 'Activity, appetite, water, sleep — 30 seconds'],
        ['#/pets', '🐾', 'Complete the profile', 'Breed, weight, allergies, vet contact'],
        ['#/companion', '✦', 'Ask the AI companion', 'Answers only from verified sources'],
        ['#/places', '🗺', 'Find vets & pet shops nearby', 'Free OpenStreetMap + Google Maps links']]
        .map(([href, icon, title, sub]) => h('a', { class: 'card', href, style: { color: 'inherit' } }, h('div', { style: { fontSize: '26px' } }, icon), h('h3', {}, title), h('p', { class: 'muted small' }, sub)))),
    h('p', { class: 'ai-notice', style: { marginTop: '18px' } }, AI_NOTICE));
}
