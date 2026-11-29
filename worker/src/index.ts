import { getNorthernGigs } from '../../shared/gigstampCore.ts';
import { fetchSetlistFmHistory, SetlistFmError } from '../../shared/setlistfmCore.ts';
import {
  buildSpotifyAuthorizeUrl,
  enrichArtistGenresWithToken,
  exchangeSpotifyCode,
  fetchSpotifyProfileWithToken,
  refreshSpotifyTokenBundle,
  type SpotifyCredentials,
} from '../../shared/spotifyCore.ts';
import {
  sealSessionToken,
  signOAuthState,
  unsealSessionToken,
  verifyOAuthState,
} from './crypto.ts';

export interface Env {
  SETLISTFM_API_KEY?: string;
  SETLIST_FM_API_KEY?: string;
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  SESSION_SECRET?: string;
  ALLOWED_ORIGINS?: string;
}

function getSetlistApiKey(env: Env): string | undefined {
  return env.SETLISTFM_API_KEY?.trim() || env.SETLIST_FM_API_KEY?.trim();
}

function getAllowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function resolveAllowedOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get('Origin')?.replace(/\/+$/, '');
  if (!origin) return null;
  const allowed = getAllowedOrigins(env);
  if (allowed.includes(origin)) {
    return origin;
  }
  return null;
}

function corsHeaders(allowedOrigin: string | null): Record<string, string> {
  if (!allowedOrigin) return {};
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'X-Refreshed-Session-Token',
    Vary: 'Origin',
  };
}

