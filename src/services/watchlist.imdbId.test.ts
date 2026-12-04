/**
 * IMDb id validation in addToWatchlist.
 * Cases come from docs/testing/watchlist-id-validation.md.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY } from './storage'
import { addToWatchlist, loadWatchlist } from './watchlist'

const add = (input: string) => addToWatchlist(input, { storage: window.localStorage })
const savedIds = () => loadWatchlist(window.localStorage).map((w) => w.imdb_id)

afterEach(() => window.localStorage.clear())

describe('addToWatchlist: IMDb id', () => {
  it.each([
    ['EP-WID-1 a bare id', 'tt0468569', 'tt0468569'],
    ['EP-WID-2 an IMDb URL', 'https://www.imdb.com/title/tt0468569/', 'tt0468569'],
    ['EP-WID-3 upper case', 'TT0468569', 'tt0468569'],
    ['EP-WID-4 surrounding spaces', '  tt0468569  ', 'tt0468569'],
    ['BVA-WID-2 7 digits', 'tt1234567', 'tt1234567'],
    ['BVA-WID-3 8 digits', 'tt12345678', 'tt12345678'],
  ])('%s is saved as a normalised id', async (_case, input, id) => {
    expect(await add(input)).toMatchObject({
      ok: true,
      item: { imdb_id: id, imdb_link: `https://www.imdb.com/title/${id}/` },
    })
    expect(savedIds()).toEqual([id])
  })

  it.each([
    ['EP-WID-5 an empty string', ''],
    ['EP-WID-6 only spaces', '   '],
    ['EP-WID-7 a wrong prefix', 'nm0000138'],
    ['EP-WID-8 a non-digit', 'tt04685a9'],
    ['EP-WID-9 another site', 'https://www.themoviedb.org/movie/155'],
    ['BVA-WID-1 6 digits', 'tt123456'],
    ['BVA-WID-4 9 digits', 'tt123456789'],
  ])('%s is rejected and nothing is saved', async (_case, input) => {
    expect(await add(input)).toEqual({ ok: false, reason: 'invalid' })
    expect(savedIds()).toEqual([])
  })

  it('EP-WID-10 finds a duplicate after normalising', async () => {
    await add('tt0468569')
    expect(await add('TT0468569')).toEqual({ ok: false, reason: 'duplicate' })
    expect(savedIds()).toEqual(['tt0468569'])
  })

  it('EP-WID-11 finds an already watched film after normalising', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, entries: [{ id: 1, imdb_id: 'tt0468569' }] }))
    expect(await add('https://www.imdb.com/title/tt0468569/')).toEqual({ ok: false, reason: 'already_watched' })
    expect(savedIds()).toEqual([])
  })
})
