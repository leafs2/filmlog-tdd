import type { MovieEntry } from '../types/movie'
import type { RankedCandidate, Recommendation, ResolvedCandidate, TmdbFilm } from '../types/recommend'
import { watchDateTime } from './format'

/**
 * Pure rules for "Recommended for you".
 * The rules are specified in docs/testing/recommendations.md, section 1.2.
 */

export const RECOMMEND_LIMITS = {
  /** A watched film is a seed when its personal rating is at least this. */
  minSeedRating: 7,
  maxSeeds: 3,
  maxResults: 10,
  /** Most TMDB ??IMDb id lookups for one round of recommendations. */
  maxImdbLookups: 20,
} as const

/** What pickSeeds needs to know about a watched film. */
export type SeedSource = Pick<MovieEntry, 'id' | 'personal_rating' | 'watch_date'>

/** Highest rating first, then most recently watched (unknown dates count as oldest), then smaller id. */
const bySeedPriority = (a: SeedSource, b: SeedSource) =>
  b.personal_rating - a.personal_rating || watchDateTime(b.watch_date) - watchDateTime(a.watch_date) || a.id - b.id

/** ??The watched films to base recommendations on, best first. */
export function pickSeeds<T extends SeedSource>(movies: T[]): T[] {
  return movies
    .filter((m) => m.personal_rating >= RECOMMEND_LIMITS.minSeedRating)
    .sort(bySeedPriority)
    .slice(0, RECOMMEND_LIMITS.maxSeeds)
}

/** More seeds first, then higher TMDB rating, then title. */
const byRank = (a: RankedCandidate, b: RankedCandidate) =>
  b.seed_count - a.seed_count || b.tmdb_rating - a.tmdb_rating || a.title.localeCompare(b.title)

/** ??Merge the seed films' lists and rank them; the seed films themselves are left out. */
export function rankCandidates(lists: TmdbFilm[][], seedTmdbIds: number[]): RankedCandidate[] {
  const seeds = new Set(seedTmdbIds)
  const merged = new Map<number, RankedCandidate>()
  for (const film of lists.flat()) {
    if (seeds.has(film.tmdb_id)) continue
    const seen = merged.get(film.tmdb_id)
    if (seen) seen.seed_count += 1
    else merged.set(film.tmdb_id, { ...film, seed_count: 1 })
  }
  return [...merged.values()].sort(byRank)
}

/** ?? Drop films already watched or planned (or with no IMDb id) and keep the first few. */
export function selectUnknown(candidates: ResolvedCandidate[], knownImdbIds: string[]): Recommendation[] {
  const known = new Set(knownImdbIds.map((id) => id.toLowerCase()))
  const fresh: Recommendation[] = []
  for (const candidate of candidates) {
    if (fresh.length === RECOMMEND_LIMITS.maxResults) break
    const imdbId = candidate.imdb_id?.toLowerCase()
    if (imdbId && !known.has(imdbId)) fresh.push({ ...candidate, imdb_id: imdbId })
  }
  return fresh
}
