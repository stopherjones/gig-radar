import {
  fetchSetlistFmHistory as fetchCore,
  SetlistFmError,
} from '../shared/setlistfmCore.ts';

export { SetlistFmError };

export function fetchSetlistFmHistory(username: string, maxPages = 5) {
  return fetchCore(username, process.env.SETLIST_FM_API_KEY, maxPages);
}
