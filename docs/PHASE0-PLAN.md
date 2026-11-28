# Wird v2: Phase 0 plan (research and decisions)

Date: 2026-11-28. Nothing in `www/` has been changed yet. Everything below was checked from this machine unless marked **UNVERIFIED**.

## 1. Existing app (kept as is)
Vanilla Capacitor 7 app, 4 files in `www/` (`app.js` ~52 KB IIFE, `data.js`, `style.css`, `index.html`), storage key `wird.v1` in localStorage, CI builds a debug APK with `npx cap add android` and publishes a release. `android/` is git-ignored and regenerated. The folder is **not a git repository**, so "small commits" needs a `git init` (see questions).

## 2. Recognition engine: findings

**The brief is out of date on one important point.** The repo now ships `@tilawa/core` 1.x (npm tag `next`, `1.0.0-rc.1`; `latest` on npm is still the old 0.4.0, so never install without pinning).

| | 0.x (what the brief describes) | 1.x (current) |
|---|---|---|
| Model | Quran-Lab Zipformer, **NPL-1.2** (non-commercial, share-alike) | `spliced-clean` (67.8 MB) / `spliced-clean-lite` (24.7 MB), **CC BY 4.0** |
| Events | verse_candidate / verse_match / word_progress | new schema; mistakes are `wrong_word`, `omitted_word`, `added_word`, `skipped_passage` |
| Code | MIT | MIT |

I read `NOTICE.md` and `docs/model-card.md`: NOTICE says the 1.x models exclude all Quran-Lab/NPL data and are distilled from `obadx/muaalem` (MIT), initialised from icefall (Apache-2.0). I cannot independently audit the training lineage; I rely on the authors' statement. The model card also says some training sources "carry no licence tag" and were used "at the project's own risk". That is upstream's risk, but it is the one residual model-licence uncertainty.

**Quality is "Preview".** 7 of 13 release bars pass. Mistakes caught 87-91%, but only 81-89% of warnings are real mistakes, and about 0.7-1.7 false warnings per 5 min. No tajweed or pronunciation checking. Children's voices not evaluated. Phones were not measured. The UI must treat warnings as prompts, not verdicts (matches your brief).

**Fit with Capacitor Android WebView**
- WASM backend, 1 thread: confirmed in source (`providers: ["wasm"]` by default because the WebGPU path has a known bug; `threads` default 1; their own notes say 1 thread is as fast for this model size).
- Microphone: Capacitor's `BridgeWebChromeClient.onPermissionRequest` requests `Manifest.permission.RECORD_AUDIO` (confirmed in Capacitor main). The app only needs `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` in the manifest. Capacitor serves `https://localhost`, so `getUserMedia` has a secure context.
- Capture: the SDK uses `AudioWorklet` (inline blob module) and its own `Resampler` to 16 kHz mono. No ScriptProcessor needed.
- Cache API for model storage: works in a secure context; I will also call `navigator.storage.persist()`.
- **UNVERIFIED:** tilawa has never been validated inside a Capacitor WebView (its docs list web, Node, and an experimental React Native only). Needs a WebView with AudioWorklet (Chromium 66+) and WASM SIMD (91+). I will add feature detection and a clear "update Android System WebView" message. Only a real phone can confirm speed and memory.

**Engine interface (swap-ready)** in `www/recognition/engine.js`:
`load({onProgress}) -> start({passage|null}) -> feed(Float32Array, rate)` (for tests) `-> stop() -> events`, where events are normalized to our own `{type:'word'|'mistake'|'ayah', ...}` shape. `tilawa-adapter.js` is the only file that imports the SDK. A second adapter (any other model) only has to implement the same four calls.

## 3. Data sources

