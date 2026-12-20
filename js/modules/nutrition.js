// PetOS — AI Nutrition & Food Analysis.
// Local, species-specific food-safety lookup. Every flag cites a KB entry; nothing is called "safe"
// unless the owner confirms the ingredient list is complete AND every item is in the verified list.
import { store, trend } from '../store.js';
import { h, card, prov, pageHeader, toast, emergencyBanner, dropzone, AI_NOTICE } from '../ui.js';
import { detectEmergency, cite, ABSTAIN } from '../engine.js';
import { KB } from '../kb.js';

const doc = (id) => KB.find((d) => d.id === id);

// level: 'toxic' | 'caution' | 'ok'. Notes are short paraphrases — no quantities, no doses.
const FOODS = [
  { key: 'Chocolate / cocoa', re: /\b(chocolate|cocoa|cacao)\b/, dog: 'toxic', cat: 'toxic', note: 'Contains methylxanthines (theobromine, caffeine); dark and baking chocolate are the most concentrated.', doc: 'aspca-foods' },
  { key: 'Coffee / caffeine', re: /\b(coffee|caffeine|espresso|energy drink|tea leaves?|guarana)\b/, dog: 'toxic', cat: 'toxic', note: 'Caffeine is a methylxanthine; can cause restlessness, fast heart rate and tremors.', doc: 'aspca-foods' },
  { key: 'Grapes / raisins / currants', re: /\b(grapes?|raisins?|currants?|sultanas?)\b/, dog: 'toxic', cat: 'toxic', note: 'Linked to kidney injury in dogs; the toxic amount is unpredictable, so any amount is a concern.', doc: 'aspca-foods' },
  { key: 'Xylitol / birch sugar', re: /\b(xylitol|birch sugar|e967)\b/, dog: 'toxic', cat: 'caution', note: 'In dogs can cause a rapid drop in blood sugar and liver injury. Often hidden in sugar-free gum, sweets and some peanut butters.', doc: 'aspca-foods' },
  { key: 'Onion / garlic / leek / chives (alliums)', re: /\b(onions?|garlic|leeks?|chives?|shallots?|scallions?|spring onions?|onion powder|garlic powder)\b/, dog: 'toxic', cat: 'toxic', note: 'Alliums can damage red blood cells; cats are especially sensitive. Powders and concentrates count.', doc: 'aspca-foods' },
  { key: 'Macadamia nuts', re: /\bmacadamias?( nuts?)?\b/, dog: 'toxic', cat: 'caution', note: 'Associated with weakness, tremors and vomiting in dogs.', doc: 'aspca-foods' },
  { key: 'Alcohol', re: /\b(alcohol|beer|wine|vodka|rum|whisky|whiskey|ethanol|liqueur)\b/, dog: 'toxic', cat: 'toxic', note: 'Pets are far more sensitive to alcohol than people.', doc: 'aspca-foods' },
  { key: 'Raw yeast dough', re: /\b(raw (yeast )?dough|yeast dough|uncooked dough|bread dough)\b/, dog: 'toxic', cat: 'toxic', note: 'Can expand in the stomach and produce alcohol as it ferments.', doc: 'aspca-foods' },
  { key: 'Avocado', re: /\bavocados?\b/, dog: 'caution', cat: 'caution', note: 'Caution: contains persin; the pit is a choking/blockage risk and the flesh is high in fat.', doc: 'aspca-foods' },
  { key: 'Lilies (non-food item)', re: /\b(lil(y|ies)|daylil(y|ies))\b/, dog: 'caution', cat: 'toxic', note: 'For cats, lilies (even pollen or vase water) are linked to acute kidney injury. Not a food, but a common household exposure.', doc: 'merck-lily', alt: 'aspca-foods' },
  { key: 'Cooked bones', re: /\b(cooked bones?|chicken bones?|bones?)\b/, dog: 'toxic', cat: 'toxic', note: 'Cooked bones can splinter and cause choking, mouth injury or gut blockage/perforation.', doc: 'aspca-foods' },
  { key: 'High-fat scraps', re: /\b(fat trimmings?|bacon|fried|grease|lard|ghee|butter|skin|gravy|sausages?)\b/, dog: 'caution', cat: 'caution', note: 'Fatty table scraps may upset the stomach and are associated with pancreatitis risk.', doc: 'aspca-foods' },
  { key: 'Salt-heavy snacks', re: /\b(salt|salty|chips|crisps|pretzels?|namkeen|soy sauce|salted)\b/, dog: 'caution', cat: 'caution', note: 'Large amounts of salt can cause excessive thirst and more serious problems.', doc: 'aspca-foods' },
  { key: 'Milk / dairy', re: /\b(milk|cheese|cream|ice cream|paneer|curd|yogh?urt)\b/, dog: 'caution', cat: 'caution', note: 'Many adult pets digest lactose poorly; may cause diarrhoea.', doc: 'aspca-foods' },
  { key: 'Raw meat / raw eggs', re: /\b(raw (meat|chicken|eggs?|fish)|uncooked meat)\b/, dog: 'caution', cat: 'caution', note: 'Risk of bacteria such as Salmonella and E. coli for pets and people.', doc: 'aspca-foods' },
  { key: 'Nuts (other)', re: /\b(almonds?|walnuts?|pecans?|pistachios?|cashews?)\b/, dog: 'caution', cat: 'caution', note: 'High in fat; some can cause stomach upset or blockage.', doc: 'aspca-foods' },
  { key: 'Citrus', re: /\b(lemons?|limes?|oranges?|citrus|grapefruit)\b/, dog: 'caution', cat: 'caution', note: 'Stems, leaves, peel and seeds contain citric acid/oils that can irritate.', doc: 'aspca-foods' },
  { key: 'Plain cooked chicken', re: /\b(chicken|poultry|chicken meal|chicken fat)\b/, dog: 'ok', cat: 'ok', note: 'Plain, boneless, cooked chicken is a common pet-food protein.', doc: 'wsava-nutrition', protein: 'chicken' },
  { key: 'Plain cooked fish', re: /\b(fish|salmon|tuna|sardines?|whitefish|fish meal|anchov(y|ies))\b/, dog: 'ok', cat: 'ok', note: 'Plain cooked, boneless fish is a common protein. Avoid fish canned in brine or oil.', doc: 'wsava-nutrition', protein: 'fish' },
  { key: 'Plain cooked beef / lamb', re: /\b(beef|lamb|mutton|beef meal|lamb meal)\b/, dog: 'ok', cat: 'ok', note: 'Plain, lean, cooked meat without seasoning.', doc: 'wsava-nutrition', protein: 'beef' },
  { key: 'Plain cooked egg', re: /\b(cooked eggs?|boiled eggs?|eggs?|egg product)\b/, dog: 'ok', cat: 'ok', note: 'Cooked egg is a common protein source.', doc: 'wsava-nutrition', protein: 'egg' },
  { key: 'Plain rice / oats', re: /\b(rice|brown rice|oats|oatmeal|barley)\b/, dog: 'ok', cat: 'ok', note: 'Plain cooked grains are generally tolerated in moderation.', doc: 'wsava-nutrition' },
  { key: 'Carrot / pumpkin / sweet potato', re: /\b(carrots?|pumpkin|sweet potato(es)?|green beans?|peas)\b/, dog: 'ok', cat: 'ok', note: 'Plain cooked vegetables are generally tolerated in moderation.', doc: 'wsava-nutrition' },
  { key: 'Apple (no seeds/core)', re: /\b(apples?)\b/, dog: 'ok', cat: 'caution', note: 'Flesh only — remove core and seeds. Cats gain little from fruit.', doc: 'aspca-foods' },
  { key: 'Banana / blueberries', re: /\b(bananas?|blueberr(y|ies))\b/, dog: 'ok', cat: 'caution', note: 'Occasional small treat; sugary. Cats are obligate carnivores.', doc: 'aspca-foods' },
  { key: 'Vitamins / minerals premix', re: /\b(vitamins?|minerals?|taurine|premix|zinc|calcium|tocopherols?)\b/, dog: 'ok', cat: 'ok', note: 'Typical additive in complete commercial diets.', doc: 'wsava-nutrition' },
];

