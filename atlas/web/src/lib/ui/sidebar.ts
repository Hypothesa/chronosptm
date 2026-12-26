// The site's sidebar: open on every page, except that the Model page (the Explorer, which needs the width) starts with
// it folded in a window narrower than FOLD_BELOW. The visitor's own choice (the ☰ button) is kept for the session and
// then holds on every page.

/** Below this viewport width (px) the Model page starts with the sidebar folded. */
export const FOLD_BELOW = 1280
const KEY = 'atlas.sidebar'
/** the choice, also where the browser keeps no session storage */
let held: boolean | null = null

/** Whether the sidebar is open on a page: the visitor's choice when there is one, else folded on the Model page in a
 *  window narrower than FOLD_BELOW, else open. */
export function sidebarOpenFor(model: boolean, width: number, choice: boolean | null): boolean {
  if (choice !== null) return choice
  return !(model && width < FOLD_BELOW)
}

/** The visitor's choice this session: true open, false folded, null none (or no session storage). */
export function sidebarChoice(): boolean | null {
  try {
    const v = sessionStorage.getItem(KEY)
    return v === 'open' ? true : v === 'folded' ? false : held
  } catch {
    return held
  }
}

/** Keeps the visitor's choice for the session. */
export function rememberSidebar(open: boolean) {
  held = open
  try {
    sessionStorage.setItem(KEY, open ? 'open' : 'folded')
  } catch {
    /* no session storage: held in memory */
  }
}
