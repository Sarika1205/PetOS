// Common behaviour problems → short, reward-based plans (AVSAB humane-training principles). Search by your own words.
import { store } from './store.js';
import { h, toast } from './ui.js';

const P = [
  { id: 'plate', sp: 'dog', t: 'Licks plates / jumps at food while I serve', k: 'lick plate bowl food serve serving meal beg begging table dinner kitchen',
    steps: ['Pick a spot 2–3 m from where you prepare food. Put a mat or towel there.', 'Lure your dog onto the mat with a treat. Reward the moment all four paws are on it. Repeat 10 times.', 'Add “wait”: reward for staying 2 s, then 5 s, then 10 s. Step away and come back to reward.', 'Now practise while you pick up the bowl. If he gets up, calmly put the bowl back up and wait. No scolding.', 'Put the bowl down only while he’s on the mat, then say “OK” to release him to eat.'],
    dont: 'Never feed from your plate or let him lick it — every “win” undoes days of practice. Ask everyone at home to follow the same rule.', mins: 5 },
  { id: 'jump', sp: 'dog', t: 'Jumps on people', k: 'jump jumps jumping guests visitors greet greeting',
    steps: ['When he jumps, turn away and fold your arms — no talking, no touching.', 'The moment four paws are on the floor, calmly reward and pet him.', 'Teach “sit” for greetings: ask for sit before anyone says hello.', 'Practise with family coming through the door 5 times a day.'], dont: 'Don’t push him off or knee him — touch is a reward and can scare him.', mins: 5 },
  { id: 'leash', sp: 'dog', t: 'Pulls on the leash', k: 'pull pulls pulling leash lead walk walking',
    steps: ['Stand still the moment the leash goes tight. Wait.', 'When the leash loosens, say “yes” and walk on.', 'Reward often when he’s next to your leg (every few steps at first).', 'Change direction when he pulls ahead.'], dont: 'Avoid jerking the leash or choke chains.', mins: 10 },
  { id: 'bark', sp: 'dog', t: 'Barks at the door or visitors', k: 'bark barks barking door bell doorbell visitors noise',
    steps: ['Teach a “place” (bed/mat) away from the door with treats.', 'Ring the bell yourself softly; reward him for staying on the place.', 'Make the bell louder over days.', 'Reward the quiet moments — even 2 seconds.'], dont: 'Shouting sounds like barking along. Stay calm.', mins: 5 },
  { id: 'chew', sp: 'dog', t: 'Chews shoes or furniture', k: 'chew chews chewing shoes furniture destroy destroys',
    steps: ['Keep shoes and cables out of reach for now.', 'Give 2–3 safe chew toys and rotate them daily.', 'If he chews something wrong, swap it for a toy and praise when he takes it.', 'Give more exercise and sniffing — bored dogs chew more.'], dont: 'Don’t punish after the fact — he won’t connect it.', mins: 5 },
  { id: 'potty', sp: 'dog', t: 'Pees or poops inside', k: 'pee poop potty toilet house training indoor accident',
    steps: ['Take him out after waking, eating, playing and every 2 h (puppies).', 'Go to the same spot. Praise and treat right after he goes.', 'Supervise inside; if you can’t, use a small pen.', 'Clean accidents with an enzyme cleaner so the smell doesn’t draw him back.'], dont: 'Never rub his nose in it. If an adult dog suddenly has accidents, see a vet first — it can be medical.', mins: 0, vet: true },
  { id: 'nip', sp: 'dog', t: 'Nips or mouths hands', k: 'nip nips bite bites biting mouth mouthing hands puppy teeth',
    steps: ['When teeth touch skin, say “oops” and stop playing for 10 s.', 'Offer a tug toy instead of hands.', 'Play gently; end the game before he gets over-excited.'], dont: 'Don’t hold the mouth shut or hit. If biting is hard or with growling, contact a vet or behaviourist.', mins: 5 },
  { id: 'recall', sp: 'dog', t: 'Doesn’t come when called', k: 'come recall call called run away ignore',
    steps: ['Start indoors: say his name + “come”, reward with a high-value treat.', 'Never call him for something he dislikes (bath, leaving the park).', 'Practise on a long line outside.', 'Make coming back the best thing ever — party every time.'], dont: 'Don’t chase him — it becomes a game.', mins: 5 },
  { id: 'fear', sp: 'any', t: 'Scared of fireworks or thunder', k: 'fireworks diwali thunder crackers scared fear afraid hide shaking noise',
    steps: ['Make a safe den (covered crate or under a table) with a blanket.', 'Close windows and curtains; play TV or music to mask the noise.', 'Stay calm and let them hide — comforting is fine.', 'Weeks before festivals, play firework sounds very softly during meals and slowly raise the volume.'], dont: 'Never force them out or punish fear. For severe fear, ask your vet before the festival.', mins: 5, vet: true },
  { id: 'counter', sp: 'dog', t: 'Steals food from the counter', k: 'steal steals counter kitchen surf food',
    steps: ['Keep counters clear — stealing once is a big reward.', 'Teach “leave it”: treat in a closed hand, reward from the other hand when he backs off.', 'Practise “leave it” with food on the floor, then on a low table.', 'Use a baby gate for the kitchen while cooking.'], dont: '', mins: 5 },
  { id: 'scratch', sp: 'cat', t: 'Scratches furniture', k: 'scratch scratches scratching furniture sofa claws',
    steps: ['Put a tall, sturdy scratching post right next to the spot she uses.', 'Rub catnip or dangle a toy on the post; reward when she scratches it.', 'Cover the furniture spot with a throw or double-sided tape for a while.', 'Trim nails every 2–3 weeks.'], dont: 'Declawing is harmful — don’t.', mins: 3 },
  { id: 'litter', sp: 'cat', t: 'Pees outside the litter box', k: 'pee litter box outside urine spray',
    steps: ['See a vet first — this is often a bladder problem and can be urgent in male cats.', 'One box per cat plus one, in quiet places.', 'Scoop daily; unscented litter.', 'Clean accidents with an enzyme cleaner.'], dont: 'A male cat straining with little or no pee is an emergency.', mins: 0, vet: true },
  { id: 'pet-bite', sp: 'cat', t: 'Bites when I pet her', k: 'bite bites petting stroke stroking scratch hand',
    steps: ['Pet only cheeks and chin, for a few seconds.', 'Stop before her tail twitches or skin ripples.', 'Let her come to you; end on a good note.'], dont: 'Don’t pull away fast or punish — it builds fear.', mins: 2 },
];

