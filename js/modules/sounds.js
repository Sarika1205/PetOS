// PetOS — AI Pet Sound Intelligence.
// On-device acoustic feature extraction (Web Audio) + context-weighted, transparent heuristics.
// PetOS never translates animal sounds into words.
import { store } from '../store.js';
import { h, card, prov, pageHeader, toast, modal, emergencyBanner, dropzone, AI_NOTICE } from '../ui.js';
import { detectEmergency, cite, ABSTAIN } from '../engine.js';
import { KB } from '../kb.js';

const TYPES = ['Bark', 'Whine', 'Growl', 'Howl', 'Whimper', 'Cry/Meow', 'Purr', 'Hiss', 'Other'];
const VERB = { Bark: 'barking', Whine: 'whining', Growl: 'growling', Howl: 'howling', Whimper: 'whimpering', 'Cry/Meow': 'meowing', Purr: 'purring', Hiss: 'hissing', Other: 'vocalising' };
const CONTEXTS = [
  ['door', '🚪 Someone at door'], ['leaving', '👋 Owner leaving'], ['play', '🎾 Play'], ['meal', '🍽 Mealtime'],
  ['stranger', '🧍 Stranger'], ['vet', '🩺 Vet / handling'], ['storm', '⛈ Thunderstorm'], ['alone', '🏠 Alone'], ['night', '🌙 Night'],
];
const CTX_LABEL = Object.fromEntries(CONTEXTS.map(([k, l]) => [k, l.replace(/^\S+\s/, '')]));
const INTERP = ['Attention-seeking', 'Play/excitement', 'Fear or distress', 'Possible discomfort', 'Frustration', 'Separation-related', 'Territorial/warning'];
const NOT_TRANSLATE = "PetOS does not translate animal sounds into words. Vocalisations are context-dependent and can't reveal exact thoughts.";
const DEMO = 'On-device demo analysis — production uses a validated audio model.';
const MAX_SEC = 30;

// Object URLs live only for this browser session (never persisted).
const sessionUrls = new Map();

// ---------------------------------------------------------------- acoustic features
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

function dominantFreq(x, start, sr) {
  const N = 4096, re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N && start + i < x.length; i++) re[i] = x[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  fft(re, im);
  let best = 0, bi = 0;
  const lo = Math.floor((60 * N) / sr);
  for (let k = lo; k < N / 2; k++) { const m = re[k] * re[k] + im[k] * im[k]; if (m > best) { best = m; bi = k; } }
  return (bi * sr) / N;
}

// Normalised autocorrelation pitch (fundamental) + clarity (0..1) as a tonality estimate.
function pitchAt(x, start, sr) {
  const W = 1024, minLag = Math.floor(sr / 2000), maxLag = Math.min(Math.floor(sr / 80), W);
  if (start + W + maxLag > x.length) return null;
  let e0 = 0;
  for (let i = 0; i < W; i++) e0 += x[start + i] * x[start + i];
  if (e0 < 1e-6) return null;
  const rs = new Float32Array(maxLag + 2);
  let best = 0;
  for (let L = minLag; L <= maxLag + 1; L++) {
    let c = 0, e1 = 0;
    for (let i = 0; i < W; i++) { c += x[start + i] * x[start + i + L]; e1 += x[start + i + L] * x[start + i + L]; }
    rs[L] = c / Math.sqrt(e0 * e1 + 1e-12);
    if (L <= maxLag && rs[L] > best) best = rs[L];
  }
  // First local peak close to the global best avoids sub-harmonic (octave) errors.
  let lag = 0;
  for (let L = minLag + 1; L <= maxLag; L++) if (rs[L] >= 0.9 * best && rs[L] >= rs[L - 1] && rs[L] >= rs[L + 1]) { lag = L; break; }
  return lag ? { f0: sr / lag, clarity: Math.max(0, best) } : null;
}

