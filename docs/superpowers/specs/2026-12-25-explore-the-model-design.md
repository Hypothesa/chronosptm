# Explore the model, and a leaner atlas: design

Date: 2026-12-25. Status: for review. Plan: `docs/superpowers/plans/2026-12-25-explore-the-model.md`.
Mockups the user approved: v2 zip (`explorer.html`, screens 01–16), with the choices below.

## Why

The atlas shows what the PhosKinTime ecosystem computed, but a visitor cannot move the fitted model. The user wants
the fitted model of a run to become something to play with: every parameter and every PhosKinTime experiment as a
knob, the network reacting visibly, and the time course played fast or slow. The atlas must also be faster, and
anything the ecosystem's viewers (phoskintime-vis, kinopt-vis, tfopt-vis) already do must not be done a second time
by the atlas's own code.

## What the user decided

- Light mode: the **Slate** scheme. Dark mode: the **Midnight** scheme. **Tonal** buttons, in each scheme's palette.
- Network style by default: **Cascade**. The visitor can switch to SBGN or Living.
- The network panel (left) is **open by default** and folds to a rail. The knobs panel (right: Experiments,
  Parameters, Changes) **can be hidden** too.
- Knobs: all parameters, plus the experiments PhosKinTime already defines. Moving one shows a real change in the
  network, and the time course plays fast or slow.
- The model engine is sbmlsim-core (wasm, SIMD) until phoskintime-core has these functions.
- A tickbox shows **where the dynamics change**, computed by PhosKinTime's Rust `cpdust`, optimised further for wasm,
  wasm SIMD and AVX2.
- The PEtab problem and the fitted SBML are not drawn by the atlas: buttons open them in **sbml4humans.de** and
  **petab.de**.
- The atlas components whose job phoskintime-vis, kinopt-vis or tfopt-vis already do go away.
- All of the audit's speed and repeat findings get fixed.

## Goals

1. An "Explore the model" page for each public PhosKinTime run, matching mockup v2 with the choices above.
2. The atlas draws the ecosystem viewers' own panels instead of its own copies of them.
3. A faster first visit and faster pages: hash once, smaller main chunk, no main-thread Parquet, no repeated work.
4. Each run's fitted SBML and PEtab problem are published as separate snapshot files, linked to sbml4humans and petab.de.

## Non-goals

- No refitting, no new model, no parameter estimation in the browser.
- No change to any other repository. phoskintime-core is not used: it has no release and no wasm harness yet.
- No AVX2 in the browser. Browsers have 128-bit wasm SIMD only. AVX2 runs natively, in atlas-build.

## Anti-goals (failure even if it works)

- A simulated curve that can be read as a measured or stored model value. Every simulated value is named
  "simulated by the atlas" in words; colour and dash only repeat the words.
- A knob that silently does nothing. If the engine cannot reproduce the run's own stored trajectories (parity check
  below), the page says so and offers no knobs for that run.
- Clutter coming back: no caption under the network, no number on every node, no paragraph in a knob panel.

## Constraints (the atlas's ground rules, unchanged)

- Everything happens in chronosptm. Copied code keeps its notice and is listed with origin, tag and commit
  (`atlas/web/COPIED.md`, written by `npm run copied`; Rust files in `THIRD_PARTY.md`).
- Measured, derived (ptmcurve), model and computed-by-the-atlas values are never mixed, and each is named in words.
  Null is missing, never zero. Nothing is imputed.
- Never invent an accession, citation, licence, unit, version or number. Every value traces to a snapshot file with a
  sha256. A run whose licence does not allow publication never reaches the site, nor do its model files.
- The existing API, frontend, docker-compose and the no-Docker setup keep working.
- No merge, tag, release or deploy without an explicit request. Every GitHub release triggers Zenodo: ask first.

## Approaches

### Engine

- **(a) The atlas drives sbmlsim-core directly** from its own Svelte page: models compiled at build time, simulated
  in sbmlsim-core's worker pool, the network and curves drawn by the atlas. **Picked (my call).** Only this way can
  every parameter be a knob (sbmlsim-web grids one knob per request). The Cascade, SBGN and Living drawings can
  react frame by frame, and the page wears Slate and Midnight.