export function problemsCard(ctx) {
  const pet = store.pet;
  const list = P.filter((x) => x.sp === 'any' || x.sp === pet.species);
  const input = h('input', { type: 'search', placeholder: `Describe the problem — e.g. “licks my plate when I serve food”` });
  const res = h('div', { class: 'cp-list' });
  const score = (x, q) => q.toLowerCase().split(/\W+/).filter((w) => w.length > 2 && x.k.includes(w)).length;
  function draw(q = '') {
    const ranked = q ? list.map((x) => [x, score(x, q)]).filter(([, s]) => s).sort((a, b) => b[1] - a[1]).map(([x]) => x) : list;
    res.replaceChildren(...(ranked.length ? ranked.map(item) : [h('div', { class: 'card' }, h('p', {}, 'No ready plan for that yet.'),
      h('button', { class: 'btn', onclick: () => { sessionStorage.setItem('petos.pendingAsk', `Training help: ${q}`); ctx.navigate('#/companion'); } }, 'Ask AI'))]));
  }
  function item(x) {
    return h('details', { class: 'card cp-item' }, h('summary', {}, x.t),
      h('ol', {}, x.steps.map((s) => h('li', {}, s))),
      x.dont ? h('p', { class: 'cp-dont' }, '✋ ', x.dont) : null,
      h('div', { class: 'row' },
        x.mins ? h('button', { class: 'btn btn-primary btn-sm', onclick: () => {
          pet.reminders ||= [];
          pet.reminders.push({ id: 'rm' + Date.now().toString(36), title: `Training: ${x.t} (${x.mins} min)`, date: new Date().toISOString().slice(0, 10), time: '18:00', repeat: 'daily', until: new Date(Date.now() + 21 * 864e5).toISOString().slice(0, 10) });
          store.save(); toast('Daily 6 pm reminder added for 3 weeks', 'ok');
        } }, `Remind me daily (${x.mins} min)`) : null,
        x.vet ? h('a', { class: 'btn btn-sm', href: '#/places' }, 'Find a vet') : null));
  }
  input.oninput = () => draw(input.value);
  draw();
  return h('section', { class: 'cp' }, h('h1', {}, `Train ${pet.name}`), input, res,
    h('p', { class: 'small muted' }, 'Reward-based methods, as recommended by the ', h('a', { href: 'https://avsab.org/resources/position-statements/', target: '_blank', rel: 'noopener' }, 'AVSAB'), '. Aggression or sudden changes → see a vet or certified behaviourist.'));
}
