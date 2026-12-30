import {
  makeId,
  type FilmListing,
  type ProviderBatch,
  type Screening,
  type Warning,
} from "@pgtm/model";
import { dateWindow, helsinkiShowTime, nearestDate, recentPastDate } from "@pgtm/model/time";
import { load } from "cheerio";
import { COMMON_TITLE_PREFIXES, splitTitlePrefix, splitVersion } from "../labels.ts";
import { byStartThenId, finnishRating, plainText, slugify } from "../parsing.ts";
import { providerOf, toVenue } from "../sites.ts";
import type { KinoYlariRawSnapshot } from "./fetch.ts";
import type { KinoYlariSite } from "./sites.ts";

const WEEKDAYS = ["ma", "ti", "ke", "to", "pe", "la", "su"];
/**
 * "to 15.10. klo 15.00 Kätyrit & Monsterit K7", later "pe 13.11. 19.00 …" (2026-11-13) and
 * "la 5.12. klo 15 …", the hour alone (2026-11-29): the title is the bold part.
 */
const ROW =
  /^(ma|ti|ke|to|pe|la|su)\s+(\d{1,2})\.(\d{1,2})\.?\s+(?:(?:klo\s+)?(\d{1,2})[.:](\d{2})|klo\s+(\d{1,2}))\s+(.+)$/i;
/** A bold part that is only the row's date or time ("su 29.11.", "15.00"), never its title. */
const DATE_OR_TIME =
  /^(?:(?:ma|ti|ke|to|pe|la|su)\s+\d{1,2}\.\d{1,2}\.?|(?:klo\s+)?\d{1,2}(?:[.:]\d{2})?)$/i;
/** The rating bold together with the title: "Lapin sota K16" (2026-11-29). */
const TITLE_AGE = /^(.+?)\s+(S|K\d{1,2}|K\?)$/i;
/** A line that starts like a row: one ROW does not read is a warning, not a spacer. */
const DATED = /^(ma|ti|ke|to|pe|la|su)\s+\d{1,2}\.\d{1,2}\./i;
/** "pe 27.11. Ei elokuvaa. Jouluyö!": a day without a film. */
const NO_FILM = /^\S+\s+\S+\s+ei elokuvaa\b/i;
/** The rating after the title; "K?" is not rated yet. */
const AGE = /\b(S|K\d{1,2}|K\?)\s*(.*)$/;

/** Pure: the cinema page + site config -> normalized batch. */
export const parseKinoYlari = (raw: KinoYlariRawSnapshot, site: KinoYlariSite): ProviderBatch => {
  const P = site.provider;
  const venue = site.venues[0]!;
  const venueId = makeId(P, "venue", venue.slug);
  const window = dateWindow(raw.from, raw.days);
  const warnings: Warning[] = [];
  const prefixRules = { ...COMMON_TITLE_PREFIXES, ...site.titlePrefixes };
  const listings = new Map<string, FilmListing>();
  const screenings = new Map<string, Screening>();

  const $ = load(raw.html);
  const heading = $("h2")
    .toArray()
    .find((el) => /^Ohjelmisto$/i.test(plainText($(el).text())));
  if (!heading) {
    warnings.push({ code: "invalid-response", message: "No Ohjelmisto heading on the page" });
  }
  // One row per child: <div>s until November 2026, <p>s since.
  const rows = heading ? $(heading).next("div").children("div, p").toArray() : [];
  let unreadable = 0;
  for (const el of rows) {
    const line = plainText($(el).text());
    const m = line.match(ROW);
    if (!m) {
      if (DATED.test(line) && !NO_FILM.test(line)) {
        unreadable += 1;
      }
      continue; // spacers, links, notes
    }
    // An empty <strong> may sit in the spacing before the title (2026-11-13), and the date
    // and time may be bold too (2026-11-29).
    const bolds = $(el)
      .find("strong")
      .toArray()
      .map((b) => plainText($(b).text()))
      .filter(Boolean);
    // A bold line that is itself a showtime announces the row below it.
    const boldTitle = bolds.find((b) => !DATE_OR_TIME.test(b)) ?? "";
    if (!boldTitle || bolds.some((b) => ROW.test(b))) {
      continue;
    }
    const titleAge = boldTitle.match(TITLE_AGE);
    const bold = titleAge ? titleAge[1]! : boldTitle;
    const after = plainText(line.slice(line.indexOf(boldTitle) + boldTitle.length));
    const age = (titleAge?.[2] ?? after.match(AGE)?.[1])?.toUpperCase();
    const rating = age && age !== "K?" ? finnishRating(age) : undefined;
    const unmapped = age && age !== "K?" && !rating ? [`rating:${age}`] : [];
    const onItsWeekday = (d: string | undefined) =>
      d !== undefined && WEEKDAYS[Temporal.PlainDate.from(d).dayOfWeek - 1] === m[1]!.toLowerCase();
    const date = nearestDate(Number(m[2]), Number(m[3]), raw.from);
    const fits = onItsWeekday(date);
    if (!fits && onItsWeekday(recentPastDate(Number(m[2]), Number(m[3]), raw.from))) {
      continue; // over a month old, still on the page (2026-12-21)
    }
    const start =
      date &&
      fits &&
      helsinkiShowTime({
        year: Number(date.slice(0, 4)),
        month: Number(m[3]),
        day: Number(m[2]),
        hour: Number(m[4] ?? m[6]),
        minute: Number(m[5] ?? 0),
      });
    if (!start) {
      unreadable += 1;
      continue;
    }
    if (start.businessDate < window.from || start.businessDate > window.to) {
      continue;
    }
    const { title: unprefixed, rule } = splitTitlePrefix(bold, prefixRules);
    const { title, version } = splitVersion(unprefixed);
    const filmKey = slugify(title);
    const listingId = makeId(P, "film", filmKey);
    if (!listings.has(listingId)) {
      listings.set(listingId, {
        id: listingId,
        provider: P,
        sourceId: filmKey,
        title: { fi: title },
        ...(rating && { rating }),
        genres: [],
        countries: [],
        kind: rule?.event ? "event" : "film",
      });
    }
    const sourceId = `${filmKey}-${start.startsAt.slice(0, 16).replace(/[-T:]/g, "")}`;
    const id = makeId(P, "show", sourceId);
    screenings.set(id, {
      id,
      provider: P,
      sourceId,
      venueId,
      listingId,
      startsAt: start.startsAt,
      businessDate: start.businessDate,
      presentation: { projection: "digital", dimension: version.dimension ?? "2d", formats: [] },
      audio: version.audio ? [version.audio] : [],
      ...(version.dubbed !== undefined && { dubbed: version.dubbed }),
      subtitles: { kind: "unknown" },
      tags: [...(rule?.tags ?? [])],
      series: rule?.series ? [rule.series] : [],
      availability: "unknown",
      // Tickets at the door: the cinema's page.
      ticketUrl: site.programme,
      unmappedLabels: unmapped,
      fetchedAt: raw.fetchedAt,
    });
  }
  if (unreadable > 0) {
    warnings.push({
      code: "invalid-row",
      message: `${unreadable} screening rows not understood, or with a weekday that fits no date`,
    });
  }

  return {
    provider: providerOf(site, "custom", "door"),
    fetchedAt: raw.fetchedAt,
    window,
    venues: [toVenue(P, venue, venue.slug)],
    auditoriums: [],
    listings: [...listings.values()],
    screenings: [...screenings.values()].toSorted(byStartThenId),
    warnings,
  };
};
