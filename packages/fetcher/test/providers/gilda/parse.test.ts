import { ProviderBatch } from "@pgtm/model";
import { describe, expect, it } from "vitest";
import { gildaSubtitles, parseGilda } from "../../../src/providers/gilda/parse.ts";
import type { GildaRawSnapshot } from "../../../src/providers/gilda/raw.ts";
import { GILDA_SITES } from "../../../src/providers/gilda/sites.ts";
import { loadFixture } from "../../fixtures.ts";

const SITE = GILDA_SITES[0]!;

const snapshot = (overrides: Partial<GildaRawSnapshot> = {}): GildaRawSnapshot => ({
  fetchedAt: "2026-10-13T17:28:34.946Z",
  from: "2026-10-13",
  days: 60,
  movies: loadFixture("gilda", "movies.json"),
  posts: loadFixture("gilda", "posts.json"),
  ...overrides,
});

const screening = (batch: ProviderBatch, sourceId: string) => {
  const found = batch.screenings.find((s) => s.sourceId === sourceId);
  if (!found) {
    throw new Error(`No screening ${sourceId}`);
  }
  return found;
};

describe("parseGilda", () => {
  const batch = parseGilda(snapshot(), SITE);

  it("produces a valid batch without warnings", () => {
    expect(() => ProviderBatch.parse(batch)).not.toThrow();
    expect(batch.warnings).toEqual([]);
    expect(batch.provider.platform).toBe("mycloudcinema");
  });

  it("splits venues by screen: Gilda 1-3 in Kamppi, screen 69 is Bio Rex Lasipalatsi", () => {
    expect(screening(batch, "303546").venueId).toBe("gilda:venue:kamppi");
    const odyssey = screening(batch, "303226");
    expect(odyssey.venueId).toBe("gilda:venue:lasipalatsi");
    // "(K-18)" in the screen name is the house's door policy: a hall limit, not a rating.
    expect(odyssey.ageLimit).toBe("K-18");
    expect(batch.auditoriums.find((a) => a.id === odyssey.auditoriumId)).toMatchObject({
      name: "Bio Rex Lasipalatsi",
      ageLimit: "K-18",
    });
  });

  it("reads Helsinki time and the programme day from the UTC show time", () => {
    expect(screening(batch, "303546")).toMatchObject({
      startsAt: "2026-10-15T20:00:00+03:00",
      businessDate: "2026-10-15",
      subtitles: { kind: "languages", languages: ["fi", "sv"] },
      dubbed: false,
    });
  });

  it("strips format and series prefixes from titles, by the shared and site rules", () => {
    const titles = batch.listings.map((l) => l.title.fi);
    expect(titles).toContain("The Odyssey");
    expect(titles).toContain("Järki ja Tunteet");
    expect(screening(batch, "303226").presentation.projection).toBe("70mm");
    expect(screening(batch, "303136").tags).toEqual(["senior"]);
  });

  it("treats album listening sessions as events with no dialogue", () => {
    const album = screening(batch, "303354");
    expect(album.audio).toEqual(["zxx"]);
    expect(batch.listings.find((l) => l.id === album.listingId)?.kind).toBe("event");
  });

  it("treats an anniversary special as an event whatever its style (2026-10-31)", () => {
    // The film behind show 303234 has the style "Ei tekstitystä", as two album sessions had.
    const name = "My Bloody Valentine 'Loveless' (35th Anniversary)";
    const movies = JSON.parse(JSON.stringify(loadFixture("gilda", "movies.json"))) as {
      fi: {
        data: { movie_name: string; show_times: { show_time_id: number; movie_name: string }[] }[];
      };
    };
    for (const m of movies.fi.data) {
      if (m.show_times.some((t) => t.show_time_id === 303234)) {
        m.movie_name = name;
        m.show_times.forEach((t) => (t.movie_name = name));
      }
    }
    const result = parseGilda(snapshot({ movies }), SITE);
    const show = screening(result, "303234");
    expect(result.listings.find((l) => l.id === show.listingId)?.kind).toBe("event");
  });

  it("makes a Royal Ballet screening event cinema in its series (2026-12-13)", () => {
    const name = "The Royal Ballet: Pähkinänsärkijä";
    const movies = JSON.parse(JSON.stringify(loadFixture("gilda", "movies.json"))) as {
      fi: {
        data: { movie_name: string; show_times: { show_time_id: number; movie_name: string }[] }[];
      };
    };
    const film = movies.fi.data.find((m) => m.show_times.some((t) => t.show_time_id === 303234))!;
    film.movie_name = name;
    film.show_times.forEach((t) => (t.movie_name = name));
    const result = parseGilda(snapshot({ movies }), SITE);
    const show = screening(result, "303234");
    expect(show).toMatchObject({ series: ["The Royal Ballet"], tags: ["event-cinema"] });
    expect(result.listings.find((l) => l.id === show.listingId)).toMatchObject({
      title: { fi: "Pähkinänsärkijä" },
      kind: "event",
    });
  });

  it('reads several language codes in one field: "fi en" (2026-11-02)', () => {
    const movies = JSON.parse(JSON.stringify(loadFixture("gilda", "movies.json"))) as {
      fi: { data: { show_times: { show_time_id: number; audio_lang?: string }[] }[] };
    };
    for (const t of movies.fi.data.flatMap((m) => m.show_times)) {
      if (t.show_time_id === 303234) {
        t.audio_lang = "fi en";
      }
    }
    const show = screening(parseGilda(snapshot({ movies }), SITE), "303234");
    expect(show.audio).toEqual(["fi", "en"]);
    expect(show.unmappedLabels).toEqual([]);
  });

  it('reads "-" as no subtitles only when the style says so', () => {
    expect(screening(batch, "303234").subtitles).toEqual({ kind: "none" });
    expect(screening(batch, "303560").subtitles).toEqual({ kind: "unknown" });
    expect(gildaSubtitles("SE", "Tekstitetty")).toEqual({ kind: "languages", languages: ["sv"] });
  });

  it("skips private bookings and press screenings (2026-12-13)", () => {
    const movies = JSON.parse(JSON.stringify(loadFixture("gilda", "movies.json"))) as {
      fi: {
        data: { movie_name: string; show_times: { show_time_id: number; movie_name: string }[] }[];
      };
    };
    const [first, second] = movies.fi.data;
    for (const [film, name] of [
      [first!, "Yksityistilaisuus"],
      [second!, "Lehdistönäytös"],
    ] as const) {
      film.movie_name = name;
      film.show_times.forEach((t) => (t.movie_name = name));
    }
    const ids = new Set(
      [...first!.show_times, ...second!.show_times].map((t) => String(t.show_time_id)),
    );
    const result = parseGilda(snapshot({ movies }), SITE);
    expect(result.warnings).toEqual([]);
    expect(result.screenings.filter((s) => ids.has(s.sourceId))).toEqual([]);
    expect(result.screenings.length).toBeGreaterThan(0);
  });

  it("skips hidden and deleted shows", () => {
    expect(batch.screenings.find((s) => s.sourceId === "303514")).toBeUndefined();
  });

  it("links to the film's own page when the site has one, else to the programme", () => {
    expect(screening(batch, "303234").ticketUrl).toBe(
      "https://www.gilda.fi/elokuva/bram-stokers-dracula/",
    );
    expect(screening(batch, "303546").ticketUrl).toBe("https://www.gilda.fi/elokuvat/");
  });

  it("carries the film's IMDb id for exact TMDB matching", () => {
    const listing = batch.listings.find((l) => l.id === screening(batch, "303546").listingId);
    expect(listing?.imdbId).toMatch(/^tt\d+$/);
  });
});

