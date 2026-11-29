import {
  makeId,
  type FilmListing,
  type ProviderBatch,
  type Screening,
  type Subtitles,
  type Warning,
} from "@pgtm/model";
import { dateWindow, helsinkiShowTime, nearestDate } from "@pgtm/model/time";
import { load } from "cheerio";
import { own } from "../../lib/records.ts";
import {
  COMMON_TITLE_PREFIXES,
  findLabel,
  LABELS,
  ruleFor,
  splitTitlePrefix,
  splitVersion,
} from "../labels.ts";
import { byStartThenId, finnishRating, plainText, slugify, toCents } from "../parsing.ts";
import { providerOf, toVenue } from "../sites.ts";
import type { HaminaRawSnapshot } from "./fetch.ts";
import type { HaminaSite } from "./sites.ts";

const WEEKDAYS = ["MA", "TI", "KE", "TO", "PE", "LA", "SU"];
/** "To 22.10. Klo 15:00" (also "Su 25.10.. Klo 13:00", 2026-10-17), optionally "(Liput 8€)", "(8€)" or "| Liput 8€" for that showing. */
const ROW =
  /^(Ma|Ti|Ke|To|Pe|La|Su)\s+(\d{1,2})\.(\d{1,2})\.{0,2}\s+Klo\s+(\d{1,2})[:.](\d{2})(?:\s*[|(]?\s*(?:Liput\s+)?(\d{1,3}(?:[.,]\d{1,2})?)\s*€\s*\)?)?$/i;
/** A known label in place of the weekday: "Neulontanäytös 6.11. Klo 18:00" (2026-11-08). */
const LABELLED = /^(.+?)\s+(\d{1,2})\.(\d{1,2})\.{0,2}\s+Klo\s+(\d{1,2})[:.](\d{2})$/i;
/** A note after the time: "Ti 15.12. Klo 21:00 (Ennakkonäytös)", "(Vapaa pääsy, Pelastakaa lapset ry)" (2026-11-29). */
const NOTE = /^(.+?\bKlo\s+\d{1,2}[:.]\d{2})\s*\(([^)€]+)\)$/i;
/** A line that claims to be a showing: a weekday first, or a time. Prose with a date is not one. */
const SHOWING = /^(?:Ma|Ti|Ke|To|Pe|La|Su)\s|\bKlo\s+\d/i;
/** "1 h 57 min", "1 t 28 min" */
const DURATION = /^(?:(\d+)\s*[ht])?\s*(\d+)\s*min$/i;
/** One plain amount: "11€". A range or "alkaen" settles nothing. */
const PRICE = /^(\d{1,3}(?:[.,]\d{1,2})?)\s*€$/;

const lines = (html: string | null) =>
  (html ?? "").split(/<br\s*\/?>/i).map((part) => plainText(load(part, null, false).text()));

