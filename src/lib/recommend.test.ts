/**
 * Equivalence partitioning (EP) and boundary value analysis (BVA) for the
 * pure recommendation rules.
 *
 * Every case has an id (EP-SEED-1, BVA-LIMIT-4, …) that matches the tables
 * in docs/testing/recommendations.md. Expected numbers are written out here
 * on purpose, never read from the module's own constants, so a changed
 * limit makes a test fail.
 */
import { describe, expect, it } from 'vitest'
import { makeMovie } from '../test/factories'
import type { ResolvedCandidate, TmdbFilm } from '../types/recommend'
import { pickSeeds, rankCandidates, selectUnknown } from './recommend'

/** A TMDB film; override only what matters. */
const film = (tmdb_id: number, overrides: Partial<TmdbFilm> = {}): TmdbFilm => ({
  tmdb_id,
  title: `Film ${tmdb_id}`,
  year: '2010',
  poster: `https://image.tmdb.org/t/p/w342/${tmdb_id}.jpg`,
  tmdb_rating: 7,
  ...overrides,
})

/** A ranked candidate whose IMDb id has been looked up. */
const resolved = (tmdb_id: number, imdb_id: string | null): ResolvedCandidate => ({
  ...film(tmdb_id),
  seed_count: 1,
  imdb_id,
})

/** `n` new candidates with distinct IMDb ids, in rank order. */
const newCandidates = (n: number) =>
  Array.from({ length: n }, (_, i) => resolved(i + 1, `tt${String(9000001 + i)}`))

describe('pickSeeds — which watched films recommendations are based on', () => {
  describe('equivalence classes', () => {
    it.each([
      ['EP-SEED-1', 'rated above the threshold', 8.5, true],
      ['EP-SEED-2', 'rated below the threshold', 5, false],
      ['EP-SEED-3', 'not rated', 0, false],
    ])('%s %s (%d) → seed: %s', (_id, _class, personal_rating, isSeed) => {
      expect(pickSeeds([makeMovie({ personal_rating })])).toHaveLength(isSeed ? 1 : 0)
    })

    it('EP-SEED-4 empty watched list → no seeds', () => {
      expect(pickSeeds([])).toEqual([])
    })

    it('EP-SEED-5 different ratings → highest rating first', () => {
      const seeds = pickSeeds([7.5, 9, 8].map((personal_rating) => makeMovie({ personal_rating })))
      expect(seeds.map((m) => m.personal_rating)).toEqual([9, 8, 7.5])
    })

    it('EP-SEED-6 same rating, different watch dates → most recently watched first', () => {
      const seeds = pickSeeds([
        makeMovie({ id: 1, personal_rating: 8, watch_date: '2025-01-01' }),
        makeMovie({ id: 2, personal_rating: 8, watch_date: '2025-03-01' }),
      ])
      expect(seeds.map((m) => m.id)).toEqual([2, 1])
    })

    it.each([
      ['EP-SEED-7', "Can't remember", "Can't remember"],
      ['EP-SEED-7', 'blank', ''],
    ])('%s same rating, one date is %s → the dated film first', (_id, _class, unknownDate) => {
      const seeds = pickSeeds([
        makeMovie({ id: 1, personal_rating: 8, watch_date: unknownDate }),
        makeMovie({ id: 2, personal_rating: 8, watch_date: '2020-01-01' }),
      ])
      expect(seeds.map((m) => m.id)).toEqual([2, 1])
    })

    it('EP-SEED-8 same rating and date → smaller id first', () => {
      const seeds = pickSeeds([
        makeMovie({ id: 2, personal_rating: 8, watch_date: '2025-01-01' }),
        makeMovie({ id: 1, personal_rating: 8, watch_date: '2025-01-01' }),
      ])
      expect(seeds.map((m) => m.id)).toEqual([1, 2])
    })
  })

  describe('boundary values — rating threshold (seed when rating ≥ 7)', () => {
    it.each([
      ['BVA-SEED-1', 6.9, false],
      ['BVA-SEED-2', 7, true],
      ['BVA-SEED-3', 7.1, true],
      ['BVA-SEED-4', 10, true],
    ])('%s rating %d → seed: %s', (_id, personal_rating, isSeed) => {
      expect(pickSeeds([makeMovie({ personal_rating })])).toHaveLength(isSeed ? 1 : 0)
    })
  })

  describe('boundary values — number of seeds (at most 3)', () => {
    it.each([
      ['BVA-SEEDN-1', 0, 0],
      ['BVA-SEEDN-2', 1, 1],
      ['BVA-SEEDN-3', 2, 2],
      ['BVA-SEEDN-4', 3, 3],
      ['BVA-SEEDN-5', 4, 3],
    ])('%s %i eligible films → %i seeds', (_id, eligible, expected) => {
      const movies = [
        ...Array.from({ length: eligible }, () => makeMovie({ personal_rating: 8 })),
        makeMovie({ personal_rating: 6 }),
      ]
      expect(pickSeeds(movies)).toHaveLength(expected)
    })

    it('BVA-SEEDN-5 with 4 eligible films, the lowest rated is left out', () => {
      const seeds = pickSeeds([7, 9, 7.5, 8].map((personal_rating) => makeMovie({ personal_rating })))
      expect(seeds.map((m) => m.personal_rating)).toEqual([9, 8, 7.5])
    })
  })
})

