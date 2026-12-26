<script lang="ts">
  // One card of the Explorer's curves (cards.ts cardCurves): measured (circles, each replicate), as fitted (solid),
  // your change (dashed), the dose response (thin dashed, each labelled at its right end) and derived (ptmcurve,
  // dotted) on the card's one scale, named in its legend, with the playhead at t; in its header the distance to the
  // measured data (distance.ts), as fitted → your change. A missing value is a gap in its line; nothing is drawn
  // between two values the curve does not have.
  import { fmtNum } from '../plots/segments'
  import type { CardCurves, Pt } from './cards'
  import type { Distance } from './distance'

  let { card, t, t0, t1, timeUnit, height, chip = null }: {
    card: CardCurves
    t: number
    /** the x axis: the run's time span */
    t0: number
    t1: number
    timeUnit: string | null
    /** the card's height in px */
    height: number
    /** the distance of the card's entity to its measured values, as fitted and of your change; null: not measured */
    chip?: { fitted: Distance | null; changed: Distance | null } | null
  } = $props()

  let width = $state(0)
  /** the plot's box: what the card's title, legend and note leave */
  let boxH = $state(0)
  const M = $derived({ l: 46, r: card.doses ? 40 : 14, t: 8, b: 22 })
  const plotH = $derived(Math.max(60, boxH))
  const iw = $derived(Math.max(10, width - M.l - M.r))
  const ih = $derived(plotH - M.t - M.b)

  const domain = $derived.by(() => {
    const ys = [
      ...card.measured.map((p) => p.y),
      ...[card.fitted, card.changed, card.derived, ...(card.doses ?? []).map((d) => d.pts)].flatMap((c) => (c ?? []).map((p) => p.y)),
    ].filter((y): y is number => y !== null && Number.isFinite(y))
    if (!ys.length) return null
    let lo = Math.min(...ys), hi = Math.max(...ys)
    if (lo === hi) {
      const d = Math.abs(lo) * 0.1 || 1
      lo -= d
      hi += d
    }
    const pad = (hi - lo) * 0.06
    return [lo - pad, hi + pad] as const
  })
  const x = (v: number) => M.l + ((v - t0) / (t1 - t0 || 1)) * iw
  const y = (v: number) => (domain ? M.t + ih - ((v - domain[0]) / (domain[1] - domain[0])) * ih : 0)
  /** a line through the points; a missing value starts a new piece */
  function path(pts: Pt[] | null): string {
    if (!pts || !domain) return ''
    let d = '', pen = false
    for (const p of pts) {
      if (p.y === null || !Number.isFinite(p.y)) {
        pen = false
        continue
      }
      d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.y).toFixed(1)}`
      pen = true
    }
    return d
  }
  /** four to six round values on the y axis */
  const yTicks = $derived.by(() => {
    if (!domain) return []
    const span = domain[1] - domain[0], raw = span / 5, mag = 10 ** Math.floor(Math.log10(raw))
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
    const out: number[] = []
    for (let v = Math.ceil(domain[0] / step) * step; v <= domain[1] + 1e-12; v += step) out.push(+v.toPrecision(12))
    return out
  })
  const xTicks = $derived([t0, (t0 + t1) / 2, t1])
  /** each dose line's label at its last value, nudged apart so two never overlap (in the doses' own order) */
  const doseLabels = $derived.by(() => {
    if (!card.doses || !domain) return []
    const ends = card.doses.map((d, i) => {
      const last = d.pts.findLast((p) => p.y !== null && Number.isFinite(p.y))
      return last ? { i, x: x(last.t) + 4, y: y(last.y!) + 3 } : null
    }).filter((e): e is { i: number; x: number; y: number } => e !== null)
    // apart by 10 px downwards, then back up from the plot's foot, then never above its top
    const byY = [...ends].sort((a, b) => a.y - b.y)
    for (let k = 1; k < byY.length; k++) byY[k].y = Math.max(byY[k].y, byY[k - 1].y + 10)
    for (let k = byY.length - 1; k >= 0; k--) byY[k].y = Math.min(byY[k].y, k === byY.length - 1 ? M.t + ih + 3 : byY[k + 1].y - 10)
    for (let k = 0; k < byY.length; k++) byY[k].y = Math.max(byY[k].y, k === 0 ? M.t + 8 : byY[k - 1].y + 10)
    return card.doses.map((d, i) => ({ d, at: ends.find((e) => e.i === i) ?? null }))
  })
  const rss = (d: Distance | null) => (!d ? '–' : d.rss === null ? 'none' : d.rss !== 0 && Math.abs(d.rss) < 1e-3 ? d.rss.toExponential(2) : String(+d.rss.toPrecision(3)))
  const chipTitle = $derived.by(() => {
    if (!chip?.fitted) return ''
    const part = (who: string, d: Distance | null) => (!d ? '' : `${who}: ${d.rss === null ? 'no point compared' : `${d.rss} over ${d.n} point${d.n === 1 ? '' : 's'}`}${d.left_out ? `, ${d.left_out} measured value${d.left_out === 1 ? '' : 's'} left out (${d.reasons.map((r) => `${r.count}: ${r.reason}`).join('; ')})` : ''}`)
    return [`Σ (measured − model)² at the measured times, on the measured scale, computed by the atlas`, part('as fitted', chip.fitted), part('your change', chip.changed)].filter(Boolean).join('. ')
  })
  const head = $derived(Math.min(Math.max(t, t0), t1))
</script>

<article class="card" data-testid="card" style:height="{height}px" aria-labelledby="card-{card.key}">
  <header>
    <h3 id="card-{card.key}">{card.title}</h3>
    <span class="scale">{card.scale}</span>
    {#if chip?.fitted}
      <span class="chip" data-testid="distance" title={chipTitle}>distance {rss(chip.fitted)}{chip.changed ? ' → ' : ''}{#if chip.changed}<b>{rss(chip.changed)}</b>{/if}</span>
    {/if}
  </header>
  <ul class="legend" data-testid="legend">
    {#if card.measured.length}<li><svg width="14" height="10" aria-hidden="true"><circle cx="7" cy="5" r="3" class="meas" /></svg>{card.labels.measured}</li>{/if}
    {#if card.fitted}<li><svg width="18" height="10" aria-hidden="true"><line x1="1" x2="17" y1="5" y2="5" class="fitted" /></svg>{card.labels.fitted}</li>{/if}
    {#if card.changed}<li><svg width="18" height="10" aria-hidden="true"><line x1="1" x2="17" y1="5" y2="5" class="changed" /></svg>{card.labels.changed}</li>{/if}
    {#if card.doses}<li><svg width="18" height="10" aria-hidden="true"><line x1="1" x2="17" y1="5" y2="5" class="dose" /></svg>your change, dose {card.doses.map((d) => `${d.pct} %`).join(', ')}</li>{/if}
    {#if card.derived}<li><svg width="18" height="10" aria-hidden="true"><line x1="1" x2="17" y1="5" y2="5" class="derived" /></svg>{card.labels.derived}</li>{/if}
  </ul>
  {#if card.note || card.derivedWhy || card.floorNotes.length || card.foldNotes.length || card.measuredLeftOut.length}
    <p class="note" data-testid="card-note">
      {[card.note, card.derivedWhy, ...card.foldNotes, ...card.floorNotes, ...card.measuredLeftOut.map((l) => `${l.count} measured value${l.count === 1 ? '' : 's'} not drawn: ${l.reason}`)].filter(Boolean).join(' · ')}
    </p>
  {/if}
  <div class="plot" bind:clientWidth={width} bind:clientHeight={boxH}>
    {#if !domain}
      <p class="empty-card">{card.empty ?? 'No value to draw.'}</p>
    {:else if width > 0}
      <svg {width} height={plotH} role="img" aria-label="{card.long}: {[card.measured.length ? card.labels.measured : '', card.fitted ? card.labels.fitted : '', card.changed ? card.labels.changed : '', card.doses ? `your change, dose ${card.doses.map((d) => `${d.pct} %`).join(', ')}` : '', card.derived ? card.labels.derived : ''].filter(Boolean).join('; ')}, over time">
        {#each yTicks as v (v)}
          <line class="grid" x1={M.l} x2={M.l + iw} y1={y(v)} y2={y(v)} />
          <text class="tick" x={M.l - 6} y={y(v) + 3} text-anchor="end">{fmtNum(v)}</text>
        {/each}
        {#each xTicks as v, i (i)}
          <text class="tick" x={x(v)} y={M.t + ih + 15} text-anchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>{fmtNum(v)}{i === 2 && timeUnit ? ` ${timeUnit}` : ''}</text>
        {/each}
        <path class="derived" d={path(card.derived)} />
        <path class="fitted" d={path(card.fitted)} />
        {#each doseLabels as { d, at } (d.pct)}
          <path class="dose" d={path(d.pts)} style:stroke-opacity={0.35 + 0.6 * (d.pct / 100)}><title>{d.label}</title></path>
          {#if at}<text class="dose-label" x={at.x} y={at.y}>{d.pct} %</text>{/if}
        {/each}
        <path class="changed" d={path(card.changed)} />
        {#each card.measured as p, i (i)}<circle class="meas" cx={x(p.t)} cy={y(p.y)} r="3"><title>{card.labels.measured}{p.replicate ? `, replicate ${p.replicate}` : ''}: {fmtNum(p.y)} at {fmtNum(p.t)}{timeUnit ? ` ${timeUnit}` : ''}</title></circle>{/each}
        <line class="playhead" data-testid="playhead" x1={x(head)} x2={x(head)} y1={M.t} y2={M.t + ih} />
      </svg>
    {/if}
  </div>
</article>

<style>
  .card { box-sizing: border-box; display: flex; flex-direction: column; min-width: 0; background: var(--atlas-surface); border: 1px solid var(--atlas-border); border-radius: 12px; padding: 8px 12px 4px; }
  header { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  h3 { margin: 0; font-size: var(--pkv-text-md, 0.95rem); white-space: nowrap; }
  .scale { color: var(--atlas-ink-3); font-size: var(--pkv-text-xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .legend { display: flex; flex-wrap: wrap; gap: 2px 12px; margin: 4px 0 0; padding: 0; list-style: none; font-size: var(--pkv-text-xs); color: var(--atlas-ink-2); }
  .legend li { display: inline-flex; align-items: center; gap: 4px; }
  .note { margin: 2px 0 0; font-size: 0.7rem; line-height: 1.3; color: var(--atlas-ink-3); }
  .plot { flex: 1; min-height: 0; overflow: hidden; }
  .empty-card { margin: 12px 0; color: var(--atlas-ink-3); font-size: var(--pkv-text-sm); }
  svg { display: block; overflow: visible; }
  .grid { stroke: var(--atlas-grid); }
  .tick { font-size: 10px; fill: var(--atlas-ink-3); }
  path, line.fitted, line.changed, line.derived { fill: none; }
  .fitted { stroke: var(--atlas-ink); stroke-width: 1.8; }
  .changed { stroke: var(--atlas-change); stroke-width: 2; stroke-dasharray: 6 4; }
  .derived { stroke: var(--atlas-ink-3); stroke-width: 1.5; stroke-dasharray: 1.5 3; }
  .dose { stroke: var(--atlas-change); stroke-width: 1.2; stroke-dasharray: 3 3; }
  .dose-label { font-size: 9.5px; fill: var(--atlas-ink-2); }
  .chip { margin-left: auto; flex: none; padding: 0 8px; border-radius: 999px; background: var(--atlas-surface-2); color: var(--atlas-ink-2); font-size: var(--pkv-text-xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .chip b { color: var(--atlas-change); }
  .meas { fill: var(--atlas-surface); stroke: var(--atlas-ink); stroke-width: 1.4; }
  .playhead { stroke: var(--atlas-accent); stroke-width: 1.2; }
</style>
