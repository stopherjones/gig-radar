import type { SpotifyProfileResponse } from '../types/gig';

interface TopBarProps {
  spotifyProfile: SpotifyProfileResponse | null;
  spotifyConnecting: boolean;
  hasSpotifyConfig: boolean;
  matchCount: number;
  totalCount: number;
  onConnectSpotify: () => void;
  onDisconnectSpotify: () => void;
}

export function TopBar({
  spotifyProfile,
  spotifyConnecting,
  hasSpotifyConfig,
  matchCount,
  totalCount,
  onConnectSpotify,
  onDisconnectSpotify,
}: TopBarProps) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        <a
          href="#top"
          className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg"
        >
          Northern Gig Radar
        </a>

        <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
          <a
            href="#matches"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Matches{matchCount > 0 ? ` (${matchCount})` : ''}
          </a>
          <a
            href="#listings"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            All Gigs{totalCount > 0 ? ` (${totalCount})` : ''}
          </a>
          <a
            href="#sources"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Sources
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {spotifyProfile ? (
            <button
              type="button"
              onClick={onDisconnectSpotify}
              title={`Connected as ${spotifyProfile.user.displayName} — click to disconnect`}
              className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Spotify: {spotifyProfile.user.displayName} (Disconnect)
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectSpotify}
              disabled={spotifyConnecting || !hasSpotifyConfig}
              title={
                hasSpotifyConfig
                  ? 'Connect your Spotify account to highlight liked and recommended artists'
                  : 'Configure SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, and SESSION_SECRET in Cloudflare Worker secrets'
              }
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {spotifyConnecting ? 'Connecting...' : 'Connect Spotify'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
