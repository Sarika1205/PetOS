// PetOS — Pet Places Near You. Zero cost: Leaflet + OpenStreetMap tiles, Nominatim geocoding,
// Overpass API for listings, and Google's public keyless embed for a fallback search. No API keys.
import { store } from '../store.js';
import { h, card, pageHeader, toast } from '../ui.js';

const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const DEFAULT_CENTER = { lat: 13.0827, lng: 80.2707, label: 'Chennai' };
const RADII = [2, 5, 10, 20];

const CATS = [
  { id: 'vet', label: 'Vets & clinics', emoji: '🩺', filters: ['["amenity"="veterinary"]'] },
  { id: 'shop', label: 'Pet shops & food', emoji: '🛒', filters: ['["shop"="pet"]', '["shop"="pet_food"]'] },
  { id: 'groom', label: 'Grooming', emoji: '✂️', filters: ['["shop"="pet_grooming"]'] },
  { id: 'board', label: 'Boarding & daycare', emoji: '🏠', filters: ['["amenity"="animal_boarding"]'] },
  { id: 'shelter', label: 'Shelters & adoption', emoji: '❤️', filters: ['["amenity"="animal_shelter"]'] },
  { id: 'park', label: 'Dog parks', emoji: '🌳', filters: ['["leisure"="dog_park"]'] },
  { id: 'friendly', label: 'Pet-friendly', emoji: '🐾', filters: ['["pets"="yes"]', '["dog"="yes"]'] },
];
const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));

const GQUICK = ['vet near me', '24 hour emergency vet', 'pet shop', 'pet food store', 'pet groomer'];

// ---------- helpers ----------
let leafletPromise = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      document.head.append(h('link', { rel: 'stylesheet', href: LEAFLET_CSS, crossorigin: '' }));
    }
    let s = document.querySelector(`script[src="${LEAFLET_JS}"]`);
    if (!s) { s = h('script', { src: LEAFLET_JS, crossorigin: '' }); document.head.append(s); }
    s.addEventListener('load', () => resolve(window.L));
    s.addEventListener('error', () => { leafletPromise = null; reject(new Error('Could not load the map library')); });
  });
  return leafletPromise;
}

function distKm(a, b) {
  const R = 6371, toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function catOf(tags) {
  if (tags.amenity === 'veterinary') return 'vet';
  if (tags.shop === 'pet' || tags.shop === 'pet_food') return 'shop';
  if (tags.shop === 'pet_grooming') return 'groom';
  if (tags.amenity === 'animal_boarding') return 'board';
  if (tags.amenity === 'animal_shelter') return 'shelter';
  if (tags.leisure === 'dog_park') return 'park';
  return 'friendly';
}

function addressOf(t) {
  if (t['addr:full']) return t['addr:full'];
  const parts = [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:suburb'] || t['addr:neighbourhood'], t['addr:city'], t['addr:postcode']].filter(Boolean);
  return parts.join(', ');
}

const is247 = (oh) => !!oh && /24\s*\/\s*7|24x7|00:00\s*-\s*24:00/i.test(oh);
const cleanPhone = (p) => String(p || '').split(/[;,]/)[0].trim();
const safeUrl = (u) => { if (!u) return null; const s = /^https?:\/\//i.test(u) ? u : 'https://' + u; try { return new URL(s).href; } catch { return null; } };
const dirUrl = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
const gmapsUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.lat},${p.lng}`)}`;

function buildQuery(cats, center, km) {
  const r = Math.round(km * 1000);
  const lines = [];
  for (const id of cats) for (const f of CAT[id].filters) {
    lines.push(`node${f}(around:${r},${center.lat},${center.lng});`);
    lines.push(`way${f}(around:${r},${center.lat},${center.lng});`);
  }
  return `[out:json][timeout:25];(${lines.join('')});out center tags 300;`;
}

async function overpass(query, signal) {
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal });
      if (res.status === 429 || res.status === 504) { lastErr = new Error(res.status === 429 ? 'The free map data server is busy (rate limit).' : 'The map data server timed out.'); continue; }
      if (!res.ok) { lastErr = new Error(`Map data server error (${res.status}).`); continue; }
      return await res.json();
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      lastErr = new Error('Could not reach the map data server.');
    }
  }
  throw lastErr || new Error('Map data unavailable.');
}

