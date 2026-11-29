# Deploying Northern Gig Radar (GitHub Pages + Cloudflare Worker)

## 1. Deploy the Cloudflare Worker (API Proxy + Secrets)

1. Edit `worker/wrangler.toml` and replace `https://your-github-username.github.io` in `ALLOWED_ORIGINS` with your actual GitHub Pages origin (for example `https://chrisjones59.github.io` — note: do not include the `/repo-name` path in the origin).
2. From the `worker/` directory, install Wrangler and log in:
   ```bash
   cd worker
   npm install
   npx wrangler login
   ```
3. Set your encrypted API secrets on Cloudflare (never committed to git):
   ```bash
   npx wrangler secret put SETLIST_FM_API_KEY
   npx wrangler secret put SPOTIFY_CLIENT_ID
   npx wrangler secret put SPOTIFY_CLIENT_SECRET
   npx wrangler secret put SESSION_SECRET
   ```
   *(Generate `SESSION_SECRET` with `openssl rand -hex 32`.)*
4. Deploy the Worker and note its URL (e.g. `https://northern-gig-radar-api.<your-subdomain>.workers.dev`):
   ```bash
   npm run deploy
   ```

## 2. Configure Spotify Redirect URI

In your [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), add this exact Redirect URI to your app settings:
- `https://northern-gig-radar-api.<your-subdomain>.workers.dev/auth/spotify/callback`

## 3. Deploy Frontend to GitHub Pages

1. Push this repository to GitHub.
2. In your GitHub repository **Settings → Pages**, set **Source** to **GitHub Actions**.
3. In **Settings → Secrets and variables → Actions → Variables**, add a new repository variable:
   - Name: `VITE_API_BASE_URL`
   - Value: `https://northern-gig-radar-api.<your-subdomain>.workers.dev` (no trailing slash)
4. Push to `main` (or trigger **Deploy to GitHub Pages** manually under the **Actions** tab).