| Need | Choice | Reachable | Licence / obligations |
|---|---|---|---|
| Quran text, word-segmented | tilawa `ref-v2.json` (Tanzil Uthmani, 6236 ayahs, per-word) | yes (4.7 MB) | Tanzil CC BY 3.0: **verbatim, keep notice, credit Tanzil, link tanzil.net**. Fine for commercial use. |
| Mushaf layout (604 pages, lines, word positions) | `zonetecde/mushaf-layout` (KFGQPC V1, 1405H print): per-page JSON, 604 pages, 9,046 lines, 77,995 words | yes | **Repo has no licence file** (package.json says ISC). Underlying layout/text comes from King Fahd Complex (KFGQPC) via QUL. Risk, see §5. |
| Page glyph fonts (faithful rendering) | QPC V1 per-page woff2, 604 files, **48 MB total** (also mirrored at `verses.quran.foundation/fonts/quran/hafs/v1/woff2/pN.woff2`) | yes | KFGQPC fonts. **UNVERIFIED** exact terms (I did not find a primary-source licence text). Attribution to KFGQPC will be shown. |
| Audio per ayah | EveryAyah: `https://everyayah.com/data/<subfolder>/SSSAAA.mp3`, ~50 reciters in `recitations.js` (Alafasy, Husary, Minshawy, Sudais, Shuraym, Muaiqly, Rifai, Abdul Basit, Hudhaify, Ayyoub, Bukhatir, Budair…) | yes | **No licence or terms found on the site.** Free to stream; redistribution rights unclear. Risk, see §5. Backups: `verses.quran.com/<Reciter>/mp3/SSSAAA.mp3` (reachable), `mp3quran.net` API (reachable, surah-level). |
| Quran Foundation API (`api.quran.com/api/v4`) | works today without a key (`/resources/recitations`, `/verses/by_page`) | yes | **Not used at runtime.** I would only use it once, offline, to cross-check data. No key is needed or hardcoded. |

**Word-index mismatch found (real, must be handled):** tilawa and the layout file agree on all 6,236 ayahs, but 570 ayahs differ by +1 word. 566 are the Arabic verse-number marker (e.g. `٣٠`) emitted as its own token when it wraps to a new line; **4 are unexplained** and I will investigate in Phase 1. A mapping layer `wordMap(surah, ayah, i)` between layout words and recognizer words is required; I will unit-test it over all 6,236 ayahs.

**Rendering decision:** render each page as 15 fixed lines, each word a `<span data-w="s:a:w">`. This is what allows highlighting, hiding (memorization test) and tap-to-ayah. Using QPC V1 glyph-per-word keeps the printed Madani look exactly, and words are still individually addressable.

## 4. Model delivery (recommendation)

**Download once on first use, cache in app storage; bundle the small things.**

