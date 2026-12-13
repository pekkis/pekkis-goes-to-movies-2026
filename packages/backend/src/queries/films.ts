import type { z } from "@hono/zod-openapi";
import { sql, type Kysely } from "kysely";
import type { Film, FilmOpening, FilmPlaying, FilmSummary, SearchHit } from "../api/schemas.ts";
import type { DB } from "../db/types.ts";
import {
  filmDetails,
  helsinkiToday,
  listingDetails,
  searchFilms,
  type Hit,
} from "../search/showtimes.ts";
import { backdropUrl, posterUrl, yearOf } from "./common.ts";
import { likeText } from "./series.ts";

type FilmOut = z.infer<typeof Film>;

const trailersOf = (value: unknown): FilmOut["trailers"] =>
  Array.isArray(value)
    ? value.flatMap((t) =>
        t && typeof t === "object" && "site" in t && "key" in t
          ? [
              {
                site: String(t.site),
                key: String(t.key),
                name: String(("name" in t && t.name) || ""),
              },
            ]
          : [],
      )
    : [];

const directorsOf = (value: unknown): FilmOut["directors"] =>
  Array.isArray(value)
    ? value.flatMap((d) =>
        d && typeof d === "object" && "tmdbId" in d && "name" in d
          ? [{ tmdbId: Number(d.tmdbId), name: String(d.name) }]
          : [],
      )
    : [];

/** A TMDB film (`tmdb:…`) or an unmatched cinema listing, with everything we know. */
export const getFilm = async (db: Kysely<DB>, id: string): Promise<FilmOut | undefined> => {
  const film = await filmDetails(db, id);
  if (film) {
    return {
      id: film.id,
      kind: "film",
      isEvent: false,
      title: film.titleFi ?? film.localTitle ?? film.titleEn ?? film.originalTitle,
      originalTitle: film.originalTitle,
      year: yearOf(film.releaseDate),
      runtimeMinutes: film.runtimeMinutes,
      rating: film.rating,
      posterUrl: posterUrl(film.posterPath),
      ratings: film.ratings,
      tmdbId: film.tmdbId,
      imdbId: film.imdbId,
      titles: { fi: film.titleFi ?? film.localTitle, sv: film.titleSv, en: film.titleEn },
      releaseDate: film.releaseDate,
      finnishReleaseDate: film.finnishReleaseDate,
      genres: film.genres,
      countries: film.countries,
      directors: directorsOf(film.directors),
      collection:
        film.collectionTmdbId !== null && film.collectionName !== null
          ? { tmdbId: film.collectionTmdbId, name: film.collectionName }
          : null,
      overview: { fi: film.overviewFi, sv: film.overviewSv, en: film.overviewEn },
      backdropUrl: backdropUrl(film.backdropPath),
      trailers: trailersOf(film.trailers),
    };
  }
  const listing = await listingDetails(db, id);
  if (!listing) {
    return undefined;
  }
  return {
    id: listing.id,
    kind: "listing",
    isEvent: listing.kind === "event",
    title:
      listing.titleFi ?? listing.titleSv ?? listing.titleEn ?? listing.originalTitle ?? listing.id,
    originalTitle: listing.originalTitle,
    year: listing.year,
    runtimeMinutes: listing.runtimeMinutes,
    rating: listing.rating,
    posterUrl: null,
    ratings: [],
    tmdbId: null,
    imdbId: null,
    titles: { fi: listing.titleFi, sv: listing.titleSv, en: listing.titleEn },
    releaseDate: null,
    finnishReleaseDate: null,
    genres: listing.genres,
    countries: listing.countries,
    directors: [],
    collection: null,
    overview: { fi: null, sv: null, en: null },
    backdropUrl: null,
    trailers: [],
  };
};

const summaryOf = (film: FilmOut): z.infer<typeof FilmSummary> => ({
  id: film.id,
  kind: film.kind,
  isEvent: film.isEvent,
  title: film.title,
  originalTitle: film.originalTitle,
  year: film.year,
  runtimeMinutes: film.runtimeMinutes,
  rating: film.rating,
  posterUrl: film.posterUrl,
  genres: film.genres,
  ratings: film.ratings,
});

