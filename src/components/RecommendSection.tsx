import type { RecommendState } from '../hooks/useRecommendations'
import type { AddToWatchlistResult } from '../services/watchlist'

interface RecommendSectionProps {
  state: RecommendState
  onRequest: () => Promise<void>
  /** Put a recommended film on the watchlist (by IMDb id). */
  onPlan: (imdbId: string) => Promise<AddToWatchlistResult>
}

/** "Recommended for you". Not implemented yet: renders nothing. */
export function RecommendSection({ state, onRequest, onPlan }: RecommendSectionProps) {
  void state
  void onRequest
  void onPlan
  return null
}
