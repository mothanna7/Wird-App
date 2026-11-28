/* Offline audio: per-surah downloads kept in the Cache API (device storage, never uploaded). */
import { AYAH_COUNTS } from '../core/meta.js';
import { needsBasmala } from '../core/plan.js';
import { ayahUrl, BASE } from './reciters.js';

const BASE_PATH = BASE;

const CACHE = 'wird-audio-v1';

/** Every URL needed to play a whole surah offline (ayahs, plus the basmala recording when it is played). */
export function urlsForSurah(reciter, s) {
  const urls = [];
  if (needsBasmala(s, 1)) urls.push(ayahUrl(reciter, 1, 1));
  for (let a = 1; a <= AYAH_COUNTS[s - 1]; a++) urls.push(ayahUrl(reciter, s, a));
  return urls;
}

const supported = () => typeof caches !== 'undefined';
const open = () => caches.open(CACHE);

export async function isCached(url) {
  if (!supported()) return false;
  try { return !!(await (await open()).match(url)); } catch (e) { return false; }
}

let lastBlobUrl = null;
/** Returns a playable URL: a blob: URL from the offline cache when present, otherwise the network URL. */
export async function resolve(url) {
  if (!supported()) return url;
  try {
    const hit = await (await open()).match(url);
    if (!hit) return url;
    const blob = await hit.blob();
    if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
    return (lastBlobUrl = URL.createObjectURL(blob));
  } catch (e) { return url; }
}

/** How many of a surah's files are stored. */
export async function surahStatus(reciter, s) {
  // the shared basmala recording (001001) belongs to every surah, so it is not counted for surahs other than Al-Fatiha
  const shared = ayahUrl(reciter, 1, 1);
  const urls = urlsForSurah(reciter, s).filter(u => s === 1 || u !== shared);
  if (!supported()) return { have: 0, total: urls.length };
  const c = await open();
  const hits = await Promise.all(urls.map(u => c.match(u).then(Boolean, () => false)));
  return { have: hits.filter(Boolean).length, total: urls.length };
}

/** Downloads missing files (3 at a time). onProgress(done,total). Abortable. Rejects on the first hard failure. */
export async function downloadSurah(reciter, s, onProgress = () => {}, signal) {
  if (!supported()) throw new Error('الجهاز لا يدعم التخزين دون اتصال');
  const c = await open();
  const urls = urlsForSurah(reciter, s);
  let done = 0, i = 0;
  const work = async () => {
    while (i < urls.length) {
      if (signal && signal.aborted) throw new DOMException('aborted', 'AbortError');
      const u = urls[i++];
      if (!(await c.match(u))) {
        const r = await fetch(u, { signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        await c.put(u, r);
      }
      onProgress(++done, urls.length);
    }
  };
  onProgress(0, urls.length);
  await Promise.all([work(), work(), work()]);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
}

export async function removeSurah(reciter, s) {
  if (!supported()) return;
  const c = await open();
  const keep = ayahUrl(reciter, 1, 1);   // the 1:1 recording doubles as the basmala for every surah, so it stays
  for (const u of urlsForSurah(reciter, s)) if (u !== keep) await c.delete(u);
}

/** Deletes cached files that belong to reciters that no longer exist (e.g. after a reciter is removed from the list). */
export async function purgeOrphans(reciters) {
  if (!supported()) return 0;
  const c = await open(), keys = await c.keys(); let n = 0;
  const known = reciters.map(r => BASE_PATH + r.folder + '/');
  for (const k of keys) if (!known.some(p => k.url.startsWith(p))) { await c.delete(k); n++; }
  return n;
}
