<script lang="ts">
  // The Model page (#/model/<run_id>): the Explorer of a run's fitted model. The header; the network band over the
  // curves, split by a splitter; the knobs panel at the right (Experiments, Parameters and Changes in one row layout);
  // the transport at the foot. What is shown lives in the link (lib/explore/url.ts), panel sizes in this browser
  // (panels.ts). The model is simulated in the browser (lib/engine/engine.ts) when it runs here; otherwise the page
  // says why and draws the run's stored trajectories, with no knobs. While a slider is dragged, the scenario is kept
  // here and simulated at each move; it is written to the link when the slider is let go. Zen mode (zen=1, H2:
  // lib/zen/Zen.svelte) shows livegraph's orbital network in place of the band, the curves and the transport, with the
  // same knobs panel; leaving it restores the view as it was (the rest of the link is kept as it is).
  import { enterZen } from '../lib/ui/zenEnter'
  import { flushSync, untrack } from 'svelte'
  import type { Atlas } from '../lib/data/atlas'
  import { P } from '../lib/data/atlas'
  import type { CurveRow, DerivedSource, RunEntry } from '../lib/data/types'
  import type { Knobs, ModelHandle, SimResult } from '../lib/engine/types'
  import { parseHash, router } from '../lib/route.svelte'
  import { cardCurves, cardNodes, csvSources, curvesCsv, ENTITY_KIND, modelEntities, nearestMeasured, nodeMeasured, resolveEntity, scaledCurves, solverAtol, storedResult, storedUnits, type CardContext, type CurveView } from '../lib/explore/cards'
  import { cardsDrawMarks, changePoints, scrubberMarks, storedChangepoints, type Mark, type StoredChangepoints } from '../lib/explore/changes'
  import { spanAsync } from '../vendor/pkv/lib/perf/spans'
  import Curves from '../lib/explore/Curves.svelte'
  import { distance, entityDistance, simulatedRows, type Distances } from '../lib/explore/distance'
  import { entityIds, evidenceLookup } from '../lib/explore/evidence'
  import ExploreHeader from '../lib/explore/ExploreHeader.svelte'
  import ModelCard from '../lib/explore/ModelCard.svelte'
  import { opensWords } from '../lib/explore/opens'
  import DataSources from '../lib/ui/DataSources.svelte'
  import { buildGraph } from '../lib/explore/graph'
  import { engineDown, isAbort, isHandle, isResult, loadModel, simulateHeld, type ModelData } from '../lib/explore/model'
  import { changeItems, doseOf, doseRowWords, doseRunKey, doseRuns } from '../lib/explore/knobrows'
  import KnobsChanges from '../lib/explore/KnobsChanges.svelte'
  import KnobsExperiments from '../lib/explore/KnobsExperiments.svelte'
  import KnobsParameters from '../lib/explore/KnobsParameters.svelte'
  import NetBand from '../lib/explore/NetBand.svelte'
  import { bandLimits, clampSizes, DEFAULT_SIZES, loadSizes, PANEL, saveSizes, shownPanels } from '../lib/explore/panels'
  import { SCALES } from '../lib/explore/scale'
  import { decode, encode, type Scenario } from '../lib/explore/scenario'
  import Splitter from '../lib/explore/Splitter.svelte'
  import { engineStatus, firstPositive, measuredTimesOf } from '../lib/explore/transport'
  import Transport from '../lib/explore/Transport.svelte'
  import { leaveChange, readState, shareState, withDelta, writeState, type ExploreState, type MatchSource } from '../lib/explore/url'
  import { atlasProvenanceLines } from '../vendor/pkv/lib/export/settings'
  import { app } from '../vendor/pkv/lib/ui/state.svelte'
  import { keepTopBar } from '../lib/state.svelte'
  import { CAN_DETACH, Detach, SOLO, SOLO_WORDS, type DetachMsg, type Solo } from '../lib/explore/detach.svelte'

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
  /** the scale of every curve drawn (scale.ts): fold change, or log2 fold change */
  const scale = $derived(s.scale)
  /** Zen mode: no cards, band or change points are made while it is on (none is shown) */
  const zen = $derived(s.zen)

  /** A new view in the link: the history entry is replaced (a toggle is not a page to go back to). `dosed`: whether
   *  the change written has a dose response (Δ is dropped without one); unknown until the run's knobs are read. */
  function setState(patch: Partial<ExploreState>, dosed: boolean | null = null) {
    const next = { ...s, ...patch }
    const q = writeState(dosed === null ? next : withDelta(next, dosed))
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
  /** the scenario (its share-link text) whose simulation changedSim is */
  let changedKey = $state('')
  /** the dose response's simulations, one per dose, and what they are of: the row and its window (knobrows.ts
   *  doseRunKey), never the rest of your change */
  let doseSims = $state.raw<{ of: string; list: { fraction: number; result: SimResult }[] } | null>(null)
  let simFailure = $state<string | null>(null)
  let simMs = $state<number | null>(null)
  /** the results already timed: the engine answers a change it has simulated from its cache, which is no simulation,
   *  so the status keeps the last simulation's time */
  const timed = new WeakSet<SimResult>()
  function time(r: SimResult, start: number) {
    if (timed.has(r)) return
    timed.add(r)
    simMs = performance.now() - start
  }

  /** aborted when the page goes (another model, another page): nothing its load or its fitted simulation brings after
   *  that is written, the fitted simulation is aborted (simulateHeld passes the signal to the engine), and the model is
   *  no longer held. The load itself is not stopped: loadModel and openSafely take no signal, so the files' reads and
   *  the model's fetch and compile run to their end, and what they bring is dropped */
  const life = new AbortController()
  function open() {
    const { signal } = life
    loadModel(atlas, id)
      .then(async (d) => {
        if (signal.aborted) return
        data = d
        if (!d) return
        if (!isHandle(d.opened)) {
          unavailable = sentence(d.opened.detail)
          return
        }
        held = { handle: d.opened }
        const start = performance.now()
        try {
          const r = await simulateHeld(held, FIT, signal)
          if (signal.aborted) return
          if (isResult(r)) {
            fittedSim = r
            time(r, start)
          } else unavailable = sentence(`The fitted model could not be simulated here: ${r.message}`)
        } catch (e) {
          if (signal.aborted) return
          unavailable = engineDown(e, 'start').detail
        }
      })
      .catch((e) => {
        if (!signal.aborted) loadError = (e as Error).message
      })
  }
  open()
  $effect(() => () => {
    life.abort()
    held = null
  })

  const knobs = $derived(data?.knobs ?? null)
  const graph = $derived(knobs ? buildGraph(knobs) : null)
  const decoded = $derived(knobs && xText ? decode(xText, knobs) : { scenario: FIT, dropped: [] as string[] })
  /** the scenario of a slider being dragged, until it is let go and written to the link */
  let draft = $state.raw<Scenario | null>(null)
  const scenario = $derived(draft ?? decoded.scenario)
  const key = $derived(encode(scenario))
  const changes = $derived(scenario.experiments.length + Object.keys(scenario.params).length)
  /** the Δ view of the dose response: only while one is on */
  const delta = $derived(s.dd && !!doseOf(scenario))
  // a link with Δ but no dose response in its change (known once the change is decoded): Δ leaves the link
  $effect(() => {
    if (s.dd && knobs && draft === null && !doseOf(decoded.scenario)) untrack(() => setState({}, false))
  })
  function onscenario(next: Scenario, commit: boolean) {
    draft = next
    if (!commit) return
    setState({ x: next.experiments.length || Object.keys(next.params).length ? encode(next) : null }, doseOf(next) !== null)
    draft = null
  }
  /** opening (the model is read and its fitted curve simulated), runs, or unavailable (the stored curves only) */
  const phase = $derived<'opening' | 'runs' | 'unavailable'>(unavailable !== null ? 'unavailable' : fittedSim !== null ? 'runs' : 'opening')
  const simulates = $derived(phase === 'runs')

  // your change, then its dose response: a newer change aborts the older (its result is never drawn); a solver stop
  // keeps the last curve it finished. Zen draws no dose response, so in Zen none is simulated; leaving it, your change
  // is the engine's from its cache and the dose response is simulated then
  $effect(() => {
    const k = key, inZen = zen
    if (!simulates || !held) return
    const sc = untrack(() => scenario)
    const kn = untrack(() => knobs)!
    if (k === encode(FIT)) {
      changedSim = null
      changedKey = ''
      doseSims = null
      simFailure = null
      return
    }
    const ac = new AbortController()
    const h = held
    const start = performance.now()
    // the last change's failure is not this one's: its line goes while this one is simulated
    simFailure = null
    ;(async () => {
      const r = await simulateHeld(h, sc, ac.signal)
      if (ac.signal.aborted) return
      if (!isResult(r)) {
        simFailure = r.message
        return
      }
      time(r, start)
      changedSim = r
      changedKey = k
      simFailure = null
      const dose = doseOf(sc)
      if (!dose) {
        doseSims = null
        return
      }
      if (inZen) return
      // that row alone on the model as fitted at 25, 50, 75 and 100 % (0 % is the model as fitted: not simulated, not
      // drawn); one after another (a newer simulation of a run replaces the older). They depend on the row and its
      // window only: a change elsewhere, or of the row's own dose, keeps them
      const of = doseRunKey(dose)
      if (untrack(() => doseSims)?.of === of) return
      const out: { fraction: number; result: SimResult }[] = []
      for (const { fraction, scenario: d } of doseRuns(dose, kn)) {
        const x = await simulateHeld(h, d, ac.signal)
        if (ac.signal.aborted) return
        if (!isResult(x)) {
          simFailure = `The dose response at ${Math.round(fraction * 100)} % could not be simulated: ${x.message}`
          doseSims = null
          return
        }
        out.push({ fraction, result: x })
      }
      doseSims = { of, list: out }
    })().catch((e) => {
      // this page's own abort (a newer change replaced it): nothing to say
      if (ac.signal.aborted) return
      // an abort the page did not ask for: the engine stopped it. Said, never left as "being simulated…" (a model the
      // engine closed is opened again by simulateHeld, and is no abort)
      if (isAbort(e)) {
        simFailure = `The engine stopped the simulation of your change (${String((e as Error).message ?? '').trim() || 'no reason was given'}); a new change simulates again`
        return
      }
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
  /** the dose lines of the row whose dose response is on (never another row's, while its own are simulated) */
  const doses = $derived.by(() => {
    const d = simulates ? doseOf(scenario) : null
    return d && doseSims && doseSims.of === doseRunKey(d) ? doseSims.list : null
  })
  /** the dose response's row in words, which names its lines ("K10001 inhibited, dose 25 %") */
  const doseRow = $derived.by(() => {
    const d = doseOf(scenario)
    return d && knobs ? doseRowWords(d, knobs, nameOf) : null
  })
  /** the engine's comparison tolerance; without parity.json nothing is simulated, so nothing is compared */
  const tolerance = $derived(data?.parity ?? { atol: 0, rtol: 0, factor: 0 })
  const evidence = $derived(graph && knobs ? evidenceLookup(atlas, graph, knobs) : async () => [])
  const entities = $derived(graph && knobs && data ? modelEntities(graph, knobs, data.entities) : [])
  const chosen = $derived(resolveEntity(entities, entityText))
  /** whose cards (the link's view) and the derived (ptmcurve) chip: in the link, so a shared link shows them */
  const view = $derived<CurveView>(s.view)
  const derivedOn = $derived(s.derived)
  let ptm = $state.raw<{ rows: CurveRow[]; sources: DerivedSource[] } | null>(null)
  /** what the network's pick shows in the curves (a node, or an edge's two ends), over the view until it is cleared;
   *  this page's alone (not in the link): clearing it gives back the cards there were */
  let picked = $state.raw<readonly string[] | null>(null)
  /** Design A: the entity the network's pick is of, where it is one (a node, or an edge whose two ends are of one) */
  const pickedEntity = $derived.by(() => {
    const keys = picked ?? []
    const of = keys.length ? entities.filter((e) => keys.some((k) => e.nodes.includes(k))) : []
    return of.length === 1 ? of[0] : null
  })
  /** the knobs' selected entity: the pick's, else the chosen entity (none for a pick of several); its own experiments
   *  first in the Experiments tab */
  const knobFocus = $derived.by(() => {
    const e = pickedEntity ?? (picked?.length ? null : chosen.entity)
    if (!e) return null
    const where = pickedEntity ? 'picked in the network' : e.accession ? `accession ${e.accession}` : 'no accession'
    return { id: e.id, kind: e.kind, name: e.name, line: `${where} · what you can change here` }
  })
  const pickedNodes = $derived(graph && picked ? picked.map((k) => graph!.nodes.find((n) => n.key === k)).filter((n): n is NonNullable<typeof n> => !!n) : null)
  const pickedWords = $derived(pickedNodes?.length ? pickedNodes.map((n) => n.label ?? n.id).join(' → ') : null)
  /** a second pick of the same thing clears it */
  function pick(keys: readonly string[]) {
    picked = picked && picked.length === keys.length && picked.every((k, i) => k === keys[i]) ? null : keys
    if (picked && s.plots !== 'open') setState({ plots: 'open' })
  }
  const nodes = $derived(graph && !zen ? (pickedNodes?.length ? pickedNodes : cardNodes(view, chosen.entity, chosen.focus, graph, fitted, changed, tolerance)) : [])
  /** the band's selection: the pick, else the chosen entity's nodes (none in Changed and All) */
  const selectedNodes = $derived(new Set((pickedNodes?.length ? pickedNodes : view === 'chosen' ? nodes : []).map((n) => n.key)))
  /** the kinases your change knocks out, as node keys */
  const knockedNodes = $derived(new Set(scenario.experiments.flatMap((e) => (e.kind === 'knockout' ? [`kinase:${e.kinase}`] : []))))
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
    data && knobs && graph && phase !== 'opening' && !zen
      ? nodes.map((n) =>
          cardCurves(n, {
            knobs, parity: data!.parity, graph, entities: data!.entities, studyKey: data!.run.study_key, measured: data!.measured,
            fitted, fittedFrom, changed, scale, doses, doseRow, delta, tol: data!.parity, units, derived: derivedOn ? ptm : null,
          }),
        )
      : [],
  )
  /** the band's hover card's measured values nearest in time: each node's as its card draws them (the same rows, scale
   *  and words), read once per node and scale */
  const measuredAt = $derived.by(() => {
    if (!data || !knobs || !graph || phase === 'opening') return undefined
    const g = graph
    const ctx: CardContext = { knobs, parity: data.parity, graph: g, entities: data.entities, studyKey: data.run.study_key, measured: data.measured, fitted: null, fittedFrom, changed: null, scale, units }
    const byNode = new Map<string, ReturnType<typeof nodeMeasured>>()
    return (key: string, at: number) => {
      let m = byNode.get(key)
      if (!m) {
        const n = g.nodes.find((x) => x.key === key)
        if (!n) return null
        byNode.set(key, (m = nodeMeasured(n, ctx)))
      }
      return nearestMeasured(m, at)
    }
  })
  /** the band's curves on the page's scale: once per result, never per frame */
  const scaled = $derived(fitted && knobs && data && !zen ? scaledCurves(fitted, changed, { knobs, parity: data.parity, units, fittedFrom, scale }) : null)
  // ---------------------------------------------------------------- where the dynamics change (changes.ts)
  const cp = $derived(s.cp)
  /** engine/changepoints.json of the run's engine, read where the model does not run here (changes.ts) */
  let storedCp = $state.raw<{ engine: string; file: StoredChangepoints | null; why: string | null } | null>(null)
  $effect(() => {
    const engine = data?.run.engine ?? null
    // a read that failed is tried again when the marks are next asked for
    if (!cp) return void (untrack(() => storedCp)?.why && (storedCp = null))
    if (phase !== 'unavailable' || !engine || storedCp?.engine === engine) return
    storedChangepoints(atlas, engine).then((r) => (storedCp = { engine, ...r }))
  })
  let marks = $state.raw<Map<string, Mark[]> | null>(null)
  let cpWhy = $state<string | null>(null)
  /** the band's Cascade is shown: a primitive, so a new link (each move of the playhead) does not search again */
  const bandCascade = $derived(s.net === 'open' && s.style === 'cascade')
  // on each result (never per frame); the band's other nodes too while its Cascade is shown
  $effect(() => {
    const on = cp, cs = cards, f = fitted, c = changed, unav = phase === 'unavailable', engine = data?.run.engine ?? null
    const st = !engine ? null : storedCp && storedCp.engine === engine ? storedCp.file : undefined
    const failed = storedCp?.why ?? null
    const band = bandCascade && graph ? graph.nodes : []
    if (!on || zen || phase === 'opening' || (unav && st === undefined)) {
      marks = null
      cpWhy = null
      return
    }
    let gone = false
    // a span of the page's opt-in timing (vendor/pkv/lib/perf/spans.ts): how often they are searched for can be counted
    spanAsync('changepoints', 'change points of the cards and the band', () => changePoints(cs, unav, { fitted: f, changed: c, stored: st, nodes: band }))
      .then((m) => !gone && ((marks = m), (cpWhy = unav && !st ? (failed ?? 'The snapshot stores no change points of this model (engine/changepoints.json), so only the measured values have them.') : null)))
      .catch((e) => !gone && ((marks = null), (cpWhy = `The change points could not be found in this browser: ${(e as Error).message}`)))
    return () => (gone = true)
  })
  /** the derived (ptmcurve) sources whose curve a card draws (not in the Δ view), for Data sources */
  const derivedShown = $derived(ptm?.sources.filter((x) => cards.some((c) => !c.deltas && c.derivedSource === x.key)) ?? [])
  const emptyCards = $derived(
    view === 'changed'
      ? changes === 0
        ? 'No change yet: every node is as fitted.'
        : changed
          ? 'Your change moves no node beyond the engine’s tolerance.'
          : simFailure
            ? 'Your change could not be simulated: the note above says why.'
            : 'Your change is being simulated…'
      : 'The model has no node to show.',
  )

  // ---------------------------------------------------------------- the distance to the measured data
  let fittedDist = $state.raw<Distances | null>(null)
  let changedDist = $state.raw<Distances | null>(null)
  let distWhy = $state<string | null>(null)
  const distRun = $derived(data ? { runId: data.run.run_id, studyKey: data.run.study_key, baselines: data.baselines } : null)
  // as fitted: the simulation in the place of the stored fit where the model runs here, else the stored fit itself
  $effect(() => {
    const d = data, run = distRun, sim = fittedSim
    if (!d || !run || phase === 'opening') return
    // the solver's floor as the cards take it: parity.json's setting, else knobs.json's
    const rows = phase === 'runs' && sim && d.parity ? simulatedRows(sim, d.stored, d.parity, solverAtol(d.parity, d.knobs)) : d.stored
    let gone = false
    distance(d.measured, rows, run)
      .then((x) => !gone && ((fittedDist = x), (distWhy = null)))
      .catch((e) => !gone && ((fittedDist = null), (distWhy = `The distance could not be computed in this browser: ${(e as Error).message}`)))
    return () => (gone = true)
  })
  $effect(() => {
    const d = data, run = distRun, sim = changed
    if (!d || !run || !sim || !d.parity) {
      changedDist = null
      return
    }
    let gone = false
    distance(d.measured, simulatedRows(sim, d.stored, d.parity, solverAtol(d.parity, d.knobs)), run)
      .then((x) => !gone && (changedDist = x))
      .catch(() => !gone && (changedDist = null))
    return () => (gone = true)
  })
  const chipOf = (card: { entityId: string | null; entityKind: string | null }) => {
    const f = entityDistance(fittedDist, card.entityId, card.entityKind)
    return f ? { fitted: f, changed: entityDistance(changedDist, card.entityId, card.entityKind) } : null
  }
  /** a gene's or kinase's name in words: the export's gene name, else knobs.json's label, else the id */
  const nameOf = (id: string) => entities.find((e) => e.id === id)?.name ?? id
  const entityName = (entityId: string, kind: string) => {
    const e = entities.find((x) => x.key === entityId || entityId in x.aliases)
    const node = e?.aliases[entityId]
    const what = kind === 'ptm_site' ? (knobs?.sites.find((x) => `site:${x.id}` === node)?.label ?? entityId) : kind === 'transcript' ? 'mRNA' : kind
    return e ? `${e.name} ${what}` : entityId
  }

  // ---------------------------------------------------------------- the knobs
  let tab = $state<'experiments' | 'parameters' | 'changes'>('experiments')
  const TABS = [['experiments', 'Experiments'], ['parameters', 'Parameters'], ['changes', 'Changes']] as const
  /** the tabs' keys: arrows move between them, Home and End to the first and the last */
  function tabKeys(e: KeyboardEvent) {
    const i = TABS.findIndex(([v]) => v === tab)
    const j = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
    if (j < 0) return
    e.preventDefault()
    tab = TABS[j][0]
    document.getElementById(`knobs-tab-${tab}`)?.focus()
  }
  /** every knob disabled while the model opens */
  const knobsBusy = $derived(phase === 'opening' ? 'opening the model…' : null)

  // ---------------------------------------------------------------- time
  const t0 = 0
  const t1 = $derived(knobs?.t_end ?? (fitted ? fitted.times[fitted.times.length - 1] : 0))
  /** the playhead: the link's time, else the end of the run; the transport moves it */
  let t = $derived(tUrl === null ? t1 : Math.min(Math.max(tUrl, t0), t1))
  const commitT = (v: number) => setState({ t: v === t1 ? null : +v.toPrecision(6) })

  // ---------------------------------------------------------------- panels in their own windows (detach.svelte.ts)
  /** true while this window takes what another window told it: what follows from that is not sent back. With three
   *  windows an echo never ended (each told the others again), and a playhead told back pulled the window that had
   *  moved on to where it was: the windows' playheads and panels shook */
  let told = false
  function ondetachmsg(m: DetachMsg) {
    if (m.type === 'hash' || m.type === 't' || m.type === 'picked') {
      told = true
      try {
        take(m)
        flushSync()
      } finally {
        told = false
      }
    } else take(m)
  }
  function take(m: DetachMsg) {
    if (m.type === 'hash') {
      // another window of this Explorer shows another view of this model: this one takes it
      if (m.hash !== location.hash && m.hash.startsWith(`#/model/${encodeURIComponent(id)}`)) {
        history.replaceState(history.state, '', m.hash)
        router.route = parseHash(location.hash)
      }
    } else if (m.type === 't') {
      if (t !== m.t) t = m.t
    } else if (m.type === 'picked') {
      picked = m.keys
    } else if (m.type === 'hello' && !SOLO) {
      detach.detached[m.panel] = true
      detach.post({ type: 'hash', hash: location.hash })
      detach.post({ type: 't', t })
      detach.post({ type: 'picked', keys: picked })
    }
  }
  const detach = new Detach(ondetachmsg)
  $effect(() => () => detach.destroy())
  /** another window shares this view: this one says what it shows */
  const paired = $derived(SOLO !== null || detach.detached.net || detach.detached.curves || detach.detached.knobs)
  // A panel's window says nothing of its own as it opens: the Explorer tells it the link, the playhead and the pick
  // (on its hello). Before its model is read its time range is empty and its pick none, and those, sent, threw the
  // Explorer's playhead to 0 and cleared its pick. The playhead it never sends: it has no time bar, and its t moves
  // only as told or as its model loads.
  const opening = { hash: SOLO !== null, picked: SOLO !== null }
  $effect(() => {
    void params
    if (opening.hash) { opening.hash = false; return }
    if (paired && !told) detach.post({ type: 'hash', hash: location.hash })
  })
  $effect(() => {
    const v = t
    if (paired && !told && !SOLO) detach.post({ type: 't', t: v })
  })
  $effect(() => {
    const keys = picked
    if (opening.picked) { opening.picked = false; return }
    if (paired && !told) detach.post({ type: 'picked', keys })
  })
  /** a panel to its own window; where the browser refuses a window, said */
  function detachPanel(panel: Solo) {
    if (!detach.open(panel, location.hash)) app.toast = `This browser did not open a window for ${SOLO_WORDS[panel]}: allow pop-ups for this site to detach a panel.`
  }
  const timeUnit = $derived(knobs?.time_unit ?? null)
  const measuredTimes = $derived(measuredTimesOf(knobs, data?.measured ?? [], t0, t1))
  const logUnit = $derived(firstPositive(measuredTimes, fitted?.times ?? null))
  /** the scrubber's marks: the cards' change points, not in the Δ view (whose cards draw none) */
  const scrubCps = $derived(cp && marks && !delta ? scrubberMarks(cards, marks, t0, t1) : [])

  // ---------------------------------------------------------------- panels
  const stored0 = loadSizes()
  let band = $state(stored0.bandHeight)
  let knobsW = $state(clampSizes(stored0, { height: Infinity }).knobsWidth)
  /** the height the band, its splitter and the curves share */
  let colH = $state(0)
  const SPLIT = 6
  const limits = $derived(bandLimits(colH - SPLIT))
  // `band` is the height the user chose and the one kept; what is shown is it within the window's limits, so a small
  // window never writes its clamp over the choice
  const bandShown = $derived(colH > 0 ? clampSizes({ bandHeight: band, knobsWidth: knobsW }, { height: colH - SPLIT }).bandHeight : band)
  const keepSizes = () => saveSizes({ bandHeight: band, knobsWidth: knobsW })
  const togglePanel = (which: 'net' | 'plots') => setState(shownPanels({ net: s.net, plots: s.plots }, which, s[which] === 'open' ? 'closed' : 'open'))

  // ---------------------------------------------------------------- the study's other models, the Model card, Data sources
  /** the entity another model opens at: the one asked for in the link (a site's id stays one), else the one shown */
  const keepEntity = $derived(chosen.notice || entityText === null ? (chosen.entity?.key ?? null) : entityText)
  /** another model's link: this view, at this entity, without your change (it is made on this model's knobs) */
  function linkOf(runId: string): string {
    const q = writeState(leaveChange({ ...s, entity: keepEntity }))
    return `#/model/${encodeURIComponent(runId)}${q ? `?${q}` : ''}`
  }
  /** a similar curve's model (Similar: top k): its Explorer at its entity; this model's keeps your change, another's
   *  starts from as fitted (a change is made on one model's knobs) */
  function linkTo(runId: string, entity: string): string {
    const q = writeState(runId === id ? { ...s, entity } : leaveChange({ ...s, entity }))
    return `#/model/${encodeURIComponent(runId)}${q ? `?${q}` : ''}`
  }
  // ---------------------------------------------------------------- Similar: top k (the curves' SimilarTopK.svelte)
  /** the band's nodes with their entity of the export, to find the nodes of the matches */
  const bandEntities = $derived.by(() => {
    if (!graph || !knobs) return []
    const ids = entityIds(graph, knobs)
    return graph.nodes.map((n) => ({ key: n.key, entityId: ids.get(n.key) ?? null, entityKind: ENTITY_KIND[n.kind] ?? null }))
  })
  /** the nodes Similar: top k keeps bright (the cards' and their matches' of this model); null: it is off */
  let simBright = $state.raw<ReadonlySet<string> | null>(null)
  /** the sources of the similar curves drawn, for Data sources */
  let simSources = $state.raw<MatchSource[]>([])
  /** the page's own study and run first, then those of the similar curves, as matchSources orders them */
  const listed = (scope: MatchSource['scope'], own: string) => [own, ...simSources.filter((x) => x.scope === scope && x.key !== own).map((x) => x.key)]
  const simDim = $derived(simBright && graph ? new Set(graph.nodes.map((n) => n.key).filter((k) => !simBright!.has(k))) : undefined)
  const simDimWords = $derived(s.sim && simBright ? `similar, top ${s.sim.k}: the cards’ nodes and this model’s nodes of their matches stay bright; the rest is dimmed` : null)
  /** the change a live top-k search may search (its share-link text; '' none): the one the cards draw, once no slider is
   *  held and the change let go is simulated (or failed, the cards then drawing the last one the solver finished); null
   *  until then, so a drag starts no search, and one starts when it settles */
  const simChange = $derived(draft !== null ? null : !changed ? '' : changedKey === key || simFailure !== null ? changedKey : null)
  const similar = $derived(data && data.run ? {
    atlas, run: { runId: id, studyKey: data.run.study_key }, sim: s.sim, onsim: (sim: ExploreState['sim']) => setState({ sim }),
    entities: data.entities, nodes: bandEntities, linkTo, change: simChange, onbright: (b: ReadonlySet<string> | null) => (simBright = b), onsources: (x: MatchSource[]) => (simSources = x),
  } : null)
  /** the entity the link keeps, in words as this page names it: a site's id is the site of its gene */
  const keptWords = $derived.by(() => {
    const e = chosen.entity
    if (!e) return null
    const site = chosen.focus && !chosen.notice ? graph?.nodes.find((n) => n.key === chosen.focus && n.kind === 'site') : undefined
    return site ? `site ${site.keep ?? site.id} of ${e.name}` : e.name
  })
  /** where another model opens: what its page makes of the link's entity, from its knobs.json as its page reads it */
  async function opensAt(r: RunEntry): Promise<string | null> {
    // read before the await, so the switcher's effect follows them while its list is open
    const want = keepEntity, words = keptWords
    const file = r.engine ? `${r.engine}/knobs.json` : null
    if (!data || !file || !atlas.snap.has(file)) return null
    return opensWords(await atlas.snap.json<Knobs>(file), data.entities, want, words)
  }
  /** to another model, as a new page (Back returns here, with your change); a change left behind is said there */
  function choose(runId: string) {
    const n = decoded.scenario.experiments.length + Object.keys(decoded.scenario.params).length
    router.go(linkOf(runId), xText && n ? `Your change to ${id} (${n} knob${n === 1 ? '' : 's'}) was left behind: a change is made on one model’s knobs. Back returns to it.` : null)
  }
  /** the page's one open drawer, if any: opening one closes the other */
  let drawer = $state<'card' | 'sources' | null>(null)
  const shut = (which: 'card' | 'sources') => drawer === which && (drawer = null)

  // ---------------------------------------------------------------- share and export
  const absolute = (path: string) => new URL(atlas.snap.url(path), document.baseURI).href
  /** the link of this view, at the time shown (while playing, the playhead's; the link's t is the last let go) */
  function share() {
    const q = writeState(shareState(s, knobs || fitted ? t : null, knobs || fitted ? t1 : null))
    const link = new URL(`#/model/${encodeURIComponent(id)}${q ? `?${q}` : ''}`, location.href).href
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
    // the files whose values are in it; what the cards draw that it does not hold (similar curves, change points)
    const { files, kinds, notInFile } = csvSources(cards, {
      fittedFrom, changed: !!changed, engine: data.run.engine ?? null, simulates, similar: s.sim !== null && simSources.length > 0, changePoints: s.cp && !delta && !!marks && cardsDrawMarks(cards, marks, t0, t1),
    })
    const prov = await atlas.provenance(kinds, [data.run.study_key], files.filter((f) => atlas.snap.has(f)), [atlas.licenceLine('run', id)])
    const who = chosen.entity ? chosen.entity.name : id
    const text = curvesCsv(cards, { timeUnit: timeUnit ?? 'time unit not stated', header: [`chronosptm atlas export: curves of ${view === 'chosen' ? who : `${view} nodes`}, model ${id}`, ...(notInFile ? [notInFile] : []), ...atlasProvenanceLines(prov)] })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
    a.download = `${id}-${chosen.entity?.key ?? 'model'}-curves.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const notices = $derived([...parsed.dropped, ...decoded.dropped.map((d) => `x: ${d}`), ...(chosen.notice ? [chosen.notice] : [])])
  const status = $derived(engineStatus(phase, simMs))
  // ---------------------------------------------------------------- Zen mode
  /** your change in words, as the Changes tab names it, or that there is none: at once as a knob moves (Zen gives the
   *  viewer these words alone until the change's result comes, setMeta) */
  /** the model bar's pills: your changes in words */
  const changeList = $derived(knobs && changes ? changeItems(scenario, knobs, nameOf) : [])
  /** "+ Change": the knobs open, at Experiments */
  function addChange() {
    tab = 'experiments'
    if (s.knobs !== 'open') setState({ knobs: 'open' })
  }
  const zenSubtitle = $derived(knobs && changes ? changeItems(scenario, knobs, nameOf).map((c) => c.text).join('; ') : 'no change: the model as fitted')
  /** why the fill is as fitted while there is a change: nothing runs here, or it is being simulated; null while a
   *  change is drawn */
  const zenSame = $derived(phase === 'unavailable' ? 'the model does not run here, so nothing is changed' : changed || !changes ? null : simFailure ? 'your change could not be simulated: as fitted is drawn' : 'your change is being simulated: as fitted until then')
  /** Zen's own fold of its knobs panel, in the link (zknobs; the link's knobs is the Explorer's, kept for when Zen is
   *  left): a toggle, so the history entry is replaced */
  const zenFold = (open: boolean) => setState({ zknobs: open ? 'open' : 'closed' })
  /** the Explorer's Zen mode button, and whether it gets the focus back once the Explorer is shown again (Zen left) */
  let zenButton = $state<HTMLButtonElement>()
  let backToZenButton = false
  /** one of the run's engine files (Zen's Flow reads fluxes.json and sigma.json), or null where the snapshot lists none */
  const engineJson = (file: string): Promise<unknown> | null => {
    const engine = data?.run.engine
    return engine && atlas.snap.has(`${engine}/${file}`) ? atlas.snap.json(`${engine}/${file}`) : null
  }
  function exitZen() {
    backToZenButton = true
    setState({ zen: false, flow: false })
  }
  $effect(() => {
    if (!zenButton || !backToZenButton) return
    backToZenButton = false
    zenButton.focus()
  })
  const waiting = $derived(phase === 'opening' ? 'Opening the model and simulating its fitted curve…' : 'The run stores no trajectory the band can draw.')
</script>

{#if loadError}
  <div class="alert" role="alert" data-testid="failed" {@attach keepTopBar}>{loadError}</div>
{:else if data === undefined}
  <p class="muted pad" role="status">Reading the run…</p>
{:else if data === null}
  <div class="pad" {@attach keepTopBar}>
    <h1>Model not found</h1>
    <p>The snapshot has no run <code>{id}</code>.</p>
  </div>
{:else if SOLO}
  <!-- a panel in its own window (detach.svelte.ts): that panel alone, in step with its Explorer -->
  <div class="solo" data-testid="solo-{SOLO}">
    {#if SOLO === 'net'}{@render netBand(true, true)}{:else if SOLO === 'curves'}{@render curves(true)}{:else}{@render knobsPanel(true, () => {}, false)}{/if}
  </div>
{:else if zen}
  {#await import('../lib/zen/Zen.svelte') then { default: Zen }}
    <Zen
      title={id} {graph} {knobs} {fitted} {fittedFrom} {changed} subtitle={zenSubtitle} same={zenSame} {timeUnit}
      waiting={phase === 'opening' ? waiting : 'The run stores no trajectory the network can draw.'}
      measuredOf={{ parity: data.parity, units, entities: data.entities, studyKey: data.run.study_key, measured: data.measured }}
      bind:open={() => s.zknobs === 'open', zenFold} bind:knobsW onsizes={keepSizes} onexit={exitZen} panel={knobsPanel} notes={headNotes}
      flow={s.flow} onflow={(on) => setState({ flow: on })} {engineJson}
    />
  {:catch e}
    <!-- Zen's own chunk did not load: said, with the way out Zen's own Exit Zen would have been -->
    <div class="pad" data-testid="zen-failed" {@attach keepTopBar}>
      <h1>{id}</h1>
      <p class="alert" role="alert">{sentence(`Zen mode could not be loaded in this browser: ${String((e as Error | null)?.message ?? e).trim() || 'no reason was given'}`)}</p>
      <button type="button" onclick={exitZen}>Leave Zen</button>
    </div>
  {/await}
{:else}
  <div class="explore" style:grid-template-columns="minmax(0, 1fr) auto {s.knobs === 'open' && !detach.detached.knobs ? knobsW : PANEL.rail}px">
    <div class="hd">
      <ExploreHeader
        {atlas} run={data.run} siblings={data.siblings} {absolute} onshare={share} onexport={exportCsv} canExport={cards.length > 0}
        {opensAt} {linkOf} onchoose={choose} oncard={() => (drawer = 'card')} cardOpen={drawer === 'card'} onzen={() => enterZen(() => setState({ zen: true }))} bind:zenButton
        onsources={() => (drawer = 'sources')} changes={changeList} onundo={(without) => onscenario(without, true)} onaddchange={addChange}
      />
      {@render headNotes()}
    </div>
    <div class="col" bind:clientHeight={colH}>
      {#if detach.detached.net}
        {@render docked('net')}
      {:else}
        {@render netBand(s.net === 'open', s.plots === 'closed' || detach.detached.curves)}
      {/if}
      {#if s.net === 'open' && s.plots === 'open' && !detach.detached.net && !detach.detached.curves}
        <Splitter orientation="horizontal" bind:value={() => bandShown, (v) => (band = v)} min={limits.min} max={limits.max} initial={DEFAULT_SIZES.bandHeight} label="Network band height" testid="split-band" controls="explore-band" oncommit={keepSizes} />
      {/if}
      {#if detach.detached.curves}
        {@render docked('curves')}
      {:else}
        {@render curves(s.plots === 'open')}
      {/if}
    </div>
    {#if s.knobs === 'open' && !detach.detached.knobs}
      <div class="split">
        <Splitter orientation="vertical" bind:value={knobsW} min={PANEL.knobsMin} max={PANEL.knobsMax} initial={DEFAULT_SIZES.knobsWidth} label="Knobs panel width" invert testid="split-knobs" controls="explore-knobs" oncommit={keepSizes} />
      </div>
    {/if}
    {#if detach.detached.knobs}
      <aside class="knobs rail" data-testid="knobs" aria-label="Knobs">{@render docked('knobs')}</aside>
    {:else}
      {@render knobsPanel(s.knobs === 'open', (open) => setState({ knobs: open ? 'open' : 'closed' }), false)}
    {/if}
    <div class="tr">
      <Transport bind:t {t0} {t1} {timeUnit} measured={measuredTimes} {logUnit} log={s.lx} {status} oncommit={commitT} changes={scrubCps} onsources={() => (drawer = 'sources')} />
    </div>
  </div>
  <ModelCard {atlas} run={data.run} parity={data.parity} {knobs} {phase} why={unavailable} bind:open={() => drawer === 'card', (v) => (v ? (drawer = 'card') : shut('card'))} />
  <DataSources {atlas} sub="model {id}" studies={listed('study', data.run.study_key)} runs={listed('run', id)} curveSources={derivedShown} similar={simSources} bind:open={() => drawer === 'sources', (v) => (v ? (drawer = 'sources') : shut('sources'))} />
{/if}

{#snippet netBand(open: boolean, fill: boolean)}
  <NetBand
    {open} height={bandShown} {fill} style={s.style} {changes}
    {graph} {fitted} {fittedFrom} {changed} {scaled} {t} {tolerance} {evidence} {timeUnit} {measuredAt} {waiting}
    ontoggle={() => togglePanel('net')} onstyle={(style) => setState({ style })} {cp} oncp={(on) => setState({ cp: on })} changepoints={marks}
    dim={simDim} dimWords={simDimWords} onpick={pick} selected={selectedNodes} knocked={knockedNodes} ondetach={SOLO || !CAN_DETACH ? undefined : () => detachPanel('net')}
  />
{/snippet}

{#snippet curves(open: boolean)}
  <Curves
    open={open} ontoggle={() => togglePanel('plots')} ondetach={SOLO || !CAN_DETACH ? undefined : () => detachPanel('curves')} oncsv={cards.length > 0 ? exportCsv : undefined} pickedEntity={pickedEntity ? { name: pickedEntity.name, kind: pickedEntity.kind } : null} {entities} entity={chosen.entity} onentity={(entity) => { picked = null; setState({ entity }) }}
    {view} onview={(v) => { picked = null; setState({ view: v }) }} picked={pickedWords} onunpick={() => (picked = null)} {cards} empty={phase === 'opening' ? waiting : emptyCards} {t} {t0} {t1} {timeUnit} ptm={derivedOn} onptm={(on) => setState({ derived: on })} {phase}
    chips={chipOf} drawn={changed ? changedKey : ''} {cp} oncp={(on) => setState({ cp: on })} {marks} {delta} {cpWhy} {similar}
    logUnit={s.lx ? logUnit : null} logy={s.ly && scale === 'fc'}
  />
{/snippet}

{#snippet docked(panel: Solo)}
  <div class="docked" class:vertical-dock={panel === 'knobs'} data-testid="docked-{panel}" role="status">
    <span>{SOLO_WORDS[panel]}: in its own window</span>
    <button type="button" class="tonal" data-testid="dock-{panel}" onclick={() => detach.dock(panel)}>Dock back</button>
  </div>
{/snippet}

{#snippet knobsPanel(open: boolean, fold: (open: boolean) => void, glass: boolean)}
  <aside class="knobs" class:rail={!open} class:lg-glass={glass} data-testid="knobs" id="explore-knobs" aria-label="Knobs">
    {#if !open}
      <button type="button" class="ghost fold" aria-expanded="false" aria-controls="explore-knobs" aria-label="Show the knobs" title="Show the knobs" data-testid="knobs-toggle" onclick={() => fold(true)}>«</button>
      <span class="vertical">Knobs</span>
    {:else}
      <div class="knobs-head">
        {#if phase !== 'unavailable'}
          <div class="tabs" role="tablist" aria-label="Knobs" tabindex="-1" onkeydown={tabKeys}>
            {#each TABS as [v, label] (v)}
              <button type="button" role="tab" id="knobs-tab-{v}" class:on={tab === v} aria-selected={tab === v} aria-controls="knobs-panel" tabindex={tab === v ? 0 : -1} onclick={() => (tab = v)}>{label}{#if v === 'changes' && changes}<span class="badge">{changes}</span>{/if}</button>
            {/each}
          </div>
        {:else}
          <b>Knobs</b>
        {/if}
        {#if !SOLO}<button type="button" class="ghost fold" aria-expanded="true" aria-controls="explore-knobs" aria-label="Hide the knobs" title="Hide the knobs" data-testid="knobs-toggle" onclick={() => fold(false)}>»</button>{/if}
      </div>
      <div class="knobs-body" data-scroll-panel>
        {#if phase !== 'unavailable'}
          <div role="tabpanel" id="knobs-panel" aria-labelledby="knobs-tab-{tab}">
            {#if !knobs}
              <p class="muted">The run has no knobs.json, so nothing can be changed.</p>
            {:else if tab === 'experiments'}
              <KnobsExperiments {knobs} {scenario} name={nameOf} disabled={knobsBusy} {onscenario} {delta} ondelta={(on) => setState({ dd: on })} zen={glass} focus={glass ? undefined : knobFocus} />
            {:else if tab === 'parameters'}
              <KnobsParameters {knobs} {scenario} name={nameOf} disabled={knobsBusy} {onscenario} />
            {:else}
              <KnobsChanges {knobs} {scenario} name={nameOf} {entityName} fitted={fittedDist} changed={changedDist} why={distWhy} {onscenario} onshare={share} cards={!glass} />
            {/if}
          </div>
        {:else}
          <p class="muted">No knobs: the model does not run in this browser, so nothing can be changed. {unavailable} {glass ? 'As fitted is the run’s stored trajectories.' : 'The curves are the run’s stored trajectories.'}</p>
        {/if}
      </div>
      <!-- the page's scale: every curve, the band's numbers and the CSV (never the distance, on its own scale); not in
           Zen, whose nodes are each on their own as-fitted peak whatever the page's scale -->
      {#if !glass}
      <div class="knobs-foot" data-testid="scale">
        <span class="foot-label" id="scale-label">Scale</span>
        <div class="seg" role="group" aria-labelledby="scale-label">
          {#each SCALES as [v, label] (v)}
            <button type="button" aria-pressed={scale === v} data-scale={v} onclick={() => setState({ scale: v, ly: v === 'log2' ? false : s.ly })}>{label}</button>
          {/each}
        </div>
        <div class="logs" role="group" aria-label="Log axes">
          <label title={logUnit === null ? 'The run has no positive time to scale log time by' : 'Time on a log axis: log(1 + t / t₁), t₁ the first measured time'}><input type="checkbox" data-testid="log-x" checked={s.lx && logUnit !== null} disabled={logUnit === null} onchange={(e) => setState({ lx: e.currentTarget.checked })} /> log x</label>
          <label title={scale === 'log2' ? 'log2 fold change is already on a log scale' : delta ? 'Not in the Δ view: its lines are changes around 0' : 'Values on a log10 axis; a value ≤ 0 is not drawn'}><input type="checkbox" data-testid="log-y" checked={s.ly && scale === 'fc'} disabled={scale === 'log2'} onchange={(e) => setState({ ly: e.currentTarget.checked })} /> log y</label>
          <!-- the knobs to a window of their own (detach.svelte.ts): here, as the head's tabs take its width -->
          {#if !SOLO && !glass && CAN_DETACH}<button type="button" class="ghost detach" aria-label="Open the knobs in their own window" title="Open in its own window" data-testid="detach-knobs" onclick={() => detachPanel('knobs')}>⧉</button>{/if}
        </div>
      </div>
      {/if}
    {/if}
  </aside>
{/snippet}

{#snippet headNotes()}
  {#if router.notice}<p class="note" role="status" data-testid="switched">{router.notice} <button type="button" class="ghost dismiss" onclick={() => (router.notice = null)}>Dismiss</button></p>{/if}
  {#if unavailable}<p class="note warn" role="status" data-testid="unavailable">{unavailable}</p>{/if}
  {#if simFailure}<p class="note warn" role="status" data-testid="sim-failure">{sentence(simFailure)} {changed ? (zen ? 'The fill is your last change the solver finished.' : 'The dashed curve is your last change the solver finished.') : (zen ? 'The fill is as fitted.' : 'No curve of your change is drawn.')}</p>{/if}
  {#if notices.length}<p class="note" role="status" data-testid="notice">Left out of the link: {notices.join('; ')}.</p>{/if}
{/snippet}

<style>
  .solo { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--atlas-bg); }
  .solo > :global(*) { flex: 1; min-height: 0; }
  .docked { display: flex; align-items: center; gap: 10px; padding: 8px 12px; font-size: var(--pkv-text-sm); color: var(--atlas-ink-2); background: var(--atlas-surface); border-bottom: 1px solid var(--atlas-border); }
  .docked.vertical-dock { flex-direction: column; align-items: center; border: 0; padding: 10px 4px; writing-mode: vertical-rl; }
  .docked.vertical-dock button { writing-mode: horizontal-tb; }
  .pad { padding: var(--pkv-space-4) var(--pkv-space-5); }
  .explore { flex: 1; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; grid-template-areas: 'hd hd hd' 'col split knobs' 'tr tr tr'; background: var(--atlas-bg); }
  .hd { grid-area: hd; }
  .note { margin: 0; padding: 6px 16px; font-size: var(--pkv-text-sm); background: var(--atlas-surface-2); border-bottom: 1px solid var(--atlas-border); color: var(--atlas-ink-2); }
  .note.warn { background: var(--atlas-change-soft); color: var(--atlas-ink); }
  .dismiss { margin-left: 6px; padding: 0 8px; }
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
  .knobs-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; padding: 8px 10px; border-top: 1px solid var(--atlas-border); font-size: var(--pkv-text-sm); }
  .foot-label { color: var(--atlas-ink-2); font-weight: 700; }
  .knobs-foot .seg > button { padding: 4px 9px; white-space: nowrap; }
  .logs { flex-basis: 100%; display: flex; gap: 14px; padding-left: 2px; }
  .logs .detach { margin-left: auto; padding: 0 6px; font-size: 0.95rem; line-height: 1.2; color: var(--atlas-ink-3); }
  .logs label { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; color: var(--atlas-ink-2); }
  .tr { grid-area: tr; }
  .split { grid-area: split; display: flex; }
</style>
