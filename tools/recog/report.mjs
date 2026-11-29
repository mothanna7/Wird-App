// Replays test/fixtures/traces.json (real engine events) through the reducer and prints a results table. No model needed.
import fs from 'node:fs';
import { pagesData } from '../../test/helpers.mjs';
import { buildIndex } from '../../www/mushaf/pages.js';
import { refWordCount } from '../../www/core/wordmap.js';
import { createRecitation } from '../../www/recognition/session.js';
const idx = buildIndex(pagesData()), wc = refWordCount(idx.layoutWordCount);
const fx = JSON.parse(fs.readFileSync(new URL('../../test/fixtures/traces.json', import.meta.url), 'utf8'));
let tp = 0, n = 0, fp = 0, clean = 0;
console.log('case\tscore\twrong\tomit\tadded');
for (const [k, t] of Object.entries(fx.traces)) {
  const r = createRecitation({ passage: t.passage, wordCount: wc }); t.events.forEach(e => r.push(e));
  const s = r.summary({ countUnreached: true }), flagged = s.wrong + s.omitted + s.added > 0;
  if (t.expected === 'correct') { clean++; if (flagged) fp++; } else { n++; if (flagged) tp++; }
  console.log([k, s.score, s.wrong, s.omitted, s.added].join('\t'));
}
console.log(`\nmodel tier: ${fx.tier}\nerror recitations flagged: ${tp}/${n}\nclean recitations with a false flag: ${fp}/${clean}`);
