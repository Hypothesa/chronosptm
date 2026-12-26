// The σ kernels in the browser's code path (src/lib/wasm/atlas-core.ts sigmaTerms and sigmaTotal, atlas-core's
// sigma_terms and sigma_total): the rule on INVENTED fluxes, the same bits in every module and instruction set, and
// equal bit for bit to what atlas-build precomputed natively for the demo snapshot (each run's engine/sigma.json, from
// the fluxes of its parity simulation and the pairs of its knobs.json).
import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { AtlasCore, KernelError, type Isa } from '../../src/lib/wasm/atlas-core'
import type { Knobs } from '../../src/lib/engine/types'
import { SNAPSHOT, haveSnapshot } from './helpers'

const manifestPath = 'public/wasm/manifest.json'
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { modules: {} }
const mod = (isa: Isa) => manifest.modules[`atlas/atlas-core-${isa}.wasm`]
const ISAS: Isa[] = ['scalar', 'simd128', 'relaxed']
const have = ISAS.every((i) => mod(i) && !mod(i).missing)

async function core(isa: Isa) {
  const m = mod(isa)
  const b = new Uint8Array(readFileSync(`public/${m.path}`))
  expect(createHash('sha256').update(b).digest('hex')).toBe(m.sha256)
  return AtlasCore.create(b, isa)
}

/** every module, and each SIMD module forced to its scalar kernels */
async function cores(): Promise<[string, AtlasCore][]> {
  const out: [string, AtlasCore][] = []
  for (const isa of ISAS) {
    out.push([isa, await core(isa)])
    if (isa !== 'scalar') {
      const c = await core(isa)
      c.setIsa(0)
      out.push([`${isa} (forced scalar)`, c])
    }
  }
  return out
}

const bits = (a: Float64Array) => Array.from(new BigUint64Array(a.slice().buffer), (b) => b.toString(16))

/** seeded INVENTED fluxes (mulberry32): rates of many scales, near equilibrium and far from it, at and below atol, not
 *  finite */
function seeded(seed: number, n: number, atol: number) {
  const r = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const flux = () => {
    const w = r()
    if (w < 0.05) return [NaN, Infinity, -Infinity][Math.floor(r() * 3)]
    if (w < 0.15) return [0, -0, atol, atol / 2, -1e-12][Math.floor(r() * 5)]
    return Math.exp(Math.log(1e-6) + r() * Math.log(1e10))
  }
  const jf = Float64Array.from({ length: n }, flux)
  const jr = Float64Array.from(jf, (v) => (r() < 0.4 ? v * (1 + (r() - 0.5) * 1e-3) : flux()))
  return { jf, jr }
}

describe.skipIf(!have)('the σ kernels in the browser (atlas-core sigma_terms, sigma_total)', () => {
  it('follow the rule: exact, a bound with one side at or below atol, 0 with both, missing where not finite', async () => {
    const c = await core('relaxed')
    const atol = 1e-8
    const jf = Float64Array.from([2, 1, 0, 3, NaN, 0.5])
    const jr = Float64Array.from([1, 1, 0, 1e-12, 1, Infinity])
    const { value, bound } = c.sigmaTerms(jf, jr, atol)
    expect(Array.from(bound)).toEqual([0, 0, 0, 1, 0, 0])
    // (2 − 1) ln 2, within the log's ulp; 0 at equilibrium; 0 with both at or below atol; the bound 2 d² / (jf + jr)
    expect(Math.abs(value[0] - Math.LN2)).toBeLessThanOrEqual(2 ** -52)
    expect([value[1], value[2]]).toEqual([0, 0])
    expect(value[3]).toBe((3 - 1e-12) * (2 * ((3 - 1e-12) / (3 + 1e-12))))
    expect(Number.isNaN(value[4]) && Number.isNaN(value[5])).toBe(true)
    // two pairs at three times, pair-major: the NaN left out and counted, the bound flagged
    const t = c.sigmaTotal(Float64Array.from([1, NaN, 0.5, 2, 3, NaN]), Uint8Array.from([0, 0, 1, 0, 0, 0]), 2, 3)
    expect(Array.from(t.total)).toEqual([3, 3, 0.5])
    expect(Array.from(t.missing)).toEqual([0, 1, 1])
    expect(Array.from(t.bound)).toEqual([0, 0, 1])
    // what the kernel refuses
    expect(() => c.sigmaTerms(jf, jr, NaN)).toThrow(KernelError)
    expect(() => c.sigmaTerms(jf, jr, -1)).toThrow(/returned 14/)
    expect(() => c.sigmaTerms(jf, jr.subarray(1), atol)).toThrow(/fluxes/)
    expect(() => c.sigmaTotal(new Float64Array(5), new Uint8Array(6), 2, 3)).toThrow(/2 pairs at 3 times/)
    // nothing to compute
    expect(c.sigmaTerms(new Float64Array(0), new Float64Array(0), atol).value.length).toBe(0)
    expect(Array.from(c.sigmaTotal(new Float64Array(0), new Uint8Array(0), 0, 2).total)).toEqual([0, 0])
  })

  it('give the same bits in every module and instruction set', async () => {
    const n = 4099
    const { jf, jr } = seeded(7, n, 1e-8)
    const results = (await cores()).map(([name, c]) => {
      const t = c.sigmaTerms(jf, jr, 1e-8)
      // the terms as 1 pair of n times and as n pairs of 1 time, and 17 pairs of 241 times
      const one = c.sigmaTotal(t.value, t.bound, 1, n)
      const many = c.sigmaTotal(t.value, t.bound, n, 1)
      const grid = c.sigmaTotal(t.value.subarray(0, 17 * 241), t.bound.subarray(0, 17 * 241), 17, 241)
      return [name, JSON.stringify([bits(t.value), Array.from(t.bound), bits(one.total), bits(many.total), Array.from(many.missing),
        bits(grid.total), Array.from(grid.missing), Array.from(grid.bound)])] as const
    })
    for (const [name, got] of results.slice(1)) expect(got, name).toBe(results[0][1])
    expect(results.length).toBe(5)
  })
})

