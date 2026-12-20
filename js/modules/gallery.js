// Gallery — photo memories from puppy/kitten days to now. Photos stay on this device (IndexedDB), resized to save space.
import { store } from '../store.js';
import { h, toast, modal } from '../ui.js';

const DB = 'petos-gallery', ST = 'photos';
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' }).createIndex('pet', 'petId');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(ST, mode); const out = fn(t.objectStore(ST)); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); });
}
async function listPhotos(petId) {
  const d = await db();
  return new Promise((res, rej) => { const q = d.transaction(ST).objectStore(ST).index('pet').getAll(petId); q.onsuccess = () => res(q.result.sort((a, b) => b.date.localeCompare(a.date))); q.onerror = () => rej(q.error); });
}
export async function latestPhoto(petId) {
  const all = await listPhotos(petId);
  if (!all.length) return null;
  return { ...all[0], url: URL.createObjectURL(all[0].blob) };
}
async function resize(file, max = 1600) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * s), height: Math.round(img.height * s) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
}
function ageAt(pet, date) {
  if (!pet.dob) return '';
  const m = (new Date(date) - new Date(pet.dob)) / (30.44 * 864e5);
  if (m < 0) return '';
  if (m < 1) return `${Math.max(1, Math.round(m * 4.35))} wk old`;
  if (m < 24) return `${Math.floor(m)} mo old`;
  return `${Math.floor(m / 12)} yr old`;
}
const iso = (t) => new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

export default function render(root) {
  const pet = store.pet;
  const urls = [];
  const grid = h('div', { class: 'gal' });
  const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async () => {
    const files = [...input.files]; input.value = '';
    for (const f of files) {
      try { const blob = await resize(f); await tx('readwrite', (s) => s.put({ id: 'ph' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), petId: pet.id, date: iso(f.lastModified || Date.now()), caption: '', blob })); }
      catch { toast(`Couldn't add ${f.name}`, 'warn'); }
    }
    toast(`${files.length} photo${files.length > 1 ? 's' : ''} added`, 'ok'); draw();
  } });

  function open(ph, url) {
    const cap = h('input', { value: ph.caption, placeholder: 'Add a caption — “First day home”' });
    const date = h('input', { type: 'date', value: ph.date });
    modal(ageAt(pet, ph.date) || 'Memory', h('div', { class: 'stack' }, h('img', { src: url, class: 'gal-big', alt: '' }), cap, date), [
      { label: '🗑', onClick: async () => { await tx('readwrite', (s) => s.delete(ph.id)); draw(); } },
      { label: 'Set as profile photo', onClick: async () => {
        const r = new FileReader(); r.onload = () => { store.updatePet(pet.id, { photo: r.result }); toast('Profile photo updated', 'ok'); };
        r.readAsDataURL(await resize(ph.blob, 256));
      } },
      { label: 'Save', primary: true, onClick: async () => { await tx('readwrite', (s) => s.put({ ...ph, caption: cap.value.trim(), date: date.value || ph.date })); draw(); } },
    ]);
  }

  async function draw() {
    urls.splice(0).forEach(URL.revokeObjectURL);
    let photos = [];
    try { photos = await listPhotos(pet.id); } catch { grid.replaceChildren(h('p', { class: 'muted' }, 'Photos can’t be stored in this browser (private mode?).')); return; }
    if (!photos.length) { grid.replaceChildren(h('button', { class: 'gal-empty', onclick: () => input.click() }, h('span', {}, '📸'), h('b', {}, `Start ${pet.name}'s memory book`), h('span', { class: 'small muted' }, 'Add old photos too — from the very first day.'))); return; }
    const groups = {};
    photos.forEach((ph) => { (groups[ph.date.slice(0, 4)] ||= []).push(ph); });
    grid.replaceChildren(...Object.keys(groups).sort().reverse().map((y) => h('section', {},
      h('h3', { class: 'gal-year' }, y, h('span', { class: 'small muted' }, ` · ${ageAt(pet, groups[y][0].date)}`)),
      h('div', { class: 'gal-grid' }, groups[y].map((ph) => {
        const url = URL.createObjectURL(ph.blob); urls.push(url);
        return h('button', { class: 'gal-item', onclick: () => open(ph, url) }, h('img', { src: url, alt: ph.caption || '', loading: 'lazy' }),
          h('span', { class: 'gal-cap' }, ph.caption || ageAt(pet, ph.date) || ph.date));
      })))));
  }

  root.append(h('div', { class: 'page-head' }, h('h1', {}, `${pet.name}'s memories`), h('button', { class: 'btn btn-primary', onclick: () => input.click() }, '+ Add photos')), input, grid);
  draw();
  return () => urls.forEach(URL.revokeObjectURL);
}
