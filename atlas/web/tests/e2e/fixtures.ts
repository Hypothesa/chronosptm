// chronosptm atlas: adapted from alignwave v0.1.0 (6efffdedec4e36e7e1b41f4ee7a652b83284ed32), web/tests/fixtures.ts;
// MIT, © 2026 Abhinav Mishra. See COPIED.md.
// Changed: the guard is alignwave's (every request of the page and its workers must be same-origin, blob: or data:;
// anything else fails the test). Added: `go` (opens a route in the project's mode: ?coi=0 when not isolated),
// `settled` (waits until the page has finished reading), `pageErrors` (an uncaught error or a console error fails the
// test) and `oneScroller` (only main#main scrolls: neither the document nor anything inside main but the Explorer's
// panels). In CI, `pageErrors` also records what the page's ResizeObservers are told (resizeTrace): a page that logs a
// ResizeObserver loop has the frames before it attached to the test and printed.
import { writeFileSync } from 'node:fs'
import { test as base, expect, type Page } from '@playwright/test'

/** In CI, a ResizeObserver of the tests' own beside each one the page makes: it observes every element the page
 *  observes and writes down, frame by frame, the sizes it is told (the last 400). It changes no callback of the page's
 *  and reads no layout, so the page lays out as it would without it. When the page logs a ResizeObserver loop, the
 *  80 reports before it and the 20 after are kept in window.__roTrace.snap. */
function resizeTrace() {
  const w = window as unknown as { __roTrace: { lines: string[]; snap: string[] | null; after: number } }
  const t: { lines: string[]; snap: string[] | null; after: number } = (w.__roTrace = { lines: [], snap: null, after: 0 })
  let frame = 0
  const tick = () => { frame++; requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  const push = (line: string) => {
    t.lines.push(line)
    if (t.lines.length > 400) t.lines.shift()
    if (t.snap && t.after < 20) { t.snap.push(line); t.after++ }
  }
  const name = (el: Element) => {
    const card = el.closest('[data-testid=card]')?.getAttribute('aria-labelledby')
    const id = el.getAttribute('data-testid') ?? `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ')[0]}`
    return card ? `${id} in ${card}` : id
  }
  const Native = ResizeObserver
  const spy = new Native((entries) => {
    for (const e of entries) push(`f${frame} ${name(e.target)} ${e.contentRect.width.toFixed(1)}x${e.contentRect.height.toFixed(1)}`)
  })
  const observe = Native.prototype.observe
  Native.prototype.observe = function (this: ResizeObserver, target: Element, options?: ResizeObserverOptions) {
    if (this !== spy) observe.call(spy, target)
    return observe.call(this, target, options)
  }
  addEventListener('error', (e) => {
    if (!String(e.message).includes('ResizeObserver') || t.snap) return
    t.snap = [...t.lines.slice(-80), `f${frame} ERROR ${e.message}`]
  })
}

export const test = base.extend<{ networkGuard: void; pageErrors: string[]; go: (route: string) => Promise<void> }>({
  networkGuard: [
    async ({ context, baseURL }, use) => {
      const origin = new URL(baseURL ?? 'http://127.0.0.1').origin
      const offending: string[] = []
      context.on('request', (req) => {
        const url = req.url()
        if (url.startsWith('blob:') || url.startsWith('data:')) return
        try {
          if (new URL(url).origin === origin) return
        } catch {
          /* unparsable: an offence */
        }
        offending.push(`${req.method()} ${url}`)
      })
      await use()
      expect(offending, 'requests that leave the page').toEqual([])
    },
    { auto: true },
  ],
  pageErrors: [
    async ({ page }, use, info) => {
      if (process.env.CI) await page.addInitScript(resizeTrace)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`console.error: ${m.text()}`)
      })
      await use(errors)
      if (process.env.CI && errors.some((e) => e.includes('ResizeObserver'))) {
        const snap = await page.evaluate(() => (window as unknown as { __roTrace?: { snap: string[] | null } }).__roTrace?.snap ?? null).catch(() => null)
        const body = snap ? snap.join('\n') : 'no trace: the page that logged it was gone, or reloaded'
        console.log(`ResizeObserver trace of ${info.titlePath.join(' › ')}:\n${body}`)
        // a file in the test's own folder of test-results (the list reporter writes no attachment given as a body)
        const file = info.outputPath('resize-observer-trace.txt')
        writeFileSync(file, `${body}\n`)
        await info.attach('resize-observer-trace.txt', { path: file, contentType: 'text/plain' })
      }
      expect(errors, 'uncaught errors and console errors in the page').toEqual([])
    },
    { auto: true },
  ],
  go: async ({ page }, use, info) => {
    const query = String(info.project.metadata.query ?? '')
    await use(async (route: string) => {
      await page.goto(`/${query}#${route}`)
      await settled(page)
    })
  },
})

