# Explore the model, and a leaner atlas: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to work through this plan task by task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** the atlas gains a playable "Explore the model" page per PhosKinTime run, with change points. It loses its
own copies of what phoskintime-vis, kinopt-vis and tfopt-vis already draw, and it gets faster.

**Architecture:**
- Each run's fitted SBML is published, then lifted (experiment parameters added, defaults equal to the fit),
  compiled once in Node with sbmlsim-core, and parity-checked against the run's stored trajectories.
- In the browser, sbmlsim-core's worker pool simulates each knob change. The page draws Cascade, SBGN or Living
  networks and the curves from that one result per scenario.
- PhosKinTime's `cpdust` is ported into atlas-core with SIMD lanes. It marks change points through the existing wasm
  variant loader.

**Tech stack:**
- Svelte 5, Vite, TypeScript, vitest, Playwright;
- sbmlsim-core 0.106.0 (npm, MIT);
- Rust atlas-core and atlas-build (scalar, AVX2, NEON, wasm simd128 and relaxed SIMD);
- Python gather (uv, pytest);
- vendored kinopt-vis v0.12.0, tfopt-vis v0.3.0 and phoskintime-vis v0.6.0.

**Spec:** `docs/superpowers/specs/2026-12-25-explore-the-model-design.md`

**Shape:** six parts, each one branch and one PR from `main`, each working and tested on its own:
- A Look;
- B Remove what the vis packages already do;
- C Speed and repeats;
- D Model files in the snapshot;
- E Change points in atlas-core;
- F Explore the model.

The order is A → B → C, then D and E (independent of each other), then F (needs A, D and E).

## Global constraints

- Work only in chronosptm. Never change, push to or open an issue in another repository. phoskintime-core is read
  only.
- Every copied file keeps its notice and carries the one-line origin header. Regenerate `atlas/web/COPIED.md` with
  `npm run copied`. Rust copies go in `THIRD_PARTY.md` (file, origin repo:path, tag, commit, licence).
- Measured, derived (ptmcurve), model, and computed by the atlas are named in words on every plot and table. Values
  the page simulates are labelled exactly "simulated by the atlas (sbmlsim-core 0.106.0)". Change points are
  labelled exactly "change point (computed by the atlas, cpdust)".
- Null is missing, never zero. Nothing is imputed. Never invent an accession, citation, licence, unit, version or
  number. Every value traces to a snapshot file with a sha256.
- A run whose licence does not allow publication never reaches the site. Neither do its `model.xml`, `petab/` and
  `engine/` files.
- Real TGF-β data (`~/Documents/phoskintime-subnets`, `~/Documents/phoskintime-baselines`, any `data/real`) is never
  copied, committed or published. Fixtures use invented names only.
- Never run `pixi run phoskintime run …` (no PhosKinTime workflows).
- The existing API, frontend, docker-compose and the no-Docker setup keep working. Their CI jobs stay green.
- Conventional Commits, in small steps, about every 10 minutes. Commit messages end with the session's
  Co-Authored-By and Claude-Session lines.
- Push the branch and open a PR. Never merge, tag, release or deploy unless the user asks for it in so many words.
  Every GitHub release triggers Zenodo: ask first.
- Engine floors:
  - sbmlsim-core needs wasm fixed-width SIMD (Chrome 91, Firefox 89, Safari 16.4). Without it, the Explore page shows
    the stored trajectories and says the browser cannot run the model.
  - atlas-core keeps its scalar fallback.
- Test commands:
  - `cd atlas && uv run --locked pytest`;
  - `cargo test --locked --workspace` and `cargo test --locked --release -p atlas-core`;
  - `bash scripts/build-atlas-wasm.sh && node scripts/check-atlas-wasm.mjs`;
  - `cd atlas/web && npm run check && npm run lint && npm test && npm run test:e2e`.

## Review focus

1. **A run whose SBML does not compile, or fails parity:** Explore shows the stored trajectories, every knob is
   disabled, and one sentence gives the reason. No knob silently does nothing. Tests: F1, F5.
2. **Solver failure for one scenario** (max steps, or blow-up after a large parameter change): keep the last good
   result on screen and say "the solver stopped at t = … for this change". Never show a partial curve as complete.
   Test: F1.
3. **A tampered or old share link** (an unknown id, a value outside the bounds, a non-finite value, a run without
   that experiment): each bad item is dropped with a notice naming it, and the rest of the link still applies.
   Test: F2.
4. **Nulls:** a measured or stored value that is null leaves a gap, and the RSS counts the points it left out. A
   series with fewer than 3 finite points, or constant, gets no change points and does not crash. Tests: F6, E1.
5. **A larger network** (about 200 species): layout under 50 ms, and playback holds 30 fps with only attributes
   written per frame. Hover cards and labels never overlap node boxes. Test: F3.

---

## Part A — Look (branch `feat/atlas-look`)

### Task A1: Slate and Midnight tokens, tonal buttons, a contrast test

**Files:**
- Modify: `atlas/web/src/atlas.css`. Add `--pkv-*` overrides for `:root` (Slate) and `[data-theme='dark']`
  (Midnight), the new `--atlas-*` tokens, and the tonal styles for `button`, `.seg`, `.tabs`, `.chip`.
- Modify: `atlas/web/src/App.svelte` (first visit follows `prefers-color-scheme`).
- Create: `atlas/web/src/lib/ui/tokens.ts`. Export `SLATE` and `MIDNIGHT` as `Record<TokenName, string>`; it is the
  single source the CSS is checked against.
- Test: `atlas/web/tests/unit/theme.test.ts`.

**Interfaces:**
- Produces:
  - `type TokenName = 'bg'|'surface'|'surface-2'|'border'|'border-strong'|'ink'|'ink-2'|'ink-3'|'accent'|'accent-ink'|'accent-soft'|'change'|'change-soft'|'up'|'down'|'net-bg'|'glyph'|'level-1'|'level-2'|'ring'|'halo-up'|'halo-down'|'grid'`;
  - CSS custom properties `--atlas-<TokenName>`, used by Parts F and B.

- [ ] **Step 1: Write the failing test.** `theme.test.ts`:
  - `tokens match the spec`: `SLATE.accent === '#0f766e'`, `MIDNIGHT.bg === '#0b0f1a'`, and all 23 values from the
    spec's Look section;
  - `atlas.css carries every token`: parse `atlas.css`; for each scheme and each `TokenName`, `--atlas-<name>` equals
    the `tokens.ts` value;
  - `text pairs meet WCAG AA`: `contrast(ink, bg)`, `contrast(ink-2, surface)`, `contrast(ink-3, surface)`,
    `contrast(accent, accent-soft)`, `contrast(accent-ink, accent)`, `contrast(change, surface)`,
    `contrast(up, surface)` and `contrast(down, surface)` are each ≥ 4.5 in both schemes. `contrast` is the WCAG 2.1
    relative-luminance ratio, written in the test.
