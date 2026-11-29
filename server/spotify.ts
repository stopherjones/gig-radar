import crypto from 'crypto';
import {
  buildSpotifyAuthorizeUrl,
  enrichArtistGenresWithToken,
  exchangeSpotifyCode,
  fetchSpotifyProfileWithToken,
  refreshSpotifyTokenBundle,
  type SpotifyCredentials,
  type SpotifyTokenBundle,
} from '../shared/spotifyCore.ts';
import type { SpotifyProfileResponse } from '../src/types/gig.ts';

interface PendingOAuthState {
  createdAt: number;
}

const oauthStates = new Map<string, PendingOAuthState>();
const spotifySessions = new Map<string, SpotifyTokenBundle>();

function getSpotifyCredentials(): SpotifyCredentials | null {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function hasSpotifyConfig(): boolean {
  return Boolean(getSpotifyCredentials());
}

export function getSpotifyRedirectUri(): string {
  const rawAppUrl = process.env.APP_URL?.trim();
  const baseUrl =
    rawAppUrl && rawAppUrl !== 'MY_APP_URL'
      ? rawAppUrl.replace(/\/+$/, '')
      : 'http://localhost:3000';
  return `${baseUrl}/auth/spotify/callback`;
}

function cleanupExpiredStates(): void {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [key, val] of oauthStates.entries()) {
    if (val.createdAt < cutoff) {
      oauthStates.delete(key);
    }
  }
}

export function createSpotifyAuthUrl(): string {
  const creds = getSpotifyCredentials();
  if (!creds) {
    throw new Error('SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not configured.');
  }

  cleanupExpiredStates();
  const state = crypto.randomBytes(24).toString('hex');
  oauthStates.set(state, { createdAt: Date.now() });

  return buildSpotifyAuthorizeUrl(creds.clientId, getSpotifyRedirectUri(), state);
}

export async function exchangeSpotifyCallback(
  code: string,
  state: string,
): Promise<string> {
  const creds = getSpotifyCredentials();
  if (!creds) {
    throw new Error('Spotify credentials are missing on the server.');
  }

  cleanupExpiredStates();
  if (!state || !oauthStates.has(state)) {
    throw new Error('Invalid or expired OAuth state. Please try connecting again.');
  }
  oauthStates.delete(state);

  const tokens = await exchangeSpotifyCode(creds, code, getSpotifyRedirectUri());
  const sessionToken = crypto.randomBytes(32).toString('hex');
  spotifySessions.set(sessionToken, tokens);
  return sessionToken;
}

export function deleteSpotifySession(sessionToken: string): void {
  spotifySessions.delete(sessionToken);
}

async function getValidUserAccessToken(sessionToken: string): Promise<string | null> {
  const session = spotifySessions.get(sessionToken);
  if (!session) return null;

  if (Date.now() < session.expiresAt) {
    return session.accessToken;
  }

  if (!session.refreshToken) {
    spotifySessions.delete(sessionToken);
    return null;
  }

  const creds = getSpotifyCredentials();
  if (!creds) return null;

  const refreshed = await refreshSpotifyTokenBundle(creds, session.refreshToken);
  if (!refreshed) {
    spotifySessions.delete(sessionToken);
    return null;
  }

  spotifySessions.set(sessionToken, refreshed);
  return refreshed.accessToken;
}

export async function fetchSpotifyTasteProfile(
  sessionToken: string,
): Promise<SpotifyProfileResponse | null> {
  const accessToken = await getValidUserAccessToken(sessionToken);
  if (!accessToken) return null;
  return fetchSpotifyProfileWithToken(accessToken);
}

export async function enrichArtistGenres(
  artistNames: string[],
  sessionToken?: string,
): Promise<Record<string, string[]>> {
  const userToken = sessionToken ? await getValidUserAccessToken(sessionToken) : null;
  return enrichArtistGenresWithToken(artistNames, getSpotifyCredentials(), userToken);
}
