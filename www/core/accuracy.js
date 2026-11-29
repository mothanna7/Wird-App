/* "Today's recitation accuracy": word-weighted over all of the day's recitation sessions. Pure. */

/** @returns {{ pct, sessions, words, wrong, omitted }} or null when there is no session on that date */
export function accuracyOn(sessions, date) {
  const day = (sessions || []).filter(x => x && x.date === date && x.total > 0);
  if (!day.length) return null;
  let read = 0, denom = 0, wrong = 0, omitted = 0;
  for (const x of day) { read += x.read; denom += x.total + (x.added || 0); wrong += x.wrong || 0; omitted += x.omitted || 0; }
  return { pct: Math.max(0, Math.min(100, Math.round(100 * read / denom))), sessions: day.length, words: day.reduce((t, x) => t + x.total, 0), wrong, omitted };
}
