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

  it("reads a plain title above the rows, past a teaser and a note (2026-12-21)", () => {
    const html = `<h2>Elokuvateatteri Kaarteen viikon elokuvaesitysten esitysajat</h2>
      <p>BILLIE MAAILMOJEN V&Auml;LISS&Auml; (dub.)<br />Su 20.12. klo 15<br />La 2.1. klo 15.30<br />
        Ik&auml;raja K7, liput 10 &euro;, kesto 1 h 49 min</p>
      <p>Jouluinen Event Cinema -n&auml;yt&ouml;s!<br />P&Auml;HKIN&Auml;NS&Auml;RKIJ&Auml; -baletti&nbsp;<br />
        (Hamburg ballett / Tshaikovski)<br />Su 20.12. klo 18<br />Ei ik&auml;rajaa, liput 23 &euro;, kesto 2 h</p>
      <p>La 19.12. klo 16</p>`;
    const result = parseKaarre(snapshot({ html, from: "2026-12-19" }), SITE);
    expect(result.listings[0]).toMatchObject({
      title: { fi: "BILLIE MAAILMOJEN VÄLISSÄ" },
      runtimeMinutes: 109,
    });
    expect(result.listings[1]?.title.fi).toMatch(/^PÄHKINÄNSÄRKIJÄ/);
    expect(result.screenings.map((s) => s.startsAt)).toEqual([
      "2026-12-20T15:00:00+02:00",
      "2026-12-20T18:00:00+02:00",
      "2027-01-02T15:30:00+02:00",
    ]);
    // A row with no line above it has no title.
    expect(result.warnings.map((w) => w.message)).toEqual([expect.stringMatching(/^1 /)]);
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
