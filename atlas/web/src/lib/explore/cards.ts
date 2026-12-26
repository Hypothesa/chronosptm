// The Explorer's curves: the model's entities (the picker), the cards chosen | changed | all, the values each card
// draws, and the cards' CSV. Pure: the page gives the snapshot's rows and the engine's results.
//
// A card draws one species of knobs.json: measured (the export's rows of the run's study, each replicate apart), as
// fitted and your change, and, behind its chip, the derived (ptmcurve) curve. Every curve of a card is on one scale:
// - with measured values, the measured value type; the model's fold change is put on it as compute/residuals.ts does
//   (comparisonScale: log2 of a fold change against a log2 fold change, computed by the atlas, said in the card);
// - without, the model's scale as parity.json compared it: a fold change over the baseline time (a simulation divided
//   by its own value at that time, as engine.py compared it), the stored unit, or the model's own amounts for a
//   species parity did not compare (a kinase's activity).
// - A model amount at or below the solver's absolute tolerance (solverAtol) is the solver's noise: on a log2 scale it
//   has no point (the line breaks there, and the card names the interval(s)); on a linear scale it is drawn as it is.
// - A fold change needs an amount at the baseline time above the solver's tolerance: where it is 0 or at or below
//   atol, that line has no fold change at all, and the card and the CSV say so.
// As fitted is the engine's simulation of the fitted model, which parity.json showed reproduces the stored fit; where
// the model does not run here, it is the stored trajectories themselves. Nothing is interpolated or filled in: a null
// stays a gap, and a measured value the card cannot place is counted with its reason.
import { parseSiteId } from '../data/atlas'
import type { CurveRow, DerivedSource, Entity, Measurement, Trajectory } from '../data/types'
import { comparisonScale, fittedTrajectories, isMinutes, LAYER_KIND } from '../compute/residuals'
import { ENGINE_LABEL } from '../engine/engine'
import type { Knobs, KnobSpecies, Parity, SimResult } from '../engine/types'
import { toCsv } from '../../vendor/pkv/lib/transforms/table'
import { entityIds } from './evidence'
import type { Graph, Node } from './graph'
import { direction, nearest, type Tolerance } from './netFrame'

export type CurveView = 'chosen' | 'changed' | 'all'

/** The export's entity kind of a species kind (the join of runs/trajectories.parquet, FORMAT.md). */
const ENTITY_KIND: Partial<Record<KnobSpecies['kind'], string>> = { site: 'ptm_site', mrna: 'transcript', protein: 'protein' }
const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
const seriesKey = (layer: string | null, protein: string | null, psite: string | null, role: string | null) => [layer, protein, psite, role].map((x) => x ?? '').join('\u0000')

// ------------------------------------------------------------------ the stored fit
/** By sbml_id, the stored trajectory rows of the fit (scenario fit, the run's best sample, no condition), matched to
 *  the species as parity.json matched them, else by entity id and layer. */
function storedBySpecies(stored: Trajectory[], parity: Parity | null, knobs: Knobs): Map<string, Trajectory[]> {
  const bySeries = new Map((parity?.series ?? []).map((s) => [seriesKey(s.layer, s.protein, s.psite, s.role), s.sbml_id]))
  const byEntity = new Map(knobs.species.filter((s) => s.entity_id && ENTITY_KIND[s.kind]).map((s) => [`${ENTITY_KIND[s.kind]}\u0000${s.entity_id}`, s.sbml_id]))
  const out = new Map<string, Trajectory[]>()
  for (const r of fittedTrajectories(stored)) {
    if (r.condition) continue
    const id = bySeries.get(seriesKey(r.layer, r.protein, r.psite, r.role)) ?? (r.entity_id && r.layer ? byEntity.get(`${LAYER_KIND[r.layer]}\u0000${r.entity_id}`) : undefined)
    if (!id) continue
    const rows = out.get(id)
    if (rows) rows.push(r)
    else out.set(id, [r])
  }
  return out
}

/** The stored fit as a result by species, on the stored times (minutes, which must be the run's unit); a missing value
 *  is NaN. null when the run stores no fitted row the page can place. */
