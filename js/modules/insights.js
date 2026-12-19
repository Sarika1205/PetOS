// PetOS — Longitudinal Pet Intelligence.
// Compares each pet against its OWN recorded baseline. Finds patterns, never causes or diagnoses.
import { store } from '../store.js';
import { h, card, prov, pageHeader, toast, AI_NOTICE } from '../ui.js';
import { retrieve, cite } from '../engine.js';

export const METRICS = {
  activityMin: { label: 'Activity', unit: 'min', color: '#E07A5F', noun: 'activity' },
  appetitePct: { label: 'Appetite', unit: '% of meal', color: '#3D85C6', noun: 'appetite' },
  waterMl: { label: 'Water intake', unit: 'ml', color: '#2A9D8F', noun: 'water intake' },
  sleepHr: { label: 'Sleep', unit: 'h', color: '#7B61FF', noun: 'sleep' },
  playMin: { label: 'Play', unit: 'min', color: '#F2A541', noun: 'play time' },
  aloneHr: { label: 'Time alone', unit: 'h', color: '#8D6E63', noun: 'time alone' },
  weightKg: { label: 'Weight', unit: 'kg', color: '#5C6B73', noun: 'weight' },
};
export const BAND = 0.15; // ±15% of the pet's own baseline
const BASE_DAYS = 25; // days 1–25 form the baseline window
const MIN_RUN = 3; // consecutive days needed before PetOS calls it a pattern

export const fmtDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const round = (v, k) => (k === 'sleepHr' || k === 'aloneHr' ? v.toFixed(1) : k === 'weightKg' ? v.toFixed(2) : Math.round(v));
export const pron = (p) => (/^female/i.test(p.sex || '') ? ['she', 'her'] : /^male/i.test(p.sex || '') ? ['he', 'his'] : ['they', 'their']);

// Baseline = mean of days 1–25 of the log (falls back to the stored baseline when too few logs).
export function baselines(p) {
  const logs = p.logs || [];
  const base = logs.slice(0, Math.min(BASE_DAYS, Math.max(logs.length - 5, 0)));
  const out = {};
  for (const k of Object.keys(METRICS)) {
    const vals = base.map((l) => l[k]).filter((v) => typeof v === 'number');
    out[k] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : p.baseline?.[k] ?? 0;
  }
  return out;
}

// Consecutive days (ending with the most recent log) outside the baseline band, per metric.
export function deviations(p) {
  const logs = p.logs || [];
  const base = baselines(p);
  const res = [];
  for (const k of Object.keys(METRICS)) {
    const b = base[k]; if (!b) continue;
    const dir = (v) => (v < b * (1 - BAND) ? 'low' : v > b * (1 + BAND) ? 'high' : null);
    const last = logs[logs.length - 1]; if (!last) continue;
    const d0 = dir(last[k]); if (!d0) continue;
    const run = [];
    for (let i = logs.length - 1; i >= 0 && dir(logs[i][k]) === d0; i--) run.unshift(logs[i]);
    if (run.length >= MIN_RUN) {
      const avg = run.reduce((s, l) => s + l[k], 0) / run.length;
      res.push({ key: k, dir: d0, days: run.length, run, baseline: b, avg, change: (avg - b) / b });
    }
  }
  return res;
}

// Combined-signal logic: concurrent deviations are grouped into one higher-priority insight.
export function buildInsights(p) {
  const devs = deviations(p).sort((a, b) => b.days - a.days);
  const [, his] = pron(p);
  const groups = devs.length >= 2 ? [devs] : devs.map((d) => [d]);
  return groups.map((g) => {
    const lead = g[0];
    const word = (d) => (d.dir === 'low' ? 'below' : 'above');
    let text = `${p.name}'s ${METRICS[lead.key].noun} has been ${word(lead)} ${his} recorded baseline for ${lead.days} days`;
    const part = (ds, verb) => ds.length ? `${ds.map((d) => METRICS[d.key].noun).join(' and ')} ${ds.length > 1 ? 'have' : 'has'} also ${verb}` : null;
    const rest = [part(g.slice(1).filter((d) => d.dir === 'low'), 'decreased'), part(g.slice(1).filter((d) => d.dir === 'high'), 'increased')].filter(Boolean);
    if (rest.length) text += `, and ${rest.join(', while ')}`;
    const healthy = g.some((d) => ['appetitePct', 'waterMl', 'weightKg'].includes(d.key)) || g.length >= 2;
    text += healthy ? '. Consider arranging a veterinary assessment.' : '. Keep observing, and talk to your vet if it continues.';
    const priority = g.length >= 3 ? 'high' : g.length === 2 ? 'elevated' : 'watch';
    const start = g.reduce((m, d) => (d.run[0].date < m ? d.run[0].date : m), g[0].run[0].date);
    return { id: g.map((d) => d.key).sort().join('+') + ':' + start, devs: g, text, priority, start };
  });
}

