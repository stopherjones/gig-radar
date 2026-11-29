#!/usr/bin/env node
/**
 * Scrapes gig listings from venues that are not covered by Gigstamp:
 *   - The Crescent, York        (WordPress + The Events Calendar)
 *   - Pocklington Arts Centre   (WordPress + Elementor)
 *
 * Writes public/data/external-gigs.json, which the frontend fetches as a
 * static file and merges into the main gig list.
 *
 * Run locally:  npm run scrape:gigs
 *
 * If a source fails, its previous gigs are kept and the source is marked
 * "stale", so one broken site never wipes the listings.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, '../public/data/external-gigs.json');
// Browser-like headers. Some venue sites return 403 to unknown bot user agents.
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TIMEOUT_MS = 15000;
const MAX_SUMMARY = 300;

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

// Mirrors the non-gig exclusions in shared/gigstampCore.ts.
const EXCLUDE_PATTERN =
  /\b(comedy|comedian|stand-?up|theatre|theater|pantomime|panto|open[\s-]?mic|jam\s+(session|night)|tribute|covers?\s+band|cabaret|burlesque|drag\s+show)\b/i;

const DATE_RE_POCKLINGTON =
  /(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})[.:](\d{2})\s*(am|pm)/gi;

const SOURCES = [
  {
    key: 'crescent',
    name: 'The Crescent',
    city: 'york',
    venueName: 'The Crescent',
    venueSlug: 'the-crescent',
    bookingSource: 'The Crescent',
    listingUrl: 'https://thecrescentyork.com/events/categories/gigs/',
    scrape: scrapeCrescent,
  },
  {
    key: 'pocklington',
    name: 'Pocklington Arts Centre',
    city: 'pocklington',
    venueName: 'Pocklington Arts Centre',
    venueSlug: 'pocklington-arts-centre',
    bookingSource: 'Pocklington Arts Centre',
    listingUrl: 'https://pocklingtonartscentre.co.uk/music/',
    scrape: scrapePocklington,
  },
];

// ---------- date & text helpers ----------

function londonToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekdayOf(iso) {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}

/**
 * Listings often omit the year. Choose the first matching date on or after
 * (today - 7 days), so an event from earlier this week still resolves to the
 * current year. If the listing gives a weekday, use it to disambiguate.
 * The caller drops anything that is now in the past.
 */
export function inferIsoDate(day, month, weekday, todayIso) {
  if (!month) return null;
  const floor = addDays(todayIso, -7);
  const year = Number(todayIso.slice(0, 4));
  for (const y of [year, year + 1]) {
    const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (iso < floor) continue;
    if (weekday != null && weekdayOf(iso) !== weekday) continue;
    return iso;
  }
  return null;
}

export function toTime24(hour, minute, meridiem) {
  let h = Number(hour) % 12;
  if (String(meridiem).toLowerCase() === 'pm') h += 12;
  return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

const ENTITY_MAP = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ',
  ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…',
};

export function decodeEntities(str = '') {
  return str
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITY_MAP[name.toLowerCase()] ?? m);
}

