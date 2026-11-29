// Shared helpers for the pipeline experiments/tests: fetch per-ayah audio, convert to 16 kHz mono wav, run tilawa in Node.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MPEGDecoder } from 'mpg123-decoder';
import { createTilawa, readWav } from '@tilawa/core/node';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CACHE = path.join(HERE, '.cache');
fs.mkdirSync(path.join(CACHE, 'audio'), { recursive: true });
const p3 = n => String(n).padStart(3, '0');

/** mp3 -> 16 kHz mono 16-bit wav (decoder: mpg123 wasm, no ffmpeg needed). */
async function mp3ToWav16k(mp3Path, wavPath) {
  const dec = new MPEGDecoder(); await dec.ready;
  const { channelData, sampleRate } = dec.decode(fs.readFileSync(mp3Path)); dec.free();
  const n = channelData[0].length, mono = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (const c of channelData) s += c[i]; mono[i] = s / channelData.length; }
  // box-filter downsample to 16 kHz (adequate for speech; the SDK resamples live audio the same way class of filter)
  const ratio = sampleRate / 16000, m = Math.floor(n / ratio), out = new Int16Array(m);
  for (let i = 0; i < m; i++) {
    const a = i * ratio, b = (i + 1) * ratio; let s = 0, w = 0;
    for (let j = Math.floor(a); j < Math.min(n, Math.ceil(b)); j++) { const wt = Math.min(b, j + 1) - Math.max(a, j); s += mono[j] * wt; w += wt; }
    out[i] = Math.max(-1, Math.min(1, s / (w || 1))) * 32767;
  }
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + m * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(m * 2, 40);
  fs.writeFileSync(wavPath, Buffer.concat([h, Buffer.from(out.buffer)]));
}

export async function ayahWav(folder, s, a) {
  const base = path.join(CACHE, 'audio', `${folder}_${p3(s)}${p3(a)}`);
  if (!fs.existsSync(base + '.wav')) {
    if (!fs.existsSync(base + '.mp3')) {
      const r = await fetch(`https://everyayah.com/data/${folder}/${p3(s)}${p3(a)}.mp3`);
      if (!r.ok) throw new Error('download failed ' + r.status);
      fs.writeFileSync(base + '.mp3', Buffer.from(await r.arrayBuffer()));
    }
    await mp3ToWav16k(base + '.mp3', base + '.wav');
  }
  return (await readWav(base + '.wav')).samples;     // Float32Array @16 kHz
}

export const silence = (ms) => new Float32Array(Math.round(16 * ms));
export const concat = (...parts) => { const n = parts.reduce((t, p) => t + p.length, 0); const o = new Float32Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };

let tilawa = null;
export async function getTilawa(tier = 'lite') {
  if (!tilawa || tilawa.tier !== tier) tilawa = Object.assign(await createTilawa({ tier, cacheDir: path.join(CACHE, 'models'), onProgress: p => { if (p.stage === 'model' && !p.fromCache && p.fraction < 1 && Math.random() < 0.02) process.stdout.write(`\rmodel ${(p.fraction * 100).toFixed(0)}%`); } }), { tier });
  return tilawa;
}

/** Streams 16 kHz samples in 100 ms chunks (like the mic) and returns every event. */
export async function run(samples, { passage = null, tier = 'lite', policy } = {}) {
  const t = await getTilawa(tier);
  const session = passage ? t.startMemorization(passage, policy) : t.startFreeRecitation(policy);
  const events = [];
  session.subscribe(e => events.push(e));
  const chunk = 1600;
  for (let i = 0; i < samples.length; i += chunk) await session.pushAudio(samples.subarray(i, i + chunk), 16000);
  await session.pushAudio(silence(3000), 16000);        // trailing silence so confirm delays can elapse
  await session.end();
  session.dispose();
  return events;
}
