<script lang="ts">
  // The network band in Cascade (graph.ts cascadeLayout): lanes Kinases | Sites | TF activity | mRNA | Protein, left to
  // right, each node a tile with its label and a sparkline of as fitted (solid) and your change (dashed) with the
  // playhead; change points tick as fitted from the sparkline's foot, your change from its top. The SVG is drawn for a
  // layout and its results; the time t changes attributes only (netFrame.ts). A node your change moves has a halo and
  // ▲ or ▼, its numbers only in the hover card. Colours are the atlas's tokens (atlas.css), so Slate and Midnight draw
  // one layout. Each lane stands on a faint rounded band, its swatch beside its title (Design A); a tile is ringed in
  // the accent where it is selected (the chosen entity, or the pick) and glows warm where your change knocks the kinase
  // out. The drawing is the layout 1 px to 1 px with a margin of PAD (netFrame.ts) on every side, under a 20 px
  // row of lane titles that stays on top when the band around it scrolls. Hover, pick and the cards: netView.svelte.ts.
  import { LANES } from './graph'
  import NetEdgeCard from './NetEdgeCard.svelte'
  import NetEdges from './NetEdges.svelte'
  import NetNode from './NetNode.svelte'
  import NetNodeCard from './NetNodeCard.svelte'
  import { curveRange, nodeId, PAD, SPARK_SCALE, sparkArea, sparkPath, tickXs, tickY, type NetProps } from './netFrame'
  import { NetView } from './netView.svelte'

  const props: NetProps = $props()
  const uid = $props.id()
  const view = new NetView(() => props, 'cascade', uid)

  const laneWidth = $derived(props.layout.width / LANES.length)
  /** a lane's band (Design A): a faint rounded column, the tiles' width and a gutter, under its title and its tiles */
  const bandW = $derived(Math.min(laneWidth - 8, 212))

  /** by node key: its sparkline on the range of both curves, and the x of its change points; absent: no curve */
  const sparks = $derived.by(() => {
    const { changepoints } = props
    // on the page's scale (scale.ts): the same times as the engine's results
    const fitted = props.scaled?.fitted ?? props.fitted, changed = props.scaled ? props.scaled.changed : props.changed
    const t0 = fitted.times[0], t1 = fitted.times[fitted.times.length - 1]
    return new Map(view.nodes.flatMap(({ n, box }) => {
      const range = curveRange(n, fitted, changed)
      if (!range || n.sbml_id === null) return []
      const a = sparkArea(box), fs = fitted.series.get(n.sbml_id), cs = changed?.series.get(n.sbml_id)
      return [[n.key, {
        fit: fs ? sparkPath(fitted.times, fs, a, t0, t1, range[0], range[1]) : '',
        chg: changed && cs ? sparkPath(changed.times, cs, a, t0, t1, range[0], range[1]) : '',
        ticks: [
          ...tickXs(changepoints?.get(`${n.key}:fitted`), fitted, a, t0, t1).map((x) => ({ x, curve: 'fitted' as const })),
          ...tickXs(changepoints?.get(`${n.key}:changed`), changed, a, t0, t1).map((x) => ({ x, curve: 'changed' as const })),
        ],
      }]] as const
    }))
  })
</script>

