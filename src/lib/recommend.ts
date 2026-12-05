import type { MovieEntry } from '../types/movie'
import type { RankedCandidate, Recommendation, ResolvedCandidate, TmdbFilm } from '../types/recommend'

/**
 * Pure rules for "Recommended for you".
 * The rules are specified in docs/testing/recommendations.md, section 1.2.
 */

/** What pickSeeds needs to know about a watched film. */
export type SeedSource = Pick<MovieEntry, 'id' | 'personal_rating' | 'watch_date'>

const notImplemented = () => new Error('not implemented')

/** ① The watched films to base recommendations on, best first. */
export function pickSeeds<T extends SeedSource>(movies: T[]): T[] {
  void movies
  throw notImplemented()
}

/** ③ Merge the seed films' lists and rank them; the seed films themselves are left out. */
export function rankCandidates(lists: TmdbFilm[][], seedTmdbIds: number[]): RankedCandidate[] {
  void lists
  void seedTmdbIds
  throw notImplemented()
}

/** ④⑤ Drop films already watched or planned (or with no IMDb id) and keep the first few. */
export function selectUnknown(candidates: ResolvedCandidate[], knownImdbIds: string[]): Recommendation[] {
  void candidates
  void knownImdbIds
  throw notImplemented()
}
