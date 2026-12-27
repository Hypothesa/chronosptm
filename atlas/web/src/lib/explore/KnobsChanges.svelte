<script lang="ts">
  // The Changes tab: every change of your scenario in words (knobrows.ts changeItems), each with its reset, Reset all
  // and Copy link; then the distance to the measured data (distance.ts), computed by the atlas: per entity and in total, as
  // fitted → your change, with the points compared and the measured values left out, by reason.
  import { DISTANCE_WORDS } from '../data/words'
  import type { Knobs } from '../engine/types'
  import { fmtDistance, type Distance, type Distances } from './distance'
  import { changeItems } from './knobrows'
  import type { Scenario } from './scenario'

  let { knobs, scenario, name, entityName, fitted, changed, why = null, onscenario, onshare, cards = false }: {
    knobs: Knobs
    scenario: Scenario
    name: (id: string) => string
    /** an export entity's name in words */
    entityName: (entityId: string, kind: string) => string
    /** the distance as fitted and of your change; null while it is computed or where there is none */
    fitted: Distances | null
    changed: Distances | null
    /** why there is no distance */
    why?: string | null
    onscenario: (next: Scenario, commit: boolean) => void
    /** copy the link of this view (the page's Share) */
    onshare: () => void
    /** Design A's look (the Explorer only; Zen never passes it): each change a warm card with its ×, Share this change
     *  and Reset, the distances as a list */
    cards?: boolean
  } = $props()

  const NONE: Scenario = { experiments: [], params: {} }
  const items = $derived(changeItems(scenario, knobs, name))
  const fmt = (d: Distance | null | undefined) => (d ? fmtDistance(d.rss) : '–')
  const changedOf = (id: string, kind: string) => changed?.entities.find((e) => e.entity_id === id && e.entity_kind === kind) ?? null
  const reasons = $derived(fitted?.total.reasons ?? [])
</script>

