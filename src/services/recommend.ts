import type { SeedSource } from '../lib/recommend'
import type { MovieEntry, WatchlistItem } from '../types/movie'
import type { Recommendation, TmdbFilm } from '../types/recommend'
import type { TmdbOptions, TmdbResult } from './tmdb'

/**
 * One round of "Recommended for you": pick seeds, ask TMDB, rank, and leave
 * out films already known. The flow is specified in
 * docs/testing/recommendations.md (sections 1.2 and 2.4).
 */

/** The TMDB calls the flow needs; the real client by default, a fake in tests. */
export interface TmdbClient {
  findTmdbId: (imdbId: string) => Promise<TmdbResult<number>>
  fetchRecommendations: (tmdbId: number) => Promise<TmdbResult<TmdbFilm[]>>
  fetchImdbId: (tmdbId: number) => Promise<TmdbResult<string | null>>
}

export interface RecommendInput {
  watched: (SeedSource & Pick<MovieEntry, 'imdb_id'>)[]
  watchlist: Pick<WatchlistItem, 'imdb_id'>[]
}

export interface RecommendOptions extends TmdbOptions {
  /** Replaces the real TMDB client (tests). */
  client?: TmdbClient
}

export type RecommendResult =
  | { ok: true; films: Recommendation[] }
  | { ok: false; reason: 'no_seeds' | 'no_key' | 'invalid_key' | 'rate_limited' | 'network' }

export async function getRecommendations(input: RecommendInput, options: RecommendOptions = {}): Promise<RecommendResult> {
  void input
  void options
  throw new Error('not implemented')
}
