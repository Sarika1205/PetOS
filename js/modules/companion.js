// PetOS — AI Veterinary Voice Companion (multimodal chat: text, voice, attachments).
// Replies are composed ONLY from engine.answer() + the pet's own records. No dosages, no diagnoses.
import { store, ageOf, trend } from '../store.js';
import { h, prov, toast, modal, emergencyBanner, AI_NOTICE } from '../ui.js';
import { answer, detectEmergency, cite, ABSTAIN } from '../engine.js';
import { KB } from '../kb.js';
import { slmSupported, slmStatus, slmSettings, saveSlmSettings, slmCached, loadSLM, unloadSLM, askSLM, SLM_MODELS } from '../slm.js';

// ---------- Fixed UI strings (only these are translated in the demo) ----------
const T = {
  en: {
    title: 'AI Veterinary Voice Companion', subtitle: 'Speak or type — answers use {name}\'s records and verified sources',
    placeholder: 'Ask about {name}…', voice: 'Voice replies', stop: 'Stop', talkVet: 'Talk to a real vet', listening: 'Listening…',
    suggested: 'Try asking', attach: 'Attach', send: 'Send', clear: 'Clear chat', typing: 'PetOS is thinking…',
    micUnsupported: 'Voice input is not supported in this browser. Please type instead (Chrome or Edge recommended).',
    disclaimer: AI_NOTICE, emergency: 'This may be an emergency. Please contact a veterinarian now.', abstain: ABSTAIN, langNote: '',
  },
  ta: {
    title: 'AI கால்நடை குரல் துணை', subtitle: 'பேசுங்கள் அல்லது தட்டச்சு செய்யுங்கள் — {name} பற்றிய பதிவுகளைப் பயன்படுத்தி பதிலளிக்கிறது',
    placeholder: '{name} பற்றிக் கேளுங்கள்…', voice: 'குரல் பதில்கள்', stop: 'நிறுத்து', talkVet: 'உண்மையான கால்நடை மருத்துவருடன் பேசுங்கள்', listening: 'கேட்கிறது…',
    suggested: 'இவற்றைக் கேட்டுப் பாருங்கள்', attach: 'இணை', send: 'அனுப்பு', clear: 'உரையாடலை அழி', typing: 'PetOS யோசிக்கிறது…',
    micUnsupported: 'இந்த உலாவியில் குரல் உள்ளீடு ஆதரிக்கப்படவில்லை. தட்டச்சு செய்யவும் (Chrome/Edge பரிந்துரைக்கப்படுகிறது).',
    disclaimer: 'PetOS ஒரு AI உதவியாளர், உரிமம் பெற்ற கால்நடை மருத்துவர் அல்ல. மாற்றங்களைக் கவனிக்கவும் புரிந்துகொள்ளவும் உதவும்; நோயறிதல் செய்ய முடியாது.',
    emergency: 'இது அவசர நிலையாக இருக்கலாம். உடனே கால்நடை மருத்துவரைத் தொடர்பு கொள்ளுங்கள்.',
    abstain: 'இதற்குப் பாதுகாப்பாகப் பதிலளிக்க போதுமான சரிபார்க்கப்பட்ட கால்நடை மருத்துவத் தகவல் என்னிடம் இல்லை. தயவுசெய்து கால்நடை மருத்துவரை அணுகவும்.',
    langNote: 'இந்த டெமோவில் நிலையான உரைகள் மட்டுமே தமிழில் உள்ளன; LLM இணைக்கப்படும் வரை உருவாக்கப்படும் பதில்கள் ஆங்கிலத்தில் இருக்கும்.',
  },
  hi: {
    title: 'AI पशु-चिकित्सा वॉइस साथी', subtitle: 'बोलिए या लिखिए — {name} के रिकॉर्ड और सत्यापित स्रोतों के आधार पर जवाब',
    placeholder: '{name} के बारे में पूछें…', voice: 'आवाज़ में जवाब', stop: 'रोकें', talkVet: 'असली पशु चिकित्सक से बात करें', listening: 'सुन रहा है…',
    suggested: 'ये पूछकर देखें', attach: 'जोड़ें', send: 'भेजें', clear: 'बातचीत मिटाएँ', typing: 'PetOS सोच रहा है…',
    micUnsupported: 'इस ब्राउज़र में वॉइस इनपुट समर्थित नहीं है। कृपया टाइप करें (Chrome/Edge सुझाया गया)।',
    disclaimer: 'PetOS एक AI सहायक है, लाइसेंस प्राप्त पशु चिकित्सक नहीं। यह बदलावों को पहचानने और समझने में मदद कर सकता है; यह निदान नहीं कर सकता।',
    emergency: 'यह आपातकाल हो सकता है। कृपया तुरंत पशु चिकित्सक से संपर्क करें।',
    abstain: 'इसका सुरक्षित उत्तर देने के लिए मेरे पास पर्याप्त सत्यापित पशु-चिकित्सा जानकारी नहीं है। कृपया पशु चिकित्सक से परामर्श करें।',
    langNote: 'इस डेमो में केवल निश्चित टेक्स्ट हिंदी में हैं; LLM जुड़ने तक बनाए गए जवाब अंग्रेज़ी में रहेंगे।',
  },
};
const LANGS = [['en', 'English', 'en-IN'], ['ta', 'தமிழ்', 'ta-IN'], ['hi', 'हिन्दी', 'hi-IN']];
const bcp = (l) => (LANGS.find((x) => x[0] === l) || LANGS[0])[2];

