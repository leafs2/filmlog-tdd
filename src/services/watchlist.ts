import { nextId, withDefaults } from '../lib/movies'
import { parseImdbId } from '../lib/validation'
import type { MovieEntry, WatchlistItem, WatchlistMovie } from '../types/movie'
import { fetchOmdbDetails, type OmdbOptions } from './omdb'
import { STORAGE_KEY, browserStorage, loadEntries, saveEntries } from './storage'

export const WATCHLIST_KEY = 'filmlog:watchlist'
const VERSION = 1

export interface WatchlistOptions {
  /** Defaults to the browser's localStorage. */
  storage?: Storage | null
  /** Defaults to now; injected by tests. */
  today?: Date
}

export type AddToWatchlistResult =
  | { ok: true; item: WatchlistItem }
  | { ok: false; reason: 'invalid' | 'duplicate' | 'already_watched' | 'storage' }

export type RemoveFromWatchlistResult = { ok: true } | { ok: false; reason: 'storage' }

export type MarkWatchedResult =
  | { ok: true; entry: MovieEntry; alreadyWatched?: boolean }
  | { ok: false; reason: 'missing' | 'storage' }

const isItem = (value: unknown): value is WatchlistItem =>
  typeof value === 'object' && value !== null && 'id' in value && 'imdb_id' in value

/** The saved watchlist; empty when nothing usable is stored. */
export function loadWatchlist(storage: Storage | null = browserStorage()): WatchlistItem[] {
  try {
    const raw = storage?.getItem(WATCHLIST_KEY)
    if (!raw) return []
    const data = JSON.parse(raw) as { version?: number; items?: unknown }
    if (data.version !== VERSION || !Array.isArray(data.items) || !data.items.every(isItem)) {
      throw new Error('unexpected format')
    }
    return data.items
  } catch (err) {
    console.warn('Ignoring saved watchlist:', err)
    return []
  }
}

/** Persist the watchlist. Returns false, never throws, when it could not be saved. */
function saveWatchlist(items: WatchlistItem[], storage: Storage): boolean {
  try {
    storage.setItem(WATCHLIST_KEY, JSON.stringify({ version: VERSION, items }))
    return true
  } catch (err) {
    console.warn('Could not save watchlist:', err)
    return false
  }
}

/** The watchlist with OMDb metadata attached. */
export function loadWatchlistMovies({ storage, ...omdb }: OmdbOptions & Pick<WatchlistOptions, 'storage'> = {}): Promise<WatchlistMovie[]> {
  return Promise.all(loadWatchlist(storage).map(async (item) => ({ ...item, ...(await fetchOmdbDetails(item, omdb)) })))
}

/** YYYY-MM-DD in the visitor's own time zone. */
const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export async function addToWatchlist(
  input: string,
  { storage = browserStorage(), today = new Date() }: WatchlistOptions = {},
): Promise<AddToWatchlistResult> {
  const imdbId = parseImdbId(input)
  if (!imdbId) return { ok: false, reason: 'invalid' }
  if (!storage) return { ok: false, reason: 'storage' }
  const items = loadWatchlist(storage)
  if (items.some((i) => i.imdb_id === imdbId)) return { ok: false, reason: 'duplicate' }
  if (loadEntries(storage)?.some((e) => e.imdb_id === imdbId)) return { ok: false, reason: 'already_watched' }

  const item: WatchlistItem = {
    id: nextId(items),
    imdb_id: imdbId,
    imdb_link: `https://www.imdb.com/title/${imdbId}/`,
    added_date: isoDate(today),
  }
  if (!saveWatchlist([...items, item], storage)) return { ok: false, reason: 'storage' }
  return { ok: true, item }
}

/** A film already gone counts as removed. */
export async function removeFromWatchlist(
  id: number,
  { storage = browserStorage() }: Pick<WatchlistOptions, 'storage'> = {},
): Promise<RemoveFromWatchlistResult> {
  if (!storage) return { ok: false, reason: 'storage' }
  const items = loadWatchlist(storage)
  if (!items.some((i) => i.id === id)) return { ok: true }
  if (!saveWatchlist(items.filter((i) => i.id !== id), storage)) return { ok: false, reason: 'storage' }
  return { ok: true }
}

/** Put the watched list back exactly as it was. */
function restoreWatched(raw: string | null, storage: Storage) {
  try {
    if (raw === null) storage.removeItem(STORAGE_KEY)
    else storage.setItem(STORAGE_KEY, raw)
  } catch (err) {
    console.warn('Could not restore movies:', err)
  }
}

/**
 * Move a film from the watchlist to the watched list.
 *
 * There is no await between reading and writing, so two calls cannot interleave.
 * If the watchlist cannot be saved, the watched list is rolled back.
 */
export async function markAsWatched(
  id: number,
  { storage = browserStorage(), today = new Date() }: WatchlistOptions = {},
): Promise<MarkWatchedResult> {
  if (!storage) return { ok: false, reason: 'storage' }
  const items = loadWatchlist(storage)
  const item = items.find((i) => i.id === id)
  if (!item) return { ok: false, reason: 'missing' }
  const remaining = items.filter((i) => i.id !== id)

  const entries = loadEntries(storage) ?? []
  const existing = entries.find((e) => e.imdb_id === item.imdb_id)
  if (existing) {
    if (!saveWatchlist(remaining, storage)) return { ok: false, reason: 'storage' }
    return { ok: true, alreadyWatched: true, entry: existing }
  }

  const entry = withDefaults({
    id: nextId(entries),
    imdb_id: item.imdb_id,
    imdb_link: item.imdb_link,
    ...(item.name ? { name: item.name } : {}),
    watch_date: isoDate(today),
  })
  const before = storage.getItem(STORAGE_KEY)
  if (!saveEntries([...entries, entry], storage)) return { ok: false, reason: 'storage' }
  if (!saveWatchlist(remaining, storage)) {
    restoreWatched(before, storage)
    return { ok: false, reason: 'storage' }
  }
  return { ok: true, entry }
}
