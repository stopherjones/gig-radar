# Gig Radar

A web app that lists upcoming gigs across the North of England and ranks them against your music taste. Gigs come from several venue and ticketing sources. Spotify and Setlist.fm data can be used to personalise the ranking.

## Features

- Upcoming gig listings for Leeds, Manchester, Sheffield, York, and Pocklington.
- Listings from the Gigstamp feed, plus scheduled scraping of venues that Gigstamp doesn't cover (see [External venue listings](#external-venue-listings)).
- Filters for city and sources, with city choices saved in the browser.
- Optional Spotify sign-in to match gigs against your followed and top artists.
- Optional Setlist.fm history to match gigs against artists you've already seen and venues you've visited.

## Architecture

The app has two parts, and both are needed in production.

| Part | Where it runs | Purpose |
| --- | --- | --- |
| Frontend (React, Vite, Tailwind) | GitHub Pages | The UI. Built to `dist/` by `.github/workflows/deploy.yml`. |
| API (Cloudflare Worker) | Cloudflare | Proxies Spotify and Setlist.fm, holds all API secrets, and serves gig listings. Source in `worker/`. |

For local development, `server.ts` runs an Express server that serves the API and the Vite dev middleware on one port. It serves the same endpoints as the Worker:

- `GET /api/status`
- `GET /api/gigs` (add `?refresh=1` to bypass the cache)
- `GET /api/setlistfm/history`
- `GET /api/auth/spotify/url`
- `GET /auth/spotify/callback`
- `GET /api/spotify/profile`
- `POST /api/spotify/enrich`
- `POST /api/auth/spotify/logout`

The shared logic lives in `shared/` (`gigstampCore.ts`, `spotifyCore.ts`, `setlistfmCore.ts`) and is used by both the Express server and the Worker.

### Gig matching and filtering

Gigstamp listings are filtered to gig-type events. Comedy, theatre, pantomime, open mic, jam nights, cabaret, burlesque, drag shows, and tribute or cover acts are excluded. The external scraper applies the same rules.

## External venue listings

Some venues aren't in the Gigstamp feed. Their listings are scraped weekly into a static JSON file, which the browser loads and merges into the gig list. This avoids changing the Worker.

| Venue | Source | City |
| --- | --- | --- |
| The Crescent | https://www.gigantic.com/venue/york/the-crescent | York |
| Pocklington Arts Centre | https://pocklingtonartscentre.co.uk/music/ | Pocklington |

Pipeline:

1. `.github/workflows/scrape-external-gigs.yml` runs every Monday at 06:17 UTC, and can be run manually from the Actions tab.
2. `scripts/scrape-external-gigs.mjs` fetches both pages and writes `public/data/external-gigs.json`.
3. If the file changed, the workflow commits it to `main` and re-runs the Pages deploy. Commits made with the default token don't trigger other workflows, so the redeploy is explicit.
4. `src/lib/externalGigs.ts` loads that file in the browser and merges it with the API response.

If a source fails, its previous gigs are kept and it is marked `stale`. A source with no data at all is marked `error`, and the app shows a warning for it.

Run the scraper locally with `npm run scrape:gigs`. It prints a count per source.

## Environment variables

Copy `.env.example` to `.env` for local development. Values for the Worker are set with `wrangler secret put`, never committed.

| Variable | Used by | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | Express server | Listed in `.env.example`. |
| `APP_URL` | Express server | Public URL of the hosted app. |
| `SETLIST_FM_API_KEY` | Express server | Setlist.fm REST API key. The Worker also accepts `SETLISTFM_API_KEY`. |
| `SPOTIFY_CLIENT_ID` | Express server, Worker | Spotify developer app client ID. Also set in `worker/wrangler.toml`. |
| `SPOTIFY_CLIENT_SECRET` | Express server, Worker | Worker secret. |
| `SESSION_SECRET` | Worker | Generate with `openssl rand -hex 32`. |
| `VITE_API_BASE_URL` | Frontend build | Worker URL for GitHub Pages builds. Leave empty for the local Express server. |
| `VITE_BASE_PATH` | Frontend build | Optional base path. Defaults to `./`. |
| `ALLOWED_ORIGINS` | Worker | Comma-separated frontend origins, set in `worker/wrangler.toml`. |

## Local development

```bash
npm install
cp .env.example .env   # fill in the values you need
npm run dev            # Express server + Vite on one port
```

Other scripts:

- `npm run build`: production build to `dist/`.
- `npm run lint`: TypeScript check (`tsc --noEmit`).
- `npm run scrape:gigs`: run the external venue scraper.
- `npm run clean`: remove `dist/` and `server.js`.

## Deployment

The full steps are in [`worker/README.md`](worker/README.md). In summary:

1. **Worker:** from `worker/`, run `npx wrangler login`, set the secrets with `npx wrangler secret put <NAME>` (`SETLISTFM_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SESSION_SECRET`), then `npm run deploy`. The Worker is `gig-radar-api`, at `https://gig-radar-api.chrisjones59.workers.dev`.
2. **Spotify:** add `https://gig-radar-api.chrisjones59.workers.dev/auth/spotify/callback` as a Redirect URI in the Spotify Developer Dashboard.
3. **Pages:** in **Settings → Pages**, set the source to **GitHub Actions**. Pushes to `main` deploy automatically. To change the API URL, set the repository variable `VITE_API_BASE_URL`.
4. **CORS:** redeploy the Worker after changing `ALLOWED_ORIGINS` so it accepts requests from the Pages origin, `https://stopherjones.github.io`.

## Project structure

```
server.ts                  Express server for local development
src/                       React frontend
  App.tsx                  Main app: gig loading, filters, matching
  components/              GigList, GigRow, FilterBar, SourcesBar, TopBar
  lib/api.ts               API client
  lib/externalGigs.ts      Loads and merges external venue listings
  lib/matching.ts          Gig-to-taste scoring
  types/gig.ts             Shared types and city list
shared/                    Logic shared by Express and the Worker
  gigstampCore.ts          Gigstamp listing logic and exclusions
  spotifyCore.ts           Spotify auth and profile logic
  setlistfmCore.ts         Setlist.fm history logic
server/                    Express route handlers
worker/                    Cloudflare Worker API (wrangler.toml, src/)
scripts/
  scrape-external-gigs.mjs Weekly venue scraper
public/data/
  external-gigs.json       Scraped venue listings (generated)
.github/workflows/
  deploy.yml               Build and deploy to GitHub Pages
  scrape-external-gigs.yml Weekly scrape and redeploy
```

## Known limitations

- Saved city filters are stored in the browser. Visitors who saved their cities before York and Pocklington were added won't see those cities until they enable them in the filter bar.
- The Pocklington scraper reads only the first page of `/music/`. If that page paginates, the scraper needs a pagination step.
- The external scrapers depend on the markup of each site. If a site changes its layout, its source drops to `error` or `stale` until the parser is updated. Each run logs the count per source.
- Gigantic ticket links are used as the booking link for The Crescent, so the booking source is shown as Gigantic.
