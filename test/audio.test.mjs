import test from 'node:test';
import assert from 'node:assert/strict';
import { RECITERS, DEFAULT_RECITER, reciterById, ayahUrl } from '../www/audio/reciters.js';
import { urlsForSurah } from '../www/audio/store.js';

test('ayah URLs are zero-padded EveryAyah paths', () => {
  const r = reciterById('muaiqly');
  assert.equal(ayahUrl(r, 1, 1), 'https://everyayah.com/data/MaherAlMuaiqly128kbps/001001.mp3');
  assert.equal(ayahUrl(r, 114, 6), 'https://everyayah.com/data/MaherAlMuaiqly128kbps/114006.mp3');
  assert.equal(ayahUrl(r, 2, 255), 'https://everyayah.com/data/MaherAlMuaiqly128kbps/002255.mp3');
});
test('default reciter is Maher Al-Muaiqly and Alafasy is gone', () => {
  assert.equal(DEFAULT_RECITER, 'muaiqly');
  assert.equal(RECITERS[0].id, 'muaiqly');
  assert.ok(!RECITERS.some(r => /alafasy|عفاسي/i.test(r.id + r.name + r.folder)));
  assert.equal(reciterById('alafasy').id, 'muaiqly');
});
test('reciters: unique ids, folders, unknown id falls back to the first', () => {
  assert.equal(new Set(RECITERS.map(r => r.id)).size, RECITERS.length);
  assert.equal(new Set(RECITERS.map(r => r.folder)).size, RECITERS.length);
  assert.ok(RECITERS.every(r => r.name && r.folder));
  assert.equal(reciterById('nope').id, RECITERS[0].id);
});
test('offline download list: basmala file only for surahs that play it', () => {
  const r = reciterById('husary');
  const u112 = urlsForSurah(r, 112);
  assert.equal(u112.length, 5);                       // basmala + 4 ayahs
  assert.equal(u112[0], ayahUrl(r, 1, 1));
  assert.equal(urlsForSurah(r, 1).length, 7);         // Al-Fatiha: its own ayah 1 is the basmala
  assert.equal(urlsForSurah(r, 9).length, 129);       // At-Tawbah has no basmala
  assert.equal(urlsForSurah(r, 2).length, 287);
  assert.equal(new Set(urlsForSurah(r, 2)).size, 287);
});

import { filesWord } from '../www/core/format.js';
test('Arabic count agreement for files', () => {
  assert.equal(filesWord(1), 'ملف واحد');
  assert.equal(filesWord(2), 'ملفان');
  assert.equal(filesWord(3), '3 ملفات');
  assert.equal(filesWord(10), '10 ملفات');
  assert.equal(filesWord(11), '11 ملفًا');
  assert.equal(filesWord(44), '44 ملفًا');
  assert.equal(filesWord(287), '287 ملفًا');
});
test('sleep timer is gone from the player', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../www/audio/player.js', import.meta.url), 'utf8');
  assert.ok(!/sleep/i.test(src));
});

import * as bg from '../www/audio/background.js';
test('background playback: no-op on the web; on Android it wires the media session', async () => {
  globalThis.window = {};
  bg._reset(); assert.equal(bg.available(), false);
  bg.state('playing'); bg.meta(1, 1, 'x'); bg.bind({}); await bg.askNotifications();             // must not throw
  const calls = [];
  const fake = { setActionHandler: async (o, h) => calls.push(['h', o.action, typeof h]), setMetadata: async m => calls.push(['m', m]), setPlaybackState: async s => calls.push(['s', s.playbackState]) };
  globalThis.window = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', registerPlugin: n => (n === 'MediaSession' ? fake : { checkPermissions: async () => ({ display: 'prompt' }), requestPermissions: async () => calls.push(['perm']) }) } };
  bg._reset(); assert.equal(bg.available(), true);
  bg.bind({ play() {}, pause() {}, next() {}, prev() {} });
  bg.meta(2, 255, 'ماهر المعيقلي'); bg.state('playing'); bg.state('none'); await bg.askNotifications();
  assert.deepEqual(calls.filter(c => c[0] === 'h').map(c => c[1]), ['play', 'pause', 'nexttrack', 'previoustrack']);
  assert.equal(calls.find(c => c[0] === 'm')[1].title, 'سورة البقرة • آية 255');
  assert.deepEqual(calls.filter(c => c[0] === 's').map(c => c[1]), ['playing', 'none']);
  assert.ok(calls.some(c => c[0] === 'perm'));
  delete globalThis.window;
});
