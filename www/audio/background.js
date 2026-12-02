/* Background listening on Android: a foreground service + media notification (play/pause/next/previous) keep the audio going
   with the screen off or the app in the background, like an mp3 player. Does nothing on the web / outside Capacitor.
   Native side: @capgo/capacitor-media-session (service) and @capacitor/local-notifications (only to ask the notification permission). */
import { SURAH_NAMES } from '../core/meta.js';

let plugin = null, tried = false, asked = false;
const cap = () => (typeof window !== 'undefined' && window.Capacitor) || null;

function ms() {
  if (tried) return plugin;
  tried = true;
  try {
    const C = cap();
    if (C && C.isNativePlatform && C.isNativePlatform() && C.getPlatform() === 'android')
      plugin = C.registerPlugin ? C.registerPlugin('MediaSession') : (C.Plugins && C.Plugins.MediaSession) || null;
  } catch (e) { plugin = null; }
  return plugin;
}
const safe = p => { try { return p && p.catch ? p.catch(() => {}) : p; } catch (e) {} };

export const available = () => !!ms();

/** Android 13+: ask once for the notification permission (the controls are hidden without it; playback still works). */
export async function askNotifications() {
  if (asked || !ms()) return; asked = true;
  try {
    const LN = cap().registerPlugin('LocalNotifications');
    const st = await LN.checkPermissions();
    if (st && st.display !== 'granted') await LN.requestPermissions();
  } catch (e) {}
}

/** handlers: { play, pause, next, prev } */
export function bind(h) {
  const p = ms(); if (!p) return;
  safe(p.setActionHandler({ action: 'play' }, () => h.play()));
  safe(p.setActionHandler({ action: 'pause' }, () => h.pause()));
  safe(p.setActionHandler({ action: 'nexttrack' }, () => h.next()));
  safe(p.setActionHandler({ action: 'previoustrack' }, () => h.prev()));
}
/** What the notification / lock screen shows. */
export function meta(s, a, reciterName) {
  const p = ms(); if (!p) return;
  safe(p.setMetadata({ title: `سورة ${SURAH_NAMES[s - 1]} • آية ${a}`, artist: reciterName, album: 'وِرد' }));
}
/** 'playing' | 'paused' | 'none' (none removes the notification and stops the service). */
export function state(st) {
  const p = ms(); if (!p) return;
  safe(p.setPlaybackState({ playbackState: st }));
}

/** Test hook: forget the cached plugin. */
export const _reset = () => { plugin = null; tried = false; asked = false; };
