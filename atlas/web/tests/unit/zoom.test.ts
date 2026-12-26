import { describe, expect, it } from 'vitest'
import { contentRegion, fit, FIT_MAX, pan, pathBoxes, wheelFactor, ZMAX, ZMIN, zoomAt } from '../../src/lib/explore/zoom'

describe('the network band’s view', () => {
  it('fits a region to the box and centres it', () => {
    // 400 × 100 in 800 × 400: twice as large would be 800 × 200, but a fit is never above FIT_MAX
    const v = fit({ x: 0, y: 0, w: 400, h: 100 }, 800, 400)
    expect(v.k).toBe(FIT_MAX)
    expect(v.x).toBeCloseTo((800 - 400 * FIT_MAX) / 2)
    expect(v.y).toBeCloseTo((400 - 100 * FIT_MAX) / 2)
    // larger than the box: scaled down to its narrower side, centred on the other
    const w = fit({ x: 50, y: 20, w: 1600, h: 400 }, 800, 400)
    expect(w.k).toBe(0.5)
    expect(w.x).toBeCloseTo(-25)
    expect(w.y).toBeCloseTo(100 - 10)
    // no size: the identity
    expect(fit({ x: 0, y: 0, w: 0, h: 10 }, 800, 400)).toEqual({ k: 1, x: 0, y: 0 })
  })

  it('zooms about a point that stays put, within ZMIN and ZMAX', () => {
    const v = zoomAt({ k: 1, x: 10, y: 20 }, 2, 110, 120)
    // the drawing point under (110, 120) was (100, 100); it still is
    expect((110 - v.x) / v.k).toBeCloseTo(100)
    expect((120 - v.y) / v.k).toBeCloseTo(100)
    expect(zoomAt({ k: 1, x: 0, y: 0 }, 1e6, 0, 0).k).toBe(ZMAX)
    expect(zoomAt({ k: 1, x: 0, y: 0 }, 1e-6, 0, 0).k).toBe(ZMIN)
    expect(pan({ k: 2, x: 1, y: 2 }, 3, -4)).toEqual({ k: 2, x: 4, y: -2 })
  })

  it('turns a wheel notch into a scale step, in every delta mode', () => {
    expect(wheelFactor(-100, 0)).toBeGreaterThan(1)
    expect(wheelFactor(100, 0)).toBeLessThan(1)
    expect(wheelFactor(3, 1)).toBeCloseTo(wheelFactor(99, 0))
    expect(wheelFactor(0, 0)).toBe(1)
  })

  it('fits SBGN to its glyphs and Cascade to its whole', () => {
    const whole = { x: 0, y: 0, w: 1000, h: 600 }
    const boxes = [{ x: 10, y: 20, w: 100, h: 40 }, { x: 300, y: 200, w: 60, h: 30 }]
    expect(contentRegion(boxes, whole, 14, false)).toEqual({ x: 10, y: 20, w: 350 + 28, h: 210 + 28 })
    expect(contentRegion(boxes, whole, 14, true)).toBe(whole)
    expect(contentRegion([], whole, 14, false)).toBe(whole)
  })

  it('reads an edge path’s points, so an edge routed below the glyphs is fitted too', () => {
    expect(pathBoxes('M 1 2 L 3.5 -4 C 5 6 7 8 9 10')).toEqual([[1, 2], [3.5, -4], [5, 6], [7, 8], [9, 10]].map(([x, y]) => ({ x, y, w: 0, h: 0 })))
    expect(contentRegion([{ x: 10, y: 10, w: 10, h: 10 }, ...pathBoxes('M 15 20 L 15 90')], { x: 0, y: 0, w: 1, h: 1 }, 0, false)).toEqual({ x: 10, y: 10, w: 10, h: 80 })
  })
})