- (b) Embed sbmlsim-web panels or apps from a panel bundle exported per run by PhosKinTime's Python
  (`phoskintime export webapp`). Rejected:
  - only the knobs that export declares;
  - its own look inside a shadow DOM;
  - a Python export step per run that the atlas does not run.
- (c) A hybrid: sbmlsim-web for knobs, the atlas's own network. Rejected: two state models for one page, and the
  same limit on knobs as (b).

### Change points

- **Port `cpdust` into atlas-core** (BSD-3-Clause, PhosKinTime v0.8.0, `rust/cpdust/src/lib.rs`, commit
  `f3d3b703861f46f7957bc25707e2e04d6d12c621`). Add SIMD lanes for the candidate loops, in the same scalar, AVX2,
  NEON, simd128 and relaxed builds atlas-core already ships, bit for bit. **Picked.**
- Load PhosKinTime's prebuilt `cpdust.wasm` unchanged. Rejected: it is scalar only, so it gives no SIMD and no AVX2.

### Network layout

- **Layered layout in TypeScript.** Runs have tens of species: a barycentric layered layout takes well under a
  millisecond, so wasm would add a module and gain nothing. Animation writes SVG attributes in place, at most
  30 frames a second. **Picked (my call).**
- PhosKinTime's SBGN-ML writer. Rejected: it is Python, it is not run at gather time, and the run bundle stores the
  network by reference only.

### "All Svelte, Vite stuff" (my reading, to confirm)

What goes: the atlas's own Svelte components whose job a vis package already does (list below). Svelte 5 and Vite
stay as the build. The vis packages are Svelte 5 components built with Vite, and the atlas draws their panels.

## The design

### Look

- **Tokens:**
  - Slate (light): bg `#eef1f5`, surface `#ffffff`, surface-2 `#f3f5f8`, border `#dfe4ea`, border-strong `#c3cbd5`,
    ink `#0f172a`, ink-2 `#3d4a5c`, ink-3 `#64748b`, accent `#0f766e`, accent-ink `#ffffff`,
    accent-soft `#dcf2ef`, change `#be185d`, change-soft `#fbe2ee`, up `#b45309`, down `#1d4ed8`,
    net-bg `#ffffff`, glyph `#1e293b`, level-1 `#14b8a6`, level-2 `#99e6dc`, ring `#0d9488`,
    halo-up `#f2a541`, halo-down `#6ea8fe`, grid `#edf1f5`.
  - Midnight (dark): bg `#0b0f1a`, surface `#121829`, surface-2 `#182036`, border `#232c45`,
    border-strong `#33405f`, ink `#e7eaf6`, ink-2 `#b4bcd3`, ink-3 `#8e97b2`, accent `#9d99ff`,
    accent-ink `#12113a`, accent-soft `#25264d`, change `#ff9e57`, change-soft `#3d2a1c`, up `#ffb45c`,
    down `#6cc4ff`, net-bg `#080b14`, glyph `#c9d1e8`, level-1 `#7f7bff`, level-2 `#5ad1ff`, ring `#5ad1ff`,
    halo-up `#ff9a3c`, halo-down `#3cb4ff`, grid `#1a2236`.
- **Where they live:** the tokens override the vendored `--pkv-*` tokens in `atlas/web/src/atlas.css`, so the
  vendored panels follow. The vendored `app.css` stays an unchanged copy. Text pairs meet WCAG AA (4.5:1), checked
  by a test.
- **Theme choice:** the first visit follows `prefers-color-scheme`; the toggle that exists today persists the choice.
- **Tonal buttons** (mockup v2, family "tonal"):
  - buttons: no border, accent-soft fill, accent text, radius 10 px;
  - the primary button is filled with the accent;
  - segmented controls: a sunken track with a raised selected chip;
  - tabs: a soft pill.

### Explore the model page (`#/explore/<run_id>`)

