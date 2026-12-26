// The Explorer's model switcher, its Model card and its Data sources, over the demo snapshot (invented data): the
// study's models with their distance to measured (runs/distances.json, null is "no distance", never 0); a switch that
// keeps the entity and leaves the change behind, with a notice; every file of the model with its sha256 and a download;
// how the model was checked; and one Data sources drawer per page, with the licences and cite links the Model page's
// missing footer would have had.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { test, expect, settledWithoutExpect, clean } from './fixtures'

const MODEL = '/model/run-open-1'
const STUDY = 'Synthetic2026_atlas_open'
const x = (...items: unknown[]) => encodeURIComponent(JSON.stringify(items))
const KNOCKOUT = x(['knockout', 'K10001'])
const json = (path: string) => JSON.parse(readFileSync(`dist/data/${path}`, 'utf8'))
const atlas = json('atlas.json') as { files: { path: string; sha256: string; bytes: number; kind: string }[]; licences: { scope: string; key: string; license: string | null; doi: string | null }[]; sources: Record<string, Record<string, unknown>> }
const distances = json('runs/distances.json') as { runs: { run_id: string; study_key: string; total: { rss: number | null; n: number } }[] }
/** distance.ts fmtDistance (it cannot be imported here: its imports use Svelte's runes): 3 significant digits */
const fmtDistance = (rss: number) => (rss !== 0 && Math.abs(rss) < 1e-3 ? rss.toExponential(2) : String(+rss.toPrecision(3)))
const hash = (page: Page) => decodeURIComponent(new URL(page.url()).hash)
/** The engine has answered: a simulation, or the stored curves when the model does not run here. */
const answered = (page: Page) => expect(page.getByTestId('engine-status')).toHaveText(/simulated by the atlas|stored trajectories/)
/** No words that say a file read from this browser's store was checked now: it was checked when it was downloaded. */
const READ = /^(downloaded and checked against its sha256|from this browser’s store \((OPFS|Cache Storage)\), verified when downloaded|not read in this visit)$/

/** One of the snapshot's JSON files changed (atlas.json then lists its new sha256, as a snapshot sealed that way would);
 *  the service worker is blocked where this is used, so every file comes from the routes. */
async function patchJson(page: Page, path: string, change: (p: any) => void) {
  const v = json(path)
  change(v)
  const body = Buffer.from(JSON.stringify(v))
  const sha256 = createHash('sha256').update(body).digest('hex')
  await page.route('**/data/atlas.json', async (route) => {
    const res = await route.fetch()
    const a = await res.json()
    Object.assign(a.files.find((f: { path: string }) => f.path === path), { sha256, bytes: body.byteLength })
    await route.fulfill({ response: res, body: JSON.stringify(a) })
  })
  await page.route(`**/data/${path}`, (route) => route.fulfill({ status: 200, contentType: 'application/json', body }))
}