function jsonResponse(
  data: unknown,
  status: number,
  allowedOrigin: string | null,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(allowedOrigin),
      ...extraHeaders,
    },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getSpotifyCreds(env: Env): SpotifyCredentials | null {
  const clientId = env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = /^Bearer\s+([a-zA-Z0-9._-]+)$/.exec(header.trim());
  return match ? match[1] : null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const allowedOrigin = resolveAllowedOrigin(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(allowedOrigin),
      });
    }

    // 1. Server capabilities check (never exposes secrets)
    if (request.method === 'GET' && url.pathname === '/api/status') {
      return jsonResponse(
        {
          hasSetlistKey: Boolean(getSetlistApiKey(env)),
          hasSpotifyConfig: Boolean(getSpotifyCreds(env) && env.SESSION_SECRET?.trim()),
        },
        200,
        allowedOrigin,
      );
    }

    // 2. Gigstamp upcoming gigs proxy
    if (request.method === 'GET' && url.pathname === '/api/gigs') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const data = await getNorthernGigs(force);
        return jsonResponse(data, 200, allowedOrigin, {
          'Cache-Control': force ? 'no-store' : 'public, max-age=300',
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to fetch gigs.';
        return jsonResponse({ error: message }, 502, allowedOrigin);
      }
    }

    // 3. Setlist.fm attended shows proxy
    if (request.method === 'GET' && url.pathname === '/api/setlistfm/history') {
      const username = url.searchParams.get('username') || '';
      try {
        const history = await fetchSetlistFmHistory(username, getSetlistApiKey(env));
        return jsonResponse(history, 200, allowedOrigin);
      } catch (err) {
        if (err instanceof SetlistFmError) {
          return jsonResponse({ error: err.message, code: err.code }, err.status, allowedOrigin);
        }
        const message =
          err instanceof Error ? err.message : 'Failed to load Setlist.fm history.';
        return jsonResponse({ error: message }, 500, allowedOrigin);
      }
    }

    // 4. Spotify OAuth authorization URL
    if (request.method === 'GET' && url.pathname === '/api/auth/spotify/url') {
      const creds = getSpotifyCreds(env);
      const secret = env.SESSION_SECRET?.trim();
      if (!creds || !secret) {
        return jsonResponse(
          {
            error:
              'SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, and SESSION_SECRET must be set as Worker secrets.',
            code: 'MISSING_SPOTIFY_CONFIG',
          },
          503,
          allowedOrigin,
        );
      }

      const requestedOrigin = url.searchParams.get('origin')?.replace(/\/+$/, '') || '';
      const allowedList = getAllowedOrigins(env);
      const targetFrontendOrigin =
        requestedOrigin && allowedList.includes(requestedOrigin)
          ? requestedOrigin
          : allowedOrigin || allowedList[0] || '*';

      const redirectUri = `${url.origin}/auth/spotify/callback`;
      const state = await signOAuthState(secret, targetFrontendOrigin);
      const authUrl = buildSpotifyAuthorizeUrl(creds.clientId, redirectUri, state);

      return jsonResponse({ url: authUrl }, 200, allowedOrigin);
    }

    // 5. Spotify OAuth callback
    if (
      request.method === 'GET' &&
      (url.pathname === '/auth/spotify/callback' ||
        url.pathname === '/auth/spotify/callback/')
    ) {
      const errorParam = url.searchParams.get('error') || '';
      const code = url.searchParams.get('code') || '';
      const state = url.searchParams.get('state') || '';
      const secret = env.SESSION_SECRET?.trim();
      const creds = getSpotifyCreds(env);

      const verifiedState = secret && state ? await verifyOAuthState(secret, state) : null;
      const targetOrigin = verifiedState?.frontendOrigin || '*';

      if (errorParam || !code) {
        const safeError = JSON.stringify(errorParam || 'Spotify authorization was cancelled.');
        const safeTarget = JSON.stringify(targetOrigin);
        return htmlResponse(
          `<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'SPOTIFY_AUTH_ERROR', error: ${safeError} }, ${safeTarget});
        window.close();
      }
    </script>
    <p>Spotify sign-in was cancelled. You can close this window.</p>
  </body>
</html>`,
          400,
        );
      }

      if (!creds || !secret || !verifiedState) {
        const safeErr = JSON.stringify('Invalid or expired OAuth state. Please try connecting again.');
        const safeTarget = JSON.stringify(targetOrigin);
        return htmlResponse(
          `<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'SPOTIFY_AUTH_ERROR', error: ${safeErr} }, ${safeTarget});
        window.close();
      }
    </script>
    <p>Invalid or expired sign-in state. Please close this window and retry.</p>
  </body>
</html>`,
          400,
        );
      }

      try {
        const redirectUri = `${url.origin}/auth/spotify/callback`;
        const tokens = await exchangeSpotifyCode(creds, code, redirectUri);
        const sessionToken = await sealSessionToken(secret, tokens);
        const safeToken = JSON.stringify(sessionToken);
        const safeTarget = JSON.stringify(targetOrigin);

        return htmlResponse(
          `<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'SPOTIFY_AUTH_SUCCESS', sessionToken: ${safeToken} }, ${safeTarget});
        window.close();
      }
    </script>
    <p>Spotify connected. This window will close automatically.</p>
  </body>
</html>`,
          200,
        );
      } catch (err) {
        const safeMsg = JSON.stringify(
          err instanceof Error ? err.message : 'Spotify token exchange failed.',
        );
        const safeTarget = JSON.stringify(targetOrigin);
        return htmlResponse(
          `<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'SPOTIFY_AUTH_ERROR', error: ${safeMsg} }, ${safeTarget});
        window.close();
      }
    </script>
    <p>Could not complete Spotify sign-in. You can close this window.</p>
  </body>
</html>`,
          400,
        );
      }
    }

    // 6. Spotify user taste profile (auto-refreshes sealed token when needed)
    if (request.method === 'GET' && url.pathname === '/api/spotify/profile') {
      const bearer = extractBearerToken(request);
      const secret = env.SESSION_SECRET?.trim();
      const creds = getSpotifyCreds(env);

      if (!bearer || !secret) {
        return jsonResponse({ error: 'Not connected to Spotify.' }, 401, allowedOrigin);
      }

      let bundle = await unsealSessionToken(secret, bearer);
      if (!bundle) {
        return jsonResponse(
          { error: 'Spotify session expired. Please reconnect.' },
          401,
          allowedOrigin,
        );
      }

      const extraHeaders: Record<string, string> = {};
      if (Date.now() >= bundle.expiresAt) {
        if (!bundle.refreshToken || !creds) {
          return jsonResponse(
            { error: 'Spotify session expired. Please reconnect.' },
            401,
            allowedOrigin,
          );
        }
        const refreshed = await refreshSpotifyTokenBundle(creds, bundle.refreshToken);
        if (!refreshed) {
          return jsonResponse(
            { error: 'Spotify session expired. Please reconnect.' },
            401,
            allowedOrigin,
          );
        }
        bundle = refreshed;
        extraHeaders['X-Refreshed-Session-Token'] = await sealSessionToken(secret, bundle);
      }

      const profile = await fetchSpotifyProfileWithToken(bundle.accessToken);
      if (!profile) {
        return jsonResponse(
          { error: 'Could not load Spotify profile.' },
          401,
          allowedOrigin,
        );
      }

      return jsonResponse(profile, 200, allowedOrigin, extraHeaders);
    }

    // 7. Artist genre enrichment
    if (request.method === 'POST' && url.pathname === '/api/spotify/enrich') {
      const creds = getSpotifyCreds(env);
      const secret = env.SESSION_SECRET?.trim();
      const bearer = extractBearerToken(request);

      let userAccessToken: string | null = null;
      if (bearer && secret) {
        const bundle = await unsealSessionToken(secret, bearer);
        if (bundle && Date.now() < bundle.expiresAt) {
          userAccessToken = bundle.accessToken;
        }
      }

      try {
        const body = (await request.json().catch(() => ({}))) as { artists?: unknown[] };
        const artists = Array.isArray(body?.artists)
          ? body.artists.filter((a): a is string => typeof a === 'string')
          : [];
        const genresByArtist = await enrichArtistGenresWithToken(
          artists,
          creds,
          userAccessToken,
        );
        return jsonResponse({ genresByArtist }, 200, allowedOrigin);
      } catch {
        return jsonResponse({ genresByArtist: {} }, 200, allowedOrigin);
      }
    }

    // 8. Logout (stateless; client clears in-memory session token)
    if (request.method === 'POST' && url.pathname === '/api/auth/spotify/logout') {
      return jsonResponse({ ok: true }, 200, allowedOrigin);
    }

    return jsonResponse({ error: 'Not found.' }, 404, allowedOrigin);
  },
};
