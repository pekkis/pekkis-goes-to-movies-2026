import { describe, expect, it } from "vite-plus/test";
import { parseBbox } from "../../src/api/params.ts";
import { toHelsinkiIso } from "@pgtm/model/time";
import { toFilmSummary } from "../../src/queries/common.ts";
import { upcomingFirst } from "../../src/queries/films.ts";
import { decodeCursor, encodeCursor } from "../../src/queries/screenings.ts";

describe("toHelsinkiIso", () => {
  it("uses the summer and winter offsets", () => {
    expect(toHelsinkiIso(new Date("2026-10-10T15:00:00Z"))).toBe("2026-10-10T18:00:00+03:00");
    expect(toHelsinkiIso(new Date("2026-12-24T22:30:00Z"))).toBe("2026-12-25T00:30:00+02:00");
  });
});

describe("parseBbox", () => {
  it("reads minLon,minLat,maxLon,maxLat", () => {
    expect(parseBbox("24.5,60.1,25.3,60.4")).toEqual({
      minLon: 24.5,
      minLat: 60.1,
      maxLon: 25.3,
      maxLat: 60.4,
    });
  });

  it("rejects inverted, short and out-of-range boxes", () => {
    expect(parseBbox("25.3,60.4,24.5,60.1")).toBeUndefined();
    expect(parseBbox("1,2,3")).toBeUndefined();
    expect(parseBbox("24,95,25,96")).toBeUndefined();
  });
});

describe("cursor", () => {
  it("round-trips and rejects garbage", () => {
    const cursor = { startsAt: "2026-10-10T15:00:00.000Z", id: "finnkino:show:1" };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    expect(decodeCursor("bm9wZQ")).toBeUndefined();
  });
});

describe("toFilmSummary", () => {
  const unmatched = {
    ratings: [],
    filmId: null,
    listingId: "biosavoy:film:bortglomda",
    listingKind: "film",
    listingTitleFi: null,
    listingTitleSv: "BORTGLÖMDA ÖN",
    listingTitleEn: null,
    listingOriginalTitle: null,
    listingYear: null,
    listingRuntime: null,
    listingRating: null,
    listingGenres: ["Draama"],
    filmTitleFi: null,
    filmTitleEn: null,
    filmOriginalTitle: null,
    filmReleaseDate: null,
    filmRuntime: null,
    filmRating: null,
    filmPosterPath: null,
    filmGenres: null,
  };

  it("carries genres: TMDB's for a film, the cinema's for a listing (2026-11-29)", () => {
    expect(toFilmSummary(unmatched).genres).toEqual(["Draama"]);
    expect(
      toFilmSummary({ ...unmatched, filmId: "tmdb:1", filmGenres: ["Kauhu", "Trilleri"] }).genres,
    ).toEqual(["Kauhu", "Trilleri"]);
  });

  it("titles a Swedish-only listing in Swedish, not by its id", () => {
    expect(toFilmSummary(unmatched).title).toBe("BORTGLÖMDA ÖN");
  });
});

describe("upcomingFirst", () => {
  it("puts films with something coming first, each group in its own order (2026-11-29)", () => {
    const hits = [
      { id: "old namesake", nextShowing: null },
      { id: "playing", nextShowing: "2026-12-04" },
      { id: "older", nextShowing: null },
      { id: "also playing", nextShowing: "2026-11-30" },
    ];
    expect(upcomingFirst(hits).map((h) => h.id)).toEqual([
      "playing",
      "also playing",
      "old namesake",
      "older",
    ]);
  });
});
