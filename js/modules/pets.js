// PetOS — My Pets: list, add, edit, remove pets for this account.
import { ageOf, SPECIES } from '../store.js';
import { h, pageHeader, modal, toast } from '../ui.js';

const SPECIES_LIST = [['dog', 'Dog'], ['cat', 'Cat'], ['bird', 'Bird'], ['rabbit', 'Rabbit'], ['fish', 'Fish'], ['other', 'Other']];
const COLORS = ['#3AA597', '#E07A5F', '#81B29A', '#F2CC8F', '#6D8BD6', '#B07CC6', '#3D405B'];
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => { try { return new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return d; } };
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

function nextVaccine(p) {
  const v = (p.vaccines || []).filter((x) => x.due).sort((a, b) => a.due.localeCompare(b.due));
  if (!v.length) return null;
  const t = today();
  const overdue = v.filter((x) => x.due < t);
  const upcoming = v.find((x) => x.due >= t);
  // An overdue vaccine is only "overdue" if no later dose of the same name was given.
  const realOverdue = overdue.find((o) => !(p.vaccines || []).some((x) => x.name === o.name && x.date && x.date >= o.due));
  const pick = realOverdue || upcoming;
  if (!pick) return null;
  const days = Math.round((new Date(pick.due) - new Date(t)) / 864e5);
  return { ...pick, days, overdue: days < 0 };
}
const activeMeds = (p) => (p.medications || []).filter((m) => m.active !== false && (!m.endDate || m.endDate >= today())).length;

function resizeImage(file, max = 512, quality = 0.8) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Please choose an image file.'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
    img.src = url;
  });
}

function avatar(p, size = 64) {
  return h('div', { class: 'pets-ava', style: `width:${size}px;height:${size}px;--pet:${p.color || '#3AA597'};font-size:${Math.round(size * 0.5)}px` },
    p.photo ? h('img', { src: p.photo, alt: `Photo of ${p.name}` }) : h('span', { 'aria-hidden': 'true' }, p.avatar || SPECIES[p.species]?.avatar || '🐾'));
}

