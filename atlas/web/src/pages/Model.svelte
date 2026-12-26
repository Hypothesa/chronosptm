<script lang="ts">
  // The Model page (#/model/<run_id>): the Explorer of a run's fitted model. The header; the network band over the
  // curves, split by a splitter; the knobs panel (F6) at the right; the transport at the foot. What is shown lives in
  // the link (lib/explore/url.ts), panel sizes in this browser (panels.ts). The model is simulated in the browser
  // (lib/engine/engine.ts) when it runs here; otherwise the page says why and draws the run's stored trajectories,
  // with no knobs.
  import type { Atlas } from '../lib/data/atlas'
  import { P } from '../lib/data/atlas'
  import type { CurveRow, DerivedSource } from '../lib/data/types'
  import { ENGINE_LABEL } from '../lib/engine/engine'
  import type { ModelHandle, SimResult } from '../lib/engine/types'
  import { parseHash, router } from '../lib/route.svelte'
  import { cardCurves, cardNodes, curvesCsv, modelEntities, resolveEntity, storedResult, storedUnits, type CurveView } from '../lib/explore/cards'
  import Curves from '../lib/explore/Curves.svelte'
  import { evidenceLookup } from '../lib/explore/evidence'
  import ExploreHeader from '../lib/explore/ExploreHeader.svelte'
  import { buildGraph } from '../lib/explore/graph'
  import { engineDown, isAbort, isHandle, isResult, loadModel, simulateHeld, type ModelData } from '../lib/explore/model'
  import NetBand from '../lib/explore/NetBand.svelte'
  import { bandLimits, clampSizes, DEFAULT_SIZES, loadSizes, PANEL, saveSizes, shownPanels } from '../lib/explore/panels'
  import { decode, type Scenario } from '../lib/explore/scenario'
  import Splitter from '../lib/explore/Splitter.svelte'
  import Transport from '../lib/explore/Transport.svelte'
  import { readState, writeState, type ExploreState } from '../lib/explore/url'
  import { atlasProvenanceLines } from '../vendor/pkv/lib/export/settings'
  import { app } from '../vendor/pkv/lib/ui/state.svelte'

  let { atlas, id, params }: { atlas: Atlas; id: string; params: Record<string, string> } = $props()

  // ---------------------------------------------------------------- the link
  const parsed = $derived.by(() => {
    const dropped: string[] = []
    return { s: readState(params, dropped), dropped }
  })
  const s = $derived(parsed.s)
  // each a primitive: what depends on one is not redone when another changes
  const xText = $derived(s.x)
  const entityText = $derived(s.entity)
  const tUrl = $derived(s.t)

  /** A new view in the link: the history entry is replaced (a toggle is not a page to go back to). */
  function setState(patch: Partial<ExploreState>) {
    const q = writeState({ ...s, ...patch })
    const hash = `#/model/${encodeURIComponent(id)}${q ? `?${q}` : ''}`
    if (hash === location.hash) return
    history.replaceState(history.state, '', hash)
    router.route = parseHash(location.hash)
  }

  // ---------------------------------------------------------------- the run, its model and simulations
  const FIT: Scenario = { experiments: [], params: {} }
  const sentence = (x: string) => (/[.!?]$/.test(x.trim()) ? x.trim() : `${x.trim()}.`)
  let data = $state.raw<ModelData | null | undefined>(undefined)
  let loadError = $state<string | null>(null)
  let held: { handle: ModelHandle } | null = null
  /** why the model does not run here; null while it does (or before it is known) */
  let unavailable = $state<string | null>(null)
  let fittedSim = $state.raw<SimResult | null>(null)
  let changedSim = $state.raw<SimResult | null>(null)
  let simFailure = $state<string | null>(null)
  let simMs = $state<number | null>(null)

  function open() {
    loadModel(atlas, id)
      .then(async (d) => {
        data = d
        if (!d) return
        if (!isHandle(d.opened)) {
          unavailable = sentence(d.opened.detail)
          return
        }
        held = { handle: d.opened }
        const start = performance.now()
        try {
          const r = await simulateHeld(held, FIT)
          if (isResult(r)) {
            fittedSim = r
            simMs = performance.now() - start
          } else unavailable = sentence(`The fitted model could not be simulated here: ${r.message}`)
        } catch (e) {
          unavailable = engineDown(e, 'start').detail
        }
      })
      .catch((e) => (loadError = (e as Error).message))
  }
  open()

  const knobs = $derived(data?.knobs ?? null)
  const graph = $derived(knobs ? buildGraph(knobs) : null)
  const decoded = $derived(knobs && xText ? decode(xText, knobs) : { scenario: FIT, dropped: [] as string[] })
  const changes = $derived(decoded.scenario.experiments.length + Object.keys(decoded.scenario.params).length)
  /** opening (the model is read and its fitted curve simulated), runs, or unavailable (the stored curves only) */
  const phase = $derived<'opening' | 'runs' | 'unavailable'>(unavailable !== null ? 'unavailable' : fittedSim !== null ? 'runs' : 'opening')
  const simulates = $derived(phase === 'runs')

  // your change: a newer change aborts the older; a solver stop keeps the last curve it finished
  $effect(() => {
    const sc = decoded.scenario
    if (!simulates || !held) return
    if (changes === 0) {
      changedSim = null
      simFailure = null
      return
    }
    const ac = new AbortController()
    const start = performance.now()
    simulateHeld(held, sc, ac.signal)
      .then((r) => {
        if (ac.signal.aborted) return
        simMs = performance.now() - start
        if (isResult(r)) {
          changedSim = r
          simFailure = null
        } else simFailure = r.message
      })
      .catch((e) => {
        if (isAbort(e) || ac.signal.aborted) return
        unavailable = engineDown(e, 'run').detail
      })
    return () => ac.abort()
  })

  // ---------------------------------------------------------------- what is drawn
  const stored = $derived(data && knobs ? storedResult(data.stored, data.parity, knobs) : null)
  const units = $derived(data && knobs ? storedUnits(data.stored, data.parity, knobs) : {})
  const fitted = $derived(phase === 'runs' ? fittedSim : phase === 'unavailable' ? stored : null)
  const fittedFrom = $derived<'simulated' | 'stored'>(phase === 'unavailable' ? 'stored' : 'simulated')
  const changed = $derived(simulates ? changedSim : null)
  /** the engine's comparison tolerance; without parity.json nothing is simulated, so nothing is compared */
  const tolerance = $derived(data?.parity ?? { atol: 0, rtol: 0, factor: 0 })
  const evidence = $derived(graph && knobs ? evidenceLookup(atlas, graph, knobs) : async () => [])
  const entities = $derived(graph && knobs && data ? modelEntities(graph, knobs, data.entities) : [])
  const chosen = $derived(resolveEntity(entities, entityText))
  let view = $state<CurveView>('chosen')
  let derivedOn = $state(false)
  let ptm = $state.raw<{ rows: CurveRow[]; sources: DerivedSource[] } | null>(null)
  const nodes = $derived(graph ? cardNodes(view, chosen.entity, chosen.focus, graph, fitted, changed, tolerance) : [])
  // the derived (ptmcurve) rows of the cards' entities, read when the chip is on
  $effect(() => {
    if (!derivedOn || !graph || !knobs || !atlas.snap.has(P.curves)) {
      ptm = null
      return
    }
    const ids = [...new Set(nodes.map((n) => knobs.species.find((x) => x.sbml_id === n.sbml_id)?.entity_id).filter((e): e is string => !!e))]
    let gone = false
    Promise.all([Promise.all(ids.map((e) => atlas.curves(e).catch(() => [] as CurveRow[]))), atlas.snap.has(P.derivedSources) ? atlas.derivedSources() : { sources: [] }])
      .then(([rows, ds]) => !gone && (ptm = { rows: rows.flat(), sources: ds.sources }))
      .catch(() => !gone && (ptm = { rows: [], sources: [] }))
    return () => (gone = true)
  })
  const cards = $derived(
    data && knobs && graph && phase !== 'opening'
      ? nodes.map((n) =>
          cardCurves(n, {
            knobs, parity: data!.parity, graph, entities: data!.entities, studyKey: data!.run.study_key, measured: data!.measured,
            fitted, fittedFrom, changed, units, derived: derivedOn ? ptm : null,
          }),
        )
      : [],
  )
  const emptyCards = $derived(
    view === 'changed' ? (changes === 0 ? 'No change yet: every node is as fitted.' : changed ? 'Your change moves no node beyond the engine’s tolerance.' : 'Your change is being simulated…') : 'The model has no node to show.',
  )

  // ---------------------------------------------------------------- time
  const t0 = 0
  const t1 = $derived(knobs?.t_end ?? (fitted ? fitted.times[fitted.times.length - 1] : 0))
  /** the playhead: the link's time, else the end of the run; the transport moves it */
  let t = $derived(tUrl === null ? t1 : Math.min(Math.max(tUrl, t0), t1))
  const commitT = (v: number) => setState({ t: v === t1 && tUrl === null ? null : +v.toPrecision(6) })
  const timeUnit = $derived(knobs?.time_unit ?? null)

  // ---------------------------------------------------------------- panels
  const stored0 = loadSizes()
  let band = $state(stored0.bandHeight)
  let knobsW = $state(clampSizes(stored0, { height: Infinity }).knobsWidth)
  /** the height the band, its splitter and the curves share */
  let colH = $state(0)
  const SPLIT = 6
  const limits = $derived(bandLimits(colH - SPLIT))
  $effect(() => {
    if (colH > 0) band = clampSizes({ bandHeight: band, knobsWidth: knobsW }, { height: colH - SPLIT }).bandHeight
  })
  const keepSizes = () => saveSizes({ bandHeight: band, knobsWidth: knobsW })
  const togglePanel = (which: 'net' | 'plots') => setState(shownPanels({ net: s.net, plots: s.plots }, which, s[which] === 'open' ? 'closed' : 'open'))

  // ---------------------------------------------------------------- share and export
  const absolute = (path: string) => new URL(atlas.snap.url(path), document.baseURI).href
  function share() {
    const link = location.href
    if (!navigator.clipboard) {
      app.toast = `The link of this view: ${link}`
      return
    }
    navigator.clipboard.writeText(link).then(
      () => (app.toast = 'The link of this view is copied.'),
      () => (app.toast = `The link could not be copied: ${link}`),
    )
  }
  async function exportCsv() {
    if (!data || !knobs) return
    const engine = data.run.engine
    const files = [P.runs, P.trajectories, P.measurements, P.entities, ...(engine ? [`${engine}/knobs.json`, `${engine}/parity.json`, ...(simulates ? [`${engine}/model.wasm`, `${engine}/model.json`] : [])] : []), ...(derivedOn ? [P.curves, P.derivedSources] : [])]
    const kinds = ['measured', fittedFrom === 'simulated' ? `model, ${ENGINE_LABEL}` : 'model (stored trajectories)', ...(changed ? [`your change, ${ENGINE_LABEL}`] : []), ...(cards.some((c) => c.note) ? ['computed by the atlas (log2 of the model’s fold change)'] : []), ...(cards.some((c) => c.derived) ? ['derived (ptmcurve)'] : [])]
    const prov = await atlas.provenance(kinds, [data.run.study_key], files.filter((f) => atlas.snap.has(f)), [atlas.licenceLine('run', id)])
    const who = chosen.entity ? chosen.entity.name : id
    const text = curvesCsv(cards, { timeUnit: timeUnit ?? 'time unit not stated', header: [`chronosptm atlas export: curves of ${view === 'chosen' ? who : `${view} nodes`}, model ${id}`, ...atlasProvenanceLines(prov)] })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
    a.download = `${id}-${chosen.entity?.key ?? 'model'}-curves.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const notices = $derived([...parsed.dropped, ...decoded.dropped.map((d) => `x: ${d}`), ...(chosen.notice ? [chosen.notice] : [])])
  const status = $derived(phase === 'runs' ? `${ENGINE_LABEL}${simMs === null ? '' : ` · ${Math.round(simMs)} ms`}` : phase === 'unavailable' ? 'stored curves only' : 'opening the model…')
  const waiting = $derived(phase === 'opening' ? 'Opening the model and simulating its fitted curve…' : 'The run stores no trajectory the band can draw.')
</script>

{#if loadError}
  <div class="alert" role="alert" data-testid="failed">{loadError}</div>
{:else if data === undefined}
  <p class="muted pad" role="status">Reading the run…</p>
{:else if data === null}
  <div class="pad">
    <h1>Model not found</h1>
    <p>The snapshot has no run <code>{id}</code>.</p>
  </div>
{:else}
  <div class="explore" style:grid-template-columns="minmax(0, 1fr) auto {s.knobs === 'open' ? knobsW : PANEL.rail}px">
    <div class="hd">
      <ExploreHeader run={data.run} siblings={data.siblings} {absolute} onshare={share} onexport={exportCsv} canExport={cards.length > 0} />
      {#if unavailable}<p class="note warn" role="status" data-testid="unavailable">{unavailable}</p>{/if}
      {#if simFailure}<p class="note warn" role="status" data-testid="sim-failure">{sentence(simFailure)} {changed ? 'The dashed curve is your last change the solver finished.' : 'No curve of your change is drawn.'}</p>{/if}
      {#if notices.length}<p class="note" role="status" data-testid="notice">Left out of the link: {notices.join('; ')}.</p>{/if}
    </div>
    <div class="col" bind:clientHeight={colH}>
      <NetBand
        open={s.net === 'open'} height={Math.min(Math.max(band, limits.min), limits.max)} fill={s.plots === 'closed'} style={s.style} {changes}
        {graph} {fitted} {fittedFrom} {changed} {t} {tolerance} {evidence} {timeUnit} {waiting}
        ontoggle={() => togglePanel('net')} onstyle={(style) => setState({ style })}
      />
      {#if s.net === 'open' && s.plots === 'open'}
        <Splitter orientation="horizontal" bind:value={band} min={limits.min} max={limits.max} initial={DEFAULT_SIZES.bandHeight} label="Network band height" testid="split-band" controls="explore-band" oncommit={keepSizes} />
      {/if}
      <Curves
        open={s.plots === 'open'} ontoggle={() => togglePanel('plots')} {entities} entity={chosen.entity} onentity={(entity) => setState({ entity })}
        {view} onview={(v) => (view = v)} {cards} empty={phase === 'opening' ? waiting : emptyCards} {t} {t0} {t1} {timeUnit} ptm={derivedOn} onptm={(on) => (derivedOn = on)} {phase}
      />
    </div>
    {#if s.knobs === 'open'}
      <div class="split">
        <Splitter orientation="vertical" bind:value={knobsW} min={PANEL.knobsMin} max={PANEL.knobsMax} initial={DEFAULT_SIZES.knobsWidth} label="Knobs panel width" invert testid="split-knobs" controls="explore-knobs" oncommit={keepSizes} />
      </div>
    {/if}
    <aside class="knobs" class:rail={s.knobs === 'closed'} data-testid="knobs" id="explore-knobs" aria-label="Knobs">
      {#if s.knobs === 'closed'}
        <button type="button" class="ghost fold" aria-expanded="false" aria-controls="explore-knobs" aria-label="Show the knobs" title="Show the knobs" data-testid="knobs-toggle" onclick={() => setState({ knobs: 'open' })}>«</button>
        <span class="vertical">Knobs</span>
      {:else}
        <div class="knobs-head">
          {#if phase !== 'unavailable'}
            <div class="tabs" role="tablist" aria-label="Knobs">
              <button type="button" role="tab" class="on" aria-selected="true">Experiments</button>
              <button type="button" role="tab" aria-selected="false" disabled>Parameters</button>
              <button type="button" role="tab" aria-selected="false" disabled>Changes{#if changes}<span class="badge">{changes}</span>{/if}</button>
            </div>
          {:else}
            <b>Knobs</b>
          {/if}
          <button type="button" class="ghost fold" aria-expanded="true" aria-controls="explore-knobs" aria-label="Hide the knobs" title="Hide the knobs" data-testid="knobs-toggle" onclick={() => setState({ knobs: 'closed' })}>»</button>
        </div>
        <div class="knobs-body" data-scroll-panel>
          {#if phase !== 'unavailable'}
            <!-- F6: the experiments, parameters and changes -->
            <div class="muted" role="tabpanel" aria-label="Experiments">{changes === 0 ? 'No change: the model as fitted.' : `${changes} change${changes === 1 ? '' : 's'} from the link.`} Changing the model here is not available yet.</div>
          {:else}
            <p class="muted">No knobs: the model does not run in this browser, so nothing can be changed. The curves are the run’s stored trajectories.</p>
          {/if}
        </div>
      {/if}
    </aside>
    <div class="tr">
      <Transport bind:t {t0} {t1} {timeUnit} {status} oncommit={commitT} />
    </div>
  </div>
{/if}

<style>
  .pad { padding: var(--pkv-space-4) var(--pkv-space-5); }
  .explore { flex: 1; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; grid-template-areas: 'hd hd hd' 'col split knobs' 'tr tr tr'; background: var(--atlas-bg); }
  .hd { grid-area: hd; }
  .note { margin: 0; padding: 6px 16px; font-size: var(--pkv-text-sm); background: var(--atlas-surface-2); border-bottom: 1px solid var(--atlas-border); color: var(--atlas-ink-2); }
  .note.warn { background: var(--atlas-change-soft); color: var(--atlas-ink); }
  .col { grid-area: col; display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .knobs { grid-area: knobs; display: flex; flex-direction: column; min-height: 0; background: var(--atlas-surface); border-left: 1px solid var(--atlas-border); }
  .knobs.rail { align-items: center; padding-top: 6px; gap: 10px; }
  .knobs-head { display: flex; align-items: center; gap: 6px; padding: 8px 8px 6px 10px; border-bottom: 1px solid var(--atlas-border); }
  .knobs-head .tabs { flex: 1; display: flex; flex-wrap: nowrap; gap: 2px; min-width: 0; }
  .knobs-head .tabs > button { padding: 6px 9px; white-space: nowrap; }
  .badge { margin-left: 5px; padding: 0 6px; border-radius: 999px; background: var(--atlas-change); color: var(--atlas-surface); font-size: 0.7rem; font-weight: 700; }
  .fold { margin-left: auto; padding: 2px 8px; font-size: 1rem; }
  .vertical { writing-mode: vertical-rl; color: var(--atlas-ink-2); font-weight: 700; font-size: var(--pkv-text-sm); }
  .knobs-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px; font-size: var(--pkv-text-sm); }
  .tr { grid-area: tr; }
  .split { grid-area: split; display: flex; }
</style>
