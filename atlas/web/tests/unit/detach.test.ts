// The Explorer's view of a panel's window (detach.svelte.ts): a window that says it is open stays detached even where
// its handle says closed (WebKit, cross-origin isolated, reports a popup closed while it is open); a closed window that
// is silent docks back; a window's "dock" docks at once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Fake = { closed: boolean; close: () => void }
let opened: Fake[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetModules()
  opened = []
  vi.stubGlobal('window', {
    open: () => {
      const w: Fake = { closed: false, close: () => { w.closed = true } }
      opened.push(w)
      return w
    },
    addEventListener: () => {},
    close: () => {},
  })
  vi.stubGlobal('location', { pathname: '/', search: '', hash: '#/model/m' })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function explorer(onmsg: (m: unknown) => void = () => {}) {
  const mod = await import('../../src/lib/explore/detach.svelte')
  expect(mod.SOLO).toBeNull()
  const d = new mod.Detach(onmsg)
  // the panel's window, on the pair's channel
  const win = new BroadcastChannel(`atlas-explore-${mod.PAIR}`)
  return { mod, d, win }
}

describe('a panel in its own window', () => {
  it('stays detached while its window says it is open, whatever its handle says', async () => {
    const { mod, d, win } = await explorer()
    expect(d.open('curves', '#/model/m')).toBe(true)
    opened[0].closed = true  // WebKit's handle, wrong
    for (let i = 0; i < 6; i++) {
      win.postMessage({ type: 'alive', panel: 'curves' })
      await vi.advanceTimersByTimeAsync(mod.ALIVE_MS)
    }
    expect(d.detached.curves).toBe(true)
    win.close()
    d.destroy()
  })

  it('docks back once its window is closed and silent', async () => {
    const { mod, d, win } = await explorer()
    d.open('knobs', '#/model/m')
    opened[0].closed = true
    await vi.advanceTimersByTimeAsync(mod.SILENT_MS - 1000)
    expect(d.detached.knobs).toBe(true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(d.detached.knobs).toBe(false)
    win.close()
    d.destroy()
  })

  it("docks back at once on its window's word", async () => {
    const { d, win } = await explorer()
    d.open('net', '#/model/m')
    win.postMessage({ type: 'dock', panel: 'net' })
    await vi.advanceTimersByTimeAsync(10)
    expect(d.detached.net).toBe(false)
    win.close()
    d.destroy()
  })

  it('a window of the pair this Explorer did not open (opened before a reload) is taken as its own, and told its view', async () => {
    const got: unknown[] = []
    const { mod, d, win } = await explorer((m) => got.push(m))
    win.postMessage({ type: 'alive', panel: 'curves' })
    await vi.advanceTimersByTimeAsync(10)
    expect(d.detached.curves).toBe(true)
    expect(got).toContainEqual({ type: 'hello', panel: 'curves' })
    // silent, with no handle to look at: docks back
    await vi.advanceTimersByTimeAsync(mod.SILENT_MS + 1500)
    expect(d.detached.curves).toBe(false)
    win.close()
    d.destroy()
  })

  it("a window's last word after Dock back does not take its panel away again", async () => {
    const { d, win } = await explorer()
    d.open('knobs', '#/model/m')
    d.dock('knobs')
    win.postMessage({ type: 'alive', panel: 'knobs' })
    await vi.advanceTimersByTimeAsync(10)
    expect(d.detached.knobs).toBe(false)
    win.close()
    d.destroy()
  })
})

describe("the Explorer's pair", () => {
  it('is kept across a reload of its tab, once', async () => {
    const store = new Map<string, string>([['atlas.explore.pair', 'kept1234']])
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    const mod = await import('../../src/lib/explore/detach.svelte')
    expect(mod.PAIR).toBe('kept1234')
    expect(store.has('atlas.explore.pair')).toBe(false)
    vi.resetModules()
    const again = await import('../../src/lib/explore/detach.svelte')
    expect(again.PAIR).not.toBe('kept1234')
  })
})
