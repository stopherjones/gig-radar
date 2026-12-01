import type { CitySlug, GigsApiResponse, NormalizedGig } from '../src/types/gig.ts';

const TARGET_CITIES: CitySlug[] = ['leeds', 'manchester', 'sheffield'];
const CACHE_TTL_MS = 10 * 60 * 1000;

let cachedResponse: { data: GigsApiResponse; expiresAt: number } | null = null;

interface RawGigstampVenue {
  slug?: string;
  name?: string;
  town?: string | null;
  locality?: string | null;
}

interface RawGigstampGig {
  id?: string;
  slug?: string;
  url?: string;
  act?: string;
  support?: string | null;
  category?: string;
  eventStatus?: string;
  scale?: string;
  citySlug?: string;
  venue?: RawGigstampVenue;
  date?: string;
  startTime?: string | null;
  price?: string | null;
  booking?: {
    url?: string | null;
    source?: string | null;
  } | null;
  summary?: string | null;
  updatedAt?: string | null;
}

const EXCLUDED_CATEGORIES = new Set([
  'comedy',
  'theatre',
  'theater',
  'covers',
  'cover',
  'tribute',
  'tributes',
  'openmic',
  'open-mic',
  'jamsession',
  'jam-session',
  'jamnight',
  'jam-night',
  'classical',
]);

const COMEDY_PATTERN =
  /\b(comedy|comedian|stand-?up|standup|improv|comedy\s+club|comedy\s+night|laughter)\b/i;

const THEATRE_PATTERN =
  /\b(theatre|theater|pantomime|musical\s+theatre|stage\s+play|cabaret|burlesque|drag\s+show|variety\s+show)\b/i;

const OPEN_MIC_JAM_PATTERN = /\b(open[\s-]?mic|jam\s+(session|night))\b/i;

const TRIBUTE_COVER_PATTERN =
  /\b(tribute\s+(act|band|show|night|to)|covers?\s+(band|night|party|duo|trio)|performing\s+the\s+(music|hits|songs)\s+of|celebrating\s+the\s+music\s+of|ultimate\s+tribute)\b/i;

const GENRE_KEYWORDS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Post-Punk', pattern: /\bpost[- ]?punk\b/i },
  { label: 'Punk', pattern: /\bpunk\b/i },
  { label: 'Indie Rock', pattern: /\bindie\s*rock\b/i },
  { label: 'Indie', pattern: /\bindie\b/i },
  { label: 'Alt-Rock', pattern: /\balt(?:ernative)?[- ]?rock\b/i },
  { label: 'Shoegaze', pattern: /\bshoegaze\b/i },
  { label: 'Hardcore', pattern: /\bhardcore\b/i },
  { label: 'Metal', pattern: /\b(heavy\s*metal|death\s*metal|black\s*metal|doom\s*metal|metalcore|metal)\b/i },
  { label: 'Math Rock', pattern: /\bmath[- ]?rock\b/i },
  { label: 'Emo', pattern: /\bemo\b/i },
  { label: 'Psych', pattern: /\bpsych(?:edelic)?\b/i },
  { label: 'Electronic', pattern: /\belectronic(?:a)?\b/i },
  { label: 'Synth-Pop', pattern: /\bsynth[- ]?pop\b/i },
  { label: 'Techno', pattern: /\btechno\b/i },
  { label: 'House', pattern: /\bhouse\s+music\b/i },
  { label: 'Drum & Bass', pattern: /\b(drum\s*(?:&|and|n)\s*bass|dnb)\b/i },
  { label: 'Jazz', pattern: /\bjazz\b/i },
  { label: 'Blues', pattern: /\bblues\b/i },
  { label: 'Soul', pattern: /\b(neo[- ]?soul|soul)\b/i },
  { label: 'Funk', pattern: /\bfunk\b/i },
  { label: 'Folk', pattern: /\bfolk\b/i },
  { label: 'Acoustic', pattern: /\bacoustic\b/i },
  { label: 'Americana', pattern: /\bamericana\b/i },
  { label: 'Country', pattern: /\bcountry\b/i },
  { label: 'Hip-Hop', pattern: /\b(hip[- ]?hop|rap)\b/i },
  { label: 'Ska', pattern: /\bska\b/i },
  { label: 'Reggae', pattern: /\breggae\b/i },
  { label: 'Experimental', pattern: /\bexperimental\b/i },
  { label: 'Rock', pattern: /\brock\b/i },
  { label: 'Pop', pattern: /\bpop\b/i },
];

