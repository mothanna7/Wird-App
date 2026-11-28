/* Ayah-range math. No DOM, no storage: safe to unit test in Node. */
import { AYAH_COUNTS, TOTAL_AYAHS } from './meta.js';

const CUM = [0];
for (let i = 0; i < 114; i++) CUM.push(CUM[i] + AYAH_COUNTS[i]);

export const ayahCount = s => AYAH_COUNTS[s - 1];
export const isValidAyah = (s, a) => Number.isInteger(s) && Number.isInteger(a) && s >= 1 && s <= 114 && a >= 1 && a <= AYAH_COUNTS[s - 1];

/** Global 1-based index of an ayah (1..6236). */
export function ayahId(s, a) {
  if (!isValidAyah(s, a)) throw new RangeError(`bad ayah ${s}:${a}`);
  return CUM[s - 1] + a;
}
/** Inverse of ayahId. */
export function ayahFromId(id) {
  if (!Number.isInteger(id) || id < 1 || id > TOTAL_AYAHS) throw new RangeError(`bad ayah id ${id}`);
  let lo = 1, hi = 114;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (CUM[mid] >= id) hi = mid; else lo = mid + 1; }
  return { s: lo, a: id - CUM[lo - 1] };
}
/** Next ayah in reading order, crossing surah borders; null after 114:6. */
export function nextAyah(s, a) { const id = ayahId(s, a); return id >= TOTAL_AYAHS ? null : ayahFromId(id + 1); }
export function prevAyah(s, a) { const id = ayahId(s, a); return id <= 1 ? null : ayahFromId(id - 1); }

/** Ayahs of one surah between from and to (inclusive), clamped. */
export function surahRange(s, from, to) {
  const n = AYAH_COUNTS[s - 1], f = Math.max(1, from | 0), t = Math.min(n, to == null ? n : to | 0);
  const out = [];
  for (let a = f; a <= t; a++) out.push(a);
  return out;
}
/** Number of ayahs from (s,a) to (s2,a2), inclusive; 0 when reversed. */
export function spanLength(s, a, s2, a2) { return Math.max(0, ayahId(s2, a2) - ayahId(s, a) + 1); }
