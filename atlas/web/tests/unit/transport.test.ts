// The Explorer's transport (src/lib/explore/transport.ts): playback's clock and speeds, the scrubber's linear and log
// time, and stepping between measured times. INVENTED numbers throughout.
import { describe, expect, it } from 'vitest'
import { advance, COURSE_MS, engineStatus, firstPositive, frameClock, MAX_FPS, measuredStep, SPEEDS, timeMap } from '../../src/lib/explore/transport'

/** A play from t0 on a display of `hz`, as the transport runs it: the time at every frame drawn. */
function playAt(hz: number, speed: number, forMs: number, loop = false) {
  const map = timeMap(0, 240, null)
  const clock = frameClock(0)
  const drawn: { ms: number; t: number }[] = []
  let p = 0
  for (let i = 1; (i * 1000) / hz <= forMs + 1e-6; i++) {
    const ms = (i * 1000) / hz
    const elapsed = clock(ms)
    if (elapsed === null) continue
    const next = advance(p, elapsed, speed, loop)
    p = next.p
    drawn.push({ ms, t: map.time(p) })
    if (next.done) break
  }
  return drawn
}

describe('playback', () => {
  it('frame times at 1x span the course in 8 s', () => {
    expect(COURSE_MS).toBe(8000)
    expect(SPEEDS).toEqual([0.5, 1, 2, 4])
    for (const hz of [60, 144]) {
      const drawn = playAt(hz, 1, 20_000)
      const end = drawn.at(-1)!
      expect(end.t).toBe(240)
      expect(Math.abs(end.ms - 8000)).toBeLessThanOrEqual(1000 / MAX_FPS + 1000 / hz)
      const half = drawn.find((f) => f.ms >= 4000)!
      expect(half.t).toBeCloseTo((240 * half.ms) / 8000, 6)
    }
    expect(playAt(60, 2, 20_000).at(-1)!.ms).toBeCloseTo(4000, -2)
    expect(playAt(60, 0.5, 20_000).at(-1)!.ms).toBeCloseTo(16_000, -2)
  })

  it('frame rate is capped at 30', () => {
    expect(MAX_FPS).toBe(30)
    for (const hz of [30, 60, 75, 144, 240, 1000]) {
      const drawn = playAt(hz, 0.5, 8000)
      expect(drawn.length, `${hz} Hz`).toBeLessThanOrEqual(8 * 30 + 1)
    }
    // the usual displays reach the cap
    expect(playAt(60, 0.5, 8000).length).toBeGreaterThanOrEqual(8 * 30 - 1)
    expect(playAt(144, 0.5, 8000).length).toBeGreaterThanOrEqual(8 * 30 - 2)
  })

  it('stops at the end, or loops to the start; a long stall does not jump', () => {
    expect(advance(0.99, 1000, 1, false)).toEqual({ p: 1, done: true })
    const looped = advance(0.99, 160, 1, true)
    expect(looped.done).toBe(false)
    expect(looped.p).toBeCloseTo(0.01, 9)
    const clock = frameClock(0)
    expect(clock(5000)).toBeLessThanOrEqual(250)
  })
})

describe('the scrubber', () => {
  it('linear time is proportional; the ends are exact', () => {
    const m = timeMap(0, 240, null)
    expect(m.pos(60)).toBe(0.25)
    expect(m.time(0.25)).toBe(60)
    expect([m.time(0), m.time(1), m.pos(-5), m.pos(999)]).toEqual([0, 240, 0, 1])
  })

  it('log time maps t to log(1 + t / t1)', () => {
    const m = timeMap(0, 240, 0.5)
    expect(m.pos(0.5)).toBeCloseTo(Math.log(2) / Math.log(481), 12)
    for (const t of [0, 0.5, 5, 60, 240]) expect(m.time(m.pos(t))).toBeCloseTo(t, 9)
    expect([m.time(0), m.time(1)]).toEqual([0, 240])
  })

  it('t1 is the first positive measured time, else the first positive simulated time', () => {
    expect(firstPositive([0, 5, 0.5], [0, 0.1])).toBe(0.5)
    expect(firstPositive([0], Float64Array.from([0, 1, 2]))).toBe(1)
    expect(firstPositive([], null)).toBeNull()
  })

  it('arrows step to the next and the previous measured time', () => {
    const times = [0, 0.5, 1, 5]
    expect(measuredStep(times, 0, 1)).toBe(0.5)
    expect(measuredStep(times, 0.7, 1)).toBe(1)
    expect(measuredStep(times, 0.7, -1)).toBe(0.5)
    expect(measuredStep(times, 1, -1)).toBe(0.5)
    expect(measuredStep(times, 5, 1)).toBeNull()
    expect(measuredStep(times, 0, -1)).toBeNull()
  })
})

describe('the engine status', () => {
  it('names the engine and the last simulation in ms, never a 0 that was not measured', () => {
    const label = 'simulated by the atlas (sbmlsim-core 0.106.0)'
    expect(engineStatus('runs', 3.4)).toBe(`${label} · 3 ms`)
    expect(engineStatus('runs', 0.2)).toBe(`${label} · <1 ms`)
    expect(engineStatus('runs', null)).toBe(label)
    expect(engineStatus('unavailable', 3)).toBe('stored trajectories')
    expect(engineStatus('opening', null)).toBe('opening the model…')
  })
})
