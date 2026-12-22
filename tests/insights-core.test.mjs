import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baselines, deviations, pctOfBaseline, recentAverage, mean, BAND } from '../js/insights-core.js';

const day = (i) => `2026-11-${String(i + 1).padStart(2, '0')}`;
// 30 days of activity at 80 min, then the last `dip` days at `low` min.
const pet = (dip = 0, low = 40) => ({
  name: 'Bruno',
  baseline: { activityMin: 80 },
  logs: Array.from({ length: 30 }, (_, i) => ({ date: day(i), activityMin: i >= 30 - dip ? low : 80, source: 'owner' })),
});

test('mean ignores non-numbers and returns null for no data', () => {
  assert.equal(mean([1, 2, undefined, NaN, 3]), 2);
  assert.equal(mean([]), null);
  assert.equal(mean([undefined]), null);
});

test('pctOfBaseline never returns NaN', () => {
  assert.equal(pctOfBaseline(40, 80), 50);
  assert.equal(pctOfBaseline(undefined, 80), null);
  assert.equal(pctOfBaseline(40, 0), null);
});

test('baselines use the early logs, not the recent window', () => {
  assert.equal(baselines(pet(5)).activityMin, 80);
});

test('baselines fall back to the stored baseline, then 0', () => {
  const b = baselines({ baseline: { activityMin: 70 }, logs: [] });
  assert.equal(b.activityMin, 70);
  assert.equal(b.waterMl, 0);
  for (const v of Object.values(b)) assert.ok(Number.isFinite(v));
});

test('sparse one-tap logs do not produce NaN (regression: Insights chart showed NaN)', () => {
  const p = pet();
  p.logs.push({ date: '2026-12-01', source: 'owner', quick: { food: 'Ate all' }, appetitePct: 100 });
  const b = baselines(p);
  for (const v of Object.values(b)) assert.ok(Number.isFinite(v), `baseline is finite: ${v}`);
  assert.equal(recentAverage(p.logs, 'activityMin'), 80);
  assert.equal(recentAverage(p.logs, 'appetitePct'), 100);
  assert.equal(recentAverage(p.logs, 'waterMl'), null);
  assert.deepEqual(deviations(p), []);
});

test('a sustained drop outside the band is reported as a deviation', () => {
  const [d] = deviations(pet(4, 40));
  assert.equal(d.key, 'activityMin');
  assert.equal(d.dir, 'low');
  assert.equal(d.days, 4);
  assert.equal(d.change, -0.5);
});

test('fewer than MIN_RUN days, or a change inside the band, is not a deviation', () => {
  assert.deepEqual(deviations(pet(2, 40)), []);
  assert.deepEqual(deviations(pet(5, 80 * (1 - BAND / 2))), []);
});
