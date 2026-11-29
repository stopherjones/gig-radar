import type {
  SeenArtistRecord,
  SetlistHistoryResponse,
  VisitedVenueRecord,
} from '../src/types/gig.ts';

interface RawSetlistItem {
  id?: string;
  eventDate?: string; // dd-MM-yyyy
  artist?: {
    mbid?: string;
    name?: string;
  };
  venue?: {
    id?: string;
    name?: string;
    city?: {
      name?: string;
      country?: {
        code?: string;
      };
    };
  };
}

interface RawSetlistPage {
  total?: number;
  page?: number;
  itemsPerPage?: number;
  setlist?: RawSetlistItem[];
}

export function normalizeEntityName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeVenueName(value: string, city?: string): string {
  let cleaned = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^the\s+/i, '');

  if (city) {
    const cityEscaped = city.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cityEscaped) {
      cleaned = cleaned.replace(new RegExp(`\\b${cityEscaped}\\b`, 'g'), ' ');
    }
  }

  return cleaned
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSetlistDate(eventDate?: string): string {
  if (!eventDate) return '';
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(eventDate.trim());
  if (!match) return eventDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class SetlistFmError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function fetchSetlistFmHistory(
  rawUsername: string,
  rawApiKey: string | undefined,
  maxPages = 5,
): Promise<SetlistHistoryResponse> {
  const apiKey = rawApiKey?.trim();
  if (!apiKey) {
    throw new SetlistFmError(
      'SETLIST_FM_API_KEY is not configured in server secrets.',
      503,
      'MISSING_API_KEY',
    );
  }

  const username = rawUsername.trim();
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(username)) {
    throw new SetlistFmError(
      'Please enter a valid Setlist.fm username (letters, numbers, dots, underscores, or hyphens).',
      400,
      'INVALID_USERNAME',
    );
  }

  const seenArtists: Record<string, SeenArtistRecord> = {};
  const visitedVenues: Record<string, VisitedVenueRecord> = {};
  let totalAttended = 0;
  let fetchedSetlists = 0;

  for (let page = 1; page <= maxPages; page++) {
    if (page > 1) {
      await delay(550);
    }

    const url = `https://api.setlist.fm/rest/1.0/user/${encodeURIComponent(username)}/attended?p=${page}`;
    const response = await fetch(url, {
      headers: {
        'x-api-key': apiKey,
        Accept: 'application/json',
        'User-Agent': 'NorthernGigRadar/1.0',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (response.status === 404) {
      if (page === 1) {
        throw new SetlistFmError(
          `No public Setlist.fm user or attended shows found for "${username}".`,
          404,
          'USER_NOT_FOUND',
        );
      }
      break;
    }

    if (response.status === 401 || response.status === 403) {
      throw new SetlistFmError(
        'Setlist.fm rejected the configured SETLIST_FM_API_KEY.',
        502,
        'INVALID_API_KEY',
      );
    }

    if (response.status === 429) {
      if (fetchedSetlists > 0) break;
      throw new SetlistFmError(
        'Setlist.fm rate limit reached. Please try again in a few seconds.',
        429,
        'RATE_LIMITED',
      );
    }

    if (!response.ok) {
      throw new SetlistFmError(
        `Setlist.fm returned an unexpected error (HTTP ${response.status}).`,
        502,
        'UPSTREAM_ERROR',
      );
    }

    const data = (await response.json()) as RawSetlistPage;
    if (page === 1) {
      totalAttended = data.total ?? 0;
    }

    const items = Array.isArray(data.setlist) ? data.setlist : [];
    if (items.length === 0) break;

    for (const item of items) {
      fetchedSetlists += 1;
      const isoDate = parseSetlistDate(item.eventDate);

      if (item.artist?.name) {
        const normArtist = normalizeEntityName(item.artist.name);
        if (normArtist) {
          const existing = seenArtists[normArtist];
          if (!existing) {
            seenArtists[normArtist] = {
              name: item.artist.name,
              normalized: normArtist,
              count: 1,
              lastSeenDate: isoDate,
            };
          } else {
            existing.count += 1;
            if (isoDate > existing.lastSeenDate) {
              existing.lastSeenDate = isoDate;
            }
          }
        }
      }

      if (item.venue?.name) {
        const venueCity = item.venue.city?.name || '';
        const normVenue = normalizeVenueName(item.venue.name, venueCity);
        if (normVenue) {
          const existingVenue = visitedVenues[normVenue];
          if (!existingVenue) {
            visitedVenues[normVenue] = {
              name: item.venue.name,
              normalized: normVenue,
              city: venueCity,
              count: 1,
              lastVisitedDate: isoDate,
            };
          } else {
            existingVenue.count += 1;
            if (isoDate > existingVenue.lastVisitedDate) {
              existingVenue.lastVisitedDate = isoDate;
            }
          }
        }
      }
    }

    const itemsPerPage = data.itemsPerPage || 20;
    if (page * itemsPerPage >= totalAttended) {
      break;
    }
  }

  return {
    username,
    totalAttended,
    fetchedSetlists,
    seenArtists,
    visitedVenues,
  };
}
