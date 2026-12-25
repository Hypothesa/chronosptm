<script lang="ts">
  // The network band in Cascade (graph.ts cascadeLayout): lanes Kinases | Sites | TF activity | mRNA | Protein, left to
  // right, each node a tile with its label and a sparkline of as fitted (solid) and your change (dashed) with the
  // playhead. The SVG is drawn for a layout and its results; the time t changes attributes only (netFrame.ts). A node
  // your change moves has a halo and ▲ or ▼, its numbers only in the hover card. Colours are the atlas's tokens
  // (atlas.css), so Slate and Midnight draw one layout. The drawing is the layout 1 px to 1 px with a margin of PAD
  // (netFrame.ts) on every side, under a 20 px row of lane titles that stays on top when the band around it scrolls.
  import { LANES } from './graph'
  import NetEdgeCard from './NetEdgeCard.svelte'
  import {
    applyFrame, cardStyle, curveRange, drawnEdges, drawnNodes, edgeId, frameAttrs, KIND_WORD, PAD, markPath, nodeCard, nodeId, SPARK_SCALE, sparkArea, sparkPath, tickXs,
    type NetProps,
  } from './netFrame'

  let { graph, layout, fitted, changed, t, tolerance, evidence, timeUnit, dim, changepoints, measuredAt, onhover, onpick }: NetProps = $props()

  const uid = $props.id()
  const p = `net-${uid}`
  let svg: SVGSVGElement | undefined = $state()
  let stage: HTMLDivElement | undefined = $state()

  /** the drawing: the layout with a margin of PAD for the halo and the ▲ or ▼ of a node on its edge */
  const W = $derived(layout.width + 2 * PAD)
  const H = $derived(layout.height + 2 * PAD)
  const nodes = $derived(drawnNodes(graph, layout))
  const edges = $derived(drawnEdges(graph, layout))
  const laneWidth = $derived(layout.width / LANES.length)
  const t0 = $derived(fitted.times[0])
  const t1 = $derived(fitted.times[fitted.times.length - 1])

  /** by node key: its sparkline on the range of both curves, and the x of its change points; absent: no curve */
  const sparks = $derived(new Map(nodes.flatMap(({ n, box }) => {
    const range = curveRange(n, fitted, changed)
    if (!range || n.sbml_id === null) return []
    const a = sparkArea(box), fs = fitted.series.get(n.sbml_id), cs = changed?.series.get(n.sbml_id)
    return [[n.key, {
      fit: fs ? sparkPath(fitted.times, fs, a, t0, t1, range[0], range[1]) : '',
      chg: changed && cs ? sparkPath(changed.times, cs, a, t0, t1, range[0], range[1]) : '',
      fitTicks: tickXs(changepoints?.get(`${n.key}:fitted`), fitted, a, t0, t1),
      chgTicks: tickXs(changepoints?.get(`${n.key}:changed`), changed, a, t0, t1),
    }]] as const
  })))

  $effect(() => {
    const frame = frameAttrs(layout, fitted, changed, t, { graph, prefix: p, style: 'cascade', tolerance, dim })
    if (svg) applyFrame(svg, frame)
  })

  // ---------------------------------------------------------------- hover and pick
  let hover: { node: number } | { edge: number; x: number; y: number } | null = $state(null)
  const enter = (i: number) => {
    hover = { node: i }
    onhover?.({ node: graph.nodes[i].key })
  }
  const leave = () => {
    if (hover === null) return
    hover = null
    onhover?.(null)
  }
  function edgeMove(e: PointerEvent) {
    const at = (e.target as Element).getAttribute('data-edge')
    if (at === null || !stage || (hover && 'edge' in hover && hover.edge === +at)) return
    const r = stage.getBoundingClientRect()
    hover = { edge: +at, x: e.clientX - r.left, y: e.clientY - r.top }
    const edge = edges[+at]?.edge
    if (edge) onhover?.({ edge })
  }
  function pickKey(e: KeyboardEvent, key: string) {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    onpick?.(key)
  }
  const marker = (sign: number | undefined) => (sign === undefined || sign === 0 ? undefined : `url(#${p}-${sign > 0 ? 'pos' : 'neg'})`)

  const nodeHover = $derived.by(() => {
    if (!hover || !('node' in hover)) return null
    const n = graph.nodes[hover.node], box = n && layout.nodes.get(n.key)
    return box ? { box, card: nodeCard(n, fitted, changed, t, { tolerance, timeUnit, measuredAt }) } : null
  })
  const edgeHover = $derived.by(() => {
    if (!hover || !('edge' in hover)) return null
    const edge = edges[hover.edge]?.edge
    return edge ? { edge, rows: evidence(edge), place: cardStyle({ x: hover.x, y: hover.y, w: 0, h: 0 }, W, H) } : null
  })
  const byKey = $derived(new Map(graph.nodes.map((n) => [n.key, n])))