// Owner-reported timeline events that fall within the deviation window (context, not cause).
function relatedEvents(p, start) {
  return (p.timeline || []).filter((e) => e.date >= start && e.type !== 'ai');
}

function supportingTable(p, ins) {
  const keys = ins.devs.map((d) => d.key);
  const dates = [...new Set(ins.devs.flatMap((d) => d.run.map((l) => l.date)))].sort();
  const byDate = Object.fromEntries((p.logs || []).map((l) => [l.date, l]));
  return h('div', { class: 'ins-table-wrap' }, h('table', { class: 'ins-table' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Date'), keys.map((k) => h('th', {}, `${METRICS[k].label} (${METRICS[k].unit})`)), h('th', {}, 'Source'))),
    h('tbody', {}, dates.map((dt) => {
      const l = byDate[dt];
      return h('tr', {}, h('td', {}, fmtDate(dt)),
        keys.map((k) => {
          const dv = ins.devs.find((d) => d.key === k);
          const pct = Math.round(((l[k] - dv.baseline) / dv.baseline) * 100);
          const out = Math.abs(pct) > BAND * 100;
          return h('td', {}, h('strong', {}, round(l[k], k)), h('span', { class: 'muted small' }, ` vs ${round(dv.baseline, k)} `),
            h('span', { class: `pill ${out ? 'pill-warn' : 'pill-ok'}` }, `${pct > 0 ? '+' : ''}${pct}%`));
        }),
        h('td', {}, prov(l.source === 'device' ? 'device' : 'owner')));
    }))));
}

function insightCard(p, ins, ctx, rerender) {
  const events = relatedEvents(p, ins.start);
  const ev = retrieve(ins.devs.map((d) => METRICS[d.key].noun).join(' ') + ' appetite eating', p.species, 2).filter((r) => r.applies);
  const label = { high: 'Higher priority — several signals together', elevated: 'Higher priority — 2 concurrent signals', watch: 'Watch' }[ins.priority];
  const dismiss = () => {
    p.dismissedInsights ||= []; p.dismissedInsights.push(ins.id);
    store.audit(`Dismissed insight for ${p.name}: ${ins.devs.map((d) => METRICS[d.key].label).join(' + ')}`);
    toast('Insight dismissed. It will reappear if the pattern changes.'); rerender();
  };
  return h('article', { class: `card ins-card ins-${ins.priority}` },
    h('div', { class: 'spread' },
      h('div', { class: 'row' }, h('span', { class: `pill ${ins.priority === 'watch' ? 'pill-warn' : 'pill-alert'}` }, label), prov('ai')),
      h('span', { class: 'muted small' }, `Since ${fmtDate(ins.start)}`)),
    h('p', { class: 'ins-text' }, ins.text),
    h('div', { class: 'row ins-metrics' }, ins.devs.map((d) => h('div', { class: 'stat ins-stat', style: { '--c': METRICS[d.key].color } },
      h('div', { class: 'stat-value' }, `${d.change > 0 ? '+' : ''}${Math.round(d.change * 100)}%`),
      h('div', { class: 'stat-label' }, `${METRICS[d.key].label} · ${d.days} days ${d.dir}`)))),
    h('details', { class: 'ins-details', open: true },
      h('summary', {}, 'Supporting observations'),
      supportingTable(p, ins),
      events.length ? h('div', { class: 'stack ins-events' }, h('p', { class: 'small muted' }, 'Other records from the same period:'),
        events.map((e) => h('div', { class: 'row small' }, prov(e.source || 'owner'), h('span', {}, `${fmtDate(e.date)} — ${e.title}`)))) : null,
      ev.length ? h('div', { class: 'ins-evidence small' }, h('p', { class: 'muted' }, 'Related veterinary guidance:'),
        ev.map(({ doc }) => h('div', {}, h('a', { href: doc.url, target: '_blank', rel: 'noopener' }, cite(doc)),
          h('span', { class: 'muted' }, ` · ${doc.reviewStatus} · last verified ${doc.lastVerified}`)))) : null),
    h('p', { class: 'ins-caveat' }, 'This is a pattern, not a cause or diagnosis.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary', onclick: () => ctx.navigate('#/vets') }, '🩺 Book vet'),
      h('button', { class: 'btn', onclick: () => ctx.navigate('#/companion') }, '💬 Ask companion'),
      h('button', { class: 'btn btn-ghost', onclick: dismiss }, 'Dismiss')));
}

