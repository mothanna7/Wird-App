import test from 'node:test';
import assert from 'node:assert/strict';
import { RECITERS, reciterById, ayahUrl } from '../www/audio/reciters.js';
import { urlsForSurah } from '../www/audio/store.js';

test('ayah URLs are zero-padded EveryAyah paths', () => {
  const r = reciterById('alafasy');
  assert.equal(ayahUrl(r, 1, 1), 'https://everyayah.com/data/Alafasy_128kbps/001001.mp3');
  assert.equal(ayahUrl(r, 114, 6), 'https://everyayah.com/data/Alafasy_128kbps/114006.mp3');
  assert.equal(ayahUrl(r, 2, 255), 'https://everyayah.com/data/Alafasy_128kbps/002255.mp3');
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
