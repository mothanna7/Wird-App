/* Playback plan: turns "surah, from, to, repeat ayah N, repeat range M" into an ordered list of steps.
   repeat 0 means endless. Pure logic; the audio element lives in audio/player.js. */
import { AYAH_COUNTS } from './meta.js';

export const needsBasmala = (s, a) => a === 1 && s !== 1 && s !== 9;

/**
 * @returns cursor with current(), next(), prev(), jumpTo(a), reset()
 * A step is { s, a, kind: 'basmala'|'ayah', rep, pass }  (rep = ayah repetition 1.., pass = range repetition 1..)
 * Basmala (the recording of 1:1) is played before ayah 1 of every surah except 1 and 9, once per pass, not per repeat.
 */
export function createPlan({ s, from = 1, to, repeatAyah = 1, repeatRange = 1, basmala = true }) {
  const n = AYAH_COUNTS[s - 1];
  if (!n) throw new RangeError('bad surah');
  const f = Math.min(Math.max(1, from), n), t = Math.min(Math.max(f, to == null ? n : to), n);
  const ra = repeatAyah === 0 ? Infinity : Math.max(1, repeatAyah);
  const rr = repeatRange === 0 ? Infinity : Math.max(1, repeatRange);
  let a = f, rep = 1, pass = 1, inBasmala = basmala && needsBasmala(s, f), done = false;

  const cur = () => done ? null : { s, a, kind: inBasmala ? 'basmala' : 'ayah', rep, pass };
  return {
    s, from: f, to: t, repeatAyah: ra, repeatRange: rr,
    current: cur,
    next() {
      if (done) return null;
      if (inBasmala) { inBasmala = false; return cur(); }
      if (rep < ra) { rep++; return cur(); }
      rep = 1;
      if (a < t) { a++; return cur(); }
      if (pass < rr) { pass++; a = f; inBasmala = basmala && needsBasmala(s, f); return cur(); }
      done = true; return null;
    },
    /** Previous ayah (restarts the current one if it was already repeated). */
    prev() {
      done = false; inBasmala = false; rep = 1;
      if (a > f) a--; else if (pass > 1) { pass--; a = t; }
      return cur();
    },
    jumpTo(ayah) {
      if (ayah < f || ayah > t) return null;
      done = false; a = ayah; rep = 1; inBasmala = false;
      return cur();
    },
    isDone: () => done
  };
}

/** All steps as an array (finite plans only); handy for tests. */
export function listSteps(plan) {
  const out = []; let st = plan.current();
  for (let guard = 0; st && guard < 100000; guard++) { out.push(st); st = plan.next(); }
  return out;
}
