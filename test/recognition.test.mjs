import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pagesData } from './helpers.mjs';
import { buildIndex } from '../www/mushaf/pages.js';
import { SPLIT, layoutToRef, refToLayout, refWordCount, ordOf, fromOrd, nextOrd } from '../www/core/wordmap.js';
import { fromTilawa } from '../www/recognition/events.js';
import { createRecitation, ST } from '../www/recognition/session.js';

const idx = buildIndex(pagesData());
const lcCache = new Map();
const layoutCount = (s, a) => {
  const k = s * 1000 + a;
  if (!lcCache.has(k)) { let n = 0; idx.pages.forEach(p => p.forEach(l => { if (l[0] === 't') for (const it of l[1]) if (it[0] === s && it[1] === a && it[2] > n) n = it[2]; })); lcCache.set(k, n); }
  return lcCache.get(k);
};
const wc = refWordCount(layoutCount);

test('word map: layout and reference indexes around the four split words', () => {
  assert.deepEqual(Object.keys(SPLIT).sort(), ['13:37', '2:181', '37:130', '8:6']);
  assert.deepEqual(layoutToRef(2, 181, 2), [2, 2]);
  assert.deepEqual(layoutToRef(2, 181, 3), [3, 4]);
  assert.deepEqual(layoutToRef(2, 181, 4), [5, 5]);
  assert.equal(refToLayout(2, 181, 3), 3); assert.equal(refToLayout(2, 181, 4), 3); assert.equal(refToLayout(2, 181, 5), 4);
  assert.deepEqual(layoutToRef(1, 1, 3), [3, 3]);
  for (let w = 1; w <= layoutCount(37, 130); w++) { const [a, b] = layoutToRef(37, 130, w); assert.equal(refToLayout(37, 130, a), w); assert.equal(refToLayout(37, 130, b), w); }
  assert.equal(wc(37, 130), 4); assert.equal(wc(2, 181), 14); assert.equal(wc(112, 1), 4);
});
test('ord helpers', () => {
  assert.deepEqual(fromOrd(ordOf(2, 255, 7)), { s: 2, a: 255, w: 7 });
  assert.equal(nextOrd(ordOf(112, 1, 4), wc), ordOf(112, 2, 1));
  assert.equal(nextOrd(ordOf(1, 7, wc(1, 7)), wc), ordOf(2, 1, 1));
  assert.equal(nextOrd(ordOf(114, 6, wc(114, 6)), wc), null);
});

const pos = (s, a, w, t = 0, state = 'locked') => ({ k: 'pos', t, state, at: { s, a, w } });
const chk = (id, cls, s, a, w, state = 'confirmed') => ({ k: 'chk', id, t: 0, state, cls, at: { s, a, w }, conf: 0.9 });
const P112 = { s: 112, from: 1, to: 4 };

