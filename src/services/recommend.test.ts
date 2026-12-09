/**
 * The recommendation flow (EP-REC and BVA-LOOKUP in
 * docs/testing/recommendations.md, sections 2.4 and 3.4).
 *
 * TMDB is replaced by a fake client that answers from tables and logs every
 * call, so the tests can check both the result and which requests were sent.
 */
import { describe, expect, it, vi } from 'vitest'
import { makeMovie } from '../test/factories'
import type { TmdbFilm } from '../types/recommend'
import { getRecommendations, type RecommendInput, type TmdbClient } from './recommend'
import type { TmdbFailure, TmdbResult } from './tmdb'

type Fail = { fail: TmdbFailure }
const isFail = (value: unknown): value is Fail => typeof value === 'object' && value !== null && 'fail' in value

interface FakeData {
  /** IMDb id → TMDB id. Missing → not_found. */
  tmdbIds?: Record<string, number | Fail>
  /** TMDB id → its recommendations. Missing → an empty list. */
  recs?: Record<number, TmdbFilm[] | Fail>
  /** TMDB id → IMDb id. Missing → imdbOf(tmdbId). */
  imdbIds?: Record<number, string | null | Fail>
}

/** The IMDb id the fake gives a TMDB id unless told otherwise. */
const imdbOf = (tmdbId: number) => `tt${String(tmdbId).padStart(7, '0')}`

/** A fake TMDB client. `calls` lists every request, e.g. "find tt1000001", "recs 101", "imdb 201". */
function fakeTmdb(data: FakeData = {}) {
  const calls: string[] = []
  const answer = <T>(value: T | Fail): TmdbResult<T> =>
    isFail(value) ? { ok: false, reason: value.fail } : { ok: true, value }

  const client: TmdbClient = {
    findTmdbId: async (imdbId) => {
      calls.push(`find ${imdbId}`)
      const id = data.tmdbIds?.[imdbId]
      return id === undefined ? { ok: false, reason: 'not_found' } : answer(id)
    },
    fetchRecommendations: async (tmdbId) => {
      calls.push(`recs ${tmdbId}`)
      return answer(data.recs?.[tmdbId] ?? [])
    },
    fetchImdbId: async (tmdbId) => {
      calls.push(`imdb ${tmdbId}`)
      return answer(data.imdbIds && tmdbId in data.imdbIds ? data.imdbIds[tmdbId] : imdbOf(tmdbId))
    },
  }
  return { client, calls }
}

/** A TMDB film; override only what matters. */
const film = (tmdb_id: number, overrides: Partial<TmdbFilm> = {}): TmdbFilm => ({
  tmdb_id,
  title: `Film ${tmdb_id}`,
  year: '2010',
  poster: null,
  tmdb_rating: 7,
  ...overrides,
})

/** `count` films with TMDB ids from `first`; equal ratings, so they rank by title (= by id). */
const films = (first: number, count: number) => Array.from({ length: count }, (_, i) => film(first + i))

/** A watched film that is not a seed (not rated). */
const watchedOnly = (imdb_id: string) => makeMovie({ imdb_id, personal_rating: 0 })

// Three seeds (rated 9, 8, 7.5) and one film rated too low to be a seed.
const seedA = makeMovie({ id: 1, imdb_id: 'tt1000001', personal_rating: 9 })
const seedB = makeMovie({ id: 2, imdb_id: 'tt1000002', personal_rating: 8 })
const seedC = makeMovie({ id: 3, imdb_id: 'tt1000003', personal_rating: 7.5 })
const lowRated = makeMovie({ id: 4, imdb_id: 'tt1000004', personal_rating: 6 })
const TMDB_IDS = { tt1000001: 101, tt1000002: 102, tt1000003: 103 }

const input = (overrides: Partial<RecommendInput> = {}): RecommendInput => ({
  watched: [seedA, seedB, seedC, lowRated],
  watchlist: [],
  ...overrides,
})

/** The usual answers: 201 recommended by all three seeds, 203 (rated 9) and 202 (rated 8) by one each. */
const usual: FakeData = {
  tmdbIds: TMDB_IDS,
  recs: {
    101: [film(201), film(202, { tmdb_rating: 8 })],
    102: [film(201), film(203, { tmdb_rating: 9 })],
    103: [film(201)],
  },
}

const ids = (result: Awaited<ReturnType<typeof getRecommendations>>) => (result.ok ? result.films.map((f) => f.tmdb_id) : result)

