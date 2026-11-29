/* The only file that touches the tilawa SDK. Swap this file (same shape) to use another recognition model.
     engine.load({ tier, onProgress })      downloads (first time only) and warms up the model
     engine.start({ passage, prepared, onEvent, onLevel })  -> run { feed(samples16k), stop() }
   Events delivered to onEvent are neutral (see events.js). Audio never leaves the device. */
import { fromTilawa } from './events.js';

const MODEL_CACHE = 'tilawa-models';           // Cache API name used by the SDK

export function createEngine() {
  let lib = null, tilawa = null, tier = null, libPromise = null;

  return {
    /** Loads the (small) SDK bundle; call early so prepareMic() can run synchronously inside a tap. */
    loadLib() { return libPromise || (libPromise = import('../vendor/tilawa.js').then(m => (lib = m)).catch(e => { libPromise = null; throw e; })); },
    get ready() { return !!tilawa; },
    get tier() { return tier; },

    /** True when a model has already been downloaded to this device (recitation then works offline). */
    async modelCached() {
      try { return typeof caches !== 'undefined' && (await (await caches.open(MODEL_CACHE)).keys()).length > 0; } catch (e) { return false; }
    },

    async load({ tier: t = 'lite', onProgress } = {}) {
      await this.loadLib();
      if (tilawa && tier === t) return;
      if (tilawa) { await tilawa.dispose(); tilawa = null; }
      const reference = await (await fetch(new URL('data/ref-v2.json', document.baseURI))).json();
      tilawa = await lib.createTilawa({
        tier: t, reference, providers: ['wasm'], threads: 1,                 // single thread: the WebView has no cross-origin isolation
        wasmPaths: new URL('vendor/ort/', document.baseURI).href,
        onProgress
      });
      tier = t;
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    },

    /** Call synchronously inside the tap handler (opens the microphone while the gesture is fresh). */
    prepareMic() { return lib.prepareMicrophone(); },

    /** passage: {s, from, to} or null for free recitation. prepared: from prepareMic(), or null to push audio yourself. */
    async start({ passage = null, prepared = null, onEvent, onLevel } = {}) {
      const session = passage
        ? tilawa.startMemorization({ surah: passage.s, fromAyah: passage.from, toAyah: passage.to })
        : tilawa.startFreeRecitation();
      session.subscribe(e => { const n = fromTilawa(e); if (n) onEvent(n); });
      const mic = prepared ? await tilawa.listen(session, { prepared, onLevel }) : null;
      return {
        session,
        /** Test / replay helper: push 16 kHz mono samples in 100 ms chunks. */
        async feed(samples, rate = 16000) {
          const step = Math.round(rate / 10);
          for (let i = 0; i < samples.length; i += step) await session.pushAudio(samples.subarray(i, i + step), rate);
        },
        async stop() {
          try { if (mic) await mic.stop(); else await session.end(); } finally { session.dispose(); }
        }
      };
    },

    get capabilities() { return tilawa && tilawa.capabilities; },
    get info() { return tilawa && tilawa.model; }
  };
}
