import { describe, expect, it, vi } from 'vitest'
import { enterZen } from '../../src/lib/ui/zenEnter'

const docWith = (start?: (cb: () => Promise<void>) => { finished: Promise<void> }) => {
  const root = { dataset: {} as Record<string, string> }
  return { documentElement: root, querySelector: () => ({}), startViewTransition: start } as unknown as Document
}

describe('entering Zen softly', () => {
  it('asks for Zen at once where the browser has no View Transitions', () => {
    const go = vi.fn()
    enterZen(go, docWith())
    expect(go).toHaveBeenCalledTimes(1)
  })
  it('asks for Zen inside a view transition, marked zen-in while it runs', async () => {
    const go = vi.fn()
    let update: (() => Promise<void>) | null = null
    let finish!: () => void
    const doc = docWith((cb) => {
      update = cb
      return { finished: new Promise<void>((r) => (finish = r)) }
    })
    enterZen(go, doc)
    expect(doc.documentElement.dataset.vt).toBe('zen-in')
    expect(go).not.toHaveBeenCalled()
    void update!()
    expect(go).toHaveBeenCalledTimes(1)
    finish()
    await new Promise((r) => setTimeout(r, 0))
    expect(doc.documentElement.dataset.vt).toBeUndefined()
    vi.unstubAllGlobals()
  })
  it('never animates under reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const go = vi.fn()
    const start = vi.fn()
    enterZen(go, docWith(start))
    expect(start).not.toHaveBeenCalled()
    expect(go).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})
