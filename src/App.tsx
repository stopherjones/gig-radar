import { loadExternalGigs, mergeExternalGigs } from './lib/externalGigs';
import { isNewThisWeek } from './lib/newGigs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FilterBar, type SortMode } from './components/FilterBar';
import { GigList } from './components/GigList';
import { SourcesBar } from './components/SourcesBar';
import { TopBar } from './components/TopBar';
import { apiUrl, isAllowedOAuthOrigin } from './lib/api';
import { scoreGigs } from './lib/matching';
import type {
  AppStatusResponse,
  CitySlug,
  GigsApiResponse,
  SetlistHistoryResponse,
  SpotifyProfileResponse,
} from './types/gig';

const STORAGE_KEYS = {
  setlistUsername: 'ngr_setlist_username',
  activeCities: 'ngr_active_cities',
  sortMode: 'ngr_sort_mode',
};

const DEFAULT_CITIES: CitySlug[] = ['leeds', 'manchester', 'sheffield', 'york', 'pocklington'];

function loadSavedCities(): CitySlug[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.activeCities);
    if (!raw) return DEFAULT_CITIES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((c): c is CitySlug =>
        c === 'leeds' || c === 'manchester' || c === 'sheffield' || c === 'york' || c === 'pocklington',
      );
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CITIES;
}

function loadSavedSort(): SortMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.sortMode);
    if (raw === 'date' || raw === 'rank') return raw;
  } catch {
    // ignore
  }
  return 'rank';
}