// ---------- Multi-metric chart (hand-built SVG, values as % of the pet's own baseline) ----------
const SVGNS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}) => { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };

function chart(p, base, active) {
  const logs = p.logs || [];
  const W = 760, H = 300, L = 44, R = 12, T = 14, B = 30;
  const keys = [...active];
  const pct = (l, k) => (base[k] ? (l[k] / base[k]) * 100 : 100);
  const all = keys.flatMap((k) => logs.map((l) => pct(l, k)));
  const lo = Math.min(60, Math.floor(Math.min(...all, 80) / 10) * 10), hi = Math.max(140, Math.ceil(Math.max(...all, 120) / 10) * 10);
  const x = (i) => L + (i / Math.max(logs.length - 1, 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ins-chart', role: 'img', 'aria-label': `${p.name}'s metrics over ${logs.length} days as percent of baseline` });
  // baseline band ±15%
  svg.append(s('rect', { x: L, y: y(100 + BAND * 100), width: W - L - R, height: y(100 - BAND * 100) - y(100 + BAND * 100), class: 'band' }));
  for (let v = lo; v <= hi; v += 20) {
    svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }));
    const t = s('text', { x: L - 6, y: y(v) + 4, class: 'axis', 'text-anchor': 'end' }); t.textContent = v + '%'; svg.append(t);
  }
  svg.append(s('line', { x1: L, x2: W - R, y1: y(100), y2: y(100), class: 'base' }));
  [0, Math.floor(logs.length / 2), logs.length - 1].forEach((i) => {
    if (!logs[i]) return; const t = s('text', { x: x(i), y: H - 8, class: 'axis', 'text-anchor': i === 0 ? 'start' : i === logs.length - 1 ? 'end' : 'middle' });
    t.textContent = fmtDate(logs[i].date); svg.append(t);
  });
  const recentX = x(Math.max(logs.length - 5, 0));
  svg.append(s('rect', { x: recentX - 6, y: T, width: W - R - recentX + 6, height: H - T - B, class: 'recent' }));
  const rl = s('text', { x: W - R - 4, y: T + 12, class: 'axis', 'text-anchor': 'end' }); rl.textContent = 'recent window'; svg.append(rl);
  for (const k of keys) {
    const d = logs.map((l, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(pct(l, k)).toFixed(1)}`).join('');
    svg.append(s('path', { d, class: 'line', stroke: METRICS[k].color }));
  }
  const cursor = s('line', { y1: T, y2: H - B, class: 'cursor', visibility: 'hidden' });
  const dots = s('g'); svg.append(cursor, dots);
  const tip = h('div', { class: 'ins-tip', hidden: true });
  const wrap = h('div', { class: 'ins-chart-wrap' }, svg, tip);
  const hit = s('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'transparent' });
  svg.append(hit);
  const show = (clientX) => {
    const r = svg.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(logs.length - 1, Math.round(((sx - L) / (W - L - R)) * (logs.length - 1))));
    const l = logs[i]; if (!l) return;
    cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i)); cursor.setAttribute('visibility', 'visible');
    dots.replaceChildren(...keys.map((k) => s('circle', { cx: x(i), cy: y(pct(l, k)), r: 4, fill: METRICS[k].color, class: 'dot' })));
    tip.replaceChildren(h('strong', {}, new Date(l.date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })),
      ...keys.map((k) => h('div', { class: 'tip-row' }, h('i', { style: { background: METRICS[k].color } }),
        `${METRICS[k].label}: ${round(l[k], k)} ${METRICS[k].unit}`, h('span', { class: 'muted' }, ` (${Math.round(pct(l, k))}% of baseline)`))),
      h('div', { class: 'muted small' }, l.source === 'device' ? 'Device estimate' : 'Owner-logged'));
    tip.hidden = false;
    const px = (x(i) / W) * r.width;
    tip.style.left = Math.min(Math.max(px + 12, 0), r.width - 220) + 'px';
    if (px + 232 > r.width) tip.style.left = Math.max(px - 232, 0) + 'px';
  };
  hit.addEventListener('mousemove', (e) => show(e.clientX));
  hit.addEventListener('touchmove', (e) => show(e.touches[0].clientX), { passive: true });
  hit.addEventListener('mouseleave', () => { tip.hidden = true; cursor.setAttribute('visibility', 'hidden'); dots.replaceChildren(); });
  return wrap;
}

