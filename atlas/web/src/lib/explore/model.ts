// What the Model page reads of a run, once: its entry and its study's runs, its compiled model (openModel) or why it
// cannot run here, its knobs.json and parity.json (read from the snapshot when the model does not run, so the band
// and the stored curves can still be drawn), its stored trajectories and its study's measured values. And a held
// model's simulation that survives the engine closing it.
import { P, type Atlas } from '../data/atlas'
import type { Entity, Measurement, RunEntry, Study, Trajectory } from '../data/types'
import { openModel, simulate } from '../engine/engine'
import type { Knobs, ModelHandle, Parity, SimFailure, SimResult, Unavailable } from '../engine/types'
import type { Scenario } from './scenario'

export interface ModelData {
  run: RunEntry
  /** the runs of the run's study, in runs.json's order (the run among them) */
  siblings: RunEntry[]
  study: Study | undefined
  opened: ModelHandle | Unavailable
  knobs: Knobs | null
  parity: Parity | null
  /** the run's rows of runs/trajectories.parquet */
  stored: Trajectory[]
  /** the run's study's rows of export/measurements.parquet */
  measured: Measurement[]
  entities: Entity[]
}

export const isHandle = (h: ModelHandle | Unavailable): h is ModelHandle => 'knobs' in h
export const isResult = (r: SimResult | SimFailure): r is SimResult => 'times' in r
export const isAbort = (e: unknown) => (e as { name?: unknown } | null)?.name === 'AbortError'

/** A run of the snapshot and what the page draws of it; null when the snapshot has no such run. */
export async function loadModel(atlas: Atlas, runId: string): Promise<ModelData | null> {
  const runs = (await atlas.runs()).runs
  const run = runs.find((r) => r.run_id === runId)
  if (!run) return null
  const [opened, stored, measured, entities, study] = await Promise.all([
    openModel(runId, atlas),
    atlas.snap.has(P.trajectories) ? atlas.trajectoriesOfRun(runId) : Promise.resolve([]),
    atlas.snap.has(P.measurements) ? atlas.measurementsOfStudy(run.study_key) : Promise.resolve([]),
    atlas.snap.has(P.entities) ? atlas.entities() : Promise.resolve([]),
    atlas.study(run.study_key),
  ])
  let knobs: Knobs | null = null
  let parity: Parity | null = null
  if (isHandle(opened)) ({ knobs, parity } = opened)
  else if (run.engine) {
    const file = (name: string) => `${run.engine}/${name}`
    ;[knobs, parity] = await Promise.all([
      atlas.snap.has(file('knobs.json')) ? atlas.snap.json<Knobs>(file('knobs.json')) : null,
      atlas.snap.has(file('parity.json')) ? atlas.snap.json<Parity>(file('parity.json')) : null,
    ])
  }
  return { run, siblings: runs.filter((r) => r.study_key === run.study_key), study, opened, knobs, parity, stored, measured, entities }
}

export interface EngineCalls {
  simulate: (h: ModelHandle, s: Scenario, signal?: AbortSignal) => Promise<SimResult | SimFailure>
  openModel: (runId: string) => Promise<ModelHandle | Unavailable>
}

/**
 * `simulate` on a held model. The engine closes a model that 8 other runs pushed out (engine.ts), and simulating it
 * then throws: the model is opened again once, held, and the simulation tried again. A second failure, or a model that
 * no longer opens, throws its reason; an abort is thrown as it is.
 */
export async function simulateHeld(held: { handle: ModelHandle }, s: Scenario, signal?: AbortSignal, calls: EngineCalls = { simulate, openModel: (id) => openModel(id) }): Promise<SimResult | SimFailure> {
  try {
    return await calls.simulate(held.handle, s, signal)
  } catch (e) {
    if (isAbort(e) || signal?.aborted) throw e
    const again = await calls.openModel(held.handle.runId)
    if (!isHandle(again)) throw new Error(again.detail, { cause: e })
    held.handle = again
    return await calls.simulate(again, s, signal)
  }
}
