import type { APIRoute } from "astro";
import { queryOf, searchFilmHits, SUGGESTIONS } from "../../lib/film-search.ts";

/**
 * The film search box's suggestions: the API's /v1/films/search passed on as it is, so the
 * browser never needs the API's address. Too short a query answers an empty list.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  const q = queryOf(url.searchParams.get("q"));
  const hits = q ? await searchFilmHits(locals.api, q, SUGGESTIONS) : [];
  return Response.json(hits, {
    // Screenings change a few times a day; a minute spares the API a burst of keystrokes.
    headers: { "cache-control": "public, max-age=60" },
  });
};
