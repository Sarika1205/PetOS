// PetOS — AI Pet Vision + Body Language & Emotion Intelligence.
// All media analysis here is a transparent ON-DEVICE HEURISTIC DEMO (canvas pixel statistics,
// frame differencing). It is not a trained vision model and never produces a diagnosis.
import { store } from '../store.js';
import { h, card, prov, pageHeader, toast, modal, emergencyBanner, dropzone, AI_NOTICE } from '../ui.js';
import { detectEmergency, retrieve, cite, ABSTAIN } from '../engine.js';

const DEMO_NOTE = 'On-device demo analysis — production uses a validated vision model. PetOS measures simple pixel statistics (brightness, colour, sharpness, motion); it does not recognise diseases.';
const PHOTO_LIMIT = 'A photo cannot confirm a disease, and a normal-looking image does not prove your pet is healthy.';

const FOCUS = {
  skin: {
    label: 'Skin & appearance', icon: '🩹', query: 'skin itch scratching redness hair loss rash flea',
    look: 'visible wounds, irritation, hair loss, swelling or parasites',
    interp: [
      'Reddish or patchy areas can be associated with skin irritation, scratching or licking — but also with lighting, natural skin and coat colour, or objects in the background.',
      'Hair loss or uneven coat can follow allergies, parasites, infection or normal seasonal shedding; a picture alone cannot tell these apart.',
      'A raised area could be swelling, a lump, a matted patch of fur or simply the angle of the photo.',
    ],
    follow: ['Is your pet scratching, licking or chewing this area?', 'How long has it looked like this, and is it getting bigger?', 'Is parasite (flea/tick) prevention up to date?', 'Is there any smell, discharge, heat or pain when touched?'],
    flags: ['a wound that is deep, gaping or bleeding heavily', 'swelling that grows quickly, especially of the face or throat', 'sudden widespread hives with breathing changes'],
    soon: /wound|cut|bleed|swell|lump|pus|discharge|smell|spread|raw|open|scab|bald|hot spot|worse/i,
  },
  eyes: {
    label: 'Eyes & ears', icon: '👁️', query: 'eyes ears face squint expression grimace discharge',
    look: 'eye appearance, squinting, discharge, ear redness or debris',
    interp: [
      'Redness around the eye or ear can be associated with irritation, allergy, infection or injury — or with camera flash and lighting.',
      'A partly closed eye in a photo may be a blink, a squint from bright light, or a sign of eye discomfort. One frame cannot tell which.',
      'Dark material in the ear could be wax, debris or a sign of mites or infection; only an otoscope exam can confirm.',
    ],
    follow: ['Is your pet squinting, pawing at the eye or rubbing its face?', 'Is there discharge — clear, yellow, green or bloody?', 'Is your pet shaking its head or tilting it to one side?', 'Has the eye changed colour or become cloudy?'],
    flags: ['an eye held shut, suddenly cloudy or bulging', 'an eye injury or something stuck in the eye', 'sudden head tilt with loss of balance'],
    soon: /eye|squint|cloud|discharge|shut|ear|shak|tilt|swell|red/i,
  },
  movement: {
    label: 'Movement', icon: '🦮', query: 'limping lameness pain posture stiff discomfort',
    look: 'limping, difficulty standing, unusual gait or posture',
    interp: [
      'Uneven weight-bearing or an unusual posture can be associated with discomfort in a limb, joint or back — but can also be a momentary stance captured mid-step.',
      'Reduced movement may reflect pain, tiredness, heat or simply a resting moment.',
      'Video gives far more information about gait than a still photo, and a vet exam is needed to locate the cause.',
    ],
    follow: ['Which leg seems affected, and is your pet putting weight on it?', 'Is it worse after rest, or after exercise?', 'Did anything happen — a fall, rough play, a long walk?', 'Any yelping when touched or when getting up?'],
    flags: ['inability to stand or walk', 'dragging legs or sudden weakness in the back legs', 'a leg held at an odd angle after an injury'],
    soon: /limp|lame|weight|stiff|yelp|cry|pain|fall|fell|drag|wobbl|stand/i,
  },
  behaviour: {
    label: 'Behaviour', icon: '🐾', query: 'behaviour restless anxiety scratching pain discomfort hiding',
    look: 'repetitive movement, scratching, restlessness or unusual inactivity',
    interp: [
      'Restlessness or repeated movements can be associated with discomfort, anxiety, boredom or a specific trigger in the environment.',
      'Unusual stillness may mean rest, tiredness, fear or not feeling well — context and your pet\'s usual pattern matter most.',
      'Behaviour changes are worth discussing with a vet, because pain and illness often show up first as behaviour.',
    ],
    follow: ['When did this behaviour start, and how often does it happen?', 'What happens just before it (visitors, noise, being left alone)?', 'Is your pet eating, drinking and toileting normally?', 'Has anything changed at home recently?'],
    flags: ['collapse, seizure or unresponsiveness', 'sudden aggression together with signs of pain', 'pacing with a swollen belly or unproductive retching'],
    soon: /pain|hid|aggress|bite|pac|restless|pant|days|worse|not himself|not herself|letharg/i,
  },
  feeding: {
    label: 'Feeding', icon: '🍽️', query: 'eating appetite food drinking not eating',
    look: 'eating behaviour, chewing difficulty, food rejection or drinking changes',
    interp: [
      'Leaving food can be associated with dental discomfort, nausea, stress, a food change or general illness.',
      'Chewing on one side or dropping food can be associated with mouth pain, but may also be a habit.',
      'Drinking much more or much less than usual is worth tracking — your daily logs help a vet interpret it.',
    ],
    follow: ['Is your pet refusing all food, or only its usual food?', 'Is it drinking normally?', 'Any vomiting, diarrhoea or lethargy?', 'Is it dropping food or chewing on one side?'],
    flags: ['not eating at all for more than a day (cats are at particular risk)', 'retching without bringing anything up, or a swollen belly', 'vomiting blood or black stools'],
    soon: /not eat|won'?t eat|hasn'?t eaten|refus|vomit|diarrh|drop|chew|drink|thirst|weight|days/i,
  },
};

