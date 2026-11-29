import type {
  SpotifyArtistSource,
  SpotifyLikedArtist,
  SpotifyProfileResponse,
} from '../src/types/gig.ts';
import { normalizeEntityName } from './setlistfmCore.ts';

export const SPOTIFY_SCOPES = [
  'user-top-read',
  'user-library-read',
  'user-read-recently-played',
  'user-follow-read',
].join(' ');

export interface SpotifyCredentials {
  clientId: string;
  clientSecret: string;
}

export interface SpotifyTokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

interface RawSpotifyArtist {
  id: string;
  name: string;
  genres?: string[];
  popularity?: number;
}

interface RawSpotifyTrack {
  artists?: Array<{ id: string; name: string }>;
}

const SOURCE_WEIGHTS: Record<SpotifyArtistSource, number> = {
  top_short: 45,
  top_medium: 35,
  top_long: 25,
  followed: 30,
  saved: 20,
  recent: 18,
};

const artistGenreCache = new Map<string, { genres: string[]; expiresAt: number }>();
let appClientToken: { token: string; expiresAt: number } | null = null;

function encodeBasicAuth(clientId: string, clientSecret: string): string {
  const bytes = new TextEncoder().encode(`${clientId}:${clientSecret}`);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function buildSpotifyAuthorizeUrl(
  clientId: string,
  redirectUri: string,
  state: string,
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SPOTIFY_SCOPES,
    state,
    show_dialog: 'false',
  });
  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function exchangeSpotifyCode(
  creds: SpotifyCredentials,
  code: string,
  redirectUri: string,
): Promise<SpotifyTokenBundle> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
  });

  const tokenResp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${encodeBasicAuth(creds.clientId, creds.clientSecret)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text();
    throw new Error(`Spotify token exchange failed (${tokenResp.status}): ${errText}`);
  }

  const tokenData = (await tokenResp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  return {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: Date.now() + (tokenData.expires_in - 60) * 1000,
  };
}

export async function refreshSpotifyTokenBundle(
  creds: SpotifyCredentials,
  refreshToken: string,
): Promise<SpotifyTokenBundle | null> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const refreshResp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${encodeBasicAuth(creds.clientId, creds.clientSecret)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10000),
  });

  if (!refreshResp.ok) return null;

  const refreshed = (await refreshResp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  return {
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token || refreshToken,
    expiresAt: Date.now() + (refreshed.expires_in - 60) * 1000,
  };
}

