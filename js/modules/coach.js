// PetOS — AI Behaviour & Training Coach.
// Hedged explanations, context questions, reward-based plans only (AAHA), and referral when needed.
import { store } from '../store.js';
import { h, card, prov, pageHeader, toast, emergencyBanner, AI_NOTICE } from '../ui.js';
import { detectEmergency, cite, ABSTAIN } from '../engine.js';
import { KB } from '../kb.js';
import { problemsCard } from '../coach-problems.js';

const doc = (id) => KB.find((d) => d.id === id);
const today = () => new Date().toISOString().slice(0, 10);
const DAY = 864e5;

function citeEl(id) {
  const d = doc(id);
  if (!d) return null;
  return h('p', { class: 'small muted cite' }, '📚 ', h('a', { href: d.url, target: '_blank', rel: 'noopener' }, cite(d)),
    ` · ${d.reviewStatus} · Last verified ${d.lastVerified}`);
}

const CONTEXT_Q = ['When does it happen (time of day, how often)?', 'Where does it happen, and who is around?', 'What happens just before it starts?', 'What happens just after — how do people or other animals respond?', 'When did it start, and has anything changed at home recently?'];

const TOPICS = [
  { id: 'aggression', serious: true, re: /\b(aggress\w*|growl\w*|snap\w*|snarl\w*|lung\w*|attack\w*|bit (me|my|a|someone|the|him|her|child)|bites? (people|children|kids|guests|visitors|me)|guarding|hiss\w* and swat)\b/i,
    title: 'Aggression or guarding concerns', species: ['dog', 'cat'] },
  { id: 'distress', serious: true, re: /\b(panic\w*|self[- ]harm|destroy\w* (the )?(door|crate)|injur\w* (it|him|her)self|won'?t stop (crying|howling|shaking)|extreme(ly)? (fear|anxious))\b/i,
    title: 'Severe distress', species: ['dog', 'cat'] },
  { id: 'bark-arrival', re: /\bbark\w*.*\b(come|comes|coming|arriv\w*|home|door|doorbell|visitor|guest)\b|\b(door|doorbell)\b.*\bbark/i, species: ['dog'],
    title: 'Barking when people arrive',
    explanations: ['Excitement and greeting — arrivals predict attention, play or walks, and barking may be an arousal release.', 'Alerting or territorial behaviour — sounds at the door may signal “something is happening”.', 'Learned attention — if barking has been followed by greetings, it may have been unintentionally reinforced.', 'Uncertainty or fear about who is arriving, especially with less familiar people.'],
    plan: { title: 'Calm greetings at the door', steps: ['Pick a “place” mat a few metres from the door and reward settling on it with small treats (several short sessions a day).', 'Add a cue word (“mat”) once your dog goes there reliably; reward generously.', 'Practise with a family member opening the door quietly; reward calm, four-paws-on-floor behaviour.', 'Add the doorbell/knock sound at low intensity; reward before barking starts. Go back a step if barking begins.', 'Greet calmly only when your dog is quiet — make quiet the behaviour that earns attention.', 'Gradually include real arrivals; keep sessions short and end on success.'] } },
  { id: 'cat-hiding', re: /\b(hid(e|es|ing)|hides?|under the bed|won'?t come out)\b/i, species: ['cat'],
    title: 'Hiding',
    explanations: ['A normal coping strategy — cats often retreat when something feels unpredictable (visitors, noises, new objects).', 'A change in the environment or routine (moving furniture, new pet or person, cleaning, renovation).', 'Pain or illness — cats commonly hide when unwell, so new or increased hiding needs a health check.', 'Lack of safe high places or resting spots in the home.'],
    plan: { title: 'Build safety and confidence', steps: ['Do not pull your cat out of hiding; leave the hiding place as a safe zone.', 'Offer extra safe spaces: a covered bed, a box on its side, and a high shelf or cat tree.', 'Keep food, water and litter within easy reach of the safe area.', 'Sit quietly nearby and let your cat approach; reward any approach with a favourite treat or gentle play.', 'Reduce known triggers where possible (e.g. move the vacuum elsewhere, give warning before visitors).', 'Track how long and how often hiding happens in your daily log so changes are visible.'] } },
  { id: 'puppy-biting', re: /\b(puppy|pup|kitten)\b.*\b(bit\w*|nip\w*|mouth\w*|chew\w*)\b|\b(nip\w*|mouth\w*)\b/i, species: ['dog', 'cat'],
    title: 'Play biting / mouthing',
    explanations: ['Normal developmental play and exploration — young animals explore with their mouths.', 'Over-tiredness or over-arousal — biting often increases when a puppy needs a nap.', 'Teething discomfort can increase chewing and mouthing.', 'Play with hands may have taught that hands are toys.'],
    plan: { title: 'Gentle mouth & toy play', steps: ['Always have a tug toy or chew ready; offer it whenever play starts.', 'If teeth touch skin, calmly pause play for a few seconds (no shouting, no physical correction) then resume with the toy.', 'Reward calm behaviour and choosing the toy with praise and treats.', 'Build in regular naps — many puppies need a lot of sleep; quiet time in a pen with a chew helps.', 'Provide safe chews for teething and rotate toys to keep them interesting.', 'Teach a reward-based “settle” or “find it” game to redirect energy.'] } },
  { id: 'fear-strangers', re: /\b(scared|afraid|fear\w*|nervous|anxious|shy|cautious|wary)\b.*\b(strangers?|people|visitors?|guests?|men|children|kids)\b|\bstrangers?\b/i, species: ['dog', 'cat'],
    title: 'Fear of unfamiliar people',
    explanations: ['Limited positive experience with unfamiliar people during early development.', 'A past unpleasant experience associated with certain people, places or handling.', 'Individual temperament — some animals are naturally more cautious.', 'Pain or discomfort can make being approached or touched less comfortable.'],
    plan: { title: 'Positive associations with new people', steps: ['Let your pet choose the distance — never force an approach or greeting.', 'Ask visitors to ignore your pet: no eye contact, reaching, or leaning over.', 'Each time a new person appears at a comfortable distance, give a high-value treat (person appears = good things).', 'Gradually reduce distance over many sessions, only while your pet stays relaxed (loose body, takes treats).', 'Let a calm visitor toss treats away from themselves so approaching is optional.', 'Watch for stress signals (lip-licking, turning away, freezing, tucked tail) and increase distance if you see them.'] } },
  { id: 'noise-fear', re: /\b(thunder\w*|storms?|fireworks?|diwali|crackers?|loud nois\w*|vacuum)\b/i, species: ['dog', 'cat'],
    title: 'Noise sensitivity',
    explanations: ['Noise fear is common and can worsen over time without support.', 'Pressure or light changes during storms may be noticed before the sound itself.', 'Being unable to escape the noise can increase distress.'],
    plan: { title: 'Noise comfort plan', steps: ['Set up a quiet den in an inner room with bedding, closed curtains and background sound.', 'Allow hiding — don’t pull your pet out or scold.', 'Offer calm company and a long-lasting chew or food toy during events.', 'Outside of events, play recorded noises at very low volume while giving treats; increase volume only while relaxed.', 'Plan ahead for known events (festivals) and discuss options with your vet if fear is severe.'] } },
  { id: 'barking', re: /\b(bark\w*|howl\w*|whin\w*|meow\w* (at night|constantly|a lot)|yowl\w*)\b/i, species: ['dog', 'cat'],
    title: 'Vocalising',
    explanations: ['Communication of arousal, alerting, or seeking attention or resources.', 'Boredom or unmet exercise/enrichment needs.', 'Separation-related distress if it happens mostly when alone.', 'Discomfort or age-related changes, particularly if new.'],
    plan: { title: 'Quiet-is-rewarding plan', steps: ['Log when vocalising happens to find the pattern and trigger.', 'Meet needs first: exercise, sniffing, play and food puzzles each day.', 'Reward quiet moments in situations where vocalising usually starts.', 'Teach an incompatible behaviour (go to mat, bring a toy) and reward it.', 'Avoid rewarding noise with attention; reward the first few seconds of quiet instead.'] } },
];

function classify(text, pet) {
  const t = text.toLowerCase();
  const serious = TOPICS.filter((x) => x.serious && x.re.test(t));
  const regular = TOPICS.filter((x) => !x.serious && x.re.test(t));
  const sudden = /\b(sudden\w*|out of nowhere|overnight|all of a sudden|started (recently|this week)|never (did|used to)|changed)\b/i.test(t);
  return { serious, topic: regular.find((x) => x.species.includes(pet.species)) || null, other: regular.find((x) => !x.species.includes(pet.species)) || null, sudden };
}

function memoryNotes(pet, text) {
  const t = text.toLowerCase();
  const keys = [/stranger|visitor|guest|people|unfamiliar/, /thunder|storm|firework|diwali|noise|vacuum/, /walk|routine|door|6 ?pm|evening/, /fetch|play|tug|sniff/];
  return (pet.memory || []).filter((m) => keys.some((k) => k.test(m.text.toLowerCase()) && (k.test(t) || /fear|trigger|personality/i.test(m.category))))
    .filter((m) => m.category !== 'Food preferences').slice(0, 4);
}

function referralCard(reasons, ctx) {
  return card('🧑‍⚕️ We recommend a professional', h('div', { class: 'stack' },
    h('p', {}, 'Please work with a ', h('strong', {}, 'certified behaviour professional'), ' who uses reward-based methods, or a ', h('strong', {}, 'veterinary behaviourist'), '. A vet check first helps rule out pain or illness.'),
    h('ul', { class: 'list small' }, reasons.map((r) => h('li', {}, r))),
    h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', onclick: () => ctx.navigate('#/vets') }, 'Find a vet or behaviourist'))), { class: 'co-referral' });
}

function progressChart(sessions) {
  const W = 320, H = 110, pad = 22, n = sessions.length;
  if (!n) return h('p', { class: 'small muted' }, 'Log a session to see the progress chart.');
  const slot = (W - pad) / Math.max(n, 6), bw = Math.max(10, Math.min(28, slot - 2));
  const y = (r) => H - pad - (r / 5) * (H - pad - 8);
  const bars = sessions.map((s, i) => {
    const x = pad + i * slot + (slot - bw) / 2, top = y(s.rating), hgt = H - pad - top;
    return `<g class="co-bar"><rect x="${x - 2}" y="0" width="${bw + 4}" height="${H - pad}" fill="transparent"/><path d="M${x},${H - pad} V${top + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H - pad} Z" fill="var(--primary)"/><title>${s.date}: rating ${s.rating}/5${s.note ? ' — ' + s.note.replace(/[<&"]/g, '') : ''}</title></g>`;
  }).join('');
  const grid = [1, 3, 5].map((r) => `<line x1="${pad}" x2="${W}" y1="${y(r)}" y2="${y(r)}" stroke="var(--line)" stroke-width="1"/><text x="${pad - 6}" y="${y(r) + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${r}</text>`).join('');
  return h('div', { class: 'co-chart', role: 'img', 'aria-label': `Session ratings: ${sessions.map((s) => `${s.date} ${s.rating} of 5`).join(', ')}`,
    html: `<svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMinYMid meet">${grid}${bars}<text x="${pad}" y="${H - 6}" font-size="10" fill="var(--muted)">Session rating (1–5), oldest → newest · hover a bar for details</text></svg>` });
}

export default function render(root, ctx) {
  const more = h('div', {});
  root.append(problemsCard(ctx), h('details', { class: 'card cp-more' }, h('summary', {}, 'Something else? Describe it & track progress'), more));
  return renderCoach(more, ctx);
}

function renderCoach(root, ctx) {
  const pet = store.pet;
  pet.training ||= [];
  root.classList.add('m-coach');

  const out = h('div', { class: 'stack', 'aria-live': 'polite' });
  const q = h('textarea', { rows: 3, placeholder: `Describe what ${pet.name} does — when, where, and what happens before and after.` });
  const plansBox = h('div', { class: 'stack' });

  const ask = (text) => {
    if (!text.trim()) { toast('Describe the behaviour first', 'warn'); return; }
    q.value = text;
    pet.chats ||= [];
    pet.chats.push({ at: new Date().toISOString(), module: 'coach', role: 'user', text });
    store.save();
    showAnswer(text);
  };

  function showAnswer(text) {
    out.innerHTML = '';
    const emergency = detectEmergency(text);
    if (emergency.length) out.append(emergencyBanner(emergency, pet.name));
    const { serious, topic, other, sudden } = classify(text, pet);
    const mem = memoryNotes(pet, text);

    const memCard = mem.length ? card(`What PetOS knows about ${pet.name}`, h('ul', { class: 'list' }, mem.map((m) =>
      h('li', { class: 'spread small' }, h('span', {}, h('span', { class: 'muted' }, `${m.category}: `), m.text), prov(m.source === 'ai' ? 'ai' : m.source === 'vet' ? 'vet' : 'owner'),
        m.source === 'ai' && !m.confirmed ? h('span', { class: 'pill pill-warn' }, 'unconfirmed') : null))), { class: 'co-memory' }) : null;

    if (serious.length) {
      out.append(card(`⚠️ ${serious.map((s) => s.title).join(' · ')}`, h('div', { class: 'stack' },
        h('p', {}, h('strong', {}, 'PetOS will not classify or explain aggression or severe distress from a text description. '),
          'These behaviours depend heavily on context and can carry safety risks, and they often have medical contributors.'),
        h('p', {}, 'For now, focus on safety:'),
        h('ul', { class: 'list' },
          h('li', {}, 'Avoid the situations that trigger it where you can; give space.'),
          h('li', {}, 'Do not punish growling, hissing or warning signals — they are communication, and suppressing them can make bites more likely.'),
          h('li', {}, 'Keep children and visitors separated from the pet until a professional has assessed the situation.')),
        h('p', { class: 'small' }, 'Helpful notes to bring to the professional:'),
        h('ul', { class: 'list small' }, CONTEXT_Q.map((c) => h('li', {}, c))),
        citeEl('aaha-behavior')), { action: prov('ai'), class: 'co-serious' }));
      out.append(referralCard(['Aggression or severe distress was described.', sudden ? 'The change sounds sudden — a vet check is important.' : 'Pain and illness can contribute to these behaviours.'], ctx));
      if (memCard) out.append(memCard);
      return;
    }

    if (!topic) {
      out.append(card('I need a bit more context', h('div', { class: 'stack' },
        other ? h('p', {}, `This sounds like a behaviour PetOS's coach only covers for ${other.species.join('/')}s, and ${pet.name} is a ${pet.species}.`) : null,
        h('p', { class: 'notice' }, ABSTAIN),
        h('p', {}, 'Answers to these questions would help:'),
        h('ul', { class: 'list' }, CONTEXT_Q.map((c) => h('li', {}, c))),
        h('p', { class: 'small muted' }, 'You can also record a short video of the behaviour in PetOS Vision.')), { action: prov('ai') }));
      out.append(medicalCard(sudden));
      if (memCard) out.append(memCard);
      return;
    }

    out.append(card(`Possible explanations — ${topic.title}`, h('div', { class: 'stack' },
      h('p', { class: 'small muted' }, 'AI interpretation of your description. These are possibilities, not a diagnosis — more than one may apply, or none.'),
      h('ol', { class: 'co-explain' }, topic.explanations.map((e) => h('li', {}, e))),
      mem.length ? h('p', { class: 'notice small' }, `Personalised: `, mem.map((m) => m.text).join(' '), ` ${mem.some((m) => /stranger|cautious/i.test(m.text)) && topic.id !== 'fear-strangers' ? 'Caution with unfamiliar people may also play a part.' : ''}`) : null,
      citeEl('aaha-behavior')), { action: prov('ai') }));

    out.append(card('Follow-up questions', h('div', { class: 'stack' },
      h('p', { class: 'small muted' }, 'Your answers help separate the possibilities above. Add them to your question and ask again.'),
      h('ul', { class: 'list' }, CONTEXT_Q.map((c) => h('li', {}, c)))), { action: prov('ai') }));

    const existing = pet.training.find((p) => p.title === topic.plan.title);
    out.append(card(`Training plan — ${topic.plan.title}`, h('div', { class: 'stack' },
      h('p', { class: 'pill pill-ok co-rb' }, '✓ Reward-based only — no punishment, no physical corrections, no aversive tools (shock, prong or spray collars).'),
      h('ol', { class: 'co-steps' }, topic.plan.steps.map((s) => h('li', {}, s))),
      h('p', { class: 'small muted' }, 'Keep sessions short (a few minutes), end on success, and go back a step if your pet seems stressed.'),
      citeEl('aaha-behavior'),
      h('div', { class: 'row' }, existing ? h('span', { class: 'pill' }, 'Plan already started — see below')
        : h('button', { class: 'btn btn-primary', onclick: (e) => {
          pet.training.unshift({ id: 't' + Date.now(), title: topic.plan.title, topic: topic.id, startedAt: today(), steps: topic.plan.steps.map((text) => ({ text, done: false })), sessions: [] });
          store.save(); store.audit(`Started training plan “${topic.plan.title}” for ${pet.name}`);
          store.addTimeline({ type: 'training', title: `Started training plan: ${topic.plan.title}`, source: 'owner' });
          e.target.replaceWith(h('span', { class: 'pill pill-ok' }, 'Plan started ✓')); renderPlans(); toast('Training plan started');
        } }, '▶ Start plan'))), { action: prov('ai') }));

    out.append(medicalCard(sudden));
    if (sudden) out.append(referralCard(['The behaviour change sounds sudden.'], ctx));
    if (memCard) out.append(memCard);
  }

  function medicalCard(sudden) {
    return card('🩺 Medical check', h('div', { class: 'stack' },
      h('p', {}, 'Pain, illness, hormonal changes and sensory decline can all change behaviour. ', sudden ? h('strong', {}, 'Because this change sounds sudden, please book a vet check before starting training. ') : 'If the behaviour is new or getting worse, a vet check is a good first step.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => ctx.navigate('#/vets') }, 'Talk to a vet')),
      citeEl('wsava-pain')), { action: prov('ai') });
  }

  function renderPlans() {
    plansBox.innerHTML = '';
    if (!pet.training.length) { plansBox.append(card('Training plans', h('p', { class: 'empty muted' }, `No active plans for ${pet.name}. Ask a question above and choose “Start plan”.`))); return; }
    for (const plan of pet.training) {
      plan.sessions ||= [];
      const done = plan.steps.filter((s) => s.done).length, pct = Math.round((done / plan.steps.length) * 100);
      const age = Math.floor((Date.now() - new Date(plan.startedAt || today()).getTime()) / DAY);
      const r = plan.sessions.map((s) => s.rating), first = r.slice(0, 3), last = r.slice(-3);
      const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
      const noProgress = age >= 21 && (r.length < 2 || avg(last) <= avg(first) || avg(last) <= 2.5);
      const rating = h('select', { 'aria-label': 'Session rating' }, [5, 4, 3, 2, 1].map((n) => h('option', { value: n }, `${n} — ${['', 'Struggled', 'Hard', 'OK', 'Good', 'Great'][n]}`)));
      rating.value = '3';
      const note = h('input', { type: 'text', placeholder: 'Note (optional) — e.g. calmer at the door today' });
      plansBox.append(card(plan.title, h('div', { class: 'stack' },
        h('div', { class: 'spread small' }, h('span', { class: 'muted' }, `Started ${plan.startedAt || '—'} · ${age} day${age === 1 ? '' : 's'} ago · ${plan.sessions.length} session${plan.sessions.length === 1 ? '' : 's'}`), h('strong', {}, `${pct}% of steps`)),
        h('div', { class: 'meter', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span', { style: { width: pct + '%' } })),
        h('ul', { class: 'list co-check' }, plan.steps.map((s) => h('li', {}, h('label', { class: 'row co-step' },
          h('input', { type: 'checkbox', checked: s.done, onchange: (e) => { s.done = e.target.checked; store.save(); renderPlans(); } }), h('span', { class: s.done ? 'co-done' : '' }, s.text))))),
        h('div', { class: 'co-log' },
          h('h4', {}, 'Log a session'),
          h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); plan.sessions.push({ date: today(), rating: +rating.value, note: note.value.trim() }); store.save(); store.audit(`Logged training session (${plan.title})`); toast('Session logged'); renderPlans(); } },
            rating, note, h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Save session'))),
        progressChart(plan.sessions.slice(-14)),
        plan.sessions.length ? h('details', { class: 'small' }, h('summary', {}, 'Session log (table view)'),
          h('table', { class: 'co-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Rating'), h('th', {}, 'Note'))),
            h('tbody', {}, plan.sessions.slice().reverse().map((s) => h('tr', {}, h('td', {}, s.date), h('td', {}, `${s.rating}/5`), h('td', {}, s.note || '—')))))) : null,
        noProgress ? referralCard([`No clear progress after ${age} days (3+ weeks) on this plan.`], ctx) : null,
        h('div', { class: 'row' }, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => {
          if (!confirm(`Remove the plan “${plan.title}” and its session log?`)) return;
          pet.training = pet.training.filter((p) => p !== plan); store.save(); store.audit(`Removed training plan “${plan.title}”`); renderPlans();
        } }, 'Remove plan'))), { action: prov('owner') }));
    }
  }

  const chips = (pet.species === 'cat'
    ? ['Why is my cat hiding?', 'My kitten keeps biting.', 'My cat is scared of strangers.', 'Why does my cat meow at night a lot?']
    : ['Why does my dog bark whenever someone comes home?', 'My puppy keeps biting.', 'My dog is scared of strangers.', 'My dog is scared of thunderstorms.']);
  const allChips = [...new Set([...chips, 'Why does my dog bark whenever someone comes home?', 'Why is my cat hiding?', 'My puppy keeps biting.', 'My dog is scared of strangers.'])];

  root.append(
    pageHeader('Behaviour & training coach', `Understand ${pet.name}'s behaviour and build reward-based habits.`,
      h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet')),
    h('p', { class: 'ai-notice' }, AI_NOTICE + ' The coach suggests possibilities and reward-based training; it never reads your pet’s mind.'),
    h('div', { class: 'grid-2 co-ask' },
      card('Ask about a behaviour', h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); ask(q.value); } },
        q,
        h('div', { class: 'row' }, allChips.map((c) => h('button', { type: 'button', class: 'chip', onclick: () => ask(c) }, c))),
        h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Ask the coach')))),
      card('Show, don’t tell', h('div', { class: 'stack' },
        h('p', {}, 'A short video of the behaviour (with what happened before and after) gives far better context than a description.'),
        h('button', { class: 'btn', onclick: () => ctx.navigate('#/vision') }, '🎥 Upload a behaviour video'),
        h('p', { class: 'small muted' }, 'Opens PetOS Vision. Videos stay on your device in this demo.')))),
    out,
    h('h2', { class: 'co-section' }, `${pet.name}'s training plans`),
    plansBox,
  );
  renderPlans();
}
