/**
 * Watchlist service: equivalence partitioning (EP-WL-*) and boundary value
 * analysis (BVA-WL-*) cases not already covered by watchlist.test.ts.
 * The tables are in docs/testing/watchlist-transition.md.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY, loadEntries } from './storage'
import { WATCHLIST_KEY, addToWatchlist, loadWatchlist, markAsWatched, removeFromWatchlist } from './watchlist'

function memoryStorage(raw?: string): Storage {
  const data = new Map<string, string>()
  if (raw !== undefined) data.set(WATCHLIST_KEY, raw)
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  }
}

const wish = { id: 1, imdb_id: 'tt0113277', imdb_link: 'https://www.imdb.com/title/tt0113277/', added_date: '2025-06-01' }
const stored = (items: unknown, version = 1) => JSON.stringify({ version, items })
const oneWish = (extra: object = {}) => memoryStorage(stored([{ ...wish, ...extra }]))
const TODAY = new Date(2025, 5, 15)

afterEach(() => vi.restoreAllMocks())

describe('saved data: invalid partitions', () => {
  it.each([
    ['EP-WL-1 empty string', ''],
    ['BVA-WL-1 version one below (0)', stored([wish], 0)],
    ['BVA-WL-2 version one above (2)', stored([wish], 2)],
    ['EP-WL-2 items is not an array', stored({})],
    ['EP-WL-3 an item without id', stored([{ imdb_id: 'tt0113277' }])],
    ['EP-WL-4 an item without imdb_id', stored([{ id: 1 }])],
    ['EP-WL-5 an item that is null', stored([null])],
  ])('%s is read as an empty list', (_case, raw) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(loadWatchlist(memoryStorage(raw))).toEqual([])
  })
})

describe('list size boundaries', () => {
  it('BVA-WL-3 the first film added to an empty list (0 to 1) gets id 1', async () => {
    const storage = memoryStorage(stored([]))
    expect(await addToWatchlist('tt0113277', { storage, today: TODAY })).toMatchObject({ ok: true, item: { id: 1 } })
    expect(loadWatchlist(storage)).toHaveLength(1)
  })

  it('BVA-WL-4 removing the only film (1 to 0) leaves an empty list', async () => {
    const storage = oneWish()
    expect(await removeFromWatchlist(1, { storage })).toEqual({ ok: true })
    expect(loadWatchlist(storage)).toEqual([])
  })

  it('BVA-WL-5 marking the only film (1 to 0) leaves an empty list and one watched entry', async () => {
    const storage = oneWish()
    expect(await markAsWatched(1, { storage, today: TODAY })).toMatchObject({ ok: true })
    expect(loadWatchlist(storage)).toEqual([])
    expect(loadEntries(storage)).toHaveLength(1)
  })
})

describe('id boundaries around the only saved id (1)', () => {
  it.each([
    ['BVA-WL-6 one below', 0],
    ['BVA-WL-7 one above', 2],
  ])('%s (%i) is missing and writes nothing', async (_case, id) => {
    const storage = oneWish()
    expect(await markAsWatched(id, { storage, today: TODAY })).toEqual({ ok: false, reason: 'missing' })
    expect(loadWatchlist(storage)).toEqual([wish])
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
  })
})

describe('date boundaries', () => {
  it.each([
    ['BVA-WL-8 first day of a year', new Date(2026, 0, 1, 0, 0), '2026-01-01'],
    ['BVA-WL-9 last minute of a year', new Date(2025, 11, 31, 23, 59), '2025-12-31'],
    ['BVA-WL-10 last one-digit month and day', new Date(2025, 8, 9), '2025-09-09'],
    ['BVA-WL-11 first two-digit month and day', new Date(2025, 9, 10), '2025-10-10'],
  ])('%s is saved as the local date', async (_case, today, expected) => {
    const added = await addToWatchlist('tt0468569', { storage: memoryStorage(), today })
    expect(added).toMatchObject({ ok: true, item: { added_date: expected } })
    const moved = await markAsWatched(1, { storage: oneWish(), today })
    expect(moved).toMatchObject({ ok: true, entry: { watch_date: expected } })
  })
})

describe('custom name and blocked storage', () => {
  it('EP-WL-6 an empty custom name is not copied to the watched entry', async () => {
    const result = await markAsWatched(1, { storage: oneWish({ name: '' }), today: TODAY })
    expect(result).toMatchObject({ ok: true })
    if (result.ok) expect(result.entry).not.toHaveProperty('name')
  })

  it('EP-WL-7 adding with blocked storage reports a storage failure', async () => {
    expect(await addToWatchlist('tt0113277', { storage: null, today: TODAY })).toEqual({ ok: false, reason: 'storage' })
  })

  it('EP-WL-8 removing with blocked storage reports a storage failure', async () => {
    expect(await removeFromWatchlist(1, { storage: null })).toEqual({ ok: false, reason: 'storage' })
  })
})
