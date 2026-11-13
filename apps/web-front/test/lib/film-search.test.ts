import { describe, expect, it } from "vite-plus/test";
import { hitDetail, hitPath, hitWhen, queryOf } from "../../src/lib/film-search.ts";
import { screening } from "../fixtures.ts";

const summary = (over: Partial<ReturnType<typeof screening>["film"]> = {}) => ({
  ...screening().film,
  ...over,
});

describe("the film search (2026-11-29)", () => {
  it("searches with two to a hundred characters, trimmed", () => {
    expect(queryOf("  la ")).toBe("la");
    expect(queryOf("l")).toBeUndefined();
    expect(queryOf("x".repeat(101))).toBeUndefined();
    expect(queryOf(null)).toBeUndefined();
  });

  it("leads to a TMDB film's page, or to the search page for a listing without one", () => {
    expect(hitPath({ film: summary({ id: "tmdb:1450460", title: "Lapin sota" }) })).toBe(
      "/fi/elokuvat/lapin-sota-1450460",
    );
    expect(
      hitPath({ film: summary({ id: "finnkino:film:HO1", title: "Muistojeni kahvila" }) }),
    ).toBe("/fi/haku?elokuva=Muistojeni%20kahvila");
  });

  it("says when: the next showing, else the last one, else that none is known", () => {
    expect(hitWhen({ nextShowing: "2026-12-04", lastShowing: "2026-11-12" })).toBe(
      "seuraava näytös pe 4.12.",
    );
    expect(hitWhen({ nextShowing: null, lastShowing: "2026-11-12" })).toBe(
      "viimeksi esitetty to 12.11.",
    );
    expect(hitWhen({ nextShowing: null, lastShowing: null })).toBe("ei näytöksiä tiedossa");
  });

  it("details the original title when it differs, and the year", () => {
    expect(
      hitDetail({ film: summary({ title: "Sysimetsä", originalTitle: "Wildwood", year: 2026 }) }),
    ).toBe("Wildwood · 2026");
    expect(
      hitDetail({
        film: summary({ title: "Lapin sota", originalTitle: "Lapin sota", year: null }),
      }),
    ).toBeUndefined();
  });
});