// ---------- Correlations (co-occurrence only) ----------
function correlations(p, base) {
  const logs = p.logs || [];
  const keys = Object.keys(METRICS).filter((k) => k !== 'weightKg');
  const state = (l, k) => (l[k] < base[k] * (1 - BAND) ? 'lower' : l[k] > base[k] * (1 + BAND) ? 'higher' : null);
  const out = [];
  for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) {
    const days = logs.filter((l) => state(l, keys[a]) && state(l, keys[b]));
    if (days.length >= 2) out.push({ a: keys[a], b: keys[b], days, sa: state(days[0], keys[a]), sb: state(days[0], keys[b]) });
  }
  return out.sort((x, y) => y.days.length - x.days.length).slice(0, 4);
}

// ---------- Unified timeline ----------
const TYPES = { vet: '🩺 Vet', vaccine: '💉 Vaccine', medication: '💊 Medication', symptom: '📝 Symptom', ai: '✨ AI flag', media: '📷 Photo/Video', sound: '🔊 Sound', other: '• Other' };
function unifiedTimeline(p) {
  const items = [];
  for (const e of p.timeline || []) items.push({ date: e.date, type: TYPES[e.type] ? e.type : 'other', title: e.title, source: e.source || 'owner' });
  for (const a of p.analyses || []) items.push({ date: (a.date || a.at || '').slice(0, 10), type: 'media', title: a.title || a.summary || `${a.kind || 'Media'} analysis`, source: a.source || 'ai' });
  for (const so of p.sounds || []) items.push({ date: (so.date || so.at || '').slice(0, 10), type: 'sound', title: so.title || so.label || so.summary || 'Sound recording analysed', source: so.source || 'observed' });
  for (const m of p.medications || []) items.push({ date: m.date || m.start || '', type: 'medication', title: `${m.name} — ${m.schedule || 'per vet instructions'}`, source: m.source || 'owner', ongoing: !m.date && !m.start });
  for (const v of p.vaccines || []) {
    items.push({ date: v.date, type: 'vaccine', title: `${v.name} given`, source: v.source || 'vet' });
    if (v.due) items.push({ date: v.due, type: 'vaccine', title: `${v.name} due`, source: v.source || 'vet', future: true });
  }
  return items.sort((a, b) => (!!b.ongoing - !!a.ongoing) || String(b.date).localeCompare(String(a.date)));
}

