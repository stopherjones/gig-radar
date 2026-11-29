import type { ScoredGig } from '../types/gig';
import type { SortMode } from './FilterBar';
import { GigRow } from './GigRow';

interface GigListProps {
  loading: boolean;
  error: string | null;
  warnings: string[];
  matchedGigs: ScoredGig[];
  unmatchedGigs: ScoredGig[];
  sortMode: SortMode;
  hasSpotify: boolean;
  activeCityCount: number;
  onRetry: () => void;
  onResetFilters: () => void;
}

export function GigList({
  loading,
  error,
  warnings,
  matchedGigs,
  unmatchedGigs,
  sortMode,
  hasSpotify,
  activeCityCount,
  onRetry,
  onResetFilters,
}: GigListProps) {
  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
        <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
          {Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-4 px-4 py-3.5 bg-white"
            >
              <div className="flex items-center gap-6 w-full">
                <div className="h-4 w-20 rounded bg-slate-100 animate-pulse" />
                <div className="h-4 w-52 rounded bg-slate-100 animate-pulse" />
                <div className="h-4 w-36 rounded bg-slate-100 animate-pulse hidden sm:block" />
              </div>
              <div className="h-5 w-24 rounded bg-slate-100 animate-pulse shrink-0" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="rounded-md border border-rose-200 bg-rose-50/70 p-6 text-center">
          <p className="text-sm font-medium text-rose-900">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (activeCityCount === 0) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 text-center sm:px-6">
        <p className="text-sm font-medium text-slate-800">No cities selected.</p>
        <p className="mt-1 text-xs text-slate-500">
          Turn on Leeds, Manchester, or Sheffield above to browse upcoming gigs.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-3 rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
        >
          Show All Cities
        </button>
      </div>
    );
  }

  const totalVisible = matchedGigs.length + unmatchedGigs.length;

  if (totalVisible === 0) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 text-center sm:px-6">
        <p className="text-sm font-medium text-slate-800">
          No gigs match your active filters.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-3 rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
        >
          Reset Filters
        </button>
      </div>
    );
  }

  // In pure chronological date mode when Spotify is disconnected, render one continuous list.
  // When Spotify is connected (or matches exist), always show Personalised Matches first and
  // More Gigs in Your Cities below with genre and venue badges, as requested.
  const combinedChronological =
    sortMode === 'date' && !hasSpotify
      ? [...matchedGigs, ...unmatchedGigs].sort((a, b) => a.date.localeCompare(b.date))
      : null;

  return (
    <main id="listings" className="mx-auto max-w-6xl pb-16">
      {warnings.length > 0 && (
        <div className="mx-4 mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:mx-6">
          {warnings.join(' ')}
        </div>
      )}

      {combinedChronological ? (
        <section aria-label="Upcoming gigs">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 text-xs text-slate-500 sm:px-6">
            <span className="font-medium text-slate-700">
              Upcoming Original Music Gigs
            </span>
            <span className="font-mono tabular-nums">
              {combinedChronological.length} listings
            </span>
          </div>
          {combinedChronological.map((gig) => (
            <GigRow key={gig.id} gig={gig} showDiscoveryBadges />
          ))}
        </section>
      ) : (
        <>
          {hasSpotify && (
            <section id="matches" aria-label="Recommended and liked gigs">
              <div className="flex items-center justify-between border-b border-slate-200 bg-emerald-50/40 px-4 py-2.5 text-xs sm:px-6">
                <span className="font-medium text-emerald-900">
                  Spotify Matches & Recommendations
                </span>
                <span className="font-mono tabular-nums text-emerald-800">
                  {matchedGigs.length} {matchedGigs.length === 1 ? 'gig' : 'gigs'}
                </span>
              </div>
              {matchedGigs.length > 0 ? (
                matchedGigs.map((gig) => (
                  <GigRow key={gig.id} gig={gig} showDiscoveryBadges={false} />
                ))
              ) : (
                <div className="border-b border-slate-200 px-4 py-6 text-xs text-slate-500 sm:px-6">
                  No direct artist or genre matches found in the currently selected cities and filters.
                </div>
              )}
            </section>
          )}

          {unmatchedGigs.length > 0 && (
            <section aria-label="More gigs in your cities">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs sm:px-6">
                <span className="font-medium text-slate-700">
                  {hasSpotify
                    ? 'More Gigs in Your Cities (Genre & Venue Discovery)'
                    : 'Upcoming Gigs (Connect Spotify for Personalised Ranking)'}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {unmatchedGigs.length} listings
                </span>
              </div>
              {unmatchedGigs.map((gig) => (
                <GigRow key={gig.id} gig={gig} showDiscoveryBadges />
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}
