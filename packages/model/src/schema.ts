import { z } from "zod";

/**
 * Domain model. Single source of truth: TypeScript types are inferred from these
 * schemas and the published JSON Schema is generated from them.
 * See docs/data-model.md.
 */

export const ProviderId = z.string().regex(/^[a-z0-9-]+$/);
export type ProviderId = z.infer<typeof ProviderId>;

export const EntityKind = z.enum(["venue", "screen", "film", "show"]);
export type EntityKind = z.infer<typeof EntityKind>;

/** Namespaced id: `{provider}:{kind}:{sourceId}`, e.g. `biorex:show:436478`. */
export const Id = z.string().regex(/^[a-z0-9-]+:(venue|screen|film|show):[^:\s]+$/);
export type Id = z.infer<typeof Id>;

/**
 * A link we print as an `href`: http or https only. `z.url()` alone accepts `javascript:` and
 * `data:`, so a cinema's compromised page could otherwise put a script on our site.
 */
export const HttpUrl = z.url({ protocol: /^https?$/ });
export type HttpUrl = z.infer<typeof HttpUrl>;

export const makeId = (provider: ProviderId, kind: EntityKind, sourceId: string | number): Id =>
  `${provider}:${kind}:${sourceId}`;

/** ISO 639-1, lowercase. `zxx` = no linguistic content. */
export const Lang = z.string().regex(/^([a-z]{2}|zxx)$/);
export type Lang = z.infer<typeof Lang>;

export const FinnishRating = z.enum(["S", "K-7", "K-12", "K-16", "K-18"]);
export type FinnishRating = z.infer<typeof FinnishRating>;

export const Localized = z.object({
  fi: z.string().optional(),
  sv: z.string().optional(),
  en: z.string().optional(),
});
export type Localized = z.infer<typeof Localized>;

/** Wall-clock time with offset, e.g. `2026-10-09T20:00:00+03:00`. */
const OffsetDateTime = z.iso.datetime({ offset: true });
const IsoDate = z.iso.date();

export const Platform = z.enum([
  "vista-ocapi",
  "vista-public",
  "events-calendar",
  "linked-events",
  "mycloudcinema",
  "etiketti",
  "kinola",
  "nexxo",
  "johku",
  "tmb",
  "cinema-reservations",
  "custom",
]);
export type Platform = z.infer<typeof Platform>;

export const Provider = z.object({
  id: ProviderId,
  name: z.string(),
  homepage: HttpUrl,
  platform: Platform,
  /** What the ticket link leads to. */
  booking: z.enum(["buy", "reserve", "door", "info"]),
});
export type Provider = z.infer<typeof Provider>;

export const Venue = z.object({
  id: Id,
  provider: ProviderId,
  sourceId: z.string(),
  name: z.string(),
  shortName: z.string().optional(),
  city: z.string().min(1),
  address: z.string().optional(),
  postalCode: z.string().optional(),
  geo: z.object({ lat: z.number(), lon: z.number() }).optional(),
  url: HttpUrl.optional(),
  /**
   * Screens at changing places the source doesn't name (a pop-up cinema): no address or
   * coordinates, on purpose. Absent for an ordinary venue.
   */
  noFixedPlace: z.literal(true).optional(),
});
export type Venue = z.infer<typeof Venue>;

export const Feature = z.enum([
  "imax",
  "isense",
  "4dx",
  "screenx",
  "dbox",
  "atmos",
  "luxe",
  "infinity-vision",
  "plus",
  "prime",
]);
export type Feature = z.infer<typeof Feature>;

export const Auditorium = z.object({
  id: Id,
  venueId: Id,
  name: z.string(),
  seats: z.number().int().positive().optional(),
  features: z.array(Feature),
  /** Age limit the auditorium itself imposes (e.g. a licensed K-18 hall). */
  ageLimit: FinnishRating.optional(),
});
export type Auditorium = z.infer<typeof Auditorium>;