export function storedResult(stored: Trajectory[], parity: Parity | null, knobs: Knobs): SimResult | null {
  if (!isMinutes(knobs.time_unit)) return null
  const by = storedBySpecies(stored, parity, knobs)
  if (!by.size) return null
  const times = [...new Set([...by.values()].flatMap((rows) => rows.map((r) => r.time_min)))].sort((a, b) => a - b)
  const at = new Map(times.map((t, i) => [t, i]))
  const series = new Map<string, Float64Array>()
  for (const [id, rows] of by) {
    const v = new Float64Array(times.length).fill(NaN)
    for (const r of rows) if (finite(r.value_pred) && Number.isNaN(v[at.get(r.time_min)!])) v[at.get(r.time_min)!] = r.value_pred
    series.set(id, v)
  }
  return { times: Float64Array.from(times), series, label: 'as fitted, stored trajectories' }
}

/** The unit each species' stored trajectory states (for a series parity compared as stored). */
export function storedUnits(stored: Trajectory[], parity: Parity | null, knobs: Knobs): Record<string, string | null> {
  return Object.fromEntries([...storedBySpecies(stored, parity, knobs)].map(([id, rows]) => [id, rows.find((r) => r.unit)?.unit ?? null]))
}

// ------------------------------------------------------------------ the entities
export interface ModelEntity {
  /** the link's value: the export's entity id of its protein (else mRNA) species, else the model's id */
  key: string
  /** the gene's or kinase's id in knobs.json */
  id: string
  /** the export's gene name, else knobs.json's label, else the id */
  name: string
  kind: 'gene' | 'kinase'
  /** a gene whose product is a TF of the model */
  tf: boolean
  /** UniProt, as the export states it; null where it states none */
  accession: string | null
  /** the graph's node keys, in the cards' order: kinase or TF activity, sites, mRNA, protein */
  nodes: string[]
  /** each export entity id of its species, and the node that carries it */
  aliases: Record<string, string>
}

/** One entity per gene of the model (its sites, mRNA, protein and TF activity) and one per kinase that is not a gene;
 *  names and accessions only as the export states them. */
export function modelEntities(g: Graph, k: Knobs, exported: Entity[]): ModelEntity[] {
  const ids = entityIds(g, k)
  const has = new Set(g.nodes.map((n) => n.key))
  const make = (id: string, kind: 'gene' | 'kinase', nodes: string[], label: string | null): ModelEntity => {
    nodes = nodes.filter((n) => has.has(n))
    const aliases: Record<string, string> = {}
    for (const n of nodes) {
      const e = ids.get(n)
      if (e && !(e in aliases)) aliases[e] = n
    }
    const key = ids.get(`protein:${id}`) ?? ids.get(`mrna:${id}`) ?? ids.get(`kinase:${id}`) ?? id
    const ex = exported.find((e) => e.entity_id === key)
    return { key, id, name: ex?.gene ?? label ?? id, kind, tf: has.has(`tf:${id}`), accession: ex?.uniprot_id ?? null, nodes, aliases }
  }
  const genes = new Set(k.genes.map((x) => x.id))
  const out = k.genes.map((gene) =>
    make(gene.id, 'gene', [`kinase:${gene.id}`, `tf:${gene.id}`, ...k.sites.filter((s) => s.gene === gene.id).map((s) => `site:${s.id}`), `mrna:${gene.id}`, `protein:${gene.id}`], gene.label),
  )
  for (const kinase of k.kinases) if (!genes.has(kinase.id)) out.push(make(kinase.id, 'kinase', [`kinase:${kinase.id}`], kinase.label))
  return out
}

/** The entity a link asks for: by its key or model id, or by an export id of one of its species (that node's card
 *  first); otherwise the first entity, with a notice naming what was asked. */
export function resolveEntity(list: ModelEntity[], want: string | null): { entity: ModelEntity | null; focus: string | null; notice: string | null } {
  if (!list.length) return { entity: null, focus: null, notice: null }
  if (want === null) return { entity: list[0], focus: null, notice: null }
  const direct = list.find((e) => e.key === want) ?? list.find((e) => e.id === want)
  if (direct) return { entity: direct, focus: null, notice: null }
  const by = list.find((e) => want in e.aliases)
  if (by) return { entity: by, focus: by.aliases[want], notice: null }
  return { entity: list[0], focus: null, notice: `entity=${want} is not in this model, so ${list[0].name} is shown` }
}

