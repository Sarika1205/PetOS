// PetOS — Nearby: vets, pet medicines, pet shops, grooming, boarding.
// 1. Asks for the user's location first (no default city — never shows another city's places).
// 2. Searches several sources at once and merges them:
//    • OpenStreetMap (Overpass) — free, always on
//    • Google Places — via our backend, when GOOGLE_MAPS_API_KEY is set (ratings, phones, open-now)
// 3. Results are strictly limited to a radius around the user and grow 5 → 10 → 20 → 35 km only if too few.
// 4. Sites without a public API (Justdial, Sulekha…) are offered as one-tap searches for the user's own town.
import { store } from '../store.js';
import { h, toast, modal } from '../ui.js';
import { API_BASE } from '../api.js';

const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const STEPS = [5, 10, 20, 35];
const ENOUGH = 6;
const LOC_KEY = 'petos.loc';

// OpenStreetMap filters use exact tags only (name-regex searches time out on the free servers).
const CATS = [
  { id: 'vet', label: 'Vets & clinics', emoji: '🩺', words: 'veterinary hospital',
    names: ['pet clinic', 'veterinary', 'animal hospital', 'vet clinic', 'pet hospital'],
    photon: [['amenity:veterinary', 'veterinary'], ['healthcare:veterinary', 'veterinary']],
    osm: ['["amenity"="veterinary"]', '["healthcare"="veterinary"]'] },
  { id: 'meds', label: 'Pet medicines', emoji: '💊', words: 'veterinary medical store',
    names: ['pet pharmacy', 'veterinary medical', 'vet medicals', 'pet medicals'],
    photon: [['amenity:pharmacy', 'veterinary'], ['amenity:pharmacy', 'pet'], ['shop:pet', 'pet'], ['amenity:veterinary', 'veterinary']],
    osm: ['["amenity"="pharmacy"]["name"~"vet|pet|animal",i]', '["shop"="pet"]', '["amenity"="veterinary"]'] },
  { id: 'shop', label: 'Pet shops & food', emoji: '🛒', words: 'pet shop',
    names: ['pet shop', 'pet store', 'pet food', 'aquarium'],
    photon: [['shop:pet', 'pet'], ['shop:pet_food', 'pet food']],
    osm: ['["shop"="pet"]', '["shop"="pet_food"]'] },
  { id: 'groom', label: 'Grooming', emoji: '✂️', words: 'pet grooming',
    names: ['pet grooming', 'pet salon', 'dog grooming', 'pet spa'],
    photon: [['shop:pet_grooming', 'grooming'], ['shop:pet', 'grooming']],
    osm: ['["shop"="pet_grooming"]', '["shop"="pet"]["service:grooming"]'] },
  { id: 'board', label: 'Boarding', emoji: '🏠', words: 'pet boarding',
    names: ['pet boarding', 'dog boarding', 'pet hostel', 'dog daycare'],
    photon: [['amenity:animal_boarding', 'boarding']],
    osm: ['["amenity"="animal_boarding"]'] },
];
const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));

