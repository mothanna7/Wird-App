import test from 'node:test';
import assert from 'node:assert/strict';
import { pagesData } from './helpers.mjs';
import { buildIndex, normAr } from '../www/mushaf/pages.js';
import { AYAH_COUNTS } from '../www/core/meta.js';
import { ayahId } from '../www/core/ranges.js';

const data = pagesData();
const idx = buildIndex(data);

// Cross-check values (standard Madani 604-page print), typed independently of the data file.
const SURAH_START = [1,2,50,77,106,128,151,177,187,208,221,235,249,255,262,267,282,293,305,312,322,332,342,350,359,367,377,385,396,404,411,415,418,428,434,440,446,453,458,467,477,483,489,496,499,502,507,511,515,518,520,523,526,528,531,534,537,542,545,549,551,553,554,556,558,560,562,564,566,568,570,572,574,575,577,578,580,582,583,585,586,587,587,589,590,591,591,592,593,594,595,595,596,596,597,597,598,598,599,599,600,600,601,601,601,602,602,602,603,603,603,604,604,604];
const JUZ_START_PAGE = [1,22,42,62,82,102,121,142,162,182,201,222,242,262,282,302,322,342,362,382,402,422,442,462,482,502,522,542,562,582];

test('pages.json integrity: 604 pages, order is monotonic, one end marker per ayah', () => {
  assert.equal(data.pages.length, 604);
  let prev = 0, words = 0; const markers = new Set();
  data.pages.forEach(lines => lines.forEach(l => { if (l[0] === 't') for (const it of l[1]) {
    const id = ayahId(it[0], it[1]);
    assert.ok(id >= prev, `order broken at ${it[0]}:${it[1]}`); prev = id;
    if (it[2] === 0) { assert.ok(!markers.has(id), 'two markers for one ayah'); markers.add(id); } else words++;
  } }));
  assert.equal(markers.size, 6236);
  assert.equal(words, 77429); // 77,995 source tokens minus 566 stand-alone number tokens
});
test('surah start pages match the Madani print', () => {
  assert.equal(SURAH_START.length, 114);
  for (let s = 1; s <= 114; s++) assert.equal(idx.surahPage[s], SURAH_START[s - 1], `surah ${s}`);
});
test('juz start pages match the Madani print', () => {
  for (let j = 1; j <= 30; j++) assert.equal(idx.juzPage[j], JUZ_START_PAGE[j - 1], `juz ${j}`);
  assert.equal(idx.juzOfPage(1), 1); assert.equal(idx.juzOfPage(121), 7); assert.equal(idx.juzOfPage(604), 30);
});
test('pageOf, surahs on page, ayahs on page', () => {
  assert.equal(idx.pageOf(2, 255), 42);
  assert.equal(idx.pageOf(18, 1), 293);
  assert.deepEqual(idx.firstAyah(1), { s: 1, a: 1 });
  assert.deepEqual(idx.lastAyah(604), { s: 114, a: 6 });
  assert.deepEqual(idx.surahsOnPage(604), [112, 113, 114]);
  assert.deepEqual(idx.ayahsOfSurahOnPage(604, 113), { from: 1, to: 5 });
  assert.equal(idx.ayahsOfSurahOnPage(604, 2), null);
});
test('spread pairing: 1 right with 2 left, then (3,4) to (603,604)', () => {
  assert.deepEqual(idx.spreadOf(1), { right: 1, left: 2 });
  assert.deepEqual(idx.spreadOf(2), { right: 1, left: 2 });
  assert.deepEqual(idx.spreadOf(603), { right: 603, left: 604 });
  assert.deepEqual(idx.spreadOf(604), { right: 603, left: 604 });
});
test('search: reference, surah name, text with and without diacritics', () => {
  assert.deepEqual(idx.search('2:255')[0], { kind: 'ayah', s: 2, a: 255, page: 42 });
  assert.deepEqual(idx.search('٢ ٢٥٥')[0], { kind: 'ayah', s: 2, a: 255, page: 42 });
  assert.equal(idx.search('999:1').length, 0);
  assert.ok(idx.search('الكهف').some(r => r.kind === 'surah' && r.s === 18));
  assert.ok(idx.search('الله لا اله الا هو الحي القيوم').some(x => x.s === 2 && x.a === 255));
  assert.ok(idx.search('قل هو الله احد').some(x => x.s === 112 && x.a === 1));
  assert.equal(normAr('ٱلرَّحْمَـٰنِ'), 'الرحمن');
});
test('every surah ends on or after the page it starts on', () => {
  for (let s = 1; s <= 114; s++) assert.ok(idx.ayahPage[ayahId(s, AYAH_COUNTS[s - 1])] >= idx.surahPage[s]);
});

test('text clean-ups applied (no stray RTL marks, 5:52 and 11:13 fixed)', () => {
  assert.ok(!JSON.stringify(data).includes('\u200f'));
  assert.ok(idx.ayahText(5, 52).includes('دَآئِرَةٌ') || normAr(idx.ayahText(5, 52)).includes('دايره'));
  assert.ok(normAr(idx.ayahText(11, 13)).includes('افتريه'));
});
