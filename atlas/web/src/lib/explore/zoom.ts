// The network band's view: the drawing fitted to the band and centred (on load, on a resize, and by the fit button),
// and zoomed and panned by the visitor (wheel, pinch, drag, the + and − buttons). A view is a scale k and a translation
// (x, y) in px: a drawing point p is shown at p · k + (x, y). Pure: NetBand.svelte holds the state and the pointers.

/** the least and the greatest scale (a 200-species drawing fitted to a short band is small; zoom in to read it) */
export const ZMIN = 0.1
export const ZMAX = 4
/** a fitted drawing is never shown larger than this: a small network is not blown up */
export const FIT_MAX = 1.6
/** one + or − press */
export const STEP = 1.25

export interface View {
  k: number
  x: number
  y: number
}

/** a region of the drawing, in its px */
export interface Region {
  x: number
  y: number
  w: number
  h: number
}

const clampK = (k: number) => Math.min(ZMAX, Math.max(ZMIN, k))

/** the region fitted to a box w × h and centred in it; the identity where either has no size */
export function fit(r: Region, w: number, h: number): View {
  if (!(r.w > 0 && r.h > 0 && w > 0 && h > 0)) return { k: 1, x: 0, y: 0 }
  const k = clampK(Math.min(w / r.w, h / r.h, FIT_MAX))
  return { k, x: (w - r.w * k) / 2 - r.x * k, y: (h - r.h * k) / 2 - r.y * k }
}

/** the view scaled by a factor about the point (px, py) of the box, which stays where it is */
export function zoomAt(v: View, factor: number, px: number, py: number): View {
  const k = clampK(v.k * factor)
  const f = k / v.k
  return { k, x: px - (px - v.x) * f, y: py - (py - v.y) * f }
}

/** the view moved by (dx, dy) px */
export const pan = (v: View, dx: number, dy: number): View => ({ k: v.k, x: v.x + dx, y: v.y + dy })

/** a wheel's turn as a scale factor: a notch of 100 px about 16 % (deltaMode 1, lines, counts 33 px a line) */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 400 : deltaY
  return Math.exp(-px * 0.0015)
}

/** an edge's path (graph.ts: absolute M, L and C pairs only) as the boxes of its points, for the region to fit */
export function pathBoxes(d: string): { x: number; y: number; w: number; h: number }[] {
  const v = (d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) ?? []).map(Number)
  const out: { x: number; y: number; w: number; h: number }[] = []
  for (let i = 0; i + 1 < v.length; i += 2) out.push({ x: v[i], y: v[i + 1], w: 0, h: 0 })
  return out
}

/** the drawing's region to fit: Cascade its whole (its lanes span it), SBGN its glyphs' and edges' bounding box, with a
 *  margin */
export function contentRegion(boxes: Iterable<{ x: number; y: number; w: number; h: number }>, whole: Region, pad: number, all: boolean): Region {
  if (all) return whole
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const b of boxes) {
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y)
    x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h)
  }
  if (!Number.isFinite(x0)) return whole
  // the boxes are in the layout's px, drawn at + pad: the region is the boxes with a margin of pad on every side
  return { x: x0, y: y0, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad }
}
