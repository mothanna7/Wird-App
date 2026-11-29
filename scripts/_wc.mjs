import fs from 'node:fs';
import { pagesData } from '../test/helpers.mjs';
const ref = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const cnt = {};
pagesData().pages.forEach(p => p.forEach(l => { if (l[0] === 't') for (const it of l[1]) if (it[2] > 0) { const k = it[0] + ':' + it[1]; cnt[k] = Math.max(cnt[k] || 0, it[2]); } }));
let bad = [];
for (const x of ref.ayahs) { const k = x.s + ':' + x.a; if ((cnt[k] || 0) !== x.w.length) bad.push(k + ' layout' + cnt[k] + ' ref' + x.w.length); }
console.log('mismatched ayahs:', bad.length, bad.slice(0, 10));