describe.skipIf(!have || !haveSnapshot)('sigma.json of the demo snapshot', () => {
  const runs: string[] = haveSnapshot ? JSON.parse(readFileSync(join(SNAPSHOT, 'runs/runs.json'), 'utf8')).runs.map((r: { run_id: string }) => r.run_id) : []

  it('every run that reproduces has its σ, and the browser computes the same bits as the native precompute', async () => {
    let checked = 0
    for (const run of runs) {
      const engine = join(SNAPSHOT, 'runs', run, 'engine')
      if (!existsSync(join(engine, 'model.wasm'))) continue
      const knobs: Knobs = JSON.parse(readFileSync(join(engine, 'knobs.json'), 'utf8'))
      const fluxes = JSON.parse(readFileSync(join(engine, 'fluxes.json'), 'utf8'))
      const sigma = JSON.parse(readFileSync(join(engine, 'sigma.json'), 'utf8'))
      expect(sigma.label).toBe('σ, opposite reactions paired (computed by the atlas)')
      expect(fluxes.kind).toBe('simulated by the atlas (sbmlsim-core 0.106.0)')
      expect(sigma.unit).toBe(`k_B/${knobs.time_unit}`)
      expect(sigma.nodes.map((n: { node: string }) => n.node)).toEqual(knobs.reaction_pairs.map((p) => p.node))
      const buf = readFileSync(join(engine, fluxes.file))
      const data = new Float64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
      const width = fluxes.columns.length
      const rows = fluxes.rows
      expect(data.length).toBe(rows * width)
      const series = (id: string) => {
        const c = fluxes.columns.indexOf(id)
        return Array.from({ length: rows }, (_, r) => (c < 0 ? NaN : data[r * width + c]))
      }
      const pairs = knobs.reaction_pairs
      const jf = Float64Array.from(pairs.flatMap((p) => series(p.forward)))
      const jr = Float64Array.from(pairs.flatMap((p) => series(p.reverse)))
      const json = (v: number) => (Number.isFinite(v) ? v : null)
      for (const [name, c] of await cores()) {
        const t = c.sigmaTerms(jf, jr, fluxes.atol)
        const total = c.sigmaTotal(t.value, t.bound, pairs.length, rows)
        pairs.forEach((p, k) => {
          // JSON.parse reads the shortest repr serde_json wrote exactly: equal numbers are equal bits
          expect(sigma.nodes[k].value, `${run} ${name} ${p.node}`).toEqual(Array.from(t.value.subarray(k * rows, (k + 1) * rows), json))
          expect(sigma.nodes[k].bound).toEqual(Array.from(t.bound.subarray(k * rows, (k + 1) * rows), (b) => b !== 0))
        })
        expect(sigma.total, `${run} ${name}`).toEqual(Array.from(total.total, (v, i) => (total.missing[i] === pairs.length ? null : json(v))))
        expect(sigma.missing).toEqual(Array.from(total.missing))
        expect(sigma.bound).toEqual(Array.from(total.bound, (b) => b !== 0))
      }
      expect(sigma.t).toEqual(series('time'))
      checked++
    }
    expect(checked).toBeGreaterThan(0)
  })
})
