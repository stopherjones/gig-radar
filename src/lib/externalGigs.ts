import type { CitySlug, GigsApiResponse, NormalizedGig } from '../types/gig';

// Written weekly by scripts/scrape-external-gigs.mjs (see .github/workflows/scrape-external-gigs.yml)
export interface ExternalGigSource {
  key: string;
  name: string;
  url: string;
  status: 'ok' | 'stale' | 'error';
  count: number;
  error?: string;
}

export interface ExternalGigsFile {
  generatedAt: string | null;
  sources: ExternalGigSource[];
  gigs: NormalizedGig[];
}

export async function loadExternalGigs(): Promise<ExternalGigsFile | null> {
  try {
    const resp = await fetch(`${import.meta.env.BASE_URL}data/external-gigs.json`, {
      cache: 'no-cache',
    });
    if (!resp.ok) return null;
    return (await resp.json()) as ExternalGigsFile;
  } catch {
    return null;
  }
}

export function mergeExternalGigs(
  api: GigsApiResponse,
  external: ExternalGigsFile | null,
  todayIso: string,
): GigsApiResponse {
  if (!external || !Array.isArray(external.gigs)) return api;

  const upcoming = external.gigs.filter((g) => g.date >= todayIso);
  const cityCounts = { ...api.cityCounts } as Record<CitySlug, number>;
  for (const gig of upcoming) {
    cityCounts[gig.city] = (cityCounts[gig.city] ?? 0) + 1;
  }

  const warnings = [...api.warnings];
  for (const source of external.sources ?? []) {
    if (source.status === 'error') {
      warnings.push(`Could not load ${source.name} listings.`);
    }
  }

  const gigs = [...api.gigs, ...upcoming].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.startTime || '23:59').localeCompare(b.startTime || '23:59'),
  );

  return { ...api, gigs, cityCounts, warnings };
}