</script>

<div class="net" style:width="{W}px" data-testid="net-cascade">
  <div class="lanes" aria-hidden="true" style:padding-left="{PAD}px">
    {#each LANES as l (l.kind)}<span style:width="{laneWidth}px">{l.title}</span>{/each}
  </div>
  <div class="stage" bind:this={stage} style:height="{H}px">
    <svg bind:this={svg} width={W} height={H} viewBox="0 0 {W} {H}" role="group" aria-label="Network, Cascade: {nodes.length} nodes, {edges.length} edges">
      <defs>
        <marker id="{p}-pos" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="9" markerHeight="9" orient="auto" markerUnits="userSpaceOnUse"><path class="m-pos" d="M1,1.5 L11,6 L1,10.5 Z" /></marker>
        <marker id="{p}-neg" viewBox="0 0 12 12" refX="7" refY="6" markerWidth="11" markerHeight="11" orient="auto" markerUnits="userSpaceOnUse"><path class="m-neg" d="M7,0.5 L7,11.5" /></marker>
      </defs>
      <rect class="bg" width={W} height={H} />
      <g transform="translate({PAD} {PAD})">
        {#each LANES as l, i (l.kind)}
          {#if i % 2}<rect class="stripe" x={i * laneWidth} y={-PAD} width={laneWidth} height={H} />{/if}
        {/each}
        <!-- svelte-ignore a11y_no_static_element_interactions (an edge's card is a pointer hover over the drawing; the nodes take the keyboard) -->
        <g class="edges" onpointermove={edgeMove} onpointerleave={leave}>
          {#each edges as { j, d, edge } (j)}
            <g id={edgeId(p, j)} class="edge" class:hot={hover !== null && 'edge' in hover && hover.edge === j}>
              <path class="line" {d} marker-end={marker(edge?.sign)} />
              <path class="hit" {d} data-edge={j} />
            </g>
          {/each}
        </g>
        {#each nodes as { n, i, box } (n.key)}
          {@const s = sparks.get(n.key)}
          {@const a = sparkArea(box)}
          <g id={nodeId(p, i)} class="node" role="button" tabindex="0" aria-label="{n.label ?? n.id}, {KIND_WORD[n.kind]}"
            aria-describedby={hover !== null && 'node' in hover && hover.node === i ? `${p}-card` : undefined}
            onpointerenter={() => enter(i)} onpointerleave={leave} onfocus={() => enter(i)} onblur={leave}
            onclick={() => onpick?.(n.key)} onkeydown={(e) => pickKey(e, n.key)}>
            <rect id={nodeId(p, i, 'halo')} class="halo" x={box.x - 4} y={box.y - 4} width={box.w + 8} height={box.h + 8} rx="12" visibility="hidden" />
            <rect class="tile" x={box.x} y={box.y} width={box.w} height={box.h} rx="8" />
            <text class="label" x={box.x + 6} y={box.y + 15}>{box.text}</text>
            {#if s}
              <g transform="scale({1 / SPARK_SCALE})">
                <path class="fit" d={s.fit} />
                <path class="chg" d={s.chg} />
              </g>
              {#each s.fitTicks as x, k (k)}<line class="tick fit-tick" x1={x} x2={x} y1={a.y + a.h - 5} y2={a.y + a.h} />{/each}
              {#each s.chgTicks as x, k (k)}<line class="tick chg-tick" x1={x} x2={x} y1={a.y + a.h - 5} y2={a.y + a.h} />{/each}
            {:else}
              <text class="none" x={a.x} y={a.y + a.h / 2 + 3}>no value</text>
            {/if}
            <line id={nodeId(p, i, 'head')} class="head" y1={a.y} y2={a.y + a.h} visibility="hidden" />
            <path id={nodeId(p, i, 'up')} class="mark up" d={markPath(box, 1)} visibility="hidden" />
            <path id={nodeId(p, i, 'down')} class="mark down" d={markPath(box, -1)} visibility="hidden" />
          </g>
        {/each}
      </g>
    </svg>
    {#if nodeHover}
      <div class="net-card" role="tooltip" id="{p}-card" style={cardStyle({ ...nodeHover.box, x: nodeHover.box.x + PAD, y: nodeHover.box.y + PAD }, W, H)} data-testid="net-node-card">
        <h5>{nodeHover.card.title} <span class="kind">{nodeHover.card.kind}</span></h5>
        <table>
          <tbody>
            {#each nodeHover.card.rows as r (r.label)}
              <tr><td>{r.label}</td><td class="num">{r.value}{#if r.dir}<span class={r.dir > 0 ? 'up' : 'down'} role="img" aria-label={r.dir > 0 ? 'higher than as fitted' : 'lower than as fitted'}>{r.dir > 0 ? '▲' : '▼'}</span>{/if}</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    {#if edgeHover}
      <NetEdgeCard edge={edgeHover.edge} from={byKey.get(edgeHover.edge.from)} to={byKey.get(edgeHover.edge.to)} rows={edgeHover.rows} place={edgeHover.place} />
    {/if}
  </div>
</div>

<style>
  .net { position: relative; font-family: var(--pkv-font); background: var(--atlas-net-bg); }
  .lanes { display: flex; position: sticky; top: 0; z-index: 2; height: 20px; background: var(--atlas-net-bg); }
  .lanes span { text-align: center; font-size: 11px; font-weight: 700; line-height: 20px; color: var(--atlas-ink-3); }
  .lanes span:nth-child(even) { background: var(--atlas-surface-2); }
  .stage { position: relative; }
  svg { display: block; }
  .bg { fill: var(--atlas-net-bg); }
  .stripe { fill: var(--atlas-surface-2); }
  .line { fill: none; stroke: var(--atlas-glyph); stroke-opacity: 0.5; stroke-width: 1.2; }
  .hit { fill: none; stroke: transparent; stroke-width: 10; pointer-events: stroke; }
  .edge.hot .line { stroke: var(--atlas-accent); stroke-opacity: 1; stroke-width: 2.4; }
  .m-pos { fill: var(--atlas-net-bg); stroke: var(--atlas-glyph); stroke-width: 1.3; }
  .m-neg { fill: none; stroke: var(--atlas-glyph); stroke-width: 2.4; }
  .node { cursor: pointer; outline: none; }
  .tile { fill: var(--atlas-surface); stroke: var(--atlas-border-strong); stroke-width: 1; }
  .node:hover .tile, .node:focus-visible .tile { stroke: var(--atlas-accent); stroke-width: 2; }
  .label { font-size: 11px; fill: var(--atlas-ink); }
  .none { font-size: 10px; fill: var(--atlas-ink-3); }
  /* the sparklines are drawn under scale(1 / SPARK_SCALE): 10 units to the px */
  .fit { fill: none; stroke: var(--atlas-ink-3); stroke-width: 12; }
  .chg { fill: none; stroke: var(--atlas-change); stroke-width: 15; stroke-dasharray: 40 20; }
  .tick { stroke-width: 1.2; }
  .fit-tick { stroke: var(--atlas-ink-3); }
  .chg-tick { stroke: var(--atlas-change); }
  .head { stroke: var(--atlas-accent); stroke-width: 1; }
  .halo { fill: none; stroke-opacity: 0.55; pointer-events: none; }
  .halo:global([data-dir='up']) { stroke: var(--atlas-halo-up); }
  .halo:global([data-dir='down']) { stroke: var(--atlas-halo-down); }
  .mark { stroke: var(--atlas-net-bg); stroke-width: 1.5; paint-order: stroke; }
  .mark.up { fill: var(--atlas-up); }
  .mark.down { fill: var(--atlas-down); }
</style>
