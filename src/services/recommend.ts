import { RECOMMEND_LIMITS, pickSeeds, rankCandidates, selectUnknown, type SeedSource } from '../lib/recommend'
import type { MovieEntry, WatchlistItem } from '../types/movie'
import type { Recommendation, ResolvedCandidate, TmdbFilm } from '../types/recommend'
import { fetchImdbId, fetchRecommendations, findTmdbId, type TmdbFailure, type TmdbOptions, type TmdbResult } from './tmdb'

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

/** Failures the visitor must act on: the round stops at once, nothing more is sent. */
type StopReason = Extract<TmdbFailure, 'no_key' | 'invalid_key' | 'rate_limited'>
const STOP_REASONS: readonly TmdbFailure[] = ['no_key', 'invalid_key', 'rate_limited']
const mustStop = (reason: TmdbFailure): reason is StopReason => STOP_REASONS.includes(reason)

const realClient = (tmdb: TmdbOptions): TmdbClient => ({
  findTmdbId: (imdbId) => findTmdbId(imdbId, tmdb),
  fetchRecommendations: (tmdbId) => fetchRecommendations(tmdbId, tmdb),
  fetchImdbId: (tmdbId) => fetchImdbId(tmdbId, tmdb),
})

/**
 * Requests are sent one after another, never together, so that a failure
 * the visitor must act on can stop the round before anything else is sent.
 */
export async function getRecommendations(input: RecommendInput, options: RecommendOptions = {}): Promise<RecommendResult> {
  const { client: fake, ...tmdb } = options
  const client = fake ?? realClient(tmdb)

  // ① Seeds
  const seeds = pickSeeds(input.watched)
  if (seeds.length === 0) return { ok: false, reason: 'no_seeds' }

  // ② Each seed's recommendations. A seed TMDB does not know, or a network
  // error for one seed, only means that seed is skipped.
  const lists: TmdbFilm[][] = []
  const seedTmdbIds: number[] = []
  let networkFailed = false
  for (const seed of seeds) {
    const found = await client.findTmdbId(seed.imdb_id)
    if (found.ok) seedTmdbIds.push(found.value)
    // A failed lookup is handled exactly like failed recommendations.
    const recs = found.ok ? await client.fetchRecommendations(found.value) : found
    if (recs.ok) {
      lists.push(recs.value)
      continue
    }
    if (mustStop(recs.reason)) return { ok: false, reason: recs.reason }
    networkFailed ||= recs.reason === 'network'
  }
  if (lists.length === 0 && networkFailed) return { ok: false, reason: 'network' }

  // ③④⑤ Rank, then look IMDb ids up in rank order until there are enough
  // new films or the lookup budget is spent. A failed lookup skips the film.
  const known = [...input.watched, ...input.watchlist].map((m) => m.imdb_id)
  const resolved: ResolvedCandidate[] = []
  let lookups = 0
  for (const candidate of rankCandidates(lists, seedTmdbIds)) {
    if (lookups === RECOMMEND_LIMITS.maxImdbLookups) break
    if (selectUnknown(resolved, known).length === RECOMMEND_LIMITS.maxResults) break
    lookups += 1
    const imdb = await client.fetchImdbId(candidate.tmdb_id)
    if (imdb.ok) resolved.push({ ...candidate, imdb_id: imdb.value })
    else if (mustStop(imdb.reason)) return { ok: false, reason: imdb.reason }
  }
  return { ok: true, films: selectUnknown(resolved, known) }
}
