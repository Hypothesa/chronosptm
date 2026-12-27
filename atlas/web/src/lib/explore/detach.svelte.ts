// The Explorer's panels in their own windows: the network band, the curves or the knobs panel opens in a window of its
// own (the same page with ?solo=<panel>&pair=<id>), which shows that panel alone. The windows of one Explorer (its
// pair) keep one view: each sends the others its link (the hash), its playhead while it moves and the network's pick,
// on a BroadcastChannel named for the pair; a window that receives a link it does not show takes it. Closing a panel's
// window docks the panel back (the window says so as it goes; the Explorer also looks every second whether it is still
// open, or rather whether it still hears it: see #poll), and Dock back closes the window. Nothing leaves the browser: a BroadcastChannel reaches this origin's windows
// only.

export type Solo = 'net' | 'curves' | 'knobs'
export const SOLOS: readonly Solo[] = ['net', 'curves', 'knobs']
export const SOLO_WORDS: Record<Solo, string> = { net: 'Network', curves: 'Curves', knobs: 'Knobs' }

export type DetachMsg =
  | { type: 'hash'; hash: string }
  | { type: 't'; t: number }
  | { type: 'picked'; keys: readonly string[] | null }
  /** a panel's window closed: the panel docks back */
  | { type: 'dock'; panel: Solo }
  /** the Explorer docked a panel: its window closes */
  | { type: 'close'; panel: Solo }
  /** a panel's window opened: the Explorer sends it the playhead and the pick */
  | { type: 'hello'; panel: Solo }
  /** a panel's window, every second: it is still open */
  | { type: 'alive'; panel: Solo }

const search = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search)
const soloParam = search.get('solo')
/** this window's panel, where it is a panel's window; null in the Explorer itself */
export const SOLO: Solo | null = (SOLOS as readonly string[]).includes(soloParam ?? '') ? (soloParam as Solo) : null
/** the pair of windows this one belongs to (its Explorer's, for a panel's window) */
export const PAIR: string = (SOLO && search.get('pair')) || Math.random().toString(36).slice(2, 10)
/** this browser can keep windows in step */
export const CAN_DETACH = typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined'

if (SOLO && typeof document !== 'undefined') document.documentElement.dataset.solo = SOLO

/** the URL of a panel's window: this page, the panel, the pair and the link */
export function soloUrl(panel: Solo, hash: string, base: { pathname: string; search: string }): string {
  const q = new URLSearchParams(base.search)
  q.set('solo', panel)
  q.set('pair', PAIR)
  return `${base.pathname}?${q}${hash}`
}

/** how often a panel's window says it is open, and how long the Explorer waits without a word before it docks a panel
 *  whose window's handle says closed */
export const ALIVE_MS = 1000
export const SILENT_MS = 3000

export class Detach {
  /** the panels in their own windows (the Explorer's view of them) */
  detached = $state<Record<Solo, boolean>>({ net: false, curves: false, knobs: false })
  #ch: BroadcastChannel | null = null
  #wins = new Map<Solo, Window>()
  #poll: ReturnType<typeof setInterval> | null = null
  /** when each panel's window was last heard from (or opened) */
  #heard = new Map<Solo, number>()

  constructor(onmsg: (m: DetachMsg) => void) {
    if (!CAN_DETACH) return
    this.#ch = new BroadcastChannel(`atlas-explore-${PAIR}`)
    this.#ch.onmessage = (e: MessageEvent<DetachMsg>) => {
      const m = e.data
      if (!SOLO && (m.type === 'hello' || m.type === 'alive')) this.#heard.set(m.panel, Date.now())
      if (!SOLO && m.type === 'dock') this.#docked(m.panel)
      if (SOLO && m.type === 'close' && m.panel === SOLO) window.close()
      onmsg(m)
    }
    if (SOLO) {
      const panel = SOLO
      // the window going: its panel docks back in the Explorer
      window.addEventListener('pagehide', () => this.post({ type: 'dock', panel }))
      this.post({ type: 'hello', panel })
      setInterval(() => this.post({ type: 'alive', panel }), ALIVE_MS)
    }
  }

  post(m: DetachMsg): void {
    this.#ch?.postMessage(m)
  }

  /** the panel in a window of its own; false where the browser refused to open one (a popup blocker) */
  open(panel: Solo, hash: string): boolean {
    if (!CAN_DETACH) return false
    const w = window.open(soloUrl(panel, hash, location), `atlas-${PAIR}-${panel}`, 'popup,width=960,height=680')
    if (!w) return false
    this.#wins.set(panel, w)
    this.#heard.set(panel, Date.now())
    this.detached[panel] = true
    // a window gone without its pagehide (killed, crashed) docks back too. Its handle's `closed` alone is not trusted:
    // WebKit, cross-origin isolated, reports a popup closed while it is open (the handle of a window that changed
    // process), so a panel docks only once its window is also silent for SILENT_MS
    this.#poll ??= setInterval(() => {
      const now = Date.now()
      for (const [p, win] of this.#wins) if (win.closed && now - (this.#heard.get(p) ?? 0) > SILENT_MS) this.#docked(p)
    }, 1000)
    return true
  }

  /** the panel back in the Explorer, its window closed */
  dock(panel: Solo): void {
    this.post({ type: 'close', panel })
    this.#wins.get(panel)?.close()
    this.#docked(panel)
  }

  #docked(panel: Solo): void {
    this.#wins.delete(panel)
    this.#heard.delete(panel)
    this.detached[panel] = false
    if (!this.#wins.size && this.#poll) {
      clearInterval(this.#poll)
      this.#poll = null
    }
  }

  /** the Explorer leaving: its panels' windows close with it */
  destroy(): void {
    for (const p of [...this.#wins.keys()]) this.dock(p)
    this.#ch?.close()
    this.#ch = null
  }
}