type Showings = { nextShowing: string | null; lastShowing: string | null };

/**
 * Each hit's next programme day from `today` on and its latest one before: a TMDB film's
 * over every listing linked to it, an unmatched listing's its own.
 */
const showingsOf = async (
  db: Kysely<DB>,
  hits: readonly Hit[],
  today: string,
): Promise<Map<string, Showings>> => {
  const films = hits.filter((h) => h.kind === "film").map((h) => h.id);
  const listings = hits.filter((h) => h.kind === "listing").map((h) => h.id);
  if (hits.length === 0) {
    return new Map();
  }
  const { rows } = await sql<{ key: string; next: string | null; last: string | null }>`
    select coalesce(s.film_id, s.listing_id) as key,
      (min(s.business_date) filter (where s.business_date >= ${today}::date))::text as next,
      (max(s.business_date) filter (where s.business_date < ${today}::date))::text as last
    from screenings s
    where s.removed_at is null
      and (s.film_id = any(${films}::text[])
        or (s.film_id is null and s.listing_id = any(${listings}::text[])))
    group by 1
  `.execute(db);
  return new Map(rows.map((r) => [r.key, { nextShowing: r.next, lastShowing: r.last }]));
};

/**
 * Films with something coming first, the rest after, each group in the search's own order
 * (best match first): a film still playing beats an old namesake, and past films stay
 * findable (2026-11-29).
 */
export const upcomingFirst = <T extends { nextShowing: string | null }>(
  hits: readonly T[],
): T[] => [
  ...hits.filter((h) => h.nextShowing !== null),
  ...hits.filter((h) => h.nextShowing === null),
];

/** Fuzzy title search (any language, typos allowed): what is coming first, then best first. */
export const searchFilmSummaries = async (
  db: Kysely<DB>,
  term: string,
  limit: number,
  today?: string,
): Promise<z.infer<typeof SearchHit>[]> => {
  // More than asked for: a playing film may rank below old namesakes by score alone.
  const hits = await searchFilms(db, term, { limit: Math.min(limit * 3, 50) });
  const day = today ?? (await helsinkiToday(db));
  const [films, showings] = await Promise.all([
    Promise.all(hits.map((h) => getFilm(db, h.id))),
    showingsOf(db, hits, day),
  ]);
  const found = hits.flatMap((hit, i) => {
    const film = films[i];
    return film
      ? [
          {
            score: Number(hit.score.toFixed(3)),
            film: summaryOf(film),
            nextShowing: showings.get(hit.id)?.nextShowing ?? null,
            lastShowing: showings.get(hit.id)?.lastShowing ?? null,
          },
        ]
      : [];
  });
  return upcomingFirst(found).slice(0, limit);
};

/**
 * TMDB films that open between `from` and `to`: on their Finnish premiere date when TMDB
 * knows it, otherwise on their first screening with us (the earliest programme day of any
 * screening not removed, previews included). The premiere date wins because our history
 * starts on 2026-10-09: a film that premiered months ago (The Substance, 2024) would
 * otherwise look new on its first screening in our data. Earliest opening first.
 */