const METRICS = [
  ['appetitePct', 'Appetite', '%'], ['activityMin', 'Activity', ' min'], ['waterMl', 'Water', ' ml'],
  ['playMin', 'Play', ' min'], ['sleepHr', 'Sleep', ' h'],
];
const r1 = (n) => (!Number.isFinite(n) ? '—' : Math.abs(n) >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
const pct = (c) => `${c > 0 ? '+' : ''}${Math.round(c * 100)}%`;
const logProv = (l) => (l?.source === 'device' ? 'device' : l?.source === 'vet' ? 'vet' : 'owner');

// ---------- Reply composition (pure data, serialisable into pet.chats) ----------
function profileLine(pet) {
  const bits = [`${pet.name} is a ${ageOf(pet)} ${pet.breed} (${pet.species}), ${pet.weightKg} kg`];
  bits.push(pet.medications.length ? `on ${pet.medications.map((m) => m.name).join(', ')}` : 'with no medications on record');
  if (pet.conditions.length) bits.push(`with a recorded history of ${pet.conditions.join('; ')}`);
  if (pet.allergies.length) bits.push(`allergies noted: ${pet.allergies.join('; ')}`);
  return `I can see from the passport that ${bits.join(', ')} — so I won't ask you for that again.`;
}

// Follow-ups already answerable from the profile are dropped.
function filterFollowUps(list, pet) {
  const known = [/species|what (kind|type) of (pet|animal)/i, /breed/i, /how old|\bage\b/i, /weigh/i, /medicat|medicine|drugs? (is|are)/i, /vaccin/i];
  if (pet.allergies.length) known.push(/allerg/i);
  return [...new Set(list)].filter((q) => !known.some((re) => re.test(q))).slice(0, 4);
}

function consecutiveBelow(pet, key, frac = 0.85) {
  let n = 0;
  for (let i = pet.logs.length - 1; i >= 0; i--) { if (pet.logs[i][key] < pet.baseline[key] * frac) n++; else break; }
  return n;
}

function statusSections(pet) {
  const last = pet.logs[pet.logs.length - 1];
  const observed = METRICS.map(([k, label, u]) => {
    const t = trend(pet, k);
    const lastK = pet.logs.findLast((l) => Number.isFinite(l[k])) || last; // quick logs may skip some metrics
    return { text: `${label}: latest ${r1(lastK[k])}${u} (${lastK.date}); ${t.days}-day average ${r1(t.recent)}${u} vs ${r1(t.baseline)}${u} in the prior ${pet.logs.length - t.days} days (${pct(t.change)}). Recorded baseline: ${pet.baseline[k]}${u}.`, prov: logProv(last) };
  });
  const flags = [];
  for (const [k, label] of METRICS) {
    const n = consecutiveBelow(pet, k);
    if (n >= 3) flags.push(`${label} has been more than 15% below ${pet.name}'s own baseline for ${n} consecutive days.`);
  }
  const interp = flags.length
    ? [...flags, 'Compared only against this pet\'s own history — a change from baseline is a reason to watch closely, not a diagnosis.', 'If the dip continues, or other signs appear (vomiting, lethargy, pain), a vet check is sensible.']
    : [`Recent logs are broadly in line with ${pet.name}'s own baseline.`];
  const notes = pet.timeline.filter((e) => (Date.now() - new Date(e.date)) / 864e5 <= 7).map((e) => ({ text: `${e.date}: ${e.title}`, prov: e.source }));
  return { flags, observed, interp, notes };
}

function memoryItems(pet, re) {
  if (!store.state.consent?.memory) return [];
  return pet.memory.filter((m) => re.test(m.category + ' ' + m.text)).map((m) => ({ text: `${m.category}: ${m.text}${m.confirmed ? '' : ' (unconfirmed AI note)'}`, prov: m.confirmed ? m.source : 'ai' }));
}

function addEvidence(reply, res) {
  if (!res.evidence.length) return;
  reply.sections.push({ title: 'What verified sources say', kind: 'vet', items: res.established.map((e) => ({ text: e.text, doc: e.source.id })) });
}

function compose(query, pet, lang) {
  const t = T[lang] || T.en;
  const q = query.toLowerCase();
  const reply = { role: 'ai', at: new Date().toISOString(), lang, intro: '', sections: [], followUps: [], actions: [], speak: '' };
  const emergency = detectEmergency(query);
  if (emergency.length) {
    // Emergency interrupts the ordinary flow: banner only, no chit-chat.
    Object.assign(reply, { emergency, headline: lang !== 'en' ? t.emergency : '', speak: t.emergency, speakLang: lang,
      actions: [{ label: t.talkVet, href: '#/vets' }] });
    return reply;
  }

  // "Explain in Tamil/Hindi" → switch fixed strings, be honest about generated text.
  const langAsk = /tamil|தமிழ்/.test(q) ? 'ta' : /hindi|हिन्दी|हिंदी/.test(q) ? 'hi' : null;
  if (langAsk) {
    const tl = T[langAsk];
    Object.assign(reply, { switchLang: langAsk, lang: langAsk, intro: `${tl.disclaimer}\n\n${tl.langNote}`,
      sections: [{ title: 'Note', kind: 'unknown', items: [{ text: 'In this demo, only fixed interface text, the AI disclaimer, the emergency headline and the "not enough information" message are translated. Generated answers stay in English unless a vetted LLM translation service is connected.' }] }],
      speak: tl.disclaimer, speakLang: langAsk });
    return reply;
  }

  // "How is Bruno doing today / this week / this month?"
  if (/how (is|has|'s)|doing|summary|this (week|month)|today|pay attention|changed recently/.test(q) && !/eat|food|medic|report|blood/.test(q)) {
    const s = statusSections(pet);
    reply.intro = `Here's ${pet.name} today, compared with ${pet.name}'s own recorded baseline.${s.flags.length ? ' A few things stand out.' : ''}`;
    reply.sections.push({ title: 'What the logs show', kind: 'observed', items: s.observed });
    if (s.notes.length) reply.sections.push({ title: 'Recent notes (last 7 days)', kind: 'owner', items: s.notes });
    const mem = memoryItems(pet, /routine|fear|trigger/i);
    if (mem.length) reply.sections.push({ title: 'From pet memory', kind: 'owner', items: mem });
    reply.sections.push({ title: 'Possible interpretations', kind: 'ai', items: s.interp.map((text) => ({ text })) });
    reply.sections.push({ title: "What we don't know", kind: 'unknown', items: [{ text: 'Logs are owner-entered estimates; PetOS cannot examine your pet. Nothing here is a diagnosis.' }] });
    reply.followUps = filterFollowUps(s.flags.length ? ['Has anything changed at home recently (food, routine, weather, visitors)?', 'Any vomiting, diarrhoea or lethargy?', 'Is your pet drinking normally?'] : ['Anything specific you have noticed today?'], pet);
    reply.actions.push({ label: 'Open health timeline', href: '#/insights' });
    reply.speak = `${reply.intro} ${s.flags.join(' ')}`;
    return reply;
  }

  // Medicine questions — explain what is on record; never dosages.
  if (/medic|medicine|drug|tablet|pill|dose|dosage|apoquel|prescri/.test(q)) {
    const meds = pet.medications;
    reply.intro = meds.length ? `Here is what's on ${pet.name}'s record. PetOS never gives doses — always follow the prescription label and your vet's instructions.` : `${pet.name} has no medications on record. PetOS never gives doses — tell me the medicine's name or ask your vet.`;
    if (meds.length) reply.sections.push({ title: 'On record', kind: 'vet', items: meds.map((m) => ({ text: `${m.name} — schedule: ${m.schedule || 'not recorded'}. Dose: follow the prescription from ${pet.vet?.name || 'your vet'} (never shown or calculated by PetOS).`, prov: m.source || 'owner' })) });
    const res = answer(`${query} ${meds.map((m) => m.name).join(' ')} ${pet.conditions.join(' ')}`, pet);
    addEvidence(reply, res);
    reply.sections.push({ title: "What we don't know", kind: 'unknown', items: [{ text: 'PetOS does not adjust, start or stop medicines. Side-effects or missed doses should be discussed with your vet.' }] });
    reply.followUps = ['Have you noticed any side-effects since starting it?', 'Would you like a reminder for the next vet review?'];
    reply.actions.push({ label: t.talkVet, href: '#/vets' });
    reply.speak = reply.intro;
    return reply;
  }

  // Lab / blood reports — no value interpretation in the demo.
  if (/blood|report|\blab\b|test result|cbc|biochem/.test(q)) {
    Object.assign(reply, { abstain: true, intro: t.abstain, speak: t.abstain, speakLang: lang });
    reply.sections.push({ title: 'What I can do', kind: 'unknown', items: [
      { text: 'Interpreting lab values needs the full report, reference ranges and an examination — that is your veterinarian\'s job.' },
      { text: 'You can attach the report here (📎) so it is kept with the conversation and can be shared with your vet.' },
    ] });
    reply.sections.push({ title: 'Questions to ask your vet about the report', kind: 'ai', items: [
      'Which values are outside the reference range, and by how much?', `Could any result be explained by ${pet.medications[0]?.name || 'current treatment'} or recent events?`,
      'Do any results need re-testing, and when?'].map((text) => ({ text })) });
    reply.actions.push({ label: t.talkVet, href: '#/vets' });
    return reply;
  }

  // What should I ask the vet?
  if (/ask (the |my )?vet|questions? for (the |my )?vet|vet visit/.test(q)) {
    const s = statusSections(pet);
    const qs = [...s.flags.map((f) => `${f} Should we investigate?`),
      ...pet.conditions.map((c) => `How is the ${c.replace(/\(.*?\)/g, '').trim()} being managed, and what flare signs should I watch for?`),
      ...pet.medications.map((m) => `Should ${m.name} continue, and when is the next review?`),
      ...pet.memory.filter((m) => !m.confirmed).map((m) => `PetOS noted (unconfirmed): "${m.text}" — is this worth mentioning?`),
      ...pet.vaccines.filter((v) => v.due && (new Date(v.due) - Date.now()) / 864e5 < 60).map((v) => `${v.name} is due ${v.due} — should we book it?`)];
    reply.intro = `Here's a question list built from ${pet.name}'s records. Take it to ${pet.vet?.name || 'your vet'}.`;
    reply.sections.push({ title: 'Suggested questions', kind: 'ai', items: (qs.length ? qs : ['Is there anything in the recent logs you would like me to monitor?']).map((text) => ({ text })) });
    reply.sections.push({ title: "What we don't know", kind: 'unknown', items: [{ text: 'These are prompts generated from records, not clinical findings.' }] });
    reply.actions.push({ label: t.talkVet, href: '#/vets' });
    reply.speak = reply.intro;
    return reply;
  }

  // General: retrieval-grounded answer.
  const res = answer(query, pet);
  if (res.abstained) {
    Object.assign(reply, { abstain: true, intro: t.abstain, speak: t.abstain, speakLang: lang });
    reply.sections.push({ title: "What we don't know", kind: 'unknown', items: res.unknowns.map((text) => ({ text })) });
    reply.actions.push({ label: t.talkVet, href: '#/vets' });
    return reply;
  }
  reply.intro = profileLine(pet);
  addEvidence(reply, res);
  const interps = [...res.interpretations];
  const fups = [...res.followUps];
  // Personalise with trend data when relevant.
  if (/eat|appetite|food|breakfast|dinner|hungry/.test(q)) {
    const tr = trend(pet, 'appetitePct'); const n = consecutiveBelow(pet, 'appetitePct');
    const last = pet.logs[pet.logs.length - 1];
    reply.sections.push({ title: `${pet.name}'s own records`, kind: 'observed', items: [
      { text: `Latest logged appetite ${last.appetitePct}% (${last.date}); ${tr.days}-day average ${r1(tr.recent)}% vs ${r1(tr.baseline)}% before (${pct(tr.change)}). Usual baseline ${pet.baseline.appetitePct}%.`, prov: logProv(last) },
      ...(n >= 2 ? [{ text: `Appetite has been more than 15% below baseline for ${n} consecutive days.`, prov: logProv(last) }] : []),
      ...memoryItems(pet, /food|routine/i)] });
    if (pet.species === 'cat') interps.unshift('Cats that stop eating for more than a day or so should be seen by a vet sooner rather than later.');
  }
  if (/activ|lethargic|tired|walk|less energy|behaviour|behavior|different/.test(q)) {
    const tr = trend(pet, 'activityMin');
    reply.sections.push({ title: `${pet.name}'s activity records`, kind: 'observed', items: [
      { text: `Activity ${tr.days}-day average ${r1(tr.recent)} min vs ${r1(tr.baseline)} min before (${pct(tr.change)}). Baseline ${pet.baseline.activityMin} min.`, prov: logProv(pet.logs.at(-1)) },
      ...memoryItems(pet, /fear|trigger|personality/i)] });
    fups.push('Can you show me a short video of the behaviour?');
    reply.actions.push({ label: 'Open AI Vision', href: '#/vision' });
  }
  if (interps.length) reply.sections.push({ title: 'Possible interpretations', kind: 'ai', items: interps.map((text) => ({ text })) });
  reply.sections.push({ title: "What we don't know", kind: 'unknown', items: res.unknowns.map((text) => ({ text })) });
  reply.followUps = filterFollowUps(fups, pet);
  reply.actions.push({ label: 'Log as owner-reported observation', log: query });
  reply.speak = res.established.map((e) => e.text).join(' ').slice(0, 600);
  return reply;
}

function attachmentReply(att, pet) {
  const where = att.kind === 'image' || att.kind === 'video' ? ['AI Vision', '#/vision'] : att.kind === 'audio' ? ['Sounds', '#/sounds'] : null;
  return {
    role: 'ai', at: new Date().toISOString(), lang: 'en',
    intro: where ? `Thanks — I've received "${att.name}". Media analysis for ${pet.name} lives in ${where[0]}, where you can see what is observable, the limitations, and a clearly labelled AI interpretation.` : `Thanks — I've received "${att.name}". I can't interpret medical documents in this demo; please share it with your vet, who can explain it.`,
    sections: [{ title: "What we don't know", kind: 'unknown', items: [{ text: 'Nothing has been analysed in this chat. A photo or recording alone never proves health or disease.' }] }],
    followUps: [], actions: where ? [{ label: `Open ${where[0]}`, href: where[1] }] : [{ label: 'Talk to a real vet', href: '#/vets' }],
    speak: '',
  };
}

// ---------- View ----------
export default function render(root, ctx) {
  const pet = store.pet;
  pet.chats ||= [];
  const state = store.state;
  state.language ||= 'en';
  if (state.companionVoice == null) state.companionVoice = false;
  const L = () => T[state.language] || T.en;
  const fill = (s) => s.replace('{name}', pet.name);

  let recognition = null, listening = false, pendingAtt = null, alive = true, typingTimer = null;
  const synth = window.speechSynthesis;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  root.classList.add('m-companion');

  // Header
  const langSel = h('select', { 'aria-label': 'Language', onchange: (e) => { state.language = e.target.value; store.audit(`Companion language set to ${e.target.value}`); paintStatic(); stopSpeaking(); } },
    LANGS.map(([v, label]) => h('option', { value: v, selected: state.language === v }, label)));
  const voiceToggle = h('input', { type: 'checkbox', checked: state.companionVoice, onchange: (e) => { state.companionVoice = e.target.checked; store.save(); if (!e.target.checked) stopSpeaking(); } });
  const voiceLabel = h('span');
  const stopLabel = h('span');
  const stopBtn = h('button', { class: 'btn btn-sm cmp-stop', hidden: true, onclick: () => stopSpeaking() }, '■ ', stopLabel);
  const vetBtn = h('button', { class: 'btn btn-primary btn-sm', onclick: () => ctx.navigate('#/vets') });
  const titleEl = h('h1'); const subEl = h('p', { class: 'muted' });
  const notice = h('div', { class: 'ai-notice cmp-notice', role: 'note' });
  const langNote = h('p', { class: 'small muted cmp-langnote' });

  // On-device SLM toggle (WebLLM). Opens a consent/explainer modal; nothing downloads without a click.
  const slmBtn = h('button', { class: 'btn btn-sm btn-ghost cmp-slm-btn', type: 'button', title: 'Optional on-device AI (runs in your browser, free, private)', onclick: () => openSlmModal() });
  function paintSlmBtn() {
    const st = slmStatus().state, on = slmSettings().enabled;
    slmBtn.textContent = '🧠 On-device AI: ' + (st === 'loading' ? `Loading ${Math.round((slmStatus().progress.progress || 0) * 100)}%` : on && st === 'ready' ? 'On' : on ? 'On (not loaded)' : 'Off');
    slmBtn.setAttribute('aria-pressed', on && st === 'ready' ? 'true' : 'false');
  }
  function openSlmModal() {
    const cfg = slmSettings();
    const supported = slmSupported();
    let chosen = cfg.model;
    const bar = h('span', { style: { width: '0%' } });
    const progText = h('div', { class: 'small muted' });
    const statusLine = h('p', { class: 'small' });
    const startBtn = h('button', { class: 'btn btn-primary', type: 'button', disabled: !supported });
    const offBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
      saveSlmSettings({ enabled: false }); await unloadSLM(); store.audit('On-device AI turned off'); paintSlmBtn(); refresh(); toast('On-device AI turned off'); } }, 'Turn off');
    const choices = h('div', { class: 'stack' }, SLM_MODELS.map((m) => h('label', { class: 'row' },
      h('input', { type: 'radio', name: 'slm-model', value: m.id, checked: m.id === chosen, disabled: !supported, onchange: () => { chosen = m.id; } }),
      h('span', {}, h('strong', {}, m.label), h('span', { class: 'muted small' }, ` · one-time download ${m.size} · ${m.licence}`)))));
    function refresh() {
      const st = slmStatus();
      const on = slmSettings().enabled;
      bar.style.width = `${Math.round((st.progress.progress || 0) * 100)}%`;
      progText.textContent = st.state === 'loading' ? st.progress.text : '';
      statusLine.textContent = !supported ? '⚠ This browser has no WebGPU. Use a recent Chrome or Edge (desktop or Android). PetOS works fully without it.'
        : st.state === 'ready' ? `✓ Loaded: ${st.model}${on ? '' : ' (disabled)'}`
        : st.state === 'loading' ? 'Downloading / preparing model… you can keep using PetOS.'
        : st.state === 'error' ? `⚠ Could not load: ${st.error}` : on ? 'Enabled — model not loaded yet.' : 'Off.';
      startBtn.textContent = st.state === 'ready' && on ? 'Reload with selected model' : 'Download & turn on';
      startBtn.disabled = !supported || st.state === 'loading';
      offBtn.hidden = !on;
    }
    startBtn.addEventListener('click', async () => {
      saveSlmSettings({ enabled: true, model: chosen });
      store.audit(`On-device AI enabled (${chosen})`);
      refresh(); paintSlmBtn();
      try {
        await loadSLM(chosen, () => { refresh(); paintSlmBtn(); });
        toast('On-device AI ready — it runs only in your browser');
      } catch (err) { toast('On-device AI could not load: ' + (err?.message || err), 'error'); }
      refresh(); paintSlmBtn();
    });
    modal('On-device AI (optional)', h('div', { class: 'stack' },
      h('p', {}, 'Adds a short plain-language explanation written by a small open model (Qwen2.5, Apache-2.0) that runs ', h('strong', {}, 'entirely in your browser'), '. Free, no account, nothing you type is sent to a server.'),
      h('ul', { class: 'small' },
        h('li', {}, 'One-time download: ~1 GB (1.5B) or ~400 MB (0.5B). Cached by the browser — later visits load from disk. Use Wi-Fi.'),
        h('li', {}, 'Needs Chrome or Edge with WebGPU and roughly 2–4 GB of free memory.'),
        h('li', {}, 'Safety: it is never used for emergencies or when PetOS has no verified source; it may only rephrase the cited sources; answers containing doses, drug advice or diagnoses are automatically discarded.'),
        h('li', {}, 'It is an AI interpretation, not a veterinarian. Always talk to a vet about your pet’s health.')),
      choices, statusLine, h('div', { class: 'meter', 'aria-label': 'Model download progress' }, bar), progText,
      h('div', { class: 'row' }, startBtn, offBtn)));
    refresh();
  }
  // Auto-load only if the user enabled it before AND the weights are already cached (no surprise downloads).
  if (slmSettings().enabled && slmSupported() && slmStatus().state === 'idle') {
    slmCached(slmSettings().model).then((c) => { if (c && alive) loadSLM(slmSettings().model, () => alive && paintSlmBtn()).then(() => alive && paintSlmBtn(), () => alive && paintSlmBtn()); });
  }
  paintSlmBtn();

  const header = h('div', { class: 'cmp-head' },
    h('div', { class: 'cmp-title' }, h('div', { class: 'cmp-avatar', 'aria-hidden': 'true' }, pet.avatar || '🐾', h('span', { class: 'cmp-ai-dot' }, 'AI')), h('div', {}, titleEl, subEl)),
    h('div', { class: 'cmp-controls row' }, langSel, h('label', { class: 'cmp-switch' }, voiceToggle, h('span', { class: 'cmp-slider' }), voiceLabel), stopBtn, slmBtn, vetBtn));

  const emergencySlot = h('div', { class: 'cmp-emergency-slot' });
  const thread = h('div', { class: 'cmp-thread', 'aria-live': 'polite' });
  const suggestTitle = h('div', { class: 'small muted cmp-suggest-title' });
  const PROMPTS = [`How is ${pet.name} doing today?`, `My ${pet.species} hasn't eaten today`, 'Can you explain this medicine?', 'What does this blood report mean?', 'What should I ask the vet?', 'Explain this in simple Tamil'];
  const suggest = h('div', { class: 'cmp-suggest' }, suggestTitle, h('div', { class: 'cmp-suggest-row' }, PROMPTS.map((p) => h('button', { class: 'chip', onclick: () => send(p) }, p))));

  // Composer
  const input = h('textarea', { rows: 1, class: 'cmp-input', 'aria-label': 'Message',
    oninput: () => { stopSpeaking(); autosize(); }, // typing interrupts the AI voice
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input.value); } } });
  const fileIn = h('input', { type: 'file', hidden: true, accept: 'image/*,video/*,audio/*,.pdf,.doc,.docx,.txt', onchange: (e) => { const f = e.target.files[0]; if (f) setAttachment(f); e.target.value = ''; } });
  const attachBtn = h('button', { class: 'btn-icon cmp-attach', type: 'button', title: 'Attach photo, video, audio or document', 'aria-label': 'Attach file', onclick: () => fileIn.click() }, '📎');
  const micBtn = h('button', { class: 'cmp-mic', type: 'button', 'aria-pressed': 'false', title: 'Speak', 'aria-label': 'Voice input', onclick: () => toggleMic() }, h('span', { class: 'cmp-mic-ring' }), h('span', { class: 'cmp-mic-ico' }, '🎙'));
  const sendBtn = h('button', { class: 'btn btn-primary cmp-send', type: 'button', onclick: () => send(input.value) });
  const chipSlot = h('div', { class: 'cmp-attach-slot' });
  const recText = h('span', { class: 'cmp-rec-text' });
  const recBar = h('div', { class: 'cmp-rec', hidden: true }, h('span', { class: 'cmp-rec-dot' }), h('span', { class: 'cmp-rec-label' }, 'REC'), recText, h('button', { class: 'btn btn-sm btn-ghost', onclick: () => stopMic(), 'aria-label': 'Stop listening' }, '■'));
  const clearBtn = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { pet.chats = []; store.save(); store.audit('Companion chat history cleared'); paintThread(); } });
  const composer = h('div', { class: 'cmp-composer' }, recBar, chipSlot,
    h('div', { class: 'cmp-bar' }, attachBtn, fileIn, input, micBtn, sendBtn),
    h('div', { class: 'spread cmp-foot' }, langNote, clearBtn));

  root.append(h('div', { class: 'cmp-wrap' }, header, notice, emergencySlot, h('div', { class: 'cmp-body card' }, thread, suggest, composer)));

  function paintStatic() {
    const t = L();
    titleEl.textContent = t.title; subEl.textContent = fill(t.subtitle);
    notice.textContent = '🤖 ' + t.disclaimer;
    input.placeholder = fill(t.placeholder);
    voiceLabel.textContent = t.voice; stopLabel.textContent = t.stop; vetBtn.textContent = '🩺 ' + t.talkVet;
    sendBtn.textContent = t.send; suggestTitle.textContent = t.suggested; clearBtn.textContent = t.clear;
    recText.textContent = t.listening; attachBtn.title = t.attach;
    langNote.textContent = t.langNote; langSel.value = state.language;
    if (recognition) recognition.lang = bcp(state.language);
  }

  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; }

  // ---- Thread rendering ----
  function bubble(msg) {
    if (msg.role === 'user') {
      return h('div', { class: 'cmp-msg cmp-user' },
        h('div', { class: 'cmp-bubble' },
          msg.attachment ? h('div', { class: 'cmp-att-chip' }, iconFor(msg.attachment.kind), ' ', msg.attachment.name) : null,
          msg.text ? h('div', {}, msg.text) : null,
          msg.via === 'voice' ? h('span', { class: 'cmp-via small' }, '🎙 voice') : null),
        h('time', { class: 'cmp-time small muted' }, fmtTime(msg.at)));
    }
    const t = T[msg.lang] || T.en;
    const body = h('div', { class: 'cmp-bubble' });
    if (msg.emergency?.length) {
      if (msg.headline) body.append(h('p', { class: 'cmp-em-local' }, msg.headline));
      body.append(emergencyBanner(msg.emergency, pet.name));
    }
    if (msg.intro) body.append(h('p', { class: `cmp-intro ${msg.abstain ? 'cmp-abstain' : ''}` }, msg.intro));
    for (const s of msg.sections || []) {
      const badge = s.kind === 'ai' ? prov('ai') : s.kind === 'observed' ? prov('observed') : s.kind === 'owner' ? prov('owner') : null;
      body.append(h('div', { class: `cmp-sec cmp-sec-${s.kind}` },
        h('div', { class: 'cmp-sec-head' }, h('strong', {}, s.title), badge),
        h('ul', {}, s.items.map((it) => {
          const doc = it.doc && KB.find((d) => d.id === it.doc);
          return h('li', {}, h('span', {}, it.text), it.prov && s.kind !== 'ai' ? h('span', { class: 'cmp-inline-prov' }, prov(it.prov)) : null,
            doc ? h('div', { class: 'cmp-cite small' }, '📚 ',
              doc.url ? h('a', { href: doc.url, target: '_blank', rel: 'noopener' }, cite(doc)) : cite(doc),
              h('span', { class: 'pill pill-warn' }, doc.reviewStatus), h('span', { class: 'muted' }, ` · last verified ${doc.lastVerified}`)) : null);
        }))));
    }
    if (msg.followUps?.length) {
      body.append(h('div', { class: 'cmp-follow' }, h('div', { class: 'small muted' }, 'Follow-up questions — tap to answer'),
        h('div', { class: 'row' }, msg.followUps.map((f) => h('button', { class: 'chip', onclick: () => { stopSpeaking(); input.value = `${f.replace(/\?$/, '')}: `; input.focus(); autosize(); } }, f)))));
    }
    if (msg.actions?.length) {
      body.append(h('div', { class: 'row cmp-actions' }, msg.actions.map((a) => a.href
        ? h('button', { class: `btn btn-sm ${a.href === '#/vets' ? 'btn-primary' : ''}`, onclick: () => ctx.navigate(a.href) }, a.label)
        : h('button', { class: 'btn btn-sm btn-ghost', onclick: (e) => { store.addTimeline({ type: 'symptom', title: a.log, source: 'owner' }); store.audit('Owner observation logged from Companion'); e.currentTarget.disabled = true; e.currentTarget.textContent = '✓ Logged to timeline'; toast('Saved as an owner-reported observation'); } }, a.label))));
    }
    body.append(h('div', { class: 'cmp-ai-foot small muted' }, '🤖 ', t.disclaimer));
    return h('div', { class: 'cmp-msg cmp-ai' }, h('div', { class: 'cmp-ai-avatar', 'aria-hidden': 'true' }, '✦'), h('div', { class: 'cmp-ai-col' }, body,
      h('div', { class: 'row cmp-meta' }, h('time', { class: 'small muted' }, fmtTime(msg.at)),
        msg.speak && synth ? h('button', { class: 'btn-icon btn-sm', title: 'Read aloud', 'aria-label': 'Read aloud', onclick: () => speak(msg) }, '🔊') : null)));
  }

  function paintThread() {
    thread.replaceChildren();
    if (!pet.chats.length) {
      thread.append(h('div', { class: 'cmp-welcome' },
        h('div', { class: 'cmp-welcome-icon' }, pet.avatar || '🐾'),
        h('h3', {}, `Hi! I'm your PetOS companion for ${pet.name}.`),
        h('p', { class: 'muted' }, 'Tell me what you have noticed, in your own words — by voice or text. I already know ', h('strong', {}, `${pet.name}'s passport`), ', so no long forms.'),
        h('p', { class: 'small muted' }, profileLine(pet))));
    }
    pet.chats.forEach((m) => thread.append(bubble(m)));
    const latest = [...pet.chats].reverse().find((m) => m.role === 'ai');
    emergencySlot.replaceChildren();
    if (latest?.emergency?.length) emergencySlot.append(emergencyBanner(latest.emergency, pet.name));
    thread.scrollTop = thread.scrollHeight;
  }

  // ---- Sending ----
  function send(text, via = 'text') {
    text = (text || '').trim();
    if (!text && !pendingAtt) return;
    stopSpeaking();
    if (listening) stopMic();
    const att = pendingAtt; pendingAtt = null; chipSlot.replaceChildren();
    pet.chats.push({ role: 'user', text, at: new Date().toISOString(), via, attachment: att ? { name: att.name, kind: att.kind } : null });
    input.value = ''; autosize();
    if (att) store.audit(`Attachment shared in Companion: ${att.name}`);
    pet.chats = pet.chats.slice(-100);
    store.save();
    paintThread();
    const typing = h('div', { class: 'cmp-msg cmp-ai cmp-typing' }, h('div', { class: 'cmp-ai-avatar' }, '✦'), h('div', { class: 'cmp-bubble' }, h('span', { class: 'cmp-dots' }, h('i'), h('i'), h('i')), h('span', { class: 'small muted' }, ' ' + L().typing)));
    thread.append(typing); thread.scrollTop = thread.scrollHeight;
    const urgent = text && detectEmergency(text).length;
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      if (!alive) return;
      const replies = [];
      if (text) replies.push(compose(text, pet, state.language));
      if (att && !urgent) replies.push(attachmentReply(att, pet));
      for (const rp of replies) {
        if (rp.switchLang) { state.language = rp.switchLang; paintStatic(); }
        pet.chats.push(rp);
      }
      pet.chats = pet.chats.slice(-100);
      store.save();
      paintThread();
      const sp = replies.find((r) => r.speak);
      if (sp && (state.companionVoice || sp.emergency)) speak(sp);
      // Optional: on-device SLM explanation, grounded ONLY in the same retrieved evidence.
      // askSLM() itself refuses emergencies / abstentions / no-evidence and post-filters doses & diagnoses.
      const main = replies[0];
      if (text && main && !main.emergency?.length && !main.abstain && slmSettings().enabled && slmStatus().state === 'ready') {
        const res = answer(text, pet);
        askSLM({ question: text, pet, res, language: state.language }).then((out) => {
          if (!alive || !out || !out.text) return;
          pet.chats.push({
            role: 'ai', at: new Date().toISOString(), lang: state.language, speak: out.text, speakLang: state.language,
            sections: [{ kind: 'ai', title: 'On-device AI (Qwen2.5, runs in your browser) — grounded only in the cited sources above', items: [{ text: out.text }] }],
          });
          pet.chats = pet.chats.slice(-100); store.save(); paintThread();
        });
      }
    }, urgent ? 150 : 650 + Math.random() * 400);
  }

  function setAttachment(f) {
    const kind = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'document';
    pendingAtt = { name: f.name, kind };
    const url = kind === 'image' || kind === 'video' ? URL.createObjectURL(f) : null;
    const thumb = kind === 'image' ? h('img', { src: url, alt: '' }) : kind === 'video' ? h('video', { src: url, muted: true }) : h('span', { class: 'cmp-att-ico' }, iconFor(kind));
    chipSlot.replaceChildren(h('div', { class: 'cmp-att-preview' }, thumb,
      h('div', { class: 'cmp-att-meta' }, h('strong', { class: 'small' }, f.name), h('div', { class: 'small muted' }, `${kind} · ${(f.size / 1024).toFixed(0)} KB · stays on this device`)),
      h('button', { class: 'btn-icon btn-sm', 'aria-label': 'Remove attachment', onclick: () => { pendingAtt = null; chipSlot.replaceChildren(); if (url) URL.revokeObjectURL(url); } }, '✕')));
    input.focus();
  }

  // ---- Voice out (interruptible) ----
  function speak(msg) {
    if (!synth || !msg.speak) return;
    synth.cancel();
    const lang = bcp(msg.speakLang || 'en');
    const u = new SpeechSynthesisUtterance(msg.speak);
    u.lang = lang; u.rate = 0.98;
    const voices = synth.getVoices();
    const v = voices.find((x) => x.lang === lang) || voices.find((x) => x.lang?.startsWith(lang.slice(0, 2)));
    if (v) u.voice = v;
    u.onstart = () => { stopBtn.hidden = false; root.classList.add('is-speaking'); };
    u.onend = u.onerror = () => { stopBtn.hidden = true; root.classList.remove('is-speaking'); };
    synth.speak(u);
  }
  function stopSpeaking() { if (synth && (synth.speaking || synth.pending)) synth.cancel(); stopBtn.hidden = true; root.classList.remove('is-speaking'); }

  // ---- Voice in (explicit click + consent; visible recording indicator) ----
  function toggleMic() { listening ? stopMic() : startMic(); }
  function startMic() {
    stopSpeaking(); // user starts talking → interrupt AI voice
    if (!SR) { toast(L().micUnsupported, 'warn'); thread.append(h('div', { class: 'notice cmp-sys' }, '🎙 ' + L().micUnsupported)); thread.scrollTop = thread.scrollHeight; return; }
    if (!state.consent?.microphone) {
      modal('Allow microphone for voice chat?', h('div', { class: 'stack' },
        h('p', {}, 'PetOS listens only while the microphone button is active and shows a red recording indicator. Speech is transcribed by your browser\'s speech service; PetOS does not store the audio.'),
        h('p', { class: 'small muted' }, 'You can withdraw consent at any time in Privacy settings.')), [
        { label: 'Not now' },
        { label: 'Allow & start', primary: true, onClick: () => { state.consent.microphone = true; store.audit('Microphone consent granted (Voice Companion)'); startMic(); } },
      ]);
      return;
    }
    recognition = new SR();
    recognition.lang = bcp(state.language);
    recognition.interimResults = true; recognition.continuous = false; recognition.maxAlternatives = 1;
    let finalText = '';
    recognition.onstart = () => { listening = true; micBtn.classList.add('on'); micBtn.setAttribute('aria-pressed', 'true'); recBar.hidden = false; };
    recognition.onresult = (e) => {
      stopSpeaking();
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
      }
      input.value = (finalText + ' ' + interim).trim(); autosize();
      recText.textContent = interim ? `${L().listening} “${interim}”` : L().listening;
    };
    recognition.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Microphone permission was blocked by the browser.', 'warn');
      else if (e.error !== 'aborted' && e.error !== 'no-speech') toast(`Voice input error: ${e.error}`, 'warn');
    };
    recognition.onend = () => {
      const was = listening; resetMicUi();
      if (was && alive && finalText.trim()) send(finalText, 'voice');
    };
    try { recognition.start(); } catch { resetMicUi(); }
  }
  function resetMicUi() { listening = false; micBtn.classList.remove('on'); micBtn.setAttribute('aria-pressed', 'false'); recBar.hidden = true; recText.textContent = L().listening; }
  function stopMic() { if (recognition) { try { recognition.stop(); } catch { /* already stopped */ } } }

  paintStatic();
  paintThread();
  if (!synth) voiceToggle.disabled = true;

  // Question handed over from the global top-bar ask box.
  try {
    const pending = sessionStorage.getItem('petos.pendingAsk');
    if (pending) { sessionStorage.removeItem('petos.pendingAsk'); if (pending.trim()) send(pending); }
  } catch { /* storage unavailable */ }

  return () => {
    alive = false;
    clearTimeout(typingTimer);
    if (recognition) { recognition.onend = null; recognition.onresult = null; try { recognition.abort(); } catch { /* noop */ } }
    if (synth) synth.cancel();
  };
}

function iconFor(kind) { return { image: '🖼', video: '🎬', audio: '🎧', document: '📄' }[kind] || '📎'; }
function fmtTime(iso) { try { return new Date(iso).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }); } catch { return ''; } }