export default function App() {
  const [status, setStatus] = useState<AppStatusResponse | null>(null);
  const [gigsData, setGigsData] = useState<GigsApiResponse | null>(null);
  const [gigsLoading, setGigsLoading] = useState(true);
  const [gigsRefreshing, setGigsRefreshing] = useState(false);
  const [gigsError, setGigsError] = useState<string | null>(null);

  const [setlistUsername, setSetlistUsername] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.setlistUsername) || '';
    } catch {
      return '';
    }
  });
  const [setlistHistory, setSetlistHistory] = useState<SetlistHistoryResponse | null>(null);
  const [setlistLoading, setSetlistLoading] = useState(false);
  const [setlistError, setSetlistError] = useState<string | null>(null);

  // OAuth Bearer session token stays strictly in React memory (never localStorage)
  const [spotifyToken, setSpotifyToken] = useState<string | null>(null);
  const [spotifyProfile, setSpotifyProfile] = useState<SpotifyProfileResponse | null>(null);
  const [spotifyConnecting, setSpotifyConnecting] = useState(false);
  const [spotifyError, setSpotifyError] = useState<string | null>(null);

  const [enrichedGenres, setEnrichedGenres] = useState<Record<string, string[]>>({});
  const enrichedRequestedRef = useRef(false);

  const [activeCities, setActiveCities] = useState<CitySlug[]>(loadSavedCities);
  const [sortMode, setSortMode] = useState<SortMode>(loadSavedSort);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [onlyVisitedVenues, setOnlyVisitedVenues] = useState(false);
  const [onlySeenArtists, setOnlySeenArtists] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);

  const fetchGigs = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setGigsRefreshing(true);
    } else {
      setGigsLoading(true);
    }
    setGigsError(null);

    try {
      const [resp, external] = await Promise.all([
        fetch(apiUrl(`/api/gigs${forceRefresh ? '?refresh=1' : ''}`)),
        loadExternalGigs(),
      ]);
      const body = await resp.json();
      if (!resp.ok) {
        throw new Error(body?.error || 'Could not load gig listings.');
      }
      setGigsData(
        mergeExternalGigs(body as GigsApiResponse, external, new Date().toISOString().slice(0, 10)),
      );
    } catch (err) {
      setGigsError(err instanceof Error ? err.message : 'Failed to load gigs.');
    } finally {
      setGigsLoading(false);
      setGigsRefreshing(false);
    }
  }, []);

  const syncSetlistHistory = useCallback(async (username: string) => {
    const trimmed = username.trim();
    if (!trimmed) return;
    setSetlistLoading(true);
    setSetlistError(null);
    setSetlistUsername(trimmed);

    try {
      localStorage.setItem(STORAGE_KEYS.setlistUsername, trimmed);
    } catch {
      // ignore
    }

    try {
      const resp = await fetch(
        apiUrl(`/api/setlistfm/history?username=${encodeURIComponent(trimmed)}`),
      );
      const body = await resp.json();
      if (!resp.ok) {
        throw new Error(body?.error || 'Failed to sync Setlist.fm history.');
      }
      setSetlistHistory(body as SetlistHistoryResponse);
    } catch (err) {
      setSetlistError(
        err instanceof Error ? err.message : 'Failed to sync Setlist.fm history.',
      );
    } finally {
      setSetlistLoading(false);
    }
  }, []);

  const fetchSpotifyProfile = useCallback(async (token: string) => {
    setSpotifyError(null);
    try {
      const resp = await fetch(apiUrl('/api/spotify/profile'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const refreshedToken = resp.headers.get('X-Refreshed-Session-Token');
      if (refreshedToken) {
        setSpotifyToken(refreshedToken);
      }
      const body = await resp.json();
      if (!resp.ok) {
        throw new Error(body?.error || 'Failed to load Spotify profile.');
      }
      setSpotifyProfile(body as SpotifyProfileResponse);
    } catch (err) {
      setSpotifyToken(null);
      setSpotifyProfile(null);
      setSpotifyError(
        err instanceof Error ? err.message : 'Failed to load Spotify listening profile.',
      );
    }
  }, []);

  // Initial load: server status, gigs, and auto-sync saved Setlist.fm username
  useEffect(() => {
    fetch(apiUrl('/api/status'))
      .then((r) => r.json())
      .then((s: AppStatusResponse) => {
        setStatus(s);
        if (s.hasSetlistKey && setlistUsername.trim()) {
          void syncSetlistHistory(setlistUsername);
        }
      })
      .catch(() => {
        setStatus({ hasSetlistKey: false, hasSpotifyConfig: false });
      });

    void fetchGigs(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Enrich headliner genres via Spotify Search API when available
  useEffect(() => {
    if (!gigsData?.gigs.length) return;
    if (!status?.hasSpotifyConfig && !spotifyToken) return;
    if (enrichedRequestedRef.current && !spotifyToken) return;

    enrichedRequestedRef.current = true;
    const headliners = Array.from(
      new Set(gigsData.gigs.slice(0, 40).map((g) => g.artists[0]).filter(Boolean)),
    );

    fetch(apiUrl('/api/spotify/enrich'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(spotifyToken ? { Authorization: `Bearer ${spotifyToken}` } : {}),
      },
      body: JSON.stringify({ artists: headliners }),
    })
      .then((r) => r.json())
      .then((data: { genresByArtist?: Record<string, string[]> }) => {
        if (data.genresByArtist) {
          setEnrichedGenres((prev) => ({ ...prev, ...data.genresByArtist }));
        }
      })
      .catch(() => {
        // Silent fallback to Gigstamp category & summary genre cues
      });
  }, [gigsData, status?.hasSpotifyConfig, spotifyToken]);

  // Listen for OAuth popup postMessage completion
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isAllowedOAuthOrigin(event.origin)) {
        return;
      }

      if (event.data?.type === 'SPOTIFY_AUTH_SUCCESS' && event.data?.sessionToken) {
        const token = String(event.data.sessionToken);
        setSpotifyToken(token);
        setSpotifyConnecting(false);
        void fetchSpotifyProfile(token);
      } else if (event.data?.type === 'SPOTIFY_AUTH_ERROR') {
        setSpotifyConnecting(false);
        setSpotifyError(
          String(event.data.error || 'Spotify authorization was not completed.'),
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [fetchSpotifyProfile]);

  const handleConnectSpotify = async () => {
    setSpotifyConnecting(true);
    setSpotifyError(null);

    try {
      const resp = await fetch(
        apiUrl(`/api/auth/spotify/url?origin=${encodeURIComponent(window.location.origin)}`),
      );
      const body = await resp.json();
      if (!resp.ok || !body?.url) {
        throw new Error(body?.error || 'Could not start Spotify OAuth flow.');
      }

      const popup = window.open(
        body.url,
        'spotify_oauth_popup',
        'width=520,height=720',
      );
      if (!popup) {
        setSpotifyConnecting(false);
        setSpotifyError(
          'Popup was blocked by your browser. Please allow popups for this site and click Connect Spotify again.',
        );
      }
    } catch (err) {
      setSpotifyConnecting(false);
      setSpotifyError(
        err instanceof Error ? err.message : 'Failed to launch Spotify login.',
      );
    }
  };

  const handleDisconnectSpotify = async () => {
    if (spotifyToken) {
      fetch(apiUrl('/api/auth/spotify/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${spotifyToken}` },
      }).catch(() => {});
    }
    setSpotifyToken(null);
    setSpotifyProfile(null);
    setOnlyMatches(false);
    setOnlyNew(false);
  };

  const handleToggleCity = (city: CitySlug) => {
    setActiveCities((prev) => {
      const next = prev.includes(city)
        ? prev.filter((c) => c !== city)
        : [...prev, city];
      try {
        localStorage.setItem(STORAGE_KEYS.activeCities, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleChangeSort = (mode: SortMode) => {
    setSortMode(mode);
    try {
      localStorage.setItem(STORAGE_KEYS.sortMode, mode);
    } catch {
      // ignore
    }
  };

  const handleResetFilters = () => {
    setActiveCities(DEFAULT_CITIES);
    setSearchQuery('');
    setOnlyMatches(false);
    setOnlyNew(false);
    setOnlyVisitedVenues(false);
    setOnlySeenArtists(false);
    try {
      localStorage.setItem(STORAGE_KEYS.activeCities, JSON.stringify(DEFAULT_CITIES));
    } catch {
      // ignore
    }
  };

  const scoredGigs = useMemo(() => {
    if (!gigsData?.gigs) return [];
    return scoreGigs(gigsData.gigs, spotifyProfile, setlistHistory, enrichedGenres);
  }, [gigsData?.gigs, spotifyProfile, setlistHistory, enrichedGenres]);

  const { matchedGigs, unmatchedGigs } = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const filtered = scoredGigs.filter((gig) => {
      if (!activeCities.includes(gig.city)) return false;
      if (onlyMatches && gig.matchTier === 'unmatched') return false;
      if (onlyVisitedVenues && !gig.visitedVenue) return false;
      if (onlySeenArtists && !gig.seenArtist) return false;
      if (onlyNew && !isNewThisWeek(gig.updatedAt)) return false;
      if (query) {
        const haystack = [
          gig.act,
          gig.venueName,
          gig.city,
          ...gig.displayGenres,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    const matches = filtered.filter((g) => g.matchTier !== 'unmatched');
    const rest = filtered.filter((g) => g.matchTier === 'unmatched');

    if (sortMode === 'rank') {
      matches.sort((a, b) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
        return a.date.localeCompare(b.date);
      });
      rest.sort((a, b) => a.date.localeCompare(b.date));
    } else {
      matches.sort((a, b) => a.date.localeCompare(b.date));
      rest.sort((a, b) => a.date.localeCompare(b.date));
    }

    return { matchedGigs: matches, unmatchedGigs: rest };
  }, [
    scoredGigs,
    activeCities,
    searchQuery,
    onlyMatches,
    onlyNew,
    onlyVisitedVenues,
    onlySeenArtists,
    sortMode,
  ]);

  const cityCounts = gigsData?.cityCounts ?? {
    leeds: 0,
    manchester: 0,
    sheffield: 0,
    york: 0,
    pocklington: 0,
  };

  return (
    <div id="top" className="min-h-screen bg-white text-slate-900">
      <TopBar
        spotifyProfile={spotifyProfile}
        spotifyConnecting={spotifyConnecting}
        hasSpotifyConfig={status?.hasSpotifyConfig ?? true}
        matchCount={matchedGigs.length}
        totalCount={matchedGigs.length + unmatchedGigs.length}
        onConnectSpotify={handleConnectSpotify}
        onDisconnectSpotify={handleDisconnectSpotify}
      />

      <SourcesBar
        status={status}
        setlistUsername={setlistUsername}
        setlistHistory={setlistHistory}
        setlistLoading={setlistLoading}
        setlistError={setlistError}
        spotifyProfile={spotifyProfile}
        spotifyError={spotifyError}
        onSyncSetlist={syncSetlistHistory}
        onRefreshGigs={() => void fetchGigs(true)}
        gigsRefreshing={gigsRefreshing}
      />

      <FilterBar
        activeCities={activeCities}
        cityCounts={cityCounts}
        sortMode={sortMode}
        searchQuery={searchQuery}
        onlyMatches={onlyMatches}
        onlyNew={onlyNew}
        onlyVisitedVenues={onlyVisitedVenues}
        onlySeenArtists={onlySeenArtists}
        hasSpotify={Boolean(spotifyProfile)}
        hasSetlist={Boolean(setlistHistory)}
        onToggleCity={handleToggleCity}
        onChangeSort={handleChangeSort}
        onChangeSearch={setSearchQuery}
        onToggleOnlyMatches={() => setOnlyMatches((v) => !v)}
        onToggleOnlyNew={() => setOnlyNew((v) => !v)}
        onToggleOnlyVisitedVenues={() => setOnlyVisitedVenues((v) => !v)}
        onToggleOnlySeenArtists={() => setOnlySeenArtists((v) => !v)}
      />

      <GigList
        loading={gigsLoading}
        error={gigsError}
        warnings={gigsData?.warnings || []}
        matchedGigs={matchedGigs}
        unmatchedGigs={unmatchedGigs}
        sortMode={sortMode}
        hasSpotify={Boolean(spotifyProfile)}
        activeCityCount={activeCities.length}
        onRetry={() => void fetchGigs(true)}
        onResetFilters={handleResetFilters}
      />
    </div>
  );
}
