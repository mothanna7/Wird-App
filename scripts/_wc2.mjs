import fs from 'node:fs';
import { pagesData } from '../test/helpers.mjs';
import { normAr } from '../www/mushaf/pages.js';
const ref = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const L = {};
pagesData().pages.forEach(p => p.forEach(l => { if (l[0] === 't') for (const it of l[1]) if (it[2] > 0) (L[it[0] + ':' + it[1]] ||= []).push(it[4]); }));
for (const k of ['2:181', '8:6', '13:37', '37:130']) {
  const [s, a] = k.split(':').map(Number); const r = ref.ayahs.find(x => x.s === s && x.a === a);
  console.log(k, '\n L:', L[k].map(normAr).join(' | '), '\n R:', r.w.map(normAr).join(' | '));
}
