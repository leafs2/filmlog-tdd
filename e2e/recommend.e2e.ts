/**
 * E2E — "Recommended for you" in a real browser (E2E-13 … E2E-16).
 * Specification: docs/testing/recommendations.md (sections 1.5 and 5.5).
 */
import type { Page } from 'puppeteer'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { aria, click, closeBrowser, launchBrowser, openApp, PHONE, screenshotOnFailure, textContrast, waitForApp } from './support'

let page: Page | undefined
beforeAll(launchBrowser)
afterAll(closeBrowser)
afterEach(async (ctx) => {
  await screenshotOnFailure(page, ctx.task.name, ctx.task.result?.state === 'fail')
  await page?.browserContext().close()
  page = undefined
})

const SECTION = 'section[aria-label="Recommended for you"]'
/** Watched and rated 9: the only seed. TMDB recommends The Dark Knight and Inception for it. */
const shawshank = { id: 1, imdb_id: 'tt0111161', personal_rating: 9, mood_labels: ['Moving'], watch_date: '2024-03-01', watch_location: 1 }

const badge = (p: Page, id: string) => p.$eval(`[data-testid="${id}"]`, (e) => e.textContent?.trim())
/** Titles of the recommendation cards, in order. */
const shown = (p: Page) => p.$$eval(`${SECTION} li p:first-child`, (els) => els.map((e) => e.textContent?.trim()))
const IDLE = 'Find films like the ones you rated highest.'
const sectionText = (p: Page) => p.$eval(SECTION, (e) => e.textContent ?? '')
const waitForCards = (p: Page, count: number) =>
  p.waitForFunction((sel, n) => document.querySelectorAll(`${sel} li`).length === n, {}, SECTION, count)

/** Press Tab until the element named `name` has focus (keyboard only, like a visitor would). */
async function tabTo(p: Page, name: string, maxPresses = 80) {
  for (let i = 0; i < maxPresses; i++) {
    await p.keyboard.press('Tab')
    const focused = await p.evaluate(
      () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim(),
    )
    if (focused === name) return
  }
  throw new Error(`Tab never reached "${name}"`)
}

describe('Recommended for you', () => {
  it('E2E-13 ask, plan a recommended film, and it stays planned after a reload', async () => {
    const app = await openApp({ entries: [shawshank] })
    page = app.page
    expect(app.log.tmdb).toEqual([]) // nothing is fetched until the visitor asks
    expect(await sectionText(page)).toContain(IDLE)

    await click(page, 'Get recommendations')
    await waitForCards(page, 2)
    expect(await shown(page)).toEqual(['The Dark Knight', 'Inception'])
    expect(await sectionText(page)).toContain('2008 · TMDB 8.5')
    expect(app.log.tmdb).toEqual([
      '/find/tt0111161',
      '/movie/278/recommendations',
      '/movie/155/external_ids',
      '/movie/27205/external_ids',
    ])

    await click(page, 'Plan The Dark Knight')
    await waitForCards(page, 1)
    expect(await shown(page)).toEqual(['Inception'])
    expect(await badge(page, 'watchlist-badge')).toBe('1 To Watch')

    await page.reload()
    await waitForApp(page)
    expect(await badge(page, 'watchlist-badge')).toBe('1 To Watch')
    expect(app.log.tmdb).toHaveLength(4) // the reload asks TMDB nothing
    expect(await sectionText(page)).toContain(IDLE)
  })

  it('E2E-14 TMDB rejects the key → the visitor is told what to check', async () => {
    const app = await openApp({ entries: [shawshank], tmdb: { status: 401 } })
    page = app.page

    await click(page, 'Get recommendations')
    const alert = await page.locator(`${SECTION} [role=alert]`).waitHandle()
    expect(await alert.evaluate((e) => e.textContent)).toContain('TMDB rejected the API key')
    expect(await page.$$(`${SECTION} li`)).toHaveLength(0)
  })

  it('E2E-15 the whole flow works with the keyboard alone', async () => {
    const app = await openApp({ entries: [shawshank] })
    page = app.page

    await tabTo(page, 'Get recommendations')
    await page.keyboard.press('Enter')
    await waitForCards(page, 2)
    await tabTo(page, 'Plan The Dark Knight')
    await page.keyboard.press('Enter')
    await waitForCards(page, 1)
    expect(await badge(page, 'watchlist-badge')).toBe('1 To Watch')
  })

  it('E2E-16 on a 390px phone the cards fit and the text is readable', async () => {
    const app = await openApp({ viewport: PHONE, entries: [shawshank] })
    page = app.page
    await page.locator(aria('Get recommendations')).click()
    await waitForCards(page, 2)

    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    const cards = await page.$$eval(`${SECTION} li`, (els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect()
        return { left: Math.floor(r.left), right: Math.ceil(r.right) }
      }),
    )
    for (const c of cards) {
      expect(c.left).toBeGreaterThanOrEqual(0)
      expect(c.right).toBeLessThanOrEqual(PHONE.width)
    }
    const { measured } = await textContrast(page, SECTION)
    expect(measured.length).toBeGreaterThan(0)
    expect(measured.filter((t) => t.ratio < 4.5)).toEqual([])
  })
})