test.describe('the model switcher', () => {
  test('the switcher lists the study’s models with distances', async ({ page, go }) => {
    await go(MODEL)
    await answered(page)
    const button = page.getByTestId('model-switcher')
    await expect(button).toHaveText(/^Model 1 of 2\b/)
    await expect(button).toBeEnabled()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    const menu = page.getByTestId('model-menu')
    await expect(menu).toBeVisible()
    await expect(menu).toContainText(`Models of ${STUDY}`)
    // the distance is the atlas's own, in words
    await expect(menu).toContainText('computed by the atlas (distance to measured)')
    const items = menu.getByTestId('model-item')
    const ours = distances.runs.filter((r) => r.study_key === STUDY)
    await expect(items).toHaveCount(ours.length)
    for (const [i, r] of ours.entries()) {
      const item = items.nth(i)
      await expect(item).toContainText(r.run_id)
      await expect(item.getByTestId('model-distance')).toHaveText(`distance to measured ${fmtDistance(r.total.rss!)} (${r.total.n} points)`)
    }
    // this one is the current page; the other links to its model, at the entity shown here
    await expect(items.first()).toHaveAttribute('aria-current', 'page')
    await expect(items.first()).toContainText('this one')
    await expect(items.nth(1)).not.toHaveAttribute('aria-current', 'page')
    await expect(items.nth(1)).toHaveAttribute('href', '#/model/run-open-2?entity=P10001')
    await expect(menu).toContainText('opens at GENEP1')
    // Escape closes it and gives the focus back; so does a click outside
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(button).toBeFocused()
    await button.click()
    await expect(menu).toBeVisible()
    await page.getByTestId('transport').click({ position: { x: 5, y: 5 } })
    await expect(menu).toHaveCount(0)
    await clean(page)
  })

  test('choosing a model keeps the entity and the view, leaves the change behind and says so; Back returns to it', async ({ page, go }) => {
    await go(`${MODEL}?entity=P10002&net=open&x=${KNOCKOUT}`)
    await answered(page)
    await expect(page.getByTestId('entity-name')).toHaveText('GENEP2')
    await page.getByTestId('model-switcher').click()
    await page.getByTestId('model-menu').getByRole('link', { name: /run-open-2/ }).click()
    await expect.poll(() => hash(page)).toBe('#/model/run-open-2?entity=P10002&net=open')
    await answered(page)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('run-open-2')
    await expect(page.getByTestId('model-switcher')).toHaveText(/^Model 2 of 2\b/)
    await expect(page.getByTestId('entity-name')).toHaveText('GENEP2')
    await expect(page.getByTestId('net-cascade')).toBeVisible()
    const notice = page.getByTestId('switched')
    await expect(notice).toContainText('Your change to run-open-1 (1 knob) was left behind: a change is made on one model’s knobs.')
    await expect(page.getByTestId('knobs').getByRole('tab', { name: /Changes/ })).toHaveText('Changes')
    // the change was not lost: Back returns to it, and the notice goes
    await page.goBack()
    await expect.poll(() => hash(page)).toBe(`#/model/run-open-1?entity=P10002&net=open&x=${decodeURIComponent(KNOCKOUT)}`)
    await answered(page)
    await expect(page.getByTestId('switched')).toHaveCount(0)
    await expect(page.getByTestId('knobs').getByRole('tab', { name: /Changes/ })).toHaveText('Changes1')
    // with no change, a switch says nothing
    await go(MODEL)
    await page.getByTestId('model-switcher').click()
    await page.getByTestId('model-menu').getByRole('link', { name: /run-open-2/ }).click()
    // the entity shown (the model's first) is kept, so the other model opens at it
    await expect.poll(() => hash(page)).toBe('#/model/run-open-2?entity=P10001')
    await answered(page)
    await expect(page.getByTestId('switched')).toHaveCount(0)
    await clean(page)
  })

  test('the breadcrumb leads to Home and the model’s study; the model is the current page', async ({ page, go }) => {
    await go(`${MODEL}?net=open`)
    const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' })
    await expect(crumbs.getByRole('link')).toHaveCount(2)
    await expect(crumbs.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '#/')
    await expect(crumbs.getByRole('link', { name: STUDY })).toHaveAttribute('href', `#/study/${STUDY}`)
    await expect(crumbs.locator('[aria-current=page]')).toHaveText('model')
    await expect(page.locator('a[href^="#/run/"]')).toHaveCount(0)
  })
})

test.describe('the model switcher, a run without a distance', () => {
  test.use({ serviceWorkers: 'block' })
  test('null is no distance, never 0', async ({ page, go }) => {
    await patchJson(page, 'runs/distances.json', (d) => {
      const r = d.runs.find((x: { run_id: string }) => x.run_id === 'run-open-2')
      r.total = { ...r.total, rss: null, n: 0 }
    })
    await go(MODEL)
    await page.getByTestId('model-switcher').click()
    const items = page.getByTestId('model-menu').getByTestId('model-item')
    await expect(items.nth(1).getByTestId('model-distance')).toHaveText('no distance (nothing was compared)')
    await expect(items.nth(0).getByTestId('model-distance')).toHaveText(/^distance to measured \d/)
  })
})

