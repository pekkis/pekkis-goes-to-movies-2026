import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProviderBatch, isIncomplete } from "@pgtm/model";
import { describe, expect, it } from "vitest";
import type { KinoRioRawSnapshot } from "../../../src/providers/kinorio/fetch.ts";
import { parseKinoRio } from "../../../src/providers/kinorio/parse.ts";
import { KINORIO_SITES } from "../../../src/providers/kinorio/sites.ts";

const SITE = KINORIO_SITES[0]!;
const HTML = readFileSync(
  join(import.meta.dirname, "../../fixtures/kinorio/kinorio-etusivu.html"),
  "utf8",
);
const snapshot = (overrides: Partial<KinoRioRawSnapshot> = {}): KinoRioRawSnapshot => ({
  fetchedAt: "2026-12-30T14:00:00.000Z",
  from: "2026-12-30",
  days: 7,
  html: HTML,
  ...overrides,
});

describe("parseKinoRio", () => {
  const batch = parseKinoRio(snapshot(), SITE);
  const listing = (title: string) => batch.listings.find((l) => l.title.fi === title)!;
  const shows = (title: string) =>
    batch.screenings.filter((s) => s.listingId === listing(title).id);

  it("produces a valid batch without warnings", () => {
    expect(() => ProviderBatch.parse(batch)).not.toThrow();
    expect(batch.warnings).toEqual([]);
    expect(batch.provider).toMatchObject({ platform: "custom", booking: "door" });
    // One listing per block; a note in bold is never a title (2026-12-28).
    expect(batch.listings.map((l) => l.title.fi).toSorted()).toEqual([
      "Angry Birds -elokuva 3",
      "Avengers: Doomsday",
      "Jumanji: Open World",
      "Katti hatussa",
      "Lex Julia",
    ]);
  });

  it("reads the rows over the new year, and the facts beside them", () => {
    expect(shows("Lex Julia").map((s) => s.startsAt)).toEqual([
      "2027-01-01T17:00:00+02:00",
      "2027-01-03T14:00:00+02:00",
      "2027-01-05T19:00:00+02:00",
    ]);
    expect(listing("Lex Julia")).toMatchObject({ runtimeMinutes: 97, rating: "K-12" });
    expect(shows("Lex Julia")[0]).toMatchObject({
      price: { amountCents: 1600 },
      presentation: { dimension: "2d" },
      tags: [],
    });
  });

  it("reads a 3D price as 3D screenings", () => {
    expect(shows("Avengers: Doomsday")[0]).toMatchObject({
      price: { amountCents: 1700 },
      presentation: { dimension: "3d" },
    });
  });

  it('reads the Finnish dub from "suomeksi puhuttu piirroselokuva"', () => {
    expect(shows("Angry Birds -elokuva 3")[0]).toMatchObject({ audio: ["fi"], dubbed: true });
    expect(shows("Lex Julia")[0]?.dubbed).toBeUndefined();
  });

  it('tags every row under "viimeiset esitykset", only the last under "viimeinen esitys"', () => {
    expect(shows("Jumanji: Open World").map((s) => s.tags)).toEqual([
      ["last-screening"],
      ["last-screening"],
    ]);
    expect(shows("Jumanji: Open World")[0]?.labels).toEqual([
      { source: "block.note", text: "viimeiset esitykset" },
    ]);
    const tagsUnder = (note: string) =>
      parseKinoRio(snapshot({ html: HTML.replace("viimeiset esitykset", note) }), SITE)
        .screenings.filter((s) => s.listingId === listing("Jumanji: Open World").id)
        .map((s) => s.tags);
    // The block's last row, 6.1., is outside the week.
    expect(tagsUnder("viimeinen esitys")).toEqual([[], []]);
    expect(shows("Katti hatussa").map((s) => s.tags)).toEqual([["last-screening"]]);
    // The film's premiere is not every row's.
    expect(tagsUnder("Suomen ensi-ilta")).toEqual([[], []]);
  });

  it("warns when the film blocks are gone", () => {
    const result = parseKinoRio(
      snapshot({ html: HTML.replaceAll("kr-front-movie", "another-theme") }),
      SITE,
    );
    expect(result.warnings.map((w) => w.code)).toEqual(["invalid-response"]);
    expect(isIncomplete(result)).toBe(true);
  });

  it("warns about a row whose weekday fits no date", () => {
    const broken = HTML.replace("Ke 30.12. klo 19.30", "La 30.12. klo 19.30");
    const result = parseKinoRio(snapshot({ html: broken }), SITE);
    expect(result.warnings.map((w) => w.code)).toEqual(["invalid-row"]);
    expect(isIncomplete(result)).toBe(true);
  });
});
