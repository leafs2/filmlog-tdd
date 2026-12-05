/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** OMDb api key — see .env.example. Leave empty to use demo data. */
  readonly VITE_OMDB_API_KEY?: string
  /** TMDB api key (v3) for recommendations — see .env.example. Leave empty to turn recommendations off. */
  readonly VITE_TMDB_API_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
