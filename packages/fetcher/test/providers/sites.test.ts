import { describe, expect, it } from "vitest";
import { restrictToVenues } from "../../src/providers/adapter.ts";
import { parseNexxo } from "../../src/providers/nexxo/parse.ts";
import type { NexxoRawSnapshot } from "../../src/providers/nexxo/raw.ts";
import { ETIKETTI_SITES } from "../../src/providers/etiketti/sites.ts";
import { GILDA_SITES } from "../../src/providers/gilda/sites.ts";
import { JOHKU_SITES } from "../../src/providers/johku/sites.ts";
import { KINOLA_SITES } from "../../src/providers/kinola/sites.ts";
import { NEXXO_SITES, NexxoSite } from "../../src/providers/nexxo/sites.ts";
import { ADAPTERS, pausedReason, selectAdapters } from "../../src/providers/registry.ts";
import { defineSites } from "../../src/providers/sites.ts";
import { loadFixture } from "../fixtures.ts";

const minimal = (provider: string, slugs: string[]) => ({
  provider,
  name: "Test",
  homepage: "https://example.com",
  programmePath: "/",
  verifiedAt: "2026-10-10",
  venues: slugs.map((slug) => ({ slug, locationId: "1", name: "Kino", city: "Testilä" })),
});

describe("site configs", () => {
  it("has one adapter per Nexxo site with unique ids", () => {
    const ids = ADAPTERS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const site of NEXXO_SITES) {
      expect(ids).toContain(site.provider);
    }
  });

  it("rejects duplicate providers, duplicate slugs and invalid fields", () => {
    expect(() => defineSites(NexxoSite, [minimal("a", ["x"]), minimal("a", ["y"])])).toThrow(
      /Duplicate site provider/,
    );
    expect(() => defineSites(NexxoSite, [minimal("a", ["x", "x"])])).toThrow(
      /Duplicate venue slug/,
    );
    expect(() =>
      defineSites(NexxoSite, [{ ...minimal("a", ["x"]), programmePath: "naytokset" }]),
    ).toThrow();
    expect(() => defineSites(NexxoSite, [minimal("a", ["Ääne koski"])])).toThrow();
  });

  it("requires a source for coordinates and rejects swapped ones", () => {
    const withGeo = (venue: object) => {
      const site = minimal("a", ["x"]);
      return { ...site, venues: [{ ...site.venues[0]!, ...venue }] };
    };
    expect(() => defineSites(NexxoSite, [withGeo({ geo: { lat: 62.2, lon: 25.7 } })])).toThrow(
      /geoSource/,
    );
    expect(() =>
      defineSites(NexxoSite, [withGeo({ geo: { lat: 25.7, lon: 62.2 }, geoSource: "manual" })]),
    ).toThrow();
    expect(() =>
      defineSites(NexxoSite, [withGeo({ geo: { lat: 62.2, lon: 25.7 }, geoSource: "manual" })]),
    ).not.toThrow();
  });

  it("every eTiketti venue has coordinates", () => {
    const missing = ETIKETTI_SITES.flatMap((s) =>
      s.venues.filter((v) => !v.geo).map((v) => `${s.provider}/${v.slug}`),
    );
    expect(missing).toEqual([]);
  });

  it("every Kinola venue has coordinates, and --provider kinola selects all sites", () => {
    // Pop Up Kino screens at changing places, so it has no fixed point on purpose.
    const roaming = new Set(["popup-helsinki"]);
    expect(
      KINOLA_SITES.flatMap((s) => s.venues.filter((v) => !v.geo && !roaming.has(v.slug))),
    ).toEqual([]);
    expect(selectAdapters(["kinola"])?.map((a) => a.id)).toEqual(
      KINOLA_SITES.map((s) => s.provider),
    );
  });

  it("every Johku venue has coordinates, and --provider johku selects all sites", () => {
    expect(JOHKU_SITES.flatMap((s) => s.venues.filter((v) => !v.geo))).toEqual([]);
    expect(selectAdapters(["johku"])?.map((a) => a.id)).toEqual(JOHKU_SITES.map((s) => s.provider));
  });

  it("every Gilda venue has coordinates; --provider mycloudcinema selects all its cinemas", () => {
    expect(GILDA_SITES.flatMap((s) => s.venues.filter((v) => !v.geo))).toEqual([]);
    expect(selectAdapters(["mycloudcinema"])?.map((a) => a.id)).toEqual([
      "biorex",
      "cinemantsala",
      "gilda",
    ]);
  });

  it("gives every eTiketti site its own API client, and every venue a theater id", () => {
    expect(ETIKETTI_SITES).toHaveLength(23);
    const clients = ETIKETTI_SITES.map((s) => s.clientId);
    expect(new Set(clients).size).toBe(clients.length);
    // Cine Nikkilä was not in the API yet (2026-12-12).
    expect(
      ETIKETTI_SITES.flatMap((s) =>
        s.venues.filter((v) => v.theaterId === undefined).map((v) => `${s.provider}/${v.slug}`),
      ),
    ).toEqual(["cine/nikkila"]);
  });

  it("every configured Nexxo venue has coordinates", () => {
    const missing = NEXXO_SITES.flatMap((s) =>
      s.venues.filter((v) => !v.geo).map((v) => `${s.provider}/${v.slug}`),
    );
    expect(missing).toEqual([]);
  });

  it("selects adapters by id or platform, and rejects unknown names", () => {
    expect(selectAdapters(undefined)).toBe(ADAPTERS);
    expect(selectAdapters(["nexxo"])?.map((a) => a.id)).toEqual(NEXXO_SITES.map((s) => s.provider));
    expect(selectAdapters(["biorex", "kinoaurora"])?.map((a) => a.id)).toEqual([
      "biorex",
      "kinoaurora",
    ]);
    expect(selectAdapters(["nope"])).toBeUndefined();
  });
});

describe("restrictToVenues", () => {
  const metso = NEXXO_SITES.find((s) => s.provider === "kinometso")!;
  const batch = parseNexxo(loadFixture("nexxo", "kinometso.json") as NexxoRawSnapshot, metso);

  it("keeps the selected venues and only what they reference", () => {
    const only = restrictToVenues(batch, ["tikkakoski"]);
    expect(only.venues.map((v) => v.id)).toEqual(["kinometso:venue:tikkakoski"]);
    expect(only.screenings.map((s) => s.sourceId)).toEqual(["5088"]);
    expect(only.auditoriums.map((a) => a.venueId)).toEqual(["kinometso:venue:tikkakoski"]);
    expect(only.listings.map((l) => l.sourceId)).toEqual(["901"]);
  });

  it("matches source ids too, and is a no-op without a filter", () => {
    expect(restrictToVenues(batch, ["2:petajavesi"]).venues).toHaveLength(1);
    expect(restrictToVenues(batch, undefined)).toBe(batch);
  });
});

describe("paused platforms", () => {
  it("pulls eTiketti again, through its API (2026-12-12)", () => {
    expect(ADAPTERS.filter((a) => a.platform === "etiketti")).toHaveLength(23);
    expect(selectAdapters(["etiketti"])).toHaveLength(23);
    expect(pausedReason(["savonkinot"])).toBeUndefined();
    expect(pausedReason(["etiketti"])).toBeUndefined();
  });
});
