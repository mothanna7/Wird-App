// Cross-checks the Mushaf text (www/data/pages.json) against Tanzil's Uthmani text, ayah by ayah after removing diacritics.
import fs from 'node:fs';
import { pagesData } from '../test/helpers.mjs';
import { buildIndex, normAr } from '../www/mushaf/pages.js';
const idx = buildIndex(pagesData());
const refPath = process.argv[2];
if (!refPath) { console.error('usage: node scripts/check-text.mjs <path to tilawa ref-v2.json (Tanzil text)>'); process.exit(1); }
const ref = JSON.parse(fs.readFileSync(refPath, 'utf8'));
let diff = 0, ex = [];
for (const x of ref.ayahs) {
  const a = normAr(idx.ayahText(x.s, x.a));
  const b = normAr(x.w.join(' '));
  if (a !== b) { diff++; if (ex.length < 12) ex.push([x.s+':'+x.a, a, b]); }
}
console.log({ ayahs: ref.ayahs.length, mismatchAfterNormalising: diff });
for (const e of ex) console.log(e.join(' | '));
