/**
 * Integration tests for "Recommended for you" (RECI-*,
 * docs/testing/recommendations.md, section 2.5).
 *
 * The whole <App /> runs with its real hooks, services, TMDB client and
 * jsdom's localStorage; MSW answers both OMDb and TMDB requests.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { STORAGE_KEY } from '../services/storage'
import { WATCHLIST_KEY } from '../services/watchlist'
import { OMDB_URL, resetOmdb, server } from '../test/omdbServer'
import { resetTmdb, tmdbFails, tmdbFinds, tmdbHandlers, tmdbHold, tmdbRecommends, tmdbRequests } from '../test/tmdbServer'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  server.use(...tmdbHandlers)
  vi.stubEnv('VITE_OMDB_API_KEY', 'test-key')
  vi.stubEnv('VITE_TMDB_API_KEY', 'tmdb-test-key')
})
afterEach(() => {
  resetOmdb()
  resetTmdb()
  window.localStorage.clear()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
afterAll(() => server.close())

/** The Shawshank Redemption, rated 9: the seed. TMDB recommends The Dark Knight (8.5) and Inception (8.4). */
const SHAWSHANK_RATED_9 = { id: 1, imdb_id: 'tt0111161', personal_rating: 9 }

const seedWatched = (entries: object[]) => window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, entries }))
const wishIds = () =>
  (JSON.parse(window.localStorage.getItem(WATCHLIST_KEY) ?? '{"items":[]}').items as { imdb_id: string }[]).map((x) => x.imdb_id)

const section = () => within(screen.getByRole('region', { name: 'Recommended for you' }))
const toWatch = () => within(screen.getByRole('region', { name: 'To Watch' }))
const askButton = () => section().getByRole('button', { name: 'Get recommendations' })
/** Recommended titles in order, read from their "Plan …" buttons. */
const shown = () =>
  section()
    .queryAllByRole('button', { name: /^Plan / })
    .map((b) => b.getAttribute('aria-label')?.replace(/^Plan /, ''))

async function openApp() {
  const user = userEvent.setup()
  render(<App />)
  await waitFor(() => expect(screen.getByRole('status', { hidden: true })).toHaveClass('invisible'))
  return user
}

async function showRecommendations() {
  seedWatched([SHAWSHANK_RATED_9])
  const user = await openApp()
  await user.click(askButton())
  await waitFor(() => expect(shown()).toEqual(['The Dark Knight', 'Inception']))
  return user
}

