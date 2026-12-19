// PetOS shared data store — localStorage-backed, single source of truth for every module.
const KEY = 'petos.v2';

function seedLogs(baseline, dipDays, dip) {
  // 30 days of daily logs; deterministic pseudo-noise; last `dipDays` reduced by `dip` factors.
  const logs = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const n = Math.sin(i * 1.7) * 0.08 + Math.cos(i * 0.9) * 0.05;
    const inDip = i < dipDays;
    const f = (k) => (inDip && dip[k] ? dip[k] : 1);
    logs.push({
      date: d.toISOString().slice(0, 10),
      activityMin: Math.round(baseline.activityMin * (1 + n) * f('activity')),
      appetitePct: Math.min(100, Math.round(baseline.appetitePct * (1 + n / 2) * f('appetite'))),
      waterMl: Math.round(baseline.waterMl * (1 + n) * f('water')),
      sleepHr: +(baseline.sleepHr * (1 - n / 3)).toFixed(1),
      playMin: Math.round(baseline.playMin * (1 + n) * f('play')),
      aloneHr: +(baseline.aloneHr * (1 - n)).toFixed(1),
      weightKg: +(baseline.weightKg + Math.sin(i / 5) * 0.15).toFixed(2),
      source: 'owner', // owner-logged; device data would be 'device'
    });
  }
  return logs;
}

function seed() {
  return {
    activePetId: 'bruno',
    language: 'en',
    consent: { memory: true, camera: false, microphone: false, shareWithVet: false, retentionDays: 365 },
    audit: [{ at: new Date().toISOString(), action: 'Workspace created', actor: 'owner' }],
    pets: [
      {
        id: 'bruno', name: 'Bruno', species: 'dog', breed: 'Indian Pariah × Labrador', sex: 'Male (neutered)',
        dob: '2022-03-14', weightKg: 24.6, avatar: '🐕', color: '#E07A5F', microchip: '9851 2100 4471 203',
        conditions: ['Mild seasonal atopic dermatitis (vet-diagnosed 2024)'],
        allergies: ['Chicken protein (suspected, owner-reported)'],
        medications: [{ name: 'Apoquel (oclacitinib)', dose: 'As prescribed by Dr. Priya Raman', schedule: 'Seasonal, per vet', source: 'vet' }],
        vaccines: [
          { name: 'DHPPi + Lepto', date: '2026-02-10', due: '2027-02-10', source: 'vet' },
          { name: 'Rabies', date: '2026-02-10', due: '2027-02-10', source: 'vet' },
        ],
        vet: { name: 'Dr. Priya Raman', clinic: 'Adyar Pet Care Clinic', phone: '+91 44 0000 0000' },
        baseline: { activityMin: 85, appetitePct: 95, waterMl: 1300, sleepHr: 13, playMin: 35, aloneHr: 5, weightKg: 24.6 },
        logs: seedLogs({ activityMin: 85, appetitePct: 95, waterMl: 1300, sleepHr: 13, playMin: 35, aloneHr: 5, weightKg: 24.6 }, 5, { activity: 0.62, appetite: 0.72, play: 0.5 }),
        memory: [
          { id: 'm1', category: 'Personality', text: 'Friendly with familiar people; cautious for the first few minutes with strangers.', source: 'owner', confirmed: true, at: '2026-06-02' },
          { id: 'm2', category: 'Fears & triggers', text: 'Hides under the bed and pants during thunderstorms and Diwali fireworks.', source: 'owner', confirmed: true, at: '2025-11-01' },
          { id: 'm3', category: 'Food preferences', text: 'Prefers fish-based kibble; refuses chicken treats.', source: 'owner', confirmed: true, at: '2026-04-11' },
          { id: 'm4', category: 'Activity preferences', text: 'Loves fetch and sniff walks on the beach road; tires of tug quickly.', source: 'owner', confirmed: true, at: '2026-08-19' },
          { id: 'm5', category: 'Vocalisation', text: 'Short high-pitched whines near the door around 6 pm are usually followed by walk time.', source: 'ai', confirmed: false, at: '2026-12-10' },
          { id: 'm6', category: 'Daily routine', text: 'Breakfast 7:30, walk 6:30 & 18:00, dinner 19:30.', source: 'owner', confirmed: true, at: '2026-09-01' },
        ],
        timeline: [
          { date: '2026-12-17', type: 'symptom', title: 'Left breakfast half-eaten', source: 'owner' },
          { date: '2026-12-15', type: 'ai', title: 'Activity below baseline flagged', source: 'ai' },
          { date: '2026-10-04', type: 'vet', title: 'Skin check — dermatitis flare managed', source: 'vet' },
          { date: '2026-02-10', type: 'vaccine', title: 'Annual vaccinations', source: 'vet' },
        ],
        sounds: [], analyses: [], chats: [], plan: null, training: [],
      },
      {
        id: 'mithra', name: 'Mithra', species: 'cat', breed: 'Domestic Shorthair', sex: 'Female (spayed)',
        dob: '2020-08-01', weightKg: 4.1, avatar: '🐈', color: '#81B29A', microchip: '9851 2100 5520 118',
        conditions: [], allergies: [], medications: [],
        vaccines: [{ name: 'FVRCP', date: '2026-05-20', due: '2027-05-20', source: 'vet' }],
        vet: { name: 'Dr. Priya Raman', clinic: 'Adyar Pet Care Clinic', phone: '+91 44 0000 0000' },
        baseline: { activityMin: 40, appetitePct: 92, waterMl: 200, sleepHr: 15, playMin: 20, aloneHr: 6, weightKg: 4.1 },
        logs: seedLogs({ activityMin: 40, appetitePct: 92, waterMl: 200, sleepHr: 15, playMin: 20, aloneHr: 6, weightKg: 4.1 }, 0, {}),
        memory: [
          { id: 'c1', category: 'Environmental preferences', text: 'Spends afternoons on the top shelf by the window.', source: 'owner', confirmed: true, at: '2026-07-01' },
          { id: 'c2', category: 'Fears & triggers', text: 'Hides when the vacuum cleaner runs.', source: 'owner', confirmed: true, at: '2026-03-12' },
        ],
        timeline: [{ date: '2026-05-20', type: 'vaccine', title: 'FVRCP booster', source: 'vet' }],
        sounds: [], analyses: [], chats: [], plan: null, training: [],
      },
    ],
  };
}