export const filmOpenings = async (
  db: Kysely<DB>,
  from: string,
  to: string,
  /** Only films with a screening (not removed) between these days too. */
  playing?: { from: string; to: string },
  /** Leave out films with a screening carrying this tag (in `playing`, when given). */
  excludeTag?: string,
): Promise<z.infer<typeof FilmOpening>[]> => {
  const opening = sql`coalesce(f.finnish_release_date, min(s.business_date))`;
  let query = db
    .selectFrom("screenings as s")
    .innerJoin("films as f", "f.id", "s.filmId")
    .select([
      "s.filmId",
      sql<string>`min(s.business_date)::text`.as("firstShowing"),
      sql<string | null>`f.finnish_release_date::text`.as("finnishPremiere"),
      sql<string>`${opening}::text`.as("opening"),
    ])
    .where("s.removedAt", "is", null)
    .groupBy(["s.filmId", "f.finnishReleaseDate"])
    .having(sql<boolean>`${opening} between ${from}::date and ${to}::date`);
  if (playing) {
    query = query.having(
      sql<boolean>`bool_or(s.business_date between ${playing.from}::date and ${playing.to}::date)`,
    );
  }
  if (excludeTag) {
    const within = playing
      ? sql`s.business_date between ${playing.from}::date and ${playing.to}::date`
      : sql`true`;
    query = query.having(
      sql<boolean>`not coalesce(bool_or(${excludeTag} = any(s.tags) and ${within}), false)`,
    );
  }
  const rows = await query.orderBy("opening").execute();
  const films = await Promise.all(rows.map((r) => getFilm(db, r.filmId!)));
  return rows.flatMap((row, i) => {
    const film = films[i];
    return film
      ? [
          {
            film: summaryOf(film),
            opening: row.opening,
            firstShowing: row.firstShowing,
            finnishPremiere: row.finnishPremiere,
          },
        ]
      : [];
  });
};

/** Narrowing for `filmsPlaying`: whose films, which series. */
export type FilmFilters = {
  /** A director's TMDB person id. */
  directorId?: number;
  /** Part of a director's name, case-insensitive ("bergholm"). */
  directorName?: string;
  /** A film series' TMDB collection id. */
  collectionId?: number;
  /** Part of a film series' name, case-insensitive ("niskavuori"). */
  collectionName?: string;
  /** Only screenings in this series (a registry or cinema series id, from listSeries). */
  seriesId?: string;
};

/**
 * TMDB films with a screening (not removed) between `from` and `to`, optionally only
 * screenings carrying `tag` ("classic") and only films matching `filters` (a director, a
 * film series), each with its first such day, earliest first.
 */
export const filmsPlaying = async (
  db: Kysely<DB>,
  from: string,
  to: string,
  tag?: string,
  filters: FilmFilters = {},
): Promise<z.infer<typeof FilmPlaying>[]> => {
  let query = db
    .selectFrom("screenings")
    .select(["filmId", sql<string>`min(business_date)::text`.as("nextShowing")])
    .where("filmId", "is not", null)
    .where("removedAt", "is", null)
    .where(sql<boolean>`business_date between ${from}::date and ${to}::date`);
  if (tag) {
    query = query.where(sql<boolean>`${tag} = any(tags)`);
  }
  const { directorId, directorName, collectionId, collectionName, seriesId } = filters;
  if (seriesId) {
    query = query.where(sql<boolean>`${seriesId} = any(series)`);
  }
  if (directorId !== undefined || directorName || collectionId !== undefined || collectionName) {
    query = query.where((eb) =>
      eb.exists(
        eb
          .selectFrom("films as f")
          .select(sql`1`.as("one"))
          .whereRef("f.id", "=", "screenings.filmId")
          .$if(directorId !== undefined, (q) =>
            q.where(
              sql<boolean>`f.directors @> ${JSON.stringify([{ tmdbId: directorId }])}::jsonb`,
            ),
          )
          .$if(Boolean(directorName), (q) =>
            q.where(
              sql<boolean>`exists (select 1 from jsonb_array_elements(f.directors) d where d->>'name' ilike ${likeText(directorName!)})`,
            ),
          )
          .$if(collectionId !== undefined, (q) => q.where("f.collectionTmdbId", "=", collectionId!))
          .$if(Boolean(collectionName), (q) =>
            q.where("f.collectionName", "ilike", likeText(collectionName!)),
          ),
      ),
    );
  }
  const rows = await query.groupBy("filmId").orderBy("nextShowing").execute();
  const films = await Promise.all(rows.map((r) => getFilm(db, r.filmId!)));
  return rows.flatMap((row, i) => {
    const film = films[i];
    return film ? [{ film: summaryOf(film), nextShowing: row.nextShowing }] : [];
  });
};
