// PetOS — pure baseline / deviation maths for Longitudinal Insights.
// No DOM or storage access, so it can be unit-tested in Node (see tests/insights-core.test.mjs).
//
// Daily logs are sparse: a one-tap log on the Home page may record only appetite or a walk, so every
// function here skips values that are not finite numbers instead of letting them turn into NaN.

export const METRICS = {
  activityMin: { label: 'Activity', unit: 'min', color: '#E07A5F', noun: 'activity' },
  appetitePct: { label: 'Appetite', unit: '% of meal', color: '#3D85C6', noun: 'appetite' },
  waterMl: { label: 'Water intake', unit: 'ml', color: '#2A9D8F', noun: 'water intake' },
  sleepHr: { label: 'Sleep', unit: 'h', color: '#7B61FF', noun: 'sleep' },
  playMin: { label: 'Play', unit: 'min', color: '#F2A541', noun: 'play time' },
  aloneHr: { label: 'Time alone', unit: 'h', color: '#8D6E63', noun: 'time alone' },
  weightKg: { label: 'Weight', unit: 'kg', color: '#5C6B73', noun: 'weight' },
};
export const BAND = 0.15; // ±15% of the pet's own baseline
export const BASE_DAYS = 25; // days 1–25 form the baseline window
export const MIN_RUN = 3; // consecutive days needed before PetOS calls it a pattern
export const RECENT_DAYS = 5; // the "recent window" compared against the baseline

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Mean of the finite numbers in `values`, or null when there are none. */
export function mean(values) {
  const nums = values.filter(isNum);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

/** Logs that carry a finite value for metric `k`, in their original order. */
export const logsWith = (logs, k) => (logs || []).filter((l) => l && isNum(l[k]));

/**
 * Per-metric baseline = mean of the first BASE_DAYS logs that have that metric (leaving at least
 * RECENT_DAYS for comparison). Falls back to the stored `p.baseline`, then to 0 (= "no baseline").
 */
export function baselines(p) {
  const out = {};
  for (const k of Object.keys(METRICS)) {
    const logs = logsWith(p?.logs, k);
    const window = logs.slice(0, Math.min(BASE_DAYS, Math.max(logs.length - RECENT_DAYS, 0)));
    const m = mean(window.map((l) => l[k]));
    const stored = p?.baseline?.[k];
    out[k] = m ?? (isNum(stored) ? stored : 0);
  }
  return out;
}

/** Value as a percentage of the baseline; null when either side is missing or the baseline is 0. */
export function pctOfBaseline(value, base) {
  return isNum(value) && isNum(base) && base !== 0 ? (value / base) * 100 : null;
}

/** Average of the last `days` recorded values of metric `k`, or null when nothing was recorded. */
export function recentAverage(logs, k, days = RECENT_DAYS) {
  return mean(logsWith(logs, k).slice(-days).map((l) => l[k]));
}

/** Consecutive recorded days (ending with the most recent one) outside the baseline band, per metric. */
export function deviations(p) {
  const base = baselines(p);
  const res = [];
  for (const k of Object.keys(METRICS)) {
    const b = base[k]; if (!b) continue;
    const logs = logsWith(p?.logs, k);
    const dir = (v) => (v < b * (1 - BAND) ? 'low' : v > b * (1 + BAND) ? 'high' : null);
    const last = logs[logs.length - 1]; if (!last) continue;
    const d0 = dir(last[k]); if (!d0) continue;
    const run = [];
    for (let i = logs.length - 1; i >= 0 && dir(logs[i][k]) === d0; i--) run.unshift(logs[i]);
    if (run.length >= MIN_RUN) {
      const avg = mean(run.map((l) => l[k]));
      res.push({ key: k, dir: d0, days: run.length, run, baseline: b, avg, change: (avg - b) / b });
    }
  }
  return res;
}
