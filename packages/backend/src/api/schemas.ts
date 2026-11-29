import { z } from "@hono/zod-openapi";

/**
 * The API's public response shapes. They are the contract with clients (Flutter, React):
 * change them deliberately, never by returning database rows directly.
 * Unknown values are `null`; timestamps are Helsinki local time with offset.
 */

const nullableString = z.string().nullable();

export const Geo = z
  .object({ lat: z.number(), lon: z.number() })
  .openapi("Geo", { example: { lat: 62.236603, lon: 25.734976 } });

export const Provider = z
  .object({
    id: z.string().openapi({ example: "kinoaurora" }),
    name: z.string(),
    homepage: z.string(),
    /** buy | reserve | door | info */
    booking: z.string(),
  })
  .openapi("Provider");

export const Venue = z
  .object({
    id: z.string().openapi({ example: "kinoaurora:venue:jyvaskyla" }),
    name: z.string(),
    shortName: nullableString,
    city: z.string(),
    address: nullableString,
    postalCode: nullableString,
    geo: Geo.nullable(),
    url: nullableString,
    provider: Provider,
    /** The last pull that read this venue's programme (ok, empty or partial); null if none. */
    updatedAt: nullableString.openapi({ example: "2026-10-23T05:59:12.000Z" }),
    /** The latest pull's outcome for this venue; `failed` means its source did not answer. */
    lastCheck: z
      .object({
        status: z.enum(["ok", "empty", "partial", "failed"]),
        checkedAt: z.string(),
        message: nullableString,
      })
      .nullable(),
  })
  .openapi("Venue");

export const VenueCheck = z
  .object({
    checkedAt: z.string(),
    status: z.enum(["ok", "empty", "partial", "failed"]),
    /** Screenings the pull found for the venue (in its window). */
    screenings: z.number().int(),
    message: nullableString,
  })
  .openapi("VenueCheck");

export const VenueRef = z
  .object({ id: z.string(), name: z.string(), city: z.string(), geo: Geo.nullable() })
  .openapi("VenueRef");

export const Rating = z
  .object({
    /** rotten-tomatoes | metacritic | imdb | tmdb */
    source: z.string().openapi({ example: "rotten-tomatoes" }),
    /** 0–100 for comparing: 93% -> 93, 7.9/10 -> 79. */
    score: z.number().int(),
    /** As the source shows it: "93%", "81/100", "7.9/10". */
    display: z.string().openapi({ example: "93%" }),
    votes: z.number().int().nullable(),
  })
  .openapi("Rating");

export const FilmSummary = z
  .object({
    /** `tmdb:…` for a film matched to TMDB, otherwise the cinema's listing id. */
    id: z.string().openapi({ example: "tmdb:1185806" }),
    /** `film`: matched to TMDB (posters, synopsis). `listing`: only what the cinema says. */
    kind: z.enum(["film", "listing"]),
    /** Opera, concert or other event cinema. */
    isEvent: z.boolean(),
    title: z.string(),
    originalTitle: nullableString,
    year: z.number().int().nullable(),
    runtimeMinutes: z.number().int().nullable(),
    rating: nullableString.openapi({ example: "K-12" }),
    posterUrl: nullableString,
    /** TMDB's genres in Finnish for a film; the cinema's own for an unmatched listing. */
    genres: z.array(z.string()),
    /** Rotten Tomatoes, Metacritic, IMDb, TMDB, in that order; only those that exist. */
    ratings: z.array(Rating),
  })
  .openapi("FilmSummary");

