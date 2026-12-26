// The site's sidebar on each page (src/lib/ui/sidebar.ts): folded on the Model page in a narrow window, unless the
// visitor chose this session.
import { describe, expect, it } from 'vitest'
import { FOLD_BELOW, rememberSidebar, sidebarChoice, sidebarOpenFor } from '../../src/lib/ui/sidebar'

describe('the sidebar', () => {
  it('starts folded on the Model page below 1280 px, open elsewhere and in a wider window', () => {
    expect(FOLD_BELOW).toBe(1280)
    expect(sidebarOpenFor(true, 1024, null)).toBe(false)
    expect(sidebarOpenFor(true, 1279, null)).toBe(false)
    expect(sidebarOpenFor(true, 1280, null)).toBe(true)
    expect(sidebarOpenFor(false, 1024, null)).toBe(true)
  })

  it('the visitor’s choice holds on every page, kept for the session (in memory where there is no session storage)', () => {
    expect(sidebarOpenFor(true, 1024, true)).toBe(true)
    expect(sidebarOpenFor(false, 1600, false)).toBe(false)
    expect(sidebarChoice()).toBeNull()
    rememberSidebar(true)
    expect(sidebarChoice()).toBe(true)
    rememberSidebar(false)
    expect(sidebarChoice()).toBe(false)
  })
})