const BL_STATES = ['Relaxed', 'Playful', 'Alert', 'Fearful', 'Stressed', 'Avoidant', 'Potentially uncomfortable'];
const K = { R: 'Relaxed', P: 'Playful', A: 'Alert', F: 'Fearful', S: 'Stressed', V: 'Avoidant', U: 'Potentially uncomfortable' };
// Signal weights: positive = supports, negative = conflicts. Compact form "R2 P1 F-1".
const W = (s) => Object.fromEntries(s.split(' ').map((t) => [K[t[0]], Number(t.slice(1))]));

const SIGNALS = {
  dog: [
    ['Ears', [['d-ear-neutral', 'Relaxed / natural position', 'R2 P1 F-1'], ['d-ear-forward', 'Forward and erect', 'A2 P1 R-1'], ['d-ear-back', 'Pinned flat back', 'F2 S1 V1 R-2'], ['d-ear-rotating', 'Rotating, flicking between sounds', 'A1 S1']]],
    ['Tail', [['d-tail-loose', 'Loose, wide or whole-body wag', 'P2 R1 F-1'], ['d-tail-high', 'High and stiff (may wag slowly)', 'A2 S1 R-2'], ['d-tail-tucked', 'Low or tucked between legs', 'F2 S1 V1 U1 R-2 P-2'], ['d-tail-neutral', 'Neutral, hanging relaxed', 'R2']]],
    ['Posture', [['d-post-loose', 'Loose, wiggly body', 'R2 P2 F-2'], ['d-post-bow', 'Play bow (front down, rear up)', 'P3 S-1'], ['d-post-stiff', 'Stiff or frozen', 'A2 S2 F1 R-2 P-1'], ['d-post-crouch', 'Crouched, lowered body', 'F2 V1 S1 R-1'], ['d-post-hunched', 'Hunched or reluctant to lie down', 'U3 S1 R-1']]],
    ['Facial expression', [['d-face-soft', 'Soft, open relaxed mouth', 'R2 P1 F-1'], ['d-face-closed', 'Tightly closed mouth', 'A1 S1 F1'], ['d-face-lick', 'Lip licking or yawning out of context', 'S2 F1 V1'], ['d-face-pant', 'Panting without heat or exercise', 'S2 U2 F1'], ['d-face-teeth', 'Lips pulled back / teeth showing', 'F2 S2 V1 R-2']]],
    ['Eye direction', [['d-eye-soft', 'Soft eyes, normal blinking', 'R2 P1'], ['d-eye-whale', 'Whites of eyes showing ("whale eye")', 'F2 S2 V1 R-2'], ['d-eye-stare', 'Hard, fixed stare', 'A2 S1 R-1'], ['d-eye-away', 'Looking away / averting gaze', 'V2 F1 S1']]],
    ['Movement', [['d-mov-bouncy', 'Bouncy, exaggerated movements', 'P3 R1'], ['d-mov-pacing', 'Pacing or restless', 'S2 U1 A1'], ['d-mov-slow', 'Slow or reluctant to move', 'U2 F1 P-2'], ['d-mov-tremble', 'Trembling or shaking', 'F2 S2 U1 R-2']]],
    ['Distance from people / animals', [['d-dist-approach', 'Approaches, seeks contact', 'R1 P2 V-2'], ['d-dist-keep', 'Keeps distance, moves away', 'V2 F1 P-1'], ['d-dist-hide', 'Hides behind owner or furniture', 'F2 V2 S1 R-2']]],
    ['Environment context', [['d-env-home', 'Familiar, quiet home', 'R1'], ['d-env-new', 'New place or visitors', 'A1 S1'], ['d-env-noise', 'Loud noises (thunder, fireworks)', 'F1 S1'], ['d-env-vet', 'Vet clinic or being handled', 'S1 F1 U1']]],
  ],
  cat: [
    ['Ears', [['c-ear-forward', 'Forward, neutral', 'R2 A1'], ['c-ear-side', 'Swivelled sideways ("airplane ears")', 'S2 F1 U1 R-1'], ['c-ear-flat', 'Flattened back against head', 'F2 S2 V1 R-2'], ['c-ear-rotating', 'Rotating towards sounds', 'A2']]],
    ['Tail', [['c-tail-up', 'Upright with a curved tip', 'R2 P1 F-2'], ['c-tail-wrapped', 'Wrapped around body while sitting', 'R1 S1 V1'], ['c-tail-low', 'Low or tucked under body', 'F2 S1 U1 R-1'], ['c-tail-lash', 'Lashing or thumping', 'S2 A1 R-2'], ['c-tail-puffed', 'Puffed-up fur on tail', 'F3 S2 R-2']]],
    ['Posture', [['c-post-loaf', 'Stretched out or belly showing', 'R3 F-2'], ['c-post-crouch', 'Crouched and tense', 'F2 S2 V1 R-2'], ['c-post-arch', 'Arched back, fur standing up', 'F3 S2 R-2'], ['c-post-hunched', 'Hunched sitting, not curled up', 'U3 S1 R-1'], ['c-post-stalk', 'Low stalking / pouncing at toys', 'P3']]],
    ['Facial expression', [['c-face-blink', 'Slow blinks, soft face', 'R3 F-1'], ['c-face-squint', 'Squinting with tense muzzle', 'U3 S1 R-1'], ['c-face-whisk', 'Whiskers pulled back flat', 'F2 S1'], ['c-face-hiss', 'Mouth open, hissing or spitting', 'F2 S2 V2 R-3']]],
    ['Eye direction', [['c-eye-soft', 'Half-closed, soft gaze', 'R2'], ['c-eye-dilated', 'Very dilated pupils (in normal light)', 'F2 A1 P1'], ['c-eye-stare', 'Fixed stare', 'A2 S1'], ['c-eye-away', 'Looking away', 'V2 R1']]],
    ['Movement', [['c-mov-knead', 'Kneading or rubbing against people/objects', 'R3 F-1'], ['c-mov-play', 'Chasing, batting, zoomies', 'P3'], ['c-mov-pacing', 'Restless pacing', 'S2 U1'], ['c-mov-still', 'Much less movement than usual', 'U2 F1 P-2']]],
    ['Distance from people / animals', [['c-dist-approach', 'Approaches, head-bunts', 'R2 P1 V-2'], ['c-dist-keep', 'Keeps distance', 'V2 F1'], ['c-dist-hide', 'Hiding (under furniture, high up)', 'F2 V2 S1 U1 R-2']]],
    ['Environment context', [['c-env-home', 'Familiar, quiet home', 'R1'], ['c-env-new', 'New place, visitors or new pet', 'A1 S1'], ['c-env-noise', 'Loud noises (vacuum, fireworks)', 'F1 S1'], ['c-env-vet', 'Carrier, vet clinic or handling', 'S1 F1 U1']]],
  ],
};

