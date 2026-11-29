# External gig listings: The Crescent (York) and Pocklington Arts Centre

Everything here drops into the repo at the same paths. Files marked NEW are added; files marked CHANGED replace the originals (or see the notes).

## Files

NEW
- scripts/scrape-external-gigs.mjs: scraper. Writes public/data/external-gigs.json.
- .github/workflows/scrape-external-gigs.yml: weekly cron (Mondays 06:17 UTC), commits the JSON and redeploys Pages.
- src/lib/externalGigs.ts: loads the JSON in the browser and merges it into the gig list.
- public/data/external-gigs.json: empty seed so the app never 404s before the first run.

CHANGED
- src/types/gig.ts: adds the York and Pocklington cities.
- src/components/GigRow.tsx: city labels for the two new cities.
- shared/gigstampCore.ts: city count keys for the two new cities.
- src/App.tsx: merges external gigs in fetchGigs, and makes both cities active by default.
- package.json: adds the scrape:gigs script.

## Setup

1. Copy the files into the repo and commit.
2. Run the scraper once locally and check the counts before relying on the cron:
   npm run scrape:gigs
   It prints a count per source. If a source reports 0 or an error, see Troubleshooting.
3. Push to main. In GitHub, open Actions, select "Scrape external gig listings", and run it with "Run workflow" to confirm it commits and redeploys.

## How it works

- The Crescent: reads the /events/categories/gigs/ list view on thecrescentyork.com and follows every page (rel="next", or /page/N/ as a fallback) until no new events appear. Dates come from the <time datetime> attribute.
- Pocklington: parses the /music/ listing cards. Their dates have no year, so the year is inferred from the weekday shown (e.g. "Wed 2 Dec"), which keeps the result correct across New Year.
- Comedy, theatre, open mic, jams, and tribute/cover acts are excluded, the same as the Gigstamp feed. Tribute acts such as Just Radiohead are therefore hidden; remove "tribute" from EXCLUDE_PATTERN if you want them.
- If a source fails, its previous gigs are kept and it is flagged "stale". The app shows a warning only when a source has no data at all.
- Events are stored in the existing NormalizedGig shape, so scoring and filters work unchanged. External events use genre "Live Music" until Spotify enrichment picks up their artists.

## Notes and troubleshooting

- Saved city filters: users who already saved their active cities (localStorage) will not see York or Pocklington until they tick them in the filter bar. New visitors get them by default.
- Pocklington pagination: only the first page of /music/ is read. If the page paginates, the scraper needs a page-following step, which I can add once I see the page's pagination markup.
- If The Crescent returns fewer events than expected, the Gigantic markup may have changed. Compare the event cards against parseGiganticHtml. The class names it depends on are g-event-link, g-event-list-preheader, el-artist-link, and g-event-list-time.
- If Pocklington returns 0 events, the card markup has probably changed. Run the scraper, then compare the card HTML against parsePocklingtonHtml.
- Field name: the event link is stored in gigstampUrl so the existing UI works unchanged. Renaming it would touch every component.
