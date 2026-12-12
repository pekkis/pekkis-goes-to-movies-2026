import type { JsonCache } from "../../lib/cache.ts";
import type { HttpClient } from "../../lib/http.ts";
import { EtikettiResponse, type EtikettiRawSnapshot } from "./raw.ts";
import type { EtikettiSite } from "./sites.ts";

export const SHOWTIMES_URL = "https://etiketti.app/api/public/v1/showtimes";

/** eTiketti's terms: at most one request per 45 minutes, served from our own cache between. */
export const MIN_INTERVAL_MS = 45 * 60_000;

/** The whole response, as cached: every eTiketti cinema at once. */
export type Showtimes = { fetchedAt: string; data: unknown[] };

/** I/O only: one GET of every cinema's showtimes (the key travels in the client's headers). */
export const loadShowtimes = async (
  http: HttpClient,
  now: () => Date = () => new Date(),
): Promise<Showtimes> => {
  const fetchedAt = now().toISOString();
  const body = EtikettiResponse.parse(await http.getJson(SHOWTIMES_URL));
  return { fetchedAt, data: body.data };
};

const inFlight = new Map<string, Promise<Showtimes>>();

/**
 * One request serves all 23 sites: adapters running at the same time share it, later ones
 * (and later pulls within 45 minutes) read the cache. A failure is shared too, so a pull
 * never retries it site by site.
 */
export const sharedShowtimes = (
  cache: JsonCache,
  key: string,
  load: () => Promise<Showtimes>,
): Promise<Showtimes> => {
  let pending = inFlight.get(key);
  if (!pending) {
    pending = cache.get(key, MIN_INTERVAL_MS, load);
    inFlight.set(key, pending);
  }
  return pending;
};

/** A site's own rows of the shared response; the parser validates them. */
export const siteSnapshot = (
  showtimes: Showtimes,
  site: EtikettiSite,
  { from, days }: { from: string; days: number },
): EtikettiRawSnapshot => ({
  fetchedAt: showtimes.fetchedAt,
  from,
  days,
  shows: showtimes.data.filter(
    (row) =>
      typeof row === "object" &&
      row !== null &&
      "clientId" in row &&
      row.clientId === site.clientId,
  ),
});
