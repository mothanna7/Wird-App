# Notices and data licences

Wird's own code is the owner's. Third-party data used by the Mushaf and listening features (Phase 1):

| Item | Where | Source | Licence / terms | Status |
|---|---|---|---|---|
| Mushaf page layout (604 pages, lines, word positions) and text | `www/data/pages.json` | [`zonetecde/mushaf-layout`](https://github.com/zonetecde/mushaf-layout), derived from the King Fahd Glorious Quran Printing Complex (KFGQPC) 1405H Madani print | **The repository has no licence file** (its package.json says ISC). KFGQPC terms not verified. | **Resolve before a Google Play release** (ideally re-derive from QUL, qul.tarteel.ai, and confirm terms). |
| QPC V1 page fonts | `www/data/fonts/pNNN.woff2`, `bsml.ttf` | KFGQPC, as packaged in the same repository | **Terms not verified from a primary source.** Credit: King Fahd Glorious Quran Printing Complex. | **Resolve before Google Play.** |
| Recitations (per-ayah mp3) | streamed from `everyayah.com`; saved only on the user's device if they tap "download" | [EveryAyah](https://everyayah.com) | **No licence or terms found on the site.** Recordings belong to their reciters/publishers. The app does not ship or re-host audio. | **Largest Play risk.** Personal / sideloaded use only until clarified. |
| Ayah text font (search results, ayah sheet) | `www/data/fonts/amiri-quran.woff2` | Amiri Quran via @fontsource/amiri-quran 5.2.5 | SIL Open Font License 1.1 (`www/data/fonts/OFL-AmiriQuran.txt`) | OK |
| Text check | `scripts/check-text.mjs` | Tanzil Uthmani text (via tilawa `ref-v2.json`) | The Mushaf text was compared with Tanzil ayah by ayah after removing diacritics: **6,236 of 6,236 identical** (after three text-only clean-ups in `scripts/prep-data.mjs`). This verifies the letters, not the exact glyph shapes drawn by the fonts. | Done |
| Qur'an text (planned for Phase 2) | tilawa `ref-v2.json` | Tanzil Project (tanzil.net), CC BY 3.0: verbatim copies only, keep the notice and credit Tanzil | OK with attribution | Not shipped yet |

## Recitation engine (shipped in Phase 2)

| Item | Where | Licence / terms |
|---|---|---|
| `@tilawa/core` 1.0.0-rc.1 (bundled) | `www/vendor/tilawa.js` (built by `tools/recog`) | MIT. Pinned: never use the npm `latest` tag (old 0.x line with NPL-licensed models). |
| onnxruntime-web 1.30.0 (wasm, plain build) | `www/vendor/ort/` | MIT |
| Quran reference per word (Tanzil Uthmani, phonemized with quran-transcript) | `www/data/ref-v2.json` | Tanzil CC BY 3.0 (verbatim, credit Tanzil, tanzil.net); quran-transcript MIT |
| Models `spliced-clean-lite` (24.7 MB) / `spliced-clean` (67.8 MB) | **not bundled**: downloaded once from tilawa.dev on first use, stored in the device Cache API | CC BY 4.0. Credit "Tilawa (tilawa.dev)", tlog (Tarteel, CC-BY), Quranic Universal Ayahs (QUD, CC-BY), muaalem / quran-transcript (obadx, MIT), k2-fsa icefall (Apache-2.0), Tanzil. The model card says some training sources carried no licence tag (used at the authors' own risk). |
| Older Quran-Lab NPL-1.2 model | not used | non-commercial, share-alike |
| Test audio (tools/recog, not shipped) | EveryAyah mp3 downloaded to a local cache | see the EveryAyah row above |

The recognizer is "Preview" quality (its own model card: 7 of 13 release bars met). It does not check tajweed or pronunciation. Audio is processed on the device and is never sent anywhere.

## Tools

Development scripts use only Node built-ins. No analytics, no accounts, no servers: all user data stays on the device.