let state;
try { state = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { state = seed(); }
const subs = new Set();

export const store = {
  get state() { return state; },
  get pet() { return state.pets.find((p) => p.id === state.activePetId) || state.pets[0]; },
  setPet(id) { state.activePetId = id; this.save(); },
  save() { localStorage.setItem(KEY, JSON.stringify(state)); subs.forEach((f) => f(state)); },
  subscribe(f) { subs.add(f); return () => subs.delete(f); },
  audit(action) { state.audit.unshift({ at: new Date().toISOString(), action, actor: 'owner' }); state.audit = state.audit.slice(0, 200); this.save(); },
  addTimeline(evt) { this.pet.timeline.unshift({ date: new Date().toISOString().slice(0, 10), ...evt }); this.save(); },
  // AI interpretations are NEVER stored as confirmed facts automatically.
  addMemory({ category, text, source = 'ai' }) {
    this.pet.memory.unshift({ id: 'm' + Date.now(), category, text, source, confirmed: source !== 'ai', at: new Date().toISOString().slice(0, 10) });
    this.save();
  },
  reset() { state = seed(); this.save(); },
};

export function ageOf(p) {
  const ms = Date.now() - new Date(p.dob).getTime();
  const y = Math.floor(ms / 3.156e10); const m = Math.floor((ms % 3.156e10) / 2.63e9);
  return y ? `${y} yr${y > 1 ? 's' : ''}${m ? ` ${m} mo` : ''}` : `${m} mo`;
}

// Compare the last `days` of a metric against the pet's own baseline.
export function trend(p, key, days = 5) {
  const recent = p.logs.slice(-days);
  const prior = p.logs.slice(0, -days);
  const avg = (a) => a.reduce((s, l) => s + l[key], 0) / (a.length || 1);
  const r = avg(recent), b = avg(prior);
  return { recent: r, baseline: b, change: b ? (r - b) / b : 0, days };
}
