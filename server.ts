import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getNorthernGigs } from './server/gigstamp.ts';
import { fetchSetlistFmHistory, SetlistFmError } from './server/setlistfm.ts';
import {
  createSpotifyAuthUrl,
  deleteSpotifySession,
  enrichArtistGenres,
  exchangeSpotifyCallback,
  fetchSpotifyTasteProfile,
  hasSpotifyConfig,
} from './server/spotify.ts';

dotenv.config();

const PORT = 3000;

function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+([a-zA-Z0-9._-]+)$/.exec(authHeader.trim());
  return match ? match[1] : null;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '256kb' }));

  // Server capability status (never leaks secrets)
  app.get('/api/status', (_req, res) => {
    res.json({
      hasSetlistKey: Boolean(process.env.SETLIST_FM_API_KEY?.trim()),
      hasSpotifyConfig: hasSpotifyConfig(),
    });
  });

  // Gigstamp proxy (Leeds, Manchester, Sheffield; excludes comedy, theatre, open mic, jams, covers, classical, and tributes)
  app.get('/api/gigs', async (req, res) => {
    try {
      const force = req.query.refresh === '1';
      const data = await getNorthernGigs(force);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch gigs.';
      res.status(502).json({ error: message });
    }
  });

  // Setlist.fm attended shows proxy
  app.get('/api/setlistfm/history', async (req, res) => {
    const username = typeof req.query.username === 'string' ? req.query.username : '';
    try {
      const history = await fetchSetlistFmHistory(username);
      res.json(history);
    } catch (err) {
      if (err instanceof SetlistFmError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to load Setlist.fm history.';
      res.status(500).json({ error: message });
    }
  });

  // Spotify OAuth: construct direct Spotify authorization URL
  app.get('/api/auth/spotify/url', (_req, res) => {
    try {
      const url = createSpotifyAuthUrl();
      res.json({ url });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Spotify Developer Client ID and Secret are not configured.';
      res.status(503).json({ error: message, code: 'MISSING_SPOTIFY_CONFIG' });
    }
  });

  // Spotify OAuth callback (handles trailing slash variation, posts sessionToken to opener)
  app.get(['/auth/spotify/callback', '/auth/spotify/callback/'], async (req, res) => {
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    if (errorParam || !code) {
      const safeError = JSON.stringify(errorParam || 'Spotify authorization was cancelled.');
      res.status(400).send(`<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'SPOTIFY_AUTH_ERROR', error: ${safeError} }, '*');
        window.close();
      }
    </script>
    <p>Spotify sign-in was cancelled. You can close this window.</p>
  </body>
</html>`);
      return;
    }

    try {
      const sessionToken = await exchangeSpotifyCallback(code, state);
      const safeToken = JSON.stringify(sessionToken);
      res.send(`<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'SPOTIFY_AUTH_SUCCESS', sessionToken: ${safeToken} }, '*');
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
    <p>Spotify connected. This window will close automatically.</p>
  </body>
</html>`);
    } catch (err) {
      const safeMsg = JSON.stringify(
        err instanceof Error ? err.message : 'Spotify token exchange failed.',
      );
      res.status(400).send(`<!doctype html>
<html>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'SPOTIFY_AUTH_ERROR', error: ${safeMsg} }, '*');
        window.close();
      }
    </script>
    <p>Could not complete Spotify sign-in. You can close this window.</p>
  </body>
</html>`);
    }
  });

  // Spotify profile & listening taste endpoint
  app.get('/api/spotify/profile', async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Not connected to Spotify.' });
      return;
    }

    try {
      const profile = await fetchSpotifyTasteProfile(token);
      if (!profile) {
        res.status(401).json({ error: 'Spotify session expired. Please reconnect.' });
        return;
      }
      res.json(profile);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch Spotify profile.';
      res.status(502).json({ error: message });
    }
  });

  // Enrich gig artist genres using Spotify Search API (cached in memory)
  app.post('/api/spotify/enrich', async (req, res) => {
    const token = extractBearerToken(req.headers.authorization) || undefined;
    const rawArtists = Array.isArray(req.body?.artists) ? req.body.artists : [];
    const artists = rawArtists.filter((a: unknown): a is string => typeof a === 'string');

    try {
      const genresByArtist = await enrichArtistGenres(artists, token);
      res.json({ genresByArtist });
    } catch {
      res.json({ genresByArtist: {} });
    }
  });

  // Disconnect Spotify session
  app.post('/api/auth/spotify/logout', (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (token) {
      deleteSpotifySession(token);
    }
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Northern Gig Radar server listening on port ${PORT}`);
  });
}

startServer();