export const Screening = z
  .object({
    id: z.string().openapi({ example: "finnkino:show:12345" }),
    startsAt: z.string().openapi({ example: "2026-10-10T18:00:00+03:00" }),
    endsAt: nullableString,
    /** The cinema's programme day; shows after midnight belong to the previous one. */
    businessDate: z.string().openapi({ example: "2026-10-10" }),
    venue: VenueRef,
    auditorium: nullableString,
    film: FilmSummary,
    projection: z.string(),
    dimension: z.string(),
    formats: z.array(z.string()),
    /** ISO 639-1 codes; empty when unknown. */
    audio: z.array(z.string()),
    dubbed: z.boolean().nullable(),
    subtitles: z.object({
      /** languages | none | unknown */
      kind: z.string(),
      languages: z.array(z.string()),
    }),
    tags: z.array(z.string()),
    series: z.array(z.string()),
    ageLimit: nullableString,
    /** available | few-left | sold-out | not-bookable | unknown */
    availability: z.string(),
    price: z
      .object({ amountCents: z.number().int(), currency: z.string(), note: nullableString })
      .nullable(),
    /** Always the cinema's own page: we never sell tickets. */
    ticketUrl: nullableString,
  })
  .openapi("Screening");

export const ScreeningPage = z
  .object({
    date: z.string(),
    items: z.array(Screening),
    /** Pass as `cursor` for the next page; null on the last page. */
    nextCursor: nullableString,
  })
  .openapi("ScreeningPage");

export const Film = FilmSummary.extend({
  tmdbId: z.number().int().nullable(),
  imdbId: nullableString,
  titles: z.object({ fi: nullableString, sv: nullableString, en: nullableString }),
  releaseDate: nullableString,
  finnishReleaseDate: nullableString,
  genres: z.array(z.string()),
  countries: z.array(z.string()),
  /** From TMDB credits; empty for an unmatched listing or when TMDB has none. */
  directors: z.array(z.object({ tmdbId: z.number().int(), name: z.string() })),
  /** The film series (TMDB collection); null when none or for an unmatched listing. */
  collection: z.object({ tmdbId: z.number().int(), name: z.string() }).nullable(),
  overview: z.object({ fi: nullableString, sv: nullableString, en: nullableString }),
  backdropUrl: nullableString,
  trailers: z.array(z.object({ site: z.string(), key: z.string(), name: z.string() })),
}).openapi("Film");

export const FilmOpening = z
  .object({
    film: FilmSummary,
    /** The day the film opens: its Finnish premiere when known, else `firstShowing`. */
    opening: z.string().openapi({ example: "2026-10-23" }),
    /** The programme day of the film's first screening in our data (previews included). */
    firstShowing: z.string().openapi({ example: "2026-10-20" }),
    /** The Finnish premiere date (TMDB), when known. */
    finnishPremiere: nullableString.openapi({ example: "2026-10-23" }),
  })
  .openapi("FilmOpening");

export const FilmPlaying = z
  .object({
    film: FilmSummary,
    /** The first programme day in the asked range with a (matching) screening. */
    nextShowing: z.string().openapi({ example: "2026-10-21" }),
  })
  .openapi("FilmPlaying");

export const Series = z
  .object({
    id: z.string().openapi({ example: "kinoregina/elia-suleiman" }),
    name: z.string().openapi({ example: "ELIA SULEIMAN" }),
    /** strand, festival, club, theme-week, distributor-series, … */
    kind: z.string().openapi({ example: "strand" }),
    /** Screenings between the days asked for. */
    screenings: z.number().int(),
    firstDay: z.string().openapi({ example: "2026-10-23" }),
  })
  .openapi("Series");

export const SearchHit = z
  .object({
    score: z.number().openapi({ example: 0.83 }),
    film: FilmSummary,
    /** Its first programme day from today on; null when nothing is coming. */
    nextShowing: nullableString.openapi({ example: "2026-12-04" }),
    /** Its latest programme day before today; null when it has not played (history: 2026-10-09 on). */
    lastShowing: nullableString.openapi({ example: "2026-11-12" }),
  })
  .openapi("SearchHit");

export const Health = z.object({ ok: z.boolean(), db: z.boolean() }).openapi("Health");

export const ErrorBody = z
  .object({ error: z.string(), issues: z.array(z.unknown()).optional() })
  .openapi("Error");