<div class="net-band cascade" style:width="{view.W}px" data-testid="net-cascade">
  <div class="bands" aria-hidden="true">
    {#each LANES as l, i (l.kind)}<span class:alt={i % 2 === 1} style:left="{PAD + i * laneWidth + (laneWidth - bandW) / 2}px" style:width="{bandW}px"></span>{/each}
  </div>
  <div class="lanes" aria-hidden="true" style:padding-left="{PAD}px">
    {#each LANES as l (l.kind)}<span style:width="{laneWidth}px"><i class="sw" style:background="var(--atlas-lane-{l.kind})"></i>{l.title}</span>{/each}
  </div>
  <div class="net-stage" bind:this={view.stage} style:height="{view.H}px">
    <svg bind:this={view.svg} width={view.W} height={view.H} viewBox="0 0 {view.W} {view.H}" role="group" aria-label="Network, Cascade: {view.nodes.length} nodes, {view.edges.length} edges">
      <rect class="net-bg" width={view.W} height={view.H} />
      <g transform="translate({PAD} {PAD})">
        <NetEdges {view} />
        {#each view.nodes as { n, i, box } (n.key)}
          {@const s = sparks.get(n.key)}
          {@const a = sparkArea(box)}
          <NetNode {view} {n} {i} {box}>
            {@const sel = props.selected?.has(n.key) ?? false}
            {@const ko = props.knocked?.has(n.key) ?? false}
            <rect id={nodeId(view.p, i, 'halo')} class="net-halo" x={box.x - 3} y={box.y - 3} width={box.w + 6} height={box.h + 6} rx="13" visibility="hidden" />
            {#if sel || ko}<rect class="glow" class:sel class:ko x={box.x - 3} y={box.y - 3} width={box.w + 6} height={box.h + 6} rx="13" />{/if}
            <rect class="tile" class:sel class:ko x={box.x} y={box.y} width={box.w} height={box.h} rx="11" />
            <text class="net-label" x={box.x + 10} y={box.y + 16}>{box.text}</text>
            {#if ko}<text class="ko-words" x={box.x + box.w - 22} y={box.y + 16}>knocked out</text>{/if}
            {#if s}
              <g transform="scale({1 / SPARK_SCALE})">
                <path class="fit" d={s.fit} />
                <path class="chg" d={s.chg} />
              </g>
              {#each s.ticks as { x, curve }, k (k)}
                {@const [y1, y2] = tickY(a, curve)}
                <line class="tick {curve}" x1={x} x2={x} {y1} {y2} />
              {/each}
            {:else}
              <text class="none" x={a.x} y={a.y + a.h / 2 + 3}>no value</text>
            {/if}
            <line id={nodeId(view.p, i, 'head')} class="head" y1={a.y} y2={a.y + a.h} visibility="hidden" />
          </NetNode>
        {/each}
      </g>
    </svg>
    {#if view.nodeHover}
      <NetNodeCard card={view.nodeHover.card} place={view.nodeHover.place} id={view.cardId} />
    {/if}
    <!-- the hover held as it was (each, not if): a card being taken away never reads a hover that is gone -->
    {#each view.edgeHover ? [view.edgeHover] : [] as h (h.edge)}
      <NetEdgeCard edge={h.edge} from={h.from} to={h.to} rows={h.rows} place={h.place} />
    {/each}
  </div>
</div>

<style>
  /* the lanes' bands, behind the titles and the drawing */
  .bands { position: absolute; inset: 0; pointer-events: none; }
  .bands span { position: absolute; top: 4px; bottom: 4px; border-radius: 14px; background: rgba(255, 255, 255, 0.03); }
  .bands span.alt { background: rgba(255, 255, 255, 0.018); }
  .lanes { display: flex; position: relative; z-index: 2; height: 20px; }
  .lanes span { display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-size: 12px; line-height: 20px; color: var(--atlas-ink-2); }
  .lanes .sw { width: 8px; height: 8px; border-radius: 2px; flex: none; }
  .net-stage { z-index: 1; }
  .net-bg { fill: transparent; }
  .tile { fill: var(--atlas-surface); stroke: var(--atlas-border-strong); stroke-width: 1.5; }
  .tile.ko { stroke: var(--atlas-change-border); }
  .tile.sel { fill: color-mix(in srgb, var(--atlas-accent) 12%, var(--atlas-surface)); stroke: var(--atlas-accent); }
  .glow { fill: none; stroke-width: 4; pointer-events: none; }
  .glow.ko { stroke: color-mix(in srgb, var(--atlas-up) 22%, transparent); }
  .glow.sel { stroke: color-mix(in srgb, var(--atlas-accent) 30%, transparent); }
  :global(.net-node:hover) .tile, :global(.net-node:focus-visible) .tile { stroke: var(--atlas-accent); stroke-width: 2; }
  .net-label { font-size: 13px; font-weight: 700; }
  .ko-words { font-size: 11px; font-weight: 700; fill: var(--atlas-up); text-anchor: end; }
  .net-halo { stroke-opacity: 0.32; }
  .none { font-size: 10px; fill: var(--atlas-ink-3); }
  /* the sparklines are drawn under scale(1 / SPARK_SCALE): 10 units to the px */
  .fit { fill: none; stroke: var(--atlas-fit); stroke-width: 14; }
  .chg { fill: none; stroke: var(--atlas-up); stroke-width: 14; stroke-dasharray: 40 30; }
  .tick { stroke-width: 1.2; }
  .tick.fitted { stroke: var(--atlas-ink-3); }
  .tick.changed { stroke: var(--atlas-up); }
  .head { stroke: var(--atlas-accent); stroke-width: 1; stroke-opacity: 0.6; }
</style>
