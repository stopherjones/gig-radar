# Deploying Northern Gig Radar (GitHub Pages + Cloudflare Worker)

## 1. Deploy the Cloudflare Worker (API Proxy + Secrets)

1. `worker/wrangler.toml` is configured for this repository's Pages origin: `https://stopherjones.github.io` (the origin does not include `/gig-radar`).
2. From the `worker/` directory, install Wrangler and log in:
   ```bash
   cd worker
   npm install
   npx wrangler login
   ```
3. Set your encrypted API secrets on Cloudflare (never committed to git):
   ```bash
   npx wrangler secret put SETLISTFM_API_KEY
   npx wrangler secret put SPOTIFY_CLIENT_ID
   npx wrangler secret put SPOTIFY_CLIENT_SECRET
   npx wrangler secret put SESSION_SECRET
   ```
   *(Generate `SESSION_SECRET` with `openssl rand -hex 32`.)*
4. Deploy the Worker. This project is configured to deploy to `https://gig-radar-api.chrisjones59.workers.dev`:
   ```bash
   npm run deploy
   ```

## 2. Configure Spotify Redirect URI

In your [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), add this exact Redirect URI to your app settings:
- `https://gig-radar-api.chrisjones59.workers.dev/auth/spotify/callback`

## 3. Deploy Frontend to GitHub Pages

1. Push this repository to GitHub.
2. In your GitHub repository **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The workflow uses `https://gig-radar-api.chrisjones59.workers.dev` by default. To override it, add the repository Actions variable `VITE_API_BASE_URL` with the Worker URL and no trailing slash.
4. Push to `main` (or trigger **Deploy to GitHub Pages** manually under the **Actions** tab).

The Pages build does not need API credentials: Spotify and Setlist.fm secrets stay in the Cloudflare Worker. Redeploy the Worker after changing `ALLOWED_ORIGINS` so it accepts requests from the Pages origin.
