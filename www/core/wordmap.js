/* Word indexes. The Mushaf layout and the recognizer's reference (Tanzil Uthmani) agree on every ayah
   except four, where the layout prints one word that the reference splits in two:
     2:181 "بعد ما", 8:6 "بعد ما", 13:37 "بعد ما", 37:130 "إل ياسين".
   Everything in the recognition code uses REFERENCE indexes; the reader shows LAYOUT words. This maps between them. */
import { AYAH_COUNTS } from './meta.js';
import { ayahId, ayahFromId } from './ranges.js';

/** layout word index (1-based) that is two reference words, per ayah */
export const SPLIT = { '2:181': 3, '8:6': 4, '13:37': 8, '37:130': 3 };
const splitAt = (s, a) => SPLIT[s + ':' + a] || 0;

/** [first, last] reference word indexes covered by a layout word. */
export function layoutToRef(s, a, w) {
  const k = splitAt(s, a);
  if (!k || w < k) return [w, w];
  if (w === k) return [k, k + 1];
  return [w + 1, w + 1];
}
/** Layout word index that contains a reference word. */
export function refToLayout(s, a, rw) {
  const k = splitAt(s, a);
  if (!k || rw <= k) return rw;
  if (rw === k + 1) return k;
  return rw - 1;
}

/** Order key: increases along reading order, unique per word. */
export const ordOf = (s, a, w) => ayahId(s, a) * 1000 + w;
export const fromOrd = o => { const id = Math.floor(o / 1000); const { s, a } = ayahFromId(id); return { s, a, w: o - id * 1000 }; };

/**
 * Builds a function wc(s,a) = number of reference words, from the layout's per-ayah word counts.
 * layoutCount(s,a) must return the number of layout words (markers excluded).
 */
export const refWordCount = layoutCount => (s, a) => layoutCount(s, a) + (splitAt(s, a) ? 1 : 0);

/** Next word in reading order (crossing ayah and surah borders) or null after the last word. */
export function nextOrd(o, wc) {
  const { s, a, w } = fromOrd(o);
  if (w < wc(s, a)) return o + 1;
  const id = ayahId(s, a);
  if (id >= 6236) return null;
  const n = ayahFromId(id + 1);
  return ordOf(n.s, n.a, 1);
}
export { AYAH_COUNTS };
