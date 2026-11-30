/* Extra persisted data for the Mushaf / listening features, stored in S.mushaf. Pure functions. */
import { isValidAyah } from './ranges.js';
import { RECITERS, DEFAULT_RECITER } from '../audio/reciters.js';

export const VIEW_MODES = ['auto', 'single', 'spread'];
export const SIZES = ['fit', 'width', 'large'];
export const THEMES = ['app', 'light', 'dark', 'sepia'];
export const MAX_BOOKMARKS = 500;
export const MAX_SESSIONS = 300;
export const HIDE_MODES = ['all', 'ayah', 'hint', 'word'];
export const TIERS = ['lite', 'full'];

export const defaultMushaf = () => ({
  last: null,           // { page, s, a, ts }
  bookmarks: [],        // [{ s, a, ts }]
  sessions: [],         // recitation results: [{ ts, date, mode, s, from, to, score, total, read, wrong, omitted, added }]
  prefs: { view: 'auto', size: 'fit', theme: 'app', nums: true, follow: true,
           reciter: DEFAULT_RECITER, speed: 1, repeatAyah: 1, repeatRange: 1, continueNext: false,
           recTest: false, recHide: 'all', recTier: 'lite', recAuto: true, recAlert: true }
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
    continueNext: p.continueNext === true,
    recTest: p.recTest === true, recHide: oneOf(p.recHide, HIDE_MODES, 'all'), recTier: oneOf(p.recTier, TIERS, 'lite'),
    recAuto: p.recAuto !== false, recAlert: p.recAlert !== false
  };
  const l = m.last;
  if (l && Number.isInteger(l.page) && l.page >= 1 && l.page <= 604) {
    d.last = { page: l.page, s: isValidAyah(l.s, l.a) ? l.s : null, a: isValidAyah(l.s, l.a) ? l.a : null, ts: +l.ts || 0 };
  }
  d.bookmarks = mergeBookmarks([], Array.isArray(m.bookmarks) ? m.bookmarks : []);
  d.sessions = mergeSessions([], Array.isArray(m.sessions) ? m.sessions : []);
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

const nn = (v, hi) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(hi, Math.max(0, v)) : null; };
export function cleanSession(x) {
  if (!x || typeof x !== 'object') return null;
  const s = parseInt(x.s, 10), from = parseInt(x.from, 10), to = parseInt(x.to, 10);
  if (!isValidAyah(s, from) || !isValidAyah(s, to) || to < from) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date))) return null;
  const total = nn(x.total, 100000), read = nn(x.read, 100000), score = nn(x.score, 100);
  if (total == null || read == null || score == null || read > total) return null;
  return { ts: +x.ts || 0, date: x.date, mode: x.mode === 'test' ? 'test' : 'recite', s, from, to, score, total, read,
           wrong: nn(x.wrong, 100000) || 0, omitted: nn(x.omitted, 100000) || 0, added: nn(x.added, 100000) || 0 };
}
/** Union by ts, newest first, capped. */
export function mergeSessions(a, b) {
  const map = new Map();
  for (const x of [...a, ...b]) { const c = cleanSession(x); if (c && !map.has(c.ts + ':' + c.s + ':' + c.from)) map.set(c.ts + ':' + c.s + ':' + c.from, c); }
  return [...map.values()].sort((p, q) => q.ts - p.ts).slice(0, MAX_SESSIONS);
}

/** Merge an imported mushaf block into the current one (backup "merge" mode). */
export function mergeMushaf(cur, inc) {
  const c = cleanMushaf(cur), i = cleanMushaf(inc);
  c.bookmarks = mergeBookmarks(c.bookmarks, i.bookmarks);
  c.sessions = mergeSessions(c.sessions, i.sessions);
  if (i.last && (!c.last || i.last.ts > c.last.ts)) c.last = i.last;
  return c;
}

export function toggleBookmark(list, s, a, now = Date.now()) {
  const has = list.some(x => x.s === s && x.a === a);
  return has ? list.filter(x => !(x.s === s && x.a === a)) : mergeBookmarks(list, [{ s, a, ts: now }]);
}
