<script lang="ts">
  // The Explorer's network band: a bar (▸ Network, Cascade | SBGN, how many changes, "Show where the dynamics change")
  // and when open a legend, over the drawing (NetCascade.svelte or NetSbgn.svelte), laid out for the band's own size:
  // the layout plus PAD on every side, and in Cascade the 20 px row of lane titles. Closed, the bar alone. Change points
  // (changes.ts) tick Cascade's sparklines: as fitted's stand on the foot, your change's hang from the top. With Similar:
  // top k (the curves' SimilarTopK.svelte), the nodes it names stay bright and the rest is dimmed (`dim`), said in the
  // legend.
  import Info from '../ui/Info.svelte'
  import { ENGINE_LABEL } from '../engine/engine'
  import type { SimResult } from '../engine/types'
  import type { Change } from '../wasm/changepoints'
  import { legendWords } from './changes'
  import type { EvidenceLookup } from './evidence'
  import { cascadeLayout, sbgnLayout, type Graph } from './graph'
  import NetCascade from './NetCascade.svelte'
  import { PAD, type NetProps, type NetStyle, type ScaledCurves, type Tolerance } from './netFrame'
  import NetSbgn from './NetSbgn.svelte'
  import { PANEL } from './panels'
  import { contentRegion, fit, pan, pathBoxes, STEP, wheelFactor, zoomAt, type View } from './zoom'

  let { open, height, fill, style, changes, graph, fitted, fittedFrom, changed, scaled = null, t, tolerance, evidence, timeUnit, measuredAt, waiting, ontoggle, onstyle, cp = false, oncp = () => {}, changepoints = null, dim, dimWords = null, onpick = undefined, ondetach = undefined, selected = undefined, knocked = undefined }: {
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
    measuredAt?: NetProps['measuredAt']
    /** why there is nothing to draw yet, or at all */
    waiting: string
    ontoggle: () => void
    onstyle: (s: NetStyle) => void
    /** "Show where the dynamics change" is ticked (the link's cp=1, shared with the curves' tickbox) */
    cp?: boolean
    oncp?: (on: boolean) => void
    /** the model curves' change points, keyed <node key>:fitted | changed; their indices are the results' */
    changepoints?: ReadonlyMap<string, readonly Change[]> | null
    /** node keys drawn dim (Similar: top k keeps its nodes bright); absent: none */
    dim?: ReadonlySet<string>
    /** what the dimming means, for the legend */
    dimWords?: string | null
    /** a node picked in the drawing (a click, or Enter on it): the curves show it */
    onpick?: (nodeKeys: readonly string[]) => void
    /** to its own window (detach.svelte.ts); none where it is in one, or the browser cannot */
    ondetach?: () => void
    /** node keys drawn selected: the chosen entity's, or the pick */
    selected?: ReadonlySet<string>
    /** node keys of the kinases your change knocks out */
    knocked?: ReadonlySet<string>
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

  // ---------------------------------------------------------------- the view: fitted and centred, zoom and pan (zoom.ts)
  /** what is fitted: Cascade its whole drawing (with its row of lane titles), SBGN its glyphs */
  const region = $derived(layout ? contentRegion([...layout.nodes.values(), ...layout.edges.flatMap((e) => pathBoxes(e.d))], { x: 0, y: 0, w: layout.width + 2 * PAD, h: layout.height + 2 * PAD + (style === 'cascade' ? LANE_ROW : 0) }, PAD, style === 'cascade') : null)
  /** the visitor's own view; null: fitted (on load, a resize, another style or layout, and the fit button) */
  let own = $state<View | null>(null)
  const fitted0 = $derived(region ? fit(region, bodyW, bodyH) : { k: 1, x: 0, y: 0 })
  const view = $derived(own ?? fitted0)
  // another style or another graph: fitted again
  $effect(() => {
    void style
    void graph
    own = null
  })
  let body: HTMLDivElement | undefined = $state()
  const at = (e: { clientX: number; clientY: number }) => {
    const r = body!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }
  function onwheel(e: WheelEvent) {
    if (!layout) return
    e.preventDefault()
    const [px, py] = at(e)
    own = zoomAt(view, wheelFactor(e.deltaY, e.deltaMode), px, py)
  }
  const step = (f: number) => (own = zoomAt(view, f, bodyW / 2, bodyH / 2))
  /** the pointers down on the body: one drags (past 3 px, so a click on a node stays a click), two pinch */
  const down = new Map<number, { x: number; y: number }>()
  let dragged = false
  let pinch: { d: number; v: View; cx: number; cy: number } | null = null
  function onpointerdown(e: PointerEvent) {
    if (e.button !== 0 || (e.target as Element).closest('button, a, input')) return
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    dragged = false
    if (down.size === 2) {
      const [a, b] = [...down.values()]
      const [cx, cy] = at({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 })
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), v: view, cx, cy }
    }
  }
  function onpointermove(e: PointerEvent) {
    const last = down.get(e.pointerId)
    if (!last) return
    if (pinch && down.size === 2) {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const [a, b] = [...down.values()]
      own = zoomAt(pinch.v, Math.hypot(a.x - b.x, a.y - b.y) / (pinch.d || 1), pinch.cx, pinch.cy)
      return
    }
    const dx = e.clientX - last.x, dy = e.clientY - last.y
    if (!dragged && Math.hypot(dx, dy) < 3) return
    if (!dragged) {
      dragged = true
      body?.setPointerCapture(e.pointerId)
    }
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    own = pan(view, dx, dy)
  }
  function onpointerup(e: PointerEvent) {
    down.delete(e.pointerId)
    if (down.size < 2) pinch = null
  }
  /** a drag is not a click: the click that ends one picks nothing */
  function onclickcapture(e: MouseEvent) {
    if (!dragged) return
    e.stopPropagation()
    e.preventDefault()
    dragged = false
  }
  function onkey(e: KeyboardEvent) {
    if ((e.target as Element).closest('input, textarea, select')) return
    if (e.key === '+' || e.key === '=') step(STEP)
    else if (e.key === '-' || e.key === '_') step(1 / STEP)
    else if (e.key === '0') own = null
    else return
    e.preventDefault()
  }