export function analyseBuffer(buf) {
  const sr = buf.sampleRate, n = buf.length, x = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / buf.numberOfChannels; }
  let sum = 0, peak = 0;
  for (let i = 0; i < n; i++) { sum += x[i] * x[i]; const a = Math.abs(x[i]); if (a > peak) peak = a; }
  const rms = Math.sqrt(sum / (n || 1));
  const db = (v) => Math.max(-90, 20 * Math.log10(v + 1e-9));

  // Energy segmentation into vocal bursts (20 ms frames).
  const F = Math.round(sr * 0.02), frames = [];
  for (let i = 0; i + F <= n; i += F) { let s = 0; for (let j = 0; j < F; j++) s += x[i + j] * x[i + j]; frames.push(Math.sqrt(s / F)); }
  const sorted = [...frames].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)] || 0, maxF = sorted[sorted.length - 1] || 0;
  const thr = Math.max(median * 2.5, maxF * 0.18, 0.004);
  let bursts = [], cur = null;
  frames.forEach((e, i) => {
    if (e > thr) { if (cur && i - cur.end <= 3) cur.end = i; else { cur && bursts.push(cur); cur = { start: i, end: i }; } }
  });
  cur && bursts.push(cur);
  bursts = bursts.filter((b) => b.end - b.start + 1 >= 2).map((b) => ({ t0: (b.start * F) / sr, t1: ((b.end + 1) * F) / sr }));

  // Pitch / tonality on up to 60 voiced frames; dominant frequency at the loudest frame.
  const voiced = [];
  frames.forEach((e, i) => e > thr && voiced.push(i));
  const step = Math.max(1, Math.ceil(voiced.length / 60));
  const pitches = [], clar = [];
  for (let k = 0; k < voiced.length; k += step) {
    const p = pitchAt(x, voiced[k] * F, sr);
    if (p) { clar.push(p.clarity); if (p.clarity > 0.45) pitches.push(p.f0); }
  }
  const loud = frames.indexOf(maxF);
  const med = (a) => { if (!a.length) return 0; const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const duration = n / sr;
  const burstLens = bursts.map((b) => b.t1 - b.t0);
  return {
    duration: +duration.toFixed(2),
    rmsDb: +db(rms).toFixed(1),
    peakDb: +db(peak).toFixed(1),
    dominantHz: Math.round(loud >= 0 ? dominantFreq(x, loud * F, sr) : 0),
    pitchHz: Math.round(med(pitches)),
    bursts: bursts.length,
    repRate: +(bursts.length / (duration || 1)).toFixed(2),
    meanBurst: +((burstLens.reduce((a, b) => a + b, 0) / (burstLens.length || 1))).toFixed(2),
    voicedPct: Math.round((burstLens.reduce((a, b) => a + b, 0) / (duration || 1)) * 100),
    tonality: +(clar.length ? clar.reduce((a, b) => a + b, 0) / clar.length : 0).toFixed(2),
    _bursts: bursts,
  };
}

// Heuristic, transparent sound-type guess. Always shown as "AI guess — please confirm".
function guessType(f, species) {
  const pitch = f.pitchHz || f.dominantHz;
  if (!f.bursts) return 'Other';
  if (species === 'cat') {
    if (f.voicedPct > 60 && f.dominantHz < 350 && f.tonality < 0.55) return 'Purr';
    if (f.tonality < 0.3 && f.dominantHz > 1800) return 'Hiss';
    if (pitch < 300 && f.meanBurst > 0.6) return 'Growl';
    return 'Cry/Meow';
  }
  if (f.meanBurst > 1.2 && f.tonality > 0.5) return 'Howl';
  if (pitch < 300 && f.meanBurst > 0.5 && f.tonality < 0.55) return 'Growl';
  if (pitch > 550 && f.tonality > 0.55 && f.meanBurst >= 0.3) return 'Whine';
  if (pitch > 550 && f.tonality > 0.5) return 'Whimper';
  if (f.meanBurst < 0.45) return 'Bark';
  return 'Other';
}

// ---------------------------------------------------------------- interpretation
const BASE = {
  Bark: [3, 3, 2, 1, 2, 1, 4], Whine: [4, 1, 3, 3, 2, 3, 0], Growl: [0, 2, 3, 2, 2, 0, 4], Howl: [2, 1, 2, 1, 1, 4, 2],
  Whimper: [2, 0, 4, 4, 1, 2, 0], 'Cry/Meow': [4, 1, 2, 2, 2, 2, 0], Purr: [3, 2, 1, 1, 0, 0, 0], Hiss: [0, 0, 4, 2, 1, 0, 4], Other: [2, 2, 2, 2, 2, 1, 1],
};
const CTX_W = {
  door: [1, 1, 0, 0, 0, 0, 3], leaving: [1, 0, 2, 0, 2, 4, 0], play: [0, 4, 0, 0, 1, 0, 0], meal: [3, 1, 0, 0, 2, 0, 0],
  stranger: [0, 0, 3, 0, 0, 0, 3], vet: [0, 0, 3, 3, 1, 0, 1], storm: [0, 0, 4, 0, 0, 0, 0], alone: [1, 0, 2, 0, 2, 4, 0], night: [2, 0, 1, 1, 1, 1, 1],
};
const PAIN_RE = /yelp\w* (on|when) touch|touch\w*.*yelp|cries? (on|when) (touch|picked)|limp|pain|hurt|sore|won'?t (let|allow).*touch|flinch|guarding|hunched/i;