const ALLERGEN_WORDS = ['chicken', 'beef', 'fish', 'egg', 'dairy', 'milk', 'wheat', 'soy', 'lamb', 'pork'];
const SAMPLE = 'Chicken meal, rice, chicken fat, dried egg product, fish oil, onion powder, natural flavour, salt, vitamins & minerals\nCrude protein 24%, crude fat 14%, crude fibre 4%, moisture 10%';

const LV = { toxic: ['High risk', 'pill-alert', '●'], caution: ['Caution', 'pill-warn', '●'], ok: ['Generally OK in moderation', 'pill-ok', '●'], unknown: ['Not in verified list', '', '○'] };

function citeEl(id) {
  const d = doc(id);
  if (!d) return null;
  return h('p', { class: 'small muted cite' }, '📚 ', h('a', { href: d.url, target: '_blank', rel: 'noopener' }, cite(d)),
    ` · ${d.reviewStatus} · Last verified ${d.lastVerified}`);
}

function splitItems(text) {
  const firstBlock = text.split(/\n\s*\n|guaranteed analysis|nutrition(al)? (info|information|facts)|crude /i)[0];
  return firstBlock.split(/[,;\n•·]|\band\b|&/i).map((s) => s.replace(/\(.*?\)|[.:*]/g, '').trim().toLowerCase())
    .filter((s) => s && s.length > 1 && !/\d+\s*%/.test(s) && !/^ingredients?$/.test(s)).map((s) => s.replace(/^ingredients?\s*/, ''));
}