</script>

<section class="band" class:open class:fill={open && fill} style:height={open && !fill ? `${height}px` : undefined} style:--bar="{PANEL.bar}px" data-testid="net-band" id="explore-band" aria-label="Network">
  <div class="bar">
    <button type="button" class="fold ghost" aria-expanded={open} aria-controls="explore-band" data-testid="net-toggle" title={open ? 'Fold the network' : 'Open the network'} onclick={ontoggle}>{open ? '▾' : '▸'} <span class:visually-hidden={open}>Network</span></button>
    <span class="seg" role="group" aria-label="Network style">
      <button type="button" aria-pressed={style === 'cascade'} onclick={() => onstyle('cascade')}>Cascade</button>
      <button type="button" aria-pressed={style === 'sbgn'} onclick={() => onstyle('sbgn')}>SBGN</button>
    </span>
    <!-- the model bar's pills show the changes; the count is for a reader, and in the folded bar -->
    <span class="count" class:some={changes > 0} class:visually-hidden={open} data-testid="net-changes">{count}</span>
    <!-- one tickbox for the page (the curves' line holds it); here only while the curves are hidden -->
    {#if fill}<label class="cp-toggle"><input type="checkbox" checked={cp} onchange={(e) => oncp(e.currentTarget.checked)} data-testid="net-cp-toggle" /> Show where the dynamics change</label>{/if}
      <!-- the legend in short on the bar (each line named), folded or open: it names the curves' lines too; in full, with
           the engine, the scale and the marks, under ⓘ -->
      <span class="key" data-testid="net-key">
        <!-- one legend for the band and the curves' cards (Design A): measured, as fitted, your change, what it moved -->
        <span><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="3" class="l-meas" /></svg>measured</span>
        <span><svg width="16" height="8" aria-hidden="true"><line x1="1" x2="15" y1="4" y2="4" class="l-fit" /></svg>as fitted</span>
        {#if fittedFrom === 'simulated'}<span><svg width="16" height="8" aria-hidden="true"><line x1="1" x2="15" y1="4" y2="4" class="l-chg" /></svg>your change</span>
          <span><span class="up" aria-hidden="true">▲</span>moved by your change</span>{/if}
        {#if dim && dimWords}<span class="sim" data-testid="net-sim">{dimWords}</span>{/if}
        {#if ondetach}<button type="button" class="ghost detach" aria-label="Open the network in its own window" title="Open in its own window" data-testid="detach-net" onclick={ondetach}>⧉</button>{/if}
        <Info label="About the network's drawing" testid="net-info">
          <span class="legend" data-testid="net-legend">
      <span><svg width="18" height="8" aria-hidden="true"><line x1="1" x2="17" y1="4" y2="4" class="l-fit" /></svg>as fitted{fittedFrom === 'stored' ? ', stored trajectories' : ''}</span>
      {#if fittedFrom === 'simulated'}
        <span><svg width="18" height="8" aria-hidden="true"><line x1="1" x2="17" y1="4" y2="4" class="l-chg" /></svg>your change</span>
        <span class="muted">both {ENGINE_LABEL}</span>
      {/if}
      <span><svg width="8" height="12" aria-hidden="true"><line x1="4" x2="4" y1="0" y2="12" class="l-head" /></svg>playhead</span>
      {#if fittedFrom === 'simulated'}<span><span class="up">▲</span><span class="down">▼</span> higher / lower than as fitted</span>{/if}
      {#if scaled}<span class="muted" data-testid="net-scale">on {scaleName}</span>{/if}
      {#if cp && style === 'cascade'}
        <span data-testid="net-cp-legend"><svg width="8" height="12" aria-hidden="true"><line x1="1" x2="7" y1="11.5" y2="11.5" class="l-base" /><line x1="4" x2="4" y1="6" y2="11.5" class="l-cpf" /></svg>{legendWords('fitted')}</span>
        {#if changed}<span data-testid="net-cp-legend"><svg width="8" height="12" aria-hidden="true"><line x1="1" x2="7" y1="0.5" y2="0.5" class="l-base" /><line x1="4" x2="4" y1="0.5" y2="6" class="l-cpc" /></svg>{legendWords('changed')}</span>{/if}
      {:else if cp}
        <span class="muted">change points are ticked in Cascade</span>
      {/if}
    </span>
        </Info>
      </span>
  </div>
  {#if open}
    <!-- the drawing, fitted and centred; wheel or pinch zooms, a drag pans, + − 0 on the keyboard; the buttons at its foot -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="body" data-testid="net-scroll" role="region" aria-label="Network drawing: wheel or pinch to zoom, drag to pan, + − 0 on the keyboard" tabindex="0" bind:this={body} bind:clientWidth={bodyW} bind:clientHeight={bodyH}
      {onwheel} {onpointerdown} {onpointermove} {onpointerup} onpointercancel={onpointerup} onclickcapture={onclickcapture} onkeydown={onkey}>
      {#if layout && graph && fitted}
        <div class="zoomer" data-testid="net-zoomer" data-k={view.k.toFixed(3)} style:transform="translate({view.x}px, {view.y}px) scale({view.k})">
          {#if style === 'cascade'}
            <NetCascade {graph} {layout} {fitted} {changed} {scaled} {t} {tolerance} {evidence} {timeUnit} {measuredAt} {dim} {selected} {knocked} zoom={view.k} {onpick} changepoints={cp ? (changepoints ?? undefined) : undefined} />
          {:else}
            <NetSbgn {graph} {layout} {fitted} {changed} {scaled} {t} {tolerance} {evidence} {timeUnit} {measuredAt} {dim} {selected} {knocked} zoom={view.k} {onpick} />
          {/if}
        </div>
        <span class="zoom" role="group" aria-label="Zoom the network">
          <button type="button" class="ghost" aria-label="Zoom in" title="Zoom in (+)" data-testid="net-zoom-in" onclick={() => step(STEP)}>+</button>
          <button type="button" class="ghost" aria-label="Zoom out" title="Zoom out (−)" data-testid="net-zoom-out" onclick={() => step(1 / STEP)}>−</button>
          <button type="button" class="ghost" aria-label="Fit the network to the band" title="Fit (0)" aria-pressed={own === null} data-testid="net-zoom-fit" onclick={() => (own = null)}>⤢</button>
        </span>
      {:else}
        <p class="wait muted" role="status">{waiting}</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .band { display: flex; flex-direction: column; flex: none; min-height: 0; min-width: 0; height: var(--bar); background: var(--atlas-surface); border-bottom: 1px solid var(--atlas-border); }
  /* open: the bar is the drawing's top row, on its ground (Design A's overlays) */
  .band.open { background: var(--atlas-net-bg); }
  .band.open .bar { padding: 0 14px 0 10px; }
  .band.fill { flex: 1; height: auto; }
  .bar { display: flex; align-items: center; gap: 10px; flex: none; height: var(--bar); box-sizing: border-box; padding: 0 12px; font-size: var(--pkv-text-sm); }
  .fold { padding: 2px 8px; font-weight: 700; color: var(--atlas-ink); }
  .seg > button { padding: 3px 12px; font-size: 13px; }
  .fold { min-width: 26px; }
  .count { color: var(--atlas-ink-2); }
  .count.some { color: var(--atlas-change); font-weight: 700; }
  .bar > * { flex: none; white-space: nowrap; }
  /* the full legend, under ⓘ: one entry a line */
  .legend { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
  .legend > :global(span) { display: inline-flex; align-items: center; gap: 4px; }
  /* the short key, at the bar's end; the dimming's words wrap where the bar is narrow */
  .bar > .key { margin-left: auto; flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 4px 14px; flex-wrap: wrap; justify-content: flex-end; font-size: 12.5px; color: var(--atlas-ink-2); white-space: normal; }
  .key > span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .key > span.sim { white-space: normal; }
  .detach { padding: 0 6px; font-size: 0.95rem; line-height: 1.2; color: var(--atlas-ink-3); }
  /* in the small size: where the bar is narrow its words go on two lines, inside the bar, never cut */
  .bar > .cp-toggle { flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 4px; color: var(--atlas-ink-2); font-size: var(--pkv-text-xs); white-space: normal; line-height: 1.15; }
  .l-base { stroke: var(--atlas-border-strong); stroke-width: 1; }
  .l-cpf { stroke: var(--atlas-ink-3); stroke-width: 1.2; }
  .l-cpc { stroke: var(--atlas-up); stroke-width: 1.2; }
  .l-fit { stroke: var(--atlas-fit); stroke-width: 1.8; }
  .l-meas { fill: none; stroke: var(--atlas-meas); stroke-width: 1.4; }
  .l-chg { stroke: var(--atlas-up); stroke-width: 1.8; stroke-dasharray: 4 2; }
  .l-head { stroke: var(--atlas-accent); stroke-width: 1.2; }
  .up { color: var(--atlas-up); }
  .down { color: var(--atlas-down); }
  .body { position: relative; flex: 1; min-height: 0; overflow: hidden; background: var(--atlas-net-bg); touch-action: none; cursor: grab; }
  .body:active { cursor: grabbing; }
  .zoomer { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  .zoom { position: absolute; right: 12px; bottom: 12px; display: inline-flex; gap: 6px; }
  .zoom > button { width: 28px; height: 28px; padding: 0; border-radius: 8px; border: 1px solid var(--atlas-border-strong); background: var(--atlas-surface); color: var(--atlas-ink-2); font-size: 0.95rem; line-height: 1; }
  .zoom > button[aria-pressed] { background: var(--atlas-surface); color: var(--atlas-ink-2); }
  .zoom > button[aria-pressed='true'] { color: var(--atlas-accent); }
  .wait { margin: 12px; }
</style>