function interpret(type, ctx, f, notes) {
  const s = [...(BASE[type] || BASE.Other)];
  ctx.forEach((c) => CTX_W[c]?.forEach((w, i) => (s[i] += w)));
  if (f) {
    if (f.repRate > 1.2) { s[0] += 1; s[1] += 1; s[4] += 1; }
    if (f.tonality > 0.6 && (f.pitchHz || 0) > 500) { s[2] += 1; s[3] += 1; }
    if (f.tonality < 0.35 && (f.pitchHz || f.dominantHz) < 400) s[6] += 1;
  }
  const pain = PAIN_RE.test(notes || '');
  if (pain) s[3] += 5;
  const total = s.reduce((a, b) => a + b, 0) || 1;
  return { list: INTERP.map((label, i) => ({ label, pct: Math.round((s[i] / total) * 100) })).sort((a, b) => b.pct - a.pct), pain };
}

function joinOr(a) { return a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}`; }

function plainLanguage(pet, type, f, list, ctx) {
  const repeated = f && f.bursts >= 3 && f.repRate > 0.4;
  const top = list.slice(0, 3).map((i) => i.label.toLowerCase().replace('possible ', '').replace('/', ' or '));
  const where = ctx.length ? ` In the situation you selected (${ctx.map((c) => CTX_LABEL[c].toLowerCase()).join(', ')}), some interpretations are weighted more heavily.` : ' Adding the situation would make this much more informative.';
  return `${pet.name} is ${repeated ? 'repeatedly ' : ''}${VERB[type]}. This can occur with ${joinOr(top)}. Body language and the situation help distinguish these.${where}`;
}

// ---------------------------------------------------------------- examples
function seedExamples(pet) {
  const d = (n) => new Date(Date.now() - n * 864e5).toISOString();
  const F = (o) => ({ duration: 4, rmsDb: -24, peakDb: -6, dominantHz: 700, pitchHz: 650, bursts: 4, repRate: 1, meanBurst: 0.5, voicedPct: 50, tonality: 0.6, ...o });
  const dog = [
    { type: 'Whine', context: ['door', 'night'], at: d(2), features: F({ pitchHz: 820, dominantHz: 860, bursts: 6, repRate: 1.4, meanBurst: 0.6, tonality: 0.72 }) },
    { type: 'Whine', context: ['leaving'], at: d(9), features: F({ pitchHz: 760, dominantHz: 790, bursts: 3, repRate: 0.6, meanBurst: 0.8, tonality: 0.7 }) },
    { type: 'Bark', context: ['door', 'stranger'], at: d(16), features: F({ pitchHz: 420, dominantHz: 510, bursts: 8, repRate: 2.1, meanBurst: 0.22, tonality: 0.38, rmsDb: -14 }) },
    { type: 'Howl', context: ['alone'], at: d(30), features: F({ duration: 7, pitchHz: 540, dominantHz: 560, bursts: 2, repRate: 0.3, meanBurst: 2.4, tonality: 0.76 }) },
  ];
  const cat = [
    { type: 'Cry/Meow', context: ['meal'], at: d(1), features: F({ pitchHz: 640, dominantHz: 700, bursts: 5, repRate: 1.2, meanBurst: 0.5, tonality: 0.66 }) },
    { type: 'Purr', context: ['night'], at: d(6), features: F({ duration: 9, pitchHz: 0, dominantHz: 120, bursts: 1, repRate: 0.1, meanBurst: 8, voicedPct: 90, tonality: 0.3, rmsDb: -34 }) },
    { type: 'Cry/Meow', context: ['meal'], at: d(14), features: F({ pitchHz: 610, dominantHz: 680, bursts: 3, repRate: 0.7, meanBurst: 0.6, tonality: 0.64 }) },
    { type: 'Hiss', context: ['vet'], at: d(28), features: F({ duration: 2, pitchHz: 0, dominantHz: 3200, bursts: 1, repRate: 0.5, meanBurst: 1.1, tonality: 0.12, rmsDb: -20 }) },
  ];
  pet.sounds = (pet.species === 'cat' ? cat : dog).map((e, i) => ({ id: `ex${i}-${pet.id}`, example: true, notes: '', typeConfirmed: true, source: 'owner', ...e }));
  store.save();
}

// ---------------------------------------------------------------- drawing
function drawStatic(canvas, buf, bursts) {
  const dpr = window.devicePixelRatio || 1, W = canvas.clientWidth || 640, H = 120;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr);
  const css = getComputedStyle(canvas);
  const prim = css.getPropertyValue('--primary').trim() || '#4a7c74', acc = css.getPropertyValue('--accent').trim() || '#e07a5f';
  g.clearRect(0, 0, W, H);
  const d = buf.getChannelData(0), per = Math.max(1, Math.floor(d.length / W)), dur = buf.duration;
  g.globalAlpha = 0.14; g.fillStyle = acc;
  bursts.forEach((b) => g.fillRect((b.t0 / dur) * W, 0, ((b.t1 - b.t0) / dur) * W, H));
  g.globalAlpha = 1; g.fillStyle = prim;
  for (let px = 0; px < W; px++) {
    let mn = 1, mx = -1;
    for (let i = px * per; i < (px + 1) * per && i < d.length; i++) { const v = d[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    g.fillRect(px, H / 2 - mx * (H / 2 - 4), 1, Math.max(1, (mx - mn) * (H / 2 - 4)));
  }
  g.fillStyle = acc;
  bursts.forEach((b, i) => { const x = (b.t0 / dur) * W; g.fillRect(x, 0, 2, H); g.font = '10px system-ui'; g.fillText(String(i + 1), x + 4, 11); });
}

// ---------------------------------------------------------------- render
export default function render(root, ctx) {
  const pet = store.pet;
  pet.sounds ||= [];
  if (!pet.sounds.length) seedExamples(pet);

  let tab = 'analyse';
  let live = null; // { stream, ac, raf, rec, timer }
  let current = null; // { buf, features, url, source, name }
  let selectedCtx = [];
  let compareSel = [];

  const wrap = h('div', { class: 'm-sounds' });
  root.append(wrap);

  const stopLive = () => {
    if (!live) return;
    cancelAnimationFrame(live.raf); clearInterval(live.timer); clearTimeout(live.cap);
    try { live.rec.state !== 'inactive' && live.rec.stop(); } catch {}
    live.stream.getTracks().forEach((t) => t.stop());
    live.ac.close().catch(() => {});
    live = null;
  };

  const kbDoc = KB.find((d) => d.id === (pet.species === 'cat' ? 'mccomb-purr' : 'pongracz-barks'));
  const evidence = () => kbDoc ? h('div', { class: 'snd-cite small' },
    h('strong', {}, 'Evidence: '), cite(kbDoc),
    h('div', { class: 'muted' }, `${kbDoc.reviewStatus} · last verified ${kbDoc.lastVerified}`),
    kbDoc.url ? h('a', { href: kbDoc.url, target: '_blank', rel: 'noopener' }, 'Source ↗') : null)
    : h('p', { class: 'muted small' }, ABSTAIN);

  function draw() {
    wrap.replaceChildren(
      pageHeader('🔊 Sound Intelligence', `Record or upload ${pet.name}'s vocalisations to track patterns over time.`,
        h('a', { class: 'btn btn-ghost', href: '#/vets', onclick: (e) => { e.preventDefault(); ctx.navigate('#/vets'); } }, '🩺 Talk to a vet')),
      h('div', { class: 'snd-fixed-notice', role: 'note' }, h('span', { class: 'snd-ni' }, 'ⓘ'), h('div', {}, h('strong', {}, NOT_TRANSLATE), h('div', { class: 'small muted' }, `${DEMO} ${AI_NOTICE}`))),
      h('div', { class: 'tabs', role: 'tablist' },
        [['analyse', '🎙 Record & analyse'], ['history', `📚 History & compare (${pet.sounds.length})`]].map(([k, l]) =>
          h('button', { class: `tab ${tab === k ? 'active' : ''}`, role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; draw(); } }, l))),
      tab === 'analyse' ? analyseView() : historyView());
  }

  // ---------- capture
  function askConsent() {
    modal('Allow microphone for this recording?', h('div', { class: 'stack' },
      h('p', {}, `PetOS will record up to ${MAX_SEC} seconds of audio only after you press Start, with a visible REC indicator. You can stop at any time.`),
      h('ul', { class: 'small' },
        h('li', {}, 'Audio is analysed on this device. Raw audio is not saved — only the measured features and your labels.'),
        h('li', {}, 'Playback is available only during this browser session.'),
        h('li', {}, 'You can delete any saved entry from History.'))),
      [{ label: 'Cancel' }, { label: 'Allow & start recording', primary: true, onClick: startRec }]);
  }

  async function startRec() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { toast('Microphone unavailable or permission denied.', 'warn'); store.audit('Sound: microphone permission denied'); return; }
    store.state.consent.microphone = true;
    store.audit(`Sound: microphone consent granted, recording started for ${pet.name}`);
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const an = ac.createAnalyser(); an.fftSize = 2048;
    ac.createMediaStreamSource(stream).connect(an);
    const chunks = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const t0 = Date.now();
    live = { stream, ac, rec, raf: 0, timer: 0 };
    rec.onstop = async () => {
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      stopLive();
      await loadBlob(blob, 'Microphone recording');
    };
    rec.start();
    draw();
    const canvas = wrap.querySelector('.snd-live canvas'), timeEl = wrap.querySelector('.snd-time'), lvl = wrap.querySelector('.snd-level > span');
    const g = canvas.getContext('2d'), data = new Uint8Array(an.fftSize);
    const loop = () => {
      if (!live) return;
      an.getByteTimeDomainData(data);
      const W = canvas.width = canvas.clientWidth, H = canvas.height = 90;
      g.clearRect(0, 0, W, H); g.lineWidth = 2; g.strokeStyle = getComputedStyle(canvas).getPropertyValue('--danger').trim() || '#c0392b';
      g.beginPath(); let s = 0;
      for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; s += v * v; const x = (i / data.length) * W, y = H / 2 + v * (H / 2 - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      lvl.style.width = `${Math.min(100, Math.sqrt(s / data.length) * 300)}%`;
      live.raf = requestAnimationFrame(loop);
    };
    loop();
    live.timer = setInterval(() => { const sec = (Date.now() - t0) / 1000; timeEl.textContent = `${sec.toFixed(1)}s / ${MAX_SEC}s`; }, 100);
    live.cap = setTimeout(() => live?.rec.stop(), MAX_SEC * 1000);
  }

  async function loadBlob(blob, source) {
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const buf = await ac.decodeAudioData(await blob.arrayBuffer());
      ac.close().catch(() => {});
      if (buf.duration > 120) { toast('Please use a clip shorter than 2 minutes.', 'warn'); return; }
      const features = analyseBuffer(buf);
      current = { buf, features, url: URL.createObjectURL(blob), source, guess: guessType(features, pet.species) };
      current.type = current.guess; selectedCtx = [];
      tab = 'analyse'; draw();
    } catch { toast('Could not decode this audio file. Try WAV, MP3, M4A or WebM.', 'warn'); draw(); }
  }

  function captureCard() {
    if (live) {
      return card('Recording', h('div', { class: 'snd-live stack' },
        h('div', { class: 'spread' },
          h('span', { class: 'snd-rec', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'snd-dot' }), 'REC'),
          h('span', { class: 'snd-time' }, `0.0s / ${MAX_SEC}s`)),
        h('canvas', { 'aria-label': 'Live waveform' }),
        h('div', { class: 'meter snd-level', 'aria-label': 'Input level' }, h('span', { style: 'width:0%' })),
        h('button', { class: 'btn btn-danger', onclick: () => live?.rec.stop() }, '■ Stop recording')), { class: 'snd-recording' });
    }
    return card('Capture a sound', h('div', { class: 'grid-2 snd-capture' },
      h('button', { class: 'snd-mic', onclick: askConsent },
        h('span', { class: 'snd-mic-icon' }, '🎙'), h('strong', {}, 'Record with microphone'),
        h('span', { class: 'muted small' }, `Up to ${MAX_SEC}s · asks for consent first`)),
      dropzone({ accept: 'audio/*', label: 'Upload an audio clip', hint: 'WAV, MP3, M4A, WebM · analysed on-device', onFile: (file) => { store.audit(`Sound: audio file uploaded for ${pet.name}`); loadBlob(file, file.name); } })),
      { action: h('span', { class: 'muted small' }, '🔒 Never auto-records') });
  }

  function analyseView() {
    const out = h('div', { class: 'stack' }, captureCard());
    if (!current) {
      out.append(h('div', { class: 'empty' }, h('p', {}, `Capture ${pet.name}'s sound to see acoustic measurements, possible interpretations and how it compares with ${pet.name}'s own history.`)));
      return out;
    }
    const f = current.features;
    const canvas = h('canvas', { class: 'snd-wave', 'aria-label': `Waveform with ${f.bursts} vocal bursts marked` });
    requestAnimationFrame(() => drawStatic(canvas, current.buf, f._bursts));
    const stat = (v, l) => h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, v), h('div', { class: 'stat-label' }, l));
    out.append(card('Acoustic measurements', h('div', { class: 'stack' },
      h('div', { class: 'row' }, prov('observed'), h('span', { class: 'muted small' }, `Source: ${current.source} · ${DEMO}`)),
      canvas,
      current.url ? h('audio', { controls: true, src: current.url, class: 'snd-audio' }) : null,
      h('div', { class: 'snd-stats' },
        stat(`${f.duration}s`, 'Duration'), stat(`${f.rmsDb} dB`, 'Loudness (RMS)'), stat(`${f.peakDb} dB`, 'Peak level'),
        stat(f.pitchHz ? `${f.pitchHz} Hz` : '—', 'Pitch estimate'), stat(`${f.dominantHz} Hz`, 'Dominant frequency'),
        stat(f.bursts, 'Vocal bursts'), stat(`${f.repRate}/s`, 'Repetition rate'), stat(`${f.meanBurst}s`, 'Mean burst length'),
        stat(`${Math.round(f.tonality * 100)}%`, 'Tonality (est.)')),
      h('p', { class: 'small muted' }, 'dB values are relative to digital full scale (0 dB = maximum), not sound pressure. Microphone, distance and background noise strongly affect every measurement.'))));

    // Context form
    const notes = h('textarea', { rows: 2, placeholder: 'e.g. tail tucked, ears back, yelped when I touched his hip, pacing…' });
    notes.value = current.notes || '';
    const sel = h('select', { 'aria-label': 'Sound type', onchange: (e) => { current.type = e.target.value; } }, TYPES.map((t) => h('option', { value: t, selected: t === current.type }, t)));
    const ctxRow = h('div', { class: 'row' }, CONTEXTS.map(([k, l]) => h('button', {
      class: `chip ${selectedCtx.includes(k) ? 'active' : ''}`, 'aria-pressed': String(selectedCtx.includes(k)),
      onclick: (e) => { selectedCtx = selectedCtx.includes(k) ? selectedCtx.filter((x) => x !== k) : [...selectedCtx, k]; e.currentTarget.classList.toggle('active'); e.currentTarget.setAttribute('aria-pressed', String(selectedCtx.includes(k))); },
    }, l)));
    out.append(card('Your context', h('div', { class: 'stack' },
      h('label', { class: 'stack snd-field' }, h('span', {}, h('strong', {}, 'Sound type '), h('span', { class: 'badge prov-ai' }, `AI guess: ${current.guess} — please confirm`)), sel),
      h('div', { class: 'stack snd-field' }, h('strong', {}, 'What was happening?'), ctxRow),
      h('label', { class: 'stack snd-field' }, h('span', {}, h('strong', {}, 'Body language notes '), h('span', { class: 'muted small' }, '(optional)')), notes),
      h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', onclick: () => { current.notes = notes.value; current.interpreted = true; draw(); } }, 'Interpret with this context')))));

    if (current.interpreted) out.append(...interpretation());
    return out;
  }

  function interpretation() {
    const f = current.features, type = current.type;
    const { list, pain } = interpret(type, selectedCtx, f, current.notes);
    const emerg = detectEmergency(current.notes || '');
    const blocks = [];
    if (emerg.length) blocks.push(emergencyBanner(emerg, pet.name));
    const body = h('div', { class: 'stack' },
      h('div', { class: 'row' }, prov('observed'), prov('owner'), prov('ai')),
      h('p', { class: 'snd-plain' }, plainLanguage(pet, type, f, list, selectedCtx)),
      pain ? h('div', { class: 'notice snd-vet' },
        h('strong', {}, '🩺 Your notes mention signs that can be linked to pain. '),
        `A vocalisation when ${pet.name} is touched or moves can be a sign of discomfort. Please arrange a veterinary assessment rather than relying on sound analysis.`,
        h('div', { class: 'row', style: 'margin-top:.5rem' }, h('button', { class: 'btn btn-primary btn-sm', onclick: () => ctx.navigate('#/vets') }, 'Talk to a vet'))) : null,
      h('ul', { class: 'snd-bars' }, list.map((i) => h('li', {},
        h('div', { class: 'spread' }, h('span', {}, i.label), h('span', { class: 'muted small' }, `${i.pct}%`)),
        h('div', { class: 'meter' }, h('span', { style: `width:${Math.min(100, i.pct * 2.2)}%` }))))),
      h('p', { class: 'small muted' }, 'Bars show relative weighting from the sound type you confirmed, the situation and the measured features — not a probability and not a reading of emotion. A single sound is never enough to infer how a pet feels.'),
      evidence(),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', onclick: save }, '💾 Save to vocalisation history'),
        h('button', { class: 'btn', onclick: () => ctx.navigate('#/vision') }, '🎥 Add video for context'),
        h('button', { class: 'btn btn-ghost', onclick: () => ctx.navigate('#/vets') }, '🩺 Talk to a vet')));
    blocks.push(card('Possible interpretations', body, { action: prov('ai') }));
    return blocks;
  }

  function save() {
    const { _bursts, ...features } = current.features;
    const { list } = interpret(current.type, selectedCtx, current.features, current.notes);
    const entry = {
      id: 's' + Date.now(), at: new Date().toISOString(), type: current.type, typeConfirmed: true, aiGuess: current.guess,
      context: [...selectedCtx], notes: current.notes || '', features, interpretations: list.slice(0, 3), source: 'owner', example: false,
    };
    if (current.url) sessionUrls.set(entry.id, current.url);
    pet.sounds.unshift(entry);
    store.save();
    store.audit(`Sound: saved ${current.type.toLowerCase()} recording features for ${pet.name}`);
    store.addTimeline({ type: 'observation', title: `${current.type} recorded${selectedCtx.length ? ` (${selectedCtx.map((c) => CTX_LABEL[c]).join(', ')})` : ''}`, source: 'owner' });
    toast('Saved. Raw audio stays in this session only.', 'ok');
    current = null; tab = 'history'; draw();
  }

  // ---------- history & compare
  function historyView() {
    const sounds = [...pet.sounds].sort((a, b) => b.at.localeCompare(a.at));
    const out = h('div', { class: 'stack' });
    out.append(h('p', { class: 'notice small' }, '🔒 Only acoustic features, your labels and context are saved. Raw audio is never stored — playback works only for recordings made in this browser session.'));
    out.append(patternsCard(sounds));
    if (!sounds.length) { out.append(h('div', { class: 'empty' }, 'No recordings yet.')); return out; }
    out.append(card('Vocalisation history', h('ul', { class: 'list snd-hist' }, sounds.map((s) => {
      const url = sessionUrls.get(s.id), on = compareSel.includes(s.id);
      return h('li', { class: on ? 'sel' : '' },
        h('div', { class: 'spread' },
          h('div', {},
            h('strong', {}, s.type), ' ', s.example ? h('span', { class: 'badge snd-example' }, 'example') : prov('owner'),
            h('div', { class: 'muted small' }, `${new Date(s.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · ${s.context.map((c) => CTX_LABEL[c]).join(', ') || 'no context'} · ${s.features.duration}s · ${s.features.bursts} bursts`)),
          h('div', { class: 'row' },
            h('label', { class: 'chip snd-cmp' }, h('input', { type: 'checkbox', checked: on, onchange: () => toggleCmp(s.id) }), 'Compare'),
            h('button', { class: 'btn btn-sm btn-ghost', 'aria-label': 'Delete recording', onclick: () => del(s) }, '🗑'))),
        url ? h('audio', { controls: true, src: url, class: 'snd-audio' }) : h('div', { class: 'muted small' }, s.example ? 'Example entry — no audio.' : 'Audio not available (not stored after the session ended).'),
        s.notes ? h('div', { class: 'small' }, prov('owner'), ' ', s.notes) : null);
    })), { action: h('span', { class: 'muted small' }, 'Select two to compare') }));
    if (compareSel.length === 2) out.append(compareCard(compareSel.map((id) => pet.sounds.find((s) => s.id === id)).filter(Boolean), sounds));
    return out;
  }

  function toggleCmp(id) {
    compareSel = compareSel.includes(id) ? compareSel.filter((x) => x !== id) : [...compareSel, id].slice(-2);
    draw();
  }

  function del(s) {
    modal('Delete this entry?', h('p', {}, `Remove the ${s.type.toLowerCase()} entry from ${new Date(s.at).toLocaleDateString()}? This cannot be undone.`), [
      { label: 'Cancel' },
      { label: 'Delete', primary: true, onClick: () => {
        pet.sounds = pet.sounds.filter((x) => x.id !== s.id);
        const u = sessionUrls.get(s.id); if (u) { URL.revokeObjectURL(u); sessionUrls.delete(s.id); }
        compareSel = compareSel.filter((x) => x !== s.id);
        store.save(); store.audit(`Sound: deleted ${s.type.toLowerCase()} entry for ${pet.name}`); toast('Entry deleted', 'ok'); draw();
      } }]);
  }

  function compareCard([a, b], all) {
    const rows = [['Type', (s) => s.type], ['Date', (s) => new Date(s.at).toLocaleDateString()], ['Context', (s) => s.context.map((c) => CTX_LABEL[c]).join(', ') || '—'],
      ['Duration', (s) => `${s.features.duration}s`], ['Loudness (RMS)', (s) => `${s.features.rmsDb} dB`], ['Pitch estimate', (s) => s.features.pitchHz ? `${s.features.pitchHz} Hz` : '—'],
      ['Dominant freq.', (s) => `${s.features.dominantHz} Hz`], ['Bursts', (s) => s.features.bursts], ['Repetition rate', (s) => `${s.features.repRate}/s`],
      ['Mean burst', (s) => `${s.features.meanBurst}s`], ['Tonality', (s) => `${Math.round(s.features.tonality * 100)}%`]];
    const typical = (s) => {
      const same = all.filter((x) => x.type === s.type && x.id !== s.id);
      if (!same.length) return `No other ${s.type.toLowerCase()} entries yet to form ${pet.name}'s typical pattern.`;
      const avg = (k) => same.reduce((t, x) => t + (x.features[k] || 0), 0) / same.length;
      const diff = (k, label, unit = '') => { const v = s.features[k], m = avg(k); if (!m) return null; const p = Math.round(((v - m) / m) * 100); return Math.abs(p) < 15 ? `${label} similar to usual` : `${label} ${p > 0 ? 'higher' : 'lower'} than usual (${v}${unit} vs ~${m.toFixed(1)}${unit})`; };
      return [diff('repRate', 'repetition', '/s'), diff('pitchHz', 'pitch', ' Hz'), diff('meanBurst', 'burst length', 's')].filter(Boolean).join(' · ') + ` — vs ${same.length} other ${s.type.toLowerCase()} entr${same.length > 1 ? 'ies' : 'y'}.`;
    };
    return card('Compare recordings', h('div', { class: 'stack' },
      h('div', { class: 'snd-table-wrap' }, h('table', { class: 'snd-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Feature'), h('th', {}, 'A'), h('th', {}, 'B'))),
        h('tbody', {}, rows.map(([l, fn]) => h('tr', {}, h('th', {}, l), h('td', {}, String(fn(a))), h('td', {}, String(fn(b)))))))),
      h('div', { class: 'small' }, prov('observed'), h('p', {}, h('strong', {}, 'A vs typical: '), typical(a)), h('p', {}, h('strong', {}, 'B vs typical: '), typical(b))),
      h('p', { class: 'muted small' }, 'Different microphones, distances and rooms change these numbers. Treat differences as prompts to observe, not conclusions.')));
  }

  function patternsCard(sounds) {
    const now = Date.now(), wk = 7 * 864e5;
    const byType = {};
    sounds.forEach((s) => { (byType[s.type] ||= []).push(s); });
    const items = Object.entries(byType).sort((a, b) => b[1].length - a[1].length).map(([type, arr]) => {
      const thisWeek = arr.filter((s) => now - new Date(s.at) < wk).length;
      const earlier = arr.filter((s) => now - new Date(s.at) >= wk);
      const weeksSpan = earlier.length ? Math.max(1, (now - Math.min(...earlier.map((s) => +new Date(s.at)))) / wk - 1) : 0;
      const perWeek = earlier.length ? earlier.length / weeksSpan : 0;
      const ctxCount = {};
      arr.forEach((s) => s.context.forEach((c) => (ctxCount[c] = (ctxCount[c] || 0) + 1)));
      const topCtx = Object.entries(ctxCount).sort((a, b) => b[1] - a[1])[0];
      const change = !earlier.length ? 'not enough earlier history yet' : thisWeek > perWeek * 1.5 + 0.5 ? `more often than earlier (${thisWeek} this week vs ~${perWeek.toFixed(1)}/week before)` : thisWeek < perWeek * 0.5 ? `less often than earlier (${thisWeek} this week vs ~${perWeek.toFixed(1)}/week before)` : `about as often as earlier (${thisWeek} this week vs ~${perWeek.toFixed(1)}/week)`;
      const patternText = topCtx ? `${type} recordings for ${pet.name} most often occur with: ${CTX_LABEL[topCtx[0]].toLowerCase()} (${topCtx[1]} of ${arr.length}).` : null;
      const already = patternText && pet.memory.some((m) => m.text === patternText);
      return h('li', {},
        h('div', { class: 'spread' }, h('strong', {}, `${VERB[type][0].toUpperCase()}${VERB[type].slice(1)} · ${arr.length} recorded`), arr.some((s) => s.example) ? h('span', { class: 'badge snd-example' }, 'includes examples') : null),
        h('div', { class: 'small' }, `Recorded ${change}.`),
        patternText ? h('div', { class: 'small muted' }, patternText) : null,
        patternText && arr.length >= 2 ? h('div', { class: 'row', style: 'margin-top:.4rem' }, already
          ? h('span', { class: 'pill pill-ok' }, '✓ In confirmed memory')
          : h('button', { class: 'btn btn-sm', onclick: () => { store.addMemory({ category: 'Vocalisation', text: patternText, source: 'owner' }); store.audit(`Sound: owner confirmed vocalisation pattern for ${pet.name}`); toast('Added to confirmed memory', 'ok'); draw(); } }, '✓ Confirm pattern')) : null);
    });
    return card(`${pet.name}'s vocalisation patterns`, h('div', { class: 'stack' },
      h('div', { class: 'row' }, prov('owner'), prov('ai'), h('span', { class: 'muted small' }, 'Counts are from your labelled recordings; patterns become memory only when you confirm them.')),
      items.length ? h('ul', { class: 'list snd-patterns' }, items) : h('p', { class: 'muted' }, 'No patterns yet.')));
  }

  draw();
  return () => stopLive();
}
