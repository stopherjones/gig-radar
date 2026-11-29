import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import { formatShortDate } from '../lib/matching';
import type { ScoredGig } from '../types/gig';

interface GigRowProps {
  gig: ScoredGig;
  showDiscoveryBadges?: boolean;
}

const CITY_LABELS: Record<ScoredGig['city'], string> = {
  leeds: 'Leeds',
  manchester: 'Manchester',
  sheffield: 'Sheffield',
  york: 'York',
  pocklington: 'Pocklington',
};

export function GigRow({ gig, showDiscoveryBadges = false }: GigRowProps) {
  const [expanded, setExpanded] = useState(false);
  const outboundUrl = gig.bookingUrl || gig.gigstampUrl;

  return (
    <div className="border-b border-slate-200/90 bg-white transition-colors hover:bg-slate-50/70">
      <div className="flex flex-col gap-2 px-4 py-2.5 sm:grid sm:grid-cols-[118px_minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-6">
        {/* Date & Time */}
        <div className="flex items-center gap-2 sm:block">
          <div className="font-mono text-xs font-medium tabular-nums text-slate-800">
            {formatShortDate(gig.date)}
          </div>
          <div className="font-mono text-[11px] tabular-nums text-slate-400">
            {gig.startTime ? gig.startTime : 'Time TBA'}
            {gig.price ? ` · ${gig.price}` : ''}
          </div>
        </div>

        {/* Artist & Support */}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="truncate text-left text-sm font-medium text-slate-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {gig.act}
            </button>
          </div>
          {gig.support && !gig.act.includes(gig.support) && (
            <p className="truncate text-xs text-slate-500">
              with {gig.support}
            </p>
          )}
        </div>

        {/* Venue & City */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
            <span className="truncate font-medium">{gig.venueName}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-500 shrink-0">{CITY_LABELS[gig.city]}</span>
          </div>
        </div>

        {/* Badges & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          <div className="flex flex-wrap items-center gap-1.5">
            {gig.matchTier === 'direct_artist' && (
              <span className="inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 whitespace-nowrap">
                Spotify Liked
              </span>
            )}

            {gig.matchTier === 'genre_match' && (
              <span className="inline-flex items-center rounded border border-emerald-200 bg-emerald-50/70 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 whitespace-nowrap">
                Rec · {gig.matchedGenres[0]}
              </span>
            )}

            {gig.seenArtist && (
              <span
                title={`Last seen on Setlist.fm: ${gig.seenArtist.lastSeenDate || 'date unknown'}`}
                className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-amber-800 whitespace-nowrap"
              >
                Seen {gig.seenArtist.count}x
              </span>
            )}

            {gig.visitedVenue && (
              <span
                title={`Visited ${gig.visitedVenue.name} ${gig.visitedVenue.count} time(s)`}
                className="inline-flex items-center rounded border border-amber-200 bg-amber-50/70 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-amber-800 whitespace-nowrap"
              >
                Visited Venue ({gig.visitedVenue.count}x)
              </span>
            )}

            {showDiscoveryBadges && (
              <>
                {gig.displayGenres.slice(0, 2).map((genre) => (
                  <span
                    key={genre}
                    className="inline-flex items-center rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 whitespace-nowrap"
                  >
                    {genre}
                  </span>
                ))}
                <span className="inline-flex items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-600 whitespace-nowrap">
                  {gig.scale === 'major' ? 'Major Venue' : 'Grassroots Venue'}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              aria-label={expanded ? 'Collapse gig details' : 'Expand gig details'}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            >
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
            <a
              href={outboundUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={gig.bookingUrl ? `Tickets via ${gig.bookingSource || 'ticket link'}` : 'View on Gigstamp'}
              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-600 sm:px-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5 max-w-2xl">
              {gig.matchReasons.length > 0 && (
                <p className="text-slate-800">
                  <span className="font-medium">Why it stands out:</span>{' '}
                  {gig.matchReasons.join(' · ')}
                </p>
              )}

              <p>
                <span className="font-medium text-slate-700">Genres & Category:</span>{' '}
                {gig.displayGenres.join(', ')}
                {gig.category ? ` (${gig.category})` : ''}
              </p>

              {gig.seenArtist && (
                <p>
                  <span className="font-medium text-amber-800">Setlist.fm Artist History:</span>{' '}
                  Seen {gig.seenArtist.name} {gig.seenArtist.count} time
                  {gig.seenArtist.count === 1 ? '' : 's'}
                  {gig.seenArtist.lastSeenDate
                    ? ` (last on ${gig.seenArtist.lastSeenDate})`
                    : ''}
                  .
                </p>
              )}

              {gig.visitedVenue && (
                <p>
                  <span className="font-medium text-amber-800">Setlist.fm Venue History:</span>{' '}
                  Visited {gig.visitedVenue.name} {gig.visitedVenue.count} time
                  {gig.visitedVenue.count === 1 ? '' : 's'}
                  {gig.visitedVenue.lastVisitedDate
                    ? ` (last on ${gig.visitedVenue.lastVisitedDate})`
                    : ''}
                  .
                </p>
              )}

              {gig.summary && (
                <p className="text-slate-500 leading-relaxed line-clamp-3">
                  {gig.summary}
                </p>
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0 pt-1 sm:pt-0">
              <a
                href={gig.gigstampUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900 whitespace-nowrap"
              >
                Gigstamp Page
              </a>
              {gig.bookingUrl && (
                <a
                  href={gig.bookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap"
                >
                  Tickets{gig.price ? ` (${gig.price})` : ''}
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
