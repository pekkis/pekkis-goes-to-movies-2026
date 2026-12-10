import type { Film, FilmListing, Unmatched } from "@pgtm/model";
import type { TmdbClient } from "../tmdb/client.ts";
import { toFilm } from "../tmdb/film.ts";
import type { MovieDetails, SearchResult } from "../tmdb/raw.ts";
import type { Aliases } from "./aliases.ts";
import { toCountryCodes } from "./countries.ts";
import { decide, gatherEvidence, type ListingFacts } from "./score.ts";
import { recall, remember, titleKey, type Memory } from "./memory.ts";
import { normalizeTitle, stripQualifiers, titlePrefix, yearInTitle } from "./titles.ts";

/** How many search hits get their details fetched and scored. */
const MAX_CANDIDATES = 5;

export type MatchOutcome = {
  films: Film[];
  /** listing id -> decision */
  links: Map<
    string,
    { filmId: string; method: "auto" | "alias" | "imdb" | "sibling" | "remembered" }
  >;
  unmatched: Unmatched[];
  /** The link memory to keep for the next run (memory.ts). */
  memory: Memory;
};

const yearOf = (date: string | null | undefined) =>
  date ? Number(date.slice(0, 4)) || undefined : undefined;

/** 1 for a film from the last three years, else 0. */
const isRecent = (h: SearchResult, currentYear: number) =>
  (yearOf(h.release_date) ?? 0) >= currentYear - 3 ? 1 : 0;

/** 1 for a film from the year the listing states (a year either way), else 0. */
const isListingYear = (h: SearchResult, listingYear: number | undefined) => {
  const year = yearOf(h.release_date);
  return listingYear !== undefined && year !== undefined && Math.abs(year - listingYear) <= 1
    ? 1
    : 0;
};

/**
 * Films from the listing's own year first (a re-released classic: Ghost, 1990), then recent
 * films, then by popularity, so the details budget goes to likely hits. Only the order of
 * candidates changes; whether one is chosen is still `decide`'s.
 */
const rankHits = (
  hits: SearchResult[],
  currentYear: number,
  listingYear?: number,
): SearchResult[] =>
  [...new Map(hits.map((h) => [h.id, h])).values()].toSorted(
    (a, b) =>
      isListingYear(b, listingYear) - isListingYear(a, listingYear) ||
      isRecent(b, currentYear) - isRecent(a, currentYear) ||
      (b.popularity ?? 0) - (a.popularity ?? 0),
  );

/** Normalized title without qualifiers: listings sharing it may be the same film. */
const siblingKey = titleKey;

/** Cinemas that must link a title to one film before a listing without a runtime may follow. */
const MIN_TITLE_ANCHORS = 3;
/**
 * Minutes apart that make an unlinked same-titled listing, or the film an IMDb id names, a
 * possibly different film. Wider than a sibling's 3: small cinemas round (Bio Marlon's 100
 * for 106, 2026-11-29).
 */
const DIFFERENT_RUNTIME = 10;

/** Both runtimes known and clearly apart: not the same film, whatever an id says. */
const runtimesDiffer = (listing: FilmListing, film: MovieDetails) =>
  listing.runtimeMinutes !== undefined &&
  film.runtime !== null &&
  film.runtime !== undefined &&
  film.runtime > 0 &&
  Math.abs(listing.runtimeMinutes - film.runtime) > DIFFERENT_RUNTIME;

