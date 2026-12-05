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

const notImplemented = () => new Error('not implemented')

/** IMDb id → TMDB movie id (`/find`). */
export async function findTmdbId(imdbId: string, options: TmdbOptions = {}): Promise<TmdbResult<number>> {
  void imdbId
  void options
  throw notImplemented()
}

/** The first page of TMDB's recommendations for a movie. */
export async function fetchRecommendations(tmdbId: number, options: TmdbOptions = {}): Promise<TmdbResult<TmdbFilm[]>> {
  void tmdbId
  void options
  throw notImplemented()
}

/** TMDB movie id → IMDb id; null when TMDB has none. */
export async function fetchImdbId(tmdbId: number, options: TmdbOptions = {}): Promise<TmdbResult<string | null>> {
  void tmdbId
  void options
  throw notImplemented()
}
