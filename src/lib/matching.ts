import type {
  NormalizedGig,
  ScoredGig,
  SeenArtistRecord,
  SetlistHistoryResponse,
  SpotifyLikedArtist,
  SpotifyProfileResponse,
  VisitedVenueRecord,
} from '../types/gig';

export function normalizeName(value: string): string {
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

export function normalizeVenue(value: string, city?: string): string {
  let cleaned = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^the\s+/i, '');

  if (city) {
    const cityToken = city.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cityToken) {
      cleaned = cleaned.replace(new RegExp(`\\b${cityToken}\\b`, 'g'), ' ');
    }
  }

  return cleaned
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatSourceLabel(source: SpotifyLikedArtist['sources'][number]): string {
  switch (source) {
    case 'top_short':
      return 'Recent Top Artist';
    case 'top_medium':
      return '6-Month Top Artist';
    case 'top_long':
      return 'All-Time Top Artist';
    case 'followed':
      return 'Followed on Spotify';
    case 'saved':
      return 'Saved Track Artist';
    case 'recent':
      return 'Recently Played';
  }
}

export function scoreGigs(
  gigs: NormalizedGig[],
  spotifyProfile: SpotifyProfileResponse | null,
  setlistHistory: SetlistHistoryResponse | null,
  enrichedGenresByArtist: Record<string, string[]>,
): ScoredGig[] {
  const spotifyGenreMap = new Map<string, number>();
  if (spotifyProfile) {
    for (const item of spotifyProfile.topGenres) {
      spotifyGenreMap.set(item.genre.toLowerCase(), item.weight);
    }
  }

  return gigs.map((gig) => {
    const normArtists = gig.artists.map((a) => normalizeName(a)).filter(Boolean);

    // 1. Merge Gigstamp inferred genres + any Spotify Search enriched genres
    const mergedGenres: string[] = [];
    for (const normA of normArtists) {
      const enriched = enrichedGenresByArtist[normA];
      if (enriched) {
        for (const g of enriched) {
          if (!mergedGenres.some((m) => m.toLowerCase() === g.toLowerCase())) {
            mergedGenres.push(g);
          }
        }
      }
    }
    for (const g of gig.genres) {
      if (!mergedGenres.some((m) => m.toLowerCase() === g.toLowerCase())) {
        mergedGenres.push(g);
      }
    }

    // 2. Check Spotify direct artist match
    let bestSpotifyArtist: SpotifyLikedArtist | null = null;
    if (spotifyProfile) {
      for (const normA of normArtists) {
        const hit = spotifyProfile.artists[normA];
        if (hit && (!bestSpotifyArtist || hit.weight > bestSpotifyArtist.weight)) {
          bestSpotifyArtist = hit;
        }
      }
    }

    if (bestSpotifyArtist) {
      for (const g of bestSpotifyArtist.genres) {
        if (!mergedGenres.some((m) => m.toLowerCase() === g.toLowerCase())) {
          mergedGenres.unshift(g);
        }
      }
    }

    // 3. Check Spotify genre overlap
    const matchedGenres: string[] = [];
    let genreOverlapScore = 0;

    if (spotifyProfile && !bestSpotifyArtist) {
      for (const g of mergedGenres) {
        const lower = g.toLowerCase();
        // Exact genre hit or substring token overlap (e.g. "uk post-punk" <-> "post-punk")
        let bestWeight = spotifyGenreMap.get(lower) || 0;
        if (!bestWeight) {
          for (const [spGenre, weight] of spotifyGenreMap.entries()) {
            if (
              (spGenre.includes(lower) || lower.includes(spGenre)) &&
              lower.length >= 4 &&
              !lower.startsWith('live /')
            ) {
              bestWeight = Math.max(bestWeight, Math.round(weight * 0.7));
            }
          }
        }
        if (bestWeight > 0) {
          matchedGenres.push(g);
          genreOverlapScore += Math.min(40, Math.round(bestWeight / 5));
        }
      }
    }

    // 4. Check Setlist.fm artist seen & venue visited
    let seenArtist: SeenArtistRecord | null = null;
    if (setlistHistory) {
      for (const normA of normArtists) {
        const hit = setlistHistory.seenArtists[normA];
        if (hit && (!seenArtist || hit.count > seenArtist.count)) {
          seenArtist = hit;
        }
      }
    }

    let visitedVenue: VisitedVenueRecord | null = null;
    if (setlistHistory) {
      const normVenueWithCity = normalizeVenue(gig.venueName, gig.city);
      const normVenueRaw = normalizeVenue(gig.venueName);
      visitedVenue =
        setlistHistory.visitedVenues[normVenueWithCity] ||
        setlistHistory.visitedVenues[normVenueRaw] ||
        null;
    }

    // 5. Compute final matchTier, matchScore, and readable reasons
    const matchReasons: string[] = [];
    let matchTier: ScoredGig['matchTier'] = 'unmatched';
    let matchScore = 0;

    if (bestSpotifyArtist) {
      matchTier = 'direct_artist';
      matchScore = 100 + bestSpotifyArtist.weight;
      matchReasons.push(
        ...bestSpotifyArtist.sources.slice(0, 2).map(formatSourceLabel),
      );
    } else if (matchedGenres.length > 0) {
      matchTier = 'genre_match';
      matchScore = 40 + genreOverlapScore;
      matchReasons.push(`Genre match: ${matchedGenres.slice(0, 2).join(', ')}`);
    }

    if (seenArtist) {
      matchReasons.push(`Seen ${seenArtist.count}x on Setlist.fm`);
      if (matchTier !== 'unmatched') {
        matchScore += 10;
      }
    }

    if (visitedVenue) {
      matchReasons.push(`Visited venue (${visitedVenue.count}x)`);
      if (matchTier !== 'unmatched') {
        matchScore += 5;
      }
    }

    return {
      ...gig,
      matchTier,
      matchScore,
      matchReasons,
      matchedGenres,
      spotifyArtistMatch: bestSpotifyArtist,
      seenArtist,
      visitedVenue,
      displayGenres: mergedGenres.slice(0, 3),
    };
  });
}

export function formatShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(parsed);
}