/** Pure: the cinema's page + site config -> normalized batch. */
export const parseHamina = (raw: HaminaRawSnapshot, site: HaminaSite): ProviderBatch => {
  const P = site.provider;
  const venue = site.venues[0]!;
  const venueId = makeId(P, "venue", venue.slug);
  const window = dateWindow(raw.from, raw.days);
  const warnings: Warning[] = [];
  const prefixRules = { ...COMMON_TITLE_PREFIXES, ...site.titlePrefixes };
  const listings = new Map<string, FilmListing>();
  const screenings = new Map<string, Screening>();

  const $ = load(raw.html);
  const blocks = $(".large-content-showcase").toArray();
  if (blocks.length === 0) {
    warnings.push({ code: "invalid-response", message: "No film blocks on the cinema's page" });
  }
  let unreadable = 0;
  for (const el of blocks) {
    const block = $(el);
    const rawTitle = plainText(block.find(".large-content-showcase__title").first().text());
    const paragraphs = block.find(".large-content-showcase__paragraph p").toArray();
    if (!rawTitle || paragraphs.length === 0) {
      continue;
    }
    // The first paragraph is the film's labelled fields, the rest its screenings.
    const fields = new Map<string, string>();
    for (const line of lines($(paragraphs[0]).html())) {
      const m = line.match(/^([A-Za-zäö-]+):\s*(.+)$/);
      if (m) {
        fields.set(m[1]!.toLowerCase(), m[2]!);
      }
    }
    const unmapped: string[] = [];
    const age = fields.get("ikäraja")?.toUpperCase();
    const rating = age ? finnishRating(age) : undefined;
    if (age && !rating) {
      unmapped.push(`rating:${age}`);
    }
    const duration = fields.get("kesto")?.match(DURATION);
    const runtime = duration ? Number(duration[1] ?? 0) * 60 + Number(duration[2]) : 0;
    const filmPrice = toCents(fields.get("liput")?.match(PRICE)?.[1], { zeroIsFree: false });
    // "Orig." and "ORIG" alike (2026-10-17).
    const versionText = fields.get("versio")?.toUpperCase().replace(/\.+$/, "");
    const siteVersion = versionText ? own(site.versions, versionText) : undefined;
    if (versionText && !siteVersion) {
      unmapped.push(`version:${versionText}`);
    }

    const { title: unprefixed, rule } = splitTitlePrefix(rawTitle, prefixRules);
    const { title, version } = splitVersion(unprefixed);
    const filmKey = slugify(title);
    const listingId = makeId(P, "film", filmKey);
    const audio = version.audio ?? siteVersion?.audio;
    const dubbed = version.dubbed ?? siteVersion?.dubbed;
    const subtitles: Subtitles = siteVersion?.subtitles
      ? { kind: "languages", languages: siteVersion.subtitles }
      : { kind: "unknown" };

    for (const p of paragraphs.slice(1)) {
      for (const row of lines($(p).html())) {
        // A line without a date is prose (a screening's description, 2026-11-08), not a row.
        if (!row || !/\d{1,2}\.\d{1,2}\./.test(row) || !SHOWING.test(row)) {
          continue;
        }
        const noted = row.match(ROW) ? null : row.match(NOTE);
        const noteParts = noted ? noted[2]!.split(/\s*,\s*/).filter(Boolean) : [];
        const noteRules = noteParts.map((n) => findLabel(n, prefixRules, LABELS));
        const line = noted ? noted[1]! : row;
        const labelled = line.match(LABELLED);
        const rowRule = labelled ? ruleFor(prefixRules, labelled[1]!) : undefined;
        const m = line.match(ROW) ?? (rowRule ? labelled : null);
        const date = m ? nearestDate(Number(m[2]), Number(m[3]), raw.from) : undefined;
        const weekday = date ? WEEKDAYS[Temporal.PlainDate.from(date).dayOfWeek - 1] : undefined;
        const start =
          m &&
          date &&
          // The weekday is the only check on the year we infer; a labelled row has none.
          (rowRule || weekday === m[1]!.toUpperCase()) &&
          helsinkiShowTime({
            year: Number(date.slice(0, 4)),
            month: Number(m[3]),
            day: Number(m[2]),
            hour: Number(m[4]),
            minute: Number(m[5]),
          });
        if (!m || !start) {
          unreadable += 1;
          continue;
        }
        if (start.businessDate < window.from || start.businessDate > window.to) {
          continue;
        }
        if (!listings.has(listingId)) {
          listings.set(listingId, {
            id: listingId,
            provider: P,
            sourceId: filmKey,
            title: { fi: title },
            ...(runtime > 0 && { runtimeMinutes: runtime }),
            ...(rating && { rating }),
            genres: [],
            countries: [],
            kind: rule?.event ? "event" : "film",
          });
        }
        const noteTags = noteRules.flatMap((r) => r?.tags ?? []);
        const noteSeries = noteRules.flatMap((r) => (r?.series ? [r.series] : []));
        // A price on the row is that showing's ("(Liput 8€)"); otherwise the film's. Free
        // admission on the row overrides the film's price.
        const price = noteTags.includes("free")
          ? undefined
          : !rowRule && m[6]
            ? toCents(m[6], { zeroIsFree: false })
            : filmPrice;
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
          presentation: {
            projection: "digital",
            dimension: version.dimension ?? "2d",
            formats: [],
          },
          audio: audio ? [audio] : [],
          ...(dubbed !== undefined && { dubbed }),
          subtitles,
          tags: [...new Set([...(rule?.tags ?? []), ...(rowRule?.tags ?? []), ...noteTags])],
          series: [
            ...new Set([
              ...(rule?.series ? [rule.series] : []),
              ...(rowRule?.series ? [rowRule.series] : []),
              ...noteSeries,
            ]),
          ],
          availability: "unknown",
          ...(price !== undefined && { price: { amountCents: price, currency: "EUR" as const } }),
          // Tickets at the door: the cinema's page.
          ticketUrl: site.programme,
          unmappedLabels: [
            ...unmapped,
            ...noteParts.filter((_, i) => !noteRules[i]).map((n) => `note:${n}`),
          ],
          fetchedAt: raw.fetchedAt,
        });
      }
    }
  }
  if (unreadable > 0) {
    warnings.push({
      code: "invalid-row",
      message: `${unreadable} screening lines not understood, or with a weekday that fits no date`,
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
