/* Engine-neutral recognition events. Any engine (tilawa today, another model tomorrow) must produce these:
     { k:'pos', t, state:'acquiring'|'locked'|'ambiguous'|'lost', at:{s,a,w}|null }
     { k:'chk', id, t, state:'suspected'|'confirmed'|'resolved'|'uncertain', cls, at:{s,a,w}, conf }
   cls is one of: wrong_word | omitted_word | added_word | skipped_passage
   Word indexes are reference (Tanzil) indexes, 1-based. */

export const MISTAKE_CLASSES = ['wrong_word', 'omitted_word', 'added_word', 'skipped_passage'];

const ref = r => (r && Number.isInteger(r.surah) ? { s: r.surah, a: r.ayah, w: r.word } : null);

/** Converts one tilawa EngineEvent to a neutral event, or null for events we ignore. */
export function fromTilawa(e) {
  if (!e) return null;
  if (e.type === 'position') {
    const best = e.observed && e.observed[0];
    return { k: 'pos', t: e.timeMs, state: e.state, at: best ? ref(best.word) : null };
  }
  if (e.type === 'checker') {
    if (!MISTAKE_CLASSES.includes(e.errorClass)) return null;
    return { k: 'chk', id: e.id, t: e.timeMs, state: e.state, cls: e.errorClass, at: ref(e.location), conf: e.confidence };
  }
  return null;
}