export default function render(root, ctx) {
  root.classList.add('m-insights');
  const ui = { active: new Set(['activityMin', 'appetitePct', 'playMin']), filter: 'all' };
  const draw = () => {
    const p = store.pet;
    const base = baselines(p);
    const insights = buildInsights(p).filter((i) => !(p.dismissedInsights || []).includes(i.id));
    root.replaceChildren(
      pageHeader(`${p.avatar || '🐾'} ${p.name}'s insights`, `Longitudinal intelligence — ${p.name} compared with ${pron(p)[1]} own recorded baseline (days 1–25 vs the most recent days).`,
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => ctx.navigate('#/companion') }, '💬 Ask companion'), h('button', { class: 'btn btn-primary', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet'))),
      h('div', { class: 'ai-notice' }, AI_NOTICE, ' Insights describe patterns in recorded data; they do not identify causes.'),
      h('div', { class: 'ins-legend row small' }, prov('owner'), prov('device'), prov('observed'), prov('ai'), prov('vet')),
      insights.length
        ? h('div', { class: 'stack' }, insights.map((i) => insightCard(p, i, ctx, draw)))
        : card(null, h('div', { class: 'empty' }, h('div', { class: 'ins-ok' }, '✓'),
          h('strong', {}, `No sustained changes from ${p.name}'s baseline`),
          h('p', { class: 'muted' }, `PetOS flags a pattern after ${MIN_RUN}+ consecutive days outside ±${BAND * 100}% of ${pron(p)[1]} own baseline.`),
          (p.dismissedInsights || []).length ? h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { p.dismissedInsights = []; store.save(); draw(); } }, 'Show dismissed insights') : null)),
      card('30-day trends', h('div', { class: 'stack' },
        h('div', { class: 'row', role: 'group', 'aria-label': 'Toggle metrics' }, Object.entries(METRICS).map(([k, m]) =>
          h('button', { class: `chip ins-toggle ${ui.active.has(k) ? 'active' : ''}`, 'aria-pressed': ui.active.has(k) ? 'true' : 'false', style: { '--c': m.color },
            onclick: () => { ui.active.has(k) ? ui.active.size > 1 && ui.active.delete(k) : ui.active.add(k); draw(); } }, h('i', {}), m.label))),
        chart(p, base, ui.active),
        h('p', { class: 'small muted' }, `Values shown as % of ${p.name}'s own baseline. Shaded band = baseline ±${BAND * 100}%. Dashed line = baseline. Hover for daily values.`),
        h('div', { class: 'ins-basegrid' }, Object.entries(METRICS).map(([k, m]) => {
          const recent = (p.logs || []).slice(-5); const r = recent.reduce((s2, l) => s2 + l[k], 0) / (recent.length || 1);
          const ch = base[k] ? (r - base[k]) / base[k] : 0;
          return h('div', { class: 'ins-base' }, h('span', { class: 'small muted' }, m.label),
            h('strong', {}, `${round(r, k)} ${m.unit}`),
            h('span', { class: `small ${Math.abs(ch) > BAND ? 'ins-out' : 'muted'}` }, `baseline ${round(base[k], k)} · ${ch > 0 ? '+' : ''}${Math.round(ch * 100)}%`));
        })))),
      h('div', { class: 'grid-2 ins-lower' },
        card('Signals that moved together', (() => {
          const cs = correlations(p, base);
          if (!cs.length) return h('p', { class: 'muted' }, 'No metrics left the baseline band on the same days.');
          return h('div', { class: 'stack' }, cs.map((c) => h('div', { class: 'ins-corr' },
            h('p', {}, `${c.sa === 'lower' ? 'Lower' : 'Higher'} ${METRICS[c.a].noun} and ${c.sb} ${METRICS[c.b].noun} occurred during the same days — correlation only.`),
            h('p', { class: 'small muted' }, `${c.days.length} shared days: ${c.days.map((l) => fmtDate(l.date)).join(', ')}`))),
            h('p', { class: 'small muted' }, 'Co-occurrence does not show that one change caused the other. A veterinarian can assess possible causes.'));
        })()),
        card('Unified timeline', (() => {
          const items = unifiedTimeline(p).filter((i) => ui.filter === 'all' || i.type === ui.filter);
          const present = new Set(unifiedTimeline(p).map((i) => i.type));
          return h('div', { class: 'stack' },
            h('div', { class: 'row' }, h('button', { class: `chip ${ui.filter === 'all' ? 'active' : ''}`, onclick: () => { ui.filter = 'all'; draw(); } }, 'All'),
              Object.entries(TYPES).filter(([k]) => present.has(k)).map(([k, lbl]) => h('button', { class: `chip ${ui.filter === k ? 'active' : ''}`, onclick: () => { ui.filter = k; draw(); } }, lbl))),
            items.length ? h('ol', { class: 'ins-tl' }, items.map((i) => h('li', { class: `ins-tl-${i.type}${i.future ? ' future' : ''}` },
              h('span', { class: 'ins-tl-date small' }, i.ongoing ? 'Ongoing' : i.date ? fmtDate(i.date) + (i.future ? ' (upcoming)' : '') : '—'),
              h('div', {}, h('div', {}, i.title), h('div', { class: 'row small' }, h('span', { class: 'muted' }, TYPES[i.type]), prov(i.source))))))
              : h('p', { class: 'empty muted' }, 'No records of this type yet.'));
        })())));
  };
  draw();
}
