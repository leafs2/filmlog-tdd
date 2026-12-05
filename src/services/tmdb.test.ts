/**
 * TMDB client: the requests it sends, how responses map to our fields, and
 * the equivalence classes of failures (EP-TMDB in
 * docs/testing/recommendations.md, section 2.3).
 *
 * fetch is always a test double, so no test needs the network or a real key.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchImdbId, fetchRecommendations, findTmdbId, type TmdbOptions, type TmdbResult } from './tmdb'

/** A fetch stub answering every request with this status and JSON body. */
const mockFetch = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  }) as unknown as typeof fetch

/** A fetch stub that fails like a dropped connection. */
const offlineFetch = () => vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) as unknown as typeof fetch

/** A fetch stub whose 200 response is not JSON. */
const notJsonFetch = () =>
  vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')),
  }) as unknown as typeof fetch

const KEY = 'test-key'

/** A TMDB recommendations entry with every field we read. */
const tmdbMovie = (overrides: Record<string, unknown> = {}) => ({
  id: 155,
  title: 'The Dark Knight',
  release_date: '2008-07-16',
  poster_path: '/qJ2tW6WMUDux911r6m7haRef0WH.jpg',
  vote_average: 8.5,
  ...overrides,
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('requests', () => {
  it('TMDB-REQ-1 findTmdbId looks the IMDb id up with /find', async () => {
    const fetchFn = mockFetch(200, { movie_results: [{ id: 155 }] })
    await findTmdbId('tt0468569', { apiKey: KEY, fetchFn })
    expect(fetchFn).toHaveBeenCalledWith(
      'https://api.themoviedb.org/3/find/tt0468569?api_key=test-key&external_source=imdb_id',
    )
  })

  it('TMDB-REQ-2 fetchRecommendations asks for the first page', async () => {
    const fetchFn = mockFetch(200, { page: 1, results: [] })
    await fetchRecommendations(155, { apiKey: KEY, fetchFn })
    expect(fetchFn).toHaveBeenCalledWith('https://api.themoviedb.org/3/movie/155/recommendations?api_key=test-key&page=1')
  })

  it('TMDB-REQ-3 fetchImdbId asks for the external ids', async () => {
    const fetchFn = mockFetch(200, { imdb_id: 'tt0468569' })
    await fetchImdbId(155, { apiKey: KEY, fetchFn })
    expect(fetchFn).toHaveBeenCalledWith('https://api.themoviedb.org/3/movie/155/external_ids?api_key=test-key')
  })

  it('TMDB-REQ-4 without an apiKey option, the key comes from VITE_TMDB_API_KEY', async () => {
    vi.stubEnv('VITE_TMDB_API_KEY', 'key-from-env')
    const fetchFn = mockFetch(200, { movie_results: [{ id: 155 }] })
    await findTmdbId('tt0468569', { fetchFn })
    expect(fetchFn).toHaveBeenCalledWith(expect.stringContaining('api_key=key-from-env'))
  })

  // Found by coverage: the "variable not set at all" branch was never run.
  // Unset explicitly, so a developer's own .env.local cannot change the result.
  it('TMDB-REQ-5 no apiKey option and VITE_TMDB_API_KEY not set → no_key, and no request is sent', async () => {
    vi.stubEnv('VITE_TMDB_API_KEY', undefined)
    const fetchFn = mockFetch(200, { movie_results: [{ id: 155 }] })
    expect(await findTmdbId('tt0468569', { fetchFn })).toEqual({ ok: false, reason: 'no_key' })
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe('mapping responses to our fields', () => {
  const options = (body: unknown): TmdbOptions => ({ apiKey: KEY, fetchFn: mockFetch(200, body) })

  it('TMDB-MAP-1 /find → the first movie result’s id', async () => {
    expect(await findTmdbId('tt0468569', options({ movie_results: [{ id: 155 }, { id: 999 }] }))).toEqual({
      ok: true,
      value: 155,
    })
  })

  it('TMDB-MAP-2 a recommendation → our TmdbFilm fields', async () => {
    expect(await fetchRecommendations(1, options({ page: 1, results: [tmdbMovie()] }))).toEqual({
      ok: true,
      value: [
        {
          tmdb_id: 155,
          title: 'The Dark Knight',
          year: '2008',
          poster: 'https://image.tmdb.org/t/p/w342/qJ2tW6WMUDux911r6m7haRef0WH.jpg',
          tmdb_rating: 8.5,
        },
      ],
    })
  })

  it.each([
    ['TMDB-MAP-3', 'empty release date', { release_date: '' }],
    ['TMDB-MAP-3', 'no release date', { release_date: undefined }],
  ])('%s %s → year is ""', async (_id, _class, overrides) => {
    const result = await fetchRecommendations(1, options({ results: [tmdbMovie(overrides)] }))
    expect(result.ok && result.value[0].year).toBe('')
  })

  it('TMDB-MAP-4 no poster → poster is null', async () => {
    const result = await fetchRecommendations(1, options({ results: [tmdbMovie({ poster_path: null })] }))
    expect(result.ok && result.value[0].poster).toBeNull()
  })

  it('TMDB-MAP-5 no recommendations → an empty list, not an error', async () => {
    expect(await fetchRecommendations(1, options({ page: 1, results: [] }))).toEqual({ ok: true, value: [] })
  })

  it('TMDB-MAP-6 external ids → the IMDb id', async () => {
    expect(await fetchImdbId(155, options({ imdb_id: 'tt0468569' }))).toEqual({ ok: true, value: 'tt0468569' })
  })

  it.each([
    ['TMDB-MAP-7', 'null', { imdb_id: null }],
    ['TMDB-MAP-7', 'empty string', { imdb_id: '' }],
    ['TMDB-MAP-7', 'missing', {}],
  ])('%s IMDb id %s → null (TMDB has none)', async (_id, _class, body) => {
    expect(await fetchImdbId(155, options(body))).toEqual({ ok: true, value: null })
  })
})

type Call = (options: TmdbOptions) => Promise<TmdbResult<unknown>>

/** Every endpoint, with a body it accepts as a success. */
const endpoints: [string, Call, unknown][] = [
  ['findTmdbId', (o) => findTmdbId('tt0468569', o), { movie_results: [{ id: 155 }] }],
  ['fetchRecommendations', (o) => fetchRecommendations(155, o), { page: 1, results: [tmdbMovie()] }],
  ['fetchImdbId', (o) => fetchImdbId(155, o), { imdb_id: 'tt0468569' }],
]

describe.each(endpoints)('equivalence classes — %s', (_name, call, okBody) => {
  const failure = (reason: string) => ({ ok: false, reason })

  it('EP-TMDB-1 200 with data → ok', async () => {
    expect((await call({ apiKey: KEY, fetchFn: mockFetch(200, okBody) })).ok).toBe(true)
  })

  it('EP-TMDB-2 404 → not_found', async () => {
    expect(await call({ apiKey: KEY, fetchFn: mockFetch(404, { status_code: 34 }) })).toEqual(failure('not_found'))
  })

  it('EP-TMDB-3 401 → invalid_key', async () => {
    expect(await call({ apiKey: KEY, fetchFn: mockFetch(401, { status_code: 7 }) })).toEqual(failure('invalid_key'))
  })

  it('EP-TMDB-4 429 → rate_limited', async () => {
    expect(await call({ apiKey: KEY, fetchFn: mockFetch(429, { status_code: 25 }) })).toEqual(failure('rate_limited'))
  })

  it('EP-TMDB-5 fetch fails (offline) → network', async () => {
    expect(await call({ apiKey: KEY, fetchFn: offlineFetch() })).toEqual(failure('network'))
  })

  it.each([
    ['500', () => mockFetch(500, { status_code: 11 })],
    ['response is not JSON', notJsonFetch],
  ])('EP-TMDB-6 %s → network', async (_class, makeFetch) => {
    expect(await call({ apiKey: KEY, fetchFn: makeFetch() })).toEqual(failure('network'))
  })

  it('EP-TMDB-7 empty api key → no_key, and no request is sent', async () => {
    const fetchFn = mockFetch(200, okBody)
    expect(await call({ apiKey: '', fetchFn })).toEqual(failure('no_key'))
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe('equivalence classes — response-specific', () => {
  it('EP-TMDB-2 /find with no movie results → not_found', async () => {
    expect(await findTmdbId('tt9999999', { apiKey: KEY, fetchFn: mockFetch(200, { movie_results: [] }) })).toEqual({
      ok: false,
      reason: 'not_found',
    })
  })

  it.each([
    ['findTmdbId without movie_results', () => findTmdbId('tt0468569', { apiKey: KEY, fetchFn: mockFetch(200, {}) })],
    ['fetchRecommendations without results', () => fetchRecommendations(155, { apiKey: KEY, fetchFn: mockFetch(200, { page: 1 }) })],
  ])('EP-TMDB-6 %s → network', async (_class, call) => {
    expect(await call()).toEqual({ ok: false, reason: 'network' })
  })
})
