import { useId, useRef, useState } from 'react'
import { useFilmSearch } from '../hooks/useFilmSearch'
import type { AddToWatchlistResult } from '../services/watchlist'
import { Modal } from './Modal'

interface PlanFilmDialogProps {
  watchedIds: string[]
  plannedIds: string[]
  onAdd: (imdbId: string) => Promise<AddToWatchlistResult>
  onClose: () => void
}

const MESSAGES = {
  invalid: 'This is not a valid IMDb id.',
  duplicate: 'This film is already on your To Watch list.',
  already_watched: 'You have already watched this film.',
  storage: "Couldn't save. Your browser storage may be full or blocked.",
}

/** Search for a film and put it on the To Watch list. */
export function PlanFilmDialog({ watchedIds, plannedIds, onAdd, onClose }: PlanFilmDialogProps) {
  const inputId = useId()
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string>()
  const adding = useRef(false)
  const search = useFilmSearch(query)

  async function pick(imdbId: string) {
    if (adding.current) return
    adding.current = true
    const result = await onAdd(imdbId)
    adding.current = false
    if (result.ok) return onClose()
    setError(MESSAGES[result.reason])
  }

  const note = (id: string) => (watchedIds.includes(id) ? 'Watched' : plannedIds.includes(id) ? 'On your list' : undefined)

  return (
    <Modal title="Plan a film" onClose={onClose}>
      <label htmlFor={inputId} className="mb-1.5 block text-[0.64rem] font-bold tracking-[0.13em] text-ink-soft uppercase">
        Find a film
      </label>
      <input
        id={inputId}
        data-autofocus
        type="text"
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setError(undefined)
        }}
        placeholder="Search by title or paste an IMDb link"
        className="w-full rounded-sm border border-line-light bg-field px-3.5 py-3 text-[0.95rem] text-ink outline-none placeholder:text-ink-secondary focus:border-[rgba(196,148,58,0.32)]"
      />
      {error && (
        <p role="alert" className="mt-3 text-[0.8rem] text-[#e0a0b0]">
          {error}
        </p>
      )}
      <div className="mt-3 h-[320px] overflow-y-auto" aria-live="polite">
        {search.kind === 'results' ? (
          <ul>
            {search.results.map((r) => (
              <li key={r.imdb_id}>
                <button
                  type="button"
                  disabled={note(r.imdb_id) !== undefined}
                  onClick={() => void pick(r.imdb_id)}
                  aria-label={`${r.title} (${r.year})`}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-sm px-3 py-2.5 text-left hover:bg-white/[0.035] disabled:cursor-default disabled:opacity-50"
                >
                  <span className="min-w-0 truncate text-[0.95rem] text-ink">
                    {r.title} <span className="text-ink-secondary">({r.year})</span>
                  </span>
                  <span className="shrink-0 text-[0.72rem] font-semibold text-ink-secondary">{note(r.imdb_id) ?? 'Add'}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-3 py-6 text-center text-[0.82rem] text-ink-secondary">
            {search.kind === 'loading'
              ? 'Searching...'
              : search.kind === 'hint' || search.kind === 'message'
                ? search.message
                : 'Search by title, or paste a link from imdb.com.'}
          </p>
        )}
      </div>
    </Modal>
  )
}
