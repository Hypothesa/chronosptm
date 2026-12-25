// Change points in the browser's code path (src/lib/wasm/changepoints.ts, atlas-core's wasm kernels) against the
// fixtures a Rust test writes (crates/atlas-core/tests/fixtures/changepoints.json, INVENTED series), on every module.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { AtlasCore, atlasCore, KernelError, type Isa } from '../../src/lib/wasm/atlas-core'
import { detectBatch, detectWith, type Change } from '../../src/lib/wasm/changepoints'
import { WasmRefused } from '../../src/lib/wasm/load'
import { folderFetcher } from './helpers'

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

interface Fixture {
  floor: number
  series: { name: string; y: (number | null)[]; mbic: number[][]; bic: number[][] }[]
}
const fixture: Fixture = JSON.parse(readFileSync('../../crates/atlas-core/tests/fixtures/changepoints.json', 'utf8'))
const series = fixture.series.map((s) => Float64Array.from(s.y, (v) => v ?? NaN))
const want = (pen: 'mbic' | 'bic'): Change[][] => fixture.series.map((s) => s[pen].map(([at, from, to]) => ({ at, from, to })))

/** a module of ABI version 1: it exports only atlas_abi_version, which returns 1 */
const OLD_MODULE = Uint8Array.from([
  0, 97, 115, 109, 1, 0, 0, 0, // magic, version
  1, 5, 1, 0x60, 0, 1, 0x7f, // one type: () -> i32
  3, 2, 1, 0, // one function of it
  7, 21, 1, 17, ...Buffer.from('atlas_abi_version'), 0, 0, // exported
  10, 6, 1, 4, 0, 0x41, 1, 0x0b, // i32.const 1
])

describe.skipIf(!have)('change points in the browser (atlas-core)', () => {
  beforeAll(() => {
    vi.stubGlobal('fetch', folderFetcher('public'))
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('detectBatch matches the Rust fixtures', async () => {
    expect(series.length).toBe(20)
    expect(want('mbic').flat().length).toBeGreaterThan(10)
    expect(await detectBatch(series)).toEqual(want('mbic'))
    expect(await detectBatch(series, 'mbic', fixture.floor)).toEqual(want('mbic'))
    expect(await detectBatch(series, 'bic')).toEqual(want('bic'))
    expect(await detectBatch([])).toEqual([])
  })

  it('every module and every instruction set it has matches the Rust fixtures', async () => {
    for (const isa of ISAS) {
      const c = await core(isa)
      for (const code of isa === 'relaxed' ? [4, 3, 0] : isa === 'simd128' ? [3, 0] : [0]) {
        c.setIsa(code)
        for (const pen of ['mbic', 'bic'] as const) expect(detectWith(c, series, pen, fixture.floor), `${isa}/${code} ${pen}`).toEqual(want(pen))
      }
    }
  })

  it('detectBatch and the similarity search share one atlas-core instance', async () => {
    const [a, b] = await Promise.all([atlasCore(), atlasCore()])
    expect(a).toBe(b)
  })

  it('a floor the kernel refuses is an error, and the instance stays usable', async () => {
    await expect(detectBatch(series, 'mbic', -1)).rejects.toThrow(KernelError)
    await expect(detectBatch(series, 'mbic', NaN)).rejects.toThrow(/-11|returned 11/)
    expect(await detectBatch(series)).toEqual(want('mbic'))
  })

  it('abi version is checked', async () => {
    await expect(AtlasCore.create(OLD_MODULE, 'scalar')).rejects.toThrow(WasmRefused)
    await expect(AtlasCore.create(OLD_MODULE, 'scalar')).rejects.toThrow('atlas-core ABI 1, expected 2')
  })
})
