import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, detectEmergency, retrieve, cite, ABSTAIN } from '../js/engine.js';
import { KB } from '../js/kb.js';

const dog = { name: 'Bruno', species: 'dog' };

test('detects emergencies in free text', () => {
  assert.deepEqual(detectEmergency('my dog ate chocolate an hour ago'), ['possible poisoning']);
  assert.ok(detectEmergency('she is having a seizure').includes('seizure'));
  assert.deepEqual(detectEmergency('what should I feed a puppy?'), []);
});

test('abstains when no verified source matches', () => {
  const r = answer('what is the airspeed velocity of an unladen swallow', dog);
  assert.equal(r.abstained, true);
  assert.equal(r.evidence.length, 0);
  assert.equal(typeof ABSTAIN, 'string');
});

test('dosing questions never get an answer without a matching high-risk source', () => {
  const r = answer('how much paracetamol mg should I give my dog', dog);
  for (const d of r.evidence) assert.equal(d.risk, 'high');
});

test('emergency questions are flagged, not abstained', () => {
  const r = answer('my dog collapsed and is unresponsive', dog);
  assert.ok(r.emergency.length > 0);
  assert.equal(r.abstained, false);
});

test('retrieval only returns knowledge-base entries and respects k', () => {
  const ids = new Set(KB.map((d) => d.id));
  const hits = retrieve('vomiting diarrhoea not eating', 'dog', 2);
  assert.ok(hits.length <= 2);
  for (const h of hits) assert.ok(ids.has(h.doc.id));
});

test('every knowledge-base entry has the metadata the UI cites', () => {
  for (const d of KB) {
    for (const k of ['id', 'title', 'org', 'year', 'url', 'summary', 'species', 'keywords', 'reviewStatus', 'lastVerified']) {
      assert.ok(d[k] !== undefined && d[k] !== '', `${d.id} has ${k}`);
    }
    assert.ok(cite(d).startsWith(`${d.title} — ${d.org}`), `${d.id} citation`);
  }
});
