import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { createApp } from "../../src/api/app.ts";
import { createDb } from "../../src/db/database.ts";
import { ingestBatch, ingestFilms, ingestPullStatus } from "../../src/ingest/ingest.ts";
import { searchFilmSummaries } from "../../src/queries/films.ts";
import { helsinkiToday } from "../../src/search/showtimes.ts";
import { batch, catalog, film, screening } from "../factory.ts";

const db = createDb(process.env["TEST_DATABASE_URL"]!);
const app = createApp({ db });

const get = async (path: string) => {
  const res = await app.request(path);
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
};

/** Screening ids without the `testchain:show:` prefix. */
const ids = (body: { items: { id: string }[] }) => body.items.map((s) => s.id.split(":").at(-1));

const HELSINKI = {
  id: "testchain:venue:2",
  provider: "testchain",
  sourceId: "2",
  name: "Pääkino",
  city: "Helsinki",
  geo: { lat: 60.17, lon: 24.94 },
};

beforeAll(async () => {
  await sql`truncate screenings, film_listings, auditoriums, venues, providers, films, series cascade`.execute(
    db,
  );
  await ingestFilms(db, catalog([film()]));
  const b = batch([
    screening("1"), // 18:00 Jyväskylä, tmdb:100
    // A registry series, and a name from before the series table.
    screening("2", {
      startsAt: "2026-10-10T20:30:00+03:00",
      series: ["kuvi-aluesarja", "Vanha sarja"],
    }),
    // After midnight, still on the 10th's programme.
    screening("3", { startsAt: "2026-10-11T00:30:00+03:00" }),
    screening("4", {
      venueId: HELSINKI.id,
      auditoriumId: undefined,
      startsAt: "2026-10-10T19:00:00+03:00",
    }),
    // An opera, not on TMDB.
    screening("5", {
      listingId: "testchain:film:opera",
      filmId: undefined,
      startsAt: "2026-10-10T19:30:00+03:00",
    }),
    // Marked a classic, as the pull does for old films.
    screening("6", {
      businessDate: "2026-10-11",
      startsAt: "2026-10-11T18:00:00+03:00",
      tags: ["classic"],
    }),
    screening("gone", { startsAt: "2026-10-10T21:00:00+03:00" }),
  ]);
  b.venues.push(HELSINKI);
  b.series = [{ id: "kuvi-aluesarja", name: "KUVIn aluesarja", kind: "distributor-series" }];
  b.listings.push({
    id: "testchain:film:opera",
    provider: "testchain",
    sourceId: "opera",
    title: { fi: "Taikahuilu (Met Opera)" },
    runtimeMinutes: 190,
    genres: [],
    countries: [],
    kind: "event",
  });
  await ingestBatch(db, b);
  await db
    .updateTable("screenings")
    .set({ removedAt: new Date() })
    .where("sourceId", "=", "gone")
    .execute();
});

afterAll(() => db.destroy());

