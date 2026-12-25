<script lang="ts">
  // The network band in SBGN Activity Flow glyphs (graph.ts sbgnLayout): kinases and TF activities as activity boxes,
  // proteins as macromolecules, mRNA as nucleic acid features, sites as ellipses over their protein; positive influence
  // an open arrow, negative a bar. A glyph's level bar (a site's ring) shows its value at t on the range of both
  // curves. The SVG is drawn for a layout and its results; the time t changes attributes only (netFrame.ts). A node
  // your change moves has a halo and ▲ or ▼, its numbers only in the hover card. Colours are the atlas's tokens
  // (atlas.css), so Slate and Midnight draw one layout. The drawing is the layout 1 px to 1 px with a margin of PAD
  // (netFrame.ts) on every side; the band around it scrolls.
  import type { Box } from './graph'
  import NetEdgeCard from './NetEdgeCard.svelte'
  import {
    applyFrame, cardStyle, curveRange, drawnEdges, drawnNodes, edgeId, frameAttrs, KIND_WORD, PAD, levelBar, markPath, nodeCard, nodeId, ringPath,
    type NetProps,
  } from './netFrame'

  // change points are ticked on Cascade's sparklines only: SBGN draws no curve
  let { graph, layout, fitted, changed, t, tolerance, evidence, timeUnit, dim, measuredAt, onhover, onpick }: NetProps = $props()

  const uid = $props.id()
  const p = `net-${uid}`
  let svg: SVGSVGElement | undefined = $state()
  let stage: HTMLDivElement | undefined = $state()

  /** the drawing: the layout with a margin of PAD for the halo and the ▲ or ▼ of a node on its edge */
  const W = $derived(layout.width + 2 * PAD)
  const H = $derived(layout.height + 2 * PAD)
  const nodes = $derived(drawnNodes(graph, layout))
  const edges = $derived(drawnEdges(graph, layout))
  /** the nodes with a curve: they have a level (its track is drawn) */
  const leveled = $derived(new Set(nodes.filter(({ n }) => curveRange(n, fitted, changed)).map(({ n }) => n.key)))

  $effect(() => {
    const frame = frameAttrs(layout, fitted, changed, t, { graph, prefix: p, style: 'sbgn', tolerance, dim })
    if (svg) applyFrame(svg, frame)
  })

  /** the corner radius of a glyph: an activity box is square, a macromolecule rounded */
  const RX: Record<string, number> = { kinase: 3, tf: 3, protein: 10, mrna: 8 }
  /** a nucleic acid feature: square on top, rounded at the foot */
  const nucleic = (b: Box, r = 8) =>
    `M ${b.x} ${b.y} h ${b.w} v ${b.h - r} a ${r} ${r} 0 0 1 ${-r} ${r} h ${-(b.w - 2 * r)} a ${r} ${r} 0 0 1 ${-r} ${-r} Z`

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

