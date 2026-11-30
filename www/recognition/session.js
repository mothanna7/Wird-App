/* Turns a stream of neutral recognition events into per-word results and a score. Pure: no DOM, no engine.
   Statuses: read, wrong, omitted, missing (passage word never reached). `sus` = suspected mistake, not yet confirmed. */
import { ordOf, fromOrd, nextOrd } from '../core/wordmap.js';

export const ST = { READ: 'read', WRONG: 'wrong', OMIT: 'omitted', MISS: 'missing', GAP: 'gap' };

/**
 * @param passage  {s, from, to} or null (free recitation: anywhere in the Qur'an)
 * @param wordCount (s, a) => number of reference words in the ayah
 */
export function createRecitation({ passage = null, wordCount }) {
  const first = passage ? ordOf(passage.s, passage.from, 1) : null;
  let last = passage ? ordOf(passage.s, passage.to, wordCount(passage.s, passage.to)) : null;
  const inPassage = o => !passage || (o >= first && o <= last);
  const base = new Map();       // ord -> READ | GAP   (from position events)
  const mistakes = new Map();   // id -> { id, cls, ord, state, conf }
  let cursor = passage ? first : null;   // next word we expect a position for
  let lastLocked = null, state = 'acquiring';

  function walk(from, to, fn) {      // visits from..to-1
    let o = from, guard = 0;
    while (o != null && o < to && guard++ < 5000) { fn(o); o = nextOrd(o, wordCount); }
  }

  function push(ev) {
    if (!ev) return;
    if (ev.k === 'pos') {
      state = ev.state;
      if (ev.state !== 'locked' || !ev.at) return;
      let x = ordOf(ev.at.s, ev.at.a, ev.at.w);
      if (passage) { if (x < first || x > last + 3000) return; if (x > last) x = last; }   // a lock far outside the passage is noise
      if (cursor == null) cursor = x;                      // free recitation: first lock sets the start
      if (x < cursor) return;                              // repeated / earlier word: nothing new
      walk(cursor, x, o => { if (!base.has(o)) base.set(o, ST.GAP); });   // words between two positions: read unless flagged
      base.set(x, ST.READ);
      lastLocked = x; cursor = nextOrd(x, wordCount) ?? x + 1;
    } else if (ev.k === 'chk' && ev.at) {
      const ord = ordOf(ev.at.s, ev.at.a, ev.at.w);
      if (ev.state === 'resolved' || ev.state === 'uncertain') mistakes.delete(ev.id);
      else mistakes.set(ev.id, { id: ev.id, cls: ev.cls, ord, state: ev.state, conf: ev.conf });
    }
  }

  /** Current per-word view: Map ord -> status, plus suspected set and added counts. */
  function view({ countUnreached = false } = {}) {
    const status = new Map(base), sus = new Set(), added = new Map();
    for (const m of mistakes.values()) {
      if (!inPassage(m.ord)) continue;
      if (m.state === 'suspected') { sus.add(m.ord); continue; }
      if (m.cls === 'wrong_word') status.set(m.ord, ST.WRONG);
      else if (m.cls === 'added_word') added.set(m.ord, (added.get(m.ord) || 0) + 1);
      else {
        status.set(m.ord, ST.OMIT);
        // skipped_passage: the whole run of unreported words that follows. omitted_word on the FIRST word of an ayah whose words
        // were all unreported: the whole ayah (a skipped ayah is reported by the engine as one omitted_word at its start).
        const { s: su, a, w } = fromOrd(m.ord);
        const stop = m.cls === 'skipped_passage' ? null : (w === 1 ? ordOf(su, a, wordCount(su, a)) : m.ord);
        let o = nextOrd(m.ord, wordCount), guard = 0;
        while (o != null && status.get(o) === ST.GAP && (stop == null || o <= stop) && guard++ < 5000) { status.set(o, ST.OMIT); o = nextOrd(o, wordCount); }
      }
    }
    for (const [o, s] of status) if (s === ST.GAP) status.set(o, ST.READ);   // unflagged gaps count as read
    if (passage && countUnreached) walk(first, last + 1, o => { if (!status.has(o)) status.set(o, ST.MISS); });
    return { status, sus, added };
  }

  function summary(opts = {}) {
    const { status, added } = view(opts);
    let read = 0, wrong = 0, omitted = 0, missing = 0, addedN = 0;
    for (const s of status.values()) { if (s === ST.READ) read++; else if (s === ST.WRONG) wrong++; else if (s === ST.OMIT) omitted++; else if (s === ST.MISS) missing++; }
    for (const n of added.values()) addedN += n;
    const total = passage ? passage.total ?? countWords() : read + wrong + omitted + missing;
    const score = total ? Math.max(0, Math.min(100, Math.round(100 * read / (total + addedN)))) : 0;
    return { total, read, wrong, omitted, missing, added: addedN, score, segments: segments(status) };
  }
  function countWords() { let n = 0; walk(first, last + 1, () => n++); return n; }

  /** Ayah ranges that were attempted (a read or wrong word), per surah: what the tracker should log. */
  function segments(status) {
    const per = new Map();
    for (const [o, s] of status) {
      if (s !== ST.READ && s !== ST.WRONG) continue;
      const { s: su, a } = fromOrd(o), r = per.get(su);
      if (!r) per.set(su, { s: su, from: a, to: a }); else { r.from = Math.min(r.from, a); r.to = Math.max(r.to, a); }
    }
    return [...per.values()].sort((x, y) => x.s - y.s);
  }

  /** Ends the passage at the ayah of the last locked word (auto-continue: only what was actually reached counts). */
  function trim() {
    if (!passage || lastLocked == null) return;
    const { s, a } = fromOrd(lastLocked), end = ordOf(s, a, wordCount(s, a));
    if (end < last) { last = end; passage = { s: passage.s, from: passage.from, to: a }; }
  }
  /** Ids of mistakes that are no longer just suspected (used for the vibration / beep alert). */
  function errors() {
    const out = [];
    for (const m of mistakes.values()) if (m.state !== 'suspected' && inPassage(m.ord)) out.push(m.id);
    return out;
  }

  /** Per-ayah tallies for the passage (or for ayahs seen in free mode). */
  function perAyah(opts = {}) {
    const { status } = view(opts), per = new Map();
    for (const [o, s] of status) {
      const { s: su, a } = fromOrd(o), k = su * 1000 + a;
      const r = per.get(k) || { s: su, a, read: 0, wrong: 0, omitted: 0, missing: 0 };
      r[s === ST.READ ? 'read' : s === ST.WRONG ? 'wrong' : s === ST.OMIT ? 'omitted' : 'missing']++;
      per.set(k, r);
    }
    return [...per.values()].sort((x, y) => x.s - y.s || x.a - y.a);
  }

  return {
    push, view, summary, perAyah, trim, errors,
    get state() { return state; },
    get position() { return lastLocked == null ? null : fromOrd(lastLocked); },
    get cursor() { return cursor; },
    get reachedEnd() { return !!passage && lastLocked != null && lastLocked >= last; },
    get passage() { return passage; }
  };
}