<div class="changes" class:cards>
  {#if cards}<h4 class="yours">Your change{items.length === 1 ? '' : 's'}</h4>{/if}
  {#if items.length && cards}
    <ol class="list">
      {#each items as it (it.key)}
        <li class="pill">
          <span data-testid="change-text">{it.text}</span>
          <button type="button" class="ghost x" aria-label="Reset: {it.text}" title="Reset this change" onclick={() => onscenario(it.without, true)}>×</button>
        </li>
      {/each}
    </ol>
  {:else if items.length}
    <ol class="list">
      {#each items as it (it.key)}
        <li>
          <span data-testid="change-text">{it.text}</span>
          <button type="button" class="ghost reset" aria-label="Reset: {it.text}" title="Reset this change" onclick={() => onscenario(it.without, true)}>Reset</button>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="muted">No change: the model as fitted.</p>
  {/if}
  {#if cards}
    <div class="acts">
      <button type="button" class="primary share" title="Copy the link of this view: your changes are in it" onclick={onshare}>Share this change{items.length === 1 ? '' : 's'}</button>
      <button type="button" class="tonal" aria-label="Reset all" disabled={!items.length} onclick={() => onscenario(NONE, true)}>Reset</button>
    </div>
  {:else}
  <div class="acts">
    <button type="button" class="tonal" disabled={!items.length} onclick={() => onscenario(NONE, true)}>Reset all</button>
    <button type="button" class="tonal" title="Copy the link of this view: your changes are in it" onclick={onshare}>Copy link</button>
  </div>
  {/if}

  <section class="dist" data-testid="distances" aria-label="Distance to the measured data">
    <h4>Distance to the measured data</h4>
    {#snippet how()}<p class="how" data-testid="distance-words">{DISTANCE_WORDS}, in this browser from the curves drawn: nothing is interpolated; a null or a value that is not finite is left out and counted.</p>{/snippet}
    {#if cards}<details class="def"><summary>How it is measured (computed by the atlas)</summary>{@render how()}</details>{:else}{@render how()}{/if}
    {#if fitted}
      <table>
        <thead><tr><th scope="col">entity</th><th scope="col">as fitted</th><th scope="col">your change</th><th scope="col">n</th></tr></thead>
        <tbody>
          {#each fitted.entities as e (`${e.entity_id} ${e.entity_kind}`)}
            {@const c = changedOf(e.entity_id, e.entity_kind)}
            <tr title={e.left_out ? `${e.left_out} measured value${e.left_out === 1 ? '' : 's'} left out` : undefined}>
              <th scope="row">{entityName(e.entity_id, e.entity_kind)}</th>
              <td>{fmt(e)}</td>
              <td class:on={!!c}>{changed ? fmt(c) : '–'}</td>
              <td>{e.n}<small>{e.left_out ? ` · ${e.left_out} left out` : ''}</small></td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr data-testid="distance-total">
            <th scope="row">all {fitted.entities.length} entit{fitted.entities.length === 1 ? 'y' : 'ies'}</th>
            <td>{fmt(fitted.total)}</td>
            <td class:on={!!changed}>{changed ? fmt(changed.total) : '–'}</td>
            <td>{fitted.total.n}</td>
          </tr>
        </tfoot>
      </table>
      {#if changed && changed.total.n !== fitted.total.n}
        <p class="how">Your change is compared on {changed.total.n} points, as fitted on {fitted.total.n}: the totals are of different points.</p>
      {/if}
      {#if fitted.total.left_out}
        <details>
          <summary>{fitted.total.left_out} measured value{fitted.total.left_out === 1 ? '' : 's'} left out</summary>
          <ul>
            {#each reasons as r (r.reason)}<li>{r.count}: {r.reason}</li>{/each}
          </ul>
        </details>
      {/if}
      {#if !changed}<p class="how">“your change”: no change is simulated.</p>{/if}
    {:else}
      <p class="muted">{why ?? 'The distance is being computed…'}</p>
    {/if}
  </section>
</div>

<style>
  .changes { display: flex; flex-direction: column; gap: 8px; }
  .list { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .list li { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 8px; background: var(--atlas-surface-2); font-size: 12.5px; color: var(--atlas-ink); }
  .list li span { flex: 1; min-width: 0; }
  .reset { padding: 1px 8px; font-size: 11.5px; }
  .acts { display: flex; gap: 6px; }
  .acts button { padding: 3px 10px; }
  .dist { border-top: 1px solid var(--atlas-border); padding-top: 8px; }
  h4 { margin: 0 0 4px; font-size: 12.5px; color: var(--atlas-ink); }
  .how { margin: 0 0 6px; font-size: 11px; line-height: 1.35; color: var(--atlas-ink-3); }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; font-variant-numeric: tabular-nums; }
  th, td { padding: 3px 4px; text-align: right; border-bottom: 1px solid var(--atlas-border); color: var(--atlas-ink-2); }
  th[scope='row'], thead th:first-child { text-align: left; font-weight: 400; color: var(--atlas-ink); overflow-wrap: anywhere; }
  thead th { font-weight: 700; color: var(--atlas-ink-3); }
  tfoot th, tfoot td { font-weight: 700; color: var(--atlas-ink); border-bottom: 0; }
  td.on { color: var(--atlas-change); }
  /* Design A (cards): the change a warm card, the actions a row, the distances a quiet list, moved values warm */
  .yours { margin: 0; font-size: 14px; }
  .cards .pill { padding: 10px 8px 10px 14px; border-radius: 12px; background: var(--atlas-change-soft); border: 1px solid var(--atlas-change-border); font-size: 13.5px; font-weight: 700; color: var(--atlas-up); }
  .cards .x { padding: 0 8px; font-size: 16px; line-height: 1.2; color: var(--atlas-up); }
  .cards .acts { gap: 8px; }
  .cards .acts button { padding: 7px 14px; }
  .cards .acts .share { flex: 1; }
  .cards .dist { margin: 4px -12px 0; padding: 10px 12px 0; }
  .cards h4 { font-weight: 400; color: var(--atlas-ink-3); font-size: 13px; }
  .cards table { font-size: 13px; }
  .cards th, .cards td { padding: 8px 4px; }
  .cards thead th { font-weight: 400; font-size: 11.5px; white-space: nowrap; }
  .cards td small { display: block; }
  .def { margin: 0 0 6px; }
  .def summary { cursor: pointer; color: var(--atlas-ink-3); }
  .cards td.on { color: var(--atlas-up); }
  details { font-size: 11px; color: var(--atlas-ink-2); margin-top: 4px; }
  details ul { margin: 4px 0 0; padding-left: 16px; }
</style>