function petAllergens(pet) {
  const out = [];
  for (const a of pet.allergies || []) for (const w of ALLERGEN_WORDS) if (a.toLowerCase().includes(w)) out.push({ word: w, text: a });
  return out;
}

function parseNutrients(text) {
  const rx = { Protein: /protein[^0-9]{0,12}(\d+(?:\.\d+)?)\s*%/i, Fat: /fat[^0-9]{0,12}(\d+(?:\.\d+)?)\s*%/i, Fibre: /fib(?:re|er)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*%/i,
    Moisture: /moisture[^0-9]{0,12}(\d+(?:\.\d+)?)\s*%/i, Ash: /ash[^0-9]{0,12}(\d+(?:\.\d+)?)\s*%/i, Energy: /(\d[\d,.]*)\s*kcal(\/\s*\w+)?/i };
  const out = [];
  for (const [k, re] of Object.entries(rx)) { const m = text.match(re); if (m) out.push([k, k === 'Energy' ? `${m[1]} kcal${m[2] || ''}` : `${m[1]}%`]); }
  return out;
}

export function analyseFood(text, pet, { complete = false, eaten = false } = {}) {
  const sp = pet.species;
  const items = splitItems(text);
  const allergens = petAllergens(pet);
  const results = items.map((raw) => {
    const f = FOODS.find((x) => x.re.test(raw));
    const allergy = allergens.find((a) => new RegExp(`\\b${a.word}`).test(raw));
    return { raw, food: f, level: f ? f[sp] : 'unknown', allergy };
  });
  // Lilies matter only as a cat exposure; species-specific concerns listed separately.
  const toxic = results.filter((r) => r.level === 'toxic');
  const caution = results.filter((r) => r.level === 'caution');
  const unknown = results.filter((r) => r.level === 'unknown');
  const allergyHits = results.filter((r) => r.allergy);
  const emergency = [...detectEmergency(text)];
  if (eaten && toxic.length) emergency.unshift(`possible poisoning (${[...new Set(toxic.map((t) => t.food.key))].join(', ')})`);
  let verdict;
  if (toxic.length) verdict = { cls: 'pill-alert', text: `Do not feed — ${toxic.length} high-risk item${toxic.length > 1 ? 's' : ''} for ${sp}s` };
  else if (allergyHits.length) verdict = { cls: 'pill-alert', text: `Not recommended for ${pet.name} — matches a recorded allergy` };
  else if (caution.length) verdict = { cls: 'pill-warn', text: 'Caution — discuss with your vet before feeding' };
  else if (unknown.length || !complete) verdict = { cls: 'pill-warn', text: "Unknown ingredients: we can't confirm this is safe." };
  else verdict = { cls: 'pill-ok', text: 'No concerns found in the verified list for these items (moderation still applies)' };
  return { items, results, toxic, caution, unknown, allergyHits, emergency: [...new Set(emergency)], verdict, complete, eaten, nutrients: parseNutrients(text) };
}

