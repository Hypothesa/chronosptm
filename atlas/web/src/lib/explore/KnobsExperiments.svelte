<script lang="ts">
  // The Experiments tab: PhosKinTime's experiments on the run's fitted model (knobrows.ts experimentGroups) in the
  // knob rows. An inhibition's ⋯ holds its time window and the dose response; a knockdown's, the dose response.
  import type { Knobs } from '../engine/types'
  import KnobRows from './KnobRows.svelte'
  import { doseOf, editExperiment, experimentGroups, keyOf, withDose, withWindow, type KnobRow } from './knobrows'
  import { toValues, type Experiment, type Scenario } from './scenario'

  let { knobs, scenario, name, disabled = null, onscenario }: {
    knobs: Knobs
    scenario: Scenario
    name: (id: string) => string
    disabled?: string | null
    onscenario: (next: Scenario, commit: boolean) => void
  } = $props()

  const groups = $derived(experimentGroups(knobs, scenario, name))
  const unit = $derived(knobs.time_unit ? ` ${knobs.time_unit}` : '')
  const end = $derived(knobs.t_end)
  const fittedValues = $derived(toValues({ experiments: [], params: {} }, knobs))
  /** the kinase of an inhibition row has the parameters of a time window */
  const windowed = (rowId: string) => {
    const k = knobs.kinases.find((x) => `inhibit:${x.id}` === rowId)
    return !!k && k.ton !== null && k.toff !== null && fittedValues.has(k.ton) && fittedValues.has(k.toff)
  }
  /** the inhibition of a row, without its dose response */
  const inhibitionOf = (rowId: string) => {
    const e = [...scenario.experiments].reverse().find((x) => keyOf(x) === rowId)
    const of: Experiment | undefined = e?.kind === 'dose' ? e.of : e
    return of?.kind === 'inhibit' ? of : null
  }
  const dosed = (rowId: string) => {
    const d = doseOf(scenario)
    return d !== null && keyOf(d) === rowId
  }
  const num = (v: string) => (v.trim() === '' ? null : Number(v))
  function setWindow(rowId: string, which: 'ton' | 'toff', text: string) {
    const e = inhibitionOf(rowId)
    if (!e) return
    const v = num(text)
    const ton = which === 'ton' ? v : (e.ton ?? null)
    const toff = which === 'toff' ? v : (e.toff ?? null)
    onscenario(withWindow(scenario, e.kinase, ton, toff), true)
  }
</script>

{#snippet options(r: KnobRow)}
  {#if r.id.startsWith('inhibit:') && !windowed(r.id)}
    <p class="fan">Time window: not in this model (the kinase has no t_on and t_off), so the inhibition holds from start to end.</p>
  {:else if r.id.startsWith('inhibit:')}
    {@const e = inhibitionOf(r.id)}
    <div class="orow">
      <span>Time window</span>
      <input class="num" type="number" min="0" max={end ?? undefined} step="any" placeholder="start" value={e?.ton ?? ''} disabled={!e} aria-label="{r.name}: from t" onchange={(ev) => setWindow(r.id, 'ton', ev.currentTarget.value)} />
      <span>to</span>
      <input class="num" type="number" min="0" max={end ?? undefined} step="any" placeholder="end" value={e?.toff ?? ''} disabled={!e} aria-label="{r.name}: to t" onchange={(ev) => setWindow(r.id, 'toff', ev.currentTarget.value)} />
      <span>{unit.trim()}</span>
    </div>
    {#if !e}<p class="fan">Set how much first: the window is of the inhibition.</p>{/if}
  {/if}
  <div class="orow">
    <button type="button" class="tog" class:on={dosed(r.id)} role="switch" aria-checked={dosed(r.id)} aria-label="Dose response" onclick={() => onscenario(withDose(scenario, r.id, !dosed(r.id)), true)}></button>
    <span>Dose response</span>
  </div>
  <p class="fan">0, 25, 50, 75 and 100 %, each simulated and drawn on the cards as a dashed line labelled at its end; one dose response at a time.</p>
{/snippet}

<KnobRows
  {groups} label="experiments" {disabled} {options}
  hint="◆ the model as fitted"
  onedit={(id, v, commit) => onscenario(editExperiment(scenario, knobs, id, v), commit)}
/>

<style>
  .orow { display: flex; align-items: center; gap: 7px; white-space: nowrap; flex-wrap: wrap; }
  .num { width: 64px; background: var(--atlas-surface); color: var(--atlas-ink); border: 0; border-radius: 6px; box-shadow: inset 0 0 0 1px var(--atlas-border-strong); padding: 1px 7px; font: inherit; font-variant-numeric: tabular-nums; }
  .fan { margin: 0; color: var(--atlas-ink-3); font-size: 11.5px; line-height: 1.35; white-space: normal; }
  .tog { width: 30px; height: 17px; padding: 0; border: 0; border-radius: 999px; background: var(--atlas-surface); box-shadow: inset 0 0 0 1.5px var(--atlas-border-strong); position: relative; flex: none; cursor: pointer; }
  .tog::after { content: ''; position: absolute; left: 4px; top: 4px; width: 9px; height: 9px; background: var(--atlas-ink); transform: rotate(45deg); border-radius: 1.5px; }
  .tog.on { background: var(--atlas-change); box-shadow: none; }
  .tog.on::after { left: auto; right: 3px; top: 3px; width: 11px; height: 11px; border-radius: 50%; transform: none; background: var(--atlas-surface); }
  .tog:focus-visible { outline: 2px solid var(--atlas-accent); outline-offset: 2px; }
</style>
