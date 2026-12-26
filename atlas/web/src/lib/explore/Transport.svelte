<script lang="ts">
  // The Explorer's transport (a shell; F7 makes it whole): play or pause the playhead across the run's time span, the
  // time, the scrubber, and the engine's state. `t` is the page's; a pause or the end of a drag commits it (to the link).
  import { fmtNum } from '../plots/segments'

  let { t = $bindable(), t0, t1, timeUnit, status, oncommit }: {
    t: number
    t0: number
    t1: number
    timeUnit: string | null
    /** the engine's state in words ("simulated by the atlas (sbmlsim-core 0.106.0) · 3 ms", "stored curves only") */
    status: string
    oncommit: (t: number) => void
  } = $props()

  /** a play crosses the run's time span in this many seconds */
  const SPAN_S = 12
  let playing = $state(false)
  let frame = 0
  function tick(now: number, last: number) {
    if (!playing) return
    const next = t + ((now - last) / 1000 / SPAN_S) * (t1 - t0)
    if (next >= t1) {
      t = t1
      pause()
      return
    }
    t = next
    frame = requestAnimationFrame((n) => tick(n, now))
  }
  function play() {
    if (t >= t1) t = t0
    playing = true
    const start = performance.now()
    frame = requestAnimationFrame((n) => tick(n, start))
  }
  function pause() {
    playing = false
    cancelAnimationFrame(frame)
    oncommit(t)
  }
  $effect(() => () => cancelAnimationFrame(frame))
</script>

<div class="transport" data-testid="transport">
  <button type="button" class="play primary" aria-label={playing ? 'Pause' : 'Play'} aria-pressed={playing} data-testid="play" onclick={() => (playing ? pause() : play())}>{playing ? '❚❚' : '▶'}</button>
  <button type="button" class="ghost" aria-label="Back to the start" title="Back to the start" onclick={() => { t = t0; oncommit(t) }}>⟲</button>
  <output class="time" data-testid="time" aria-live="off"><b>{fmtNum(+t.toPrecision(4))}</b> {timeUnit ?? '(time unit not stated)'}</output>
  <input class="scrub" type="range" min={t0} max={t1} step="any" bind:value={t} aria-label="Time, {timeUnit ?? 'unit not stated'}" data-testid="scrubber" onchange={() => oncommit(t)} />
  <span class="status" data-testid="engine-status">{status}</span>
  <button type="button" class="ghost" disabled title="Not available yet">Data sources</button>
</div>

<style>
  .transport { display: flex; align-items: center; gap: 12px; padding: 8px 14px; border-top: 1px solid var(--atlas-border); background: var(--atlas-surface); }
  .play { width: 40px; height: 34px; padding: 0; font-size: 0.95rem; }
  .time { min-width: 90px; font-size: var(--pkv-text-sm); color: var(--atlas-ink-2); }
  .time b { font-size: 1.2rem; color: var(--atlas-ink); }
  .scrub { flex: 1; accent-color: var(--atlas-accent); }
  .status { font-size: var(--pkv-text-xs); color: var(--atlas-ink-2); white-space: nowrap; }
</style>