test('reducer: clean recitation scores 100; unflagged gaps (sparse positions) count as read', () => {
  const r = createRecitation({ passage: P112, wordCount: wc });
  [pos(112, 1, 4), pos(112, 2, 1), pos(112, 2, 2), pos(112, 3, 1), pos(112, 3, 4), pos(112, 4, 5)].forEach(e => r.push(e));
  const s = r.summary({ countUnreached: true });
  assert.equal(s.total, 15); assert.equal(s.read, 15); assert.equal(s.score, 100);
  assert.deepEqual(s.segments, [{ s: 112, from: 1, to: 4 }]);
});
test('reducer: wrong, omitted and added words lower the score', () => {
  const r = createRecitation({ passage: P112, wordCount: wc });
  [pos(112, 1, 4), pos(112, 2, 2), pos(112, 3, 4), pos(112, 4, 5), chk('a', 'wrong_word', 112, 2, 1), chk('b', 'omitted_word', 112, 3, 2), chk('c', 'added_word', 112, 4, 1)].forEach(e => r.push(e));
  const s = r.summary({ countUnreached: true });
  assert.equal(s.wrong, 1); assert.equal(s.omitted, 1); assert.equal(s.added, 1);   // one omitted word in a sparse gap: only that word
  assert.equal(s.score, Math.round(100 * 13 / 16));
  assert.equal(r.view().status.get(ordOf(112, 2, 1)), ST.WRONG);
  assert.equal(r.view().status.get(ordOf(112, 3, 3)), ST.READ);
});
test('reducer: omitted first word of an unreported ayah marks the whole ayah, not the next one', () => {
  const r = createRecitation({ passage: P112, wordCount: wc });
  [pos(112, 1, 4), chk('x', 'omitted_word', 112, 2, 1, 'suspected'), pos(112, 3, 2), chk('x', 'omitted_word', 112, 2, 1)].forEach(e => r.push(e));
  const st = r.view().status;
  assert.equal(st.get(ordOf(112, 2, 1)), ST.OMIT); assert.equal(st.get(ordOf(112, 2, 2)), ST.OMIT);
  assert.equal(st.get(ordOf(112, 3, 1)), ST.READ); assert.equal(st.get(ordOf(112, 3, 2)), ST.READ);
});
test('reducer: suspected is tentative; resolved (self-correction) removes the mistake', () => {
  const r = createRecitation({ passage: P112, wordCount: wc });
  r.push(pos(112, 1, 4)); r.push(chk('m', 'wrong_word', 112, 2, 1, 'suspected'));
  assert.ok(r.view().sus.has(ordOf(112, 2, 1))); assert.equal(r.summary().wrong, 0);
  r.push(chk('m', 'wrong_word', 112, 2, 1, 'confirmed')); assert.equal(r.summary().wrong, 1);
  r.push(chk('m', 'wrong_word', 112, 2, 1, 'resolved')); assert.equal(r.summary().wrong, 0);
});
test('reducer: stopping early counts unreached words as missing only when asked', () => {
  const r = createRecitation({ passage: P112, wordCount: wc });
  r.push(pos(112, 1, 4)); r.push(pos(112, 2, 2));
  assert.equal(r.summary().missing, 0);
  const s = r.summary({ countUnreached: true });
  assert.equal(s.missing, 9); assert.equal(s.score, Math.round(100 * 6 / 15));
});
test('reducer: outside the passage is ignored, beyond the end clamps, repeats do nothing', () => {
  const r = createRecitation({ passage: P112, wordCount: wc });
  r.push(pos(111, 1, 3)); r.push(pos(114, 1, 1));
  r.push(pos(112, 2, 2)); r.push(pos(112, 1, 2)); r.push(pos(112, 2, 2));
  assert.equal(r.view().status.size, 6);
  r.push(pos(113, 1, 2));
  assert.equal(r.view().status.size, 15);
});
test('reducer: free recitation starts at the first lock and reports ayah segments per surah', () => {
  const r = createRecitation({ passage: null, wordCount: wc });
  r.push(pos(1, 7, 3, 0, 'ambiguous')); assert.equal(r.view().status.size, 0);
  r.push(pos(1, 7, 3)); r.push(pos(2, 1, 1)); r.push(pos(2, 2, 2));
  assert.deepEqual(r.summary().segments, [{ s: 1, from: 7, to: 7 }, { s: 2, from: 1, to: 2 }]);
  assert.equal(r.position.s, 2);
});
test('tilawa event adapter maps fields and ignores unsupported classes', () => {
  const p = fromTilawa({ type: 'position', v: 1, timeMs: 10, state: 'locked', observed: [{ word: { surah: 2, ayah: 5, word: 3 } }], expected: null });
  assert.deepEqual(p, { k: 'pos', t: 10, state: 'locked', at: { s: 2, a: 5, w: 3 } });
  assert.equal(fromTilawa({ type: 'position', timeMs: 1, state: 'acquiring', observed: [] }).at, null);
  const c = fromTilawa({ type: 'checker', id: 'z', timeMs: 5, state: 'confirmed', errorClass: 'wrong_word', location: { surah: 1, ayah: 2, word: 1 }, confidence: 0.8 });
  assert.equal(c.cls, 'wrong_word'); assert.deepEqual(c.at, { s: 1, a: 2, w: 1 });
  assert.equal(fromTilawa({ type: 'checker', errorClass: 'short_vowel', location: { surah: 1, ayah: 1, word: 1 } }), null);
  assert.equal(fromTilawa({ type: 'capabilities' }), null);
});