/** The entities a search finds: by name, id, accession or an export id, case aside. */
export function searchEntities(list: ModelEntity[], text: string): ModelEntity[] {
  const q = text.trim().toLowerCase()
  if (!q) return list
  return list.filter((e) => [e.name, e.id, e.key, e.accession ?? '', ...Object.keys(e.aliases)].some((s) => s.toLowerCase().includes(q)))
}

// ------------------------------------------------------------------ the cards
/** Your change departs from as fitted somewhere beyond the engine's comparison tolerance. */
function departs(n: Node, fitted: SimResult, changed: SimResult, tol: Tolerance): boolean {
  if (n.sbml_id === null) return false
  const f = fitted.series.get(n.sbml_id), c = changed.series.get(n.sbml_id)
  if (!f || !c) return false
  const same = fitted.times.length === changed.times.length
  for (let i = 0; i < c.length; i++) {
    const j = same ? i : nearest(fitted.times, changed.times[i])
    if (direction(Number.isNaN(f[j]) ? null : f[j], Number.isNaN(c[i]) ? null : c[i], tol) !== 0) return true
  }
  return false
}

/** The nodes that get a card: the chosen entity's (the focused one first), those your change moves, or all. */
export function cardNodes(view: CurveView, entity: ModelEntity | null, focus: string | null, g: Graph, fitted: SimResult | null, changed: SimResult | null, tol: Tolerance): Node[] {
  const byKey = new Map(g.nodes.map((n) => [n.key, n]))
  if (view === 'all') return g.nodes
  if (view === 'changed') return fitted && changed ? g.nodes.filter((n) => departs(n, fitted, changed, tol)) : []
  if (!entity) return []
  const keys = focus && entity.nodes.includes(focus) ? [focus, ...entity.nodes.filter((k) => k !== focus)] : entity.nodes
  return keys.map((k) => byKey.get(k)!).filter(Boolean)
}

export interface Pt {
  t: number
  y: number | null
}

/** Samples of a model line one after another at or below the solver's tolerance: from t … to t; `end` when the run
 *  ends there. */
export interface Low {
  from: number
  to: number
  end: boolean
}

/** A line of the dose response (the dose's fraction of the experiment, in %), on the card's scale. */
export interface DoseLine {
  label: string
  pct: number
  pts: Pt[]
  below: Low[]
  /** why the line has no fold change at all (its amount at the baseline time), null where it has one */
  noFold: string | null
}

/**
 * The Δ view of the dose response: each dose line as its change from as fitted at each time, on the card's scale — the
 * difference of the two values there, so on fold change FC_dose(t) − FC_fitted(t) and on log2 fold change the
 * difference of the log2 values (log2 of their ratio, the baseline being shared). As fitted is the zero line. A time
 * where either value is missing (as fitted has no value there, below the solver's tolerance, no fold change, not
 * finite) is a gap, never zero; no value is interpolated.
 */
export function deltaLines(fitted: Pt[] | null, doses: DoseLine[]): DoseLine[] {
  const at = new Map<number, number>()
  for (const p of fitted ?? []) if (finite(p.y)) at.set(p.t, p.y)
  return doses.map((d) => ({
    ...d,
    pts: d.pts.map((p) => {
      const f = at.get(p.t)
      return { t: p.t, y: finite(p.y) && f !== undefined ? p.y - f : null }
    }),
  }))
}

/** The model lines' scale in a few words, as the Δ view's axis, legend and CSV say it (one place: the scale may switch). */
export function scaleWords(scale: string): string {
  const v = scale.trim().toLowerCase().replace(/[_\s]+/g, ' ')
  if (v === 'log2 fc' || v === 'log2 fold change' || /^log2 of fold change over t = /.test(v)) return 'log2 fold change'
  if (v === 'fc' || v === 'fold change' || /^fold change over t = /.test(v)) return 'fold change'
  return scale
}