describe("meta", () => {
  it("reports health without caching", async () => {
    const res = await get("/v1/health");
    expect(res).toMatchObject({ status: 200, body: { ok: true, db: true } });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("serves an OpenAPI document with every route", async () => {
    const { status, body } = await get("/openapi.json");
    expect(status).toBe(200);
    expect(Object.keys(body.paths).toSorted()).toEqual([
      "/v1/films/openings",
      "/v1/films/playing",
      "/v1/films/search",
      "/v1/films/{id}",
      "/v1/films/{id}/screenings",
      "/v1/health",
      "/v1/screenings",
      "/v1/series",
      "/v1/venues",
      "/v1/venues/{id}",
      "/v1/venues/{id}/checks",
    ]);
    expect(body.info.description).toMatch(/OpenStreetMap/);
  });

  it("answers unknown paths with JSON 404 and allows any origin", async () => {
    expect(await get("/v1/nope")).toMatchObject({ status: 404, body: { error: "not found" } });
    const res = await app.request("/v1/venues", { headers: { origin: "https://example.org" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
  });
});

describe("venues", () => {
  it("lists venues with coordinates and provider", async () => {
    const { body } = await get("/v1/venues");
    expect(body.map((v: { id: string }) => v.id)).toEqual([
      "testchain:venue:2",
      "testchain:venue:1",
    ]);
    expect(body[1]).toMatchObject({
      name: "Testikino",
      geo: { lat: 62.24, lon: 25.75 },
      provider: { id: "testchain", booking: "buy" },
    });
  });

  it("filters by viewport and city", async () => {
    const helsinki = await get("/v1/venues?bbox=24.5,60.1,25.3,60.4");
    expect(helsinki.body.map((v: { id: string }) => v.id)).toEqual([HELSINKI.id]);
    const city = await get("/v1/venues?city=jyväskylä");
    expect(city.body.map((v: { id: string }) => v.id)).toEqual(["testchain:venue:1"]);
  });

  it("rejects a malformed or inverted bbox", async () => {
    expect((await get("/v1/venues?bbox=1,2,3")).status).toBe(400);
    const inverted = await get("/v1/venues?bbox=25.3,60.4,24.5,60.1");
    expect(inverted).toMatchObject({ status: 400, body: { error: "invalid request" } });
  });

  it("returns one venue, or 404", async () => {
    expect((await get(`/v1/venues/${HELSINKI.id}`)).body).toMatchObject({ city: "Helsinki" });
    expect((await get("/v1/venues/nope:venue:1")).status).toBe(404);
  });

  it("says when each venue's programme was last read, and keeps its pull history", async () => {
    const venue = (await get("/v1/venues/testchain:venue:1")).body;
    expect(venue.updatedAt).toBe("2026-10-09T12:00:00.000Z");
    expect(venue.lastCheck).toEqual({
      status: "ok",
      checkedAt: "2026-10-09T12:00:00.000Z",
      message: null,
    });
    // The source fails the next day: the programme is as old as the last good pull.
    await ingestPullStatus(db, [
      {
        provider: "testchain",
        attemptedAt: "2026-10-10T05:00:00.000Z",
        status: "failed",
        error: "Request failed with status code 503",
        durationMs: 800,
      },
    ]);
    const after = (await get("/v1/venues/testchain:venue:1")).body;
    expect(after.updatedAt).toBe("2026-10-09T12:00:00.000Z");
    expect(after.lastCheck).toMatchObject({
      status: "failed",
      checkedAt: "2026-10-10T05:00:00.000Z",
    });
    const history = await get("/v1/venues/testchain:venue:1/checks");
    expect(history.body.map((c: { status: string }) => c.status)).toEqual(["failed", "ok"]);
    expect((await get("/v1/venues/nope:venue:1/checks")).status).toBe(404);
  });
});

describe("screenings", () => {
  it("lists a day's screenings in start order, hiding removed ones", async () => {
    const { body } = await get("/v1/screenings?date=2026-10-10");
    expect(ids(body)).toEqual(["1", "4", "5", "2", "3"]);
    expect(body.nextCursor).toBeNull();
  });

  it("formats screenings with Helsinki times, venue and film", async () => {
    const { body } = await get("/v1/screenings?date=2026-10-10&venue=testchain:venue:1&limit=1");
    expect(body.items[0]).toMatchObject({
      startsAt: "2026-10-10T18:00:00+03:00",
      endsAt: "2026-10-10T20:00:00+03:00",
      businessDate: "2026-10-10",
      venue: { id: "testchain:venue:1", city: "Jyväskylä", geo: { lat: 62.24, lon: 25.75 } },
      auditorium: "Sali 1",
      film: {
        id: "tmdb:100",
        kind: "film",
        title: "Testielokuva",
        year: 2026,
        posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
        ratings: [
          { source: "rotten-tomatoes", score: 93, display: "93%", votes: null },
          { source: "imdb", score: 79, display: "7.9/10", votes: 120000 },
        ],
      },
      audio: ["en"],
      subtitles: { kind: "languages", languages: ["fi", "sv"] },
      formats: ["imax"],
      price: null,
      ticketUrl: "https://tickets.example/1",
    });
  });

  it("names series by the series table, in order, keeping names it does not know", async () => {
    const { body } = await get("/v1/screenings?date=2026-10-10&venue=testchain:venue:1");
    const two = body.items.find((s: { id: string }) => s.id === "testchain:show:2");
    expect(two.series).toEqual(["KUVIn aluesarja", "Vanha sarja"]);
    expect(body.items[0].series).toEqual([]);
  });

  it("lists series with their screenings, and filters screenings and films by one", async () => {
    const { body } = await get("/v1/series?from=2026-10-10&to=2026-10-11&q=kuvi");
    expect(body).toEqual([
      {
        id: "kuvi-aluesarja",
        name: "KUVIn aluesarja",
        kind: "distributor-series",
        screenings: 1,
        firstDay: "2026-10-10",
      },
    ]);
    expect((await get("/v1/series?q=x")).status).toBe(400);
    const shows = await get("/v1/screenings?date=2026-10-10&series=kuvi-aluesarja");
    expect(shows.body.items.map((s: { id: string }) => s.id)).toEqual(["testchain:show:2"]);
    // A span of days, and any of several kinds.
    const span = await get(
      "/v1/screenings?date=2026-10-09&to=2026-10-11&series=kuvi-aluesarja,neulekino&tags=baby",
    );
    expect(span.status).toBe(200);
    expect(span.body.items.map((s: { id: string }) => s.id)).toEqual(["testchain:show:2"]);
    expect((await get("/v1/screenings?date=2026-10-10&tags=knitting")).status).toBe(400);
    expect((await get("/v1/screenings?date=2026-10-10&to=2026-10-09")).status).toBe(400);
    expect((await get("/v1/screenings?date=2026-10-10&to=2026-12-31")).status).toBe(400);
    const films = await get(
      "/v1/films/playing?from=2026-10-10&to=2026-10-11&series=kuvi-aluesarja",
    );
    expect(films.body).toHaveLength(1);
  });

  it("shows unmatched listings as such", async () => {
    const { body } = await get("/v1/screenings?date=2026-10-10&film=testchain:film:opera");
    expect(body.items[0].film).toEqual({
      id: "testchain:film:opera",
      kind: "listing",
      isEvent: true,
      title: "Taikahuilu (Met Opera)",
      originalTitle: null,
      year: null,
      runtimeMinutes: 190,
      rating: null,
      posterUrl: null,
      genres: [],
      ratings: [],
    });
  });

  it("keeps shows after midnight when filtering by start time", async () => {
    const { body } = await get("/v1/screenings?date=2026-10-10&after=19:30");
    expect(ids(body)).toEqual(["5", "2", "3"]);
  });

  it("filters by city, case-insensitively", async () => {
    const { body } = await get("/v1/screenings?date=2026-10-10&city=helsinki");
    expect(ids(body)).toEqual(["4"]);
  });

  it("filters by viewport and film", async () => {
    expect(
      ids((await get("/v1/screenings?date=2026-10-10&bbox=24.5,60.1,25.3,60.4")).body),
    ).toEqual(["4"]);
    expect(ids((await get("/v1/screenings?date=2026-10-10&film=tmdb:100")).body)).toEqual([
      "1",
      "4",
      "2",
      "3",
    ]);
  });

  it("pages with a cursor without gaps or repeats", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = `/v1/screenings?date=2026-10-10&limit=2${cursor ? `&cursor=${cursor}` : ""}`;
      const { body } = await get(query);
      seen.push(...(ids(body) as string[]));
      cursor = body.nextCursor;
    } while (cursor);
    expect(seen).toEqual(["1", "4", "5", "2", "3"]);
  });

  it("defaults to today in Helsinki and rejects bad parameters", async () => {
    expect((await get("/v1/screenings")).body.date).toBe(await helsinkiToday(db));
    expect((await get("/v1/screenings?date=10.10.2026")).status).toBe(400);
    expect((await get("/v1/screenings?after=25:00")).status).toBe(400);
    expect((await get("/v1/screenings?limit=0")).status).toBe(400);
    expect((await get("/v1/screenings?cursor=bm9wZQ")).body).toEqual({ error: "invalid cursor" });
  });

  it("rejects overlong text and ids, and unknown tags", async () => {
    const long = "a".repeat(201);
    expect((await get(`/v1/screenings?city=${long}`)).status).toBe(400);
    expect((await get(`/v1/screenings?venue=${long}`)).status).toBe(400);
    expect((await get(`/v1/screenings?film=${long}`)).status).toBe(400);
    expect((await get(`/v1/screenings?cursor=${long}`)).status).toBe(400);
    expect((await get(`/v1/venues?city=${long}`)).status).toBe(400);
    expect((await get(`/v1/films/search?q=${long}`)).status).toBe(400);
    expect((await get(`/v1/films/${long}`)).status).toBe(400);
    expect((await get("/v1/films/playing?tag=klassikko")).status).toBe(400);
    expect(
      (await get("/v1/films/openings?from=2026-10-09&to=2026-10-12&excludeTag=x")).status,
    ).toBe(400);
  });
});

describe("films", () => {
  it("lists films opening in a range, with the day", async () => {
    const { status, body } = await get("/v1/films/openings?from=2026-10-09&to=2026-10-12");
    expect(status).toBe(200);
    // No Finnish premiere date: the film opens on its first screening with us.
    expect(body).toEqual([
      {
        film: expect.objectContaining({ id: "tmdb:100", kind: "film" }),
        opening: "2026-10-10",
        firstShowing: "2026-10-10",
        finnishPremiere: null,
      },
    ]);
    // A film first shown before the range is not new in it.
    expect((await get("/v1/films/openings?from=2026-10-11&to=2026-10-12")).body).toEqual([]);
    // Only films still playing in a range: tmdb:100 plays on the 10th and 11th, not later.
    const playing = "/v1/films/openings?from=2026-10-09&to=2026-10-12&playingFrom=";
    expect((await get(`${playing}2026-10-11&playingTo=2026-10-17`)).body).toHaveLength(1);
    expect((await get(`${playing}2026-10-12&playingTo=2026-10-17`)).body).toEqual([]);
    expect((await get(`${playing}2026-10-12`)).status).toBe(400);
    expect((await get("/v1/films/openings?from=2026-10-12&to=2026-10-09")).status).toBe(400);
    expect((await get("/v1/films/openings?from=2026-01-01&to=2026-12-31")).status).toBe(400);
  });

  it("opens a film on its Finnish premiere date when TMDB knows it", async () => {
    const premiere = (date: string | null) =>
      db
        .updateTable("films")
        .set({ finnishReleaseDate: date })
        .where("id", "=", "tmdb:100")
        .execute();
    try {
      // Premiered long ago (The Substance, 2024): not new, whatever our first screening says.
      await premiere("2024-09-27");
      expect((await get("/v1/films/openings?from=2026-10-09&to=2026-10-12")).body).toEqual([]);
      // Premiering inside the range: it opens then, though screenings started earlier.
      await premiere("2026-10-12");
      const { body } = await get("/v1/films/openings?from=2026-10-11&to=2026-10-13");
      expect(body).toEqual([
        expect.objectContaining({
          opening: "2026-10-12",
          firstShowing: "2026-10-10",
          finnishPremiere: "2026-10-12",
        }),
      ]);
    } finally {
      await premiere(null);
    }
  });

  it("lists films playing in a range, optionally only screenings with a tag", async () => {
    const all = await get("/v1/films/playing?from=2026-10-10&to=2026-10-11");
    expect(all.body).toEqual([
      { film: expect.objectContaining({ id: "tmdb:100" }), nextShowing: "2026-10-10" },
    ]);
    const byDirector = await get("/v1/films/playing?from=2026-10-10&to=2026-10-11&director=7");
    expect(byDirector.body.map((f: { film: { id: string } }) => f.film.id)).toEqual(["tmdb:100"]);
    const bySeries = await get("/v1/films/playing?from=2026-10-10&to=2026-10-11&collection=8");
    expect(bySeries.body).toHaveLength(1);
    expect((await get("/v1/films/playing?from=2026-10-10&to=2026-10-11&director=9")).body).toEqual(
      [],
    );
    expect((await get("/v1/films/playing?director=abc")).status).toBe(400);
    const classics = await get("/v1/films/playing?from=2026-10-10&to=2026-10-11&tag=classic");
    expect(classics.body.map((p: { nextShowing: string }) => p.nextShowing)).toEqual([
      "2026-10-11",
    ]);
    expect((await get("/v1/films/playing?from=2026-10-12&to=2026-10-11")).status).toBe(400);
  });

  it("leaves out films with a screening carrying a tag, within the playing range", async () => {
    const base = "/v1/films/openings?from=2026-10-09&to=2026-10-12&excludeTag=classic";
    expect((await get(base)).body).toEqual([]);
    // The classic screening is on the 11th: playing only on the 10th, the film stays.
    const tenth = await get(`${base}&playingFrom=2026-10-10&playingTo=2026-10-10`);
    expect(tenth.body).toHaveLength(1);
  });

  it("finds films by fuzzy title", async () => {
    const { body } = await get("/v1/films/search?q=testielokva");
    expect(body[0].film).toMatchObject({ id: "tmdb:100", kind: "film" });
    expect(body[0].score).toBeGreaterThan(0.5);
    expect((await get("/v1/films/search?q=x")).status).toBe(400);
    // The fixture's screenings (10–11 October 2026) are behind today's clock.
    expect(body[0]).toMatchObject({ nextShowing: null, lastShowing: "2026-10-11" });
  });

  it("gives each hit its next and last programme day around today (2026-11-29)", async () => {
    const on = (today: string) => searchFilmSummaries(db, "testielokva", 10, today);
    expect((await on("2026-10-10"))[0]).toMatchObject({
      nextShowing: "2026-10-10",
      lastShowing: null,
    });
    expect((await on("2026-10-11"))[0]).toMatchObject({
      nextShowing: "2026-10-11",
      lastShowing: "2026-10-10",
    });
  });

  it("returns a TMDB film with all titles and trailers", async () => {
    const { body } = await get("/v1/films/tmdb:100");
    expect(body).toMatchObject({
      id: "tmdb:100",
      kind: "film",
      tmdbId: 100,
      titles: { fi: "Testielokuva", en: "Test Film" },
      overview: { en: "A film for tests." },
      trailers: [{ site: "YouTube", key: "abc", name: "Trailer" }],
      directors: [{ tmdbId: 7, name: "Testi Ohjaaja" }],
      collection: { tmdbId: 8, name: "Testisarja" },
    });
  });

  it("returns an unmatched listing, or 404", async () => {
    expect((await get("/v1/films/testchain:film:opera")).body).toMatchObject({
      kind: "listing",
      isEvent: true,
      tmdbId: null,
    });
    expect((await get("/v1/films/tmdb:999")).status).toBe(404);
  });

  it("lists where a film plays on a day", async () => {
    const { body } = await get("/v1/films/tmdb:100/screenings?date=2026-10-10&after=20:00");
    expect(ids(body)).toEqual(["2", "3"]);
    expect((await get("/v1/films/tmdb:999/screenings")).status).toBe(404);
  });
});
