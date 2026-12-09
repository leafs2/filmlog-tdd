import { useState } from 'react'
import { MovieDialog } from './components/MovieDialog'
import { AmbientBackground } from './components/AmbientBackground'
import { Controls } from './components/Controls'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { Hero } from './components/Hero'
import { LoadingOverlay } from './components/LoadingOverlay'
import { MovieList } from './components/MovieList'
import { RecommendSection } from './components/RecommendSection'
import { StatsBar } from './components/StatsBar'
import { ToWatchSection } from './components/ToWatchSection'
import { useLibrary } from './hooks/useLibrary'
import { useMovieFilters } from './hooks/useMovieFilters'
import { useRecommendations } from './hooks/useRecommendations'
import type { Movie } from './types/movie'

export default function App() {
  const { movies, status, error, stats, watchTime, recentMovies, options, addMovie, updateMovie, deleteMovie, ...library } =
    useLibrary()
  const { searchInput, setSearch, filters, setFilter, sort, setSort, visibleMovies, listKey } = useMovieFilters(movies)
  const recommendations = useRecommendations({ watched: movies, watchlist: library.watchlist })
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Movie | null>(null)

  return (
    <>
      <AmbientBackground />
      <Header movieCount={movies.length} watchlistCount={library.counts.watchlist} watchTime={watchTime} />
      <Hero recentMovies={recentMovies} />
      <ToWatchSection
        films={library.watchlist}
        watchedIds={movies.map((m) => m.imdb_id)}
        onAdd={library.addToWatch}
        onMarkWatched={library.markAsWatched}
        onRemove={library.removeFromWatch}
      />
      <RecommendSection state={recommendations.state} onRequest={recommendations.request} onPlan={library.addToWatch} />
      <Controls
        search={searchInput}
        filters={filters}
        sort={sort}
        options={options}
        onSearchChange={setSearch}
        onFilterChange={setFilter}
        onSortChange={setSort}
      />
      <MovieList
        key={listKey}
        movies={visibleMovies}
        collectionEmpty={movies.length === 0}
        onAddClick={() => setAdding(true)}
        onEdit={setEditing}
      />
      <StatsBar stats={stats} />
      <Footer />
      <LoadingOverlay status={status} error={error} />
      {adding && <MovieDialog existingIds={movies.map((m) => m.imdb_id)} onAdd={addMovie} onClose={() => setAdding(false)} />}
      {editing && (
        <MovieDialog
          key={editing.id}
          existingIds={movies.map((m) => m.imdb_id)}
          movie={editing}
          onSave={(input) => updateMovie(editing.id, input)}
          onDelete={() => deleteMovie(editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}
