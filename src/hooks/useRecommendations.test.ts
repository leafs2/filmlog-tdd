/**
 * useRecommendations: the section's state machine (UREC-*,
 * docs/testing/recommendations.md, sections 1.5 and 2.5).
 *
 * The recommendation flow and the key check are injected, so these tests
 * need neither TMDB nor the network.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { RecommendInput, RecommendResult } from '../services/recommend'
import { makeMovie, makeWatchlistMovie } from '../test/factories'
import type { Recommendation } from '../types/recommend'
import { useRecommendations, type RecommendDeps } from './useRecommendations'

const rec = (tmdb_id: number, imdb_id: string): Recommendation => ({
  tmdb_id,
  title: `Film ${tmdb_id}`,
  year: '2010',
  poster: null,
  tmdb_rating: 7,
  seed_count: 1,
  imdb_id,
})

const A = rec(201, 'tt0000201')
const B = rec(202, 'tt0000202')
const C = rec(203, 'tt0000203')

const seed = makeMovie({ imdb_id: 'tt1000001', personal_rating: 9 })
const baseInput: RecommendInput = { watched: [seed], watchlist: [] }

/** A promise the test resolves when it wants to. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function setup(deps: Partial<RecommendDeps> = {}, input: RecommendInput = baseInput) {
  const recommend = deps.recommend ?? vi.fn(async (): Promise<RecommendResult> => ({ ok: true, films: [A, B, C] }))
  const hasKey = deps.hasKey ?? (() => true)
  const hook = renderHook(({ current }) => useRecommendations(current, { recommend, hasKey }), {
    initialProps: { current: input },
  })
  return { ...hook, recommend: vi.mocked(recommend) }
}

const filmsOf = (state: ReturnType<typeof useRecommendations>['state']) =>
  state.status === 'ready' ? state.films.map((f) => f.tmdb_id) : state

describe('useRecommendations', () => {
  it('UREC-1 no TMDB key → no_key, and asking does nothing', async () => {
    const { result, recommend } = setup({ hasKey: () => false })
    expect(result.current.state).toEqual({ status: 'no_key' })
    await act(() => result.current.request())
    expect(recommend).not.toHaveBeenCalled()
    expect(result.current.state).toEqual({ status: 'no_key' })
  })

  it('UREC-2 with a key → idle, and nothing is fetched until asked', () => {
    const { result, recommend } = setup()
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(recommend).not.toHaveBeenCalled()
  })

  it('UREC-3 asking → loading, then the films', async () => {
    const answer = deferred<RecommendResult>()
    const { result, recommend } = setup({ recommend: vi.fn(() => answer.promise) })

    act(() => void result.current.request())
    expect(result.current.state).toEqual({ status: 'loading' })
    expect(recommend).toHaveBeenCalledWith(baseInput)

    await act(async () => answer.resolve({ ok: true, films: [A, B] }))
    expect(filmsOf(result.current.state)).toEqual([201, 202])
  })

  it('UREC-4 (EP-UI-4) a shown film added to either list elsewhere → it disappears', async () => {
    const { result, rerender } = setup()
    await act(() => result.current.request())
    expect(filmsOf(result.current.state)).toEqual([201, 202, 203])

    rerender({ current: { ...baseInput, watchlist: [makeWatchlistMovie({ imdb_id: 'tt0000201' })] } })
    expect(filmsOf(result.current.state)).toEqual([202, 203])

    rerender({
      current: {
        watched: [seed, makeMovie({ imdb_id: 'TT0000203' })],
        watchlist: [makeWatchlistMovie({ imdb_id: 'tt0000201' })],
      },
    })
    expect(filmsOf(result.current.state)).toEqual([202])
  })

  it('UREC-5 (EP-UI-7) asking again while loading → only one round', async () => {
    const answer = deferred<RecommendResult>()
    const { result, recommend } = setup({ recommend: vi.fn(() => answer.promise) })

    act(() => {
      void result.current.request()
      void result.current.request()
    })
    act(() => void result.current.request())
    expect(recommend).toHaveBeenCalledTimes(1)

    await act(async () => answer.resolve({ ok: true, films: [A] }))
    expect(filmsOf(result.current.state)).toEqual([201])
  })

  it.each(['no_seeds', 'invalid_key', 'rate_limited', 'network'] as const)('UREC-6 the flow fails with %s → failed, with that reason', async (reason) => {
    const { result } = setup({ recommend: vi.fn(async (): Promise<RecommendResult> => ({ ok: false, reason })) })
    await act(() => result.current.request())
    expect(result.current.state).toEqual({ status: 'failed', reason })
  })

  it('UREC-7 the flow reports no_key → no_key', async () => {
    const { result } = setup({ recommend: vi.fn(async (): Promise<RecommendResult> => ({ ok: false, reason: 'no_key' })) })
    await act(() => result.current.request())
    expect(result.current.state).toEqual({ status: 'no_key' })
  })

  it('UREC-8 after a failure, asking again can succeed', async () => {
    const recommend = vi
      .fn<RecommendDeps['recommend']>()
      .mockResolvedValueOnce({ ok: false, reason: 'network' })
      .mockResolvedValueOnce({ ok: true, films: [A] })
    const { result } = setup({ recommend })

    await act(() => result.current.request())
    expect(result.current.state).toEqual({ status: 'failed', reason: 'network' })
    await act(() => result.current.request())
    expect(filmsOf(result.current.state)).toEqual([201])
  })

  it('UREC-9 a request uses the lists as they are when asked', async () => {
    const { result, rerender, recommend } = setup()
    const later: RecommendInput = { watched: [seed, makeMovie({ imdb_id: 'tt0000999', personal_rating: 8 })], watchlist: [] }
    rerender({ current: later })
    await act(() => result.current.request())
    await waitFor(() => expect(recommend).toHaveBeenCalledWith(later))
  })

  it('UREC-10 no new films → ready with an empty list', async () => {
    const { result } = setup({ recommend: vi.fn(async (): Promise<RecommendResult> => ({ ok: true, films: [] })) })
    await act(() => result.current.request())
    expect(result.current.state).toEqual({ status: 'ready', films: [] })
  })
})