/** A provider's own film record, normalized but not merged across providers. */
export const FilmListing = z.object({
  id: Id,
  provider: ProviderId,
  sourceId: z.string(),
  title: Localized,
  originalTitle: z.string().optional(),
  /** When the provider states it (Kinola): makes the TMDB match exact. */
  imdbId: z
    .string()
    .regex(/^tt\d+$/)
    .optional(),
  year: z.number().int().optional(),
  runtimeMinutes: z.number().int().positive().optional(),
  rating: FinnishRating.optional(),
  genres: z.array(z.string()),
  /** Production countries as the provider writes them (e.g. Finnish names). */
  countries: z.array(z.string()),
  /**
   * `event`: opera, concert, sports and other event cinema. Matched to TMDB when possible,
   * but never reported as unmatched: most of them are not on TMDB at all.
   */
  kind: z.enum(["film", "event"]),
  /** Canonical film (`tmdb:{id}`), set by the matching step. */
  filmId: z.string().optional(),
  /**
   * How `filmId` was decided: `auto` (TMDB search), `alias` (config/tmdb-aliases.json),
   * `imdb` (the provider's IMDb id, looked up on TMDB), `sibling` (same title and
   * runtime as a listing another provider already linked) or `remembered` (this listing's
   * own certain link from an earlier run, its title and runtime unchanged).
   */
  match: z.enum(["auto", "alias", "imdb", "sibling", "remembered"]).optional(),
});
export type FilmListing = z.infer<typeof FilmListing>;

export const RatingSource = z.enum(["rotten-tomatoes", "metacritic", "imdb", "tmdb"]);
export type RatingSource = z.infer<typeof RatingSource>;

/** A critics' or audience score for a film, from one source. */
export const Rating = z.object({
  source: RatingSource,
  /** Normalized to 0–100 for comparing and filtering: 93% -> 93, 7.9/10 -> 79. */
  score: z.number().int().min(0).max(100),
  /** As the source shows it: "93%", "81/100", "7.9/10". */
  display: z.string(),
  /** Number of votes behind an audience score (IMDb, TMDB). */
  votes: z.number().int().nonnegative().optional(),
});
export type Rating = z.infer<typeof Rating>;

/**
 * Canonical film from TMDB. Posters, synopses and trailers come only from here,
 * never from cinemas. Image paths are TMDB paths: `https://image.tmdb.org/t/p/{size}{path}`.
 */
export const Film = z.object({
  id: z.string().regex(/^tmdb:\d+$/),
  tmdbId: z.number().int().positive(),
  imdbId: z.string().optional(),
  title: Localized,
  originalTitle: z.string(),
  originalLanguage: Lang.optional(),
  /** World premiere date (TMDB `release_date`). */
  releaseDate: IsoDate.optional(),
  /** Earliest Finnish theatrical release. */
  finnishReleaseDate: IsoDate.optional(),
  runtimeMinutes: z.number().int().positive().optional(),
  /** Finnish age rating (KAVI) as recorded in TMDB. */
  rating: FinnishRating.optional(),
  /** Genre names in Finnish. */
  genres: z.array(z.string()),
  /** ISO 3166-1 alpha-2. */
  countries: z.array(z.string().regex(/^[A-Z]{2}$/)),
  /** The directors (TMDB credits), with their TMDB person ids; empty when TMDB has none. */
  directors: z
    .array(z.object({ tmdbId: z.number().int().positive(), name: z.string() }))
    .default([]),
  /** The film series (TMDB collection) it belongs to: "Nälkäpeli", "Tremors Collection". */
  collection: z.object({ tmdbId: z.number().int().positive(), name: z.string() }).optional(),
  overview: Localized,
  posterPath: z.string().startsWith("/").optional(),
  backdropPath: z.string().startsWith("/").optional(),
  trailers: z.array(
    z.object({
      site: z.literal("YouTube"),
      key: z.string(),
      name: z.string(),
      language: Lang.optional(),
    }),
  ),
  /** Scores from TMDB and, via OMDb, Rotten Tomatoes, Metacritic and IMDb. */
  ratings: z.array(Rating).default([]),
  fetchedAt: z.iso.datetime(),
});
export type Film = z.infer<typeof Film>;