test.describe('the model card', () => {
  test('the model card lists every file with its sha256', async ({ page, go }) => {
    await go(MODEL)
    await answered(page)
    const button = page.getByTestId('model-card')
    await expect(button).toBeEnabled()
    await button.click()
    const card = page.getByRole('dialog', { name: 'Model card' })
    await expect(card).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    // fit, as the run card states it
    const fit = card.getByTestId('card-fit')
    await expect(fit).toContainText('converged')
    await expect(fit).toContainText('not stated: the run card (RUN_CARD.json) states no objective')
    // provenance
    const prov = card.getByTestId('card-provenance')
    await expect(prov).toContainText('PhosKinTime 0.7.2')
    await expect(prov).toContainText('52ee315197f73121a67df38d63e50d3d33889af3')
    await expect(prov.locator('dd').nth(1)).toHaveText('2026-01-01 · run card version 4')
    await expect(prov).toContainText('run run-open-1: licence CC-BY-4.0')
    // how the model was checked: parity.json, in words
    const parity = json('runs/run-open-1/engine/parity.json')
    const checked = card.getByTestId('card-parity')
    await expect(checked).toContainText('reproduces the run’s stored trajectories')
    await expect(checked).toContainText(`${parity.n_compared} points compared, ${parity.n_failed} outside the tolerance`)
    await expect(checked).toContainText('|sim − stored| ≤ 100 · (atol + rtol · |stored|), atol 1e-8, rtol 1e-8')
    await expect(checked).toContainText('sbmlsim-core 0.106.0')
    await expect(checked).toContainText('computed by the atlas (parity of the engine)')
    // every file of the run, as atlas.json lists it: its sha256, and a download of the file as stored
    const files = atlas.files.filter((f) => f.path.startsWith('runs/run-open-1/'))
    expect(files.length).toBeGreaterThan(25)
    const rows = card.getByTestId('file-row')
    await expect(rows).toHaveCount(files.length)
    for (const f of files) {
      const row = card.locator(`[data-testid=file-row][data-path="${f.path}"]`)
      await expect(row, f.path).toContainText(f.sha256)
      await expect(row, f.path).toContainText(f.kind)
      const link = row.getByRole('link', { name: /^Download/ })
      await expect(link, f.path).toHaveAttribute('href', `./data/${f.path}`)
      await expect(link, f.path).toHaveAttribute('download', f.path.split('/').pop()!)
      await expect(row.getByTestId('file-read'), f.path).toHaveText(READ)
    }
    // the files the Explorer read are said to be read
    await expect(card.locator('[data-path="runs/run-open-1/engine/knobs.json"]').getByTestId('file-read')).not.toHaveText('not read in this visit')
    // a download is the file as stored: its sha256 is the one listed
    const xml = files.find((f) => f.path === 'runs/run-open-1/model.xml')!
    const [download] = await Promise.all([page.waitForEvent('download'), card.locator(`[data-path="${xml.path}"]`).getByRole('link', { name: /^Download/ }).click()])
    expect(createHash('sha256').update(readFileSync((await download.path())!)).digest('hex')).toBe(xml.sha256)
    // the bundle, to open in phoskintime-vis; the run's texts as they are
    await expect(card.getByTestId('card-bundle')).toContainText('study_reference.pkt.zip')
    const texts = card.getByTestId('card-texts')
    await texts.getByText('mechanism_a.toml', { exact: true }).click()
    await expect(texts.getByTestId('text-mechanism')).toHaveText(readFileSync('dist/data/runs/run-open-1/mechanism_a.toml', 'utf8'))
    await card.getByRole('button', { name: 'Close the model card' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(button).toBeFocused()
    // Escape closes it too
    await button.click()
    await expect(card).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await clean(page)
  })
})

test.describe('data sources', () => {
  test('data sources open once per page', async ({ page, go }) => {
    await go(MODEL)
    await answered(page)
    // one drawer on the page, open or not
    await expect(page.getByTestId('data-sources')).toHaveCount(1)
    const open = page.getByTestId('data-sources-open')
    await expect(open).toBeEnabled()
    await open.click()
    const ds = page.getByRole('dialog', { name: 'Data sources' })
    await expect(ds).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(page.getByTestId('data-sources')).toHaveCount(1)
    // this model's data: its study's, its run's and the networks' licence records, as atlas.json states them
    const records = ds.getByTestId('licence-record')
    for (const [scope, key] of [['study', STUDY], ['run', 'run-open-1'], ['network', 'network-open']]) {
      const l = atlas.licences.find((r) => r.scope === scope && r.key === key)!
      const rec = records.filter({ hasText: `${scope} ${key}` })
      await expect(rec, `${scope} ${key}`).toHaveCount(1)
      await expect(rec).toContainText(`licence ${l.license}`)
      if (l.doi) await expect(rec.getByRole('link', { name: `doi:${l.doi}` })).toHaveAttribute('href', `https://doi.org/${l.doi}`)
    }
    // where the snapshot comes from: every source of atlas.json, with its version and commit
    const sources = ds.getByTestId('source')
    await expect(sources).toHaveCount(Object.keys(atlas.sources).length)
    await expect(sources.filter({ hasText: 'phoskintime_models' })).toContainText(String(atlas.sources.phoskintime_models.commit))
    // the licences and cite links of the site's footer, which the Model page has none of
    await expect(ds.getByRole('link', { name: 'Third-party licences' })).toHaveAttribute('href', './THIRD_PARTY-LICENSES.txt')
    await expect(ds.getByRole('link', { name: 'CITATION.cff' })).toHaveAttribute('href', './data/CITATION.cff')
    await expect(ds).toContainText('The site is MIT-licensed')
    // the files this visit read, each with its sha256 and how it was read (never "verified now")
    const read = ds.getByTestId('read-row')
    expect(await read.count()).toBeGreaterThan(5)
    const knobs = read.filter({ hasText: 'runs/run-open-1/engine/knobs.json' })
    await expect(knobs).toContainText(atlas.files.find((f) => f.path === 'runs/run-open-1/engine/knobs.json')!.sha256)
    // (allTextContents under a getByRole('dialog', { name }) locator crashes Firefox's content process under the test
    // runner, every time; under the drawer's test id it does not)
    for (const w of await page.getByTestId('data-sources').getByTestId('file-read').allTextContents()) expect(w).toMatch(READ)
    // closed, and opened again: still the one drawer
    await ds.getByRole('button', { name: 'Close data sources' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(open).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(ds).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // the Model card and Data sources are never open together
    await page.getByTestId('model-card').click()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await open.click()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(page.getByTestId('data-sources')).toHaveCount(1)
    await clean(page)
  })
})

// Firefox under the test runner crashes in axe's evaluate once an `expect` has run on the page (atlas.spec.ts), so the
// drawers are opened with locator actions and waits only.
test.describe('accessibility of the drawers (axe)', () => {
  for (const scheme of ['light', 'dark'] as const)
    for (const [name, button] of [['switcher', 'model-switcher'], ['model card', 'model-card'], ['data sources', 'data-sources-open']] as const) {
      test(`${name} open (${scheme})`, async ({ page }, info) => {
        await page.emulateMedia({ colorScheme: scheme })
        await page.goto(`/${String(info.project.metadata.query ?? '')}#${MODEL}`)
        await settledWithoutExpect(page)
        await page.locator(`html[data-theme=${scheme}]`).waitFor()
        await page.waitForFunction(() => /simulated by the atlas|stored trajectories/.test(document.querySelector('[data-testid=engine-status]')?.textContent ?? ''))
        await page.getByTestId(button).click()
        await page.locator(name === 'switcher' ? '[data-testid=model-menu]' : 'dialog[open]').waitFor()
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
        expect(r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`)).toEqual([])
      })
    }
})
