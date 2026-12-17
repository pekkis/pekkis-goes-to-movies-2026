import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProviderBatch, isIncomplete } from "@pgtm/model";
import { describe, expect, it } from "vitest";
import type { KaarreRawSnapshot } from "../../../src/providers/kaarre/fetch.ts";
import { parseKaarre } from "../../../src/providers/kaarre/parse.ts";
import { KAARRE_SITES } from "../../../src/providers/kaarre/sites.ts";

const SITE = KAARRE_SITES[0]!;
const HTML = readFileSync(
  join(import.meta.dirname, "../../fixtures/kaarre/kaarre-elokuvat.html"),
  "utf8",
);
const snapshot = (overrides: Partial<KaarreRawSnapshot> = {}): KaarreRawSnapshot => ({
  fetchedAt: "2026-10-07T06:00:00.000Z",
  from: "2026-10-07",
  days: 21,
  html: HTML,
  ...overrides,
});

describe("parseKaarre", () => {
  const batch = parseKaarre(snapshot(), SITE);
  const listing = (title: string) => batch.listings.find((l) => l.title.fi === title)!;
  const shows = (title: string) =>
    batch.screenings.filter((s) => s.listingId === listing(title).id);

  it("produces a valid batch without warnings", () => {
    expect(() => ProviderBatch.parse(batch)).not.toThrow();
    expect(batch.warnings).toEqual([]);
    expect(batch.provider).toMatchObject({ platform: "custom", booking: "door" });
    // The film descriptions below the programme are not read again.
    expect(batch.screenings).toHaveLength(8);
  });

  it("reads rows with or without minutes, and the facts line", () => {
    expect(shows("HETKI ENNEN VALOA").map((s) => s.startsAt)).toEqual([
      "2026-10-07T18:30:00+03:00",
      "2026-10-09T18:00:00+03:00",
      "2026-10-11T18:00:00+03:00",
    ]);
    expect(listing("HETKI ENNEN VALOA")).toMatchObject({ rating: "K-7", runtimeMinutes: 87 });
    expect(listing("PIRJO I SVERIGE").rating).toBe("S");
    expect(shows("PIRJO I SVERIGE")[0]?.price).toMatchObject({ amountCents: 1000 });
  });

  it("marks the dub and the last screening", () => {
    const saari = shows("UNOHDETTU SAARI");
    expect(saari[0]).toMatchObject({ audio: ["fi"], dubbed: true });
    expect(saari.map((s) => s.tags)).toEqual([[], [], ["last-screening"]]);
  });

  it('reads "kiirehdi!" as few seats left, and keeps the note as a raw label', () => {
    const [, hurry] = shows("UNOHDETTU SAARI");
    expect(hurry).toMatchObject({
      availability: "few-left",
      labels: [{ source: "row.note", text: "kiirehdi!" }],
      unmappedLabels: [],
    });
  });

  it('keeps "vielä kerran!" (once more) as a known note (2026-12-17)', () => {
    const html = HTML.replace("kiirehdi!", "vielä kerran!");
    const [, again] = parseKaarre(snapshot({ html }), SITE).screenings.filter(
      (s) => s.listingId === listing("UNOHDETTU SAARI").id,
    );
    expect(again?.unmappedLabels).toEqual([]);
  });

  it("reports a note the label table does not know", () => {
    const html = HTML.replace("kiirehdi!", "kahvitarjoilu");
    const [, coffee] = parseKaarre(snapshot({ html }), SITE).screenings.filter(
      (s) => s.listingId === listing("UNOHDETTU SAARI").id,
    );
    expect(coffee?.unmappedLabels).toEqual(["note:kahvitarjoilu"]);
  });

  it("warns about a row whose weekday fits no date", () => {
    const broken = HTML.replace("Pe 9.10. klo 18", "La 9.10. klo 18");
    const result = parseKaarre(snapshot({ html: broken }), SITE);
    expect(result.warnings.map((w) => w.code)).toEqual(["invalid-row"]);
    expect(isIncomplete(result)).toBe(true);
  });

  it("reads two times on one row as two screenings", () => {
    const html = HTML.replace("La 17.10. klo 15.30", "La 17.10. klo 11.30 ja klo 15.30");
    const saari = parseKaarre(snapshot({ html }), SITE).screenings.filter(
      (s) => s.listingId === listing("UNOHDETTU SAARI").id,
    );
    expect(saari.map((s) => s.startsAt).slice(0, 2)).toEqual([
      "2026-10-17T11:30:00+03:00",
      "2026-10-17T15:30:00+03:00",
    ]);
    expect(saari.flatMap((s) => s.unmappedLabels)).toEqual([]);
  });
});