/** The Δ view's axis, in words, on a scale (scaleWords). */
export const deltaAxisWords = (words: string) => `Δ ${words} from as fitted (computed by the atlas)`
export const DELTA_NOTE = 'Δ view: only the dose response is drawn, as change from as fitted; your change, measured values and change points are not shown'

export interface CardCurves {
  /** the node's key */
  key: string
  /** the card's title under its entity ("S5 phospho", "mRNA") and with it ("GENEP1 S5 phospho") */
  title: string
  long: string
  /** the export entity id of the node's species, null where it has none */
  entityId: string | null
  /** its kind (ptm_site, protein, transcript), as the measured rows and the distances name it */
  entityKind: string | null
  /** the y axis in words (the measured value type where measured values are drawn) */
  scale: string
  /** the model lines' scale in words: the axis's, or "log2 of <the model's scale>, computed by the atlas" */
  lineScale: string
  /** how the model lines were put on that scale, when the atlas computed it */
  note: string | null
  /** the solver's absolute tolerance (solverAtol); null where the run states none */
  atol: number | null
  /** where each model line is at or below atol where it is drawn on a log2 scale (no point there) */
  below: { fitted: Low[]; changed: Low[] }
  /** those, in words, for the card */
  floorNotes: string[]
  /** why a model line has no fold change at all (its amount at the baseline time), null where it has one */
  noFold: { fitted: string | null; changed: string | null }
  /** those, in words, for the card */
  foldNotes: string[]
  measured: { t: number; y: number; replicate: string | null }[]
  /** measured values of the node not drawn, by reason */
  measuredLeftOut: { reason: string; count: number }[]
  fitted: Pt[] | null
  changed: Pt[] | null
  derived: Pt[] | null
  /** the dose response's lines (0, 25, 50, 75, 100 %), when it is on */
  doses: DoseLine[] | null
  /** why there is no derived curve, when it was asked for */
  derivedWhy: string | null
  /** each curve named in words, as the legend and the CSV name it */
  labels: { measured: string; fitted: string; changed: string; derived: string; doses: string | null }
  /** with the dose response: why it has no 0 % line ("dose 0 % is the model as fitted"); null without */
  doseNote: string | null
  /** the Δ view (CardContext.delta, with the dose response): each dose line as its change from as fitted (deltaLines);
   *  null without */
  deltas: DoseLine[] | null
  /** the Δ view's axis in words ("Δ log2 fold change from as fitted (computed by the atlas)"); null without */
  deltaAxis: string | null
  /** the Δ view's line on the card: what is not drawn in it; null without */
  deltaNote: string | null
  /** in the Δ view, when no dose moves this curve beyond the engine's tolerance (parity.json's, as the Changed view
   *  judges): said in words, and the axis is not stretched to solver noise; null otherwise */
  deltaStill: string | null
  /** why the card has no model curve */
  empty: string | null
}

export interface CardContext {
  knobs: Knobs
  parity: Parity | null
  graph: Graph
  /** the export's entities (names) */
  entities: Entity[]
  /** the run's study: its measured rows are the ones drawn */
  studyKey: string
  measured: Measurement[]
  /** as fitted: the engine's simulation of the fitted model, or the stored fit (storedResult) */
  fitted: SimResult | null
  fittedFrom: 'simulated' | 'stored'
  changed: SimResult | null
  /** the dose response: a simulation per dose, when it is on */
  doses?: { fraction: number; result: SimResult }[] | null
  // (a dose of 0 % is the model as fitted: it is never drawn)
  /** the Δ view of the dose response (the link's dd=1) */
  delta?: boolean
  /** the engine's comparison tolerance (parity.json), to tell a dose response from solver noise in the Δ view */
  tol?: Tolerance | null
  /** the stored unit of each species (storedUnits) */
  units: Record<string, string | null>
  /** when the derived (ptmcurve) chip is on: the rows read (derived/curves.parquet) and the sources (their value type) */
  derived?: { rows: CurveRow[]; sources: DerivedSource[] } | null
}

const TITLE: Record<string, string> = { kinase: 'Kinase activity', tf: 'TF activity', mrna: 'mRNA', protein: 'Protein' }

/** The absolute tolerance the engine's solver runs with: parity.json's `settings` (the request engine.ts sends), as a
 *  number or { scalar }, else knobs.json's solver; null where neither states one. */