// ---------- module ----------
export default function render(root, ctx) {
  root.classList.add('m-places');
  const st = store.state;
  if (!Array.isArray(st.favPlaces)) st.favPlaces = [];
  const pet = store.pet;

  const S = {
    center: { ...DEFAULT_CENTER },
    radius: 5,
    cats: new Set(['vet', 'shop']),
    places: [],
    only247: false,
    tab: 'osm',
  };
  let map = null, L = null, layer = null, centerMarker = null, radiusCircle = null, ctrl = null, disposed = false;
  const markers = new Map();

  // ---- header + emergency ----
  root.append(pageHeader('Pet Places Near You', 'Vets, pet shops, groomers, boarding, shelters and dog parks around you — free, no account or API key needed.'));

  const vetPhone = cleanPhone(pet?.vet?.phone);
  const emergency = h('section', { class: 'emergency pl-emergency' },
    h('div', { class: 'pl-em-text' },
      h('strong', {}, '🚨 Emergency? Call the nearest 24×7 vet'),
      h('div', { class: 'small' }, 'Breathing trouble, collapse, seizures, heavy bleeding, suspected poisoning or bloat cannot wait — call ahead and go now.')),
    h('div', { class: 'row' },
      vetPhone ? h('a', { class: 'btn btn-danger', href: `tel:${vetPhone}` }, `📞 Call ${pet.name}'s vet${pet.vet?.name ? ' (' + pet.vet.name + ')' : ''}`) : null,
      h('button', { class: 'btn', onclick: () => { S.only247 = true; S.cats.add('vet'); syncChips(); search(); } }, 'Show 24×7 vets near me'),
      h('button', { class: 'btn btn-ghost', onclick: () => { setTab('google'); gSearch('24 hour emergency vet'); } }, 'Search Google Maps')));
  root.append(emergency);

  // ---- tabs ----
  const tabOsm = h('button', { class: 'tab active', onclick: () => setTab('osm') }, '🗺 Map & list (OpenStreetMap)');
  const tabG = h('button', { class: 'tab', onclick: () => setTab('google') }, '🔎 Google Maps search');
  root.append(h('div', { class: 'tabs pl-tabs' }, tabOsm, tabG));

  // ---- location controls ----
  const locLabel = h('span', { class: 'pill' }, `📍 ${S.center.label}`);
  const qInput = h('input', { type: 'search', placeholder: 'Search a city or area, e.g. Anna Nagar, Chennai', 'aria-label': 'City or area' });
  const locForm = h('form', { class: 'pl-search', onsubmit: (e) => { e.preventDefault(); geocode(qInput.value); } },
    qInput, h('button', { class: 'btn', type: 'submit' }, 'Search area'));
  const geoBtn = h('button', { class: 'btn btn-primary', onclick: useMyLocation }, '📍 Use my location');
  const radiusSel = h('select', { 'aria-label': 'Radius', onchange: (e) => { S.radius = +e.target.value; search(); } },
    RADII.map((r) => h('option', { value: r, selected: r === S.radius }, `${r} km`)));

  const chipEls = CATS.map((c) => h('button', {
    class: 'chip', type: 'button', 'data-id': c.id,
    onclick: () => { S.cats.has(c.id) ? S.cats.delete(c.id) : S.cats.add(c.id); syncChips(); search(); },
  }, `${c.emoji} ${c.label}`));
  const only247Chip = h('button', { class: 'chip', type: 'button', onclick: () => { S.only247 = !S.only247; syncChips(); renderList(); } }, '🕐 Open 24×7 only');
  function syncChips() {
    chipEls.forEach((el) => el.classList.toggle('active', S.cats.has(el.dataset.id)));
    only247Chip.classList.toggle('active', S.only247);
  }
  syncChips();

  const status = h('div', { class: 'small muted pl-status', role: 'status' });
  const mapEl = h('div', { class: 'pl-map', 'aria-label': 'Map of pet places' });
  const listEl = h('ul', { class: 'list pl-list' });
  const countEl = h('span', { class: 'muted small' });
  const favEl = h('div', {});

  const osmPane = h('div', { class: 'stack pl-pane' },
    card(null, h('div', { class: 'stack' },
      h('div', { class: 'row pl-controls' }, geoBtn, locForm, h('label', { class: 'row pl-radius' }, 'Radius ', radiusSel), locLabel),
      h('p', { class: 'small muted' }, 'Location is used only in your browser to find nearby places; it is not saved or sent to PetOS servers. Searches go to OpenStreetMap services.'),
      h('div', { class: 'row pl-chips' }, chipEls, only247Chip),
      status)),
    h('div', { class: 'pl-layout' },
      h('div', { class: 'card pl-map-card' }, mapEl,
        h('p', { class: 'small muted pl-note' }, 'ℹ️ Listings come from OpenStreetMap community data and may be incomplete; call ahead.')),
      h('div', { class: 'card pl-list-card' },
        h('header', { class: 'card-head' }, h('h3', {}, 'Nearby'), countEl),
        listEl)),
    card('⭐ Favourites', favEl));

  // ---- Google embed pane ----
  const gArea = h('input', { type: 'text', placeholder: 'Area (defaults to current map area)', 'aria-label': 'Area' });
  const gWhat = h('input', { type: 'text', placeholder: 'What? e.g. vet, pet shop', value: 'vet' , 'aria-label': 'What to search' });
  const gFrame = h('iframe', { class: 'pl-gframe', title: 'Google Maps search', loading: 'lazy', referrerpolicy: 'no-referrer-when-downgrade', allowfullscreen: true });
  function gSearch(what) {
    if (what) gWhat.value = what;
    const area = gArea.value.trim() || S.center.label || `${S.center.lat},${S.center.lng}`;
    const q = `${gWhat.value.trim() || 'vet'} near ${area}`;
    gFrame.src = `https://maps.google.com/maps?q=${encodeURIComponent(q)}&output=embed`;
  }
  const googlePane = h('div', { class: 'stack pl-pane', hidden: true },
    card(null, h('div', { class: 'stack' },
      h('form', { class: 'row pl-search', onsubmit: (e) => { e.preventDefault(); gSearch(); } }, gWhat, gArea, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Search')),
      h('div', { class: 'row' }, GQUICK.map((q) => h('button', { class: 'chip', type: 'button', onclick: () => gSearch(q) }, q))),
      h('p', { class: 'small muted' }, 'This uses Google\'s public Maps embed (no API key). Results, ratings and opening hours come from Google; PetOS does not check them — call ahead.'))),
    h('div', { class: 'card pl-gwrap' }, gFrame));

  root.append(osmPane, googlePane);

  function setTab(t) {
    S.tab = t;
    tabOsm.classList.toggle('active', t === 'osm');
    tabG.classList.toggle('active', t === 'google');
    osmPane.hidden = t !== 'osm';
    googlePane.hidden = t !== 'google';
    if (t === 'google' && !gFrame.src) gSearch();
    if (t === 'osm' && map) setTimeout(() => map.invalidateSize(), 50);
  }

  // ---- favourites ----
  const isFav = (p) => st.favPlaces.some((f) => f.id === p.id);
  function toggleFav(p) {
    if (isFav(p)) st.favPlaces = st.favPlaces.filter((f) => f.id !== p.id);
    else st.favPlaces.unshift({ id: p.id, name: p.name, cat: p.cat, lat: p.lat, lng: p.lng, address: p.address, phone: p.phone, opening_hours: p.opening_hours, website: p.website, savedAt: new Date().toISOString() });
    store.save();
    toast(isFav(p) ? `Saved ${p.name} to favourites` : `Removed ${p.name} from favourites`);
    renderFavs(); renderList();
  }
  function renderFavs() {
    favEl.replaceChildren();
    if (!st.favPlaces.length) { favEl.append(h('p', { class: 'empty muted' }, 'No favourites yet. Tap ☆ on any place to save your vet, groomer or pet shop here.')); return; }
    favEl.append(h('ul', { class: 'list pl-list' }, st.favPlaces.map((p) => placeItem({ ...p, dist: distKm(S.center, p) }, true))));
  }

  // ---- list ----
  function placeItem(p, inFav = false) {
    const c = CAT[p.cat] || CAT.friendly;
    const phone = cleanPhone(p.phone);
    const web = safeUrl(p.website);
    return h('li', { class: 'pl-item', tabindex: 0, onclick: (e) => { if (e.target.closest('a,button')) return; focusPlace(p); }, onkeydown: (e) => { if (e.key === 'Enter' && !e.target.closest('a,button')) focusPlace(p); } },
      h('div', { class: 'spread' },
        h('div', {},
          h('div', { class: 'pl-name' }, `${c.emoji} ${p.name}`),
          h('div', { class: 'small muted' }, c.label, Number.isFinite(p.dist) ? ` · ${p.dist.toFixed(1)} km` : '', is247(p.opening_hours) ? ' · ' : '', is247(p.opening_hours) ? h('span', { class: 'pill pill-ok' }, '24×7') : null)),
        h('button', { class: 'btn btn-icon btn-ghost', title: isFav(p) ? 'Remove favourite' : 'Save favourite', 'aria-label': 'Toggle favourite', onclick: () => toggleFav(p) }, isFav(p) ? '★' : '☆')),
      p.address ? h('div', { class: 'small' }, '📍 ', p.address) : null,
      p.opening_hours ? h('div', { class: 'small' }, '🕐 ', p.opening_hours) : null,
      phone ? h('div', { class: 'small' }, '📞 ', phone) : null,
      h('div', { class: 'row pl-actions' },
        h('a', { class: 'btn btn-sm btn-primary', href: dirUrl(p), target: '_blank', rel: 'noopener' }, 'Directions'),
        h('a', { class: 'btn btn-sm', href: gmapsUrl(p), target: '_blank', rel: 'noopener' }, 'Open in Google Maps'),
        phone ? h('a', { class: 'btn btn-sm', href: `tel:${phone}` }, 'Call') : null,
        web ? h('a', { class: 'btn btn-sm btn-ghost', href: web, target: '_blank', rel: 'noopener' }, 'Website') : null),
      inFav ? h('div', { class: 'small muted' }, 'Saved favourite — details may have changed; call ahead.') : null);
  }

  function visiblePlaces() {
    return S.places.filter((p) => !S.only247 || is247(p.opening_hours));
  }

  function renderList() {
    listEl.replaceChildren();
    const vis = visiblePlaces();
    countEl.textContent = `${vis.length} place${vis.length === 1 ? '' : 's'}`;
    if (!vis.length) {
      listEl.append(h('li', { class: 'empty muted' },
        S.places.length && S.only247 ? 'No places here are tagged as open 24×7 in OpenStreetMap. Try a bigger radius, or the Google Maps search tab.' :
          'Nothing found yet. Try a bigger radius, more categories, another area — or the Google Maps search tab.'));
    } else listEl.append(vis.map((p) => placeItem(p)));
    renderMarkers(vis);
  }

  function popupHtml(p) {
    const c = CAT[p.cat] || CAT.friendly;
    const div = h('div', { class: 'pl-popup' },
      h('strong', {}, `${c.emoji} ${p.name}`), h('br'),
      h('span', { class: 'small' }, c.label, Number.isFinite(p.dist) ? ` · ${p.dist.toFixed(1)} km` : ''),
      p.address ? h('div', { class: 'small' }, p.address) : null,
      p.opening_hours ? h('div', { class: 'small' }, '🕐 ', p.opening_hours) : null,
      h('div', { class: 'small' },
        h('a', { href: dirUrl(p), target: '_blank', rel: 'noopener' }, 'Directions'), ' · ',
        cleanPhone(p.phone) ? h('a', { href: `tel:${cleanPhone(p.phone)}` }, 'Call') : null,
        cleanPhone(p.phone) ? ' · ' : null,
        h('a', { href: gmapsUrl(p), target: '_blank', rel: 'noopener' }, 'Google Maps')));
    return div;
  }

  function icon(cat) {
    const c = CAT[cat] || CAT.friendly;
    return L.divIcon({ className: 'pl-marker', html: `<span class="pl-pin pl-${c.id}"><i>${c.emoji}</i></span>`, iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30] });
  }

  function renderMarkers(vis) {
    if (!map) return;
    layer.clearLayers(); markers.clear();
    for (const p of vis) {
      const m = L.marker([p.lat, p.lng], { icon: icon(p.cat), title: p.name }).bindPopup(() => popupHtml(p));
      layer.addLayer(m); markers.set(p.id, m);
    }
  }

  function focusPlace(p) {
    if (S.tab !== 'osm') setTab('osm');
    if (!map) return;
    map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: 0.8 });
    let m = markers.get(p.id);
    if (!m) { m = L.marker([p.lat, p.lng], { icon: icon(p.cat), title: p.name }).bindPopup(() => popupHtml(p)); layer.addLayer(m); markers.set(p.id, m); }
    map.once('moveend', () => m.openPopup());
    mapEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function setCenter(lat, lng, label) {
    S.center = { lat, lng, label };
    locLabel.textContent = `📍 ${label}`;
    if (map) {
      map.setView([lat, lng], S.radius <= 2 ? 15 : S.radius <= 5 ? 14 : S.radius <= 10 ? 13 : 12);
      centerMarker.setLatLng([lat, lng]);
    }
  }

  // ---- location ----
  function useMyLocation() {
    if (!('geolocation' in navigator)) { toast('Location is not available in this browser — search an area instead.', 'warn'); return; }
    status.textContent = 'Asking your browser for your location… (used only to find places near you; not stored)';
    navigator.geolocation.getCurrentPosition(
      (pos) => { if (disposed) return; setCenter(pos.coords.latitude, pos.coords.longitude, 'My location'); search(); },
      (err) => { if (disposed) return; status.textContent = err.code === 1 ? 'Location permission denied — search a city or area instead.' : 'Could not get your location — search a city or area instead.'; },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
  }

  let lastGeo = 0;
  async function geocode(q) {
    q = (q || '').trim();
    if (!q) return;
    const now = Date.now();
    if (now - lastGeo < 1500) { toast('Please wait a moment between searches (free service limit).'); return; }
    lastGeo = now;
    status.textContent = `Finding “${q}”…`;
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('lookup failed');
      const data = await res.json();
      if (disposed) return;
      if (!data.length) { status.textContent = `Couldn't find “${q}”. Try adding the city, e.g. “Velachery, Chennai”.`; return; }
      const r = data[0];
      setCenter(+r.lat, +r.lon, r.display_name.split(',').slice(0, 2).join(','));
      search();
    } catch {
      if (!disposed) status.textContent = 'Area search is unavailable right now. Try again shortly or use “Use my location”.';
    }
  }

  // ---- search ----
  let searchTimer = null;
  function search() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 400); // debounce chip/radius changes
  }
  async function runSearch() {
    if (disposed) return;
    if (radiusCircle) radiusCircle.setLatLng([S.center.lat, S.center.lng]).setRadius(S.radius * 1000);
    if (!S.cats.size) { S.places = []; status.textContent = 'Pick at least one category.'; renderList(); return; }
    ctrl?.abort(); ctrl = new AbortController();
    status.textContent = `Searching OpenStreetMap within ${S.radius} km of ${S.center.label}…`;
    listEl.replaceChildren(h('li', { class: 'muted' }, 'Loading nearby places…'));
    try {
      const data = await overpass(buildQuery([...S.cats], S.center, S.radius), ctrl.signal);
      if (disposed) return;
      const seen = new Set();
      S.places = (data.elements || []).map((e) => {
        const t = e.tags || {};
        const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
        if (lat == null || lng == null) return null;
        const id = `${e.type}/${e.id}`;
        if (seen.has(id)) return null; seen.add(id);
        const cat = catOf(t);
        const name = t.name || t['name:en'] || `Unnamed ${CAT[cat].label.toLowerCase()}`;
        return { id, name, cat, lat, lng, dist: distKm(S.center, { lat, lng }), address: addressOf(t), phone: t.phone || t['contact:phone'] || '', opening_hours: t.opening_hours || '', website: t.website || t['contact:website'] || '' };
      }).filter(Boolean)
        .filter((p) => p.cat !== 'friendly' || S.cats.has('friendly'))
        .sort((a, b) => a.dist - b.dist);
      status.textContent = `Found ${S.places.length} place${S.places.length === 1 ? '' : 's'} within ${S.radius} km of ${S.center.label}. Data © OpenStreetMap contributors.`;
      renderList();
    } catch (e) {
      if (e.name === 'AbortError' || disposed) return;
      S.places = [];
      renderList();
      status.replaceChildren(
        h('span', {}, `⚠️ ${e.message} Free servers are shared — please wait 30–60 seconds and `),
        h('button', { class: 'btn btn-sm', onclick: () => runSearch() }, 'Retry'),
        h('span', {}, ' or use the '),
        h('button', { class: 'btn btn-sm btn-ghost', onclick: () => setTab('google') }, 'Google Maps search'), h('span', {}, ' tab.'));
    }
  }

  // ---- init map ----
  renderFavs();
  status.textContent = 'Loading map…';
  loadLeaflet().then((Lf) => {
    if (disposed) return;
    L = Lf;
    map = L.map(mapEl, { zoomControl: true }).setView([S.center.lat, S.center.lng], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    radiusCircle = L.circle([S.center.lat, S.center.lng], { radius: S.radius * 1000, color: '#888', weight: 1, fillOpacity: 0.04, interactive: false }).addTo(map);
    centerMarker = L.marker([S.center.lat, S.center.lng], { icon: L.divIcon({ className: 'pl-marker', html: '<span class="pl-pin pl-me"><i>📍</i></span>', iconSize: [34, 34], iconAnchor: [17, 34] }), title: 'Search centre', zIndexOffset: 1000 }).addTo(map);
    setTimeout(() => map && map.invalidateSize(), 100);
    runSearch();
  }).catch(() => {
    if (disposed) return;
    mapEl.replaceChildren(h('div', { class: 'empty muted pl-map-fail' }, 'The map could not load (offline or blocked). The list below and the Google Maps search tab still work.'));
    runSearch();
  });

  return () => {
    disposed = true;
    clearTimeout(searchTimer);
    ctrl?.abort();
    if (map) { map.remove(); map = null; }
  };
}
