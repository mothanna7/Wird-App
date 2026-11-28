/* Ayah-by-ayah audio player: plan (repeat logic) + <audio> element + offline cache + sleep timer + media session. */
import { createPlan } from '../core/plan.js';
import { ayahUrl, reciterById, DEFAULT_RECITER } from './reciters.js';
import { resolve } from './store.js';

export function createPlayer() {
  const audio = new Audio();
  audio.preload = 'auto';
  const pre = new Audio();               // warms the browser cache with the next file
  pre.preload = 'auto'; pre.muted = true;

  const L = {};                          // listeners
  const emit = (t, d) => (L[t] || []).forEach(f => { try { f(d); } catch (e) { console.error(e); } });
  let plan = null, step = null, reciter = reciterById(DEFAULT_RECITER), speed = 1, playing = false;
  let sleepTimer = null, sleepEnd = null, sleepAtSurahEnd = false, token = 0, retried = false;

  function mediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const ms = navigator.mediaSession;
      ms.setActionHandler('play', () => api.resume());
      ms.setActionHandler('pause', () => api.pause());
      ms.setActionHandler('nexttrack', () => api.next());
      ms.setActionHandler('previoustrack', () => api.prev());
    } catch (e) {}
  }
  function setMeta(meta) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    try { navigator.mediaSession.metadata = new MediaMetadata(meta); } catch (e) {}
  }

  async function startStep(st) {
    const my = ++token;
    step = st; retried = false;
    if (!st) return finish();
    const url = st.kind === 'basmala' ? ayahUrl(reciter, 1, 1) : ayahUrl(reciter, st.s, st.a);
    emit('step', st);
    const src = await resolve(url);
    if (my !== token) return;
    audio.src = src;
    audio.playbackRate = speed; audio.defaultPlaybackRate = speed;
    try { await audio.play(); playing = true; emit('state', { playing }); }
    catch (e) { if (my === token) fail(e); return; }
    setMeta({ title: `آية ${st.a}`, artist: reciter.name, album: `سورة ${st.s}` });
    preloadNext(st);
  }
  function preloadNext(st) {
    if (!plan || st.kind === 'basmala') return;
    if (st.a < plan.to) pre.src = ayahUrl(reciter, st.s, st.a + 1);
  }
  function fail(e) {
    playing = false; emit('state', { playing });
    emit('error', { message: navigator.onLine === false ? 'لا يوجد اتصال، نزّل السورة للاستماع دون إنترنت' : 'تعذر تشغيل الصوت', error: e });
  }
  function finish() {
    playing = false; step = null; clearSleepIfSurahEnd(true);
    emit('state', { playing }); emit('done', { plan });
  }
  function clearSleepIfSurahEnd(ended) {
    if (ended && sleepAtSurahEnd) { api.cancelSleep(); }
  }

  audio.addEventListener('ended', () => { if (plan) startStep(plan.next()); });
  audio.addEventListener('error', () => {
    if (!step) return;
    if (!retried) { retried = true; const t = audio.currentTime; audio.load(); audio.play().then(() => { audio.currentTime = t; }).catch(() => fail(audio.error)); }
    else fail(audio.error);
  });
  audio.addEventListener('timeupdate', () => { if (audio.duration) emit('progress', { t: audio.currentTime, d: audio.duration }); });

  const api = {
    on(t, f) { (L[t] = L[t] || []).push(f); return () => { L[t] = L[t].filter(x => x !== f); }; },
    get playing() { return playing; },
    get step() { return step; },
    get plan() { return plan; },
    get reciter() { return reciter; },
    get speed() { return speed; },
    get sleep() { return sleepTimer || sleepAtSurahEnd ? { endsAt: sleepEnd, atSurahEnd: sleepAtSurahEnd } : null; },

    /** opts: { s, from, to, repeatAyah, repeatRange, basmala } */
    play(opts) { mediaSession(); plan = createPlan(opts); return startStep(plan.current()); },
    pause() { audio.pause(); playing = false; emit('state', { playing }); },
    resume() { if (!plan || !step) return; audio.play().then(() => { playing = true; emit('state', { playing }); }).catch(fail); },
    toggle() { if (playing) api.pause(); else api.resume(); },
    next() { if (!plan) return; const cur = step; let n = plan.next();
      while (n && cur && n.kind === 'ayah' && n.a === cur.a && n.pass === cur.pass && n.rep > 1) n = plan.next();   // skip remaining repeats
      return startStep(n); },
    prev() { if (!plan) return; if (audio.currentTime > 3) { audio.currentTime = 0; return; } return startStep(plan.prev()); },
    stop() { token++; audio.pause(); audio.removeAttribute('src'); audio.load(); playing = false; step = null; plan = null; emit('state', { playing }); emit('step', null); },
    setSpeed(v) { speed = +v || 1; audio.playbackRate = speed; audio.defaultPlaybackRate = speed; },
    setReciter(r) { reciter = typeof r === 'string' ? reciterById(r) : r; if (plan && step) { const was = playing; startStep(step).then(() => { if (!was) api.pause(); }); } },

    /** minutes (number) or 'surah' (stop when the plan ends). */
    setSleep(v) {
      api.cancelSleep();
      if (v === 'surah') { sleepAtSurahEnd = true; emit('sleep', api.sleep); return; }
      const ms = (+v || 0) * 60000; if (!ms) return;
      sleepEnd = Date.now() + ms;
      sleepTimer = setTimeout(() => { sleepTimer = null; sleepEnd = null; api.pause(); emit('sleep', null); }, ms);
      emit('sleep', api.sleep);
    },
    cancelSleep() { if (sleepTimer) clearTimeout(sleepTimer); sleepTimer = null; sleepEnd = null; sleepAtSurahEnd = false; emit('sleep', null); }
  };
  return api;
}
