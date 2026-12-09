import { useState } from 'react'
import type { RecommendState } from '../hooks/useRecommendations'
import { placeholderPoster } from '../lib/placeholder'
import type { AddToWatchlistResult } from '../services/watchlist'
import type { Recommendation } from '../types/recommend'
import { PosterImage } from './PosterImage'

interface RecommendSectionProps {
  state: RecommendState
  onRequest: () => Promise<void>
  /** Put a recommended film on the watchlist (by IMDb id). */
  onPlan: (imdbId: string) => Promise<AddToWatchlistResult>
}

/** Why there are no films to show (docs/testing/recommendations.md, section 1.5). */
const FAILURES = {
  invalid_key: 'TMDB rejected the API key. Check VITE_TMDB_API_KEY and try again.',
  rate_limited: 'Too many requests to TMDB. Wait a moment and try again.',
  network: "Couldn't reach TMDB. Check your connection and try again.",
}

const PLAN_FAILURES: Record<Extract<AddToWatchlistResult, { ok: false }>['reason'], string> = {
  invalid: 'TMDB gave this film an IMDb id FilmLog cannot use.',
  duplicate: 'This film is already on your To Watch list.',
  already_watched: 'You have already watched this film.',
  storage: "Couldn't save. Your browser storage may be full or blocked.",
}

const note = 'text-[0.85rem] text-ink-secondary'

/** "Recommended for you": films TMDB suggests from the visitor's best-rated ones. */
export function RecommendSection({ state, onRequest, onPlan }: RecommendSectionProps) {
  const [planError, setPlanError] = useState<string>()

  async function ask() {
    setPlanError(undefined)
    await onRequest()
  }

  async function plan(imdbId: string) {
    setPlanError(undefined)
    const result = await onPlan(imdbId)
    if (!result.ok) setPlanError(PLAN_FAILURES[result.reason])
  }

  const alert = planError ?? (state.status === 'failed' && state.reason !== 'no_seeds' ? FAILURES[state.reason] : undefined)

  return (
    <section
      aria-label="Recommended for you"
      aria-busy={state.status === 'loading'}
      className="relative z-1 mx-auto max-w-[1320px] px-10 pt-10 max-tablet:px-6 max-tablet:pt-7"
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 className="text-[0.68rem] font-bold tracking-[0.2em] text-ink-secondary uppercase">Recommended for you</h2>
        {state.status !== 'no_key' && (
          <button
            type="button"
            onClick={() => void ask()}
            disabled={state.status === 'loading'}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line-medium px-4.5 py-2 text-[0.8rem] font-bold text-ink-secondary transition-all hover:text-gold disabled:cursor-default disabled:opacity-60"
          >
            Get recommendations
          </button>
        )}
      </div>

      {alert && (
        <p role="alert" className="mb-4 text-[0.8rem] text-[#e0a0b0]">
          {alert}
        </p>
      )}

      {state.status === 'no_key' && (
        <p className={note}>
          Add a TMDB API key (<code>VITE_TMDB_API_KEY</code> in <code>.env.local</code>) to get recommendations.
        </p>
      )}
      {state.status === 'idle' && <p className={note}>Find films like the ones you rated highest.</p>}
      {state.status === 'loading' && <p className={note}>Finding films…</p>}
      {state.status === 'failed' && state.reason === 'no_seeds' && (
        <p className={note}>Rate a few films 7 or higher, then ask again.</p>
      )}
      {state.status === 'ready' && state.films.length === 0 && <p className={note}>No new recommendations right now.</p>}
      {state.status === 'ready' && state.films.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4 max-phone:grid-cols-1">
          {state.films.map((film) => (
            <Suggestion key={film.tmdb_id} film={film} onPlan={() => plan(film.imdb_id)} />
          ))}
        </ul>
      )}
    </section>
  )
}

function Suggestion({ film, onPlan }: { film: Recommendation; onPlan: () => Promise<void> }) {
  // A click is a discrete event: React disables the button before the next one.
  const [pending, setPending] = useState(false)

  async function once() {
    setPending(true)
    await onPlan()
    setPending(false)
  }

  return (
    <li className="flex gap-3.5 rounded-lg border border-line-subtle bg-card p-3">
      <PosterImage
        src={film.poster}
        fallback={placeholderPoster(64, 96, 'N/A', '0f1222', '4e5570')}
        alt=""
        className="h-24 w-16 shrink-0 rounded-[4px] bg-elevated object-cover"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="truncate font-display text-[1rem] font-bold text-ink">{film.title}</p>
        <p className="text-[0.74rem] text-ink-secondary">
          {film.year && <span>{film.year} · </span>}
          <span>TMDB {film.tmdb_rating.toFixed(1)}</span>
        </p>
        <div className="mt-auto pt-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => void once()}
            aria-label={`Plan ${film.title}`}
            className="cursor-pointer rounded-full border border-[rgba(196,148,58,0.45)] bg-[rgba(196,148,58,0.1)] px-3 py-1.5 text-[0.72rem] font-semibold text-gold transition-all disabled:cursor-default disabled:opacity-60"
          >
            Plan it
          </button>
        </div>
      </div>
    </li>
  )
}
