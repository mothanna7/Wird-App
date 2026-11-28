import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDataJs } from './helpers.mjs';
import { AYAH_COUNTS, SURAH_NAMES, JUZ_START, TOTAL_AYAHS } from '../www/core/meta.js';
import { ayahId, ayahFromId, nextAyah, prevAyah, surahRange, spanLength, isValidAyah } from '../www/core/ranges.js';
import { createPlan, listSteps } from '../www/core/plan.js';
import { cleanMushaf, mergeMushaf, toggleBookmark, defaultMushaf } from '../www/core/ext.js';

test('meta matches data.js', () => {
  const d = loadDataJs();
  assert.deepEqual(AYAH_COUNTS, [...d.SURAHS.map(x => x[1])]);
  assert.deepEqual(SURAH_NAMES, [...d.SURAHS.map(x => x[0])]);
  assert.deepEqual(JSON.parse(JSON.stringify(JUZ_START)), JSON.parse(JSON.stringify(d.JUZ_START)));
  assert.equal(AYAH_COUNTS.reduce((a, b) => a + b, 0), TOTAL_AYAHS);
});

test('ayahId and ayahFromId round-trip for all 6236 ayahs', () => {
  let n = 0;
  for (let s = 1; s <= 114; s++) for (let a = 1; a <= AYAH_COUNTS[s - 1]; a++) {
    n++; assert.equal(ayahId(s, a), n); assert.deepEqual(ayahFromId(n), { s, a });
  }
  assert.equal(n, 6236);
});

test('next/prev cross surah borders and stop at the ends', () => {
  assert.deepEqual(nextAyah(1, 7), { s: 2, a: 1 });
  assert.deepEqual(prevAyah(2, 1), { s: 1, a: 7 });
  assert.equal(nextAyah(114, 6), null);
  assert.equal(prevAyah(1, 1), null);
});

test('range helpers', () => {
  assert.deepEqual(surahRange(1, 3, 5), [3, 4, 5]);
  assert.deepEqual(surahRange(112, 1), [1, 2, 3, 4]);
  assert.deepEqual(surahRange(112, 3, 99), [3, 4]);
  assert.equal(spanLength(1, 1, 1, 7), 7);
  assert.equal(spanLength(1, 7, 2, 2), 3);
  assert.equal(spanLength(2, 1, 1, 1), 0);
  assert.equal(isValidAyah(2, 287), false);
  assert.throws(() => ayahId(115, 1), RangeError);
  assert.throws(() => ayahFromId(0), RangeError);
});

test('plan: plain surah with basmala', () => {
  const st = listSteps(createPlan({ s: 112, from: 1, to: 4 }));
  assert.deepEqual(st.map(x => x.kind + x.a), ['basmala1', 'ayah1', 'ayah2', 'ayah3', 'ayah4']);
});
test('plan: no basmala for Fatiha, Tawbah, or when starting mid-surah', () => {
  assert.equal(listSteps(createPlan({ s: 1, from: 1, to: 7 })).length, 7);
  assert.equal(listSteps(createPlan({ s: 9, from: 1, to: 3 })).length, 3);
  assert.equal(listSteps(createPlan({ s: 112, from: 2, to: 4 })).length, 3);
});
test('plan: repeat ayah x3 and range x2', () => {
  const st = listSteps(createPlan({ s: 112, from: 2, to: 3, repeatAyah: 3, repeatRange: 2 }));
  assert.deepEqual(st.map(x => x.a).join(''), '222333222333');
  assert.deepEqual(st.map(x => x.pass).join(''), '111111222222');
});
test('plan: basmala repeats per pass, not per ayah repeat', () => {
  const st = listSteps(createPlan({ s: 112, from: 1, to: 2, repeatAyah: 2, repeatRange: 2 }));
  assert.deepEqual(st.map(x => (x.kind === 'basmala' ? 'B' : x.a)).join(''), 'B1122B1122');
});
test('plan: endless repeat never finishes, prev and jumpTo work', () => {
  const p = createPlan({ s: 112, from: 1, to: 4, repeatAyah: 0, basmala: false });
  for (let i = 0; i < 50; i++) assert.ok(p.next());
  assert.equal(p.jumpTo(3).a, 3);
  assert.equal(p.prev().a, 2);
  assert.equal(p.jumpTo(9), null);
});
test('plan: clamps bad ranges', () => {
  const p = createPlan({ s: 112, from: 0, to: 99, basmala: false });
  assert.equal(p.from, 1); assert.equal(p.to, 4);
  assert.throws(() => createPlan({ s: 200 }));
});

test('mushaf ext: a saved removed reciter falls back to the default', () => {
  assert.equal(cleanMushaf({ prefs: { reciter: 'alafasy' } }).prefs.reciter, 'muaiqly');
  assert.equal(cleanMushaf({ prefs: { reciter: 'husary' } }).prefs.reciter, 'husary');
  assert.equal(defaultMushaf().prefs.reciter, 'muaiqly');
});

test('mushaf ext: clean, merge, bookmarks', () => {
  assert.deepEqual(cleanMushaf(null), defaultMushaf());
  const c = cleanMushaf({ prefs: { view: 'bad', speed: 9, repeatAyah: -3, size: 'large' },
    last: { page: 700, s: 1, a: 1 }, bookmarks: [{ s: 2, a: 255, ts: 5 }, { s: 2, a: 999, ts: 1 }, null, { s: 2, a: 255, ts: 9 }] });
  assert.equal(c.prefs.view, 'auto'); assert.equal(c.prefs.speed, 2); assert.equal(c.prefs.repeatAyah, 0); assert.equal(c.prefs.size, 'large');
  assert.equal(c.last, null);
  assert.deepEqual(c.bookmarks, [{ s: 2, a: 255, ts: 9 }]);
  const m = mergeMushaf({ bookmarks: [{ s: 1, a: 1, ts: 1 }], last: { page: 5, ts: 10 } }, { bookmarks: [{ s: 3, a: 1, ts: 2 }], last: { page: 9, ts: 20 } });
  assert.equal(m.bookmarks.length, 2); assert.equal(m.last.page, 9);
  let b = toggleBookmark([], 2, 255, 1); assert.equal(b.length, 1);
  b = toggleBookmark(b, 2, 255, 2); assert.equal(b.length, 0);
});
