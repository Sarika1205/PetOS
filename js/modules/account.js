// PetOS — Account: profile, sync, export, sign out, delete.
import { h, pageHeader, card, modal, toast } from '../ui.js';
import { updateMe, deleteMe, API_BASE } from '../api.js';

const MODES = {
  cloud: ['☁️ Cloud account', 'pill-ok', 'Your pets and records are saved in this browser and backed up to your PetOS account on our server, so you can sign in on another device. Sync happens automatically a couple of seconds after each change.'],
  local: ['📱 This device only', 'pill-warn', 'Everything is stored only in this browser (localStorage). Nothing is sent to a server. If you clear browser data or lose this device, your data is gone — export a backup regularly, or create a cloud account.'],
  demo: ['👀 Demo', 'pill-warn', 'You are exploring sample data. It lives only in this browser and is never uploaded. Create a free account to add your own pets.'],
};

export default function render(root, { store, navigate }) {
  root.classList.add('m-account');
  const sess = store.session;
  if (!sess) { navigate('#/auth'); return; }
  const mode = MODES[sess.mode] ? sess.mode : 'local';
  const user = sess.user || {};
  const dataKey = `petos.v2.${user.id || 'local'}`;
  let unsub = null;

  function saveSession(nextUser) {
    Object.assign(user, nextUser);
    try { localStorage.setItem('petos.session', JSON.stringify({ ...sess, user })); } catch {}
    if (mode === 'local') {
      try { const acc = JSON.parse(localStorage.getItem('petos.localAccounts')) || {}; if (acc[user.username]) { acc[user.username].user = { ...user }; localStorage.setItem('petos.localAccounts', JSON.stringify(acc)); } } catch {}
    }
  }

  // ----- profile -----
  let uid = 0;
  const fld = (label, value, attrs = {}) => {
    const id = `acc-${++uid}`;
    const input = h('input', { id, value: value || '', type: attrs.type || 'text', readonly: attrs.readonly, autocomplete: attrs.autocomplete, placeholder: attrs.placeholder || '', 'aria-describedby': attrs.hint ? `${id}-h` : null });
    return { input, el: h('div', { class: 'acc-field' }, h('label', { for: id }, label), input, attrs.hint ? h('small', { class: 'muted', id: `${id}-h` }, attrs.hint) : null) };
  };
  const fName = fld('Display name', user.displayName, { autocomplete: 'name' });
  const fUser = fld('Username', user.username, { readonly: true, hint: 'Usernames can’t be changed.' });
  const fEmail = fld('Email', user.email, { type: 'email', autocomplete: 'email' });
  const fPhone = fld('Contact number', user.phone, { type: 'tel', autocomplete: 'tel', placeholder: '+91 98765 43210' });
  const err = h('div', { class: 'acc-err', role: 'alert' });
  const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save profile');
  const profileForm = h('form', { class: 'acc-form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    const patch = { displayName: fName.input.value.trim(), email: fEmail.input.value.trim(), phone: fPhone.input.value.trim() };
    if (patch.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(patch.email)) { err.textContent = 'Enter a valid email address.'; fEmail.input.focus(); return; }
    if (patch.phone && !/^\+?[0-9][0-9\s-]{6,16}$/.test(patch.phone)) { err.textContent = 'Enter a valid contact number.'; fPhone.input.focus(); return; }
    saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
    try {
      if (mode === 'cloud') { const res = await updateMe(patch); saveSession(res.user || patch); }
      else saveSession(patch);
      store.audit('Profile updated');
      toast('Profile saved', 'ok');
    } catch (ex) { err.textContent = ex.message || 'Could not save profile.'; }
    finally { saveBtn.disabled = false; saveBtn.textContent = 'Save profile'; }
  } },
    h('div', { class: 'acc-grid' }, fName.el, fUser.el, fEmail.el, fPhone.el), err,
    mode === 'demo' ? h('p', { class: 'small muted' }, 'Demo profile changes stay in this browser.') : null,
    h('div', { class: 'row' }, saveBtn));

  // ----- sync -----
  const syncText = h('span', { class: 'acc-sync-text' }, mode === 'cloud' ? 'Checking…' : MODES[mode][0]);
  const syncDot = h('span', { class: 'acc-dot', 'aria-hidden': 'true' });
  const syncBtn = h('button', { class: 'btn btn-sm', disabled: mode !== 'cloud', onclick: async () => {
    syncBtn.disabled = true; syncBtn.textContent = 'Syncing…';
    try {
      const m = await import('../sync.js');
      const r = await m.syncNow();
      toast(r === 'pulled' ? 'Updated from the cloud' : r === 'error' ? 'Could not sync — saved on this device' : 'All synced', r === 'error' ? 'warn' : 'ok');
    } catch { toast('Could not sync', 'warn'); }
    finally { syncBtn.disabled = false; syncBtn.textContent = 'Sync now'; }
  } }, 'Sync now');
  if (mode === 'cloud') {
    import('../sync.js').then((m) => {
      const show = (s) => { syncText.textContent = s.text || 'Ready'; syncDot.dataset.state = s.state; };
      show(m.getSyncStatus()); unsub = m.onSyncStatus(show);
    }).catch(() => { syncText.textContent = 'Sync unavailable'; });
  } else syncDot.dataset.state = 'local';

  const bytes = (() => { try { return new Blob([JSON.stringify(store.state)]).size; } catch { return 0; } })();
  const size = bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  // ----- actions -----
  function exportData() {
    const payload = { app: 'PetOS', version: 2, exportedAt: new Date().toISOString(), account: { username: user.username, displayName: user.displayName, email: user.email, phone: user.phone, mode }, data: store.state };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = h('a', { href: url, download: `petos-${user.username || 'export'}-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    store.audit('Data exported'); toast('Export downloaded', 'ok');
  }

  function confirmDelete() {
    let close;
    const confirmIn = h('input', { id: 'acc-del-confirm', placeholder: user.username || 'delete', autocomplete: 'off' });
    const msg = h('div', { class: 'acc-err', role: 'alert' });
    const go = h('button', { class: 'btn btn-danger', onclick: async () => {
      if (confirmIn.value.trim().toLowerCase() !== String(user.username || 'delete').toLowerCase()) { msg.textContent = `Type “${user.username || 'delete'}” to confirm.`; return; }
      go.disabled = true; go.textContent = 'Deleting…';
      try {
        if (mode === 'cloud') await deleteMe();
        localStorage.removeItem(dataKey);
        if (mode === 'local') {
          try { const acc = JSON.parse(localStorage.getItem('petos.localAccounts')) || {}; delete acc[user.username]; localStorage.setItem('petos.localAccounts', JSON.stringify(acc)); } catch {}
        }
        close(); store.logout();
      } catch (ex) { msg.textContent = ex.message || 'Could not delete the account. Nothing was removed.'; go.disabled = false; go.textContent = 'Delete forever'; }
    } }, 'Delete forever');
    close = modal('Delete account?', h('div', { class: 'stack' },
      h('p', {}, mode === 'cloud'
        ? 'This permanently deletes your PetOS account and all pets, records, vaccines and medicines stored on the server and in this browser.'
        : 'This permanently deletes all PetOS data for this account from this browser.'),
      h('p', { class: 'small muted' }, 'We recommend exporting your data first. This cannot be undone.'),
      h('label', { for: 'acc-del-confirm', class: 'small' }, `Type “${user.username || 'delete'}” to confirm`), confirmIn, msg,
      h('div', { class: 'modal-foot' }, h('button', { class: 'btn', onclick: () => close() }, 'Cancel'), go)));
  }

  const [modeLabel, modeCls, modeText] = MODES[mode];
  const initials = (user.displayName || user.username || '?').trim().split(/\s+/).map((s) => s[0]).slice(0, 2).join('').toUpperCase();

  root.append(
    pageHeader('Account', 'Your profile, where your data lives, and full control over it.'),
    h('section', { class: 'card acc-hero' },
      h('div', { class: 'acc-avatar', 'aria-hidden': 'true' }, initials),
      h('div', { class: 'acc-who' },
        h('h2', {}, user.displayName || user.username || 'You'),
        h('p', { class: 'muted small' }, `@${user.username || '—'}`, user.email ? ` · ${user.email}` : '')),
      h('span', { class: `pill ${modeCls} acc-mode` }, modeLabel)),
    h('div', { class: 'grid-2 acc-cols' },
      card('Profile', profileForm),
      h('div', { class: 'stack' },
        card('Where your data is stored', h('div', { class: 'stack' },
          h('p', { class: 'small' }, modeText),
          h('dl', { class: 'kv' },
            h('dt', {}, 'Pets'), h('dd', {}, String(store.state.pets?.length || 0)),
            h('dt', {}, 'Data size'), h('dd', {}, size),
            h('dt', {}, 'Last change'), h('dd', {}, store.state.updatedAt ? new Date(store.state.updatedAt).toLocaleString() : '—'),
            mode === 'cloud' ? [h('dt', {}, 'Server'), h('dd', { class: 'acc-mono' }, API_BASE)] : null),
          h('div', { class: 'acc-sync' }, syncDot, syncText, h('span', { class: 'pets-spacer', style: { flex: 1 } }), mode === 'cloud' ? syncBtn : null),
          h('p', { class: 'small muted' }, 'Passwords are never stored in your pet data. Photos and attachments count toward the 4 MB cloud limit.'))),
        card('Your data', h('div', { class: 'stack' },
          h('p', { class: 'small muted' }, 'Download everything PetOS holds about your pets as a JSON file — useful as a backup or to share with your vet.'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: exportData }, '⬇ Export data (JSON)'),
            h('a', { class: 'btn btn-ghost', href: '#/privacy' }, '🔒 Privacy & consent')))),
        card('Session', h('div', { class: 'stack' },
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => { store.audit('Signed out'); store.logout(); } }, 'Sign out'),
            h('button', { class: 'btn btn-danger', onclick: confirmDelete }, mode === 'demo' ? 'Reset & leave demo' : 'Delete account')),
          mode !== 'cloud' ? h('p', { class: 'small muted' }, 'Signing out keeps this device’s data; sign back in with the same username to see it again.') : null)))));

  return () => { try { unsub?.(); } catch {} };
}
