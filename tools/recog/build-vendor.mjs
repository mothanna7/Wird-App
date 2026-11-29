// Bundles the tilawa web SDK into www/vendor/tilawa.js and copies the (plain, non-WebGPU) onnxruntime-web wasm files.
// Run once after changing the SDK version:  cd tools/recog && npm install && npm run build
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..', '..', 'www', 'vendor');
fs.mkdirSync(path.join(out, 'ort'), { recursive: true });
const ortDist = path.join(here, 'node_modules', 'onnxruntime-web', 'dist');

await build({
  entryPoints: [path.join(here, 'entry.js')],
  bundle: true, format: 'esm', minify: true, target: 'es2022',
  outfile: path.join(out, 'tilawa.js'),
  // The SDK imports onnxruntime-web/all (WebGPU build, 28 MB wasm). We only run WASM, so use the plain build (14 MB).
  alias: { 'onnxruntime-web/all': 'onnxruntime-web/wasm' },
  logLevel: 'info'
});
for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) fs.copyFileSync(path.join(ortDist, f), path.join(out, 'ort', f));
// The Quran reference (Tanzil Uthmani, per word) used by the recognizer; bundled so recitation works offline after the model download.
fs.mkdirSync(path.join(out, '..', 'data'), { recursive: true });
fs.copyFileSync(path.join(here, 'node_modules', '@tilawa', 'core', 'assets', 'ref-v2.json'), path.join(out, '..', 'data', 'ref-v2.json'));
console.log('vendor ready:', fs.readdirSync(out), fs.readdirSync(path.join(out, 'ort')));