- **Layout** (screens 01, 03, 06 of v2), five areas:
  - header: breadcrumb, title, one provenance line, buttons sbml4humans, petab.de, Share, Export;
  - network panel on the left: 540 px, open by default, folds to a 48 px rail that shows the count of changes;
  - curves in the centre: 2×2 cards for the chosen entity, chosen | changed | all;
  - knobs panel on the right: 330 px, tabs Experiments | Parameters | Changes; a button hides it to a rail;
  - transport at the bottom: play, loop, time readout, scrubber with measured-time ticks, speed, linear or log time,
    engine status.
- **Phone:** the network on top, one curve card, the knobs in a bottom sheet, the transport fixed at the bottom
  (screen 16).
- **Network styles:**
  - Cascade (default): lanes Kinases | Phosphosites | TF activity | mRNA | Protein, each node a sparkline of
    "as fitted" (solid) and "your change" (dashed), with the playhead;
  - SBGN: Activity Flow glyphs;
  - Living: the dark map.
- **What a node shows:**
  - a changed node gets a halo and a ▲ or ▼, never a number;
  - numbers appear only in the hover card (as fitted, your change, measured nearest in time) and in the curve cards.
- **URL state:** `style`, `net=open|closed`, `knobs=open|closed`, `t`, `cp=1`, `entity`, and the changes encoded as
  `x=<list>`. Copy link and Share reproduce the view exactly.

### Engine and model files

- **Published per run:** the gather step copies the run's `provenance/model/model.xml` and its `petab/v1` and
  `petab/v2` folders out of the `.pkt.zip` into `runs/<run_id>/`, under the same licence gate as the run.
- **The engine model:** the gather step writes `runs/<run_id>/engine/`:
  - `lifted.xml`: the fitted SBML with the experiment parameters added. Each default leaves the model unchanged.
  - `model.wasm` and `model.json`: compiled with sbmlsim-core's compiler in Node at build time, so the browser never
    downloads the 10 MB compiler.
  - `knobs.json`: what the page offers.
  - `parity.json`: the engine's fitted trajectories against the bundle's `tables/trajectories.parquet`.
- **Parity rule:** a run reproduces when every compared point has `|sim − stored| ≤ 100 · (atol + rtol · |stored|)`,
  with atol and rtol from the run's `config_resolved.yaml`. A run that does not reproduce gets no knobs, and the
  page says why.
- **In the browser:** sbmlsim-core 0.106.0 (MIT; engine.wasm and mathlib.wasm need wasm fixed-width SIMD). Its pool
  runs in Web Workers; each knob change is one `simulatePrepared` call over 0 … t_end. The probe on the reference
  fixture: compile 66 ms, first simulation 21 ms, then 1.6 ms each.
- **Playback:** reads frames from the stored result and never simulates per frame.

### Knobs