<div class="net" style:width="{W}px" data-testid="net-sbgn">
  <div class="stage" bind:this={stage} style:height="{H}px">
    <svg bind:this={svg} width={W} height={H} viewBox="0 0 {W} {H}" role="group" aria-label="Network, SBGN: {nodes.length} nodes, {edges.length} edges">
      <defs>
        <marker id="{p}-pos" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="10" markerHeight="10" orient="auto" markerUnits="userSpaceOnUse"><path class="m-pos" d="M1,1.5 L11,6 L1,10.5 Z" /></marker>
        <marker id="{p}-neg" viewBox="0 0 12 12" refX="7" refY="6" markerWidth="12" markerHeight="12" orient="auto" markerUnits="userSpaceOnUse"><path class="m-neg" d="M7,0.5 L7,11.5" /></marker>
        <linearGradient id="{p}-lv" x1="0" x2="1"><stop class="lv1" offset="0" /><stop class="lv2" offset="1" /></linearGradient>
      </defs>
      <rect class="bg" width={W} height={H} />
      <g transform="translate({PAD} {PAD})">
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
          {@const cx = box.x + box.w / 2}
          {@const cy = box.y + box.h / 2}
          {@const bar = levelBar(box)}
          <g id={nodeId(p, i)} class="node {n.kind}" role="button" tabindex="0" aria-label="{n.label ?? n.id}, {KIND_WORD[n.kind]}"
            aria-describedby={hover !== null && 'node' in hover && hover.node === i ? `${p}-card` : undefined}
            onpointerenter={() => enter(i)} onpointerleave={leave} onfocus={() => enter(i)} onblur={leave}
            onclick={() => onpick?.(n.key)} onkeydown={(e) => pickKey(e, n.key)}>
            {#if n.kind === 'site'}
              <ellipse id={nodeId(p, i, 'halo')} class="halo" {cx} {cy} rx={box.w / 2 + 5} ry={box.h / 2 + 5} visibility="hidden" />
              <ellipse class="glyph" {cx} {cy} rx={box.w / 2} ry={box.h / 2} />
              <path id={nodeId(p, i, 'level')} class="ring" d={ringPath(box)} pathLength="100" stroke-dasharray="0 100" visibility="hidden" />
              <text class="label" x={cx} y={cy + 4}>{box.text}</text>
            {:else}
              <rect id={nodeId(p, i, 'halo')} class="halo" x={box.x - 4} y={box.y - 4} width={box.w + 8} height={box.h + 8} rx={(RX[n.kind] ?? 3) + 4} visibility="hidden" />
              {#if n.kind === 'mrna'}
                <path class="glyph" d={nucleic(box)} />
              {:else}
                <rect class="glyph" x={box.x} y={box.y} width={box.w} height={box.h} rx={RX[n.kind] ?? 3} />
              {/if}
              <text class="label" x={cx} y={cy + 2}>{box.text}</text>
              {#if leveled.has(n.key)}<rect class="track" x={bar.x} y={bar.y} width={bar.w} height={bar.h} rx="2" />{/if}
              <rect id={nodeId(p, i, 'level')} class="level" x={bar.x} y={bar.y} height={bar.h} width="0" rx="2" fill="url(#{p}-lv)" visibility="hidden" />
            {/if}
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
  .stage { position: relative; }
  svg { display: block; }
  .bg { fill: var(--atlas-net-bg); }
  .line { fill: none; stroke: var(--atlas-glyph); stroke-opacity: 0.7; stroke-width: 1.2; }
  .hit { fill: none; stroke: transparent; stroke-width: 10; pointer-events: stroke; }
  .edge.hot .line { stroke: var(--atlas-accent); stroke-opacity: 1; stroke-width: 2.4; }
  .m-pos { fill: var(--atlas-net-bg); stroke: var(--atlas-glyph); stroke-width: 1.3; }
  .m-neg { fill: none; stroke: var(--atlas-glyph); stroke-width: 2.4; }
  .lv1 { stop-color: var(--atlas-level-1); }
  .lv2 { stop-color: var(--atlas-level-2); }
  .node { cursor: pointer; outline: none; }
  .glyph { fill: var(--atlas-net-bg); stroke: var(--atlas-glyph); stroke-width: 1.5; }
  .node.site .glyph, .node.mrna .glyph { stroke-width: 1.2; }
  .node:hover .glyph, .node:focus-visible .glyph { stroke: var(--atlas-accent); stroke-width: 2; }
  .label { font-size: 11px; fill: var(--atlas-ink); text-anchor: middle; }
  .track { fill: var(--atlas-grid); }
  .ring { fill: none; stroke: var(--atlas-ring); stroke-width: 2.6; }
  .halo { fill: none; stroke-opacity: 0.55; pointer-events: none; }
  .halo:global([data-dir='up']) { stroke: var(--atlas-halo-up); }
  .halo:global([data-dir='down']) { stroke: var(--atlas-halo-down); }
  .mark { stroke: var(--atlas-net-bg); stroke-width: 1.5; paint-order: stroke; }
  .mark.up { fill: var(--atlas-up); }
  .mark.down { fill: var(--atlas-down); }
</style>