describe('Recommended for you', () => {
  it('RECI-1 opening the page sends no TMDB request', async () => {
    seedWatched([SHAWSHANK_RATED_9])
    await openApp()
    expect(askButton()).toBeInTheDocument()
    expect(tmdbRequests).toEqual([])
  })

  it('RECI-2 (EP-UI-1) asking shows the recommendations, best first, with year and TMDB rating', async () => {
    await showRecommendations()
    const items = section().getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('The Dark Knight')
    expect(items[0]).toHaveTextContent('2008')
    expect(items[0]).toHaveTextContent('8.5')
    expect(items[1]).toHaveTextContent('Inception')
  })

  it('RECI-3 (EP-UI-2) "Plan it" puts the film on the watchlist and takes it off the recommendations', async () => {
    const user = await showRecommendations()
    await user.click(section().getByRole('button', { name: 'Plan The Dark Knight' }))

    await waitFor(() => expect(shown()).toEqual(['Inception']))
    expect(await toWatch().findByText('The Dark Knight')).toBeInTheDocument()
    expect(screen.getByTestId('watchlist-badge')).toHaveTextContent('1')
    expect(wishIds()).toEqual(['tt0468569'])
  })

  it('RECI-4 (EP-UI-3) a failed save is explained and the film stays recommended', async () => {
    const user = await showRecommendations()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    await user.click(section().getByRole('button', { name: 'Plan The Dark Knight' }))

    expect(await section().findByRole('alert')).toHaveTextContent("Couldn't save")
    expect(shown()).toEqual(['The Dark Knight', 'Inception'])
    expect(screen.getByTestId('watchlist-badge')).toHaveTextContent('0')

    vi.mocked(Storage.prototype.setItem).mockRestore()
    await user.click(askButton())
    await waitFor(() => expect(section().queryByRole('alert')).not.toBeInTheDocument())
    await waitFor(() => expect(shown()).toEqual(['The Dark Knight', 'Inception']))
  })

  it('RECI-5 (EP-UI-4) a recommended film planned another way disappears from the recommendations', async () => {
    const user = await showRecommendations()
    await user.click(toWatch().getByRole('button', { name: 'Plan a film' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Plan a film' }))
    await user.type(dialog.getByLabelText('Find a film'), 'dark knight')
    await user.click(await dialog.findByRole('button', { name: 'The Dark Knight (2008)' }))

    await waitFor(() => expect(shown()).toEqual(['Inception']))
  })

  it.each([
    ['invalid key (401)', 401, 'API key'],
    ['too many requests (429)', 429, 'Too many requests'],
    ['network error', 'network', "Couldn't reach TMDB"],
  ] as const)('RECI-6 (EP-UI-5) %s → its own message, and asking again works', async (_class, how, message) => {
    seedWatched([SHAWSHANK_RATED_9])
    const user = await openApp()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    tmdbFails(how)

    await user.click(askButton())
    expect(await section().findByRole('alert')).toHaveTextContent(message)
    expect(shown()).toEqual([])

    resetTmdb()
    await user.click(askButton())
    await waitFor(() => expect(shown()).toEqual(['The Dark Knight', 'Inception']))
    expect(section().queryByRole('alert')).not.toBeInTheDocument()
  })

  it('RECI-7 (EP-UI-6) no film rated 7 or more → asks the visitor to rate some first', async () => {
    seedWatched([{ ...SHAWSHANK_RATED_9, personal_rating: 6 }])
    const user = await openApp()
    await user.click(askButton())
    expect(await section().findByText(/Rate a few films 7 or higher/)).toBeInTheDocument()
    expect(tmdbRequests).toEqual([])
  })

  it('RECI-7 (EP-UI-6) nothing new to recommend → says so', async () => {
    seedWatched([SHAWSHANK_RATED_9])
    tmdbRecommends(278, [])
    const user = await openApp()
    await user.click(askButton())
    expect(await section().findByText('No new recommendations right now.')).toBeInTheDocument()
  })

  it('RECI-7 (EP-UI-6) no TMDB key → explains how to turn recommendations on, with no button', async () => {
    vi.stubEnv('VITE_TMDB_API_KEY', '')
    seedWatched([SHAWSHANK_RATED_9])
    await openApp()
    expect(section().getByText(/TMDB API key/)).toBeInTheDocument()
    expect(section().queryByRole('button', { name: 'Get recommendations' })).not.toBeInTheDocument()
  })

  // TMDB is held so the second click lands while the first round is still
  // loading: in jsdom, MSW answers so fast that a plain double click arrives
  // only after the round has finished (and then a new round is correct).
  it('RECI-8 (EP-UI-7) clicking again while loading → one round of requests', async () => {
    seedWatched([SHAWSHANK_RATED_9])
    const user = await openApp()
    const release = tmdbHold()

    await user.click(askButton())
    await waitFor(() => expect(tmdbFinds()).toHaveLength(1))
    expect(askButton()).toBeDisabled()
    await user.click(askButton())
    release()

    await waitFor(() => expect(shown()).toEqual(['The Dark Knight', 'Inception']))
    expect(tmdbFinds()).toHaveLength(1)
  })

  // Found by coverage: nothing clicked "Plan it" a second time while saving.
  // The OMDb lookup that follows the save is held, so the card is still there.
  it('RECI-10 clicking "Plan it" again while it is saving → the film is added once, with no error', async () => {
    const user = await showRecommendations()
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get(OMDB_URL, async () => {
        await held
        return HttpResponse.json({ Response: 'True', Title: 'The Dark Knight', Year: '2008', Type: 'movie', Poster: 'N/A' })
      }),
    )

    const plan = section().getByRole('button', { name: 'Plan The Dark Knight' })
    await user.click(plan)
    await user.click(plan)
    release()

    await waitFor(() => expect(shown()).toEqual(['Inception']))
    expect(section().queryByRole('alert')).not.toBeInTheDocument()
    expect(wishIds()).toEqual(['tt0468569'])
  })

  it('RECI-9 (EP-UI-8) the footer credits TMDB as required by its terms', async () => {
    await openApp()
    const footer = within(screen.getByRole('contentinfo'))
    expect(footer.getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.')).toBeInTheDocument()
    expect(footer.getByRole('link', { name: 'The Movie Database (TMDB)' })).toHaveAttribute('href', 'https://www.themoviedb.org/')
  })
})