export function solverAtol(parity: Parity | null, knobs: Knobs | null): number | null {
  const a = parity?.settings?.absolute_tolerance as unknown
  const set = typeof a === 'number' ? a : typeof a === 'object' && a !== null ? (a as { scalar?: unknown }).scalar : undefined
  const v = typeof set === 'number' ? set : (knobs?.solver?.atol ?? null)
  return finite(v) && v >= 0 ? v : null
}

/** The name of the entity a node belongs to: its gene's, or its kinase's. */
function ownerName(n: Node, c: CardContext): string {
  const id = n.kind === 'site' ? (c.knobs.sites.find((s) => s.id === n.id)?.gene ?? n.id) : n.id
  const ids = entityIds(c.graph, c.knobs)
  const ex = [`protein:${id}`, `mrna:${id}`, `kinase:${id}`].map((k) => ids.get(k)).find((e) => e) ?? null
  const label = c.knobs.genes.find((x) => x.id === id)?.label ?? c.knobs.kinases.find((x) => x.id === id)?.label ?? null
  return (ex ? c.entities.find((e) => e.entity_id === ex)?.gene : null) ?? label ?? id
}

/** The values one card draws, on its one scale. */
export function cardCurves(n: Node, c: CardContext): CardCurves {
  const entityId = entityIds(c.graph, c.knobs).get(n.key) ?? null
  const site = n.kind === 'site' && entityId ? parseSiteId(entityId) : null
  const title = n.kind === 'site' ? (site ? `${site.residue}${site.position} ${site.ptm}` : `${n.keep ?? n.id} phospho`) : (TITLE[n.kind] ?? n.kind)
  const labels: CardCurves['labels'] = {
    measured: 'measured',
    fitted: c.fittedFrom === 'simulated' ? `as fitted, ${ENGINE_LABEL}` : 'as fitted, stored trajectories',
    changed: `your change, ${ENGINE_LABEL}`,
    derived: 'derived (ptmcurve)',
    doses: null,
  }
  const sbml = n.sbml_id
  // the model's scale, as parity compared this species
  const ps = sbml === null ? undefined : c.parity?.series.find((s) => s.sbml_id === sbml)
  const fold = ps ? /^fold change over t = (.+)$/.exec(ps.scale) : null
  const base = fold ? Number(fold[1]) : null
  // a species parity did not compare: its stored curve is in the stored unit; a simulation, in the model's own amounts
  const storedUnit = sbml === null ? null : (c.units[sbml] ?? null)
  const asStored = !ps && c.fittedFrom === 'stored'
  const modelUnit = ps ? (fold ? 'fold change' : storedUnit) : asStored ? storedUnit : null
  const modelWords = ps && fold ? ps.scale : ps || asStored ? `${modelUnit ?? 'unit not stated'}, as stored` : "the model's own amounts, as simulated"
  let note: string | null = null
  const atol = solverAtol(c.parity, c.knobs)

  /** a result's series on the model's scale (a simulation over its own value at the baseline time), where the
   *  simulated amount itself is at or below the solver's tolerance, and why it has no fold change at all */
  const onModel = (r: SimResult | null, simulated: boolean): { pts: Pt[]; low: boolean[]; noFold: string | null; base: number | null } | null => {
    const v = r && sbml !== null ? r.series.get(sbml) : undefined
    if (!r || !v) return null
    const low = Array.from(v, (x) => simulated && atol !== null && finite(x) && x <= atol)
    let by = 1
    if (simulated && base !== null && Number.isFinite(base)) {
      const i = nearest(r.times, base)
      const b = Math.abs(r.times[i] - base) <= 1e-9 * Math.max(1, Math.abs(base)) ? v[i] : NaN
      const at = `the baseline time t = ${base}`
      const why = !finite(b) ? `it has no value at ${at}`
        : b === 0 ? `its amount at ${at} is 0`
          : atol !== null && b <= atol ? `its amount at ${at} is at or below the solver's tolerance (atol ${atol})`
            : b < 0 ? `its amount at ${at} is ${b}, below 0` : null
      if (why) return { pts: Array.from(r.times, (t) => ({ t, y: null })), low: low.fill(false), noFold: why, base: b }
      by = b
    }
    return { pts: Array.from(r.times, (t, i) => ({ t, y: finite(v[i]) ? v[i] / by : null })), low, noFold: null, base: simulated && base !== null ? by : null }
  }
  const fittedLine = onModel(c.fitted, c.fittedFrom === 'simulated')
  const changedLine = onModel(c.changed, true)
  // dose 0 % is the model as fitted: not drawn (the legend says so)
  const dosed = (c.doses ?? []).filter((d) => d.fraction > 0)
  const doseLines = c.doses?.length ? dosed.map((d) => ({ pct: Math.round(d.fraction * 100), line: onModel(d.result, true) })) : null
  let fitted = fittedLine?.pts ?? null
  let changed = changedLine?.pts ?? null
  let doses: DoseLine[] | null = doseLines?.map((d) => ({ label: `your change, dose ${d.pct} %`, pct: d.pct, pts: d.line?.pts ?? [], below: [], noFold: d.line?.noFold ?? null })) ?? null
  const below: CardCurves['below'] = { fitted: [], changed: [] }

  // the measured values of this species in the run's study
  const left = new Map<string, number>()
  const out = (reason: string) => left.set(reason, (left.get(reason) ?? 0) + 1)
  const kind = ENTITY_KIND[n.kind]
  const measured: CardCurves['measured'] = []
  let valueType: string | null = null
  if (entityId && kind) {
    for (const m of c.measured) {
      if (m.entity_id !== entityId || m.entity_kind !== kind || m.study_key !== c.studyKey) continue
      if (m.value === null) out('the measured value is null (missing)')
      else if (!Number.isFinite(m.value)) out('the measured value is not finite')
      else if (!isMinutes(m.time_unit)) out(`the measured time unit is ${m.time_unit ?? 'not stated'}, not minutes`)
      else if (!isMinutes(c.knobs.time_unit)) out(`the run's time unit is ${c.knobs.time_unit ?? 'not stated'}, not minutes`)
      else {
        measured.push({ t: m.time, y: m.value, replicate: m.replicate })
        valueType ??= m.value_type
      }
    }
  }
  let scale = modelWords
  let lineScale = modelWords
  /** the lines' scale in a few words (scaleWords) */
  let lineWords = scaleWords(modelWords)
  if (measured.length) {
    const sc = modelUnit === null ? null : comparisonScale(valueType, modelUnit)
    if (sc?.ok) {
      scale = valueType ?? 'value type not stated'
      // a conversion the atlas computes (log2): an amount at or below the solver's tolerance gets no point
      const log = sc.assumption !== null
      const put = (line: typeof fittedLine) => line?.pts.map((p, i) => ({ t: p.t, y: p.y === null || (log && line.low[i]) ? null : sc.convert(p.y) })) ?? null
      const lows = (line: typeof fittedLine) => (log && line ? intervals(line.pts, line.low) : [])
      below.fitted = lows(fittedLine)
      below.changed = lows(changedLine)
      fitted = put(fittedLine)
      changed = put(changedLine)
      if (doses) doses = doses.map((d, i) => ({ ...d, pts: put(doseLines![i].line) ?? [], below: lows(doseLines![i].line) }))
      lineScale = log ? `log2 of ${modelWords}, computed by the atlas` : scale
      lineWords = scaleWords(log ? `log2 of ${modelWords}` : scale)
      if (log) note = `model lines: log2 of their ${modelWords} (computed by the atlas)`
    } else {
      const why = sc?.reason ?? "the model's own amounts are on no measured scale"
      for (let i = 0; i < measured.length; i++) out(why)
      measured.length = 0
      note = `measured not drawn: ${why}`
    }
  }

  // derived (ptmcurve), on the measured scale only
  let derived: Pt[] | null = null
  let derivedWhy: string | null = null
  if (c.derived) {
    // one source and one condition (the first of each, by name): curves of two fits are never mixed
    const all = c.derived.rows.filter((r) => r.entity_id === entityId && r.study_key === c.studyKey)
    const source = [...new Set(all.map((r) => r.source_key))].sort()[0]
    const rows = all.filter((r) => r.source_key === source)
    const condition = [...new Set(rows.map((r) => r.condition ?? ''))].sort()[0]
    const dType = c.derived.sources.find((x) => x.key === source)?.value_type ?? null
    const same = valueType !== null && scale === valueType && comparisonScale(valueType, dType)
    if (!rows.length) derivedWhy = 'ptmcurve wrote no curve for this entity in this study'
    else if (!same || !same.ok || same.assumption) derivedWhy = `derived (ptmcurve) is in ${dType ?? 'a value type it does not state'}, not on this card's scale`
    else derived = rows.filter((r) => (r.condition ?? '') === condition).sort((a, b) => a.time_min - b.time_min).map((r) => ({ t: r.time_min, y: finite(r.mean) ? r.mean : null }))
  }

  const stores = c.fittedFrom === 'stored'
  const empty = fitted || changed ? null : stores ? 'The run stores no curve for this node, and the model does not run here.' : 'The model has no value for this node.'
  const unit = c.knobs.time_unit ? ` ${c.knobs.time_unit}` : ''
  const who = { fitted: 'as fitted', changed: 'your change' }
  const floorNotes = [
    ...(['fitted', 'changed'] as const).filter((k) => below[k].length).map((k) => ({ who: who[k], lows: below[k] })),
    ...(doses ?? []).filter((d) => d.below.length).map((d) => ({ who: d.label, lows: d.below })),
  ].map((l) => `${l.who} is at or below the solver's tolerance (atol ${atol}) ${lowWords(l.lows, unit)}: no log2 drawn there`)
  const noFold = { fitted: fittedLine?.noFold ?? null, changed: changedLine?.noFold ?? null }
  // one baseline: a dose line whose amount at the baseline time is as fitted's shares its note, said once; one whose
  // own amount there differs keeps its own
  const same = (a: number | null | undefined, b: number | null | undefined) => (finite(a) && finite(b) ? a === b : !finite(a) && !finite(b))
  const shares = (doses ?? []).map((d, i) => noFold.fitted !== null && d.noFold === noFold.fitted && same(doseLines![i].line?.base, fittedLine?.base))
  const shared = (doses ?? []).filter((_, i) => shares[i])
  const their = (why: string) => why.replace(/^its /, 'their ').replace(/^it has /, 'they have ')
  const fittedNote = noFold.fitted === null ? [] : !shared.length ? [`as fitted has no fold change: ${noFold.fitted}`]
    : [`as fitted and ${shared.length === doses!.length ? 'every dose line' : `the dose line${shared.length === 1 ? '' : 's'} at ${shared.map((d) => d.pct).join(', ')} %`} have no fold change: ${their(noFold.fitted)}`]
  const foldNotes = [
    ...fittedNote,
    ...(noFold.changed !== null ? [`your change has no fold change: ${noFold.changed}`] : []),
    ...(doses ?? []).filter((d, i) => d.noFold !== null && !shares[i]).map((d) => `${d.label} has no fold change: ${d.noFold}`),
  ]
  if (doses) labels.doses = `your change, dose ${doses.map((d) => `${d.pct} %`).join(', ')}`
  const still = !!c.tol && !!c.fitted && dosed.every((d) => !departs(n, c.fitted!, d.result, c.tol!))
  const delta = c.delta && doses
    ? {
        deltas: deltaLines(fitted, doses), deltaAxis: deltaAxisWords(lineWords), deltaNote: DELTA_NOTE,
        deltaStill: still ? `no dose moves this curve beyond the engine’s tolerance (atol ${c.tol!.atol}, rtol ${c.tol!.rtol}, factor ${c.tol!.factor})` : null,
      }
    : { deltas: null, deltaAxis: null, deltaNote: null, deltaStill: null }
  return {
    key: n.key, title, long: `${ownerName(n, c)} ${title}`, entityId, entityKind: kind ?? null, scale, lineScale, note, atol, below, floorNotes, noFold, foldNotes, measured,
    measuredLeftOut: [...left].map(([reason, count]) => ({ reason, count })),
    fitted, changed, derived, doses, doseNote: doses ? 'dose 0 % is the model as fitted' : null, ...delta, derivedWhy, labels, empty,
  }
}