| Item | Where | Size |
|---|---|---|
| ONNX Runtime wasm + js | bundled in APK (plain `ort-wasm-simd-threaded.wasm` is 14.2 MB; the SDK defaults to the jsep build, 28.3 MB; I'll test whether the plain build works, **UNVERIFIED**) | +14-28 MB raw, about 1/3 smaller inside the APK |
| `ref-v2.json` | bundled | 4.7 MB raw, ~1 MB in APK |
| Model `lite` (default) | downloaded on first use of Recite, sha256-checked against `models-v1.json`, stored in Cache API | 24.7 MB |
| Model `full` (optional, in Settings) | same | 67.8 MB |

Why: keeps the APK small (about 25-45 MB with fonts instead of ~100 MB), lets the user choose lite or full, and a model update does not need a new APK. Fully offline afterward. Cost: the first Recite needs internet once, and **depends on `tilawa.dev/v1/` staying up** (reachable now). Mitigation without hosting a server: a `MODEL_URL` setting, and I can add a CI step that copies the model into a GitHub Release of your own repo as a mirror (optional). I downloaded only the first 1 KB of the models, not the full files yet.

## 5. Licence summary and Google Play warnings

| Item | Licence | Play-release status |
|---|---|---|
| tilawa code | MIT | OK |
| Models (1.x) | CC BY 4.0, credit "Tilawa (tilawa.dev)" + sources | OK with attribution (commercial allowed). Training-data caveat above. |
| Old 0.x model / Quran-Lab data | NPL-1.2 | **Never used.** Do not use `@tilawa/core@latest`. |
| onnxruntime-web, icefall, quran-transcript | MIT / Apache-2.0 / MIT | OK |
| Tanzil text | CC BY 3.0, verbatim | OK |
| Mushaf layout JSON | none stated | **Warning:** get the data from the primary source (QUL, qul.tarteel.ai, "KFGQPC V1 layout, 604 pages") or confirm terms before Play. QUL's licence text could not be confirmed from here. |
| KFGQPC fonts | **UNVERIFIED** | **Warning** until verified |
| EveryAyah audio | **no terms found** | **Warning, the largest one:** third-party recordings with no stated redistribution licence. The app only streams and caches on the user's own device (does not ship audio), which lowers but does not remove the risk. |

For personal / sideloaded use none of this blocks you. For Google Play, resolve the audio, font and layout rows first. Play will also require a Data Safety form (microphone used on-device only, nothing collected) and the RECORD_AUDIO declaration.

## 6. Reachability (e)
Reachable: tilawa.dev models, manifest and ref; npm registry; jsdelivr; everyayah.com; cdn.islamic.network; verses.quran.com; verses.quran.foundation fonts; static.qurancdn.com; api.quran.com (needs path `/resources/recitations`); qul.tarteel.ai; tanzil.net; mp3quran.net; GitHub raw; Hugging Face. **Nothing has to be fetched by hand.** Two paths I tried were simply wrong (`/v1/ref-v2.json` → real path `/v1/reference/ref-v2.json`).

## 7. Test tooling (Phase 2)
No ffmpeg installed. Plan: `ffmpeg-static` (dev dependency) to convert EveryAyah mp3 to 16 kHz mono wav, run through the SDK's **Node** entry (`onnxruntime-node`, same model files), with fixtures: correct ayah, skipped word, swapped word, skipped ayah (built by concatenating/cutting wav). Results will be reported as measured, with the caveat that Node CPU is not the phone WASM path.

## 8. File and data layout

```
Wird-App-main/
  NOTICE.md                       all licences/credits (created Phase 1)
  package.json                    + scripts: build:vendor, test, prep:data
  scripts/
    build-vendor.mjs              esbuild bundles tilawa SDK -> www/vendor/ (CI step)
    patch-android.mjs             adds RECORD_AUDIO etc. after `cap add android`
    prep-data.mjs                 one-off: compact layout JSON, checksums
  test/                           node:test: ranges, diff/match, tracker, pipeline
  www/
    index.html style.css app.js data.js      (kept; app.js gets small hooks only)
    mushaf/   layout.js reader.js settings.js     page view, 1/2-page spread
    audio/    reciters.js player.js download.js   everyayah, playback, offline
    recognition/ engine.js tilawa-adapter.js diff.js score.js
    tracker/  bridge.js             session -> wird entry, backup/import extension
    data/     pages.json (~2.2 MB)  ref-v2.json  fonts/p001..p604.woff2 (48 MB)
    vendor/   tilawa.js  ort/*.wasm|mjs
  Model file: not in repo; Cache API on device.
```
Storage: existing `wird.v1` extended (bookmarks, lastPosition, reader prefs, session history), so export/import keeps working; `migrate()` gains defaults.

Navigation (proposed, Phase 3): Home, Mushaf, Recite, Index/Log, Settings. "History" moves into Home ("recent" widget already exists) and a section in Settings.

## 9. Risks
1. Recognition accuracy is preview-grade and untested on phones (speed, memory, WebView). Mitigated by honest UI and the checklist.
2. First-use dependency on tilawa.dev (mitigated by mirror option).
3. Audio/font/layout licence status for Play.
4. 4 unexplained word-count mismatches in layout data.
5. Background audio with screen off needs a native plugin/foreground service; decision in Phase 1, otherwise documented as a limitation.
6. APK size if QPC fonts are bundled (+48 MB).