/** A listing the matcher could not link with confidence; input for the alias file. */
export const Unmatched = z.object({
  listingId: Id,
  title: z.string(),
  reason: z.string(),
  candidates: z.array(
    z.object({ tmdbId: z.number().int(), title: z.string(), year: z.number().int().optional() }),
  ),
});
export type Unmatched = z.infer<typeof Unmatched>;

/**
 * One provider's outcome in a pull, a line of `pull-status.jsonl` next to the batches: a
 * failed pull writes no batch, so this is how ingest learns a source was down. Each pull
 * replaces its own providers' lines and keeps the others. JSON Lines, not `.json`, so an
 * ingest that reads every `.json` file as a batch passes it by.
 */
export const PULL_STATUS_FILE = "pull-status.jsonl";

export const PullStatus = z.object({
  provider: ProviderId,
  /** When the pull of this provider started. */
  attemptedAt: z.iso.datetime(),
  status: z.enum(["ok", "failed"]),
  /** Why it failed, briefly: "Request failed with status code 503 …". */
  error: z.string().max(500).optional(),
  durationMs: z.number().int().nonnegative(),
});
export type PullStatus = z.infer<typeof PullStatus>;

/** The newest line per provider: the fresh ones replace the old ones for the same provider. */
export const mergePullStatus = (
  old: readonly PullStatus[],
  fresh: readonly PullStatus[],
): PullStatus[] => {
  const pulled = new Set(fresh.map((s) => s.provider));
  return [...old.filter((s) => !pulled.has(s.provider)), ...fresh].toSorted((a, b) =>
    a.provider.localeCompare(b.provider),
  );
};

/** `pull-status.jsonl` read leniently: unreadable lines are skipped, not fatal. */
export const parsePullStatus = (text: string): PullStatus[] =>
  text.split("\n").flatMap((line) => {
    if (!line.trim()) {
      return [];
    }
    try {
      const parsed = PullStatus.safeParse(JSON.parse(line));
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });

export const FilmCatalog = z.object({
  generatedAt: z.iso.datetime(),
  films: z.array(Film),
  unmatched: z.array(Unmatched),
});
export type FilmCatalog = z.infer<typeof FilmCatalog>;

export const Subtitles = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("unknown-language") }),
  z.object({ kind: z.literal("languages"), languages: z.array(Lang).min(1) }),
  z.object({ kind: z.literal("unknown") }),
]);
export type Subtitles = z.infer<typeof Subtitles>;

export const ScreeningTag = z.enum([
  "premiere",
  "preview",
  "last-screening",
  "classic",
  "event-cinema",
  "domestic",
  "senior",
  "kids",
  "baby",
  "discount",
  "free",
  "guest",
  "no-dialogue",
  "accessible",
  "captions",
  "audio-description",
]);
export type ScreeningTag = z.infer<typeof ScreeningTag>;

/**
 * The facet each tag belongs to (docs/classification.md). The tags stay one flat array in
 * the API and the database; this map is how a client groups them.
 */
export const TAG_GROUPS = {
  occasion: ["premiere", "preview", "last-screening", "classic", "event-cinema"],
  origin: ["domestic"],
  audience: ["senior", "kids", "baby"],
  extras: ["guest", "no-dialogue"],
  accessibility: ["accessible", "captions", "audio-description"],
  price: ["discount", "free"],
} as const satisfies Record<string, readonly ScreeningTag[]>;

export const Projection = z.enum(["digital", "35mm", "70mm", "16mm"]);
export type Projection = z.infer<typeof Projection>;

/**
 * A label exactly as the source printed it, kept so history can be reclassified later
 * without refetching. `source` names where it came from: "etiketti.tag", "title.prefix".
 */
export const RawLabel = z.object({ source: z.string().min(1), text: z.string().min(1) });
export type RawLabel = z.infer<typeof RawLabel>;

/** What kind of programme a series is (docs/classification.md#series). */
export const SeriesKind = z.enum([
  "strand",
  "festival",
  "retrospective",
  "club",
  "distributor-series",
  "theme-week",
]);
export type SeriesKind = z.infer<typeof SeriesKind>;

