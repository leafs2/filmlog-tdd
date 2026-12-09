import { useCallback, useMemo, useRef, useState } from 'react'
import { selectUnknown } from '../lib/recommend'
import { getRecommendations, type RecommendInput, type RecommendResult } from '../services/recommend'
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

const defaults: RecommendDeps = {
  recommend: (input) => getRecommendations(input),
  hasKey: () => Boolean(import.meta.env.VITE_TMDB_API_KEY),
}

const toState = (result: RecommendResult): RecommendState => {
  if (result.ok) return { status: 'ready', films: result.films }
  if (result.reason === 'no_key') return { status: 'no_key' }
  return { status: 'failed', reason: result.reason }
}

/**
 * Recommendations on request. Dependencies are read once, on mount.
 * Films the visitor plans or watches meanwhile drop out of the list at once.
 */
export function useRecommendations(input: RecommendInput, overrides: Partial<RecommendDeps> = {}): Recommendations {
  const [deps] = useState<RecommendDeps>(() => ({ ...defaults, ...overrides }))
  const [fetched, setFetched] = useState<RecommendState>(() => (deps.hasKey() ? { status: 'idle' } : { status: 'no_key' }))
  // A ref, not state: a second click in the same tick must already see it.
  const busy = useRef(false)

  const request = useCallback(async () => {
    if (busy.current || !deps.hasKey()) return
    busy.current = true
    setFetched({ status: 'loading' })
    const result = await deps.recommend(input)
    busy.current = false
    setFetched(toState(result))
  }, [deps, input])

  const state = useMemo<RecommendState>(() => {
    if (fetched.status !== 'ready') return fetched
    const known = [...input.watched, ...input.watchlist].map((m) => m.imdb_id)
    return { status: 'ready', films: selectUnknown(fetched.films, known) }
  }, [fetched, input])

  return { state, request }
}
