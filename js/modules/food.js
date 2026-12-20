// Food check — "Can my pet eat this, and how much?" Specific to species, weight and breed.
// Safe-food portions: treats ≤10% of daily calories (WSAVA Global Nutrition Guidelines).
// Daily energy: RER = 70 × kg^0.75 (NRC 2006). kcal/g: USDA FoodData Central.
// Toxic thresholds: Merck Veterinary Manual; ASPCA Animal Poison Control Center. Never states a "safe amount" of a toxic food.
import { store } from '../store.js';
import { h } from '../ui.js';

const SRC = {
  merck: ['Merck Veterinary Manual — Toxicology', 'https://www.merckvetmanual.com/toxicology'],
  aspca: ['ASPCA Animal Poison Control — People foods to avoid', 'https://www.aspca.org/pet-care/aspca-poison-control/people-foods-avoid-feeding-your-pets'],
  wsava: ['WSAVA Global Nutrition Guidelines (treats ≤10% of calories)', 'https://wsava.org/global-guidelines/global-nutrition-guidelines/'],
  usda: ['USDA FoodData Central (calories)', 'https://fdc.nal.usda.gov/'],
};

// kcal per gram, prep, and who it's OK for. cat:false = not recommended for cats.
const SAFE = {
  carrot: { kcal: 0.41, names: ['carrot', 'gajar'], prep: 'Raw or boiled, cut small (choking risk whole).' },
  cucumber: { kcal: 0.15, names: ['cucumber', 'kheera'], prep: 'Plain slices.' },
  apple: { kcal: 0.52, names: ['apple', 'seb'], prep: 'No seeds or core.', cat: false },
  banana: { kcal: 0.89, names: ['banana', 'kela'], prep: 'Peeled. High in sugar — keep it small.', cat: false },
  watermelon: { kcal: 0.30, names: ['watermelon', 'tarbooz'], prep: 'No seeds, no rind.' },
  papaya: { kcal: 0.43, names: ['papaya'], prep: 'Ripe, no seeds or skin.', cat: false },
  blueberries: { kcal: 0.57, names: ['blueberry', 'blueberries'], prep: 'Plain, washed.' },
  pumpkin: { kcal: 0.20, names: ['pumpkin', 'kaddu'], prep: 'Plain cooked or canned pure pumpkin — not pie filling.' },
  'sweet potato': { kcal: 0.86, names: ['sweet potato', 'shakarkandi'], prep: 'Cooked, plain, no skin.' },
  chicken: { kcal: 1.65, names: ['chicken', 'boiled chicken'], prep: 'Plain cooked, boneless, skinless, no salt/masala. Never cooked bones.' },
  fish: { kcal: 1.30, names: ['fish', 'cooked fish', 'salmon'], prep: 'Plain cooked, all bones removed. Never raw.' },
  egg: { kcal: 1.55, names: ['egg', 'boiled egg', 'anda'], prep: 'Fully cooked, plain.' },
  rice: { kcal: 1.30, names: ['rice', 'chawal', 'plain rice'], prep: 'Plain cooked, no salt, ghee or masala.' },
  chapati: { kcal: 2.97, names: ['chapati', 'roti', 'phulka'], prep: 'Plain, no ghee or butter. Small piece only.' },
  idli: { kcal: 1.40, names: ['idli'], prep: 'Plain, no sambar or chutney.' },
  curd: { kcal: 0.61, names: ['curd', 'yogurt', 'dahi'], prep: 'Plain, unsweetened. Some pets get loose stools — start tiny.' },
  paneer: { kcal: 2.65, names: ['paneer', 'cottage cheese'], prep: 'Plain, tiny cubes — high fat.', fatty: true },
  'peanut butter': { kcal: 5.90, names: ['peanut butter'], prep: 'ONLY if the label has no xylitol (birch sugar). Very high fat — a smear.', fatty: true, cat: false },
};