describe('getRecommendations — equivalence classes', () => {
  it('EP-REC-1 three seeds found → ranked recommendations with lower-case IMDb ids', async () => {
    const { client, calls } = fakeTmdb(usual)
    const result = await getRecommendations(input(), { client })

    expect(result).toEqual({
      ok: true,
      films: [
        { ...film(201), seed_count: 3, imdb_id: 'tt0000201' },
        { ...film(203, { tmdb_rating: 9 }), seed_count: 1, imdb_id: 'tt0000203' },
        { ...film(202, { tmdb_rating: 8 }), seed_count: 1, imdb_id: 'tt0000202' },
      ],
    })
    // Only the seeds are looked up, best rated first; the film rated 6 is not.
    expect(calls.filter((c) => c.startsWith('find'))).toEqual(['find tt1000001', 'find tt1000002', 'find tt1000003'])
    expect(calls.filter((c) => c.startsWith('recs'))).toEqual(['recs 101', 'recs 102', 'recs 103'])
  })

  it('EP-REC-2 no film rated 7 or more → no_seeds, and no request is sent', async () => {
    const { client, calls } = fakeTmdb(usual)
    expect(await getRecommendations(input({ watched: [lowRated] }), { client })).toEqual({ ok: false, reason: 'no_seeds' })
    expect(calls).toEqual([])
  })

  it('EP-REC-3 one seed not on TMDB → the other seeds are used', async () => {
    const { client, calls } = fakeTmdb({
      tmdbIds: { tt1000001: 101, tt1000003: 103 },
      recs: { 101: [film(201)], 103: [film(203)] },
    })
    expect(ids(await getRecommendations(input(), { client }))).toEqual([201, 203])
    expect(calls).toContain('find tt1000002')
    expect(calls.some((c) => c.startsWith('recs') && c !== 'recs 101' && c !== 'recs 103')).toBe(false)
  })

  it.each([
    ['looking the seed up', { tmdbIds: { ...TMDB_IDS, tt1000002: { fail: 'network' } } }],
    ['fetching its recommendations', { recs: { ...usual.recs, 102: { fail: 'network' } } }],
  ] as [string, FakeData][])('EP-REC-4 one seed fails with a network error while %s → the other seeds are used', async (_step, broken) => {
    const { client } = fakeTmdb({ ...usual, ...broken })
    // Without seed B, 203 is no longer recommended.
    expect(ids(await getRecommendations(input(), { client }))).toEqual([201, 202])
  })

  it.each([
    [
      'looking the seeds up',
      { tmdbIds: { tt1000001: { fail: 'network' }, tt1000002: { fail: 'network' }, tt1000003: { fail: 'network' } } },
    ],
    [
      'fetching their recommendations',
      { tmdbIds: TMDB_IDS, recs: { 101: { fail: 'network' }, 102: { fail: 'network' }, 103: { fail: 'network' } } },
    ],
  ] as [string, FakeData][])('EP-REC-5 every seed fails with a network error while %s → network', async (_step, data) => {
    const { client } = fakeTmdb(data)
    expect(await getRecommendations(input(), { client })).toEqual({ ok: false, reason: 'network' })
  })

  it('EP-REC-6 no seed is on TMDB → ok, with no recommendations', async () => {
    const { client } = fakeTmdb({ recs: usual.recs })
    expect(await getRecommendations(input(), { client })).toEqual({ ok: true, films: [] })
  })

  // A failure the visitor must act on stops the round at once: nothing is sent after it.
  it.each([
    ['EP-REC-7', 'invalid_key', 'looking up the first seed', 'find tt1000001', { tmdbIds: { ...TMDB_IDS, tt1000001: { fail: 'invalid_key' } } }],
    ['EP-REC-7', 'invalid_key', 'fetching recommendations', 'recs 101', { recs: { ...usual.recs, 101: { fail: 'invalid_key' } } }],
    ['EP-REC-7', 'invalid_key', 'looking up an IMDb id', 'imdb 201', { imdbIds: { 201: { fail: 'invalid_key' } } }],
    ['EP-REC-8', 'rate_limited', 'looking up the first seed', 'find tt1000001', { tmdbIds: { ...TMDB_IDS, tt1000001: { fail: 'rate_limited' } } }],
    ['EP-REC-8', 'rate_limited', 'fetching recommendations', 'recs 101', { recs: { ...usual.recs, 101: { fail: 'rate_limited' } } }],
    ['EP-REC-8', 'rate_limited', 'looking up an IMDb id', 'imdb 201', { imdbIds: { 201: { fail: 'rate_limited' } } }],
  ] as [string, TmdbFailure, string, string, FakeData][])(
    '%s %s while %s → that reason, and no further request',
    async (_id, reason, _step, failingCall, broken) => {
      const { client, calls } = fakeTmdb({ ...usual, ...broken })
      expect(await getRecommendations(input(), { client })).toEqual({ ok: false, reason })
      expect(calls.at(-1)).toBe(failingCall)
      expect(calls.filter((c) => c === failingCall)).toHaveLength(1)
    },
  )

  it('EP-REC-9 a network error while looking up an IMDb id → that film is skipped', async () => {
    const { client } = fakeTmdb({ ...usual, imdbIds: { 201: { fail: 'network' } } })
    expect(ids(await getRecommendations(input(), { client }))).toEqual([203, 202])
  })

  it('EP-REC-9 failed IMDb id lookups still count toward the 20-lookup limit', async () => {
    const failing = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [301 + i, { fail: 'network' as const }]))
    const { client, calls } = fakeTmdb({ tmdbIds: TMDB_IDS, recs: { 101: films(301, 25) }, imdbIds: failing })
    expect(await getRecommendations(input({ watched: [seedA] }), { client })).toEqual({ ok: true, films: [] })
    expect(calls.filter((c) => c.startsWith('imdb'))).toHaveLength(20)
  })

  it('EP-REC-10 no TMDB key (real client) → no_key, and no request is sent', async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch
    expect(await getRecommendations(input(), { apiKey: '', fetchFn })).toEqual({ ok: false, reason: 'no_key' })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('EP-REC-11 candidates already watched (not as a seed) or on the watchlist → left out', async () => {
    const { client } = fakeTmdb(usual)
    const result = await getRecommendations(
      input({ watched: [seedA, seedB, seedC, watchedOnly('tt0000201')], watchlist: [{ imdb_id: 'tt0000203' }] }),
      { client },
    )
    expect(ids(result)).toEqual([202])
  })

  it('EP-REC-12 TMDB does not know a candidate’s external ids (not_found) → that film is skipped', async () => {
    const { client } = fakeTmdb({ ...usual, imdbIds: { 201: { fail: 'not_found' } } })
    expect(ids(await getRecommendations(input(), { client }))).toEqual([203, 202])
  })
})