const STATE_NOTE = {
  Relaxed: 'Loose, soft body signals are often seen when a pet is at ease.',
  Playful: 'Bouncy, exaggerated or inviting movements are often seen in play.',
  Alert: 'Forward attention and stillness often accompany interest in something nearby.',
  Fearful: 'Lowered body, tucked tail and pinned ears are often associated with fear.',
  Stressed: 'Displacement behaviours (lip licking, yawning, pacing) are often associated with stress.',
  Avoidant: 'Turning away and increasing distance are often ways pets ask for space.',
  'Potentially uncomfortable': 'Hunched posture, squinting and reluctance to move can be associated with pain — worth a vet check.',
};

// Per-pet session cache so results survive the router re-rendering after store.save().
const cache = {};
const C = (pid) => (cache[pid] ||= { tab: 'photo', focus: 'skin', worry: '', results: {}, bl: new Set(), blSource: 'real life', blContext: '', blResult: null });
let activeStream = null;
const stopStream = () => { if (activeStream) { activeStream.getTracks().forEach((t) => t.stop()); activeStream = null; } };

// ---------- pixel statistics (the "demo heuristic") ----------
function measure(src, sw, sh) {
  const scale = Math.min(1, 256 / Math.max(sw, sh));
  const w = Math.max(8, Math.round(sw * scale)), hgt = Math.max(8, Math.round(sh * scale));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = hgt;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(src, 0, 0, w, hgt);
  const d = cx.getImageData(0, 0, w, hgt).data;
  const n = w * hgt, gray = new Float32Array(n);
  let sum = 0, sq = 0, red = 0, dark = 0, bright = 0, sat = 0, rs = 0, gs = 0, bs = 0;
  for (let i = 0, p = 0; p < n; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[p] = L; sum += L; sq += L * L; rs += r; gs += g; bs += b;
    if (r > 95 && r > g * 1.35 && r > b * 1.35) red++;
    if (L < 35) dark++; if (L > 240) bright++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); sat += mx ? (mx - mn) / mx : 0;
  }
  const mean = sum / n;
  let ls = 0, lq = 0, ln = 0;
  for (let y = 1; y < hgt - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    const lap = 4 * gray[p] - gray[p - 1] - gray[p + 1] - gray[p - w] - gray[p + w];
    ls += lap; lq += lap * lap; ln++;
  }
  const lapVar = ln ? lq / ln - (ls / ln) ** 2 : 0;
  const tcv = document.createElement('canvas'); const ts = Math.min(1, 220 / Math.max(sw, sh));
  tcv.width = Math.round(sw * ts); tcv.height = Math.round(sh * ts); tcv.getContext('2d').drawImage(src, 0, 0, tcv.width, tcv.height);
  const cast = rs / n - bs / n;
  return {
    width: sw, height: sh, brightness: mean, contrast: Math.sqrt(Math.max(0, sq / n - mean * mean)),
    redShare: red / n, darkShare: dark / n, brightShare: bright / n, saturation: sat / n, sharpness: lapVar,
    colourCast: Math.abs(cast) > 40 ? (cast > 0 ? 'warm (yellow/orange)' : 'cool (blue)') : null,
    gray, gw: w, gh: hgt, thumb: tcv.toDataURL('image/jpeg', 0.75),
  };
}
const diff = (a, b) => { if (!a || !b || a.gw !== b.gw || a.gh !== b.gh) return 0; let s = 0; for (let i = 0; i < a.gray.length; i++) s += Math.abs(a.gray[i] - b.gray[i]); return s / a.gray.length; };

function loadImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => { res(img); URL.revokeObjectURL(url); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('This image could not be read.')); };
    img.src = url;
  });
}
const seek = (v, t) => new Promise((res) => { let done = false; const fin = () => { if (!done) { done = true; v.removeEventListener('seeked', fin); res(); } }; v.addEventListener('seeked', fin); v.currentTime = t; setTimeout(fin, 2000); });

async function grabVideo(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('This video format could not be read by your browser.')); setTimeout(() => rej(new Error('Timed out reading the video.')), 15000); });
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    const pts = [0.1, 0.35, 0.6, 0.85].map((f) => dur * f);
    const frames = [];
    for (const t of pts) {
      await seek(v, t); const a = measure(v, v.videoWidth, v.videoHeight);
      await seek(v, Math.min(dur, t + 0.25)); const b = measure(v, v.videoWidth, v.videoHeight);
      frames.push({ t, stats: a, motion: diff(a, b) });
    }
    return { duration: dur, frames };
  } finally { URL.revokeObjectURL(url); }
}

const r1 = (x) => Math.round(x * 10) / 10;
const pct = (x) => `${Math.round(x * 100)}%`;
const brightWord = (b) => (b < 60 ? 'dark' : b < 95 ? 'somewhat dark' : b > 205 ? 'very bright / possibly over-exposed' : 'adequately lit');
const sharpWord = (s) => (s < 60 ? 'blurry' : s < 160 ? 'slightly soft' : 'reasonably sharp');
const motionWord = (m) => (m < 3 ? 'very little' : m < 9 ? 'moderate' : 'a lot of');