export const matchListings = async (
  listings: FilmListing[],
  tmdb: TmdbClient,
  aliases: Aliases,
  now: Date = new Date(),
  memory: Memory = {},
): Promise<MatchOutcome> => {
  const fetchedAt = now.toISOString();
  const currentYear = now.getUTCFullYear();
  const films = new Map<number, Film>();
  const links: MatchOutcome["links"] = new Map();
  const unmatched: Unmatched[] = [];

  const keep = (details: MovieDetails) => {
    if (!films.has(details.id)) {
      films.set(details.id, toFilm(details, fetchedAt));
    }
    return `tmdb:${details.id}`;
  };

  for (const listing of listings) {
    const title = listing.title.fi ?? listing.title.en ?? listing.title.sv;
    if (!title) {
      continue;
    }

    const alias = aliases[listing.id];
    if (alias) {
      if (alias.tmdb !== null) {
        links.set(listing.id, { filmId: keep(await tmdb.movie(alias.tmdb)), method: "alias" });
      }
      continue;
    }

    // An opera, ballet or concert recording is one production among many of the same
    // name: without a runtime to compare, a lone title hit is no evidence. Alias it instead.
    if (listing.kind === "event" && !listing.runtimeMinutes && !listing.imdbId) {
      continue;
    }

    // The provider's IMDb id makes the match exact, when TMDB knows the film and the runtimes
    // agree: Gilda's "Kana" (Pálfi's Hen, 96 min) carried the id of another "Hen", a 108-min
    // horror film, and seven cinemas followed it as siblings (2026-12-09).
    if (listing.imdbId) {
      const tmdbId = await tmdb.findByImdb(listing.imdbId);
      const found = tmdbId === undefined ? undefined : await tmdb.movie(tmdbId);
      if (found && !runtimesDiffer(listing, found)) {
        links.set(listing.id, { filmId: keep(found), method: "imdb" });
        continue;
      }
    }

    const clean = stripQualifiers(title);
    const listingYear = listing.year ?? yearInTitle(title);
    const original = listing.originalTitle && stripQualifiers(listing.originalTitle);
    const alternate =
      original && normalizeTitle(original) !== normalizeTitle(clean) ? original : undefined;
    const facts: ListingFacts = {
      title: clean,
      ...(alternate && { alternateTitles: [alternate] }),
      countries: toCountryCodes(listing.countries),
      ...(listing.runtimeMinutes && { runtimeMinutes: listing.runtimeMinutes }),
      ...(listingYear && { year: listingYear }),
      ...(listing.rating && { rating: listing.rating }),
    };
    const queries = [clean, titlePrefix(clean), alternate].filter((q): q is string => Boolean(q));
    const hits = (await Promise.all(queries.map((q) => tmdb.search(q)))).flat();
    const ranked = rankHits(hits, currentYear, listingYear).slice(0, MAX_CANDIDATES);
    const details = await Promise.all(ranked.map((hit) => tmdb.movie(hit.id)));
    const decision = decide(details.map((d) => gatherEvidence(facts, d, currentYear)));

    if (decision.kind === "match") {
      const chosen = details.find((d) => d.id === decision.tmdbId)!;
      links.set(listing.id, { filmId: keep(chosen), method: "auto" });
    } else if (listing.kind !== "event") {
      unmatched.push({
        listingId: listing.id,
        title,
        reason: decision.reason,
        candidates: ranked.map((hit) => {
          const year = yearOf(hit.release_date);
          return { tmdbId: hit.id, title: hit.title, ...(year && { year }) };
        }),
      });
    }
  }

  // Sibling pass: a listing another provider already linked, with the same title and
  // nearly the same runtime, is the same film. Catches what one provider's data cannot
  // prove on its own (e.g. Finnkino publishes no production countries) and reuses aliases.
  const linked = listings.filter((l) => links.has(l.id));
  /**
   * A listing with no runtime (small cinemas print none) is the film at least three other
   * cinemas link under the very same title, by search, alias, IMDb id or as runtime siblings,
   * when no listing of that title points elsewhere: no other linked film, and no unlinked one
   * with a clearly different runtime (2026-11-29).
   */
  const byTitleAlone = (listing: FilmListing, key: string | undefined): string | undefined => {
    if (key === undefined || listing.runtimeMinutes !== undefined) {
      return undefined;
    }
    const sameTitle = listings.filter((o) => o.id !== listing.id && siblingKey(o) === key);
    const anchors = sameTitle.filter(
      (o) =>
        o.provider !== listing.provider &&
        ["auto", "alias", "imdb", "sibling"].includes(links.get(o.id)?.method ?? ""),
    );
    const filmIds = new Set(sameTitle.flatMap((o) => links.get(o.id)?.filmId ?? []));
    const runtimes = anchors.flatMap((a) => a.runtimeMinutes ?? []);
    const differs = sameTitle.some(
      (o) =>
        !links.has(o.id) &&
        o.runtimeMinutes !== undefined &&
        runtimes.length > 0 &&
        runtimes.every((r) => Math.abs(r - o.runtimeMinutes!) > DIFFERENT_RUNTIME),
    );
    return filmIds.size === 1 &&
      new Set(anchors.map((a) => a.provider)).size >= MIN_TITLE_ANCHORS &&
      !differs
      ? [...filmIds][0]
      : undefined;
  };
  const stillUnmatched: Unmatched[] = [];
  for (const entry of unmatched) {
    const listing = listings.find((l) => l.id === entry.listingId)!;
    const key = siblingKey(listing);
    const siblings = linked.filter(
      (other) =>
        other.provider !== listing.provider &&
        siblingKey(other) === key &&
        listing.runtimeMinutes !== undefined &&
        other.runtimeMinutes !== undefined &&
        Math.abs(listing.runtimeMinutes - other.runtimeMinutes) <= 3,
    );
    const filmIds = new Set(siblings.map((s) => links.get(s.id)!.filmId));
    // Last, a link this very listing had on an earlier run, if its title and runtime still
    // agree: the sibling it leaned on may have left the programme.
    const remembered = recall(memory, listing);
    const titleOnly = filmIds.size === 0 ? byTitleAlone(listing, key) : undefined;
    if (filmIds.size === 1) {
      links.set(listing.id, { filmId: [...filmIds][0]!, method: "sibling" });
    } else if (titleOnly) {
      links.set(listing.id, { filmId: titleOnly, method: "sibling" });
    } else if (filmIds.size === 0 && remembered) {
      const tmdbId = Number(remembered.slice("tmdb:".length));
      links.set(listing.id, { filmId: keep(await tmdb.movie(tmdbId)), method: "remembered" });
    } else {
      stillUnmatched.push(entry);
    }
  }

  return {
    films: [...films.values()],
    links,
    unmatched: stillUnmatched,
    memory: remember(memory, listings, links, now),
  };
};
