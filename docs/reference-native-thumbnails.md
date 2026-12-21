# Original native catalog thumbnails

These patches apply on top of each repository's third-wave native target patch. They add no source sprites, vendor files, new network service, or alternative-version fallback. They allowlist exact public/installed bytes and show an image only after the reader deliberately opens the existing row summary.

## Verification and reproducibility

Source is the already public, owner-published [JP Integrated-data tree at f76704c…](https://github.com/sinsuirakv0/KBC-rakv0-assets/tree/f76704c1beff33d598b671afa58ff5ac3cc70841/jp/Integrated-data). KBC's public [Asset Explorer catalogue](https://kbc-rakv0.pages.dev/api/asset-explorer?op=catalog) reported JP 16.1.1, build `jp-1601010-a203b30526928308-19677f9f5e7482f4`, with that same verified revision. The small `reference-thumbnail-images.tsv` is a build-time allowlist of exact basenames, original Git blob IDs and file sizes. No API token, account data, or third-party site is used.

Given a local copy of those source files and a separate local directory with the successfully fetched bytes from KBC's exact versioned `op=download&dataset=Integrated-data&version=...&revision=...&path=Image/...` URL, regenerate with a stdlib-only offline command:

```sh
python build-reference-previews.py "$PINNED_JP_INTEGRATED_DIR" "$CANONICAL_MIRROR_PNG_DIR" reference-thumbnail-images.tsv out
```

Place the generated `out/{login,packs}-previews.json` into `src/features/reference-catalogs/plain-lists/` (beneath `ui/` on desktop). The script checks exact CSV/TSV/template blob IDs, each image's own Git blob ID/size, equality with the confirmed KBC mirror response, PNG header and expected dimensions. If any check fails or the mirror response was not obtained, the corresponding preview is not offered.

- Login rows use `DailyLoginEventData.csv` column 5 for the original `Image/loginbg_NNN.png`. In the source tree the 69 populated rows refer to 29 original bitmaps, each 385×256. `ImageData/loginbg.imgcut` defines a 383×254 crop for named `loginbg_001.png`; the catalog shows original 385×256 art and does not extrapolate this crop to another file.
- Pack campaigns use `itemPack.tsv` server/campaign key for matching `Image/itemPack_bnr_NNN.png` originals. All 32 matching original bitmaps are standalone 263×52 images and the preview uses those unmodified pixels. Unknown campaigns remain text-only.
- Web uses only the pinned same-origin Asset Explorer response. The desktop checks installed JP version + exact build/revision on first expansion, then uses native `localBuild` and `localRevision`; no external fallback or newer lookalike image. A missing installed asset or failed image decode is silently omitted. The application does not make a live event/schedule request.
- Programmatic opening by search and unopened rows issue no source image or preview metadata request. Browser tests verify both mobile widths, expected bitmap dimensions for real KBC HTTP bytes, no horizontal overflow, and a mismatched desktop metadata record issuing no image request. The desktop part uses a static WebView equivalent with a metadata fixture; a physical installed desktop was not run.