// ---------- helpers ----------
let leafletPromise = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: LEAFLET_CSS, crossorigin: '' }));
    let s = document.querySelector(`script[src="${LEAFLET_JS}"]`);
    if (!s) { s = h('script', { src: LEAFLET_JS, crossorigin: '' }); document.head.append(s); }
    s.addEventListener('load', () => resolve(window.L));
    s.addEventListener('error', () => { leafletPromise = null; reject(new Error('map failed')); });
  });
  return leafletPromise;
}
function distKm(a, b) {
  const R = 6371, r = (d) => (d * Math.PI) / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const is247 = (oh) => !!oh && /24\s*\/\s*7|24x7|24 hours|00:00\s*-\s*24:00|open 24/i.test(oh);
const cleanPhone = (p) => String(p || '').split(/[;,]/)[0].trim();
const safeUrl = (u) => { if (!u) return null; try { return new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u).href; } catch { return null; } };
const dirUrl = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(the|dr|clinic|hospital|pet|pets|veterinary|vet|and|care|centre|center)\b/g, '').replace(/\s+/g, ' ').trim();
const fmtKm = (d) => (d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`);

function addressOf(t) {
  if (t['addr:full']) return t['addr:full'];
  return [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:suburb'] || t['addr:neighbourhood'], t['addr:city'], t['addr:postcode']].filter(Boolean).join(', ');
}

async function overpass(cat, c, km, signal) {
  const r = Math.round(km * 1000);
  const q = `[out:json][timeout:25];(${CAT[cat].osm.map((f) => `nwr${f}(around:${r},${c.lat},${c.lng});`).join('')});out center tags 200;`;
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : signal });
      if (!res.ok) { lastErr = new Error(`osm ${res.status}`); continue; }
      const data = await res.json();
      return (data.elements || []).map((e) => {
        const t = e.tags || {};
        const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
        if (lat == null || !t.name) return null; // unnamed entries aren't useful to call or visit
        return { id: `osm/${e.type}/${e.id}`, source: 'osm', name: t.name, lat, lng, address: addressOf(t),
          phone: cleanPhone(t.phone || t['contact:phone'] || t['contact:mobile']), hoursText: t.opening_hours || '',
          website: t.website || t['contact:website'] || '', rating: null, reviews: 0, openNow: null };
      }).filter(Boolean);
    } catch (e) { if (signal.aborted) throw e; lastErr = e; }
  }
  throw lastErr || new Error('osm unavailable');
}

// Photon (komoot) — fast OSM search with CORS; a reliable fallback when Overpass is overloaded.
async function photon(cat, c, km, signal) {
  const dLat = km / 111, dLng = km / (111 * Math.cos((c.lat * Math.PI) / 180));
  const bbox = [c.lng - dLng, c.lat - dLat, c.lng + dLng, c.lat + dLat].map((x) => x.toFixed(4)).join(',');
  const T = { N: 'node', W: 'way', R: 'relation' };
  const jobs = [...CAT[cat].photon, ...CAT[cat].names.map((q) => [null, q])];
  const nameRe = new RegExp(CAT[cat].names.map((n) => '\\b' + n.split(' ').join('\\b.*\\b') + '\\b').join('|') + (cat === 'vet' ? '|\\bveterinar' : ''), 'i');
  const settled = await Promise.allSettled(jobs.map(async ([tag, q]) => {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=50${tag ? `&osm_tag=${tag}` : ''}&bbox=${bbox}`, { signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : signal });
    if (!r.ok) throw new Error(`photon ${r.status}`);
    return ((await r.json()).features || []).map((f) => {
      const pr = f.properties || {};
      if (!pr.name) return null;
      if (!tag && (!nameRe.test(pr.name) || ['highway', 'place', 'boundary', 'landuse', 'leisure', 'natural', 'railway', 'waterway'].includes(pr.osm_key))) return null; // named like one, and a business
      if (cat === 'meds' && tag === 'amenity:pharmacy' && !/vet|pet|animal/i.test(pr.name)) return null;
      return { id: `osm/${T[pr.osm_type] || pr.osm_type}/${pr.osm_id}`, source: 'osm', name: pr.name, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0],
        address: [[pr.housenumber, pr.street].filter(Boolean).join(' '), pr.district || pr.locality, pr.city, pr.postcode].filter(Boolean).join(', '),
        phone: '', hoursText: '', website: '', rating: null, reviews: 0, openNow: null };
    }).filter(Boolean);
  }));
  if (signal.aborted) throw new DOMException('aborted', 'AbortError');
  const ok = settled.filter((r) => r.status === 'fulfilled');
  if (!ok.length) throw new Error('photon unavailable');
  return ok.flatMap((r) => r.value);
}