export function stripHtml(html = '') {
  return decodeEntities(
    html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(text, max) {
  if (!text) return null;
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function cleanTitle(raw) {
  return decodeEntities(raw)
    .replace(/\s*[–-]\s*\*?SOLD\s*OUT\*?/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
  return m ? decodeEntities(m[1]) : null;
}

function slugify(s) {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function splitArtists(act) {
  const parts = act
    .split(/\s+\+\s+|\s+\/\s+|\s+with\s+|\s+feat\.?\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 1);
  return parts.length ? parts : [act];
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-GB,en;q=0.9',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url));
}

// ---------- The Crescent (The Events Calendar, list view, paginated) ----------

const DATE_RE_CRESCENT = /(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s*@\s*(\d{1,2}):(\d{2})\s*(am|pm)/gi;
const CRESCENT_MAX_PAGES = 20;

async function scrapeCrescent(src, todayIso) {
  const found = new Map();
  let url = src.listingUrl;
  for (let page = 1; url && page <= CRESCENT_MAX_PAGES; page++) {
    let html;
    try {
      html = await fetchText(url);
    } catch (err) {
      // Page 1 must work. A later page failing usually just means we are past the last page.
      if (page === 1) throw err;
      break;
    }
    const cards = parseCrescentHtml(html, todayIso);
    const before = found.size;
    for (const c of cards) if (!found.has(c.url)) found.set(c.url, c);
    console.log(`[crescent] page ${page}: ${cards.length} cards, ${found.size - before} new`);
    if (found.size === before) break;
    url = findNextPageUrl(html, src.listingUrl, page + 1);
  }
  return [...found.values()];
}

/** Uses the rel="next" / "next" class link if present, otherwise The Events Calendar's /page/N/ pattern. */
export function findNextPageUrl(html, listingUrl, nextPage) {
  for (const tag of html.matchAll(/<a\s[^>]*>/gi)) {
    const href = attr(tag[0], 'href');
    const rel = attr(tag[0], 'rel') || '';
    const cls = attr(tag[0], 'class') || '';
    if (href && (/\bnext\b/i.test(rel) || /\bnext\b/i.test(cls))) {
      return new URL(href, listingUrl).href;
    }
  }
  return new URL(`page/${nextPage}/`, listingUrl).href;
}

/**
 * Each event is a heading link to /events/<slug>/. The start date sits in a
 * <time datetime="YYYY-MM-DD"> just before it (ISO, so no year inference is needed),
 * with the start time in the text after it. The category tag ("Gigs") is read
 * from the card when present.
 */
export function parseCrescentHtml(html, todayIso) {
  const headingRe = /<h[1-6][^>]*>\s*<a[^>]*href="(https:\/\/thecrescentyork\.com\/events\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const headings = [...html.matchAll(headingRe)];
  const cards = [];
  const seen = new Set();

  headings.forEach((m, i) => {
    const url = decodeEntities(m[1]);
    if (seen.has(url)) return;
    seen.add(url);

    const from = Math.max(0, m.index - 1500);
    const before = html.slice(from, m.index);
    const dt = [...before.matchAll(/datetime="(\d{4}-\d{2}-\d{2})/gi)].at(-1);

    let date = null;
    let startTime = null;
    if (dt) {
      date = dt[1];
      const after = html.slice(from + dt.index, from + dt.index + 400);
      const t = after.match(/(\d{1,2}):(\d{2})\s*(am|pm)/i);
      if (t) startTime = toTime24(t[1], t[2], t[3]);
    } else {
      const d = [...before.matchAll(DATE_RE_CRESCENT)].at(-1);
      if (d) {
        date = inferIsoDate(Number(d[1]), MONTHS[d[2].slice(0, 3).toLowerCase()], null, todayIso);
        startTime = toTime24(d[3], d[4], d[5]);
      }
    }
    if (!date || date < todayIso) return;

    const cardEnd = headings[i + 1]?.index ?? m.index + 2500;
    const card = html.slice(m.index, cardEnd);
    const categories = /rel="tag"[^>]*>\s*Gigs\s*</i.test(card) ? ['Gigs'] : [];

    cards.push({
      title: cleanTitle(stripHtml(m[2])),
      url,
      date,
      startTime,
      price: null,
      summary: null,
      bookingUrl: null,
      categories,
    });
  });
  return cards;
}

// ---------- Pocklington Arts Centre (Elementor cards) ----------

async function scrapePocklington(src, todayIso) {
  // Note: the page may paginate. Only the first page is read for now.
  return parsePocklingtonHtml(await fetchText(src.listingUrl), todayIso);
}

export function parsePocklingtonHtml(html, todayIso) {
  const found = new Map();
  // Each card has a "Read More <title>" link to /events/<slug>/ and a
  // "Book" link to ticketsolve. Date text ("Wed 2 Dec 8.00pm") is just before.
  for (const tag of html.matchAll(/<a\s[^>]*>/gi)) {
    const href = attr(tag[0], 'href');
    const title = attr(tag[0], 'title');
    if (!href || !title || !/^Read More /i.test(title)) continue;
    if (!/pocklingtonartscentre\.co\.uk\/events\//i.test(href)) continue;
    const url = href.split('#')[0];
    if (found.has(url)) continue;

    const before = html.slice(Math.max(0, tag.index - 1500), tag.index);
    const d = [...before.matchAll(DATE_RE_POCKLINGTON)].at(-1);
    if (!d) continue;
    const date = inferIsoDate(
      Number(d[2]),
      MONTHS[d[3].slice(0, 3).toLowerCase()],
      WEEKDAYS[d[1].slice(0, 3).toLowerCase()],
      todayIso,
    );
    if (!date) continue;

    const after = html.slice(tag.index, tag.index + 1500);
    const book = after.match(/href="(https?:\/\/[^"]*ticketsolve\.com[^"]*)"/i);

    found.set(url, {
      title: cleanTitle(title.replace(/^Read More\s+/i, '')),
      url,
      date,
      startTime: toTime24(d[4], d[5], d[6]),
      price: null,
      summary: null,
      bookingUrl: book ? decodeEntities(book[1]) : null,
      categories: [],
    });
  }
  return [...found.values()];
}

// ---------- normalise & write ----------

function toGig(src, ev) {
  const urlSlug = ev.url.replace(/\/+$/, '').split('/').pop() || slugify(ev.title);
  return {
    id: `ext-${src.key}-${urlSlug}`,
    slug: urlSlug,
    act: ev.title,
    artists: splitArtists(ev.title),
    support: null,
    category: 'original',
    scale: 'grassroots',
    city: src.city,
    venueName: src.venueName,
    venueSlug: src.venueSlug,
    date: ev.date,
    startTime: ev.startTime,
    price: ev.price,
    genres: ['Live Music'],
    summary: ev.summary,
    gigstampUrl: ev.url, // event page; field name kept so the UI works unchanged
    bookingUrl: ev.bookingUrl,
    bookingSource: ev.bookingUrl ? src.bookingSource : null,
    source: src.key,
  };
}

function isUsable(ev, todayIso) {
  if (!ev.title || !ev.url || !ev.date) return false;
  if (ev.date < todayIso) return false;
  if (EXCLUDE_PATTERN.test(ev.title)) return false;
  if ((ev.categories ?? []).some((c) => EXCLUDE_PATTERN.test(c))) return false;
  return true;
}

function dedupeByUrl(list) {
  const map = new Map();
  for (const ev of list) if (ev.url && !map.has(ev.url)) map.set(ev.url, ev);
  return [...map.values()];
}

async function readPrevious() {
  try {
    return JSON.parse(await fs.readFile(OUT_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export async function main() {
  const todayIso = londonToday();
  const previous = await readPrevious();
  const sources = [];
  const gigs = [];
  let failedWithNoData = 0;

  for (const src of SOURCES) {
    try {
      const raw = await src.scrape(src, todayIso);
      const usable = dedupeByUrl(raw).filter((ev) => isUsable(ev, todayIso));
      if (usable.length === 0) throw new Error('no gig listings parsed');
      const list = usable.map((ev) => toGig(src, ev));
      gigs.push(...list);
      sources.push({ key: src.key, name: src.name, url: src.listingUrl, status: 'ok', count: list.length, fetchedAt: new Date().toISOString() });
      console.log(`[${src.key}] ${list.length} gigs`);
    } catch (err) {
      console.error(`[${src.key}] failed: ${err.message}`);
      const kept = (previous?.gigs ?? []).filter((g) => g.source === src.key && g.date >= todayIso);
      gigs.push(...kept);
      if (kept.length === 0) failedWithNoData++;
      sources.push({
        key: src.key,
        name: src.name,
        url: src.listingUrl,
        status: kept.length ? 'stale' : 'error',
        count: kept.length,
        error: err.message,
      });
    }
  }

  if (failedWithNoData === SOURCES.length) {
    console.error('Every source failed and there is no previous data. Not writing output.');
    process.exitCode = 1;
    return;
  }

  gigs.sort(
    (a, b) => a.date.localeCompare(b.date) || (a.startTime || '23:59').localeCompare(b.startTime || '23:59'),
  );

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(
    OUT_FILE,
    JSON.stringify({ generatedAt: new Date().toISOString(), sources, gigs }, null, 2) + '\n',
  );
  console.log(`Wrote ${gigs.length} gigs to ${path.relative(process.cwd(), OUT_FILE)}`);
}

// Only run when executed directly (lets the parsers be imported for tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
