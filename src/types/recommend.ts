/** A film from a TMDB recommendations list, in our own field names. */
export interface TmdbFilm {
  tmdb_id: number
  title: string
  /** Release year (YYYY), or '' when TMDB does not know it. */
  year: string
  /** Full poster URL, or null when there is none. */
  poster: string | null
  /** TMDB's vote_average, 0–10. */
  tmdb_rating: number
}

/** A candidate after the seed films' lists are merged. */
export interface RankedCandidate extends TmdbFilm {
  /** How many seed films recommended it. */
  seed_count: number
}

/** A ranked candidate whose IMDb id has been looked up (null when TMDB has none). */
export interface ResolvedCandidate extends RankedCandidate {
  imdb_id: string | null
}

/** A film shown in "Recommended for you". */
export interface Recommendation extends RankedCandidate {
  /** Lower-case IMDb id (tt…). */
  imdb_id: string
}