- [ ] **Step 2:** `npm test -- theme` → FAIL (no `tokens.ts`).
- [ ] **Step 3:** Write `tokens.ts` and the CSS.
  - Tonal rules, from mockup v2 `.fam-tonal`: buttons have no border, `background: var(--atlas-accent-soft)`,
    `color: var(--atlas-accent)`, weight 700, radius 10 px; `.primary` is filled with the accent.
  - `.seg` is a track of `--atlas-surface-2` with a 3 px pad; the selected chip is `--atlas-surface` with a shadow of
    `0 1px 3px rgba(0,0,0,.12)`.
  - Tabs are a pill of `--atlas-accent-soft`.
  - If a pair fails the contrast test, darken (Slate) or lighten (Midnight) only that token, the smallest step that
    passes, and update both `tokens.ts` and the spec table in the same commit.
- [ ] **Step 4:** `npm test -- theme` → PASS. In `npm run test:e2e`, the existing axe check passes on Home, Run and
  Site in both themes. Add the dark run: `page.emulateMedia({ colorScheme: 'dark' })`.
- [ ] **Step 5:** Commit `feat(atlas): Slate and Midnight themes with tonal buttons`.

---

## Part B — Remove what the vis packages already do (branch `refactor/atlas-vis-panels`)

### Task B1: Vendor kinopt-vis and tfopt-vis

**Files:**
- Create: `atlas/web/src/vendor/kinopt-vis/`, copied from kinopt-vis v0.12.0
  (`3d99228b6a05a2cafe4905691efc8b2ab55c4e83`). Take the dependency closure of `src/lib/panels/registry.ts`,
  `src/lib/ui/WhatIf.svelte`, `src/lib/model/bundle.ts` and `src/lib/resim/`, plus `LICENSE`, `NOTICE` and
  `THIRD_PARTY.md`.
- Create: `atlas/web/src/vendor/tfopt-vis/`, the same closure from tfopt-vis v0.3.0
  (`ad20baaa6a244b830512a1838f59b5a20520c6af`).
- Modify: `atlas/web/scripts/copied.mjs`. Add origins `kinopt-vis` and `tfopt-vis`, read with `git show <commit>:<path>`
  as for pkv.
- Modify: `atlas/web/COPIED.md` (regenerated) and `atlas/web/scripts/licenses.ts` (both licence texts ship).
- Test: `atlas/web/tests/unit/licenses.test.ts`.