- **Experiments**, as PhosKinTime defines them (`docs/Documentation/experiments.md` at v0.8.0):
  - inhibit a kinase (fraction, optional window t_on … t_off);
  - knock out a kinase;
  - knock down a gene (fraction);
  - remove a TF → gene or kinase → site interaction;
  - withdraw a stimulus (pulse: t_off, tau);
  - dose response (0, 25, 50, 75, 100 % of one experiment, drawn as a fan);
  - preset D5 (every kinase inhibited to 50 %, every gene's transcription halved).
- **How an experiment becomes a model change:** each maps to values of the lifted parameters (plan, task F2). Edge
  weights and time windows are baked into the fitted SBML's assignment rules, so the build lifts them into
  parameters whose defaults reproduce the fit.
- **Parameters:** every row of the run's `tables/parameters.parquet`, grouped by layer. Each slider shows the bounds,
  the fitted value ◆, the profile band, and the status in words (at bound, not resolved, fixed). Values are clamped
  to the bounds.
- **Changes:** the list of what was changed, with reset one, reset all, and copy link. "Distance to the measured
  data" is the RSS at the measured times, as fitted and with your change, computed by the atlas with the existing
  `compute/residuals.ts` rules.

### Change points

- **The tickbox:** "Show where the dynamics change", in the curves header and the network toolbar.
- **The detector:** PhosKinTime's own. Gaussian mean changes, MBIC penalty, DUST pruning, noise floor 0.10 of the
  range, ramps merged.
- **Where it runs:**
  - in the browser, on the curves as drawn: as fitted and with your change;
  - natively (AVX2 or NEON) in `atlas-build precompute`, for the stored trajectories.
- **The marks:**
  - a short dashed rule on each curve card, labelled in its legend "change point (computed by the atlas, cpdust)";
  - a tick on each Cascade sparkline;
  - marks on the scrubber.
- **Optimisation:**
  - the per-t candidate loops of `op`, `pelt` and `dust` become lane loops over a structure-of-arrays candidate buffer
    (f64x2 on wasm, f64x4 on AVX2, f64x2 on NEON);
  - the MBIC log-length term comes from a table;
  - one batch call per page update.
  - Results equal the scalar port bit for bit: no FMA, and ties go to the lowest index.

### What goes because a vis package already does it

| atlas component | replaced by |
|---|---|
| `sections/KinoptSection`, `plots/KinoptPlot`, `plots/RemovalPlot`, `compute/additivity.ts` | kinopt-vis v0.12.0 panels (`fit-site`, `ko-site`, `act-site-detail`, `w-alpha-site`) on site and kinase pages; the full registry and its What-if on the Run page |
| `sections/TfoptSection` | tfopt-vis v0.3.0 panels (`fit/Target`, `weights/AlphaTarget`, `control/KoTarget`); the full registry and What-if on the Run page |
| `sections/RivalsSection`, `compute/params.ts` | phoskintime-vis `ui/Compare` (vendored already, unused today) for any two runs of a study |
| `sections/MissesSection`, `plots/ResidualPlot` | phoskintime-vis residual and goodness-of-fit panels on the Run page |
| `sections/ModelSection`, `plots/ModelPlot` | `plots/OverlayPlot` (measured with every run), which already shows the same lines |
| gather's `runs/kinopt_contributions.parquet`, `runs/tfopt_weights.parquet`, `runs/tfopt_contributions.parquet` | `runs/companions.parquet`, an index from atlas entity to the companion bundle and the vis selection |
| vendored but unused: `model/provenance.ts`, `ui/CommandPalette.svelte`, `ui/RunHeader.svelte` | deleted |

These stay, because no vis package does their job:
- `NetworkGraph`: the ptmweave neighbourhood;
- `MeasuredPlot`;
- `SourcePlot`, which absorbs `DerivedPlot`;
- `SimilarOverlay`, `OverlayPlot`, `RegulatorsTable`, `Table`, `AtlasPanel`.

### Speed and repeats (from the audit)

- **Hashing:**
  - each file is hashed once, on the page;
  - the service worker caches bytes without re-hashing;
  - OPFS is content-addressed by sha256 and not re-hashed on read;
  - Cache Storage is dropped as a second copy.
- **Main chunk:** it no longer pulls the AJV validators or `tables.ts`; they load with the Run page.
- **Precache:** only the atlas-core and ptmcurve variants the page validated. DuckDB loads on the SQL page only. The
  dead page-side `precacheShell` is removed.
- **Workers:** Parquet decodes in a worker.
- **Repeated work:**
  - `Companion.open` caches per file;
  - SimilarSection reads only `topk`;
  - one SIMD detection (`platform/caps.ts`);
  - Network BFS uses an adjacency map;
  - search tokens are built once.
- **UX:**
  - Table sorts, filters and virtualises past 500 rows;
  - Run tabs write the URL;
  - the panel menu closes on an outside click;
  - mobile `@media` rules;
  - SQL example queries;
  - one search UI;
  - the provenance footer appears once per page;
  - one "no similarity index" component.

### External viewers

- sbml4humans: `https://sbml4humans.de/#/report?url=<encodeURIComponent(absolute model.xml URL)>`.
- petab.de: `https://petab.de/?url=<encodeURIComponent(absolute problem.yaml URL)>`, using v2 when the run has it,
  else v1.
- Both are enabled only when the page is served over https from a host that sends
  `access-control-allow-origin: *` (GitHub Pages does). Locally they are disabled, with the reason in the tooltip.

## Left to the builder

- Component splits inside each new file.
- Exact pixel spacing beyond mockup v2.
- The order of tasks inside a part, where the interfaces allow it.
- Wording of empty states, within the rules above.