/**
 * A series a screening belongs to. Ids are the registry's (config/series.json), or
 * "{provider}/{slug}" for one a source names that the registry does not know yet.
 */
export const SeriesRef = z.object({
  id: z.string().regex(/^[a-z0-9-]+(\/[a-z0-9-]+)?$/),
  name: z.string().min(1),
  kind: SeriesKind,
});
export type SeriesRef = z.infer<typeof SeriesRef>;

export const Availability = z.enum([
  "available",
  "few-left",
  "sold-out",
  "not-bookable",
  "unknown",
]);
export type Availability = z.infer<typeof Availability>;

export const Screening = z.object({
  id: Id,
  provider: ProviderId,
  sourceId: z.string(),
  venueId: Id,
  auditoriumId: Id.optional(),
  listingId: Id,
  filmId: z.string().optional(),

  startsAt: OffsetDateTime,
  endsAt: OffsetDateTime.optional(),
  /** Cinema's business day; a show after midnight may belong to the previous day. */
  businessDate: IsoDate,

  presentation: z.object({
    projection: Projection,
    dimension: z.enum(["2d", "3d"]),
    formats: z.array(Feature),
  }),
  /** Spoken languages. Empty = unknown. */
  audio: z.array(Lang),
  /** True for a dubbed version, false for original language, absent if unknown. */
  dubbed: z.boolean().optional(),
  subtitles: Subtitles,

  ageLimit: FinnishRating.optional(),
  ageRecommendation: z.number().int().positive().optional(),
  /** Alcohol served. Absent = unknown. */
  licensed: z.boolean().optional(),
  tags: z.array(ScreeningTag),
  /** Series ids (SeriesRef); adapters write names, the pull resolves them. */
  series: z.array(z.string()),

  availability: Availability,
  price: z
    .object({
      amountCents: z.number().int().nonnegative(),
      currency: z.literal("EUR"),
      note: z.string().optional(),
    })
    .optional(),
  ticketUrl: HttpUrl.optional(),

  /** Upstream labels the parser does not understand yet. */
  unmappedLabels: z.array(z.string()),
  /** Every label the source printed for this screening, verbatim. */
  labels: z.array(RawLabel).optional(),
  fetchedAt: z.iso.datetime(),
});
export type Screening = z.infer<typeof Screening>;

export const Warning = z.object({
  code: z.string(),
  message: z.string(),
  context: z.record(z.string(), z.unknown()).optional(),
});
export type Warning = z.infer<typeof Warning>;

/** Everything one adapter run produces. */
export const ProviderBatch = z.object({
  provider: Provider,
  fetchedAt: z.iso.datetime(),
  /**
   * Business dates the fetch covered, inclusive. A screening missing from a batch is only
   * "removed" if its date falls inside this window; otherwise it was simply not fetched.
   */
  window: z.object({ from: IsoDate, to: IsoDate }),
  venues: z.array(Venue),
  auditoriums: z.array(Auditorium),
  listings: z.array(FilmListing),
  screenings: z.array(Screening),
  warnings: z.array(Warning),
  /** The series its screenings refer to; set when the pull resolves series names. */
  series: z.array(SeriesRef).optional(),
});
export type ProviderBatch = z.infer<typeof ProviderBatch>;

/**
 * Warning codes that mean part of the source could not be read (a payload or a row failed
 * validation, a row named an unknown venue or film, the API reported an error). Codes for
 * deliberate skips (`unclaimed-*`, `venue-without-*`) are not among them.
 */
export const DATA_MISSING_WARNING = /^(invalid-|unknown-|result-code$)/;

/**
 * A batch with data-missing warnings is incomplete: screenings absent from it may simply
 * not have been read, so nothing may be inferred as removed from it.
 */
export const isIncomplete = (batch: Pick<ProviderBatch, "warnings">): boolean =>
  batch.warnings.some((w) => DATA_MISSING_WARNING.test(w.code));
