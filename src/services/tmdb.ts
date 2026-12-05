import type { TmdbFilm } from '../types/recommend'

/**
 * TMDB client for recommendations.
 * Requests and error classes are specified in docs/testing/recommendations.md
 * (sections 1.4 and 2.3). Never throws: every failure is a result.
 */

export const TMDB_BASE = 'https://api.themoviedb.org/3'
export const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w342'

export interface TmdbOptions {
  /** Defaults to VITE_TMDB_API_KEY. An empty key means recommendations are off. */
  apiKey?: string
  fetchFn?: typeof fetch
}

/** Why a request gave no data — each asks the visitor for a different action. */
export type TmdbFailure = 'no_key' | 'not_found' | 'invalid_key' | 'rate_limited' | 'network'

export type TmdbResult<T> = { ok: true; value: T } | { ok: false; reason: TmdbFailure }

/** The fields we read from TMDB responses. */
interface FindResponse {
  movie_results?: { id: number }[]
}
interface RecommendationsResponse {
  results?: {
    id: number
    title: string
    release_date?: string
    poster_path?: string | null
    vote_average: number
  }[]
}
interface ExternalIdsResponse {
  imdb_id?: string | null
}

const fail = (reason: TmdbFailure) => ({ ok: false, reason }) as const

/** HTTP statuses that mean something the visitor can act on; anything else that is not OK counts as 'network'. */
const STATUS_FAILURES: Record<number, TmdbFailure> = {
  401: 'invalid_key',
  404: 'not_found',
  429: 'rate_limited',
}

const defaultKey = () => import.meta.env.VITE_TMDB_API_KEY ?? ''

/** GET a TMDB path and parse the JSON body. */
async function get<T>(path: string, params: Record<string, string>, options: TmdbOptions): Promise<TmdbResult<T>> {
  const { apiKey = defaultKey(), fetchFn = fetch } = options
  if (!apiKey) return fail('no_key')

  const query = new URLSearchParams({ api_key: apiKey, ...params })
  try {
    const res = await fetchFn(`${TMDB_BASE}${path}?${query}`)
    if (!res.ok) return fail(STATUS_FAILURES[res.status] ?? 'network')
    return { ok: true, value: (await res.json()) as T }
  } catch (err) {
    console.warn(`TMDB request failed for ${path}:`, err)
    return fail('network')
  }
}

/** IMDb id → TMDB movie id (`/find`). */
export async function findTmdbId(imdbId: string, options: TmdbOptions = {}): Promise<TmdbResult<number>> {
  const res = await get<FindResponse>(`/find/${imdbId}`, { external_source: 'imdb_id' }, options)
  if (!res.ok) return res
  const movies = res.value.movie_results
  if (!Array.isArray(movies)) return fail('network')
  if (movies.length === 0) return fail('not_found')
  return { ok: true, value: movies[0].id }
}

/** The first page of TMDB's recommendations for a movie. */
export async function fetchRecommendations(tmdbId: number, options: TmdbOptions = {}): Promise<TmdbResult<TmdbFilm[]>> {
  const res = await get<RecommendationsResponse>(`/movie/${tmdbId}/recommendations`, { page: '1' }, options)
  if (!res.ok) return res
  const results = res.value.results
  if (!Array.isArray(results)) return fail('network')
  return {
    ok: true,
    value: results.map((r) => ({
      tmdb_id: r.id,
      title: r.title,
      year: r.release_date?.slice(0, 4) ?? '',
      poster: r.poster_path ? `${TMDB_POSTER_BASE}${r.poster_path}` : null,
      tmdb_rating: r.vote_average,
    })),
  }
}

/** TMDB movie id → IMDb id; null when TMDB has none. */
export async function fetchImdbId(tmdbId: number, options: TmdbOptions = {}): Promise<TmdbResult<string | null>> {
  const res = await get<ExternalIdsResponse>(`/movie/${tmdbId}/external_ids`, {}, options)
  if (!res.ok) return res
  return { ok: true, value: res.value.imdb_id || null }
}
