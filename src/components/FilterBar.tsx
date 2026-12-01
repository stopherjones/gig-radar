import { Search, X } from 'lucide-react';
import { CITIES, type CitySlug } from '../types/gig';

export type SortMode = 'rank' | 'date';

interface FilterBarProps {
  activeCities: CitySlug[];
  cityCounts: Record<CitySlug, number>;
  sortMode: SortMode;
  searchQuery: string;
  onlyMatches: boolean;
  onlyNew: boolean;
  onlyVisitedVenues: boolean;
  onlySeenArtists: boolean;
  hasSpotify: boolean;
  hasSetlist: boolean;
  onToggleCity: (city: CitySlug) => void;
  onChangeSort: (sort: SortMode) => void;
  onChangeSearch: (q: string) => void;
  onToggleOnlyMatches: () => void;
  onToggleOnlyNew: () => void;
  onToggleOnlyVisitedVenues: () => void;
  onToggleOnlySeenArtists: () => void;
}

export function FilterBar({
  activeCities,
  cityCounts,
  sortMode,
  searchQuery,
  onlyMatches,
  onlyNew,
  onlyVisitedVenues,
  onlySeenArtists,
  hasSpotify,
  hasSetlist,
  onToggleCity,
  onChangeSort,
  onChangeSearch,
  onToggleOnlyMatches,
  onToggleOnlyNew,
  onToggleOnlyVisitedVenues,
  onToggleOnlySeenArtists,
}: FilterBarProps) {
  return (
    <div className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Interactive City Filter Pills */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by city">
            {CITIES.map(({ slug, label }) => {
              const active = activeCities.includes(slug);
              return (
                <button
                  key={slug}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToggleCity(slug)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`font-mono tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {cityCounts[slug] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Sort Toggle + Search */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 p-0.5"
              role="group"
              aria-label="Sort gigs"
            >
              <button
                type="button"
                onClick={() => onChangeSort('rank')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sortMode === 'rank'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Ranking
              </button>
              <button
                type="button"
                onClick={() => onChangeSort('date')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  sortMode === 'date'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Date
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onChangeSearch(e.target.value)}
                placeholder="Filter artist, venue, genre..."
                aria-label="Filter gigs by artist, venue, or genre"
                className="h-8 w-52 rounded-md border border-slate-300 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:w-60"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onChangeSearch('')}
                  aria-label="Clear filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Always-available filters */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
            <button
            type="button"
            aria-pressed={onlyNew}
            onClick={onToggleOnlyNew}
            className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              onlyNew
                ? 'border-red-700 bg-red-50 text-red-900'
                : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
            }`}
            >
            New This Week
            </button>
        </div>

        {/* Optional quick history/Spotify toggles when connected */}
        {(hasSpotify || hasSetlist) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
            <span className="text-slate-500 mr-1">Filters:</span>
            {hasSpotify && (
              <button
                type="button"
                aria-pressed={onlyMatches}
                onClick={onToggleOnlyMatches}
                className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  onlyMatches
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                }`}
              >
                Spotify Matches Only
              </button>
            )}
            {hasSetlist && (
              <>
                <button
                  type="button"
                  aria-pressed={onlyVisitedVenues}
                  onClick={onToggleOnlyVisitedVenues}
                  className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    onlyVisitedVenues
                      ? 'border-amber-700 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Visited Venues Only
                </button>
                <button
                  type="button"
                  aria-pressed={onlySeenArtists}
                  onClick={onToggleOnlySeenArtists}
                  className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    onlySeenArtists
                      ? 'border-amber-700 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Seen Artists
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