describe('getRecommendations — with the real TMDB client', () => {
  // Found by coverage: the real client's recommendations and external-ids
  // calls were never run, so nothing checked that the key and fetch reach them.
  it('REC-REAL-1 the api key and fetch are used for all three kinds of request', async () => {
    const answers: [RegExp, unknown][] = [
      [/\/find\/tt1000001\?/, { movie_results: [{ id: 101 }] }],
      [/\/movie\/101\/recommendations\?/, { results: [{ id: 201, title: 'Film 201', release_date: '2010-01-01', poster_path: null, vote_average: 7 }] }],
      [/\/movie\/201\/external_ids\?/, { imdb_id: 'tt0000201' }],
    ]
    const fetchFn = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => answers.find(([pattern]) => pattern.test(url))?.[1],
    })) as unknown as typeof fetch

    const result = await getRecommendations(input({ watched: [seedA] }), { apiKey: 'real-key', fetchFn })

    expect(ids(result)).toEqual([201])
    const urls = vi.mocked(fetchFn).mock.calls.map(([url]) => String(url))
    expect(urls).toHaveLength(3)
    expect(urls.every((url) => url.includes('api_key=real-key'))).toBe(true)
  })
})

describe('getRecommendations — boundary values', () => {
  it('BVA-LIMIT-4 11 new candidates → 10 shown, and the 11th IMDb id is never looked up', async () => {
    const { client, calls } = fakeTmdb({ tmdbIds: TMDB_IDS, recs: { 101: films(301, 11) } })
    const result = await getRecommendations(input({ watched: [seedA] }), { client })
    expect(ids(result)).toEqual(films(301, 10).map((f) => f.tmdb_id))
    expect(calls.filter((c) => c.startsWith('imdb'))).toHaveLength(10)
    expect(calls).not.toContain('imdb 311')
  })

  it('BVA-LOOKUP-1 the first 19 candidates already watched, the 20th new → 20 lookups, 1 shown', async () => {
    const watched = [seedA, ...films(301, 19).map((f) => watchedOnly(imdbOf(f.tmdb_id)))]
    const { client, calls } = fakeTmdb({ tmdbIds: TMDB_IDS, recs: { 101: films(301, 20) } })
    expect(ids(await getRecommendations(input({ watched }), { client }))).toEqual([320])
    expect(calls.filter((c) => c.startsWith('imdb'))).toHaveLength(20)
  })

  it('BVA-LOOKUP-2 the first 20 candidates already watched, the 21st new → stops after 20 lookups, none shown', async () => {
    const watched = [seedA, ...films(301, 20).map((f) => watchedOnly(imdbOf(f.tmdb_id)))]
    const { client, calls } = fakeTmdb({ tmdbIds: TMDB_IDS, recs: { 101: films(301, 21) } })
    expect(await getRecommendations(input({ watched }), { client })).toEqual({ ok: true, films: [] })
    expect(calls.filter((c) => c.startsWith('imdb'))).toHaveLength(20)
    expect(calls).not.toContain('imdb 321')
  })

  it('BVA-LOOKUP-3 a seed recommended by another seed → left out without a lookup', async () => {
    const { client, calls } = fakeTmdb({
      tmdbIds: TMDB_IDS,
      recs: { 101: [film(102), film(201)], 102: [film(201)] },
    })
    expect(ids(await getRecommendations(input({ watched: [seedA, seedB] }), { client }))).toEqual([201])
    expect(calls).not.toContain('imdb 102')
  })
})
