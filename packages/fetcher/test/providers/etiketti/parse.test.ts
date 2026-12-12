import { ProviderBatch } from "@pgtm/model";
import { describe, expect, it } from "vitest";
import { noCache, type JsonCache } from "../../../src/lib/cache.ts";
import type { HttpClient } from "../../../src/lib/http.ts";
import {
  loadShowtimes,
  MIN_INTERVAL_MS,
  sharedShowtimes,
  SHOWTIMES_URL,
  siteSnapshot,
  type Showtimes,
} from "../../../src/providers/etiketti/fetch.ts";
import { parseEtiketti, roomName } from "../../../src/providers/etiketti/parse.ts";
import {
  ETIKETTI_SITES,
  withUtm,
  type EtikettiSite,
} from "../../../src/providers/etiketti/sites.ts";
import { loadFixture } from "../../fixtures.ts";

const site = (provider: string): EtikettiSite => {
  const found = ETIKETTI_SITES.find((s) => s.provider === provider);
  if (!found) {
    throw new Error(`No site ${provider}`);
  }
  return found;
};

/** Trimmed rows of the API's response of 2026-12-12. */
const showtimes = (): Showtimes => ({
  fetchedAt: "2026-12-12T13:18:26.000Z",
  data: (loadFixture("etiketti", "showtimes.json") as { data: unknown[] }).data,
});

const parse = (provider: string, data: Showtimes = showtimes()) => {
  const batch = parseEtiketti(
    siteSnapshot(data, site(provider), { from: "2026-12-12", days: 8 }),
    site(provider),
  );
  expect(() => ProviderBatch.parse(batch)).not.toThrow();
  return batch;
};

const show = (provider: string, showId: string) => {
  const found = parse(provider).screenings.find((s) => s.sourceId === showId);
  if (!found) {
    throw new Error(`No show ${showId}`);
  }
  return found;
};

