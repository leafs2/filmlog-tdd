import type { RecommendInput, RecommendResult } from '../services/recommend'
import type { Recommendation } from '../types/recommend'

/**
 * State of the "Recommended for you" section
 * (docs/testing/recommendations.md, section 1.5).
 */
export type RecommendState =
  /** No TMDB key: recommendations are off. */
  | { status: 'no_key' }
  /** Not asked yet (recommendations are only fetched on request). */
  | { status: 'idle' }
  | { status: 'loading' }
  /** Films still unknown to the visitor; may be empty. */
  | { status: 'ready'; films: Recommendation[] }
  | { status: 'failed'; reason: 'no_seeds' | 'invalid_key' | 'rate_limited' | 'network' }

export interface RecommendDeps {
  recommend: (input: RecommendInput) => Promise<RecommendResult>
  /** Whether a TMDB key is configured. */
  hasKey: () => boolean
}

export interface Recommendations {
  state: RecommendState
  /** Fetch recommendations for the lists as they are now. */
  request: () => Promise<void>
}

/** Not implemented yet: inert, so the rest of the page keeps working. */
export function useRecommendations(input: RecommendInput, overrides: Partial<RecommendDeps> = {}): Recommendations {
  void input
  void overrides
  return { state: { status: 'idle' }, request: async () => {} }
}
