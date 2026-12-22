// PetOS — Sign in / Create account. Cloud account via the optional backend; falls back to device-only or demo.
// When no backend is configured (CLOUD_ENABLED is false) only demo and device-only modes are offered.
import { h } from '../ui.js';
import { register, login, CLOUD_ENABLED, CLOUD_DISABLED_MESSAGE } from '../api.js';

const LOCAL_ACCOUNTS = 'petos.localAccounts';
const USERNAME_RE = /^[a-z0-9_.]{3,24}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9][0-9\s-]{6,16}$/;

async function hashPw(username, pw) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`petos:${username}:${pw}`));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}
const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL_ACCOUNTS)) || {}; } catch { return {}; } };

export default function render(root, { store }) {
  root.classList.add('m-auth');
  let tab = sessionStorage.getItem('petos.authTab') || 'signin';
  let wakeTimer = null;

  // ---------- shared field builders ----------
  let uid = 0;
  function field({ label, name, type = 'text', placeholder, autocomplete, hint, required = true, inputmode }) {
    const id = `auth-${name}-${++uid}`;
    const input = h('input', { id, name, type, placeholder, autocomplete, required, inputmode, 'aria-describedby': `${id}-msg` });
    const msg = h('div', { class: 'auth-msg', id: `${id}-msg`, 'aria-live': 'polite' }, hint || '');
    let wrap;
    if (type === 'password') {
      const toggle = h('button', { type: 'button', class: 'auth-eye', 'aria-label': 'Show password', 'aria-pressed': 'false',
        onclick: () => {
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          toggle.textContent = show ? 'Hide' : 'Show';
          toggle.setAttribute('aria-pressed', String(show));
          toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        } }, 'Show');
      wrap = h('div', { class: 'auth-pw' }, input, toggle);
    }
    const el = h('div', { class: 'auth-field' }, h('label', { for: id }, label, required ? h('span', { class: 'auth-req', 'aria-hidden': 'true' }, ' *') : null), wrap || input, msg);
    return {
      el, input,
      set(err) { msg.textContent = err || hint || ''; msg.classList.toggle('err', !!err); input.setAttribute('aria-invalid', err ? 'true' : 'false'); el.classList.toggle('invalid', !!err); },
    };
  }

  function busy(btn, on, label) {
    btn.disabled = on; btn.classList.toggle('loading', on);
    btn.textContent = on ? 'Please wait…' : label;
  }
  function startWake(box) {
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => {
      box.replaceChildren(h('div', { class: 'auth-wake' }, h('span', { class: 'auth-spinner', 'aria-hidden': 'true' }),
        h('span', {}, 'Waking the server… Free hosting sleeps when idle, so the first sign-in can take up to a minute.')));
    }, 3500);
  }
  function stopWake(box) { clearTimeout(wakeTimer); box.replaceChildren(); }

  async function goLocal({ username, displayName, email = '', phone = '', password }) {
    const uname = String(username || '').trim().toLowerCase().replace(/[^a-z0-9_.]/g, '') || 'me';
    const accounts = readLocal();
    const hash = password ? await hashPw(uname, password) : null;
    if (accounts[uname] && accounts[uname].hash && hash && accounts[uname].hash !== hash) {
      return 'A device-only account with this username already exists here and the password does not match.';
    }
    const user = accounts[uname]?.user || { id: 'local-' + uname, username: uname, displayName: displayName || uname, email, phone };
    accounts[uname] = { user, hash: accounts[uname]?.hash || hash, createdAt: accounts[uname]?.createdAt || new Date().toISOString() };
    try { localStorage.setItem(LOCAL_ACCOUNTS, JSON.stringify(accounts)); } catch {}
    store.login({ token: null, user, mode: 'local' });
    return null;
  }

  function offlineOffer(box, payload, errText) {
    const err = h('div', { class: 'auth-msg err' });
    box.replaceChildren(h('div', { class: 'auth-offline', role: 'status' },
      h('strong', {}, 'We couldn’t reach the PetOS server'),
      h('p', { class: 'small' }, errText + ' You can keep going on this device only — your pets and records stay in this browser and are not backed up until you create a cloud account.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: async () => { const e = await goLocal(payload); if (e) err.textContent = e; } }, 'Continue on this device only'),
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => box.replaceChildren() }, 'Try again later')),
      err));
  }

  // ---------- sign in ----------
  function signInForm() {
    const fId = field({ label: 'Username or email', name: 'login', autocomplete: 'username', placeholder: 'e.g. priya or priya@mail.com' });
    const fPw = field({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password' });
    const status = h('div', { class: 'auth-status' });
    const btn = h('button', { type: 'submit', class: 'btn btn-primary auth-submit' }, 'Sign in');
    const form = h('form', { class: 'auth-form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const id = fId.input.value.trim(), pw = fPw.input.value;
      fId.set(id ? '' : 'Enter your username or email.');
      fPw.set(pw ? '' : 'Enter your password.');
      if (!id || !pw) return;
      busy(btn, true, 'Sign in'); startWake(status);
      try {
        const res = await login({ login: id, password: pw });
        stopWake(status);
        store.login({ token: res.token, user: res.user, mode: 'cloud' });
      } catch (err) {
        stopWake(status); busy(btn, false, 'Sign in');
        if (err.network) offlineOffer(status, { username: id.includes('@') ? id.split('@')[0] : id, email: id.includes('@') ? id : '', password: pw }, err.message);
        else status.replaceChildren(h('div', { class: 'auth-msg err', role: 'alert' }, err.message || 'Sign in failed.'));
      }
    } }, fId.el, fPw.el, btn, status);
    return form;
  }

  // ---------- register ----------
  function registerForm() {
    const fU = field({ label: 'Username', name: 'username', autocomplete: 'username', placeholder: 'letters, numbers, _ or .', hint: '3–24 characters. Used to sign in.' });
    const fN = field({ label: 'Display name', name: 'displayName', autocomplete: 'name', placeholder: 'What should we call you?', required: false });
    const fE = field({ label: 'Email', name: 'email', type: 'email', autocomplete: 'email', placeholder: 'you@example.com' });
    const fP = field({ label: 'Contact number', name: 'phone', type: 'tel', autocomplete: 'tel', inputmode: 'tel', placeholder: '+91 98765 43210', hint: 'For your own reference and vet sharing. We never send marketing.' });
    const fPw = field({ label: 'Password', name: 'password', type: 'password', autocomplete: 'new-password', hint: 'At least 8 characters.' });
    const fPw2 = field({ label: 'Confirm password', name: 'password2', type: 'password', autocomplete: 'new-password' });
    const consentId = `auth-consent-${++uid}`;
    const consent = h('input', { type: 'checkbox', id: consentId, required: true });
    const consentMsg = h('div', { class: 'auth-msg', 'aria-live': 'polite' });
    const consentEl = h('div', { class: 'auth-consent' },
      h('label', { for: consentId }, consent,
        h('span', {}, 'I agree to the ', h('a', { href: '#/privacy' }, 'Terms & Privacy'), '. I understand PetOS is not a veterinarian and does not diagnose.')),
      consentMsg);
    const strength = h('div', { class: 'meter auth-strength', 'aria-hidden': 'true' }, h('span', { style: { width: '0%' } }));
    fPw.input.addEventListener('input', () => {
      const v = fPw.input.value; let s = 0;
      if (v.length >= 8) s++; if (v.length >= 12) s++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++; if (/\d/.test(v)) s++; if (/[^A-Za-z0-9]/.test(v)) s++;
      const bar = strength.firstChild; bar.style.width = `${(s / 5) * 100}%`;
      bar.style.background = s <= 2 ? 'var(--warn)' : 'var(--ok)';
    });
    fPw.el.insertBefore(strength, fPw.el.lastChild);

    const validators = [
      [fU, () => { const v = fU.input.value.trim().toLowerCase(); return USERNAME_RE.test(v) ? '' : 'Use 3–24 lowercase letters, numbers, _ or .'; }],
      [fE, () => EMAIL_RE.test(fE.input.value.trim()) ? '' : 'Enter a valid email address.'],
      [fP, () => PHONE_RE.test(fP.input.value.trim()) ? '' : 'Enter a valid number, e.g. +91 98765 43210.'],
      [fPw, () => fPw.input.value.length >= 8 ? '' : 'Password must be at least 8 characters.'],
      [fPw2, () => fPw2.input.value && fPw2.input.value === fPw.input.value ? '' : 'Passwords do not match.'],
    ];
    validators.forEach(([f, v]) => f.input.addEventListener('blur', () => { if (f.input.value) f.set(v()); }));

    const status = h('div', { class: 'auth-status' });
    const btn = h('button', { type: 'submit', class: 'btn btn-primary auth-submit' }, 'Create account');
    return h('form', { class: 'auth-form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      let ok = true, first = null;
      for (const [f, v] of validators) { const m = v(); f.set(m); if (m) { ok = false; first ||= f.input; } }
      consentMsg.textContent = consent.checked ? '' : 'Please accept the Terms & Privacy to continue.';
      consentMsg.classList.toggle('err', !consent.checked);
      if (!consent.checked) { ok = false; first ||= consent; }
      if (!ok) { first?.focus(); return; }
      const payload = {
        username: fU.input.value.trim().toLowerCase(), displayName: fN.input.value.trim() || fU.input.value.trim(),
        email: fE.input.value.trim(), phone: fP.input.value.trim(), password: fPw.input.value,
      };
      busy(btn, true, 'Create account'); startWake(status);
      try {
        const res = await register(payload);
        stopWake(status);
        store.login({ token: res.token, user: res.user, mode: 'cloud' });
      } catch (err) {
        stopWake(status); busy(btn, false, 'Create account');
        if (err.network) offlineOffer(status, payload, err.message);
        else status.replaceChildren(h('div', { class: 'auth-msg err', role: 'alert' }, err.message || 'Could not create account.'));
      }
    } }, h('div', { class: 'auth-two' }, fU.el, fN.el), fE.el, fP.el, h('div', { class: 'auth-two' }, fPw.el, fPw2.el), consentEl, btn, status);
  }

  // ---------- device-only (used when no backend is configured) ----------
  function deviceOnlyForm() {
    const fN = field({ label: 'Your name', name: 'deviceName', autocomplete: 'nickname', placeholder: 'e.g. Priya', hint: 'Stored only in this browser.' });
    const status = h('div', { class: 'auth-msg err', role: 'alert' });
    return h('form', { class: 'auth-form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const name = fN.input.value.trim();
      fN.set(name ? '' : 'Enter a name to continue.');
      if (!name) return;
      const err = await goLocal({ username: name, displayName: name });
      if (err) status.textContent = err;
    } }, fN.el, h('button', { type: 'submit', class: 'btn btn-primary auth-submit' }, 'Use PetOS on this device'), status);
  }

  // ---------- layout ----------
  const body = h('div', { class: 'auth-body' });
  const tabs = h('div', { class: 'tabs auth-tabs', role: 'tablist' });
  function paint() {
    if (!CLOUD_ENABLED) { body.replaceChildren(deviceOnlyForm()); return; }
    sessionStorage.setItem('petos.authTab', tab);
    tabs.replaceChildren(...[['signin', 'Sign in'], ['register', 'Create account']].map(([id, label]) =>
      h('button', { type: 'button', role: 'tab', class: `tab ${tab === id ? 'active' : ''}`, 'aria-selected': String(tab === id), onclick: () => { tab = id; paint(); } }, label)));
    body.replaceChildren(tab === 'signin' ? signInForm() : registerForm());
    body.querySelector('input')?.focus({ preventScroll: true });
  }

  const demo = () => store.login({ token: null, user: { id: 'demo', username: 'demo', displayName: 'Demo' }, mode: 'demo' });

  root.append(h('div', { class: 'auth-split' },
    h('aside', { class: 'auth-brand', 'aria-label': 'About PetOS' },
      h('div', { class: 'auth-logo' }, h('span', { class: 'brand-mark' }, '🐾'), h('span', {}, 'Pet', h('b', {}, 'OS'))),
      h('div', { class: 'auth-paw', 'aria-hidden': 'true' }, h('i', { class: 'pad' }), h('i', { class: 't1' }), h('i', { class: 't2' }), h('i', { class: 't3' }), h('i', { class: 't4' })),
      h('h1', {}, 'Every pet’s health, beautifully organised.'),
      h('p', { class: 'auth-lead' }, 'One calm home for your pets’ records, vaccines, medicines and everyday wellbeing.'),
      h('ul', { class: 'auth-props' },
        h('li', {}, h('span', {}, '💉'), h('div', {}, h('b', {}, 'Vaccine & medicine alerts'), h('small', {}, 'Never miss a booster or a dose your vet prescribed.'))),
        h('li', {}, h('span', {}, '📋'), h('div', {}, h('b', {}, 'Complete health history'), h('small', {}, 'Vet visits, labs and notes — ready to share with your vet.'))),
        h('li', {}, h('span', {}, '✦'), h('div', {}, h('b', {}, 'A personal assistant per pet'), h('small', {}, 'Evidence-based guidance with sources. Never a diagnosis.'))),
        h('li', {}, h('span', {}, '🗺'), h('div', {}, h('b', {}, 'Vets, shops & food nearby'), h('small', {}, 'Find what your pet needs around you.')))),
      h('p', { class: 'auth-foot small' }, 'Free. Your data is yours — export or delete it any time.')),
    h('section', { class: 'auth-main' },
      h('div', { class: 'auth-card card' },
        h('h2', {}, 'Welcome to PetOS'),
        CLOUD_ENABLED
          ? h('p', { class: 'muted small' }, 'Sign in or create a free account to save your pets across devices.')
          : h('div', { class: 'notice small', role: 'note' }, CLOUD_DISABLED_MESSAGE, ' Explore the demo, or keep your own pets in this browser only.'),
        CLOUD_ENABLED ? tabs : null, body,
        h('div', { class: 'auth-or' }, h('span', {}, 'or')),
        h('button', { type: 'button', class: 'btn btn-ghost auth-demo', onclick: demo }, '👀 Explore the demo'),
        h('p', { class: 'small muted auth-note' }, 'The demo uses sample pets (Bruno & Mithra) and is stored only in this browser.')))));
  paint();
  return () => clearTimeout(wakeTimer);
}
