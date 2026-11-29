import type { InferResponseType } from "hono/client";
import { ApiError, type Api } from "./api.ts";
import { filmPath } from "./films.ts";
import { fi } from "./text.ts";
import { formatShortDay } from "./time.ts";

/**
 * The film search: the front page's box (suggestions as you type) and its results page,
 * /fi/etsi?q=. Everything comes from the API's /v1/films/search (films with screenings
 * coming first, each with its next and last programme day), the same data the mobile app
 * reads; the website adds only links and words.
 */

export type FilmHit = InferResponseType<Api["v1"]["films"]["search"]["$get"], 200>[number];

/** The API's bounds on the query. */
export const MIN_QUERY = 2;
const MAX_QUERY = 100;
/** Suggestions while typing, and hits on the results page. */
export const SUGGESTIONS = 8;
const PAGE_HITS = 20;

/** The query, trimmed; undefined when too short or too long to search with. */
export const queryOf = (value: string | null | undefined): string | undefined => {
  const q = value?.trim();
  return q && q.length >= MIN_QUERY && q.length <= MAX_QUERY ? q : undefined;
};

export const searchFilmHits = async (api: Api, q: string, limit: number): Promise<FilmHit[]> => {
  const res = await api.v1.films.search.$get({ query: { q, limit: String(limit) } });
  if (!res.ok) {
    throw new ApiError(res.status, "/v1/films/search");
  }
  return res.json();
};

/** Where a hit leads: a TMDB film's page, or the search page for a listing without one. */
export const hitPath = (hit: Pick<FilmHit, "film">): string =>
  filmPath(hit.film) ?? `/fi/haku?elokuva=${encodeURIComponent(hit.film.title)}`;

/** "seuraava näytös pe 4.12.", "viimeksi esitetty to 12.11." or "ei näytöksiä tiedossa". */
export const hitWhen = (hit: Pick<FilmHit, "nextShowing" | "lastShowing">): string =>
  hit.nextShowing
    ? fi.nextShowing(formatShortDay(hit.nextShowing))
    : hit.lastShowing
      ? fi.lastShown(formatShortDay(hit.lastShowing))
      : fi.noShowingsKnown;

/** "Sysimetsä (Wildwood) · 2026": the original title when it differs, and the year. */
export const hitDetail = (hit: Pick<FilmHit, "film">): string | undefined => {
  const { title, originalTitle, year } = hit.film;
  const original =
    originalTitle && originalTitle.toLocaleLowerCase("fi") !== title.toLocaleLowerCase("fi")
      ? originalTitle
      : undefined;
  return [original, year].filter(Boolean).join(" · ") || undefined;
};

export type FilmSearchPage = { q?: string; raw: string; hits: FilmHit[] };

/** Data for /fi/etsi: the hits for `q`, none when the query is too short to search with. */
export const loadFilmSearchPage = async (
  api: Api,
  params: URLSearchParams,
): Promise<FilmSearchPage> => {
  const raw = (params.get("q") ?? "").slice(0, MAX_QUERY);
  const q = queryOf(raw);
  return { ...(q && { q }), raw, hits: q ? await searchFilmHits(api, q, PAGE_HITS) : [] };
};
