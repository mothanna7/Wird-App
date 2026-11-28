// One-off data preparation for the Mushaf reader.
// Usage: node scripts/prep-data.mjs <path-to-zonetecde-mushaf-layout-clone>
// Output (committed): www/data/pages.json, www/data/fonts/pNNN.woff2, www/data/fonts/bsml.ttf
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) { console.error('usage: node scripts/prep-data.mjs <mushaf-layout dir>'); process.exit(1); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'www', 'data');
fs.mkdirSync(path.join(root, 'fonts'), { recursive: true });

const pad = n => String(n).padStart(3, '0');
const pages = [];
for (let p = 1; p <= 604; p++) {
  const j = JSON.parse(fs.readFileSync(path.join(src, 'mushaf', 'QPC1', `page-${pad(p)}.json`), 'utf8'));
  const lines = [];
  for (const l of j.lines) {
    if (l.type === 'surah-header') lines.push(['h', parseInt(l.surah, 10)]);
    else if (l.type === 'basmala') lines.push(['b', l.qpcV1]);
    else if (l.type === 'text') {
      const items = [];
      for (const w of l.words) {
        const [s, a, i] = w.location.split(':').map(Number);
        if (/^[٠-٩]+$/.test(w.word)) { items.push([s, a, 0, w.qpcV1]); continue; }   // verse-number marker on its own
        const m = w.word.match(/^(.*?)\s+([٠-٩]+)$/);
        if (m) {                                                                      // word + trailing verse number
          const k = w.qpcV1.lastIndexOf(' ');
          items.push([s, a, i, w.qpcV1.slice(0, k), m[1]]);
          items.push([s, a, 0, w.qpcV1.slice(k + 1)]);
        } else items.push([s, a, i, w.qpcV1, w.word]);
      }
      lines.push(['t', items]);
    }
  }
  pages.push(lines);
  fs.copyFileSync(path.join(src, 'fonts', 'QPC1', `p${pad(p)}.woff2`), path.join(root, 'fonts', `p${pad(p)}.woff2`));
}
fs.copyFileSync(path.join(src, 'fonts', 'QPC1', 'QPC1BSML.ttf'), path.join(root, 'fonts', 'bsml.ttf'));
fs.writeFileSync(path.join(root, 'pages.json'), JSON.stringify({ v: 1, pages }));
console.log('pages', pages.length, 'bytes', fs.statSync(path.join(root, 'pages.json')).size);
