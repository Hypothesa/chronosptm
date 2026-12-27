// Entering Zen mode softly (Design A): the Explorer fades and settles away while Zen fades in, one slow cross-fade
// drawn by the browser's View Transitions (atlas.css, ::view-transition-*). Nothing in Zen changes: the transition is
// the page's, started here, before the link asks for Zen. Where the browser has no View Transitions, or the reader
// asks for reduced motion, Zen opens at once, as before.

/** how long to hold the page's old picture while Zen's chunk loads and lays out, at most */
const WAIT_MS = 1500

type Transition = { finished: Promise<void>; ready?: Promise<void>; updateCallbackDone?: Promise<void> }
type Doc = Document & { startViewTransition?: (update: () => Promise<void>) => Transition }

/** resolves once Zen's root is in the page, or after WAIT_MS. Timers, not animation frames: the browser draws no frame
 *  while it holds the old picture, so a frame would never come */
function zenShown(doc: Document): Promise<void> {
  return new Promise((done) => {
    const start = Date.now()
    const look = () => {
      if (doc.querySelector('[data-testid="zen"], [data-testid="zen-failed"]') || Date.now() - start > WAIT_MS) done()
      else setTimeout(look, 16)
    }
    look()
  })
}

/** asks for Zen (`go`), as a soft cross-fade where the browser can draw one */
export function enterZen(go: () => void, doc: Document = document): void {
  const d = doc as Doc
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  if (still || typeof d.startViewTransition !== 'function') {
    go()
    return
  }
  doc.documentElement.dataset.vt = 'zen-in'
  const t = d.startViewTransition(() => {
    go()
    return zenShown(doc)
  })
  // a transition the browser skips or cuts short (another starts, a timeout) only loses the fade: Zen is asked for anyway
  const quiet = () => {}
  t.ready?.catch(quiet)
  t.updateCallbackDone?.catch(quiet)
  t.finished.catch(quiet).finally(() => delete doc.documentElement.dataset.vt)
}