const LOWERCASE_SMALL_WORDS = new Set(['of', 'the', 'and', 'in', 'at', 'on', 'by', 'for', 'to', 'a', 'an']);

function titleCase(input: string): string {
  const words = input.trim().split(/\s+/);
  return words
    .map((word, index) => {
      if (!word) return word;
      if (/^o2$/i.test(word)) return 'O2';
      if (word === '&' || word === '+') return word;
      const lower = word.toLowerCase();
      if (index > 0 && LOWERCASE_SMALL_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function sanitizeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function shouldExcludeGig(raw: RawGigstampGig): boolean {
  const category = (raw.category || '').trim().toLowerCase();
  if (EXCLUDED_CATEGORIES.has(category)) {
    return true;
  }
  if (raw.eventStatus && raw.eventStatus.toLowerCase() === 'cancelled') {
    return true;
  }

  const act = raw.act || '';
  const summary = raw.summary || '';
  const slug = raw.slug || '';
  const combined = `${act} ${summary}`;

  if (COMEDY_PATTERN.test(combined) || /\bcomedy\b/i.test(slug)) {
    return true;
  }
  if (THEATRE_PATTERN.test(combined) || /\b(theatre|theater|panto)\b/i.test(slug)) {
    return true;
  }
  if (OPEN_MIC_JAM_PATTERN.test(combined) || OPEN_MIC_JAM_PATTERN.test(slug)) {
    return true;
  }
  if (
    TRIBUTE_COVER_PATTERN.test(combined) ||
    /\btribute\b/i.test(act) ||
    /\bcovers?\s+band\b/i.test(act)
  ) {
    return true;
  }

  return false;
}

const GENERIC_ACT_TOKENS = new Set([
  'guests',
  'special guests',
  'plus guests',
  'more',
  'tba',
  'tbc',
  'support',
  'dj set',
  'residents',
]);

function extractArtists(act: string, support: string | null): string[] {
  const cleanedAct = act
    .replace(/\s*-\s*presented\s+by\s+.+$/i, '')
    .replace(/\s*\((?:matinee|14\+|16\+|18\+|uk\s*tour|album\s*launch|live)\)\s*/gi, ' ')
    .trim();

  const segments = [
    ...cleanedAct.split(/\s*\+\s*|\s*\/\s*|\s+with\s+|\s+feat\.?\s+/i),
    ...(support ? support.split(/\s*\+\s*|\s*,\s*|\s*\/\s*/i) : []),
  ];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawSeg of segments) {
    const candidate = rawSeg.replace(/\s+/g, ' ').trim();
    if (!candidate || candidate.length < 2) continue;
    const lower = candidate.toLowerCase();
    if (GENERIC_ACT_TOKENS.has(lower)) continue;
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(candidate);
    }
  }

  return result.length > 0 ? result : [act.trim()];
}

function inferGenres(raw: RawGigstampGig): string[] {
  const tags: string[] = [];
  const category = (raw.category || 'original').trim();

  if (category === 'classical') tags.push('Classical');
  else if (category === 'folkSession') tags.push('Folk');
  else if (category === 'jamSession') tags.push('Jam Session');
  else if (category === 'openMic') tags.push('Open Mic');

  const text = `${raw.act || ''} ${raw.summary || ''}`;
  for (const { label, pattern } of GENRE_KEYWORDS) {
    if (pattern.test(text) && !tags.includes(label)) {
      tags.push(label);
    }
    if (tags.length >= 3) break;
  }

  if (tags.length === 0) {
    if (raw.scale === 'grassroots') tags.push('Live / Grassroots');
    else if (raw.scale === 'major') tags.push('Live / Touring');
    else tags.push('Live Music');
  }

  return tags;
}

function normalizeGig(raw: RawGigstampGig, city: CitySlug): NormalizedGig | null {
  if (!raw.id || !raw.act || !raw.date) return null;

  const gigstampUrl = sanitizeHttpUrl(raw.url) || `https://www.gigstamp.co.uk/${city}`;
  const bookingUrl = sanitizeHttpUrl(raw.booking?.url);
  const rawVenueName = raw.venue?.name || 'Unknown Venue';

  return {
    id: raw.id,
    slug: raw.slug || raw.id,
    act: raw.act.trim(),
    artists: extractArtists(raw.act, raw.support || null),
    support: raw.support || null,
    category: raw.category || 'original',
    scale: raw.scale || 'grassroots',
    city,
    venueName: titleCase(rawVenueName),
    venueSlug: raw.venue?.slug || rawVenueName.toLowerCase().replace(/\s+/g, '-'),
    date: raw.date,
    startTime: raw.startTime || null,
    price: raw.price || null,
    genres: inferGenres(raw),
    summary: raw.summary ? raw.summary.trim() : null,
    gigstampUrl,
    bookingUrl,
    bookingSource: raw.booking?.source || null,
    updatedAt: raw.updatedAt || null,
  };
}

async function fetchCityGigs(city: CitySlug, todayIso: string): Promise<NormalizedGig[]> {
  const url = new URL(`https://www.gigstamp.co.uk/api/v1/cities/${city}/gigs`);
  url.searchParams.set('from', todayIso);
  url.searchParams.set('limit', '500');
  url.searchParams.set('covers', 'false');

  const response = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'NorthernGigRadar/1.0',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Gigstamp returned HTTP ${response.status} for ${city}`);
  }

  const payload = (await response.json()) as { gigs?: RawGigstampGig[] };
  const rawGigs = Array.isArray(payload.gigs) ? payload.gigs : [];

  const normalized: NormalizedGig[] = [];
  for (const raw of rawGigs) {
    if (shouldExcludeGig(raw)) continue;
    const item = normalizeGig(raw, city);
    if (item) normalized.push(item);
  }
  return normalized;
}

export async function getNorthernGigs(forceRefresh = false): Promise<GigsApiResponse> {
  if (!forceRefresh && cachedResponse && Date.now() < cachedResponse.expiresAt) {
    return cachedResponse.data;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const warnings: string[] = [];
  const cityCounts: Record<CitySlug, number> = {
    leeds: 0,
    manchester: 0,
    sheffield: 0,
    york: 0,
    pocklington: 0,
  };

  const results = await Promise.allSettled(
    TARGET_CITIES.map((city) => fetchCityGigs(city, todayIso)),
  );

  const allGigs: NormalizedGig[] = [];

  results.forEach((res, idx) => {
    const city = TARGET_CITIES[idx];
    if (res.status === 'fulfilled') {
      cityCounts[city] = res.value.length;
      allGigs.push(...res.value);
    } else {
      warnings.push(
        `Could not load ${city} listings (${res.reason?.message || 'network error'}).`,
      );
    }
  });

  allGigs.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    return (a.startTime || '23:59').localeCompare(b.startTime || '23:59');
  });

  const responseData: GigsApiResponse = {
    gigs: allGigs,
    cityCounts,
    excludedCount: 0,
    warnings,
    fetchedAt: new Date().toISOString(),
  };

  if (allGigs.length > 0) {
    cachedResponse = {
      data: responseData,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
  }

  return responseData;
}