**Interfaces:**
- Produces:
  - `import { PANELS as KINOPT_PANELS } from '../vendor/kinopt-vis/lib/panels/registry'`;
  - `import { PANELS as TFOPT_PANELS } from '../vendor/tfopt-vis/lib/panels/registry'` (same `PanelDef` shape as
    pkv's);
  - each package's `openBundle` from `lib/model/bundle.ts`;
  - `WhatIf.svelte`.

- [ ] **Step 1:** Add to `licenses.test.ts`: `every vendored file names its origin`. Each file under
  `src/vendor/{kinopt-vis,tfopt-vis}` has a header with repo, tag, commit and licence (JSON and fonts excepted, as
  for pkv), and `COPIED.md` lists it.
- [ ] **Step 2:** `npm test -- licenses` → FAIL.
- [ ] **Step 3:** Copy with a small script, then `npm run copied`.
- [ ] **Step 4:** `npm test -- licenses` and `npm run check` → PASS. Nothing imports the new folders yet.
- [ ] **Step 5:** Commit `chore(atlas): vendor kinopt-vis 0.12.0 and tfopt-vis 0.3.0`.

### Task B2: KinOpt and TFOpt companions on the Run page draw their own viewer

**Files:**
- Modify: `atlas/web/src/pages/Run.svelte:172`. Replace the "not drawn here (see GAPS)" paragraph with a
  `CompanionPanels` tab per companion bundle.
- Create: `atlas/web/src/lib/run/CompanionPanels.svelte`. Open the companion's zip bytes with the vendored package's
  `openBundle`, then render its registry through `PanelCard` by availability, as `RunPanels.svelte` does for pkv,
  plus that package's `WhatIf`.
- Modify: `docs/atlas/GAPS.md` (drop the "full set of kinopt-vis/tfopt-vis panels" entry).
- Test: `atlas/web/tests/e2e/atlas.spec.ts`.

- [ ] **Step 1:** e2e `run page draws KinOpt and TFOpt panels`. Open the Run page of the invented run with
  `example.kinopt.zip` and `synthetic-study.tfopt.zip`. Expect the tab "KinOpt (kinopt-vis 0.12.0)" with panel
  titles from KinOpt's registry, including "What-if", and the tab "TFOpt (tfopt-vis 0.3.0)" likewise. No console
  errors.
- [ ] **Step 2:** `npm run test:e2e -- -g "KinOpt and TFOpt"` → FAIL.
- [ ] **Step 3:** Implement. The bundle bytes come from the existing `Companion` file read: verified sha256, no second
  fetch.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): draw KinOpt and TFOpt companions with kinopt-vis and tfopt-vis`.

### Task B3: Entity pages use the vis panels; gather writes `runs/companions.parquet`

**Files:**
- Modify: `atlas/build/gather.py:313-550`. Replace `_kinopt_contributions`, `_tfopt_tables`, `_write_contributions`
  and `_write_tfopt` with `_companion_index(path, run_id, study_key, tool, site_ids, transcripts, rec) -> list[dict]`
  and `_write_companions(out, rows)`.
- Modify: `atlas/FORMAT.md`. Remove the three parquet entries. Add
  `runs/companions.parquet  kind "index": run_id, study_key, bundle, tool ("KinOpt"|"TFOpt"), entity_id, role ("site"|"kinase"|"mrna"|"tf"), vis_protein, vis_site (null unless role is "site"), vis_target (null unless TFOpt)`.
- Modify: `atlas/web/src/lib/data/atlas.ts:26-28,148` (path `companions: 'runs/companions.parquet'`).
- Create: `atlas/web/src/lib/sections/CompanionSection.svelte`. For an entity, load its rows of `companions.parquet`,
  open each bundle once, and render the vendored panels with the vis selection set:
  - KinOpt site: `fit-site`, `act-site-detail`, `w-alpha-site`, `ko-site`;
  - KinOpt kinase: `act-series`, `ko-top`;
  - TFOpt mRNA: `fit/Target`, `weights/AlphaTarget`, `control/KoTarget`;
  - TFOpt TF: `activity/Series`.
- Modify: `atlas/web/src/pages/{Site,Protein,Regulator}.svelte` (use `CompanionSection`).
- Delete:
  - `atlas/web/src/lib/sections/KinoptSection.svelte`, `TfoptSection.svelte`;
  - `atlas/web/src/lib/plots/KinoptPlot.svelte`, `RemovalPlot.svelte`;
  - `atlas/web/src/lib/compute/additivity.ts`, and its tests in `tests/unit/compute.test.ts`.
- Test: `atlas/tests/test_gather.py`, and e2e.

- [ ] **Step 1:** pytest `test_companion_index`. The gather of the invented sources writes `runs/companions.parquet`
  with one row per KinOpt site in `example.kinopt.zip` that maps to an atlas site, `role == "site"` and the KinOpt
  protein and psite in `vis_protein` and `vis_site`, and one row per TFOpt target in `synthetic-study.tfopt.zip`.
  The three old parquet files are not written. Add `test_companion_index_licence`: a companion of a run whose
  licence blocks publication writes no row.
- [ ] **Step 2:** `cd atlas && uv run --locked pytest -k companion` → FAIL.
- [ ] **Step 3:** Implement gather, then FORMAT.md, then the web side.
- [ ] **Step 4:** pytest → PASS.
  - e2e `site page shows KinOpt fit and knockouts from kinopt-vis`: the panels named above, with the site selected.
  - e2e `mRNA page shows TFOpt from tfopt-vis`.
  - `npm run check` passes with the files deleted.
- [ ] **Step 5:** Commit `refactor(atlas): KinOpt and TFOpt on entity pages through their viewers; companions index`.

### Task B4: Rivals → phoskintime-vis Compare; Misses → phoskintime-vis residual panels; one model plot

**Files:**
- Modify: `atlas/web/src/pages/Study.svelte:101,103`. Replace `RivalsSection` and `MissesSection` with:
  - "Compare two runs": two selects over the study's runs; the vendored `ui/Compare.svelte` gets the two
    `LoadedBundle`s;
  - `OverlayPlot`: measured with every run, as today.
- Modify: `atlas/web/src/pages/Run.svelte` (the pkv residual panels `Residuals`, `ResidualTime`, `ResidualDiag` and
  `Gof` already come through `RunPanels`; drop the `MissesSection` tab).
- Modify: `atlas/web/src/pages/{Site,Protein}.svelte` (`ModelSection` → `OverlayPlot`).
- Delete:
  - `lib/sections/RivalsSection.svelte`, `MissesSection.svelte`, `ModelSection.svelte`;
  - `lib/plots/ResidualPlot.svelte`, `ModelPlot.svelte`;
  - `lib/compute/params.ts`.
  - Keep `lib/compute/residuals.ts`: F6 uses it.
- Test: e2e.

- [ ] **Step 1:** e2e `study compares two runs with phoskintime-vis`. On the invented study with two runs, choosing A
  and B shows Compare's parameter and trajectory deltas, and each run's own metrics table is labelled as tool
  output. e2e `run page has no atlas residual section` (the "What the model misses" heading is gone; the pkv panel
  "Residuals" is present).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement and delete.
- [ ] **Step 4:** → PASS, plus `npm run check && npm test`.
- [ ] **Step 5:** Commit `refactor(atlas): compare runs and residuals through phoskintime-vis`.

### Task B5: Delete unused vendored files

**Files:**
- Delete: `atlas/web/src/vendor/pkv/lib/model/provenance.ts`, `lib/ui/CommandPalette.svelte`, `lib/ui/RunHeader.svelte`.
- Modify: `COPIED.md` (regenerated) and `docs/atlas/GAPS.md` (if any entry named them).
- Test: `atlas/web/tests/unit/licenses.test.ts`.

- [ ] **Step 1:** Add the test `no vendored file is unused`. Walk the import graph from `src/main.ts` (Vite's
  `build.rollupOptions` manifest via `vite build --manifest`, or a static import scan). Every `.ts` and `.svelte` file
  under `src/vendor/` is reachable.
- [ ] **Step 2:** → FAIL (it lists the three files, plus any other unreachable file found).
- [ ] **Step 3:** Delete what it lists. `npm run copied`.
- [ ] **Step 4:** → PASS. `npm run build` passes `scripts/check-size.mjs`.
- [ ] **Step 5:** Commit `chore(atlas): drop vendored files nothing uses`.

---

## Part C — Speed and repeats (branch `perf/atlas-speed`)

### Task C1: Hash each file once

**Files:**
- Modify:
  - `atlas/web/src/lib/data/snapshot.ts:139` (the only hash);
  - `atlas/web/src/lib/data/opfs.ts:84,96` (content-addressed: the name is `<sha256>`; no re-hash on read or put);
  - `atlas/web/public/sw.js:171` (cache the bytes, no hash; drop the Cache Storage copy of snapshot files and keep
    only the shell).
- Test: `atlas/web/tests/unit/data.test.ts`.

**Interfaces:**
- Produces: `Snapshot.bytes(path): Promise<Uint8Array>`, unchanged for callers. `Opfs.get(sha256): Promise<Uint8Array | null>`
  and `Opfs.put(sha256, bytes): Promise<void>`.

- [ ] **Step 1:** Test `a file is hashed once across first visit and two reloads`. Spy on `sha256()`, read the same
  file through `Snapshot` three times with a shared OPFS fake: exactly one call. Test `a refused file is never
  stored`: bytes whose sha256 differs from `atlas.json` raise `Refused` and `Opfs.put` is not called.
- [ ] **Step 2:** `npm test -- data` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS. The e2e first visit still passes on Chromium, Firefox and WebKit.
- [ ] **Step 5:** Commit `perf(atlas): hash each snapshot file once`.

### Task C2: A lean main chunk

**Files:**
- Create: `atlas/web/src/lib/appState.svelte.ts`: theme, route-level flags and the palette state, everything
  `App.svelte`, `Nav`, `TopBar` and `Palette` read today from the vendored `ui/state.svelte.ts`.
- Modify: `App.svelte:3`, `lib/ui/{Nav,TopBar,Palette}.svelte` (import `appState`). The vendored state, contracts and
  validators load only with `pages/Run.svelte` and the companion and compare sections.
- Modify: `atlas/web/scripts/check-size.mjs`. Add a budget for the entry chunk: fail when `index-*.js` exceeds the
  size measured after this task + 5 %, written into the script with the date.
- Test: `npm run build`.

- [ ] **Step 1:** In `check-size.mjs`, assert that the entry chunk contains none of the strings `ajv`,
  `validateManifest` or `TABLE_SCHEMAS` (the markers of the validators and `tables.ts`).
- [ ] **Step 2:** `npm run build` → FAIL on the marker check.
- [ ] **Step 3:** Implement. Then record the new entry size as the budget.
- [ ] **Step 4:** `npm run build` → PASS. The e2e Home page loads.
- [ ] **Step 5:** Commit `perf(atlas): keep validators and tables out of the main chunk`.

### Task C3: Precache what the page chose; DuckDB on demand

**Files:**
- Modify: `atlas/web/public/sw.js` (`precacheShell` takes the list the page posts:
  `{type:'precache', urls:[atlas-core-<isa>.wasm, ptmcurve-<variant>.wasm]}`).
- Modify: `atlas/web/src/lib/platform/sw-register.ts:74` (post the chosen variants after `capabilities()`; remove the
  dead call).
- Modify: `atlas/web/src/lib/sql/duck.ts` (DuckDB bundles fetched only on the SQL page; none precached).
- Test: e2e.

- [ ] **Step 1:** e2e `first visit precaches one atlas-core and one ptmcurve module`. After Home is idle, the SW cache
  holds exactly one `atlas-core-*.wasm`, exactly one `ptmcurve*.wasm`, and no `duckdb` file.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS. The SQL page still runs a query, and its first query fetches DuckDB.
- [ ] **Step 5:** Commit `perf(atlas): precache only the chosen wasm variants`.

### Task C4: Parquet off the main thread

**Files:**
- Create: `atlas/web/src/lib/data/parquet.worker.ts` (hyparquet decode of verified bytes to columns; transfer
  `ArrayBuffer`s).
- Modify: `atlas/web/src/lib/data/parquet.ts` (`readParquet(bytes): Promise<Columns>` posts to one shared worker;
  falls back to in-thread decoding when `Worker` is missing).
- Modify: `atlas/web/src/lib/data/atlas.ts` (every decode goes through `Atlas.once`, keyed by path).
- Test: `tests/unit/data.test.ts`, and e2e.

- [ ] **Step 1:** Test `decoded columns equal the in-thread decode` for every parquet of the invented snapshot. Test
  `a table is decoded once per page` (TfoptSection's old pattern can no longer happen: two reads, one decode).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS. e2e: no long task above 200 ms on the Study page (Chromium `PerformanceObserver('longtask')`).
- [ ] **Step 5:** Commit `perf(atlas): decode Parquet in a worker, once per table`.

### Task C5: Remove repeated work

**Files:**
- Modify:
  - `lib/data/companion.ts` (`Companion.open` caches the unzipped entries per file sha256);
  - `lib/sections/SimilarSection.svelte` (read `similarity/topk.*` only, never `rows-*.f32`);
  - `lib/platform/caps.ts` (the one SIMD detection; `wasm/atlas-core.ts`, `posterior/ptmcurve.ts` and
    `similarity/*` import it);
  - `pages/Network.svelte` (BFS on a `Map<string, string[]>` adjacency built once);
  - `lib/search.ts` (tokens built once at load).
- Merge `lib/plots/DerivedPlot.svelte` into `SourcePlot.svelte`: a `observations?: boolean` prop. Delete DerivedPlot.
- Test: `tests/unit/{data,similarity}.test.ts`.

- [ ] **Step 1:** Tests:
  - `Companion.open opens a zip once` (spy on unzip);
  - `SimilarSection never fetches rows files` (fetch spy, path list);
  - `one SIMD probe per page` (spy on `WebAssembly.validate`: 2 calls, simd and relaxed);
  - `BFS of the invented network equals the old result`;
  - `search tokens are built once`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `perf(atlas): no repeated unzip, fetch, probe or tokenising`.

### Task C6: UX fixes from the audit

**Files:**
- Modify:
  - `lib/ui/Table.svelte` (sort by header click, a filter box, virtual rows past 500);
  - `pages/Run.svelte` (tab → `?tab=`);
  - `lib/ui/AtlasPanel.svelte` (the menu closes on an outside click; the per-panel `Prov` footer replaced by a "Data
    sources" button that opens the page's one provenance drawer);
  - `pages/Sql.svelte` (5 example queries over the snapshot tables, from FORMAT.md);
  - `pages/Home.svelte` (the search box opens `Palette`; no second search UI);
  - `atlas.css` (`@media (max-width: 760px)`: the sidebar becomes a top menu; `.grid2` becomes one column).
- Create:
  - `lib/ui/DataSources.svelte` (the page-level provenance drawer; the content of `Prov.svelte`, once per page);
  - `lib/ui/NoSimilarity.svelte` (the one "no similarity index" message; its 4 copies replaced).
- Test: e2e.

- [ ] **Step 1:** e2e tests, one per item:
  - `table sorts and filters`;
  - `run tab is in the URL`;
  - `panel menu closes on outside click`;
  - `one provenance drawer per page` (the old footer appeared 27 times; now 1 drawer, with the same sha256 list);
  - `sql examples run`;
  - `home search opens the palette`;
  - `phone width has no horizontal scroll` (390 px viewport, Home, Study, Run).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS, axe clean.
- [ ] **Step 5:** Commit per item: `fix(atlas): …`.

---

## Part D — Model files in the snapshot (branch `feat/atlas-model-files`)

### Task D1: Publish each run's model.xml and PEtab files

**Files:**
- Modify: `atlas/build/gather.py` (`gather_runs`). For each accepted PhosKinTime run, extract from its `.pkt.zip`:
  - `provenance/model/model.xml` → `runs/<run_id>/model.xml`;
  - `petab/v1/*` → `runs/<run_id>/petab/v1/*`;
  - `petab/v2/*` → `runs/<run_id>/petab/v2/*`.

  Use the bundle's own relative names; refuse `..` and absolute paths. Add `model`, `petab_v1` and `petab_v2` (path
  or null) to the run's entry in `runs/runs.json`.
- Modify: `atlas/FORMAT.md` (layout and `runs/runs.json` fields).
- Test: `atlas/tests/test_gather.py`.

- [ ] **Step 1:** pytest:
  - `test_run_model_files`: the reference fixture run gets `runs/<id>/model.xml`, identical bytes to the bundle's
    (sha256 `026f73c8a0a2…`), and `petab/v1/problem.yaml` plus every file that problem names; `runs.json` points to
    them.
  - `test_run_model_files_licence`: a run whose licence blocks publication gets no `runs/<id>/` folder.
  - `test_run_model_files_zip_slip`: a bundle with `petab/v1/../../x` is refused with a recorded reason.
- [ ] **Step 2:** `uv run --locked pytest -k model_files` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS. `seal` and `verify` cover the new files (sha256 in `atlas.json`).
- [ ] **Step 5:** Commit `feat(atlas): publish each run's fitted SBML and PEtab problem`.

### Task D2: Lift, compile and parity-check each run's model

**Files:**
- Create: `atlas/build/engine.py`:
  - `lift(sbml: str, w: WMatrix, tf: TfMatrix) -> tuple[str, Lifted]` adds the experiment parameters (below);
  - `knobs(bundle: Path, lifted: Lifted) -> dict` builds `knobs.json`;
  - `parity(sim: dict, stored: pa.Table, atol: float, rtol: float) -> dict` builds `parity.json`.
- Create: `atlas/web/scripts/compile-model.mjs <lifted.xml> <outdir>`: sbmlsim-core `createCompiler`, then
  `compile(sbml)`; write `model.wasm` and `model.json`. Then simulate the fitted scenario at the stored trajectory
  times and print JSON `{columns, rows}`.
- Modify:
  - `atlas/web/package.json` (dependency `"sbmlsim-core": "0.106.0"`, exact);
  - `atlas/build/gather.py` (call `engine.py` and `node atlas/web/scripts/compile-model.mjs` per run; write
    `runs/<run_id>/engine/{lifted.xml, model.wasm, model.json, knobs.json, parity.json}`);
  - `atlas/FORMAT.md`;
  - `THIRD_PARTY.md` and `scripts/licenses.ts` (sbmlsim-core MIT plus its `runtime/THIRD_PARTY.md`: SUNDIALS
    BSD-3-Clause, AMD BSD-3-Clause, the rest as listed there).
- Test: `atlas/tests/test_engine.py`.

**Lifted parameters.** Every default reproduces the fit.
- Per kinase K:
  - `atlas_inh_K` = 0, `atlas_ton_K` = 0, `atlas_toff_K` = 1e300;
  - every `ck_K` reference becomes `ck_K * (1 - atlas_inh_K * piecewise(1, time >= atlas_ton_K && time < atlas_toff_K, 0))`.
- Per kinase K, stimulus withdrawal:
  - `atlas_pulse_toff_K` = 1e300, `atlas_pulse_tau_K` = 0;
  - the drive `K_K` becomes `K_K(t)` for `t < toff`, else `K_K(toff) * exp(-(t - toff)/tau)` (`tau = 0`: drops to 0).
  - Take the exact definition from PhosKinTime v0.8.0 `docs/Documentation/experiments.md` ("pulse") and its
    `export webapp` variant code. If the two differ, the experiments doc wins; record the case in `docs/atlas/GAPS.md`.
- Per kinase → site edge: `atlas_w_K__S` = the W entry, substituted for the literal in the `S_<site>` assignment rule.
- Per TF → gene edge: `atlas_w_TF__G` = the TF matrix entry, substituted for the literal in `TFinput_<G>`.
- Knockdown uses the existing `A_<gene>`; knockout uses the existing `ck_K`.

**`knobs.json`:**

```
{
  "parameters": [{id, sbml_id, layer, label, value, lower, upper, status, profile_lower, profile_upper}],
  "kinases": [{id, label, ck, inh, ton, toff, pulse_toff, pulse_tau}],
  "genes": [{id, label, A}],
  "sites": [{id, gene, label}],
  "edges": [{kind: "kinase-site"|"tf-gene", from, to, param, value}],
  "species": [{sbml_id, kind: "kinase"|"site"|"tf"|"mrna"|"protein", entity_id}],
  "t_end", "measured_times", "solver": {atol, rtol}
}
```

Ids come from the bundle tables only. A field the bundle lacks is null.

- [ ] **Step 1:** pytest:
  - `test_lift_defaults_reproduce`: parity of the reference fixture run, lifted with defaults, is
    `reproduces: true`, and `max_abs_diff` is recorded.
  - `test_lift_knockout`: compiling with `ck_K10001 = 0` gives every `X_*` of a site that only K10001 phosphorylates
    as 0 (within atol) at every t > 0.
  - `test_knobs_json`: 36 parameters for the fixture, each with bounds and status from `tables/parameters.parquet`.
  - `test_parity_failure_is_recorded`: a perturbed stored table gives `reproduces: false` with `n_failed` > 0, and
    `knobs.json` still exists.
- [ ] **Step 2:** `uv run --locked pytest -k engine` → FAIL.
- [ ] **Step 3:** Implement. Use the XML DOM (`xml.etree` or lxml). Never edit SBML with regex.
- [ ] **Step 4:** → PASS. `seal` covers `engine/`.
- [ ] **Step 5:** Commit `feat(atlas): lift, compile and parity-check each run's model for the browser`.

### Task D3: Buttons to sbml4humans and petab.de

**Files:**
- Create: `atlas/web/src/lib/run/viewers.ts`:
  - `sbml4humansUrl(modelUrl: string): string | null`;
  - `petabUrl(problemUrl: string): string | null`.

  Each returns null unless the URL is absolute `https:`.
- Modify: `atlas/web/src/pages/Run.svelte` (two tonal buttons; disabled with the tooltip "Opens on the published
  site; sbml4humans and petab.de fetch the file from there" when null).
- Test: `atlas/web/tests/unit/viewers.test.ts`.

- [ ] **Step 1:** Tests:
  - `sbml4humansUrl('https://bibymaths.github.io/chronosptm/atlas/runs/r1/model.xml')` equals
    `'https://sbml4humans.de/#/report?url=https%3A%2F%2Fbibymaths.github.io%2Fchronosptm%2Fatlas%2Fruns%2Fr1%2Fmodel.xml'`;
  - `petabUrl` uses `https://petab.de/?url=` and the v2 `problem.yaml` when `runs.json` has `petab_v2`;
  - both return null for `http://localhost:4173/...`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS. e2e: both buttons render and are disabled on localhost.
- [ ] **Step 5:** Commit `feat(atlas): open a run's SBML in sbml4humans and its PEtab problem in petab.de`.

---

## Part E — Change points in atlas-core (branch `feat/atlas-changepoints`)

### Task E1: Port cpdust (scalar) into atlas-core

**Files:**
- Create: `crates/atlas-core/src/changepoint/mod.rs`. Copy PhosKinTime v0.8.0 `rust/cpdust/src/lib.rs`
  (`f3d3b703861f46f7957bc25707e2e04d6d12c621`, BSD-3-Clause) with the header
  `// chronosptm atlas: adapted from phoskintime v0.8.0 (f3d3b703…), rust/cpdust/src/lib.rs; BSD-3-Clause, © PhosKinTime authors. See THIRD_PARTY.md.`
  Use the copyright line from PhosKinTime's LICENSE.
  - Keep `Penalty`, `Prefix`, `Result`, `op`, `pelt`, `dust`, `noise_sd`, `merge_ramps`, `Change` and `detect`.
  - Drop the `cp_*` C ABI (E3 replaces it).
  - Edition-2021 syntax: `#[no_mangle]`, not `#[unsafe(no_mangle)]`.
- Modify: `crates/atlas-core/src/lib.rs` (`pub mod changepoint;`), `THIRD_PARTY.md`, and
  `crates/atlas-core/LICENSES/BSD-3-Clause-phoskintime.txt` (the licence text).
- Test: `crates/atlas-core/tests/changepoint.rs`.

**Interfaces:**
- Produces:
  - `atlas_core::changepoint::{detect, op, pelt, dust, Penalty, Change}`;
  - `pub const FLOOR: f64 = 0.1;` (the Explorer's `CP_FLOOR`);
  - `pub fn detect_batch(ys: &[f64], n: usize, pen: Penalty, floor: f64, out: &mut Vec<Change>, counts: &mut Vec<u32>)`:
    `ys` is `n_series × n` row-major; `counts[i]` is the number of changes of series i, appended to `out` in order.

- [ ] **Step 1:** Tests:
  - PhosKinTime's own `ramps_merge_plateaus_do_not` and `solvers_agree`, copied verbatim apart from paths;
  - `detect_batch_equals_detect`: 50 LCG series of n = 241;
  - `short_or_constant_series_have_no_changes`: n ∈ {0, 1, 2}, a constant series, and a series with a NaN all give
    empty results.
- [ ] **Step 2:** `cargo test --locked -p atlas-core changepoint` → FAIL.
- [ ] **Step 3:** Copy and adapt. `detect_batch` loops over `detect`.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas-core): port PhosKinTime's cpdust change-point detector`.

### Task E2: SIMD lanes for the candidate loops

**Files:**
- Create: `crates/atlas-core/src/changepoint/lanes.rs`. Two kernels per ISA, each with scalar, avx2, neon, simd128 and
  relaxed variants, dispatched through `crate::isa::Isa` like the existing kernels:
  - `fn best(cand: &Cands, t: usize, pre: &Prefix, beta: f64, seg: &[f64]) -> (f64, u32)`: the minimum over the
    candidates of `F[s] + cost(s, t) + beta + seg[t - s]`, ties to the lowest s;
  - `fn keep(cand: &mut Cands, t: usize, pre: &Prefix, bound: f64)`: PELT pruning, plus the DUST interval test as a
    second kernel `keep_dust`.
- Modify: `changepoint/mod.rs`:
  - `op`, `pelt` and `dust` keep a `Cands { s: Vec<u32>, f: Vec<f64>, s1: Vec<f64>, s2: Vec<f64> }`, a
    structure-of-arrays buffer, and call the kernels;
  - `seg[k] = ln(k)` (MBIC) or 0 (BIC) is precomputed once per series;
  - divisions stay divisions: no reciprocal multiply and no FMA, so every lane does the scalar's operations in the
    scalar's order.
- Modify: `crates/atlas-build/src/bench.rs` (a `changepoints` bench: n ∈ {241, 1000, 10000}, 64 series, per ISA).
- Test: `crates/atlas-core/tests/changepoint.rs`.

- [ ] **Step 1:** Test `every isa equals scalar bit for bit`. For each `Isa` the machine has (`Isa::available()`),
  `detect_batch` on 1 000 LCG series (n ∈ {3, 7, 60, 241, 1000}, both penalties, including runs of equal values for
  ties) gives the same `Vec<Change>`, and `op`, `pelt` and `dust` give `cost.to_bits()` equal to the scalar path.
- [ ] **Step 2:** → FAIL (no lanes yet; the test asserts that `Isa::Avx2` is exercised on x86_64 CI).
- [ ] **Step 3:** Implement the lanes.
- [ ] **Step 4:** Run `cargo test --locked --workspace` and `cargo test --locked --release -p atlas-core` → PASS.
  `cargo run --release -p atlas-build -- bench changepoints`: record the speed-up per ISA in the PR. Expected: AVX2
  and simd128 at least 1.5× scalar at n = 1000. If not, the PR says so; correctness stands either way.
- [ ] **Step 5:** Commit `perf(atlas-core): SIMD lanes for change points (AVX2, NEON, simd128, relaxed)`.

### Task E3: The wasm ABI and the page's loader

**Files:**
- Modify: `crates/atlas-core/src/wasm_abi.rs`. Add:
  - `atlas_alloc_f64(n) -> *mut f64` and `atlas_free_f64(p, n)`;
  - `atlas_cp_detect_batch(ys: *const f64, n_series: usize, n: usize, pen: u32, floor: f64, out: *mut u32, counts: *mut u32) -> usize`.
    `out` gets `(at, from, to)` triples as u32, with room for `3 · n_series · n`. The return value is the total
    count.
  - Raise `atlas_abi_version` by 1.
- Modify: `crates/atlas-core/WASM_ABI.md` and `scripts/check-atlas-wasm.mjs` (the three variants give identical
  `out` and `counts` for a fixed set of 200 series).
- Create: `atlas/web/src/lib/wasm/changepoints.ts`:
  - `interface Change { at: number; from: number; to: number }`;
  - `detectBatch(series: Float64Array[], pen?: 'mbic'|'bic', floor?: number): Promise<Change[][]>`, with defaults
    `'mbic'` and `0.1`. It uses the atlas-core module already loaded by `wasm/atlas-core.ts`; no second module.
- Test: `atlas/web/tests/unit/changepoints.test.ts`.

- [ ] **Step 1:** Tests:
  - `detectBatch matches the Rust fixtures`: a JSON fixture written by a Rust test (`tests/fixtures/changepoints.json`:
    20 series and their changes) gives equal results;
  - `abi version is checked`: an old module is refused with `WasmRefused`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement. `bash scripts/build-atlas-wasm.sh`.
- [ ] **Step 4:** `node scripts/check-atlas-wasm.mjs && npm test -- changepoints` → PASS.
- [ ] **Step 5:** Commit `feat(atlas): change points in the browser through atlas-core`.

### Task E4: Change points of the stored trajectories, precomputed natively

**Files:**
- Modify: `crates/atlas-build/src/precompute.rs`. A `changepoints` step reads each run's
  `runs/<run_id>/engine/knobs.json` species and the run's stored trajectories. It runs `detect_batch` with the
  fastest ISA (`Isa::detect_best()`: AVX2 on x86_64) and writes `runs/<run_id>/engine/changepoints.json`:
  `{isa, floor, penalty, series: [{sbml_id, scenario, changes: [[at_time, from_time, to_time]]}]}`, times in the
  run's unit.
- Modify: `atlas/FORMAT.md` and `atlas/build/gather.py` (call the step when `atlas-build` is present, as for
  similarity).
- Test: `crates/atlas-build/tests/` (a new `changepoints.rs`).

- [ ] **Step 1:** Test `precompute writes change points that equal detect`, and the `isa` field names the ISA used.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas-build): precompute change points of stored trajectories (AVX2 when present)`.

---

## Part F — Explore the model (branch `feat/atlas-explore`)

### Task F1: The engine in a worker

**Files:**
- Create: `atlas/web/src/lib/engine/engine.ts`:
  - `openModel(runId: string): Promise<ModelHandle | Unavailable>`;
  - `simulate(h: ModelHandle, s: Scenario, signal?: AbortSignal): Promise<SimResult | SimFailure>`;
  - `ENGINE_LABEL = 'simulated by the atlas (sbmlsim-core 0.106.0)'`.

  It uses `createPool` from `sbmlsim-core/pool`, with the engine and mathlib modules served from `public/wasm/sbmlsim/`
  (copied by `scripts/copy-assets.mjs`, sha256 listed in the wasm manifest). It calls `prepare(request, { varying })`
  once per model, with every lifted and knob parameter as varying, then `simulatePrepared(plan, values)`. Results are
  cached by `scenarioKey(s)`; a newer request aborts the older one.
- Create: `atlas/web/src/lib/engine/types.ts`:
  - `Knobs` and `Parity`: the TypeScript shapes of D2's `knobs.json` and `parity.json`, field for field;
  - `ModelHandle { runId; knobs: Knobs; parity: Parity }`;
  - `Unavailable { reason: 'no-simd'|'no-model'|'parity'|'compile'; detail: string }`;
  - `SimResult { times: Float64Array; series: Map<string, Float64Array>; label: string }`;
  - `SimFailure { stoppedAt: number | null; message: string }`.
- Test: `atlas/web/tests/unit/engine.test.ts` (Node, with the compiled reference fixture from D2).

- [ ] **Step 1:** Tests:
  - `fitted scenario reproduces the stored trajectories` (the parity rule);
  - `knockout of K10001 zeroes its sites`;
  - `a parity failure yields Unavailable{reason:'parity'}`;
  - `a solver failure yields SimFailure and keeps the cache` (set `maximum_num_steps` to 5 through a test hook);
  - `a second identical scenario is served from cache` (pool spy: one call).
- [ ] **Step 2:** `npm test -- engine` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): simulate a run's fitted model in a worker with sbmlsim-core`.

### Task F2: Scenarios: experiments, parameter changes, share links

**Files:**
- Create: `atlas/web/src/lib/explore/scenario.ts`:
  - `type Experiment = {kind:'inhibit', kinase, fraction, ton?, toff?} | {kind:'knockout', kinase} | {kind:'knockdown', gene, fraction} | {kind:'remove', edge} | {kind:'withdraw', kinase, toff, tau} | {kind:'dose', of: Experiment} | {kind:'d5'}`;
  - `type Scenario = { experiments: Experiment[]; params: Record<string, number> }`;
  - `toValues(s: Scenario, k: Knobs): Map<string, number>`, mapping each experiment to lifted-parameter values:

    | experiment | parameter values |
    |---|---|
    | inhibit | `atlas_inh_K = fraction`, `atlas_ton_K`, `atlas_toff_K` |
    | knockout | `ck_K = 0` |
    | knockdown | `A_G = A_fitted × (1 − fraction)` |
    | remove | `atlas_w_… = 0` |
    | withdraw | `atlas_pulse_toff_K`, `atlas_pulse_tau_K` |
    | d5 | every `atlas_inh_K = 0.5` and every `A_G × 0.5` |

  - `doseScenarios(e, k): Scenario[]` (fractions 0, 0.25, 0.5, 0.75, 1);
  - `encode(s): string`;
  - `decode(text: string, k: Knobs): { scenario: Scenario; dropped: string[] }`.
- Test: `atlas/web/tests/unit/scenario.test.ts`.

- [ ] **Step 1:** Tests:
  - one per row of the mapping table above;
  - `parameters clamp to bounds`;
  - `encode/decode round-trips`;
  - `decode drops unknown ids, out-of-range and non-finite values, and names each in dropped` (Review focus 3).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): experiments and parameter changes as scenarios, in share links`.

### Task F3: The network graph and its three layouts

**Files:**
- Create: `atlas/web/src/lib/explore/graph.ts`:
  - `buildGraph(k: Knobs): Graph`, where nodes are kinase, site, tf, mrna and protein, with edges from `knobs.edges`
    and mRNA → protein;
  - `cascadeLayout(g, width): Layout`: five lanes in the order Kinases, Phosphosites, TF activity, mRNA, Protein;
    in-lane order by 4 barycentric sweeps; node box 112 × 70;
  - `sbgnLayout(g, mode: 'portrait'|'landscape'): Layout`: kinases in one column or row, protein glyphs with their
    site ellipses, mRNA under each protein, TFs to the side;
  - `livingLayout(g, mode)`: the SBGN positions with capsule sizes.
  - `Layout { nodes: Map<string, Box>; edges: Path[]; width; height }`.
- Test: `atlas/web/tests/unit/graph.test.ts`.

- [ ] **Step 1:** Tests, for the reference fixture and an invented 200-species graph:
  - `layouts are deterministic`;
  - `no two node boxes overlap`;
  - `every label fits its box` (text width from the PKV Sans advance table at the size used);
  - `layout of 200 species takes under 50 ms` (Review focus 5).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): network graph and Cascade, SBGN and Living layouts`.

### Task F4: The network renderers

**Files:**
- Create: `atlas/web/src/lib/explore/NetCascade.svelte`, `NetSbgn.svelte`, `NetLiving.svelte`, and `netFrame.ts`.
  - Props: `layout`, `fitted: SimResult`, `changed: SimResult | null`, `t: number`, `changepoints?: Map<string, Change[]>`,
    `onhover`.
  - Static SVG is rendered once. `netFrame.ts: applyFrame(svg: SVGSVGElement, frame: FrameValues)` writes only
    attributes per frame: level bars, rings, halos, ▲ or ▼ visibility, and the playhead.
  - Look as in mockup v2 screens 01, 02 and 05. No captions; deltas as ▲ or ▼ only. Hover card: "as fitted",
    "your change", and "measured, <t>" (nearest measured time).
- Test: e2e, plus `tests/unit/netFrame.test.ts`.

- [ ] **Step 1:** Tests:
  - unit `applyFrame writes attributes only` (a MutationObserver sees no childList changes over 100 frames);
  - e2e `cascade is the default and styles switch` (default `?style` absent → Cascade lanes visible; SBGN and Living
    switch, and the URL updates);
  - e2e `a changed node shows a halo and a triangle, and its number only on hover`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): Cascade, SBGN and Living network renderers`.

### Task F5: The page shell

**Files:**
- Create: `atlas/web/src/pages/Explore.svelte`, `lib/explore/ExploreHeader.svelte`, `lib/explore/Curves.svelte`, and
  `lib/explore/Transport.svelte`.
- Modify:
  - `App.svelte` (a lazy route `explore`, as for `run`);
  - `pages/Run.svelte` (the primary tonal button "Explore the model", shown when `runs.json` has `engine`);
  - `lib/route.svelte.ts` (no change needed: the pattern already accepts `explore/<id>`; add the param parsing for
    `style`, `net`, `knobs`, `t`, `cp`, `entity`, `x`).
- Layout:
  - columns: network 540 px (rail 48 px when `net=closed`), curves `1fr`, knobs 330 px (rail 48 px when
    `knobs=closed`);
  - rows: header, main, transport;
  - phone below 760 px: network on top, one curve card, knobs in a bottom sheet, transport fixed (screen 16).
- Unavailable states: `Unavailable.reason` becomes one sentence above the curves, and the knobs are disabled.
- Test: e2e.

- [ ] **Step 1:** e2e tests:
  - `explore opens with the network open, cascade, and the knobs shown`;
  - `both side panels fold to rails and the URL keeps it`;
  - `a run that fails parity shows stored trajectories and no knobs` (fixture with a perturbed `parity.json`;
    Review focus 1);
  - `browser without wasm SIMD shows the reason` (simulate by stubbing `WebAssembly.validate`);
  - `phone layout has a bottom sheet`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): Explore the model page`.

### Task F6: Knobs: Experiments, Parameters, Changes

**Files:**
- Create: `atlas/web/src/lib/explore/KnobsExperiments.svelte`, `KnobsParameters.svelte`, `KnobsChanges.svelte`, and
  `distance.ts`.
- `distance.ts`: `distance(measured, sim, times): { rss: number; n: number; left_out: number }`. It uses
  `compute/residuals.ts`: measured minus simulated, at the measured times only, nulls left out and counted.
- Parameters panel:
  - search; chips for entity, Changed and Fitted;
  - one slider per parameter, with bounds, fitted ◆, profile band, the status in words, and the value in a monospace
    readout.
- Dose response draws a fan of 5 dashed lines with the fractions labelled at the right end ("0 %", "100 %").
- Test: unit `distance.test.ts`, and e2e.

- [ ] **Step 1:** Tests:
  - unit `distance leaves nulls out and counts them`;
  - unit `distance of the fitted scenario equals the atlas's residual RSS of the stored run`;
  - e2e `inhibit KINB 80 % changes the curves and the network`. Use the reference fixture's kinase id; the "your
    change" curve differs from "as fitted", and Changes lists "Inhibit K10001 · 80 %";
  - e2e `a parameter drag re-simulates within 100 ms of the last input`;
  - e2e `reset all restores the fitted curves`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): experiment, parameter and change knobs`.

### Task F7: Transport

**Files:**
- Modify: `atlas/web/src/lib/explore/Transport.svelte`.
  - Play and pause, loop, speeds `[0.5, 1, 2, 4]`, 8 s per time course at 1×, at most 30 fps.
  - Measured-time ticks on the scrubber, with no tick labels.
  - Time axis linear or log.
  - Engine status: last simulation time in ms.
  - `t` is written to the URL on pause.
- Test: e2e and unit.

- [ ] **Step 1:** Tests:
  - unit `frame times at 1x span the course in 8 s`;
  - unit `frame rate is capped at 30`;
  - e2e `space toggles play; arrow keys step to the next measured time`.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): play the time course fast or slow`.

### Task F8: "Show where the dynamics change"

**Files:**
- Modify: `lib/explore/Curves.svelte`, `NetCascade.svelte` and `Transport.svelte`.
  - A tickbox "Show where the dynamics change" (`cp=1` in the URL).
  - When it is on:
    - as fitted: change points from `engine/changepoints.json` (E4);
    - your change: `detectBatch` (E3), recomputed after each simulation.
  - Marks: a dashed rule on each curve card with the legend entry "change point (computed by the atlas, cpdust)"; a
    tick on each Cascade sparkline; marks on the scrubber.
  - Hover on a mark: "changes between t = from and to".
- Test: e2e and unit.

- [ ] **Step 1:** Tests:
  - unit `fitted change points come from the snapshot, changed ones from detectBatch`;
  - e2e `tickbox shows change points and the legend names them`;
  - e2e `a series with a null gap gets no change points across the gap` (detect runs on each finite run separately;
    Review focus 4).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(atlas): show where the dynamics change`.

### Task F9: Docs, screenshots, PR

**Files:**
- Modify: `docs/atlas/index.md` (a section "Explore the model": what is simulated, by what, and how to read it) and
  `docs/atlas/GAPS.md` (what the engine cannot do: no refit; experiments limited to PhosKinTime's).
- Modify: `atlas/web/tests/e2e/atlas.spec.ts` (screenshots of Explore in Slate and Midnight, Cascade, SBGN and
  Living, phone).

- [ ] **Step 1:** `npm run test:e2e` → all green. `uv run --only-group docs zensical build --strict` → no warnings.
- [ ] **Step 2:** Zip the screenshots and send them to the user with the summary.
- [ ] **Step 3:** Push the branch and open the PR. Do not merge.
