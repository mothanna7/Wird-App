// Recognition pipeline test on real recordings (needs network once: EveryAyah mp3 + ~25 MB model, then cached).
//   cd tools/recog && npm install && node pipeline.mjs [lite|full]
// For each reciter/passage it builds a correct recitation and deliberately wrong ones (skipped word, swapped word,
// added word, skipped ayah), streams them through tilawa (Node, onnxruntime-node) and feeds the events to our reducer.
// Writes test/fixtures/traces.json (neutral events) so the CI unit tests can replay the real traces without the model.
import fs from 'node:fs';
import path from 'node:path';
import { ayahWav, concat, silence, run, HERE } from './lib.mjs';
import { fromTilawa } from '../../www/recognition/events.js';
import { createRecitation } from '../../www/recognition/session.js';
import { refWordCount, ordOf } from '../../www/core/wordmap.js';
import { buildIndex } from '../../www/mushaf/pages.js';

const tier = process.argv[2] || 'lite';
const data = JSON.parse(fs.readFileSync(path.join(HERE, '../../www/data/pages.json'), 'utf8'));
const idx = buildIndex(data);
const layoutCount = (s, a) => { let n = 0; idx.pages.forEach(p => p.forEach(l => { if (l[0] === 't') for (const it of l[1]) if (it[0] === s && it[1] === a && it[2] > n) n = it[2]; })); return n; };
const cache = new Map(); const lc = (s, a) => { const k = s * 1000 + a; if (!cache.has(k)) cache.set(k, layoutCount(s, a)); return cache.get(k); };
const wc = refWordCount(lc);

const RECITERS = [['muaiqly', 'MaherAlMuaiqly128kbps'], ['husary', 'Husary_128kbps']];
const PASSAGES = [{ surah: 112, fromAyah: 1, toAyah: 4 }, { surah: 1, fromAyah: 1, toAyah: 7 }];
const ms = t => Math.round(t * 16);
const GAP = 400;

const results = [], traces = {};
for (const [rid, folder] of RECITERS) for (const P of PASSAGES) {
  const ayahs = []; for (let a = P.fromAyah; a <= P.toAyah; a++) ayahs.push(await ayahWav(folder, P.surah, a));
  const build = list => concat(silence(500), ...list.flatMap(x => [x, silence(GAP)]));
  const good = build(ayahs);
  const passage = { s: P.surah, from: P.fromAyah, to: P.toAyah };
  const evOf = async audio => (await run(audio, { passage: P, tier })).map(fromTilawa).filter(Boolean);
  const goodEv = await evOf(good);

  // word timing from the correct run: time each reference word was first reported (end of the word)
  const wordT = new Map();
  for (const e of goodEv) if (e.k === 'pos' && e.state === 'locked' && e.at && !wordT.has(ordOf(e.at.s, e.at.a, e.at.w))) wordT.set(ordOf(e.at.s, e.at.a, e.at.w), e.t);
  // choose a target word in the middle of a long-ish ayah that has timing for it and its predecessor
  const cands = [...wordT.keys()].filter(o => wordT.has(o - 1) && wc(Math.floor(o / 1000) && 0 || P.surah, 1) >= 0);
  const target = cands.find(o => { const w = o % 1000; return w >= 2; });
  const tStart = wordT.get(target - 1), tEnd = wordT.get(target);
  const cut = (x, a, b) => concat(x.subarray(0, ms(a)), x.subarray(ms(b)));
  const repl = (x, a, b, src) => concat(x.subarray(0, ms(a)), src.subarray(0, ms(b - a)), x.subarray(ms(b)));
  const ins = (x, at, src) => concat(x.subarray(0, ms(at)), src, x.subarray(ms(at)));
  const foreign = good.subarray(ms(700), ms(1100));                // ~0.4 s of another word (start of the first ayah)

  const cases = { correct: good, skipWord: cut(good, tStart, tEnd), swapWord: repl(good, tStart, tEnd, good.subarray(ms(700))), addWord: ins(good, tEnd, foreign) };
  if (ayahs.length >= 3) cases.skipAyah = build([ayahs[0], ...ayahs.slice(2)]);
  const skipped = ayahs.length >= 3 ? { s: P.surah, a: P.fromAyah + 1 } : null;
  const tw = { s: P.surah, a: Math.floor(target / 1000) % 1000 };

  for (const [name, audio] of Object.entries(cases)) {
    const events = name === 'correct' ? goodEv : await evOf(audio);
    const rec = createRecitation({ passage, wordCount: wc });
    events.forEach(e => rec.push(e));
    const sum = rec.summary({ countUnreached: true });
    traces[`${rid}_${P.surah}_${name}`] = { passage, events, expected: name };
    results.push({ reciter: rid, passage: `${P.surah}:${P.fromAyah}-${P.toAyah}`, case: name, score: sum.score, wrong: sum.wrong, omitted: sum.omitted, missing: sum.missing, added: sum.added,
      confirmed: events.filter(e => e.k === 'chk' && e.state === 'confirmed').map(e => `${e.cls}@${e.at.a}:${e.at.w}`).join(' ') || '-' });
    process.stdout.write(`\r${rid} ${P.surah} ${name}            \n`);
  }
}
console.log('\n' + ['reciter', 'passage', 'case', 'score', 'wrong', 'omit', 'miss', 'added', 'confirmed mistakes'].join('\t'));
for (const r of results) console.log([r.reciter, r.passage, r.case, r.score, r.wrong, r.omitted, r.missing, r.added, r.confirmed].join('\t'));
fs.mkdirSync(path.join(HERE, '../../test/fixtures'), { recursive: true });
fs.writeFileSync(path.join(HERE, '../../test/fixtures/traces.json'), JSON.stringify({ tier, traces }));
fs.writeFileSync(path.join(HERE, '.cache/results.json'), JSON.stringify(results, null, 1));
