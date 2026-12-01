export type CitySlug = 'leeds' | 'manchester' | 'sheffield' | 'york' | 'pocklington';

export const CITIES: Array<{ slug: CitySlug; label: string }> = [
  { slug: 'leeds', label: 'Leeds' },
  { slug: 'manchester', label: 'Manchester' },
  { slug: 'sheffield', label: 'Sheffield' },
  { slug: 'york', label: 'York' },
  { slug: 'pocklington', label: 'Pocklington' },
];

export interface NormalizedGig {
  id: string;
  slug: string;
  act: string;
  artists: string[];
  support: string | null;
  category: string;
  scale: string;
  city: CitySlug;
  venueName: string;
  venueSlug: string;
  date: string; // YYYY-MM-DD
  startTime: string | null;
  price: string | null;
  genres: string[];
  summary: string | null;
  gigstampUrl: string;
  bookingUrl: string | null;
  bookingSource: string | null;
  updatedAt?: string | null;
}

export interface GigsApiResponse {
  gigs: NormalizedGig[];
  cityCounts: Record<CitySlug, number>;
  excludedCount: number;
  warnings: string[];
  fetchedAt: string;
}

export interface SeenArtistRecord {
  name: string;
  normalized: string;
  count: number;
  lastSeenDate: string;
}

export interface VisitedVenueRecord {
  name: string;
  normalized: string;
  city: string;
  count: number;
  lastVisitedDate: string;
}

export interface SetlistHistoryResponse {
  username: string;
  totalAttended: number;
  fetchedSetlists: number;
  seenArtists: Record<string, SeenArtistRecord>;
  visitedVenues: Record<string, VisitedVenueRecord>;
}

export type SpotifyArtistSource =
  | 'top_short'
  | 'top_medium'
  | 'top_long'
  | 'followed'
  | 'saved'
  | 'recent';

export interface SpotifyLikedArtist {
  id: string;
  name: string;
  normalized: string;
  genres: string[];
  popularity: number;
  sources: SpotifyArtistSource[];
  weight: number;
}

export interface SpotifyProfileResponse {
  user: {
    id: string;
    displayName: string;
    product?: string;
    imageUrl: string | null;
  };
  artists: Record<string, SpotifyLikedArtist>;
  topGenres: Array<{ genre: string; weight: number }>;
  stats: {
    artistCount: number;
    topGenreCount: number;
  };
}

export interface AppStatusResponse {
  hasSetlistKey: boolean;
  hasSpotifyConfig: boolean;
}

export type MatchTier = 'direct_artist' | 'genre_match' | 'unmatched';

export interface ScoredGig extends NormalizedGig {
  matchTier: MatchTier;
  matchScore: number;
  matchReasons: string[];
  matchedGenres: string[];
  spotifyArtistMatch: SpotifyLikedArtist | null;
  seenArtist: SeenArtistRecord | null;
  visitedVenue: VisitedVenueRecord | null;
  displayGenres: string[];
}