export default function render(root, { store, navigate }) {
  root.classList.add('m-pets');

  function openForm(pet = null) {
    const isNew = !pet;
    const d = pet || { species: 'dog', vet: {}, conditions: [], allergies: [] };
    let species = d.species || 'dog';
    let photo = d.photo || null;
    let color = d.color || COLORS[store.state.pets.length % COLORS.length];
    let uid = 0;
    const inp = (label, name, value, attrs = {}) => {
      const id = `pf-${name}-${++uid}`;
      const el = attrs.tag === 'textarea'
        ? h('textarea', { id, name, rows: 3, placeholder: attrs.placeholder || '' }, value || '')
        : attrs.tag === 'select'
          ? h('select', { id, name }, attrs.options.map(([v, l]) => h('option', { value: v, selected: v === (value || '') }, l)))
          : h('input', { id, name, type: attrs.type || 'text', value: value ?? '', placeholder: attrs.placeholder || '', min: attrs.min, max: attrs.max, step: attrs.step, inputmode: attrs.inputmode });
      return { el, wrap: h('div', { class: `pets-field ${attrs.wide ? 'wide' : ''}` }, h('label', { for: id }, label, attrs.req ? h('span', { class: 'pets-req', 'aria-hidden': 'true' }, ' *') : null), el, attrs.hint ? h('small', { class: 'muted' }, attrs.hint) : null) };
    };
    const fName = inp('Name', 'name', d.name, { req: true, placeholder: 'e.g. Bruno' });
    const nameErr = h('div', { class: 'pets-err', 'aria-live': 'polite' });
    fName.wrap.append(nameErr);

    const chips = h('div', { class: 'row pets-species', role: 'radiogroup', 'aria-label': 'Species' });
    const paintChips = () => chips.replaceChildren(...SPECIES_LIST.map(([v, l]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(species === v), class: `chip ${species === v ? 'active' : ''}`,
      onclick: () => { species = v; paintChips(); paintPreview(); },
    }, h('span', { 'aria-hidden': 'true' }, SPECIES[v].avatar), l)));
    paintChips();

    const fBreed = inp('Breed', 'breed', d.breed, { placeholder: 'e.g. Indie, Labrador, Persian' });
    const fSex = inp('Sex', 'sex', d.sex, { tag: 'select', options: [['', 'Not specified'], ['Male', 'Male'], ['Male (neutered)', 'Male (neutered)'], ['Female', 'Female'], ['Female (spayed)', 'Female (spayed)'], ['Unknown', 'Unknown']] });
    const fDob = inp('Date of birth', 'dob', d.dob, { type: 'date', max: today(), hint: 'Approximate is fine.' });
    const fW = inp('Weight (kg)', 'weightKg', d.weightKg ?? '', { type: 'number', min: 0, step: 0.01, inputmode: 'decimal' });
    const fCol = inp('Colour / markings', 'markings', d.markings || '', { placeholder: 'e.g. Fawn with white chest' });
    const fChip = inp('Microchip number', 'microchip', d.microchip, { placeholder: 'If known' });
    const fDiet = inp('Diet', 'diet', d.diet, { tag: 'textarea', wide: true, placeholder: 'What and how often they eat' });
    const fCond = inp('Known conditions', 'conditions', (d.conditions || []).join(', '), { wide: true, placeholder: 'Comma separated, as told by your vet', hint: 'Only conditions diagnosed by a vet — PetOS will label them as owner-reported.' });
    const fAll = inp('Allergies', 'allergies', (d.allergies || []).join(', '), { wide: true, placeholder: 'Comma separated' });
    const fVN = inp('Vet name', 'vetName', d.vet?.name);
    const fVC = inp('Clinic', 'vetClinic', d.vet?.clinic);
    const fVP = inp('Vet phone', 'vetPhone', d.vet?.phone, { type: 'tel', placeholder: '+91 …', inputmode: 'tel' });
    const fNotes = inp('Notes', 'notes', d.notes, { tag: 'textarea', wide: true, placeholder: 'Personality, routines, anything useful' });

    const preview = h('div', { class: 'pets-photo-prev' });
    const photoErr = h('div', { class: 'pets-err', 'aria-live': 'polite' });
    const paintPreview = () => preview.replaceChildren(avatar({ photo, species, avatar: SPECIES[species].avatar, color, name: fName.el.value || 'pet' }, 84));
    const fileIn = h('input', { type: 'file', accept: 'image/*', class: 'pets-file', id: 'pf-photo', onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { photo = await resizeImage(f); photoErr.textContent = ''; paintPreview(); store.audit?.('Pet photo uploaded'); } catch (err) { photoErr.textContent = err.message; }
    } });
    const colorRow = h('div', { class: 'row pets-colors', 'aria-label': 'Card colour' }, COLORS.map((c) => h('button', {
      type: 'button', class: 'pets-swatch', style: { background: c }, 'aria-label': `Colour ${c}`,
      onclick: (e) => { color = c; colorRow.querySelectorAll('.pets-swatch').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); paintPreview(); },
    })));
    colorRow.querySelectorAll('.pets-swatch')[Math.max(0, COLORS.indexOf(color))]?.classList.add('on');
    paintPreview();

    const photoBlock = h('div', { class: 'pets-photo' }, preview,
      h('div', { class: 'stack' },
        h('label', { for: 'pf-photo', class: 'btn btn-sm' }, photo ? 'Change photo' : 'Upload photo'), fileIn,
        photo ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { photo = null; paintPreview(); } }, 'Remove photo') : null,
        h('small', { class: 'muted' }, 'Resized on your device to 512px. Stored with your account.'), photoErr, colorRow));

    let close;
    const form = h('form', { class: 'pets-form', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      const name = fName.el.value.trim();
      if (!name) { nameErr.textContent = 'Please give your pet a name.'; fName.el.focus(); return; }
      const w = fW.el.value === '' ? null : Math.max(0, +fW.el.value);
      const data = {
        name, species, breed: fBreed.el.value.trim(), sex: fSex.el.value, dob: fDob.el.value, weightKg: w,
        markings: fCol.el.value.trim(), microchip: fChip.el.value.trim(), photo, color,
        diet: fDiet.el.value.trim(), conditions: list(fCond.el.value), allergies: list(fAll.el.value),
        vet: { name: fVN.el.value.trim(), clinic: fVC.el.value.trim(), phone: fVP.el.value.trim() },
        notes: fNotes.el.value.trim(), avatar: SPECIES[species].avatar,
      };
      try {
        if (isNew) {
          const p = store.addPet(data);
          toast(`${p.name} added 🐾`, 'ok');
        } else {
          if (data.species !== pet.species && pet.baselineSource === 'species-reference') data.baseline = { ...SPECIES[species].base, ...(w ? { weightKg: w } : {}) };
          store.updatePet(pet.id, data);
          store.audit?.(`Pet updated: ${name}`);
          toast('Saved', 'ok');
        }
      } catch (err) {
        toast(/quota|storage/i.test(String(err)) ? 'Storage is full — try a smaller photo.' : 'Could not save.', 'warn'); return;
      }
      close(); paint();
    } },
      h('div', { class: 'pets-grid-form' },
        h('div', { class: 'pets-field wide' }, h('span', { class: 'pets-label' }, 'Photo'), photoBlock),
        fName.wrap,
        h('div', { class: 'pets-field wide' }, h('span', { class: 'pets-label', id: 'pf-sp' }, 'Species', h('span', { class: 'pets-req' }, ' *')), chips),
        fBreed.wrap, fDob.wrap, fW.wrap,
        h('details', { class: 'pets-more wide' }, h('summary', {}, 'More details (optional — add later)'),
          h('div', { class: 'pets-grid-form' }, fSex.wrap, fCol.wrap, fChip.wrap, fDiet.wrap, fCond.wrap, fAll.wrap,
            h('h4', { class: 'pets-sub wide' }, 'Your vet'), fVN.wrap, fVC.wrap, fVP.wrap, fNotes.wrap))),
      h('p', { class: 'small muted' }, 'Tip: upload a vaccination card in Health — PetOS fills the details for you.'),
      h('div', { class: 'modal-foot' },
        h('button', { type: 'button', class: 'btn', onclick: () => close() }, 'Cancel'),
        h('button', { type: 'submit', class: 'btn btn-primary' }, isNew ? 'Add pet' : 'Save changes')));
    close = modal(isNew ? 'Add a pet' : `Edit ${pet.name}`, form);
    document.querySelector('.modal')?.classList.add('pets-modal');
    setTimeout(() => fName.el.focus(), 30);
  }

  function confirmDelete(p) {
    let close;
    const body = h('div', { class: 'stack' },
      h('p', {}, `Remove ${p.name} and all of their records, vaccines, medicines and history from PetOS?`),
      h('p', { class: 'small muted' }, 'This cannot be undone. Export your data first from Account if you want a copy.'),
      h('div', { class: 'modal-foot' },
        h('button', { class: 'btn', onclick: () => close() }, 'Keep'),
        h('button', { class: 'btn btn-danger', onclick: () => { store.removePet(p.id); toast(`${p.name} removed`); close(); paint(); } }, `Remove ${p.name}`)));
    close = modal('Remove pet?', body);
  }

  function petCard(p) {
    const v = nextVaccine(p), meds = activeMeds(p);
    const open = () => { store.setPet(p.id); navigate('#/today'); };
    const go = (hash) => (e) => { e.stopPropagation(); store.setPet(p.id); navigate(hash); };
    return h('article', { class: `card pets-card ${store.pet?.id === p.id ? 'is-active' : ''}`, style: `--pet:${p.color || '#3AA597'}` },
      h('button', { class: 'pets-open', onclick: open, 'aria-label': `Open ${p.name}’s dashboard` },
        avatar(p, 72),
        h('div', { class: 'pets-id' },
          h('h3', {}, p.name),
          h('p', { class: 'muted small' }, [p.species ? p.species[0].toUpperCase() + p.species.slice(1) : '', p.breed].filter(Boolean).join(' · ') || '—'),
          h('p', { class: 'small' }, ageOf(p), p.weightKg ? ` · ${p.weightKg} kg` : ''))),
      h('div', { class: 'pets-facts' },
        h('div', { class: `pets-fact ${v?.overdue ? 'warn' : ''}` }, h('span', {}, '💉'),
          h('div', {}, h('small', { class: 'muted' }, v?.overdue ? 'Vaccine overdue' : 'Next vaccine'),
            h('b', {}, v ? `${v.name} · ${fmtDate(v.due)}` : 'None recorded'))),
        h('div', { class: 'pets-fact' }, h('span', {}, '💊'),
          h('div', {}, h('small', { class: 'muted' }, 'Active medicines'), h('b', {}, meds ? `${meds} active` : 'None')))),
      h('div', { class: 'pets-actions' },
        h('button', { class: 'btn btn-sm', onclick: go('#/records') }, '📋 Records'),
        h('button', { class: 'btn btn-sm', onclick: go('#/companion') }, '✦ Ask AI'),
        h('span', { class: 'pets-spacer' }),
        h('button', { class: 'btn-icon', 'aria-label': `Edit ${p.name}`, title: 'Edit', onclick: (e) => { e.stopPropagation(); openForm(p); } }, '✎'),
        h('button', { class: 'btn-icon pets-del', 'aria-label': `Remove ${p.name}`, title: 'Remove', onclick: (e) => { e.stopPropagation(); confirmDelete(p); } }, '🗑')));
  }

  function emptyState() {
    const name = store.session?.user?.displayName || store.session?.user?.username || '';
    return h('section', { class: 'card pets-empty' },
      h('div', { class: 'pets-empty-art', 'aria-hidden': 'true' }, '🐾'),
      h('h2', {}, `Welcome${name ? `, ${name}` : ''}! Let’s add your first pet.`),
      h('p', { class: 'muted' }, 'PetOS becomes useful the moment it knows who you care for.'),
      h('ol', { class: 'pets-steps' },
        h('li', {}, h('b', {}, 'Add your pet'), h('span', { class: 'muted small' }, 'Name, species, birthday and a photo.')),
        h('li', {}, h('b', {}, 'Record vaccines & medicines'), h('span', { class: 'muted small' }, 'Copy them from your vet’s card — we’ll remind you.')),
        h('li', {}, h('b', {}, 'Ask the assistant'), h('span', { class: 'muted small' }, 'Evidence-based guidance personalised to your pet.'))),
      h('button', { class: 'btn btn-primary pets-cta', onclick: () => openForm() }, '+ Add your first pet'));
  }

  function paint() {
    const pets = store.state.pets || [];
    root.replaceChildren(
      pageHeader('My Pets', pets.length ? `${pets.length} pet${pets.length > 1 ? 's' : ''} in your family. Tap a pet to open their dashboard.` : 'Your pets, their records and reminders — all in one place.',
        pets.length ? h('button', { class: 'btn btn-primary', onclick: () => openForm() }, '+ Add pet') : null),
      pets.length
        ? h('div', { class: 'pets-grid' }, pets.map(petCard),
          h('button', { class: 'pets-add', onclick: () => openForm() }, h('span', { class: 'pets-add-plus', 'aria-hidden': 'true' }, '+'), h('b', {}, 'Add pet'), h('small', { class: 'muted' }, 'Dog, cat, bird, rabbit, fish…')))
        : emptyState(),
      store.isDemo ? h('p', { class: 'notice small' }, 'You are exploring the demo. Sample pets live only in this browser — create a free account to add your own.') : null);
  }
  paint();
}