// Nominatim (OSM) — name search inside a box; 1 request/second per its usage policy.
async function nominatim(cat, c, km, signal) {
  const dLat = km / 111, dLng = km / (111 * Math.cos((c.lat * Math.PI) / 180));
  const box = [c.lng - dLng, c.lat + dLat, c.lng + dLng, c.lat - dLat].map((x) => x.toFixed(4)).join(',');
  const nameRe = new RegExp(CAT[cat].names.map((n) => '\\b' + n.split(' ').join('\\b.*\\b') + '\\b').join('|') + (cat === 'vet' ? '|\\bveterinar' : ''), 'i');
  const out = [];
  for (const q of [CAT[cat].words, ...CAT[cat].names.slice(0, 2)]) {
    if (out.length) await new Promise((r) => setTimeout(r, 1100));
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=40&bounded=1&viewbox=${box}&q=${encodeURIComponent(q)}`, { signal });
    if (!r.ok) continue;
    for (const x of await r.json()) {
      if (!x.name || !['amenity', 'shop', 'healthcare', 'office', 'craft', 'building'].includes(x.category)) continue;
      if (x.type !== 'veterinary' && !nameRe.test(x.name)) continue;
      const a = x.address || {};
      out.push({ id: `osm/${x.osm_type}/${x.osm_id}`, source: 'osm', name: x.name, lat: +x.lat, lng: +x.lon,
        address: [a.road, a.suburb || a.neighbourhood, a.city || a.town || a.village, a.postcode].filter(Boolean).join(', '),
        phone: '', hoursText: '', website: '', rating: null, reviews: 0, openNow: null });
    }
  }
  return out;
}

async function google(cat, c, km, signal) {
  if (!API_BASE) return null; // no backend configured → OpenStreetMap results only
  let r;
  try { r = await fetch(`${API_BASE}/api/places?cat=${cat}&lat=${c.lat.toFixed(4)}&lng=${c.lng.toFixed(4)}&km=${km}`, { signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : signal }); }
  catch (e) { if (signal.aborted) throw e; return null; } // backend asleep/unreachable → just skip Google
  if (r.status === 404) return null; // older backend without /api/places
  if (!r.ok) throw new Error(`google ${r.status}`);
  const d = await r.json();
  if (!d.configured) return null;
  return d.places;
}

// Merge the same business found in two sources (same-ish name within 200 m).
function merge(lists, center, km) {
  const out = [];
  for (const p of lists.flat()) {
    p.dist = distKm(center, p);
    if (p.dist > km) continue;
    const n = norm(p.name);
    const twin = out.find((o) => o.id === p.id || distKm(o, p) < 0.2 && (norm(o.name) === n || (n && norm(o.name).includes(n)) || (norm(o.name) && n.includes(norm(o.name)))));
    if (!twin) { out.push({ ...p, sources: [p.source] }); continue; }
    if (!twin.sources.includes(p.source)) twin.sources.push(p.source);
    for (const k of ['phone', 'address', 'website', 'hoursText', 'mapsUrl']) if (!twin[k] && p[k]) twin[k] = p[k];
    if (p.rating != null) { twin.rating = p.rating; twin.reviews = p.reviews; }
    if (p.openNow != null) twin.openNow = p.openNow;
    if (p.hours?.length) twin.hours = p.hours;
  }
  return out;
}

// "Best" = well-reviewed AND close. Unrated places rank by distance after rated ones.
const score = (p) => (p.rating ? p.rating * Math.log10((p.reviews || 0) + 10) : 0) / (1 + p.dist / 6);
const open247 = (p) => is247(p.hoursText) || ((p.hours || []).length > 0 && p.hours.every((d) => /24 hours/i.test(d)));

// ---------- module ----------
export default function render(root) {
  const st = store.state;
  if (!Array.isArray(st.favPlaces)) st.favPlaces = [];
  if (!Array.isArray(st.myPlaces)) st.myPlaces = [];
  const pet = store.pet;
  const emergencyMode = /emergency=1/.test(location.hash);

  const S = { center: null, cat: 'vet', km: STEPS[0], places: [], sort: emergencyMode ? 'open' : 'near', googleOn: null };
  let map = null, L = null, layer = null, meMarker = null, circle = null, ctrl = null, disposed = false;

  // ---- top: emergency strip ----
  const vetPhone = cleanPhone(pet?.vet?.phone);
  if (emergencyMode) {
    root.append(h('section', { class: 'emergency nb-em' },
      h('div', {}, h('strong', {}, '🚨 Emergency: call a vet now and go.'),
        h('div', { class: 'small' }, 'Trouble breathing, collapse, seizures, heavy bleeding, poisoning, swollen belly, can\'t pee — do not wait. Call ahead so they are ready.')),
      h('div', { class: 'row' },
        vetPhone ? h('a', { class: 'btn btn-danger', href: `tel:${vetPhone}` }, `📞 Call ${pet.vet?.name || 'my vet'}`) : null)));
  }

  root.append(h('h1', {}, emergencyMode ? 'Nearest vets' : 'Nearby'));

  // ---- location bar ----
  const locText = h('b', {}, 'Location not set');
  const areaInput = h('input', { type: 'search', placeholder: 'Type your area, e.g. Mathigiri, Hosur', 'aria-label': 'Your area' });
  const locBar = h('div', { class: 'nb-loc card' },
    h('div', { class: 'nb-loc-now' }, '📍 ', locText),
    h('div', { class: 'nb-loc-actions' },
      h('button', { class: 'btn btn-primary', onclick: useMyLocation }, 'Use my location'),
      h('form', { class: 'nb-area', onsubmit: (e) => { e.preventDefault(); geocode(areaInput.value); } }, areaInput, h('button', { class: 'btn', type: 'submit' }, 'Go'))));
  root.append(locBar);

  // ---- category chips ----
  const chips = CATS.map((c) => h('button', { class: 'chip nb-chip', type: 'button', 'data-id': c.id, onclick: () => { S.cat = c.id; syncChips(); search(); } }, `${c.emoji} ${c.label}`));
  const syncChips = () => chips.forEach((el) => el.classList.toggle('active', el.dataset.id === S.cat));
  if (emergencyMode) S.cat = 'vet';
  syncChips();
  root.append(h('div', { class: 'nb-chips' }, chips));

  // ---- results ----
  const status = h('div', { class: 'nb-status small muted', role: 'status' });
  const sortSel = h('select', { class: 'nb-sort', 'aria-label': 'Sort', onchange: (e) => { S.sort = e.target.value; renderList(); } },
    [['near', 'Nearest first'], ['best', 'Best rated nearby'], ['open', 'Open now / 24×7 first']].map(([v, t]) => h('option', { value: v, selected: v === S.sort }, t)));
  const listEl = h('ul', { class: 'nb-list' });
  const mapEl = h('div', { class: 'nb-map', 'aria-label': 'Map' });
  const favEl = h('div', {});

  root.append(
    h('div', { class: 'nb-layout' },
      h('div', { class: 'nb-col-list' }, h('div', { class: 'spread nb-head' }, status, h('div', { class: 'row' }, sortSel, h('button', { class: 'btn btn-sm', onclick: () => addPlace() }, '+ Add a place'))), listEl),
      h('div', { class: 'nb-col-map' }, h('div', { class: 'card nb-map-card' }, mapEl))),
    h('details', { class: 'card nb-favs' }, h('summary', {}, '⭐ Saved places'), favEl),
    h('p', { class: 'small muted' }, 'Your location stays in this browser. Details can change — call before you go. Data: © OpenStreetMap contributors and Google (when enabled).'));

  // ---- favourites ----
  const isFav = (p) => st.favPlaces.some((f) => f.id === p.id);
  function toggleFav(p) {
    if (isFav(p)) st.favPlaces = st.favPlaces.filter((f) => f.id !== p.id);
    else st.favPlaces.unshift({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, address: p.address, phone: p.phone, hoursText: p.hoursText, website: p.website, rating: p.rating, reviews: p.reviews, sources: p.sources, savedAt: new Date().toISOString() });
    store.save(); toast(isFav(p) ? `Saved ${p.name}` : `Removed ${p.name}`);
    renderFavs(); renderList();
  }
  function renderFavs() {
    favEl.replaceChildren(st.favPlaces.length
      ? h('ul', { class: 'nb-list' }, st.favPlaces.map((p) => item({ ...p, dist: S.center ? distKm(S.center, p) : NaN })))
      : h('p', { class: 'muted' }, 'Tap ☆ on a place to save your vet or pet shop here.'));
  }

  // ---- list ----
  function sorted() {
    const arr = [...S.places];
    if (S.sort === 'best') arr.sort((a, b) => score(b) - score(a) || a.dist - b.dist);
    else if (S.sort === 'open') arr.sort((a, b) => (+(b.openNow === true || open247(b)) - +(a.openNow === true || open247(a))) || a.dist - b.dist);
    else arr.sort((a, b) => a.dist - b.dist);
    return arr;
  }
  function item(p) {
    const phone = cleanPhone(p.phone);
    const web = safeUrl(p.website);
    const badges = [
      open247(p) ? h('span', { class: 'pill pill-ok' }, '24×7') : p.openNow === true ? h('span', { class: 'pill pill-ok' }, 'Open now') : p.openNow === false ? h('span', { class: 'pill' }, 'Closed now') : null,
      p.sources?.includes('you') ? h('span', { class: 'pill' }, 'Added by you') : null,
      p.rating ? h('span', { class: 'nb-rating' }, `★ ${p.rating.toFixed(1)}`, h('small', {}, ` (${p.reviews})`)) : null,
    ];
    return h('li', { class: 'nb-item' },
      h('div', { class: 'spread' },
        h('button', { class: 'nb-name', onclick: () => focus(p) }, p.name),
        h('button', { class: 'btn-icon', title: 'Save', 'aria-label': isFav(p) ? 'Remove from saved' : 'Save', onclick: () => toggleFav(p) }, isFav(p) ? '★' : '☆')),
      h('div', { class: 'nb-meta small' }, Number.isFinite(p.dist) ? h('b', {}, fmtKm(p.dist)) : null, ...badges),
      p.address ? h('div', { class: 'small muted' }, p.address) : null,
      h('div', { class: 'nb-actions' },
        phone ? h('a', { class: 'btn btn-sm btn-primary', href: `tel:${phone}` }, '📞 Call') : null,
        h('a', { class: 'btn btn-sm', href: dirUrl(p), target: '_blank', rel: 'noopener' }, '🧭 Directions'),
        p.mapsUrl ? h('a', { class: 'btn btn-sm btn-ghost', href: p.mapsUrl, target: '_blank', rel: 'noopener' }, 'Reviews') : null,
        web ? h('a', { class: 'btn btn-sm btn-ghost', href: web, target: '_blank', rel: 'noopener' }, 'Website') : null));
  }
  function renderList() {
    const arr = sorted();
    listEl.replaceChildren(...(arr.length ? arr.map(item) : [h('li', { class: 'nb-empty muted' }, S.center ? 'Nothing found nearby yet. Know one? Tap “+ Add a place”.' : '')]));
    renderMarkers(arr);
  }

  // ---- places the user adds (shops that aren't on any map yet) ----
  function addPlace() {
    if (!S.center) return toast('Set your location first', 'warn');
    const name = h('input', { placeholder: 'Name, e.g. Sri Pet Medicals' }), phone = h('input', { type: 'tel', placeholder: 'Phone (optional)' }), addr = h('input', { placeholder: 'Address / landmark (optional)' });
    const catSel = h('select', {}, CATS.map((c) => h('option', { value: c.id, selected: c.id === S.cat }, `${c.emoji} ${c.label}`)));
    const at = { ...(map ? map.getCenter() : { lat: S.center.lat, lng: S.center.lng }) };
    modal('Add a place you know', h('div', { class: 'stack' }, name, catSel, phone, addr,
      h('p', { class: 'small muted' }, map ? 'It will be pinned at the centre of the map — drag the map to the right spot first.' : 'Pinned at your location.')),
    [{ label: 'Add', primary: true, onClick: () => {
      if (!name.value.trim()) return toast('Add a name');
      st.myPlaces.push({ id: 'my/' + Date.now().toString(36), source: 'you', cat: catSel.value, name: name.value.trim(), phone: phone.value.trim(), address: addr.value.trim(), lat: at.lat, lng: at.lng, rating: null, reviews: 0, openNow: null });
      store.save(); toast('Added to your map', 'ok'); search();
    } }]);
  }

  // ---- map ----
  function renderMarkers(arr) {
    if (!map || !S.center) return;
    layer.clearLayers();
    for (const p of arr) {
      const m = L.marker([p.lat, p.lng], { title: p.name, icon: L.divIcon({ className: 'pl-marker', html: `<span class="pl-pin"><i>${CAT[S.cat].emoji}</i></span>`, iconSize: [34, 34], iconAnchor: [17, 34] }) });
      m.bindPopup(() => { const d = h('div', {}, h('b', {}, p.name), h('br'), fmtKm(p.dist), ' · ', h('a', { href: dirUrl(p), target: '_blank', rel: 'noopener' }, 'Directions')); return d; });
      p._m = m; layer.addLayer(m);
    }
  }
  function focus(p) {
    if (!map) { window.open(dirUrl(p), '_blank', 'noopener'); return; }
    map.flyTo([p.lat, p.lng], 16, { duration: 0.6 });
    p._m?.openPopup();
    if (innerWidth < 900) mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function initMap() {
    loadLeaflet().then((Lf) => {
      if (disposed || map) return;
      L = Lf;
      map = L.map(mapEl).setView([S.center.lat, S.center.lng], 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
      layer = L.layerGroup().addTo(map);
      circle = L.circle([S.center.lat, S.center.lng], { radius: S.km * 1000, color: '#1F6F6B', weight: 1, fillOpacity: 0.04, interactive: false }).addTo(map);
      meMarker = L.marker([S.center.lat, S.center.lng], { zIndexOffset: 1000, icon: L.divIcon({ className: 'pl-marker', html: '<span class="pl-pin pl-me"><i>📍</i></span>', iconSize: [34, 34], iconAnchor: [17, 34] }) }).addTo(map);
      renderMarkers(sorted());
      setTimeout(() => map?.invalidateSize(), 100);
    }).catch(() => { mapEl.replaceChildren(h('div', { class: 'muted nb-map-fail' }, 'Map unavailable — the list still works.')); });
  }
  function moveMap() {
    if (!map) return initMap();
    map.setView([S.center.lat, S.center.lng], S.km <= 5 ? 14 : S.km <= 10 ? 13 : S.km <= 20 ? 12 : 11);
    meMarker.setLatLng([S.center.lat, S.center.lng]);
    circle.setLatLng([S.center.lat, S.center.lng]).setRadius(S.km * 1000);
  }

  // ---- location ----
  async function setCenter(lat, lng, label) {
    S.center = { lat, lng, label, town: '' };
    locText.textContent = label || `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
    locBar.classList.add('set');
    moveMap();
    search();
    // Name the town (used for the Justdial/Sulekha links and the label).
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=14&lat=${lat}&lon=${lng}`, { headers: { Accept: 'application/json' } });
      const a = (await r.json()).address || {};
      const town = a.city || a.town || a.village || a.suburb || a.county || a.state_district || '';
      const area = a.suburb || a.neighbourhood || a.quarter || '';
      if (disposed || S.center.lat !== lat) return;
      S.center.town = town;
      locText.textContent = [area, town].filter((x, i, arr) => x && arr.indexOf(x) === i).join(', ') || locText.textContent;
      sessionStorage.setItem(LOC_KEY, JSON.stringify({ ...S.center, t: Date.now() }));
    } catch {}
  }
  function useMyLocation() {
    if (!('geolocation' in navigator)) { status.textContent = 'Location isn\'t available in this browser. Type your area above.'; return; }
    status.textContent = 'Getting your location… (allow it in the browser prompt)';
    navigator.geolocation.getCurrentPosition(
      (pos) => { if (!disposed) setCenter(pos.coords.latitude, pos.coords.longitude, 'My location'); },
      (err) => { if (disposed) return; status.textContent = err.code === 1 ? 'Location is blocked. Allow it from the 🔒 icon in the address bar, or type your area above.' : 'Couldn\'t get your location. Type your area above.'; areaInput.focus(); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  }
  async function geocode(q) {
    q = (q || '').trim(); if (!q) return;
    status.textContent = `Finding “${q}”…`;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
      let d = await r.json();
      if (!d.length) d = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`)).json();
      if (disposed) return;
      if (!d.length) { status.textContent = `Couldn't find “${q}”. Add the town, e.g. “Mathigiri, Hosur”.`; return; }
      setCenter(+d[0].lat, +d[0].lon, d[0].display_name.split(',').slice(0, 2).join(','));
    } catch { status.textContent = 'Area search is unavailable right now. Try “Use my location”.'; }
  }

  // ---- search: all sources in parallel at the max radius, then show the smallest radius with enough results ----
  async function search() {
    if (!S.center) return;
    ctrl?.abort(); ctrl = new AbortController();
    const sig = ctrl.signal;
    const c = S.center, cat = S.cat, max = STEPS[STEPS.length - 1];
    listEl.replaceChildren(h('li', { class: 'nb-empty muted' }, 'Searching nearby… (free map servers can take ~15 s)'));
    status.textContent = 'Searching…';
    // Show results as soon as ANY source answers; refine as the slower ones finish.
    const res = { osm: null, pho: null, nom: null, goo: null };
    const update = (done) => {
      if (sig.aborted || disposed) return;
      if (res.goo?.status === 'fulfilled') S.googleOn = res.goo.value !== null;
      const all = merge([...Object.values(res).filter((r) => r?.status === 'fulfilled' && r.value).map((r) => r.value), st.myPlaces.filter((x) => x.cat === cat)], c, max);
      S.km = STEPS.find((km) => all.filter((p) => p.dist <= km).length >= ENOUGH) || max;
      S.places = all.filter((p) => p.dist <= S.km);
      if (!S.places.length && !done) return; // keep the "Searching…" message until something arrives
      const failed = done ? [res.osm.status === 'rejected' && res.pho.status === 'rejected' && res.nom.status === 'rejected' && 'OpenStreetMap', res.goo.status === 'rejected' && 'Google'].filter(Boolean) : [];
      status.replaceChildren(`${S.places.length} within ${S.km} km`, done ? '' : ' · still searching…', failed.length ? ` · ${failed.join(' & ')} busy — ` : '',
        failed.length ? h('button', { class: 'btn btn-sm btn-ghost', onclick: search }, 'Retry') : '');
      moveMap();
      renderList();
    };
    const track = (k, pr) => pr.then((v) => ({ status: 'fulfilled', value: v }), (e) => ({ status: 'rejected', reason: e })).then((r) => { res[k] = r; update(false); });
    await Promise.all([track('osm', overpass(cat, c, max, sig)), track('pho', photon(cat, c, max, sig)), track('nom', nominatim(cat, c, max, sig)), track('goo', google(cat, c, max, sig))]);
    if (sig.aborted || disposed) return;
    update(true);
  }

  // ---- start: ask for location first ----
  renderFavs();
  try {
    const saved = JSON.parse(sessionStorage.getItem(LOC_KEY) || 'null');
    if (saved && Date.now() - saved.t < 30 * 60e3) {
      S.center = saved; locText.textContent = saved.label === 'My location' && saved.town ? saved.town : saved.label; locBar.classList.add('set');
      initMap(); search();
    } else useMyLocation();
  } catch { useMyLocation(); }

  return () => { disposed = true; ctrl?.abort(); if (map) { map.remove(); map = null; } };
}