// ---------- report engine ----------
function buildReport({ kind, stats, video, focus, worry }) {
  const pet = store.pet, F = FOCUS[focus];
  const s = stats || video.frames[0].stats;
  const avg = (k) => (video ? video.frames.reduce((a, f) => a + f.stats[k], 0) / video.frames.length : s[k]);
  const brightness = avg('brightness'), sharp = avg('sharpness'), redShare = avg('redShare');
  const motion = video ? video.frames.reduce((a, f) => a + f.motion, 0) / video.frames.length : null;
  const emergency = worry ? detectEmergency(worry) : [];

  // 1. Observed — only measured things
  const observed = [
    `${kind === 'video' ? 'Video' : 'Image'} resolution: ${s.width} × ${s.height} px${Math.max(s.width, s.height) < 640 ? ' (low)' : ''}.`,
    `Overall lighting measured as ${brightWord(brightness)} (mean brightness ${Math.round(brightness)}/255, contrast ${Math.round(s.contrast)}).`,
    `Edge detail (Laplacian variance ${Math.round(sharp)}) suggests the ${kind === 'video' ? 'frames are' : 'image is'} ${sharpWord(sharp)}.`,
    `${pct(redShare)} of pixels are red-dominant${redShare > 0.12 ? ' — a noticeable share of reddish tones somewhere in the frame' : ''}.`,
  ];
  if (s.colourCast) observed.push(`The image has a ${s.colourCast} colour cast, which shifts how colours (including redness) appear.`);
  if (video) {
    observed.push(`Duration ${r1(video.duration)} s; ${video.frames.length} moments sampled (each compared with a frame 0.25 s later).`);
    observed.push(`Short-interval change between frames shows ${motionWord(motion)} movement (mean pixel change ${r1(motion)}). Per moment: ${video.frames.map((f) => `${r1(f.t)}s → ${motionWord(f.motion)}`).join(', ')}.`);
  }

  // 2. Interpretations (AI, hedged)
  const interp = [...F.interp];
  if (focus === 'skin' && redShare > 0.12) interp.unshift(`A relatively high share of reddish pixels (${pct(redShare)}) could reflect irritated skin — or a red background, toy, bedding, warm lighting or natural coat colour. PetOS cannot tell which part of the image is skin.`);
  if (focus === 'eyes' && redShare > 0.08) interp.unshift('Some reddish tones are present; around the eyes or ears this could be associated with irritation, but camera flash and lighting often cause the same effect.');
  if (video && (focus === 'movement' || focus === 'behaviour')) interp.unshift(motion < 3 ? 'Very little movement was measured. That could mean your pet was resting — or that it was reluctant to move. Your own observation of what was happening matters more than this number.' : motion > 9 ? 'A lot of frame-to-frame change was measured. That could reflect active movement or restlessness — or simply camera shake.' : 'Moderate movement was measured; the pattern of movement (e.g. favouring one leg) cannot be measured by this demo.');
  if (video && focus === 'feeding') interp.unshift('The video shows activity over time, but this demo cannot tell whether food was chewed, dropped or swallowed. Your description is the key evidence.');

  // 3. Limitations — from the actual stats
  const lim = [];
  if (brightness < 60) lim.push('The image is dark; details such as skin colour, wounds or discharge may be hidden.');
  if (brightness > 205 || s.brightShare > 0.15) lim.push('Bright or over-exposed areas can wash out redness, swelling or texture.');
  if (sharp < 60) lim.push('The image appears blurry, so fine detail (parasites, small wounds, eye surface) cannot be seen.');
  else if (sharp < 160) lim.push('The image is slightly soft; small details may be missed.');
  if (Math.max(s.width, s.height) < 640) lim.push('Low resolution limits what can be seen.');
  if (s.colourCast) lim.push(`A ${s.colourCast} colour cast changes how colours appear.`);
  if (kind !== 'video') lim.push('A single frame shows one moment from one angle — movement, behaviour and changes over time are not visible.');
  else lim.push('Only a few moments of the video were sampled; brief events may be missed, and camera shake can look like movement.');
  lim.push('The angle and distance are unknown, and PetOS cannot tell which part of the picture is your pet.');
  lim.push('Pixel statistics cannot identify a wound, parasite, lump or disease.');

  // 4. Follow-ups
  const evid = retrieve(`${F.query} ${worry || ''}`, pet.species, 3).filter((r) => r.applies).map((r) => r.doc);
  const follow = [...new Set([...F.follow, ...evid.flatMap((d) => d.followUps || [])])].slice(0, 6);

  // 5. Medical history check
  const relRe = { skin: /derm|skin|atop|itch|allerg|flea|coat/i, eyes: /eye|ear|otitis|conjunct/i, movement: /limp|joint|arthr|hip|leg|lame|cruciate/i, behaviour: /anx|fear|behav|storm|firework|pain/i, feeding: /appet|eat|breakfast|food|dental|gastr|vomit|allerg/i }[focus];
  const history = [];
  for (const c of pet.conditions || []) history.push({ text: `Condition on record: ${c}`, kind: 'vet', relevant: relRe.test(c) });
  for (const a of pet.allergies || []) history.push({ text: `Allergy: ${a}`, kind: /owner/i.test(a) ? 'owner' : 'vet', relevant: relRe.test(a) || focus === 'skin' || focus === 'feeding' });
  for (const m of pet.medications || []) history.push({ text: `Medication: ${m.name}${m.schedule ? ` (${m.schedule})` : ''}`, kind: m.source === 'vet' ? 'vet' : 'owner', relevant: relRe.test(m.name) });
  for (const t of (pet.timeline || []).slice(0, 12)) if (relRe.test(t.title)) history.push({ text: `${t.date}: ${t.title}`, kind: t.source === 'vet' ? 'vet' : t.source === 'ai' ? 'ai' : 'owner', relevant: true });
  for (const m of (pet.memory || []).filter((x) => x.confirmed)) if (relRe.test(m.text)) history.push({ text: `Memory (${m.category}): ${m.text}`, kind: m.source === 'vet' ? 'vet' : 'owner', relevant: true });
  const prior = (pet.analyses || []).filter((a) => a.focus === focus).slice(0, 2);
  for (const a of prior) history.push({ text: `Earlier PetOS ${a.kind} analysis (${a.at.slice(0, 10)}): ${a.level} — ${a.summary}`, kind: 'ai', relevant: true });

  // 6. Professional assessment
  const reasons = [];
  let level = 'Routine';
  if (emergency.length) { level = 'Urgent'; reasons.push(`Your description mentions possible emergency signs: ${emergency.join(', ')}.`); }
  else {
    if (worry && F.soon.test(worry)) { level = 'Soon'; reasons.push('Your description includes signs a vet should look at in person.'); }
    if (history.some((x) => x.relevant && x.kind === 'vet')) { if (level === 'Routine' && worry) level = 'Soon'; reasons.push(`${pet.name} has a vet-recorded history relevant to this area — your vet may want to know about changes.`); }
    if (focus === 'feeding' && pet.species === 'cat') reasons.push('Cats that stop eating can develop complications quickly; persistent food refusal needs prompt veterinary advice.');
    if (focus === 'skin' && redShare > 0.12 && level === 'Routine') reasons.push('Reddish tones were measured; if you also see redness on the skin itself, consider booking a check.');
    if (level === 'Routine') reasons.push('Nothing you described suggests urgency. Keep watching, and book a visit if it persists, spreads or your pet seems unwell.');
  }

  // Confidence — deliberately capped: images never give high confidence.
  let conf = kind === 'video' ? 55 : 45;
  if (sharp < 60) conf -= 15; else if (sharp < 160) conf -= 5;
  if (brightness < 60 || brightness > 205) conf -= 10;
  if (Math.max(s.width, s.height) < 640) conf -= 8;
  if (worry && worry.trim().length > 15) conf += 8;
  conf = Math.max(10, Math.min(kind === 'video' ? 65 : 55, conf));
  const confLabel = conf < 35 ? 'Low confidence' : 'Limited confidence';
  const confWhy = kind === 'video'
    ? `${confLabel} — a short clip shows more than a photo, but it can't show how ${pet.name} feels to the touch, smells, or behaves the rest of the day.`
    : `${confLabel} — a single photo can't show movement, texture, temperature, smell or how ${pet.name} reacts to touch.`;

  const summary = `${F.label}: ${brightWord(brightness)}, ${sharpWord(sharp)} ${kind}${video ? `, ${motionWord(motion)} movement` : ''}${worry ? `; owner concern: "${worry.slice(0, 80)}"` : ''}`;
  return {
    id: 'va' + Date.now(), at: new Date().toISOString(), kind, focus, worry, emergency, observed, interp, lim, follow, history, level, reasons,
    conf, confWhy, evidence: evid.map((d) => d.id), summary,
    thumbs: video ? video.frames.map((f) => ({ src: f.stats.thumb, t: f.t })) : [{ src: s.thumb }],
    numbers: { brightness: Math.round(brightness), sharpness: Math.round(sharp), redShare: r1(redShare * 100), motion: motion == null ? null : r1(motion), width: s.width, height: s.height },
  };
}

