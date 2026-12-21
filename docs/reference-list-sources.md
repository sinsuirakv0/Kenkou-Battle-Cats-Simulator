# KBC/KBCS plain JP catalog source and regeneration

The display is offline/static. The site/app does not fetch another fan site or any event endpoint to render a catalog. The tools are Python 3.9+ standard library; no API token, credentials, or remote call are needed at runtime or when used with local input files.

Run in the directory containing these tools:

```sh
# ASSET_ROOT is the locally available jp/Integrated-data directory of the pinned asset snapshot.
# STAGE_DB is the independently pinned KBC-generated local stage database.json.
python build-plain-reference.py "$ASSET_ROOT" out/base
python build-catalog-extras.py "$ASSET_ROOT" "$STAGE_DB" out/extra
```

Copy `out/base/{missions,login,packs}.json` and `out/extra/{mission-extras,login-extras,unit-names}.json` to `src/features/reference-catalogs/plain-lists/` in Web or the same path under `ui/` in KBCS. Web lazy-imports each payload on the relevant route. KBCS serves locally embedded JSON. No event runtime, payment endpoint, or CDN token is used.

## Authoritative local inputs

- Public owner repo [KBC-rakv0-assets, pinned f76704c…](https://github.com/sinsuirakv0/KBC-rakv0-assets/tree/f76704c1beff33d598b671afa58ff5ac3cc70841/jp/Integrated-data). Required: `Data/{Mission_Data.csv,Mission_Condition.csv,Mission_Unlock_Condition.csv,DailyLoginEventData.csv,itemPack.tsv}`, `res/{Mission_Name.csv,GatyaitemName.csv}`. Each is checked against its Git blob object ID. Optional same-commit source names/text files and blob IDs are in `reward-text-blobs.tsv`. The first column is the exact repo-relative path, second is its expected blob ID, third is a collection label useful for manual audit. A missing optional file leaves that name/text unavailable; an incorrect blob is ignored, not trusted.
- KBC stage database with `revision` `20ad363ab0b96125100ab9ad8a02f17806deef95`. Stable condition-stage identity is native map ID × 100 + within-map slot; each of the 50 distinct referenced codes has one matching map/slot. Only this exact one-to-one match yields a stage link. The mission unlock data itself comes from the asset source above.
- Independent reference, **not a build input**: [BC-event missions](https://bc-event.pages.dev/mission/) → [missions.json](https://bc-event.pages.dev/mission/missions.json); [login bonuses](https://bc-event.pages.dev/loginbonus/) → [loginbonus.json](https://bc-event.pages.dev/loginbonus/loginbonus.json); [purchase packs](https://bc-event.pages.dev/itempack/) → [packs_info.json](https://bc-event.pages.dev/itempack/packs_info.json) and [packs.json](https://bc-event.pages.dev/itempack/img/packs.json). The site uses its own schedule metadata and its own pack title/art; neither is copied. The site's JP 16.1.1 served 1,242 mission IDs and 160 stamps and corroborated all 160 one-off/repeat flags and day counts. BC-event uses display alias `15000 + native ID` for 83 missions; our lists intentionally use static native IDs.
- [Original YBC login code](https://ybc-echo.vercel.app/stamp.html) and [YBC packs](https://ybc-echo.vercel.app/itempack.html) exposed the reward group layout and the public HTML slug column respectively. No executable code is copied.

For this snapshot: 1,242 missions; 160 login definitions (155 with exact one-to-one per-day text, six repeating day sets, five source TSVs absent); 80 reward-unit names; 90 pack SKU rows in 63 groups (51 confirmed campaign IDs, 12 independent records with no campaign ID). Twelve mission records with unmodeled extra condition fields visibly state that some details are missing. Access to public pack documents uses exact URLs only; no payment initiation or current-sale inference.