async function spotifyGet<T>(accessToken: string, endpoint: string): Promise<T | null> {
  const response = await fetch(`https://api.spotify.com/v1${endpoint}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    return null;
  }
  return (await response.json()) as T;
}

export async function fetchSpotifyProfileWithToken(
  accessToken: string,
): Promise<SpotifyProfileResponse | null> {
  const me = await spotifyGet<{
    id: string;
    display_name?: string;
    product?: string;
    images?: Array<{ url: string }>;
  }>(accessToken, '/me');

  if (!me) return null;

  const [topShort, topMedium, topLong, followed, savedTracks, recentTracks] =
    await Promise.all([
      spotifyGet<{ items?: RawSpotifyArtist[] }>(
        accessToken,
        '/me/top/artists?time_range=short_term&limit=50',
      ),
      spotifyGet<{ items?: RawSpotifyArtist[] }>(
        accessToken,
        '/me/top/artists?time_range=medium_term&limit=50',
      ),
      spotifyGet<{ items?: RawSpotifyArtist[] }>(
        accessToken,
        '/me/top/artists?time_range=long_term&limit=50',
      ),
      spotifyGet<{ artists?: { items?: RawSpotifyArtist[] } }>(
        accessToken,
        '/me/following?type=artist&limit=50',
      ),
      spotifyGet<{ items?: Array<{ track?: RawSpotifyTrack }> }>(
        accessToken,
        '/me/tracks?limit=50',
      ),
      spotifyGet<{ items?: Array<{ track?: RawSpotifyTrack }> }>(
        accessToken,
        '/me/player/recently-played?limit=50',
      ),
    ]);

  const artistMap: Record<string, SpotifyLikedArtist> = {};
  const missingGenreArtistIds = new Set<string>();

  const upsertArtist = (
    raw: { id: string; name: string; genres?: string[]; popularity?: number },
    source: SpotifyArtistSource,
  ) => {
    const normalized = normalizeEntityName(raw.name);
    if (!normalized) return;

    const existing = artistMap[normalized];
    if (!existing) {
      artistMap[normalized] = {
        id: raw.id,
        name: raw.name,
        normalized,
        genres: raw.genres ? [...raw.genres] : [],
        popularity: raw.popularity ?? 0,
        sources: [source],
        weight: SOURCE_WEIGHTS[source],
      };
    } else {
      if (!existing.sources.includes(source)) {
        existing.sources.push(source);
        existing.weight += SOURCE_WEIGHTS[source];
      }
      if (raw.genres && raw.genres.length > existing.genres.length) {
        existing.genres = [...raw.genres];
      }
      if (raw.popularity && raw.popularity > existing.popularity) {
        existing.popularity = raw.popularity;
      }
    }

    if ((!raw.genres || raw.genres.length === 0) && raw.id) {
      missingGenreArtistIds.add(raw.id);
    }
  };

  for (const item of topShort?.items || []) upsertArtist(item, 'top_short');
  for (const item of topMedium?.items || []) upsertArtist(item, 'top_medium');
  for (const item of topLong?.items || []) upsertArtist(item, 'top_long');
  for (const item of followed?.artists?.items || []) upsertArtist(item, 'followed');

  for (const entry of savedTracks?.items || []) {
    for (const artist of entry.track?.artists || []) {
      upsertArtist(artist, 'saved');
    }
  }

  for (const entry of recentTracks?.items || []) {
    for (const artist of entry.track?.artists || []) {
      upsertArtist(artist, 'recent');
    }
  }

  const idsToFetch = [...missingGenreArtistIds].slice(0, 50);
  if (idsToFetch.length > 0) {
    const batch = await spotifyGet<{ artists?: RawSpotifyArtist[] }>(
      accessToken,
      `/artists?ids=${idsToFetch.join(',')}`,
    );
    for (const fullArtist of batch?.artists || []) {
      if (!fullArtist?.name) continue;
      const normalized = normalizeEntityName(fullArtist.name);
      const record = artistMap[normalized];
      if (record) {
        record.genres = fullArtist.genres || [];
        record.popularity = fullArtist.popularity ?? record.popularity;
      }
    }
  }

  const genreWeights = new Map<string, number>();
  for (const artist of Object.values(artistMap)) {
    for (const genre of artist.genres) {
      const g = genre.toLowerCase().trim();
      if (!g) continue;
      genreWeights.set(g, (genreWeights.get(g) || 0) + artist.weight);
    }
  }

  const topGenres = [...genreWeights.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 35)
    .map(([genre, weight]) => ({ genre, weight }));

  return {
    user: {
      id: me.id,
      displayName: me.display_name || me.id,
      product: me.product,
      imageUrl: me.images?.[0]?.url || null,
    },
    artists: artistMap,
    topGenres,
    stats: {
      artistCount: Object.keys(artistMap).length,
      topGenreCount: topGenres.length,
    },
  };
}

export async function getSpotifyAppClientToken(
  creds: SpotifyCredentials,
): Promise<string | null> {
  if (appClientToken && Date.now() < appClientToken.expiresAt) {
    return appClientToken.token;
  }

  const body = new URLSearchParams({ grant_type: 'client_credentials' });

  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${encodeBasicAuth(creds.clientId, creds.clientSecret)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as { access_token: string; expires_in: number };
  appClientToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return appClientToken.token;
}

export async function enrichArtistGenresWithToken(
  artistNames: string[],
  creds: SpotifyCredentials | null,
  userAccessToken?: string | null,
): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  const toLookup: Array<{ raw: string; norm: string }> = [];

  for (const name of artistNames.slice(0, 40)) {
    const norm = normalizeEntityName(name);
    if (!norm) continue;
    const cached = artistGenreCache.get(norm);
    if (cached && Date.now() < cached.expiresAt) {
      result[norm] = cached.genres;
    } else if (!toLookup.some((x) => x.norm === norm)) {
      toLookup.push({ raw: name, norm });
    }
  }

  if (toLookup.length === 0) return result;

  let token = userAccessToken || null;
  if (!token && creds) {
    token = await getSpotifyAppClientToken(creds);
  }
  if (!token) return result;

  const batchSlice = toLookup.slice(0, 20);
  await Promise.allSettled(
    batchSlice.map(async ({ raw, norm }) => {
      const q = encodeURIComponent(raw);
      const data = await spotifyGet<{ artists?: { items?: RawSpotifyArtist[] } }>(
        token!,
        `/search?q=${q}&type=artist&limit=3`,
      );
      const match = (data?.artists?.items || []).find(
        (candidate) => normalizeEntityName(candidate.name) === norm,
      );
      const genres = match?.genres?.slice(0, 3) || [];
      artistGenreCache.set(norm, {
        genres,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
      result[norm] = genres;
    }),
  );

  return result;
}
