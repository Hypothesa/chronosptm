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

async function explorer() {
  const mod = await import('../../src/lib/explore/detach.svelte')
  expect(mod.SOLO).toBeNull()
  const d = new mod.Detach(() => {})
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
})
