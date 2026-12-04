import { describe, expect, it } from "vite-plus/test";
import {
  applySelection,
  facetCounts,
  NOTHING_CHECKED,
  selectionFromParams,
  setAll,
  timeSlot,
  toggle,
  withSelection,
  type Selection,
} from "../../src/lib/facets.ts";
import { screening } from "../fixtures.ts";

describe("timeSlot", () => {
  it.each([
    ["2026-10-13T10:30:00+03:00", "2026-10-13", "morning"],
    ["2026-10-13T12:00:00+03:00", "2026-10-13", "afternoon"],
    ["2026-10-13T16:59:00+03:00", "2026-10-13", "afternoon"],
    ["2026-10-13T17:00:00+03:00", "2026-10-13", "evening"],
    ["2026-10-13T21:15:00+03:00", "2026-10-13", "late"],
    // After midnight, on the evening before's programme.
    ["2026-10-14T00:30:00+03:00", "2026-10-13", "late"],
  ])("%s (programme day %s) -> %s", (startsAt, businessDate, slot) => {
    expect(timeSlot({ startsAt, businessDate })).toBe(slot);
  });
});

const film = (id: string, title: string, genres = ["Draama"]) => ({
  ...screening().film,
  id,
  title,
  genres,
});
const venue = (id: string, name: string) => ({ id, name, city: "Tampere", geo: null });

// Plevna: Digger 18.00, Lapin sota 21.15; Atlas: Lapin sota 13.00.
const SHOWS = [
  screening({
    id: "1",
    venue: venue("plevna", "Plevna"),
    film: film("digger", "Digger", ["Kauhu", "Komedia"]),
  }),
  screening({
    id: "2",
    startsAt: "2026-10-13T21:15:00+03:00",
    venue: venue("plevna", "Plevna"),
    film: film("lapin", "Lapin sota"),
  }),
  screening({
    id: "3",
    startsAt: "2026-10-13T13:00:00+03:00",
    venue: venue("atlas", "Atlas"),
    film: film("lapin", "Lapin sota"),
  }),
];

const select = (over: Partial<Record<keyof Selection, string[]>>): Selection =>
  ({
    slots: new Set(over.slots ?? []),
    venues: new Set(over.venues ?? []),
    films: new Set(over.films ?? []),
    genres: new Set(over.genres ?? []),
  }) as Selection;

describe("applySelection", () => {
  it("shows everything when nothing is checked", () => {
    expect(applySelection(SHOWS, NOTHING_CHECKED)).toHaveLength(3);
  });

  it("keeps what every facet lets through", () => {
    const ids = (sel: Selection) => applySelection(SHOWS, sel).map((s) => s.id);
    expect(ids(select({ venues: ["plevna"] }))).toEqual(["1", "2"]);
    expect(ids(select({ venues: ["plevna"], films: ["lapin"] }))).toEqual(["2"]);
    expect(ids(select({ slots: ["afternoon", "late"] }))).toEqual(["2", "3"]);
    expect(ids(select({ venues: ["atlas"], slots: ["evening"] }))).toEqual([]);
    // A film of any checked genre (2026-11-29).
    expect(ids(select({ genres: ["Kauhu"] }))).toEqual(["1"]);
    expect(ids(select({ genres: ["Komedia", "Draama"] }))).toEqual(["1", "2", "3"]);
  });
});

describe("facetCounts", () => {
  it("counts each facet with the other facets applied, not its own", () => {
    const counts = facetCounts(SHOWS, select({ venues: ["plevna"] }));
    // Films only at Plevna now.
    expect(Object.fromEntries(counts.films)).toEqual({ digger: 1, lapin: 1 });
    // Venues still count every venue, so another can be added.
    expect(Object.fromEntries(counts.venues)).toEqual({ plevna: 2, atlas: 1 });
    expect(Object.fromEntries(counts.slots)).toEqual({ evening: 1, late: 1 });
    // A film counts under each of its genres.
    expect(Object.fromEntries(counts.genres)).toEqual({ Kauhu: 1, Komedia: 1, Draama: 1 });
  });
});

describe("toggle", () => {
  it("checks and unchecks one value, leaving the rest alone", () => {
    const once = toggle(NOTHING_CHECKED, "films", "digger");
    expect([...once.films]).toEqual(["digger"]);
    expect([...toggle(once, "films", "digger").films]).toEqual([]);
    expect(NOTHING_CHECKED.films.size).toBe(0);
  });
});

describe("setAll", () => {
  it("checks a group of values at once, and unchecks only those", () => {
    const some = toggle(NOTHING_CHECKED, "venues", "niagara");
    const chain = setAll(some, "venues", ["plevna", "atlas"], true);
    expect([...chain.venues].toSorted()).toEqual(["atlas", "niagara", "plevna"]);
    expect([...setAll(chain, "venues", ["plevna", "atlas"], false).venues]).toEqual(["niagara"]);
  });
});

describe("the selection in the address (2026-11-29)", () => {
  it("writes the facets in Finnish beside the form's own parameters, and reads them back", () => {
    const selection = select({
      slots: ["evening", "late"],
      venues: ["finnkino:venue:1100"],
      genres: ["Kauhu"],
    });
    const params = withSelection(
      new URLSearchParams("kaupunki=tampere&paiva=2026-11-29"),
      selection,
    );
    expect(params.toString()).toBe(
      "kaupunki=tampere&paiva=2026-11-29&aika=ilta&aika=myohaan&teatteri=finnkino%3Avenue%3A1100&genre=Kauhu",
    );
    expect(selectionFromParams(params)).toEqual(selection);
  });

  it("drops what nothing is checked for, and ignores unknown time slots", () => {
    const params = withSelection(new URLSearchParams("aika=ilta&genre=Kauhu"), NOTHING_CHECKED);
    expect(params.toString()).toBe("");
    expect(selectionFromParams(new URLSearchParams("aika=keskiyo&aika=aamu")).slots).toEqual(
      new Set(["morning"]),
    );
  });
});