export default function render(root, ctx) {
  const pet = store.pet;
  pet.analyses ||= [];
  const sp = pet.species;
  let photoUrl = null;
  root.classList.add('m-nutrition');

  const out = h('div', { class: 'stack nu-out', 'aria-live': 'polite' });
  const ta = h('textarea', { rows: 5, placeholder: 'Type or paste the ingredient list, e.g. "Chicken meal, rice, onion powder, salt…" — add the guaranteed analysis on a new line if you have it.' });
  const completeCb = h('input', { type: 'checkbox', id: 'nu-complete' });
  const eatenCb = h('input', { type: 'checkbox', id: 'nu-eaten' });
  const quick = h('input', { type: 'text', placeholder: 'e.g. grapes, paneer, boiled egg', 'aria-label': `Can ${pet.name} eat…` });

  const run = (text, opts) => {
    if (!text.trim()) { toast('Add an ingredient list or a food first', 'warn'); return; }
    const res = analyseFood(text, pet, opts);
    showResult(res, text);
    pet.analyses.unshift({ id: 'n' + Date.now(), kind: 'nutrition', date: new Date().toISOString(), input: text.slice(0, 400),
      summary: res.verdict.text, flags: res.results.map((r) => ({ item: r.raw, level: r.level, allergy: !!r.allergy })), eaten: !!opts.eaten, source: 'ai' });
    pet.analyses = pet.analyses.slice(0, 100);
    store.save(); store.audit(`Nutrition check saved for ${pet.name}`);
    if (res.emergency.length) store.addTimeline({ type: 'symptom', title: `Possible toxic food exposure reported (${res.toxic.map((t) => t.food.key).join(', ') || 'see check'})`, source: 'owner' });
    renderHistory();
  };

  function showResult(res, text) {
    out.innerHTML = '';
    if (res.emergency.length) {
      out.append(emergencyBanner(res.emergency, pet.name));
      out.append(card('☎️ Poison guidance — act now', h('div', { class: 'stack' },
        h('ul', { class: 'list nu-steps' },
          h('li', {}, h('strong', {}, 'Contact your veterinarian or an animal poison-control service immediately'), ' — even if ', pet.name, ' seems fine right now. Some effects are delayed.'),
          h('li', {}, h('strong', {}, 'Do not induce vomiting'), ' or give home remedies unless a veterinarian tells you to.'),
          h('li', {}, 'Keep the packaging or a photo of it, and note what was eaten, roughly how much, and when.'),
          h('li', {}, 'Remove any remaining food so it cannot be eaten again.')),
        h('div', { class: 'row' },
          pet.vet?.phone ? h('a', { class: 'btn btn-danger', href: `tel:${pet.vet.phone.replace(/\s/g, '')}` }, `Call ${pet.vet.name || 'my vet'}`) : null,
          h('button', { class: 'btn', onclick: () => ctx.navigate('#/places?emergency=1') }, 'Find emergency vet')),
        citeEl('aspca-foods')), { class: 'nu-poison' }));
    }

    out.append(h('div', { class: 'card nu-verdict' },
      h('div', { class: 'spread' }, h('div', {}, h('p', { class: 'small muted' }, `Food check for ${pet.name} (${sp})`), h('h2', {}, h('span', { class: `pill ${res.verdict.cls}` }, res.verdict.text))), prov('ai')),
      !res.complete || res.unknown.length ? h('p', { class: 'notice' }, "Unknown ingredients: we can't confirm this is safe. ",
        !res.complete ? 'You have not confirmed this is the complete ingredient list. ' : '',
        res.unknown.length ? `${res.unknown.length} item(s) are not in PetOS's verified list.` : '') : null,
      res.results.length && res.unknown.length === res.results.length ? h('p', { class: 'notice' }, ABSTAIN) : null,
      h('p', { class: 'ai-notice small' }, AI_NOTICE)));

    // Identified items & flags
    const rows = res.results.map((r) => {
      const [label, cls, dot] = LV[r.level];
      return h('li', { class: `nu-item nu-${r.level}` },
        h('div', { class: 'spread' }, h('strong', {}, h('span', { class: 'nu-dot', 'aria-hidden': 'true' }, dot), ' ', r.raw),
          h('span', { class: `pill ${cls}` }, label)),
        r.food ? h('p', { class: 'small' }, h('span', { class: 'muted' }, `Matched: ${r.food.key}. `), r.food.note) : h('p', { class: 'small muted' }, 'Not in verified list — PetOS cannot assess this item. Ask your vet if unsure.'),
        r.allergy ? h('p', { class: 'small nu-allergy' }, `⚠ Matches ${pet.name}'s recorded allergy: “${r.allergy.text}”. Avoid unless your vet advises otherwise.`) : null,
        r.food && r.level !== 'ok' ? citeEl(r.food.doc) : null);
    });
    out.append(card(`Identified items (${res.results.length})`, h('div', { class: 'stack' },
      h('div', { class: 'row small' }, ...['toxic', 'caution', 'ok', 'unknown'].map((k) => h('span', { class: `pill ${LV[k][1]}` }, `${LV[k][0]}: ${res.results.filter((r) => r.level === k).length}`))),
      h('ul', { class: 'list' }, rows),
      h('p', { class: 'small muted' }, 'Matching is a local keyword lookup of the owner-provided text, not a laboratory or label-verified analysis.')), { action: prov('owner') }));

    // Species concerns
    const other = sp === 'dog' ? 'cat' : 'dog';
    const diff = res.results.filter((r) => r.food && r.food.dog !== r.food.cat);
    const speciesBody = h('div', { class: 'stack' },
      h('p', {}, sp === 'cat' ? 'Cats are obligate carnivores and are particularly sensitive to onion/garlic and to lilies. Many “human” fruits offer them little benefit.' : 'Dogs are more likely to scavenge large amounts at once; xylitol, grapes/raisins and chocolate are common emergencies.'),
      diff.length ? h('ul', { class: 'list' }, diff.map((r) => h('li', { class: 'small' }, `${r.food.key}: ${LV[r.food[sp]][0]} for ${sp}s (vs ${LV[r.food[other]][0].toLowerCase()} for ${other}s).`))) : h('p', { class: 'small muted' }, 'No species-specific differences among the matched items.'),
      citeEl('aspca-foods'));
    out.append(card(`${sp === 'cat' ? '🐈' : '🐕'} Species concerns`, speciesBody, { action: prov('ai') }));

    // Pet-specific
    const allergens = petAllergens(pet);
    out.append(card(`Specific to ${pet.name}`, h('div', { class: 'stack' },
      allergens.length ? h('ul', { class: 'list' }, allergens.map((a) => h('li', {}, h('span', {}, `Recorded allergy: ${a.text} `), prov('owner'),
        h('span', { class: `pill ${res.allergyHits.some((r) => r.allergy.word === a.word) ? 'pill-alert' : 'pill-ok'}` }, res.allergyHits.some((r) => r.allergy.word === a.word) ? `Found in this list` : 'Not found in this list'))))
        : h('p', { class: 'muted' }, `No allergies recorded for ${pet.name}.`),
      (pet.conditions || []).length ? h('p', { class: 'small' }, `Recorded conditions: ${pet.conditions.map((c) => c.name || c).join(', ')}. Diet changes should be discussed with your vet.`) : null,
      ...pet.memory.filter((m) => m.category === 'Food preferences').map((m) => h('p', { class: 'small' }, `Food preference: ${m.text} `, prov(m.source === 'ai' ? 'ai' : 'owner'))))));

    // Nutrition info
    out.append(card('Readable nutrition info', res.nutrients.length
      ? h('div', { class: 'stack' }, h('dl', { class: 'kv' }, res.nutrients.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
        h('p', { class: 'small muted' }, 'As typed by you (guaranteed analysis, as-fed). PetOS does not judge whether these values suit your pet — that depends on life stage and health; ask your vet.'))
      : h('p', { class: 'muted small' }, 'No guaranteed analysis found. Add a line such as “Crude protein 24%, crude fat 14%, moisture 10%” to see it here.'), { action: prov('owner') }));

    out.append(feedingCard());
    out.append(h('div', { class: 'row' }, h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet about this food')));
    out.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  function feedingCard() {
    const last = pet.logs?.[pet.logs.length - 1];
    const cur = last?.weightKg ?? pet.weightKg;
    const base = pet.baseline?.weightKg ?? pet.weightKg;
    const pct = base ? ((cur - base) / base) * 100 : 0;
    const app = pet.logs?.length ? trend(pet, 'appetitePct', 5) : null;
    return card('Personal feeding guidance', h('div', { class: 'stack' },
      h('div', { class: 'grid-3' },
        h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, `${cur?.toFixed?.(1) ?? '—'} kg`), h('div', { class: 'stat-label' }, 'Latest weight'), prov(last?.source === 'device' ? 'device' : 'observed')),
        h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, `${base?.toFixed?.(1) ?? '—'} kg`), h('div', { class: 'stat-label' }, `${pet.name}'s baseline`)),
        h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`), h('div', { class: 'stat-label' }, 'vs baseline'))),
      app ? h('p', { class: 'small' }, `Appetite, last ${app.days} days: ${Math.round(app.recent)}% of usual meals vs ${Math.round(app.baseline)}% earlier `, prov('owner'),
        Math.abs(app.change) >= 0.15 ? h('span', { class: 'pill pill-warn' }, ' Notable change — mention it to your vet') : null) : null,
      h('p', {}, h('strong', {}, 'Body condition: '), 'weight alone doesn’t show whether a pet is lean or overweight. Ask your vet to score body condition and muscle condition at the next visit.'),
      h('p', { class: 'notice' }, h('strong', {}, `Ask your vet for a calorie target for ${pet.name}. `), 'PetOS does not calculate calorie or portion numbers — they depend on age, neuter status, activity and health.'),
      h('ul', { class: 'list small' },
        h('li', {}, 'Introduce any new food gradually and watch stools, appetite and skin.'),
        h('li', {}, 'Count treats and table food as part of the daily intake.'),
        h('li', {}, 'Keep a feeding routine; note refusals in the daily log so PetOS can compare against the usual pattern.')),
      citeEl('wsava-nutrition')), { action: prov('ai') });
  }

  // Photo + barcode
  const photoBox = h('div', { class: 'stack nu-photo' });
  const onFile = async (file) => {
    if (!/^image\//.test(file.type)) { toast('Please choose an image file', 'warn'); return; }
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(file);
    store.audit(`Food/packaging photo added (on-device only) for ${pet.name}`);
    const status = h('p', { class: 'small muted' }, 'Looking for a barcode…');
    photoBox.innerHTML = '';
    photoBox.append(h('img', { src: photoUrl, alt: 'Food or packaging photo preview', class: 'nu-preview' }),
      h('p', { class: 'notice small' }, '📷 On-device demo analysis — this demo can’t read labels reliably. Please type or paste the ingredient list below. Production uses a validated OCR/vision model.'),
      status);
    if ('BarcodeDetector' in window) {
      try {
        const bmp = await createImageBitmap(file);
        const codes = await new window.BarcodeDetector().detect(bmp);
        status.textContent = codes.length ? `Barcode detected: ${codes[0].rawValue}. Product lookup needs a connected product database (not in this demo) — please type the ingredients.` : 'No barcode detected in this photo.';
      } catch { status.textContent = 'Barcode detection isn’t available for this image.'; }
    } else status.textContent = 'Barcode detection isn’t supported in this browser.';
    ta.focus();
  };

  const history = h('div');
  function renderHistory() {
    const list = pet.analyses.filter((a) => a.kind === 'nutrition').slice(0, 6);
    history.innerHTML = '';
    history.append(card('Recent food checks', list.length ? h('ul', { class: 'list' }, list.map((a) => h('li', { class: 'spread small' },
      h('span', {}, h('strong', {}, new Date(a.date).toLocaleDateString()), ' · ', a.input.split('\n')[0].slice(0, 70)),
      h('span', { class: 'row' }, a.eaten ? h('span', { class: 'pill pill-alert' }, 'eaten') : null, h('span', { class: 'muted' }, a.summary)))))
      : h('p', { class: 'empty muted' }, 'No food checks yet.')));
  }

  root.append(
    pageHeader('Nutrition & food check', `Is this food OK for ${pet.name}? Check ingredients against a verified ${sp} food-safety list.`,
      h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet')),
    h('p', { class: 'ai-notice' }, AI_NOTICE + ' Food flags come from a curated list and cannot cover every product.'),
    h('div', { class: 'grid-2 nu-inputs' },
      card(`Can ${pet.name} eat…?`, h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); run(quick.value, { complete: true, eaten: eatenCb.checked }); } },
        h('div', { class: 'row nu-quick' }, quick, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Check')),
        h('div', { class: 'row' }, ...['grapes', 'boiled egg', 'chocolate', 'cheese', 'onion', sp === 'cat' ? 'lily' : 'xylitol gum'].map((w) =>
          h('button', { type: 'button', class: 'chip', onclick: () => { quick.value = w; run(w, { complete: true, eaten: eatenCb.checked }); } }, w))))),
      card('Food or packaging photo', h('div', { class: 'stack' },
        dropzone({ accept: 'image/*', label: 'Drop a photo of the food or label', hint: 'Stays on this device', onFile }), photoBox))),
    card('Ingredient list', h('div', { class: 'stack' },
      ta,
      h('div', { class: 'row' },
        h('label', { class: 'row nu-toggle', for: 'nu-complete' }, completeCb, 'This is the complete ingredient list'),
        h('label', { class: 'row nu-toggle nu-eaten', for: 'nu-eaten' }, eatenCb, `Already eaten? (${pet.name} has eaten some)`)),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', onclick: () => run(ta.value, { complete: completeCb.checked, eaten: eatenCb.checked }) }, 'Analyse ingredients'),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { ta.value = SAMPLE; } }, 'Try a sample label')),
      h('p', { class: 'small muted' }, 'Tip: “Already eaten?” also applies to the quick check above.'))),
    out,
    history,
  );
  if (!pet.analyses.some((a) => a.kind === 'nutrition')) out.append(feedingCard());
  renderHistory();
  return () => { if (photoUrl) URL.revokeObjectURL(photoUrl); };
}
