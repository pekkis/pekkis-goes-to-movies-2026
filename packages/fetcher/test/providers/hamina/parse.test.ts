import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProviderBatch, isIncomplete } from "@pgtm/model";
import { describe, expect, it } from "vite-plus/test";
import type { HaminaRawSnapshot } from "../../../src/providers/hamina/fetch.ts";
import { parseHamina } from "../../../src/providers/hamina/parse.ts";
import { HAMINA_SITES } from "../../../src/providers/hamina/sites.ts";

const SITE = HAMINA_SITES[0]!;
const HTML = readFileSync(
  join(import.meta.dirname, "../../fixtures/hamina/hamina-kino.html"),
  "utf8",
);
const snapshot = (overrides: Partial<HaminaRawSnapshot> = {}): HaminaRawSnapshot => ({
  fetchedAt: "2026-10-14T06:00:00.000Z",
  from: "2026-10-14",
  days: 31,
  html: HTML,
  ...overrides,
});

describe("parseHamina", () => {
  const batch = parseHamina(snapshot(), SITE);
  const show = (id: string) => batch.screenings.find((s) => s.sourceId === id)!;
  const listing = (key: string) => batch.listings.find((l) => l.sourceId === key)!;

  it("produces a valid batch without warnings", () => {
    expect(() => ProviderBatch.parse(batch)).not.toThrow();
    expect(batch.warnings).toEqual([]);
    expect(batch.provider).toMatchObject({ platform: "custom", booking: "door" });
    expect(batch.screenings).toHaveLength(13);
  });

  it("reads the labelled fields, in either way of writing the runtime", () => {
    expect(listing("pirjo-i-sverige")).toMatchObject({
      title: { fi: "Pirjo i Sverige" },
      rating: "S",
      runtimeMinutes: 88,
    });
    expect(listing("unohdettu-saari")).toMatchObject({ rating: "K-7", runtimeMinutes: 109 });
  });

  it("uses the film's price, or the row's own for that showing", () => {
    expect(show("pirjo-i-sverige-202610152000").price).toEqual({
      amountCents: 1100,
      currency: "EUR",
    });
    expect(show("pirjo-i-sverige-202610221500").price).toEqual({
      amountCents: 800,
      currency: "EUR",
    });
  });

  it("reads the version by the page's own legend", () => {
    expect(show("unohdettu-saari-202610141700")).toMatchObject({ dubbed: true, audio: ["fi"] });
    const og = HTML.replace("DUB", "OG");
    const result = parseHamina(snapshot({ html: og }), SITE);
    expect(
      result.screenings.find((s) => s.sourceId === "unohdettu-saari-202610141700"),
    ).toMatchObject({
      dubbed: false,
      audio: [],
      subtitles: { kind: "languages", languages: ["fi"] },
    });
  });

  it('reads "Orig." as the original version (2026-10-17)', () => {
    const orig = HTML.replace("<strong>DUB</strong>", "<strong>Orig.</strong>");
    const result = parseHamina(snapshot({ html: orig }), SITE);
    expect(
      result.screenings.find((s) => s.sourceId === "unohdettu-saari-202610141700"),
    ).toMatchObject({
      dubbed: false,
      subtitles: { kind: "languages", languages: ["fi"] },
      unmappedLabels: [],
    });
  });

  it('reads a row with a doubled dot after the date ("Su 25.10.. Klo 13:00")', () => {
    const doubled = HTML.replace("Pe 16.10. Klo 19:15", "Pe 16.10.. Klo 19:15");
    const result = parseHamina(snapshot({ html: doubled }), SITE);
    expect(result.warnings).toEqual([]);
    expect(result.screenings).toHaveLength(batch.screenings.length);
  });

  it("reads a labelled row without a weekday and skips prose (2026-11-08)", () => {
    const knitting = HTML.replace(
      "Pe 16.10. Klo 19:15<br />",
      "Neulontanäytös 16.10. Klo 19:15<br />”Tule nauttimaan elokuvasta neuloen!”<br />",
    );
    const result = parseHamina(snapshot({ html: knitting }), SITE);
    expect(result.warnings).toEqual([]);
    expect(result.screenings).toHaveLength(batch.screenings.length);
    const shown = result.screenings.find((s) => s.startsAt === "2026-10-16T19:15:00+03:00")!;
    expect(shown.series).toEqual(["Neulontanäytös"]);
  });

  it('reads a row\'s own price without the word "Liput": "Pe 23.10. Klo 15:00 (8€)"', () => {
    const html = HTML.replace("Pe 16.10. Klo 19:15", "Pe 16.10. Klo 19:15 (8€)");
    const result = parseHamina(snapshot({ html }), SITE);
    expect(result.warnings).toEqual([]);
    expect(
      result.screenings.find((s) => s.startsAt === "2026-10-16T19:15:00+03:00")?.price,
    ).toMatchObject({ amountCents: 800 });
  });

  it("reads a note after the time through the labels, and skips dated prose (2026-11-29)", () => {
    const html = HTML.replace(
      "Pe 16.10. Klo 19:15<br />",
      "Pe 16.10. Klo 19:15 (Vapaa pääsy, Pelastakaa lapset ry)<br />" +
        "Lauantaina 16.10.2026 kello 19.15 popcornit ja pillimehu.<br />",
    ).replace("La 17.10. Klo 17:00<br />", "La 17.10. Klo 17:00 (Ennakkonäytös)<br />");
    const result = parseHamina(snapshot({ html }), SITE);
    expect(result.warnings).toEqual([]);
    expect(result.screenings).toHaveLength(batch.screenings.length);
    const at = (startsAt: string) => result.screenings.find((s) => s.startsAt === startsAt)!;
    const free = at("2026-10-16T19:15:00+03:00");
    expect(free.tags).toContain("free");
    expect(free.price).toBeUndefined();
    expect(free.unmappedLabels).toEqual(["note:Pelastakaa lapset ry"]);
    expect(at("2026-10-17T17:00:00+03:00").tags).toContain("preview");
  });

  it("places nothing when the weekday does not fit the date", () => {
    const wrong = HTML.replace(/Ke\s+14\.10\.\s+Klo\s+17:00/, "Ti 14.10. Klo 17:00");
    const result = parseHamina(snapshot({ html: wrong }), SITE);
    expect(result.warnings.map((w) => w.code)).toEqual(["invalid-row"]);
    expect(isIncomplete(result)).toBe(true);
  });

  it("warns when the film blocks are gone", () => {
    const result = parseHamina(snapshot({ html: "<html><body></body></html>" }), SITE);
    expect(result.warnings.map((w) => w.code)).toEqual(["invalid-response"]);
  });
});