describe("parseGilda robustness", () => {
  const movies = loadFixture("gilda", "movies.json") as {
    fi: { data: { show_times: Record<string, unknown>[] }[] };
  };

  it("warns about a screen no venue owns instead of guessing", () => {
    const edited = structuredClone(movies);
    edited.fi.data[0]!.show_times[0]!["cinema_screen_id"] = 99;
    const batch = parseGilda(snapshot({ movies: edited }), SITE);
    expect(batch.warnings.map((w) => w.code)).toEqual(["unclaimed-screen"]);
  });

  it("marks a show whose sales are closed as not bookable, without a link", () => {
    const edited = structuredClone(movies);
    const show = edited.fi.data[0]!.show_times[0]!;
    show["allow_purchases"] = false;
    const batch = parseGilda(snapshot({ movies: edited }), SITE);
    const s = screening(batch, String(show["show_time_id"]));
    expect(s.availability).toBe("not-bookable");
    expect(s).not.toHaveProperty("ticketUrl");
  });

  it("keeps only shows inside the window", () => {
    const batch = parseGilda(snapshot({ days: 7 }), SITE);
    expect(batch.screenings.every((s) => s.businessDate <= "2026-10-19")).toBe(true);
    expect(batch.screenings.length).toBeGreaterThan(0);
  });
});