// ---- replay of REAL engine traces recorded by tools/recog/pipeline.mjs (spliced real recordings, lite model) ----
const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/traces.json', import.meta.url), 'utf8'));
const replay = key => {
  const t = fx.traces[key]; const r = createRecitation({ passage: t.passage, wordCount: wc });
  t.events.forEach(e => r.push(e)); return r.summary({ countUnreached: true });
};
test('real traces: correct recitations score 100 with no flags', () => {
  for (const k of ['muaiqly_112_correct', 'husary_112_correct', 'husary_1_correct']) { const s = replay(k); assert.equal(s.score, 100, k); assert.equal(s.wrong + s.omitted + s.added, 0, k); }
});
test('real traces: every spliced error recitation of Al-Ikhlas is flagged and scores below 100', () => {
  for (const rid of ['muaiqly', 'husary']) for (const c of ['skipWord', 'swapWord', 'skipAyah']) {
    const s = replay(`${rid}_112_${c}`);
    assert.ok(s.wrong + s.omitted > 0, `${rid} ${c} not flagged`); assert.ok(s.score < 100, `${rid} ${c}`);
  }
});
test('real traces: a skipped ayah is marked omitted for its words (Husary, Al-Fatiha ayah 2 skipped)', () => {
  const s = replay('husary_1_skipAyah'); assert.ok(s.omitted >= 4); assert.ok(s.score < 85);
});
test('known limitation recorded: Muaiqly Al-Fatiha correct run gets one false wrong_word flag', () => {
  const s = replay('muaiqly_1_correct'); assert.equal(s.wrong, 1); assert.ok(s.score >= 95);
});

test('session: errors() lists only non-suspected mistakes; trim() ends the passage at the last reached ayah', () => {
  const rec = createRecitation({ passage: { s: 1, from: 1, to: 7 }, wordCount: wc });
  assert.equal(rec.reachedEnd, false);
  rec.push({ k: 'pos', state: 'locked', at: { s: 1, a: 1, w: 1 } });
  rec.push({ k: 'pos', state: 'locked', at: { s: 1, a: 2, w: 1 } });
  rec.push({ k: 'chk', id: 'x', state: 'suspected', cls: 'wrong_word', at: { s: 1, a: 2, w: 1 } });
  assert.deepEqual(rec.errors(), []);                         // suspected = no alert yet
  rec.push({ k: 'chk', id: 'x', state: 'confirmed', cls: 'wrong_word', at: { s: 1, a: 2, w: 1 } });
  assert.deepEqual(rec.errors(), ['x']);
  rec.push({ k: 'chk', id: 'x', state: 'resolved', cls: 'wrong_word', at: { s: 1, a: 2, w: 1 } });
  assert.deepEqual(rec.errors(), []);                         // self-correction cancels it
  rec.push({ k: 'chk', id: 'y', state: 'confirmed', cls: 'wrong_word', at: { s: 1, a: 2, w: 1 } });
  rec.trim();
  assert.equal(rec.passage.to, 2);
  const sm = rec.summary({ countUnreached: true });
  assert.equal(sm.total, wc(1, 1) + wc(1, 2));
  assert.equal(sm.wrong, 1); assert.equal(sm.missing, wc(1, 2) - 1);   // only ayahs 1-2 count, not 3-7
});

test('session: reachedEnd turns true on the passage last word; free recitation never reports it', () => {
  const rec = createRecitation({ passage: { s: 112, from: 1, to: 4 }, wordCount: wc });
  rec.push({ k: 'pos', state: 'locked', at: { s: 112, a: 4, w: wc(112, 4) - 1 } });
  assert.equal(rec.reachedEnd, false);
  rec.push({ k: 'pos', state: 'locked', at: { s: 112, a: 4, w: wc(112, 4) } });
  assert.equal(rec.reachedEnd, true);
  const free = createRecitation({ passage: null, wordCount: wc });
  free.push({ k: 'pos', state: 'locked', at: { s: 1, a: 1, w: 1 } });
  assert.equal(free.reachedEnd, false); free.trim(); assert.equal(free.passage, null);
});
