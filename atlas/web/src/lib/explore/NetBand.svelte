<script lang="ts">
  // The Explorer's network band: a bar (▸ Network, Cascade | SBGN, how many changes) and when open a one-line legend,
  // over the drawing (NetCascade.svelte or NetSbgn.svelte), laid out for the band's own size: the layout plus PAD on every
  // side, and in Cascade the 20 px row of lane titles. Closed, the bar alone.
  import { ENGINE_LABEL } from '../engine/engine'
  import type { SimResult } from '../engine/types'
  import type { EvidenceLookup } from './evidence'
  import { cascadeLayout, sbgnLayout, type Graph } from './graph'
  import NetCascade from './NetCascade.svelte'
  import { PAD, type NetStyle, type ScaledCurves, type Tolerance } from './netFrame'
  import NetSbgn from './NetSbgn.svelte'
  import { PANEL } from './panels'

  let { open, height, fill, style, changes, graph, fitted, fittedFrom, changed, scaled = null, t, tolerance, evidence, timeUnit, measuredAt, waiting, ontoggle, onstyle }: {
    open: boolean
    /** the open band's height in px, its bar included (ignored when `fill`) */
    height: number
    /** the curves are folded: the band takes the column's height */
    fill: boolean
    style: NetStyle
    /** how many changes the scenario has */
    changes: number
    graph: Graph | null
    fitted: SimResult | null
    fittedFrom: 'simulated' | 'stored'
    changed: SimResult | null
    /** as fitted and your change on the page's scale (cards.ts scaledCurves): the sparklines, levels and the node
     *  card's numbers; without it, the engine's amounts */
    scaled?: ScaledCurves | null
    t: number
    tolerance: Tolerance
    evidence: EvidenceLookup
    timeUnit: string | null
    measuredAt?: (nodeKey: string, t: number) => { t: number; value: number } | null
    /** why there is nothing to draw yet, or at all */
    waiting: string
    ontoggle: () => void
    onstyle: (s: NetStyle) => void
  } = $props()

  let bodyW = $state(0)
  let bodyH = $state(0)
  const LANE_ROW = 20
  const layout = $derived.by(() => {
    if (!graph || bodyW <= 0 || bodyH <= 0) return null
    const size = { width: Math.max(200, bodyW - 2 * PAD), height: Math.max(80, bodyH - 2 * PAD - (style === 'cascade' ? LANE_ROW : 0)) }
    return style === 'cascade' ? cascadeLayout(graph, size) : sbgnLayout(graph, size)
  })
  /** the page's scale in the legend's words: where a curve is a fold change, it is on this */
  const scaleName = $derived(scaled?.name ?? '')
  const count = $derived(changes === 0 ? 'no change' : `${changes} change${changes === 1 ? '' : 's'}`)
</script>

<section class="band" class:open class:fill={open && fill} style:height={open && !fill ? `${height}px` : undefined} style:--bar="{PANEL.bar}px" data-testid="net-band" id="explore-band" aria-label="Network">
  <div class="bar">
    <button type="button" class="fold ghost" aria-expanded={open} aria-controls="explore-band" data-testid="net-toggle" onclick={ontoggle}>{open ? '▾' : '▸'} Network</button>
    <span class="seg" role="group" aria-label="Network style">
      <button type="button" aria-pressed={style === 'cascade'} onclick={() => onstyle('cascade')}>Cascade</button>
      <button type="button" aria-pressed={style === 'sbgn'} onclick={() => onstyle('sbgn')}>SBGN</button>
    </span>
    <span class="count" class:some={changes > 0} data-testid="net-changes">{count}</span>
  </div>
  {#if open}
    <p class="legend" data-testid="net-legend">
      <span><svg width="18" height="8" aria-hidden="true"><line x1="1" x2="17" y1="4" y2="4" class="l-fit" /></svg>as fitted{fittedFrom === 'stored' ? ', stored trajectories' : ''}</span>
      {#if fittedFrom === 'simulated'}
        <span><svg width="18" height="8" aria-hidden="true"><line x1="1" x2="17" y1="4" y2="4" class="l-chg" /></svg>your change</span>
        <span class="muted">both {ENGINE_LABEL}</span>
      {/if}
      <span><svg width="8" height="12" aria-hidden="true"><line x1="4" x2="4" y1="0" y2="12" class="l-head" /></svg>playhead</span>
      {#if fittedFrom === 'simulated'}<span><span class="up">▲</span><span class="down">▼</span> higher / lower than as fitted</span>{/if}
      {#if scaled}<span class="muted" data-testid="net-scale">on {scaleName}</span>{/if}
    </p>
  {/if}
  {#if open}
    <div class="body" data-testid="net-scroll" data-scroll-panel bind:clientWidth={bodyW} bind:clientHeight={bodyH}>
      {#if layout && graph && fitted}
        {#if style === 'cascade'}
          <NetCascade {graph} {layout} {fitted} {changed} {scaled} {t} {tolerance} {evidence} {timeUnit} {measuredAt} />
        {:else}
          <NetSbgn {graph} {layout} {fitted} {changed} {scaled} {t} {tolerance} {evidence} {timeUnit} {measuredAt} />
        {/if}
      {:else}
        <p class="wait muted" role="status">{waiting}</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .band { display: flex; flex-direction: column; flex: none; min-height: 0; min-width: 0; height: var(--bar); background: var(--atlas-surface); border-bottom: 1px solid var(--atlas-border); }
  .band.fill { flex: 1; height: auto; }
  .bar { display: flex; align-items: center; gap: 10px; flex: none; height: var(--bar); box-sizing: border-box; padding: 0 12px; font-size: var(--pkv-text-sm); }
  .fold { padding: 2px 8px; font-weight: 700; color: var(--atlas-ink); }
  .seg > button { padding: 2px 10px; }
  .count { color: var(--atlas-ink-2); }
  .count.some { color: var(--atlas-change); font-weight: 700; }
  .bar > * { flex: none; white-space: nowrap; }
  .legend { flex: none; display: flex; align-items: center; gap: 14px; height: 22px; margin: 0; padding: 0 14px; color: var(--atlas-ink-2); font-size: var(--pkv-text-xs); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-top: 1px solid var(--atlas-border); }
  .legend > span { display: inline-flex; align-items: center; gap: 4px; }
  .l-fit { stroke: var(--atlas-ink-3); stroke-width: 1.6; }
  .l-chg { stroke: var(--atlas-change); stroke-width: 1.8; stroke-dasharray: 4 2; }
  .l-head { stroke: var(--atlas-accent); stroke-width: 1.2; }
  .up { color: var(--atlas-up); }
  .down { color: var(--atlas-down); }
  .body { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; background: var(--atlas-net-bg); }
  .wait { margin: 12px; }
</style>