describe('rankCandidates — merging the seed films’ lists', () => {
  it('EP-RANK-1 recommended by more seeds → ranked higher, even with a lower TMDB rating', () => {
    const a = film(1, { tmdb_rating: 6 })
    const b = film(2, { tmdb_rating: 9 })
    const ranked = rankCandidates([[b, a], [a], [a]], [])
    expect(ranked.map((c) => [c.tmdb_id, c.seed_count])).toEqual([
      [1, 3],
      [2, 1],
    ])
  })

  it('EP-RANK-2 same number of seeds → higher TMDB rating first', () => {
    const ranked = rankCandidates([[film(1, { tmdb_rating: 7.2 })], [film(2, { tmdb_rating: 8.1 })]], [])
    expect(ranked.map((c) => c.tmdb_id)).toEqual([2, 1])
  })

  it('EP-RANK-3 same number of seeds and rating → title in alphabetical order', () => {
    const ranked = rankCandidates([[film(1, { title: 'Memento' }), film(2, { title: 'Alien' })]], [])
    expect(ranked.map((c) => c.title)).toEqual(['Alien', 'Memento'])
  })

  it('EP-RANK-4 the same film in two lists → listed once, counted twice', () => {
    const ranked = rankCandidates([[film(1)], [film(1)]], [])
    expect(ranked).toEqual([{ ...film(1), seed_count: 2 }])
  })

  it('EP-RANK-5 a seed film recommended by another seed → left out', () => {
    const ranked = rankCandidates([[film(155), film(200)], [film(27205)]], [27205, 155])
    expect(ranked.map((c) => c.tmdb_id)).toEqual([200])
  })

  it.each([
    ['EP-RANK-6', 'every list empty', [[], [], []]],
    ['EP-RANK-6', 'no lists at all', []],
  ])('%s %s → no candidates', (_id, _class, lists: TmdbFilm[][]) => {
    expect(rankCandidates(lists, [])).toEqual([])
  })
})

describe('selectUnknown — leaving out films already known', () => {
  const watched = ['tt0468569']
  const planned = ['tt0816692']
  const known = [...watched, ...planned]

  describe('equivalence classes', () => {
    it.each([
      ['EP-EXCL-1', 'already watched', 'tt0468569'],
      ['EP-EXCL-2', 'already on the watchlist', 'tt0816692'],
      ['EP-EXCL-3', 'already watched, different case', 'TT0468569'],
    ])('%s %s (%s) → left out', (_id, _class, imdbId) => {
      const result = selectUnknown([resolved(1, imdbId), resolved(2, 'tt1375666')], known)
      expect(result.map((r) => r.tmdb_id)).toEqual([2])
    })

    // Found by mutant R6b: before IMDb id validation (commit 298b9de) the
    // watchlist could save an id as typed, e.g. "TT0816692".
    it('EP-EXCL-6 known id saved in upper case → the same film is still left out', () => {
      const result = selectUnknown([resolved(1, 'tt0816692'), resolved(2, 'tt1375666')], ['TT0816692'])
      expect(result.map((r) => r.tmdb_id)).toEqual([2])
    })

    it('EP-EXCL-4 no IMDb id → left out', () => {
      const result = selectUnknown([resolved(1, null), resolved(2, 'tt1375666')], known)
      expect(result.map((r) => r.tmdb_id)).toEqual([2])
    })

    it('EP-EXCL-5 a new film → kept as it is', () => {
      expect(selectUnknown([resolved(1, 'tt1375666')], known)).toEqual([{ ...film(1), seed_count: 1, imdb_id: 'tt1375666' }])
    })

    it('EP-EXCL-5 a new film with an upper-case id → kept, id stored in lower case', () => {
      expect(selectUnknown([resolved(1, 'TT1375666')], known)[0].imdb_id).toBe('tt1375666')
    })

    it('keeps the rank order of the films that remain', () => {
      const result = selectUnknown(
        [resolved(1, 'tt1000001'), resolved(2, 'tt0468569'), resolved(3, 'tt1000003'), resolved(4, 'tt1000004')],
        known,
      )
      expect(result.map((r) => r.tmdb_id)).toEqual([1, 3, 4])
    })
  })

  describe('boundary values — number shown (at most 10)', () => {
    // That the 11th film's IMDb id is never looked up is tested with the
    // service (BVA-LIMIT-4 in src/services/recommend.test.ts).
    it.each([
      ['BVA-LIMIT-1', 0, 0],
      ['BVA-LIMIT-2', 9, 9],
      ['BVA-LIMIT-3', 10, 10],
      ['BVA-LIMIT-4', 11, 10],
    ])('%s %i new candidates → %i shown', (_id, available, shown) => {
      const result = selectUnknown(newCandidates(available), known)
      expect(result).toHaveLength(shown)
      expect(result.map((r) => r.tmdb_id)).toEqual(Array.from({ length: shown }, (_, i) => i + 1))
    })
  })
})