/** Waits until the page's main region has a heading and no "Reading…/Opening…/Checking…" status is left. */
export async function settled(page: Page) {
  await expect(page.locator('main h1').first()).toBeVisible()
  await expect(page.getByTestId('loading')).toHaveCount(0)
  await expect(page.locator('main [role=status]').filter({ hasText: /^(Reading|Opening|Checking|Loading)/ })).toHaveCount(0)
}

/** As settled(), with locator.waitFor and waitForFunction only (no `expect`: see the axe tests in atlas.spec.ts). */
export async function settledWithoutExpect(page: Page) {
  await page.locator('main h1').first().waitFor()
  await page.waitForFunction(() => !document.querySelector('[data-testid=loading]') && ![...document.querySelectorAll('main [role=status]')].some((e) => /^(Reading|Opening|Checking|Loading)/.test(e.textContent ?? '')), null, { timeout: 30_000 })
}

/** Exactly one vertical scroller: main#main. The document does not scroll, and nothing else that can scroll overflows,
 *  except a panel of the Explorer that scrolls inside the window by design (marked data-scroll-panel). */
export async function oneScroller(page: Page) {
  const r = await page.evaluate(() => {
    const doc = document.scrollingElement!
    const others: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (el.id === 'main' || el.hasAttribute('data-scroll-panel')) continue
      const oy = getComputedStyle(el).overflowY
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0) others.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')}`)
    }
    return { doc: doc.scrollHeight - doc.clientHeight, others }
  })
  expect(r.doc, 'the document scrolls').toBeLessThanOrEqual(1)
  expect(r.others, 'scrollers besides main').toEqual([])
}

/** No refused or failed file, no alert, no failed panel. */
export async function clean(page: Page) {
  await expect(page.locator('[data-testid=refused], [data-testid=failed], main [role=alert]')).toHaveCount(0)
  await expect(page.getByText(/Panel failed/)).toHaveCount(0)
}

export { expect }

/** An entry of the model bar's ⋯ menu (Design A: the Model card, the external viewers, Export, Data sources), the menu
 *  opened first. */
export async function menuItem(page: Page, testid: string) {
  const more = page.getByTestId('header-more')
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click()
  return page.getByTestId('header-menu').getByTestId(testid)
}

/** a control in the curves' Curve options ▾ (Design A: derived, Similar, Show where the dynamics change, the CSV),
 *  the menu opened first where it is closed */
export async function curveOption(page: Page, testid: string) {
  const button = page.getByTestId('curve-options')
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  return page.getByTestId('curve-options-menu').getByTestId(testid)
}

/** Design A: in the Explorer's Experiments tab every group starts folded to one row; open one (by its data-group:
 *  inhibit, knockout, knockdown, remove, withdraw, preset) where it is folded */
export async function knobGroup(page: Page, group: string) {
  const head = page.getByTestId('knobs').locator(`section.grp[data-group="${group}"] > button.grp-h`)
  if ((await head.getAttribute('aria-expanded')) === 'false') await head.click()
}
