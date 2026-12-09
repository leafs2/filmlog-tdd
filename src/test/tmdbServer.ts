/**
 * Mock TMDB API handlers for integration tests, built with MSW.
 *
 * Add them to the OMDb server for each test (`server.use(...tmdbHandlers)`):
 * the app's real TMDB client then runs unchanged against a fake server.
 */
import { http, HttpResponse } from 'msw'

export const TMDB_URL = 'https://api.themoviedb.org/3'

const movie = (id: number, title: string, release_date: string, vote_average: number) => ({
  id,
  title,
  release_date,
  poster_path: `/poster-${id}.jpg`,
  vote_average,
})

/** IMDb id → TMDB id for the films the tests use as seeds. */
const FIND: Record<string, number> = { tt0111161: 278 }

/** TMDB id → its recommendations. */
const RECOMMENDATIONS: Record<number, ReturnType<typeof movie>[]> = {
  278: [movie(155, 'The Dark Knight', '2008-07-16', 8.5), movie(27205, 'Inception', '2010-07-15', 8.4)],
}

/** TMDB id → IMDb id. */
const IMDB: Record<number, string> = { 155: 'tt0468569', 27205: 'tt1375666', 278: 'tt0111161' }

/** Every TMDB request the app sent, in order (cleared by resetTmdb). */
export const tmdbRequests: URL[] = []

/** When set, every TMDB request fails this way. */
let failure: number | 'network' | null = null
/** When set, replaces the recommendations of these TMDB ids. */
let recommendationOverrides: Record<number, ReturnType<typeof movie>[]> = {}

/** When set, every answer waits until the test releases it. */
let gate: Promise<void> | null = null

/** Record the request, wait while held, and apply a forced failure, if any. */
async function intercept(request: Request): Promise<Response | null> {
  tmdbRequests.push(new URL(request.url))
  if (gate) await gate
  if (failure === 'network') return HttpResponse.error()
  if (failure !== null) return HttpResponse.json({ status_code: 0, status_message: 'Forced failure' }, { status: failure })
  return null
}

const notFound = () => HttpResponse.json({ status_code: 34, status_message: 'Not found' }, { status: 404 })

export const tmdbHandlers = [
  http.get(`${TMDB_URL}/find/:imdbId`, async ({ request, params }) => {
    const forced = await intercept(request)
    if (forced) return forced
    const id = FIND[String(params.imdbId)]
    return HttpResponse.json({ movie_results: id ? [{ id }] : [] })
  }),
  http.get(`${TMDB_URL}/movie/:id/recommendations`, async ({ request, params }) => {
    const forced = await intercept(request)
    if (forced) return forced
    const id = Number(params.id)
    const results = recommendationOverrides[id] ?? RECOMMENDATIONS[id]
    return results ? HttpResponse.json({ page: 1, results }) : notFound()
  }),
  http.get(`${TMDB_URL}/movie/:id/external_ids`, async ({ request, params }) => {
    const forced = await intercept(request)
    if (forced) return forced
    return HttpResponse.json({ imdb_id: IMDB[Number(params.id)] ?? null })
  }),
]

/**
 * Hold every TMDB answer until the returned function is called, e.g. to act
 * while a round is still loading (in jsdom, MSW otherwise answers at once).
 */
export function tmdbHold(): () => void {
  let release!: () => void
  gate = new Promise((resolve) => (release = resolve))
  return () => {
    gate = null
    release()
  }
}

/** Make every TMDB request fail with this HTTP status, or at the network level. */
export const tmdbFails = (how: number | 'network') => {
  failure = how
}

/** Make TMDB answer with these recommendations for a movie. */
export const tmdbRecommends = (tmdbId: number, films: ReturnType<typeof movie>[]) => {
  recommendationOverrides[tmdbId] = films
}

/** Requests to `/find`, i.e. one per seed film looked up. */
export const tmdbFinds = () => tmdbRequests.filter((u) => u.pathname.includes('/find/'))

/** Undo every override and forget recorded requests. */
export function resetTmdb() {
  gate = null
  failure = null
  recommendationOverrides = {}
  tmdbRequests.length = 0
}
