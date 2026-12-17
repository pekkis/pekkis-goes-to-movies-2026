import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProviderBatch, isIncomplete } from "@pgtm/model";
import { describe, expect, it } from "vitest";
import type { TervakoskiRawSnapshot } from "../../../src/providers/tervakoski/fetch.ts";
import { parseTervakoski } from "../../../src/providers/tervakoski/parse.ts";
import { TERVAKOSKI_SITES } from "../../../src/providers/tervakoski/sites.ts";

const SITE = TERVAKOSKI_SITES[0]!;
const HTML = readFileSync(
  join(import.meta.dirname, "../../fixtures/tervakoski/tervakoski-ohjelmisto.html"),
  "utf8",
);
const snapshot = (overrides: Partial<TervakoskiRawSnapshot> = {}): TervakoskiRawSnapshot => ({
  fetchedAt: "2026-10-14T06:00:00.000Z",
  from: "2026-10-14",
  days: 7,
  html: HTML,
  ...overrides,
});

describe("parseTervakoski", () => {
  const batch = parseTervakoski(snapshot(), SITE);
  const listing = (title: string) => batch.listings.find((l) => l.title.fi === title)!;

  it("produces a valid batch without warnings", () => {
    expect(() => ProviderBatch.parse(batch)).not.toThrow();
    expect(batch.warnings).toEqual([]);
    expect(batch.provider).toMatchObject({ platform: "custom", booking: "door" });
    expect(batch.screenings.map((s) => s.startsAt)).toEqual([
      "2026-10-14T17:00:00+03:00",
      "2026-10-14T19:00:00+03:00",
      "2026-10-15T17:00:00+03:00",
      "2026-10-15T19:15:00+03:00",
      "2026-10-16T17:00:00+03:00",
      "2026-10-16T18:30:00+03:00",
    ]);
  });

  it("reads the title, the rating, the runtime and the price from the row", () => {
    expect(listing("Pirjo i Sverige")).toMatchObject({ rating: "S", runtimeMinutes: 88 });
    expect(listing("Kerro kaikille")).toMatchObject({ rating: "K-12", runtimeMinutes: 112 });
    expect(batch.screenings[0]?.price).toMatchObject({ amountCents: 1000 });
    expect(batch.screenings[4]?.price).toMatchObject({ amountCents: 900 });
  });

  it("marks the Finnish-dubbed print", () => {
    const saari = batch.screenings.find((s) => s.listingId === listing("Unohdettu saari").id);
    expect(saari).toMatchObject({ audio: ["fi"], dubbed: true });
    expect(batch.screenings[0]?.dubbed).toBeUndefined();
  });

  it("skips a private event quietly, and reads a runtime after a stray comma (2026-10-17)", () => {
    const html = HTML.replace(
      /Klo 19\.00 &#8211;\s*<a href="#h-kerro-kaikille"[^>]*\s*>Kerro kaikille \(K12\),<\/a\s*>\s*Kotimainen, draama, kesto 1t 52 min/,
      "Klo 19.00 &#8211; Yksityistilaisuus</p><p>Klo 20.00 &#8211; Kerro kaikille (K12), kotimainen, kesto, 1t 52 min",
    );
    expect(html).not.toBe(HTML);
    const result = parseTervakoski(snapshot({ html }), SITE);
    expect(result.warnings).toEqual([]);
    expect(result.screenings.map((s) => s.startsAt)).toContain("2026-10-14T20:00:00+03:00");
    expect(result.screenings.map((s) => s.startsAt)).not.toContain("2026-10-14T19:00:00+03:00");
    expect(result.listings.find((l) => l.title.fi === "Kerro kaikille")?.runtimeMinutes).toBe(112);
  });

  it('skips a slot whose film is announced later: "Klo 19.00 – TULOSSA!" (2026-11-29)', () => {
    const html = HTML.replace(
      '<p class="wp-block-paragraph"><strong>Keskiviikko 14.10.</strong></p>',
      '<p class="wp-block-paragraph"><strong>Keskiviikko 14.10.</strong></p><p>Klo 21.00 &#8211; TULOSSA!</p>',
    );
    expect(html).not.toBe(HTML);
    const result = parseTervakoski(snapshot({ html }), SITE);
    expect(result.warnings).toEqual([]);
    expect(result.screenings).toHaveLength(parseTervakoski(snapshot(), SITE).screenings.length);
  });

  it("reads a row whose age limit is not set yet, leaving the rating unknown (2026-10-31)", () => {
    const html = HTML.replace(
      /Klo 19\.00 &#8211;\s*<a href="#h-kerro-kaikille"[^>]*\s*>Kerro kaikille \(K12\),<\/a\s*>/,
      "Klo 19.00 &#8211; Ebenezer: Saiturin joulu (Ikäraja ei viellä tiedossa), fantasia,",
    );
    expect(html).not.toBe(HTML);
    const result = parseTervakoski(snapshot({ html }), SITE);
    expect(result.warnings).toEqual([]);
    const ebenezer = result.listings.find((l) => l.title.fi === "Ebenezer: Saiturin joulu");
    expect(ebenezer).toBeDefined();
    expect(ebenezer?.rating).toBeUndefined();
    expect(result.screenings.flatMap((s) => s.unmappedLabels)).toEqual([]);
  });

  it("warns about a day whose weekday fits no date", () => {
    const broken = HTML.replace("Keskiviikko 14.10.", "Tiistai 14.10.");
    const result = parseTervakoski(snapshot({ html: broken }), SITE);
    expect(result.warnings.map((w) => w.code)).toEqual(["invalid-row"]);
    expect(isIncomplete(result)).toBe(true);
  });

  it("reads a row with no rating at all, and a price without the euro sign (2026-12-17)", () => {
    const html = HTML.replace(
      /<a href="#h-pirjo-i-sverige"[^>]*\s*>Pirjo i Sverige \(S\),<\/a\s*>\s*kotimainen, komedia, koko perheen elokuva, kesto 1 t 28 min, lippu 10,00 €/,
      "Cancel 2, kotimainen, komedia, toiminta, kesto 1 t 30 min, lippu 10,00",
    );
    expect(html).not.toBe(HTML);
    const result = parseTervakoski(snapshot({ html }), SITE);
    expect(result.warnings).toEqual([]);
    const cancel = result.listings.find((l) => l.title.fi === "Cancel 2");
    expect(cancel).toMatchObject({ runtimeMinutes: 90 });
    expect(cancel?.rating).toBeUndefined();
    const show = result.screenings.find((s) => s.listingId === cancel?.id);
    expect(show).toMatchObject({ price: { amountCents: 1000 }, unmappedLabels: [] });
  });

  it('reads "(K?)" as a rating not yet known (2026-12-08)', () => {
    const html = HTML.replace("Pirjo i Sverige (S),", "Pirjo i Sverige (K?),");
    expect(html).not.toBe(HTML);
    const result = parseTervakoski(snapshot({ html }), SITE);
    expect(result.warnings).toEqual([]);
    expect(result.listings.find((l) => l.title.fi === "Pirjo i Sverige")?.rating).toBeUndefined();
    expect(result.screenings.flatMap((s) => s.unmappedLabels)).toEqual([]);
  });
});
