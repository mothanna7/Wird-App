/* Mushaf page index: ayah <-> page, surah/juz start pages, text search. Pure (no DOM); data is injected. */
import { AYAH_COUNTS, SURAH_NAMES, JUZ_START, TOTAL_AYAHS } from '../core/meta.js';
import { ayahId, ayahFromId } from '../core/ranges.js';

export const PAGES = 604;
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u08D3-\u08FF\u200c\u200d]/g;
/** Arabic search normalisation: drops diacritics/Quranic marks, unifies alef/ya/ta-marbuta/hamza carriers. */
export const normAr = s => String(s).replace(MARKS, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/\s+/g, ' ').trim();
const ARDIGITS = '٠١٢٣٤٥٦٧٨٩';
export const toLatinDigits = s => String(s).replace(/[٠-٩]/g, d => ARDIGITS.indexOf(d));

/** data = parsed pages.json. Returns the index object. */
export function buildIndex(data) {
  const pages = data.pages;
  if (pages.length !== PAGES) throw new Error('expected 604 pages');
  const ayahPage = new Uint16Array(TOTAL_AYAHS + 2);          // first page on which an ayah starts
  const ayahLastPage = new Uint16Array(TOTAL_AYAHS + 2);      // last page on which it has words
  const first = new Array(PAGES + 1), last = new Array(PAGES + 1);
  const headerPage = new Array(115).fill(0);
  const wcnt = new Uint16Array(TOTAL_AYAHS + 2);                // layout word count per ayah (markers excluded)
  pages.forEach((lines, i) => {
    const p = i + 1;
    for (const l of lines) {
      if (l[0] === 'h') { if (!headerPage[l[1]]) headerPage[l[1]] = p; continue; }
      if (l[0] !== 't') continue;
      for (const it of l[1]) {
        const id = ayahId(it[0], it[1]);
        if (!ayahPage[id]) ayahPage[id] = p;
        ayahLastPage[id] = p;
        if (it[2] > wcnt[id]) wcnt[id] = it[2];
        if (!first[p]) first[p] = { s: it[0], a: it[1] };
        last[p] = { s: it[0], a: it[1] };
      }
    }
  });
  const surahPage = [0]; for (let s = 1; s <= 114; s++) surahPage.push(ayahPage[ayahId(s, 1)]);
  const juzPage = [0]; for (let j = 1; j <= 30; j++) juzPage.push(ayahPage[ayahId(JUZ_START[j - 1][0], JUZ_START[j - 1][1])]);

  let rawCache = null, normCache = null;
  const rawTexts = () => {                                    // lazily: original text per ayah id
    if (rawCache) return rawCache;
    const parts = new Array(TOTAL_AYAHS + 1).fill('');
    pages.forEach(lines => lines.forEach(l => { if (l[0] === 't') for (const it of l[1]) if (it[2] > 0) { const id = ayahId(it[0], it[1]); parts[id] += (parts[id] ? ' ' : '') + it[4]; } }));
    return (rawCache = parts);
  };
  const ayahTexts = () => normCache || (normCache = rawTexts().map(normAr));

  return {
    ayahText: (s, a) => rawTexts()[ayahId(s, a)],
    pages, headerPage, ayahPage, ayahLastPage, surahPage, juzPage,
    layoutWordCount: (s, a) => wcnt[ayahId(s, a)],
    pageOf: (s, a) => ayahPage[ayahId(s, a)],
    firstAyah: p => first[p], lastAyah: p => last[p],
    juzOfPage(p) { let j = 1; for (let k = 1; k <= 30; k++) if (juzPage[k] <= p) j = k; return j; },
    /** Surahs that have at least one ayah on page p, in order. */
    surahsOnPage(p) {
      const f = first[p], l = last[p], out = [];
      for (let s = f.s; s <= l.s; s++) out.push(s);
      return out;
    },
    /** Ayahs of surah s that appear on page p: {from,to} or null. */
    ayahsOfSurahOnPage(p, s) {
      const f = first[p], l = last[p];
      if (s < f.s || s > l.s) return null;
      return { from: s === f.s ? f.a : 1, to: s === l.s ? l.a : AYAH_COUNTS[s - 1] };
    },
    /** Spread (two-page) pairing: page 1 is on the right with 2 on the left, then (3,4) ... (603,604). */
    spreadOf(p) { const odd = p % 2 === 1 ? p : p - 1; return { right: odd, left: odd + 1 <= PAGES ? odd + 1 : null }; },
    search(q, limit = 60) {
      const out = [], raw = toLatinDigits(q).trim();
      if (!raw) return out;
      const ref = raw.match(/^(\d{1,3})\s*[:\/\-.\s]\s*(\d{1,3})$/);
      if (ref) {
        const s = +ref[1], a = +ref[2];
        if (s >= 1 && s <= 114 && a >= 1 && a <= AYAH_COUNTS[s - 1]) out.push({ kind: 'ayah', s, a, page: ayahPage[ayahId(s, a)] });
        return out;
      }
      const n = normAr(raw);
      if (!n) return out;
      SURAH_NAMES.forEach((name, i) => { if (normAr(name).includes(n.replace(/^(سوره|سورة)\s*/, ''))) out.push({ kind: 'surah', s: i + 1, page: surahPage[i + 1] }); });
      const toks = n.split(' ');
      const T = ayahTexts();
      for (let id = 1; id <= TOTAL_AYAHS && out.length < limit; id++) {
        const t = T[id];
        if (t.includes(n) || (toks.length > 1 && toks.every(k => t.includes(k)))) { const { s, a } = ayahFromId(id); out.push({ kind: 'ayah', s, a, page: ayahPage[id] }); }
      }
      return out;
    }
  };
}