// ---------- UI ----------
export default function render(root, ctx) {
  const pet = store.pet;
  pet.analyses ||= [];
  const st = C(pet.id);
  const wrap = h('div', { class: 'm-vision' });
  root.append(wrap);
  const body = h('div', { class: 'vi-body' });
  const TABS = [['photo', '📷 Photo'], ['video', '🎬 Video'], ['live', '🔴 Live camera'], ['body', '🐕 Body language']];
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label]) => h('button', { class: `tab ${st.tab === id ? 'active' : ''}`, role: 'tab', 'aria-selected': String(st.tab === id), onclick: () => { stopStream(); st.tab = id; tabs.querySelectorAll('.tab').forEach((t, i) => { t.classList.toggle('active', TABS[i][0] === id); t.setAttribute('aria-selected', String(TABS[i][0] === id)); }); draw(); } }, label)));

  wrap.append(
    pageHeader(`${pet.avatar || ''} Pet Vision`, `Photo, video and body-language insights for ${pet.name} — observations first, interpretations clearly labelled.`,
      h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet')),
    h('div', { class: 'ai-notice' }, AI_NOTICE),
    h('div', { class: 'notice vi-demo' }, h('strong', {}, 'How this works: '), DEMO_NOTE),
    tabs, body);

  function draw() {
    body.replaceChildren();
    if (st.tab === 'photo' || st.tab === 'video') body.append(mediaTab(st.tab));
    else if (st.tab === 'live') body.append(liveTab());
    else body.append(bodyTab());
  }

  // ----- shared focus + worry controls
  function focusPicker() {
    const worry = h('textarea', { rows: 2, placeholder: `What worries you? e.g. "${pet.name} keeps scratching his left ear since yesterday"`, oninput: (e) => { st.worry = e.target.value; } });
    worry.value = st.worry;
    return h('div', { class: 'stack vi-focus' },
      h('div', { class: 'small muted' }, 'What should PetOS focus on?'),
      h('div', { class: 'row' }, Object.entries(FOCUS).map(([id, f]) => h('button', { class: `chip ${st.focus === id ? 'active' : ''}`, 'aria-pressed': String(st.focus === id), onclick: (e) => { st.focus = id; e.currentTarget.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.remove('active')); e.currentTarget.classList.add('active'); } }, `${f.icon} ${f.label}`))),
      h('label', { class: 'stack' }, h('span', { class: 'small muted' }, 'What worries you? (optional, but it helps)'), worry));
  }

  function mediaTab(kind) {
    const out = h('div', { class: 'vi-out' });
    const res = st.results[kind];
    const status = h('div', { class: 'small muted vi-status', 'aria-live': 'polite' });
    const zone = dropzone({
      accept: kind === 'photo' ? 'image/*' : 'video/*',
      label: kind === 'photo' ? 'Drop a photo or tap to choose' : 'Drop a short video (5–30 s) or tap to choose',
      hint: kind === 'photo' ? 'Good light, close-up and in focus works best. Processed on this device only.' : 'Keep the camera steady. Frames are sampled on this device only.',
      onFile: async (file) => {
        if (kind === 'photo' && !file.type.startsWith('image/')) return toast('Please choose an image file.', 'warn');
        if (kind === 'video' && !file.type.startsWith('video/')) return toast('Please choose a video file.', 'warn');
        status.textContent = kind === 'photo' ? 'Measuring image…' : 'Sampling frames from the video…';
        try {
          let r;
          if (kind === 'photo') { const img = await loadImage(file); r = buildReport({ kind, stats: measure(img, img.naturalWidth, img.naturalHeight), focus: st.focus, worry: st.worry }); }
          else { const video = await grabVideo(file); r = buildReport({ kind, video, focus: st.focus, worry: st.worry }); }
          store.audit(`Vision: ${kind} uploaded for on-device analysis (${FOCUS[st.focus].label})`);
          st.results[kind] = r; status.textContent = '';
          out.replaceChildren(report(r));
          out.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (err) { status.textContent = ''; toast(err.message || 'Could not analyse this file.', 'warn'); }
      },
    });
    if (res) out.append(report(res));
    return h('div', { class: 'stack' }, card(kind === 'photo' ? 'Analyse a photo' : 'Analyse a video clip', h('div', { class: 'grid-2 vi-input' }, zone, focusPicker()), {}), status, out);
  }

  // ----- the 7-step report
  function report(r) {
    const F = FOCUS[r.focus];
    const docs = r.evidence.map((id) => retrieve(F.query + ' ' + (r.worry || ''), pet.species, 5).find((x) => x.doc.id === id)?.doc).filter(Boolean);
    const step = (n, title, kindBadge, content) => h('li', { class: 'vi-step' }, h('div', { class: 'vi-num' }, n), h('div', { class: 'stack vi-step-body' }, h('div', { class: 'spread' }, h('h4', {}, title), kindBadge), content));
    const saved = pet.analyses.some((a) => a.id === r.id);
    const save = () => {
      if (pet.analyses.some((a) => a.id === r.id)) return true;
      pet.analyses.unshift({ id: r.id, at: r.at, kind: r.kind, focus: r.focus, level: r.level, confidence: r.conf, summary: r.summary, numbers: r.numbers, source: 'ai' });
      store.addTimeline({ type: 'ai', title: `${r.kind === 'video' ? 'Video' : 'Photo'} check (${F.label}) — ${r.level === 'Routine' ? 'monitor' : `vet visit ${r.level.toLowerCase()}`}`, source: 'ai' });
      store.audit(`Vision: ${r.kind} analysis saved to ${pet.name}'s record`);
      return true;
    };
    const levelCls = { Routine: 'pill-ok', Soon: 'pill-warn', Urgent: 'pill-alert' }[r.level];
    return h('div', { class: 'stack vi-report' },
      r.emergency.length ? emergencyBanner(r.emergency, pet.name) : null,
      card('Vision report', h('div', { class: 'stack' },
        h('div', { class: 'vi-summary' },
          h('div', { class: 'vi-thumbs' }, r.thumbs.map((t) => h('figure', {}, h('img', { src: t.src, alt: `${r.kind} frame${t.t != null ? ` at ${r1(t.t)} s` : ''}` }), t.t != null ? h('figcaption', { class: 'small muted' }, `${r1(t.t)} s`) : null))),
          h('div', { class: 'stack' },
            h('div', { class: 'row' }, h('span', { class: 'badge' }, `${F.icon} ${F.label}`), h('span', { class: `pill ${levelCls}` }, `Vet assessment: ${r.level}`), prov('device')),
            confMeter(r),
            h('p', { class: 'vi-limit-statement' }, '⚠️ ', PHOTO_LIMIT))),
        h('ol', { class: 'vi-steps' },
          step(1, 'What is visibly observable', prov('observed'), h('ul', { class: 'list' }, r.observed.map((o) => h('li', {}, o)),
            r.worry ? h('li', {}, prov('owner'), ' You said: “', r.worry, '”') : null)),
          step(2, 'Possible interpretations', prov('ai'), h('div', { class: 'stack' }, h('p', { class: 'small muted' }, 'Several explanations are possible. None of these is a diagnosis.'), h('ul', { class: 'list' }, r.interp.map((o) => h('li', {}, o))))),
          step(3, `${r.kind === 'video' ? 'Video' : 'Image'} limitations`, prov('device'), h('ul', { class: 'list' }, r.lim.map((o) => h('li', {}, o)))),
          step(4, 'Follow-up questions', null, h('ul', { class: 'list vi-q' }, r.follow.map((q) => h('li', {}, q)))),
          step(5, `Medical history check — ${pet.name}`, null, r.history.length
            ? h('ul', { class: 'list' }, r.history.map((x) => h('li', { class: x.relevant ? 'vi-rel' : '' }, prov(x.kind), ' ', x.text, x.relevant ? h('span', { class: 'pill pill-warn vi-relpill' }, `Relevant to ${F.label.toLowerCase()}`) : null)))
            : h('p', { class: 'muted' }, `No conditions, allergies or related history are recorded for ${pet.name}.`)),
          step(6, 'Is professional assessment recommended?', h('span', { class: `pill ${levelCls}` }, r.level), h('div', { class: 'stack' },
            h('div', { class: 'vi-levels' }, ['Routine', 'Soon', 'Urgent'].map((l) => h('span', { class: `vi-level ${l === r.level ? 'on ' + levelCls : ''}` }, l))),
            h('ul', { class: 'list' }, r.reasons.map((x) => h('li', {}, x))))),
          step(7, 'Emergency escalation', null, r.emergency.length
            ? h('p', {}, h('strong', {}, 'Emergency signs were mentioned — contact a veterinarian now (see the alert above).'))
            : h('div', { class: 'stack' }, h('p', {}, 'No emergency signs were mentioned in your description. Treat it as urgent and call a vet immediately if you see:'), h('ul', { class: 'list' }, F.flags.map((f) => h('li', {}, f)))))),
        h('div', { class: 'stack vi-evidence' },
          h('h4', {}, 'Trusted sources consulted'),
          docs.length ? h('ul', { class: 'list' }, docs.map((d) => h('li', {}, h('div', {}, cite(d)), h('div', { class: 'small muted' }, d.summary), h('div', { class: 'small' }, h('span', { class: 'badge' }, d.reviewStatus), ` · last verified ${d.lastVerified}`, d.url ? h('a', { href: d.url, target: '_blank', rel: 'noopener', class: 'vi-src' }, ' source ↗') : null))))
            : h('p', { class: 'muted' }, ABSTAIN)),
        h('div', { class: 'row vi-actions' },
          h('button', { class: 'btn btn-primary', disabled: saved, onclick: (e) => { save(); e.currentTarget.textContent = '✓ Saved to record'; e.currentTarget.disabled = true; toast(`Saved to ${pet.name}'s timeline as an AI interpretation.`, 'ok'); } }, saved ? '✓ Saved to record' : `Save to ${pet.name}'s record`),
          h('button', { class: 'btn', onclick: () => { save(); store.audit(`Vision: ${r.kind} analysis prepared to share with vet`); ctx.navigate('#/vets'); } }, '📤 Share with vet'),
          h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet'))), {}));
  }

  function confMeter(r) {
    return h('div', { class: 'vi-conf' },
      h('div', { class: 'spread small' }, h('strong', {}, 'How much can this tell us?'), h('span', { class: 'muted' }, `${r.conf}/100`)),
      h('div', { class: 'meter vi-meter', role: 'meter', 'aria-valuenow': r.conf, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Analysis confidence' }, h('span', { style: { width: `${r.conf}%` } })),
      h('p', { class: 'small' }, r.confWhy));
  }

  // ----- live camera
  function liveTab() {
    const out = h('div', { class: 'vi-out' });
    const stage = h('div', { class: 'vi-stage' });
    const res = st.results.live;
    const idle = () => {
      stage.replaceChildren(h('div', { class: 'empty stack' },
        h('div', { class: 'vi-cam-icon' }, '📹'),
        h('p', {}, `Point your camera at ${pet.name} and take a snapshot to analyse. Nothing is recorded or uploaded — frames are processed on this device.`),
        h('div', {}, h('button', { class: 'btn btn-primary', onclick: askConsent }, 'Start live camera'))));
    };
    const askConsent = () => modal('Allow camera access?', h('div', { class: 'stack' },
      h('p', {}, 'PetOS will turn on your camera so you can take snapshots of ', h('strong', {}, pet.name), ' for on-device analysis.'),
      h('ul', { class: 'list small' }, h('li', {}, 'A red LIVE indicator shows whenever the camera is on.'), h('li', {}, 'No video is recorded or uploaded. Only snapshots you take are analysed.'), h('li', {}, 'You can stop the camera at any time.'))),
    [{ label: 'Not now' }, { label: 'Allow camera', primary: true, onClick: start }]);
    const start = async () => {
      store.state.consent.camera = true; store.audit('Consent: camera enabled for live Pet Vision session');
      if (!navigator.mediaDevices?.getUserMedia) return toast('Live camera is not supported in this browser.', 'warn');
      try {
        stopStream();
        activeStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const video = h('video', { autoplay: true, playsinline: true, muted: true, class: 'vi-live-video', 'aria-label': 'Live camera preview' });
        video.srcObject = activeStream;
        const stop = () => { stopStream(); store.audit('Vision: live camera stopped'); idle(); };
        const snap = () => {
          if (!video.videoWidth) return toast('Camera is still starting…', 'info');
          const r = buildReport({ kind: 'live', stats: measure(video, video.videoWidth, video.videoHeight), focus: st.focus, worry: st.worry });
          store.audit('Vision: live snapshot analysed on-device');
          st.results.live = r; out.replaceChildren(report(r)); out.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        stage.replaceChildren(h('div', { class: 'vi-live' }, video,
          h('div', { class: 'vi-rec', role: 'status' }, h('span', { class: 'vi-dot' }), 'LIVE · camera on'),
          h('div', { class: 'vi-live-ctrl row' }, h('button', { class: 'btn btn-primary', onclick: snap }, '📸 Snapshot & analyse'), h('button', { class: 'btn btn-danger', onclick: stop }, '■ Stop camera'))));
      } catch (err) {
        store.audit('Vision: camera permission denied or unavailable');
        toast(err.name === 'NotAllowedError' ? 'Camera permission was denied. You can upload a photo instead.' : 'Could not start the camera.', 'warn');
      }
    };
    idle();
    if (res) out.append(report(res));
    return h('div', { class: 'stack' }, card('Live camera', h('div', { class: 'grid-2 vi-input' }, stage, focusPicker()), {}), out);
  }

  // ----- body language
  function bodyTab() {
    const sp = pet.species === 'cat' ? 'cat' : 'dog';
    const groups = SIGNALS[sp];
    const counter = h('span', { class: 'badge' });
    const out = h('div', { class: 'vi-out' });
    const upd = () => { counter.textContent = `${st.bl.size} signal${st.bl.size === 1 ? '' : 's'} selected`; };
    const ctxInput = h('input', { type: 'text', placeholder: 'Context, e.g. "Visitors arrived 10 minutes ago"', value: st.blContext, oninput: (e) => { st.blContext = e.target.value; } });
    const grid = h('div', { class: 'vi-bl-grid' }, groups.map(([g, items]) => h('fieldset', { class: 'vi-bl-group' }, h('legend', {}, g),
      h('div', { class: 'row' }, items.map(([id, label]) => h('button', { type: 'button', class: `chip ${st.bl.has(id) ? 'active' : ''}`, 'aria-pressed': String(st.bl.has(id)), onclick: (e) => { st.bl.has(id) ? st.bl.delete(id) : st.bl.add(id); e.currentTarget.classList.toggle('active'); e.currentTarget.setAttribute('aria-pressed', String(st.bl.has(id))); upd(); } }, label))))));
    upd();
    const srcSel = h('select', { onchange: (e) => { st.blSource = e.target.value; } }, ['real life', 'a photo', 'a video'].map((v) => h('option', { value: v, selected: st.blSource === v }, `Observed in ${v}`)));
    const run = () => { st.blResult = interpretBL(sp); out.replaceChildren(blReport(st.blResult)); out.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    if (st.blResult) out.append(blReport(st.blResult));
    return h('div', { class: 'stack' },
      card(`Body language checklist — ${sp === 'cat' ? 'cat 🐈' : 'dog 🐕'}`, h('div', { class: 'stack' },
        h('p', { class: 'muted' }, `Select every signal you actually saw on ${pet.name} at the same moment. PetOS combines them into possible states — it never reads ${pet.name}'s mind, and one signal alone isn't enough.`),
        h('div', { class: 'row' }, srcSel, ctxInput),
        grid,
        h('div', { class: 'spread' }, counter, h('div', { class: 'row' },
          h('button', { class: 'btn btn-ghost', onclick: () => { st.bl.clear(); st.blResult = null; draw(); } }, 'Clear'),
          h('button', { class: 'btn btn-primary', onclick: run }, 'Interpret signals')))), {}),
      out);
  }

  function interpretBL(sp) {
    const all = Object.fromEntries(SIGNALS[sp].flatMap(([g, items]) => items.map(([id, label, w]) => [id, { label, group: g, w: W(w) }])));
    const sel = [...st.bl].filter((id) => all[id]).map((id) => ({ id, ...all[id] }));
    const groupsUsed = new Set(sel.map((s) => s.group));
    const base = { at: new Date().toISOString(), species: sp, source: st.blSource, context: st.blContext, signals: sel.map((s) => s.label) };
    if (sel.length < 3) return { ...base, refused: true };
    const scores = BL_STATES.map((name) => {
      const sup = sel.filter((s) => (s.w[name] || 0) > 0), con = sel.filter((s) => (s.w[name] || 0) < 0);
      const score = Math.max(0, sup.reduce((a, s) => a + s.w[name], 0) + con.reduce((a, s) => a + s.w[name] * 0.75, 0));
      return { name, score, sup: sup.map((s) => s.label), con: con.map((s) => s.label) };
    });
    const total = scores.reduce((a, s) => a + s.score, 0) || 1;
    scores.forEach((s) => { s.share = s.score / total; });
    scores.sort((a, b) => b.score - a.score);
    const top = scores[0], second = scores[1];
    const mixed = !top.score || (second && second.score >= top.score * 0.8);
    return { ...base, refused: false, scores, top: top.name, mixed, onlyOneGroup: groupsUsed.size < 2, groups: groupsUsed.size };
  }

  function blReport(r) {
    if (r.refused) return card('Not enough signals', h('div', { class: 'stack' },
      h('p', {}, h('strong', {}, 'One signal alone isn\'t enough. '), `You selected ${r.signals.length} signal${r.signals.length === 1 ? '' : 's'}. A wagging tail, flattened ears or a yawn can each mean very different things depending on the rest of the body and the situation.`),
      h('p', { class: 'muted' }, 'Please select at least 3 signals from different parts of the body (ears, tail, posture, face, eyes, movement) plus the environment — then PetOS can suggest possible states.')), { class: 'vi-refuse' });
    const fears = (pet.memory || []).filter((m) => m.confirmed && /fear|trigger/i.test(m.category));
    const noisy = r.signals.some((s) => /noise|thunder|vacuum|firework/i.test(s));
    const docs = retrieve(`behaviour fear anxiety posture ears face expression ${r.scores.some((s) => s.name === 'Potentially uncomfortable' && s.share > 0.15) ? 'pain discomfort grimace' : ''}`, r.species, 4).filter((x) => x.applies).map((x) => x.doc);
    const uncomfortable = r.scores.find((s) => s.name === 'Potentially uncomfortable');
    const already = pet.analyses.some((a) => a.at === r.at && a.kind === 'body-language');
    return card('Possible states', h('div', { class: 'stack' },
      h('div', { class: 'row' }, prov('owner'), h('span', { class: 'small muted' }, `${r.signals.length} signals observed in ${r.source}${r.context ? ` · context: “${r.context}”` : ''}`), prov('ai')),
      h('p', {}, r.mixed
        ? h('span', {}, 'The signals are ', h('strong', {}, 'mixed'), ` — they fit more than one possible state about equally. Look at what happens next, and give ${pet.name} space if unsure.`)
        : h('span', {}, 'Taken together, these signals are ', h('em', {}, 'most consistent with'), ' a possibly ', h('strong', {}, r.top.toLowerCase()), ' state. This is an interpretation of body language, not a fact about how ', pet.name, ' feels.')),
      r.onlyOneGroup ? h('div', { class: 'notice small' }, 'All signals come from one body area. Adding signals from other areas (tail, posture, face) makes this more reliable.') : null,
      h('ol', { class: 'vi-bars' }, r.scores.filter((s) => s.score > 0 || s.con.length).map((s) => h('li', { class: 'vi-bar' },
        h('div', { class: 'spread' }, h('strong', {}, s.name), h('span', { class: 'small muted' }, s.score > 0 ? `${Math.round(s.share * 100)}% of signal weight` : 'not supported')),
        h('div', { class: 'meter' }, h('span', { style: { width: `${Math.round(s.share * 100)}%` } })),
        h('div', { class: 'small muted' }, STATE_NOTE[s.name]),
        s.sup.length ? h('div', { class: 'small vi-sup' }, h('span', { class: 'vi-k' }, '✓ Supporting: '), s.sup.join(' · ')) : null,
        s.con.length ? h('div', { class: 'small vi-con' }, h('span', { class: 'vi-k' }, '✗ Conflicting: '), s.con.join(' · ')) : null))),
      noisy && fears.length ? h('div', { class: 'notice' }, prov('owner'), ` ${pet.name}'s record notes: `, fears.map((m) => m.text).join(' ')) : null,
      uncomfortable && uncomfortable.share > 0.15 ? h('div', { class: 'notice' }, `Some signals can be associated with discomfort or pain. Pets often hide pain — if these signs persist or ${pet.name} is eating, moving or sleeping differently, ask your vet.`) : null,
      h('div', { class: 'stack vi-evidence' }, h('h4', {}, 'Trusted sources consulted'),
        docs.length ? h('ul', { class: 'list' }, docs.map((d) => h('li', {}, h('div', {}, cite(d)), h('div', { class: 'small' }, h('span', { class: 'badge' }, d.reviewStatus), ` · last verified ${d.lastVerified}`)))) : h('p', { class: 'muted' }, ABSTAIN)),
      h('p', { class: 'small muted' }, 'Body language depends on the individual, breed (ear and tail shape), context and what happens next. PetOS never states an emotion as fact.'),
      h('div', { class: 'row vi-actions' },
        h('button', { class: 'btn btn-primary', disabled: already, onclick: (e) => {
          pet.analyses.unshift({ id: 'bl' + Date.now(), at: r.at, kind: 'body-language', focus: 'behaviour', level: 'Routine', summary: `Signals ${r.mixed ? 'mixed' : `most consistent with possibly ${r.top.toLowerCase()}`} (${r.signals.length} signals, ${r.source})`, signals: r.signals, ranking: r.scores.slice(0, 3).map((s) => ({ state: s.name, share: Math.round(s.share * 100) })), source: 'ai' });
          store.audit(`Vision: body-language interpretation saved for ${pet.name}`);
          store.save();
          e.currentTarget.disabled = true; e.currentTarget.textContent = '✓ Saved'; toast('Saved as an AI interpretation (not a confirmed fact).', 'ok');
        } }, already ? '✓ Saved' : 'Save interpretation'),
        h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet'))), {});
  }

  draw();
  return () => stopStream();
}
