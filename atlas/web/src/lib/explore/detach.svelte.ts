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
  /** an Explorer on this pair, loaded at `since`: one that took its pair back from the tab's session asks so, and an
   *  older one still open answers */
  | { type: 'explorer'; since: number }

const search = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search)
const soloParam = search.get('solo')
/** this window's panel, where it is a panel's window; null in the Explorer itself */
export const SOLO: Solo | null = (SOLOS as readonly string[]).includes(soloParam ?? '') ? (soloParam as Solo) : null
const PAIR_KEY = 'atlas.explore.pair'
const newPair = (): string => Math.random().toString(36).slice(2, 10)
/** when this page loaded: of two Explorers on one pair, the older keeps it */
const LOADED = Date.now()
/** the Explorer's pair. An Explorer reloaded (the service worker's reload on a first visit, which can come after the
 *  page looks ready, or F5) keeps it, so that the windows it opened stay its own: its pair is in this tab's session
 *  while a panel is in a window (written as the window opens: Firefox loses what pagehide writes when the first
 *  visit's reload makes the page cross-origin isolated) and as it goes, and it takes it back, once, on its next load.
 *  A tab duplicated has a copy of that session: its Explorer asks on the pair whether another is there, and if one
 *  answers it moves to a pair of its own (see Detach) */
function explorerPair(): string | null {
  let kept: string | null = null
  try {
    kept = sessionStorage.getItem(PAIR_KEY)
    sessionStorage.removeItem(PAIR_KEY)
  } catch { /* no session storage: a new pair */ }
  return kept || null
}
const KEPT = SOLO ? null : explorerPair()
/** the pair of windows this one belongs to (its Explorer's, for a panel's window) */
export let PAIR: string = (SOLO && search.get('pair')) || KEPT || newPair()
/** the pair in this tab's session (true), or out of it */
function keepPair(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(PAIR_KEY, PAIR)
    else sessionStorage.removeItem(PAIR_KEY)
  } catch { /* the windows open now will not be this tab's again */ }
}
if (!SOLO && typeof window !== 'undefined') window.addEventListener('pagehide', () => keepPair(true))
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
  /** when each panel last docked back */
  #dockedAt = new Map<Solo, number>()

  constructor(onmsg: (m: DetachMsg) => void) {
    if (!CAN_DETACH) return
    this.#join(onmsg)
    // a pair taken back from the tab's session: another Explorer still on it (this tab is a copy of its tab) answers
    if (KEPT !== null && PAIR === KEPT) this.post({ type: 'explorer', since: LOADED })
    if (SOLO) {
      const panel = SOLO
      // the window going: its panel docks back in the Explorer
      window.addEventListener('pagehide', () => this.post({ type: 'dock', panel }))
      this.post({ type: 'hello', panel })
      setInterval(() => this.post({ type: 'alive', panel }), ALIVE_MS)
    }
  }

  #join(onmsg: (m: DetachMsg) => void): void {
    this.#ch = new BroadcastChannel(`atlas-explore-${PAIR}`)
    this.#ch.onmessage = (e: MessageEvent<DetachMsg>) => {
      const m = e.data
      if (m.type === 'explorer') {
        if (SOLO) return
        if (m.since > LOADED) this.post({ type: 'explorer', since: LOADED })
        else if (m.since < LOADED) this.#leave(onmsg)
        return
      }
      if (!SOLO && (m.type === 'hello' || m.type === 'alive')) this.#heard.set(m.panel, Date.now())
      if (!SOLO && m.type === 'hello') this.#watch(m.panel)
      if (!SOLO && m.type === 'dock') this.#docked(m.panel)
      if (SOLO && m.type === 'close' && m.panel === SOLO) window.close()
      // a window of this pair this Explorer did not open (it opened it before a reload): its panel is in that window,
      // and the window is told this Explorer's view, as on its hello. Not a window just docked back, whose last
      // 'alive' may come after its Dock back
      if (!SOLO && m.type === 'alive' && !this.detached[m.panel] && Date.now() - (this.#dockedAt.get(m.panel) ?? -Infinity) > SILENT_MS) {
        this.#watch(m.panel)
        onmsg({ type: 'hello', panel: m.panel })
        return
      }
      onmsg(m)
    }
  }

  /** an older Explorer is on this pair (this tab is a copy of its tab): its windows stay its own, and this Explorer
   *  moves to a pair of its own */
  #leave(onmsg: (m: DetachMsg) => void): void {
    this.#ch?.close()
    for (const p of SOLOS) if (this.detached[p]) this.#docked(p)
    PAIR = newPair()
    this.#join(onmsg)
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
    this.#watch(panel)
    return true
  }

  /** the panel in a window: watched until it docks back */
  #watch(panel: Solo): void {
    this.#heard.set(panel, Date.now())
    this.detached[panel] = true
    keepPair(true)
    // a window gone without its pagehide (killed, crashed) docks back too. Its handle's `closed` alone is not trusted:
    // WebKit, cross-origin isolated, reports a popup closed while it is open (the handle of a window that changed
    // process), so a panel docks only once its window is also silent for SILENT_MS; a window this Explorer has no
    // handle of (one it opened before a reload) docks on its silence alone
    this.#poll ??= setInterval(() => {
      const now = Date.now()
      for (const p of SOLOS) {
        if (!this.detached[p]) continue
        const win = this.#wins.get(p)
        if ((win ? win.closed : true) && now - (this.#heard.get(p) ?? 0) > SILENT_MS) this.#docked(p)
      }
    }, 1000)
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
    this.#dockedAt.set(panel, Date.now())
    this.detached[panel] = false
    if (SOLOS.some((p) => this.detached[p])) return
    keepPair(false)
    if (this.#poll) {
      clearInterval(this.#poll)
      this.#poll = null
    }
  }

  /** the Explorer leaving: its panels' windows close with it */
  destroy(): void {
    for (const p of SOLOS) if (this.detached[p]) this.dock(p)
    this.#ch?.close()
    this.#ch = null
  }
}