// Toxic foods. Thresholds are where poisoning signs are REPORTED; below them is still not "safe".
const TOXIC = {
  chocolate: { names: ['chocolate', 'cocoa', 'brownie', 'dairy milk', 'chocolate cake'], level: 'danger', src: 'merck',
    why: 'Contains theobromine and caffeine. Dark and baking chocolate are far more dangerous than milk chocolate.',
    calc: true },
  grapes: { names: ['grape', 'grapes', 'raisin', 'raisins', 'kishmish', 'currant', 'sultana'], level: 'emergency', src: 'aspca',
    why: 'Can cause sudden kidney failure in dogs. There is NO known safe amount — even a few can be dangerous for some dogs.' },
  xylitol: { names: ['xylitol', 'sugar-free gum', 'chewing gum', 'gum', 'sugar free', 'birch sugar'], level: 'emergency', src: 'merck',
    why: 'In dogs, xylitol drops blood sugar within minutes; about 0.1 g per kg causes low blood sugar and about 0.5 g per kg can cause liver failure. One piece of gum can be enough for a small dog.' },
  onion: { names: ['onion', 'garlic', 'leek', 'chives', 'pyaz', 'lahsun', 'shallot', 'masala', 'curry', 'biryani', 'gravy'], level: 'danger', src: 'merck',
    why: 'Damages red blood cells (anaemia), sometimes days later. Garlic is stronger than onion; cats are more sensitive than dogs. Small amounts add up over days — avoid completely, including in gravies and masala.' },
  macadamia: { names: ['macadamia'], level: 'danger', src: 'merck',
    why: 'Causes weakness, wobbliness, vomiting and fever in dogs; signs reported from about 2.4 g per kg body weight.' },
  alcohol: { names: ['alcohol', 'beer', 'wine', 'whisky', 'rum', 'vodka'], level: 'emergency', src: 'aspca', why: 'Pets are far more sensitive than people. Vomiting, breathing problems, coma.' },
  caffeine: { names: ['coffee', 'tea', 'caffeine', 'energy drink', 'chai'], level: 'danger', src: 'aspca', why: 'Same family of toxins as chocolate — restlessness, fast heart, tremors.' },
  dough: { names: ['raw dough', 'yeast dough', 'yeast'], level: 'emergency', src: 'aspca', why: 'Expands in the stomach and produces alcohol.' },
  bones: { names: ['cooked bone', 'cooked bones', 'chicken bone', 'mutton bone', 'bones'], level: 'danger', src: 'aspca', why: 'Cooked bones splinter and can block or tear the gut.' },
  avocado: { names: ['avocado', 'butter fruit'], level: 'caution', src: 'aspca', why: 'Mainly dangerous to birds and rabbits; for dogs and cats the pit and skin are the risk. Not recommended.' },
  milk: { names: ['milk', 'doodh', 'ice cream'], level: 'caution', src: 'aspca', why: 'Most adult dogs and cats can’t digest lactose well — diarrhoea. Not needed.' },
  salt: { names: ['salt', 'chips', 'namkeen', 'pickle', 'achar', 'papad'], level: 'caution', src: 'aspca', why: 'Salty snacks can cause excessive thirst, vomiting and, in large amounts, salt poisoning.' },
  sweets: { names: ['sweets', 'mithai', 'ladoo', 'jalebi', 'sugar', 'jaggery', 'gulab jamun'], level: 'caution', src: 'aspca', why: 'Sugar and ghee upset the stomach and add weight; some sweets contain raisins, nuts or xylitol.' },
  lily: { names: ['lily', 'lilies'], level: 'emergency', src: 'aspca', catOnly: true, why: 'For cats, any part of a lily — even pollen or vase water — can cause kidney failure.' },
};

// Theobromine mg per gram — upper values used on purpose (cautious).
const CHOC = [['white', 'White chocolate', 0.01], ['milk', 'Milk chocolate (e.g. Dairy Milk)', 2.1], ['dark', 'Dark / semi-sweet', 5.6], ['baking', 'Baking chocolate', 16], ['cocoa', 'Cocoa powder', 26]];

