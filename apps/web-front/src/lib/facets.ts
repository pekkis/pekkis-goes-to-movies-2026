import type { Screening } from "./api.ts";

/**
 * The search page's facets: time of day, venue, film and genre. Each is a set of checked
 * values; an empty set means "all", so nothing checked shows everything. Pure functions, so
 * the island only keeps the sets. The selection lives in the page's address too, so a
 * narrowed search can be shared (`selectionFromParams`, `withSelection`).
 */
export const TIME_SLOTS = ["morning", "afternoon", "evening", "late"] as const;
export type TimeSlot = (typeof TIME_SLOTS)[number];

export type Selection = {
  slots: ReadonlySet<TimeSlot>;
  venues: ReadonlySet<string>;
  films: ReadonlySet<string>;
  genres: ReadonlySet<string>;
};
export type Facet = keyof Selection;

export const NOTHING_CHECKED: Selection = {
  slots: new Set(),
  venues: new Set(),
  films: new Set(),
  genres: new Set(),
};

/**
 * Before 12, 12–17, 17–21, 21 and later. `startsAt` carries Helsinki wall-clock time with
 * its offset ("2026-10-19T18:00:00+03:00"), so its hour is the hour on the cinema's clock.
 * A show after midnight belongs to the evening before (`businessDate`), so it is late.
 */
export const timeSlot = (s: Pick<Screening, "startsAt" | "businessDate">): TimeSlot => {
  if (s.startsAt.slice(0, 10) !== s.businessDate) {
    return "late";
  }
  const hour = Number(s.startsAt.slice(11, 13));
  return hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "late";
};

/** A screening's values in each facet: one, except a film's several genres. */
const valuesOf: { [F in Facet]: (s: Screening) => readonly string[] } = {
  slots: (s) => [timeSlot(s)],
  venues: (s) => [s.venue.id],
  films: (s) => [s.film.id],
  genres: (s) => s.film.genres,
};

const FACETS = Object.keys(valuesOf) as Facet[];

/** Checking two genres shows films of either, like two venues show screenings at either. */
const passes = (s: Screening, selection: Selection, facet: Facet) => {
  const checked = selection[facet] as ReadonlySet<string>;
  return checked.size === 0 || valuesOf[facet](s).some((v) => checked.has(v));
};

/** The screenings every facet lets through. */
export const applySelection = (
  screenings: readonly Screening[],
  selection: Selection,
): Screening[] => screenings.filter((s) => FACETS.every((f) => passes(s, selection, f)));

export type FacetCounts = { [F in Facet]: Map<string, number> };

/**
 * For each facet value, how many screenings it would show with the *other* facets as they
 * are: checking a venue changes the films' counts, not the other venues'.
 */
export const facetCounts = (
  screenings: readonly Screening[],
  selection: Selection,
): FacetCounts => {
  const counts = { slots: new Map(), venues: new Map(), films: new Map(), genres: new Map() };
  for (const s of screenings) {
    for (const facet of FACETS) {
      if (FACETS.every((other) => other === facet || passes(s, selection, other))) {
        for (const value of valuesOf[facet](s)) {
          counts[facet].set(value, (counts[facet].get(value) ?? 0) + 1);
        }
      }
    }
  }
  return counts;
};

/** The selection with one value checked or unchecked. */
export const toggle = (selection: Selection, facet: Facet, value: string): Selection => {
  const next = new Set(selection[facet] as ReadonlySet<string>);
  if (next.has(value)) {
    next.delete(value);
  } else {
    next.add(value);
  }
  return { ...selection, [facet]: next };
};

/** The selection with several values of one facet checked, or all of them unchecked. */
export const setAll = (
  selection: Selection,
  facet: Facet,
  values: readonly string[],
  on: boolean,
): Selection => {
  const next = new Set(selection[facet] as ReadonlySet<string>);
  for (const value of values) {
    if (on) {
      next.add(value);
    } else {
      next.delete(value);
    }
  }
  return { ...selection, [facet]: next };
};

/**
 * The address's names for the facets, in Finnish like the form's own (`paiva`, `kaupunki`):
 * `?aika=ilta&teatteri=finnkino:venue:1100&genre=Kauhu`. Repeated for several values.
 */
const PARAM: { [F in Facet]: string } = {
  slots: "aika",
  venues: "teatteri",
  films: "elokuvat",
  genres: "genre",
};
const SLOT_PARAM: { [S in TimeSlot]: string } = {
  morning: "aamu",
  afternoon: "paiva",
  evening: "ilta",
  late: "myohaan",
};
const SLOT_OF = new Map(Object.entries(SLOT_PARAM).map(([slot, p]) => [p, slot as TimeSlot]));
/** Far more than any real selection: a longer list in a hand-made address is cut off. */
const MAX_VALUES = 50;
const MAX_VALUE_LENGTH = 200;

/** The selection an address states. Unknown time slots and oversized values are ignored. */
export const selectionFromParams = (params: URLSearchParams): Selection => {
  const values = (facet: Facet) =>
    [...new Set(params.getAll(PARAM[facet]))]
      .filter((v) => v !== "" && v.length <= MAX_VALUE_LENGTH)
      .slice(0, MAX_VALUES);
  return {
    slots: new Set(values("slots").flatMap((v) => SLOT_OF.get(v) ?? [])),
    venues: new Set(values("venues")),
    films: new Set(values("films")),
    genres: new Set(values("genres")),
  };
};

/** The address's parameters with the facets replaced by the selection; the rest kept. */
export const withSelection = (params: URLSearchParams, selection: Selection): URLSearchParams => {
  const next = new URLSearchParams(params);
  for (const facet of FACETS) {
    next.delete(PARAM[facet]);
    const checked = [...(selection[facet] as ReadonlySet<string>)].toSorted();
    for (const value of checked) {
      next.append(PARAM[facet], facet === "slots" ? SLOT_PARAM[value as TimeSlot] : value);
    }
  }
  return next;
};

/** A selection as plain arrays, to pass from the server to an island as props. */
export type SelectionProps = { [F in Facet]: string[] };

export const toProps = (selection: Selection): SelectionProps => ({
  slots: [...selection.slots],
  venues: [...selection.venues],
  films: [...selection.films],
  genres: [...selection.genres],
});

export const fromProps = (props: SelectionProps): Selection => ({
  slots: new Set(
    props.slots.filter((s): s is TimeSlot => (TIME_SLOTS as readonly string[]).includes(s)),
  ),
  venues: new Set(props.venues),
  films: new Set(props.films),
  genres: new Set(props.genres),
});
