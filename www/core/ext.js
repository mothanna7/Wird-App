/* Extra persisted data for the Mushaf / listening features, stored in S.mushaf. Pure functions. */
import { isValidAyah } from './ranges.js';
import { RECITERS, DEFAULT_RECITER } from '../audio/reciters.js';

export const VIEW_MODES = ['auto', 'single', 'spread'];
export const SIZES = ['fit', 'width', 'large'];
export const THEMES = ['app', 'light', 'dark', 'sepia'];
export const MAX_BOOKMARKS = 500;

export const defaultMushaf = () => ({
  last: null,           // { page, s, a, ts }
  bookmarks: [],        // [{ s, a, ts }]
  prefs: { view: 'auto', size: 'fit', theme: 'app', nums: true, follow: true,
           reciter: DEFAULT_RECITER, speed: 1, repeatAyah: 1, repeatRange: 1, continueNext: false }
});

const oneOf = (v, list, d) => list.includes(v) ? v : d;
const num = (v, lo, hi, d) => { v = +v; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

export function cleanMushaf(m) {
  const d = defaultMushaf();
  if (!m || typeof m !== 'object') return d;
  const p = m.prefs && typeof m.prefs === 'object' ? m.prefs : {};
  d.prefs = {
    view: oneOf(p.view, VIEW_MODES, 'auto'), size: oneOf(p.size, SIZES, 'fit'), theme: oneOf(p.theme, THEMES, 'app'),
    nums: p.nums !== false, follow: p.follow !== false,
    reciter: RECITERS.some(x => x.id === p.reciter) ? p.reciter : DEFAULT_RECITER,   // removed/unknown reciters fall back to the default
    speed: num(p.speed, 0.5, 2, 1),
    repeatAyah: Math.round(num(p.repeatAyah, 0, 99, 1)),     // 0 = endless
    repeatRange: Math.round(num(p.repeatRange, 0, 99, 1)),
    continueNext: p.continueNext === true
  };
  const l = m.last;
  if (l && Number.isInteger(l.page) && l.page >= 1 && l.page <= 604) {
    d.last = { page: l.page, s: isValidAyah(l.s, l.a) ? l.s : null, a: isValidAyah(l.s, l.a) ? l.a : null, ts: +l.ts || 0 };
  }
  d.bookmarks = mergeBookmarks([], Array.isArray(m.bookmarks) ? m.bookmarks : []);
  return d;
}

/** Union by (s,a); newest wins; invalid dropped; capped. */
export function mergeBookmarks(a, b) {
  const map = new Map();
  for (const x of [...a, ...b]) {
    if (!x || !isValidAyah(x.s, x.a)) continue;
    const k = x.s * 1000 + x.a, ts = +x.ts || 0;
    if (!map.has(k) || map.get(k).ts < ts) map.set(k, { s: x.s, a: x.a, ts });
  }
  return [...map.values()].sort((p, q) => q.ts - p.ts).slice(0, MAX_BOOKMARKS);
}

/** Merge an imported mushaf block into the current one (backup "merge" mode). */
export function mergeMushaf(cur, inc) {
  const c = cleanMushaf(cur), i = cleanMushaf(inc);
  c.bookmarks = mergeBookmarks(c.bookmarks, i.bookmarks);
  if (i.last && (!c.last || i.last.ts > c.last.ts)) c.last = i.last;
  return c;
}

export function toggleBookmark(list, s, a, now = Date.now()) {
  const has = list.some(x => x.s === s && x.a === a);
  return has ? list.filter(x => !(x.s === s && x.a === a)) : mergeBookmarks(list, [{ s, a, ts: now }]);
}
