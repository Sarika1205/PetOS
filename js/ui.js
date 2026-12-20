// PetOS UI kit — tiny DOM helpers shared by every module.
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Provenance badges — every observation in PetOS shows where it came from.
const PROV = {
  vet: ['Vet-confirmed', 'prov-vet'],
  owner: ['Owner-reported', 'prov-owner'],
  observed: ['Observed / measured', 'prov-observed'],
  device: ['Device estimate', 'prov-device'],
  ai: ['AI interpretation', 'prov-ai'],
};
export const prov = (kind) => h('span', { class: `badge ${PROV[kind]?.[1] || ''}` }, PROV[kind]?.[0] || kind);

export function card(title, body, opts = {}) {
  return h('section', { class: `card ${opts.class || ''}` },
    title ? h('header', { class: 'card-head' }, h('h3', {}, title), opts.action || null) : null,
    body);
}

export function pageHeader(title, subtitle, actions) {
  return h('div', { class: 'page-head' },
    h('div', {}, h('h1', {}, title), subtitle ? h('p', { class: 'muted' }, subtitle) : null),
    actions ? h('div', { class: 'page-actions' }, actions) : null);
}

export function toast(msg, kind = 'info') {
  let wrap = document.getElementById('toasts');
  if (!wrap) { wrap = h('div', { id: 'toasts' }); document.body.append(wrap); }
  const t = h('div', { class: `toast toast-${kind}` }, msg);
  wrap.append(t); setTimeout(() => t.classList.add('out'), 3200); setTimeout(() => t.remove(), 3600);
}

export function modal(title, body, actions = []) {
  const close = () => back.remove();
  const back = h('div', { class: 'modal-back', onclick: (e) => e.target === back && close() },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', { class: 'card-head' }, h('h3', {}, title), h('button', { class: 'btn-icon', onclick: close, 'aria-label': 'Close' }, '✕')),
      h('div', { class: 'modal-body' }, body),
      actions.length ? h('footer', { class: 'modal-foot' }, actions.map((a) => h('button', { class: `btn ${a.primary ? 'btn-primary' : ''}`, onclick: () => { a.onClick?.(); if (!a.keepOpen) close(); } }, a.label))) : null));
  document.body.append(back);
  return close;
}

// Emergency banner — always rendered above ordinary content.
export function emergencyBanner(reasons, petName = 'your pet') {
  return h('div', { class: 'emergency', role: 'alert' },
    h('div', { class: 'emergency-icon' }, '🚨'),
    h('div', {},
      h('strong', {}, 'This may be an emergency. Please contact a veterinarian now.'),
      h('p', {}, `Signs mentioned: ${reasons.join(', ')}. Do not wait for ${petName}'s symptoms to change before you call.`),
      h('div', { class: 'row' },
        h('a', { class: 'btn btn-danger', href: '#/places?emergency=1' }, 'Find emergency vet near me'),
        h('a', { class: 'btn', href: 'tel:' }, 'Call my vet'))));
}

// Small sparkline SVG for metric trends.
export function sparkline(values, { w = 120, hgt = 32, color = 'var(--primary)', baseline } = {}) {
  const min = Math.min(...values, baseline ?? Infinity), max = Math.max(...values, baseline ?? -Infinity);
  const x = (i) => (i / (values.length - 1)) * w, y = (v) => hgt - 2 - ((v - min) / (max - min || 1)) * (hgt - 4);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const base = baseline != null ? `<line x1="0" x2="${w}" y1="${y(baseline)}" y2="${y(baseline)}" stroke="var(--line)" stroke-dasharray="3 3"/>` : '';
  return h('span', { class: 'spark', html: `<svg width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" aria-hidden="true">${base}<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>` });
}

// Upload / capture tile used by vision, sound, nutrition modules.
export function dropzone({ accept, label, hint, onFile }) {
  const input = h('input', { type: 'file', accept, hidden: true, onchange: (e) => e.target.files[0] && onFile(e.target.files[0]) });
  const z = h('label', { class: 'dropzone', tabindex: 0 }, input, h('div', { class: 'dz-icon' }, '⬆'), h('strong', {}, label), hint ? h('span', { class: 'muted' }, hint) : null);
  z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', (e) => { e.preventDefault(); z.classList.remove('over'); e.dataTransfer.files[0] && onFile(e.dataTransfer.files[0]); });
  return z;
}

export const AI_NOTICE = 'PetOS is an AI assistant, not a licensed veterinarian. It can help you notice and understand changes; it cannot diagnose.';
