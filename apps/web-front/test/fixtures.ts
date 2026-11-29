import type { Film, Screening, Venue } from "../src/lib/api.ts";

/** Noon on the fixtures' day: the default screening (18.00) is "later". */
export const NOON = new Date("2026-10-13T12:00:00+03:00");
/** The same moment as a Temporal instant, for code that takes one. */
export const NOON_INSTANT = Temporal.Instant.from("2026-10-13T12:00:00+03:00");

const provider = { id: "testchain", name: "Test Chain", homepage: null, booking: "buy" };

export const venue = (over: Partial<Venue> = {}): Venue =>
  ({
    id: "testchain:venue:1",
    name: "Kino Testi",
    shortName: null,
    city: "Jyväskylä",
    address: null,
    postalCode: null,
    geo: { lat: 62.24, lon: 25.75 },
    url: null,
    provider,
    // Read by this morning's pull (08.00 in Helsinki).
    updatedAt: "2026-10-13T05:00:00.000Z",
    lastCheck: { status: "ok", checkedAt: "2026-10-13T05:00:00.000Z", message: null },
    ...over,
  }) as Venue;

export const screening = (over: Partial<Screening> = {}): Screening => ({
  id: "testchain:show:1",
  startsAt: "2026-10-13T18:00:00+03:00",
  endsAt: null,
  businessDate: "2026-10-13",
  venue: { id: "testchain:venue:1", name: "Kino Testi", city: "Jyväskylä", geo: null },
  auditorium: "Sali 2",
  film: {
    id: "tmdb:1185806",
    kind: "film",
    isEvent: false,
    title: "Unohdettu saari",
    originalTitle: null,
    year: 2026,
    runtimeMinutes: 100,
    rating: "K-7",
    posterUrl: null,
    genres: ["Animaatio", "Perhe"],
    ratings: [],
  },
  projection: "digital",
  dimension: "2d",
  formats: [],
  audio: ["fi"],
  dubbed: true,
  subtitles: { kind: "none", languages: [] },
  tags: [],
  series: [],
  ageLimit: null,
  availability: "available",
  price: null,
  ticketUrl: "https://kino.example/liput/1",
  ...over,
});

/** A fetch that answers from a route table, recording each request; no network. */
export const fakeFetch = (routes: Record<string, unknown>) => {
  const requests: URL[] = [];
  const impl = (async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    const body = routes[url.pathname];
    return body === undefined
      ? new Response(JSON.stringify({ error: "not found" }), { status: 404 })
      : new Response(JSON.stringify(typeof body === "function" ? body(url) : body), {
          headers: { "content-type": "application/json" },
        });
  }) as typeof fetch;
  return { impl, requests };
};

/** A TMDB film as GET /v1/films/{id} gives it. */
export const film = (over: Partial<Film> = {}): Film => ({
  ...screening().film,
  posterUrl: "https://image.tmdb.org/t/p/w500/saari.jpg",
  tmdbId: 1185806,
  imdbId: null,
  titles: { fi: "Unohdettu saari", sv: null, en: "The Forgotten Island" },
  releaseDate: "2026-09-01",
  finnishReleaseDate: "2026-10-02",
  genres: ["Animaatio", "Seikkailu"],
  countries: ["US"],
  directors: [{ tmdbId: 42, name: "Testi Ohjaaja" }],
  collection: { tmdbId: 43, name: "Saarisarja" },
  overview: { fi: "Kaksi ystävää ja saari.", sv: null, en: null },
  backdropUrl: null,
  trailers: [{ site: "YouTube", key: "abc123", name: "Traileri" }],
  ...over,
});