/** The runs of samples flagged low, as intervals of time. */
function intervals(pts: Pt[], low: boolean[]): Low[] {
  const out: Low[] = []
  for (let i = 0; i < low.length; i++) {
    if (!low[i]) continue
    let j = i
    while (j + 1 < low.length && low[j + 1]) j++
    out.push({ from: pts[i].t, to: pts[j].t, end: j === low.length - 1 })
    i = j
  }
  return out
}

/** Intervals in words: "from t ≈ 15 to 30 min and at t ≈ 60 min", "from t ≈ 30 min on". */
export function lowWords(lows: Low[], unit: string): string {
  const t = (x: number) => +x.toPrecision(3)
  const words = lows.map((l) => (l.from === l.to ? `at t ≈ ${t(l.from)}${unit}` : l.end ? `from t ≈ ${t(l.from)}${unit} on` : `from t ≈ ${t(l.from)} to ${t(l.to)}${unit}`))
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

// ------------------------------------------------------------------ the CSV
/**
 * The cards' curves as one CSV: a column of times in the run's unit, then one column per curve, named "<card> ·
 * <curve as its legend names it> · <its scale>" (each measured replicate its own column; a model line the atlas put on
 * the measured scale says "computed by the atlas", and one that has no log2 from some time on says from when and
 * why). A row per time any curve has; an empty cell is a value that is missing or that the curve has not at that time,
 * never a zero. `header` lines go first as "# " comments.
 */
export function curvesCsv(cards: CardCurves[], o: { timeUnit: string; header: string[] }): string {
  const timeCol = `time (${o.timeUnit})`
  const cols: string[] = [timeCol]
  const values = new Map<string, Map<number, number | null>>()
  const times = new Set<number>()
  const add = (col: string, pts: { t: number; y: number | null }[]) => {
    const m = new Map<number, number | null>()
    for (const p of pts) {
      times.add(p.t)
      if (!m.has(p.t) || m.get(p.t) === null) m.set(p.t, finite(p.y) ? p.y : null)
    }
    cols.push(col)
    values.set(col, m)
  }
  const floor = (card: CardCurves, lows: Low[], noFold: string | null = null) =>
    noFold !== null ? ` · empty: no fold change (${noFold})` : lows.length ? ` · empty ${lowWords(lows, ` ${o.timeUnit}`)}: at or below the solver's tolerance (atol ${card.atol})` : ''
  for (const card of cards) {
    for (const r of [...new Set(card.measured.map((p) => p.replicate))])
      add(`${card.long} · ${card.labels.measured}${r === null ? '' : `, replicate ${r}`} · ${card.scale}`, card.measured.filter((p) => p.replicate === r))
    if (card.fitted) add(`${card.long} · ${card.labels.fitted} · ${card.lineScale}${floor(card, card.below.fitted, card.noFold.fitted)}`, card.fitted)
    if (card.changed) add(`${card.long} · ${card.labels.changed} · ${card.lineScale}${floor(card, card.below.changed, card.noFold.changed)}`, card.changed)
    // the Δ view: each dose line as its change from as fitted, named so
    if (card.deltas) for (const d of card.deltas) add(`${card.long} · ${d.label}, ${card.deltaAxis}${floor(card, d.below, d.noFold)}`, d.pts)
    else for (const d of card.doses ?? []) add(`${card.long} · ${d.label}, ${ENGINE_LABEL} · ${card.lineScale}${floor(card, d.below, d.noFold)}`, d.pts)
    if (card.derived) add(`${card.long} · ${card.labels.derived} · ${card.scale}`, card.derived)
  }
  const rows = [...times].sort((a, b) => a - b).map((t) => Object.fromEntries(cols.map((col) => [col, col === timeCol ? t : (values.get(col)!.get(t) ?? null)])))
  // toCsv quotes values but not the names: a name with a comma ("measured, replicate r1") is quoted here
  const name = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const body = toCsv(rows, cols)
  return [...o.header, 'empty field = null (missing value, never zero)'].map((l) => `# ${l}`).join('\n') + '\n' + cols.map(name).join(',') + body.slice(body.indexOf('\n'))
}