describe("eTiketti API", () => {
  it("keeps a site's own rows and the old ids: venue by theaterId, show and film ids", () => {
    const batch = parse("kotkanleffat");
    expect(batch.warnings).toEqual([]);
    expect(batch.screenings.every((s) => s.provider === "kotkanleffat")).toBe(true);
    const lapinSota = show("kotkanleffat", "57424");
    expect(lapinSota).toMatchObject({
      id: "kotkanleffat:show:57424",
      venueId: "kotkanleffat:venue:trio-123",
      auditoriumId: "kotkanleffat:screen:trio-123-trio-1",
      listingId: "kotkanleffat:film:3203",
      startsAt: "2026-12-12T15:45:00+02:00",
      endsAt: "2026-12-12T18:23:00+02:00",
      businessDate: "2026-12-12",
      audio: ["fi"],
      subtitles: { kind: "none" },
      availability: "available",
      price: { amountCents: 1600, currency: "EUR" },
      unmappedLabels: [],
    });
    expect(show("kotkanleffat", "57421").venueId).toBe("kotkanleffat:venue:kinopalatsi");
    expect(batch.listings.find((l) => l.sourceId === "3203")).toMatchObject({
      title: { fi: "Lapin sota" },
      runtimeMinutes: 158,
      rating: "K-16",
      genres: ["Draama", "Sota"],
      kind: "film",
    });
  });

  it("copies ticket links and the homepage with our utm_source, as eTiketti's terms ask", () => {
    expect(show("kotkanleffat", "57424").ticketUrl).toBe(
      "https://kotkanleffat.fi/salikartta?id=57424&utm_source=pekkisgoestomovies",
    );
    expect(parse("kotkanleffat").provider.homepage).toBe(
      "https://kotkanleffat.fi/?utm_source=pekkisgoestomovies",
    );
    expect(withUtm("https://a.fi/x?utm_source=other&b=1")).toBe(
      "https://a.fi/x?utm_source=pekkisgoestomovies&b=1",
    );
  });

  it("passes the IMDb id on to matching, and reads 3D from the dimension", () => {
    expect(
      parse("kotkanleffat").listings.find((l) => l.title.fi === "Violent Night 2")?.imdbId,
    ).toMatch(/^tt\d+$/);
    // "Avengers: Doomsday 3D": the version marker leaves the title.
    const avengers = show("kotkanleffat", "57125");
    expect(avengers.presentation.dimension).toBe("3d");
    expect(parse("kotkanleffat").listings.find((l) => l.id === avengers.listingId)?.title.fi).toBe(
      "Avengers: Doomsday",
    );
  });

  it("reads tags through the label table: last screening, few left, a Finnish dub, a strand", () => {
    expect(show("kotkanleffat", "57441").tags).toContain("last-screening");
    expect(show("kinopirtti", "54622")).toMatchObject({
      availability: "few-left",
      audio: ["fi"],
      dubbed: true,
      labels: [
        { source: "etiketti.tag", text: "Puhuttu suomeksi" },
        { source: "etiketti.tag", text: "Kiirehdi" },
      ],
    });
    expect(show("kinopirtti", "54617").series).toEqual(["Neulekino"]);
    expect(show("elokuvateatteristar", "80900")).toMatchObject({ audio: ["fi"], dubbed: true });
  });

  it("maps the seat status", () => {
    expect(show("biorexkokkola", "54626").availability).toBe("sold-out");
    expect(show("leffabuumi", "57688").availability).toBe("few-left");
    expect(show("leffabuumi", "57808").venueId).toBe("leffabuumi:venue:ritz");
  });

  it("makes event cinema of the type, and a cinema's strand of a type and title prefix", () => {
    const opera = show("studio123kouvola", "54539");
    expect(opera.tags).toContain("event-cinema");
    expect(parse("studio123kouvola").listings[0]?.kind).toBe("event");
    const keKino = show("studio123jarvenpaa", "55949");
    expect(keKino.series).toEqual(["Ke-Kino"]);
    expect(parse("studio123jarvenpaa").listings[0]?.title.fi).toBe("Berliinin sankari");
  });

  it("follows the site's quirks: Niagara's unreliable 'no subtitles', its original premiere", () => {
    expect(show("cinemaniagara", "54678").subtitles).toEqual({ kind: "unknown" });
    expect(show("cinemaniagara", "54592").tags).not.toContain("premiere");
  });

  it("warns about a theater no venue claims, and about an unreadable row", () => {
    const data = showtimes();
    const [first] = data.data as Record<string, unknown>[];
    const moved = { ...first, showId: 1, theater: { theaterId: 99, name: "Uusi sali" } };
    const batch = parse("kotkanleffat", {
      ...data,
      data: [...data.data, moved, { clientId: "kotkanleffat", showId: "x" }],
    });
    expect(batch.warnings.map((w) => w.code)).toEqual(["invalid-show", "unclaimed-theater"]);
    expect(batch.warnings[1]?.message).toContain('"99 Uusi sali"');
  });

  it("names rooms in sentence case", () => {
    expect(roomName("VIP-SALI")).toBe("VIP-sali");
    expect(roomName("Kino Iiris")).toBe("Kino Iiris");
  });
});

describe("fetching eTiketti", () => {
  it("makes one GET of the showtimes", async () => {
    const urls: string[] = [];
    const http = {
      getJson: async (url: string) => {
        urls.push(url);
        return { data: [{ clientId: "a" }], meta: {} };
      },
    } as unknown as HttpClient;
    const result = await loadShowtimes(http, () => new Date("2026-12-12T13:00:00Z"));
    expect(urls).toEqual([SHOWTIMES_URL]);
    expect(result).toEqual({ fetchedAt: "2026-12-12T13:00:00.000Z", data: [{ clientId: "a" }] });
  });

  it("shares one request among the sites, and caches it for 45 minutes", async () => {
    let loads = 0;
    const load = async () => {
      loads++;
      return { fetchedAt: "now", data: [] };
    };
    const ages: number[] = [];
    const cache: JsonCache = {
      get: (_key, maxAgeMs, loader) => {
        ages.push(maxAgeMs);
        return noCache.get(_key, maxAgeMs, loader);
      },
    };
    await Promise.all([
      sharedShowtimes(cache, "test-shared", load),
      sharedShowtimes(cache, "test-shared", load),
      sharedShowtimes(cache, "test-shared", load),
    ]);
    expect(loads).toBe(1);
    expect(ages).toEqual([MIN_INTERVAL_MS]);
    expect(MIN_INTERVAL_MS).toBe(45 * 60_000);
  });
});