const BREED = [
  [/labrador|golden|beagle|pug|dachshund|cocker/i, 'This breed gains weight easily — keep treats inside the daily limit.'],
  [/schnauzer/i, 'Schnauzers are prone to high blood fats and pancreatitis — avoid fatty foods like paneer, peanut butter and fatty meat.'],
  [/dalmatian/i, 'Dalmatians can form urate stones — avoid organ meat and sardines (high purine).'],
  [/great dane|german shepherd|doberman|rottweiler|boxer|st\.? bernard|mastiff/i, 'Deep-chested breed: bloat risk — avoid big meals right before or after exercise.'],
];

function dailyKcal(p) {
  const kg = +p.weightKg; if (!kg) return null;
  const rer = 70 * kg ** 0.75;
  const ageMo = p.dob ? (Date.now() - new Date(p.dob)) / (30.44 * 864e5) : 24;
  const neutered = /neuter|spay/i.test(p.sex || '');
  if (p.species === 'cat') return rer * (ageMo < 12 ? 2.5 : neutered ? 1.2 : 1.4);
  return rer * (ageMo < 4 ? 3 : ageMo < 12 ? 2 : neutered ? 1.6 : 1.8);
}
function find(q) {
  q = q.toLowerCase().trim(); if (!q) return null;
  const has = (n) => new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?($|[^a-z])`).test(q);
  for (const [k, v] of Object.entries(TOXIC)) if (v.names.some(has)) return { kind: 'toxic', key: k, ...v };
  for (const [k, v] of Object.entries(SAFE)) if (v.names.some(has)) return { kind: 'safe', key: k, ...v };
  return null;
}
const srcLink = (k) => h('a', { class: 'small', href: SRC[k][1], target: '_blank', rel: 'noopener' }, `Source: ${SRC[k][0]}`);

export default function render(root, ctx) {
  const p = store.pet;
  const input = h('input', { type: 'search', placeholder: 'Type a food — chocolate, roti, grapes, curd…', 'aria-label': 'Food' });
  const out = h('div', {});
  const check = (q) => { input.value = q; out.replaceChildren(result(q)); };

  function result(q) {
    const f = find(q);
    const who = `${p.name} (${[p.weightKg ? p.weightKg + ' kg' : null, p.breed || p.species].filter(Boolean).join(', ')})`;
    if (!f) return h('section', { class: 'card food-res food-unknown' }, h('h2', {}, '❔ Not in our checked list'),
      h('p', {}, 'We only answer from verified sources, so we won’t guess. Don’t feed it until you ask your vet.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { sessionStorage.setItem('petos.pendingAsk', `Can ${p.name} eat ${q}?`); ctx.navigate('#/companion'); } }, 'Ask AI'),
        h('a', { class: 'btn btn-ghost', href: '#/places' }, 'Find a vet')));

    if (f.kind === 'toxic' && (!f.catOnly || p.species === 'cat')) {
      const em = f.level === 'emergency';
      return h('section', { class: `card food-res food-${f.level}` },
        h('h2', {}, em ? '🚨 Do NOT feed — emergency if eaten' : f.level === 'danger' ? '⛔ Do NOT feed — toxic' : '⚠️ Avoid'),
        h('p', {}, f.why),
        f.calc ? chocCalc() : null,
        h('div', { class: 'row' },
          h('a', { class: `btn ${f.level === 'caution' ? '' : 'btn-danger'}`, href: '#/places?emergency=1' }, 'Already eaten? Find a vet now'),
          p.vet?.phone ? h('a', { class: 'btn', href: `tel:${p.vet.phone}` }, `📞 Call ${p.vet.name || 'vet'}`) : null),
        srcLink(f.src));
    }
    if (f.kind === 'toxic') return result('__none__');

    if (p.species === 'cat' && f.cat === false) return h('section', { class: 'card food-res food-caution' }, h('h2', {}, '⚠️ Not recommended for cats'),
      h('p', {}, 'Cats are meat-eaters and don’t need this. A lick won’t hurt, but don’t make it a habit.'), srcLink('aspca'));
    if (!['dog', 'cat'].includes(p.species)) return h('section', { class: 'card food-res food-unknown' }, h('h2', {}, `❔ Ask your vet for ${p.species}s`), h('p', {}, 'Our portion guide covers dogs and cats only.'));

    const kcal = dailyKcal(p);
    const grams = kcal ? Math.round((0.1 * kcal) / f.kcal) : null;
    const breedNote = BREED.find(([re]) => re.test(p.breed || ''))?.[1];
    return h('section', { class: 'card food-res food-safe' },
      h('h2', {}, '✅ OK as a treat'),
      grams ? h('p', { class: 'food-amt' }, 'Up to ', h('b', {}, `${grams} g a day`), ` for ${who}`) :
        h('p', {}, h('a', { href: '#/pets' }, `Add ${p.name}'s weight`), ' to see the exact amount.'),
      grams ? h('p', { class: 'small muted' }, `That’s the whole treat allowance (10% of ~${Math.round(kcal)} kcal/day). If you give other treats, give less.`) : null,
      h('p', {}, '👉 ', f.prep),
      f.fatty && /schnauzer/i.test(p.breed || '') ? h('p', { class: 'food-warn' }, '⚠️ High fat — better avoided for Schnauzers.') : null,
      breedNote ? h('p', { class: 'food-warn' }, '🐾 ', breedNote) : null,
      (p.allergies || []).some((a) => f.names.some((n) => a.toLowerCase().includes(n))) ? h('p', { class: 'food-warn' }, `⚠️ ${p.name} has a recorded allergy to this.`) : null,
      h('p', { class: 'small muted' }, 'New food? Start with a small bite and watch for vomiting, itching or loose stools.'),
      h('div', { class: 'row' }, srcLink('wsava'), srcLink('usda')));
  }

  function chocCalc() {
    const kg = +p.weightKg;
    if (!kg) return h('p', {}, h('a', { href: '#/pets' }, `Add ${p.name}'s weight`), ' to see how much is dangerous.');
    const type = h('select', {}, CHOC.map(([id, label]) => h('option', { value: id, selected: id === 'milk' }, label)));
    const grams = h('input', { type: 'number', min: 0, placeholder: 'grams eaten (optional)', inputmode: 'decimal' });
    const res = h('div', { class: 'food-calc-res' });
    const run = () => {
      const mg = CHOC.find((c) => c[0] === type.value)[2];
      const dose = grams.value ? (+grams.value * mg) / kg : null;
      const at = (t) => Math.round((t * kg) / mg);
      res.replaceChildren(
        h('p', {}, `For ${p.name} (${kg} kg), signs can start from about `, h('b', {}, `${at(20)} g`), `, serious from about `, h('b', {}, `${at(40)} g`), `, seizures from about `, h('b', {}, `${at(60)} g`), ' of this type.'),
        dose == null ? '' : dose >= 20 ? h('p', { class: 'food-warn' }, h('b', {}, '🚨 That amount can be dangerous — call a vet now. Treatment works best within 1–2 hours.'))
          : h('p', {}, h('b', {}, 'Probably below the level where signs start, '), 'but call your vet anyway — chocolate amounts are hard to judge and some pets react more.'));
    };
    type.onchange = run; grams.oninput = run; run();
    return h('div', { class: 'food-calc' }, h('b', {}, 'Already eaten some?'), h('div', { class: 'row' }, type, grams), res);
  }

  const popular = ['Chocolate', 'Grapes', 'Roti', 'Curd', 'Banana', 'Onion', 'Egg', 'Rice', 'Milk', 'Chicken', 'Sweets', 'Peanut butter'];
  root.append(
    h('h1', {}, `Can ${p.name} eat this?`),
    h('form', { class: 'food-search', onsubmit: (e) => { e.preventDefault(); check(input.value); } }, input, h('button', { class: 'btn btn-primary' }, 'Check')),
    h('div', { class: 'row food-pop' }, popular.map((x) => h('button', { class: 'chip', type: 'button', onclick: () => check(x) }, x))),
    out);
  input.focus();
}
