import { useState, type FormEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import type {
  AppStatusResponse,
  SetlistHistoryResponse,
  SpotifyProfileResponse,
} from '../types/gig';

interface SourcesBarProps {
  status: AppStatusResponse | null;
  setlistUsername: string;
  setlistHistory: SetlistHistoryResponse | null;
  setlistLoading: boolean;
  setlistError: string | null;
  spotifyProfile: SpotifyProfileResponse | null;
  spotifyError: string | null;
  onSyncSetlist: (username: string) => void;
  onRefreshGigs: () => void;
  gigsRefreshing: boolean;
}

export function SourcesBar({
  status,
  setlistUsername,
  setlistHistory,
  setlistLoading,
  setlistError,
  spotifyProfile,
  spotifyError,
  onSyncSetlist,
  onRefreshGigs,
  gigsRefreshing,
}: SourcesBarProps) {
  const [draftUsername, setDraftUsername] = useState(setlistUsername);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draftUsername.trim()) return;
    onSyncSetlist(draftUsername.trim());
  };

  return (
    <section
      id="sources"
      className="border-b border-slate-200 bg-slate-50/70"
      aria-label="Personalisation sources"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <form
          onSubmit={handleSubmit}
          className="flex flex-wrap items-center gap-2.5"
        >
          <label
            htmlFor="setlist-username"
            className="text-xs font-medium text-slate-700 whitespace-nowrap"
          >
            Setlist.fm user
          </label>
          <input
            id="setlist-username"
            type="text"
            value={draftUsername}
            onChange={(e) => setDraftUsername(e.target.value)}
            placeholder="e.g. your_username"
            disabled={setlistLoading}
            className="h-9 w-44 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={setlistLoading || !draftUsername.trim() || status?.hasSetlistKey === false}
            className="h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {setlistLoading ? 'Syncing...' : setlistHistory ? 'Re-sync' : 'Sync History'}
          </button>

          {setlistHistory && (
            <span className="text-xs text-slate-600 font-mono tabular-nums">
              {Object.keys(setlistHistory.seenArtists).length} artists ·{' '}
              {Object.keys(setlistHistory.visitedVenues).length} venues (
              {setlistHistory.fetchedSetlists} shows)
            </span>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          {spotifyProfile ? (
            <span className="font-mono tabular-nums text-emerald-800">
              Spotify synced: {spotifyProfile.stats.artistCount} artists ·{' '}
              {spotifyProfile.stats.topGenreCount} genres
            </span>
          ) : (
            <span>
              {status?.hasSpotifyConfig === false
                ? 'Spotify keys pending in Secrets'
                : 'Connect Spotify above to rank artists & genres'}
            </span>
          )}

          <button
            type="button"
            onClick={onRefreshGigs}
            disabled={gigsRefreshing}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${gigsRefreshing ? 'animate-spin' : ''}`} />
            {gigsRefreshing ? 'Refreshing...' : 'Refresh Gigs'}
          </button>
        </div>
      </div>

      {(setlistError || spotifyError || status?.hasSetlistKey === false) && (
        <div className="mx-auto max-w-6xl border-t border-slate-200/80 px-4 py-2 text-xs text-amber-800 bg-amber-50/70 sm:px-6">
          {status?.hasSetlistKey === false && (
            <p>
              Setlist.fm sync requires <code className="font-mono">SETLIST_FM_API_KEY</code> in your server or Cloudflare Worker secrets.
            </p>
          )}
          {setlistError && <p>{setlistError}</p>}
          {spotifyError && <p>{spotifyError}</p>}
        </div>
      )}
    </section>
  );
}
