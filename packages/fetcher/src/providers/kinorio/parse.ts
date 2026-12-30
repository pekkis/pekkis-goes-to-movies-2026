import {
  makeId,
  type FilmListing,
  type ProviderBatch,
  type RawLabel,
  type Screening,
  type Warning,
} from "@pgtm/model";
import { dateWindow, helsinkiShowTime, nearestDate } from "@pgtm/model/time";
import { load } from "cheerio";
import {
  COMMON_TITLE_PREFIXES,
  findLabel,
  LABELS,
  labelEffects,
  splitTitlePrefix,
  splitVersion,
} from "../labels.ts";
import { byStartThenId, finnishRating, plainText, slugify, toCents } from "../parsing.ts";
import { providerOf, toVenue } from "../sites.ts";
import type { KinoRioRawSnapshot } from "./fetch.ts";
import type { KinoRioSite } from "./sites.ts";

const WEEKDAYS = ["ma", "ti", "ke", "to", "pe", "la", "su"];
/** "Pe 16.10. klo 18.30", then maybe a fact on the same line. */
const ROW =
  /^(ma|ti|ke|to|pe|la|su)\s+(\d{1,2})\.(\d{1,2})\.?\s+klo\s+(\d{1,2})[.:](\d{2})\s*(.*)$/i;
const ROWISH = /^(ma|ti|ke|to|pe|la|su)\s+\d/i;
const RUNTIME = /Kesto:\s*(\d+)\s*h\s*(\d+)\s*min/i;
const AGE = /^(S|K-?\d{1,2})$/i;
/** "Liput: 16 €", "Liput: 17 € / 3D": the 3D screenings' price. */
const PRICE = /Liput\s*:\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*€(\s*\/\s*3D\b)?/i;
/** "puhuttu suomeksi", "suomeksi puhuttu piirroselokuva". */
const DUBBED = /^(?:puhuttu suomeksi|suomeksi puhuttu)\b/i;
/** "viimeinen esitys": one of the rows, the last; "viimeiset esitykset": all of them. */
const ONE_LAST = /^viimeinen\b/i;

/** Pure: the front page + site config -> normalized batch. */
export const parseKinoRio = (raw: KinoRioRawSnapshot, site: KinoRioSite): ProviderBatch => {
  const P = site.provider;
  const venue = site.venues[0]!;
  const venueId = makeId(P, "venue", venue.slug);
  const window = dateWindow(raw.from, raw.days);
  const warnings: Warning[] = [];
  const prefixRules = { ...COMMON_TITLE_PREFIXES, ...site.titlePrefixes };
  const listings = new Map<string, FilmListing>();
  const screenings = new Map<string, Screening>();

  const $ = load(raw.html);
  const blocks = $("article.kr-front-movie").toArray();
  if (blocks.length === 0) {
    warnings.push({ code: "invalid-response", message: "No film blocks on the front page" });
  }
  let unreadable = 0;
  for (const el of blocks) {
    const texts = (selector: string) =>
      $(el)
        .find(selector)
        .toArray()
        .map((e) => plainText($(e).text()))
        .filter(Boolean);
    const rawTitle = plainText($(el).find("h2").first().text());
    const lines = texts(".kr-shows li").filter((l) => ROWISH.test(l));
    const notes = texts(".kr-extra p, .kr-front-note p");
    const facts = texts(".kr-front-facts > div").join(" ");
    const duration = facts.match(RUNTIME);
    const runtime = duration ? Number(duration[1]) * 60 + Number(duration[2]) : 0;
    // The rating is a symbol among the content warnings ("Väkivalta").
    const age = $(el)
      .find(".kr-symbols a")
      .toArray()
      .map((a) => $(a).attr("aria-label") ?? "")
      .find((label) => AGE.test(label))
      ?.toUpperCase()
      .replace("-", "");
    const rating = age ? finnishRating(age) : undefined;
    const unmapped = age && !rating ? [`rating:${age}`] : [];
    const priced = facts.match(PRICE);
    const price = toCents(priced?.[1], { zeroIsFree: false });
    const dubbed = notes.some((n) => DUBBED.test(n));
    // Block notes the label table knows are kept as labels. Only "viimeiset näytökset"
    // speaks of the rows listed; "Suomen ensi-ilta" is the film's, not each row's.
    const known = notes.filter((n) => findLabel(n, LABELS));
    const last = known.find((n) => findLabel(n, LABELS)?.tags?.includes("last-screening"));
    const lastRows = last === undefined ? [] : ONE_LAST.test(last) ? lines.slice(-1) : lines;
    if (!rawTitle) {
      unreadable += lines.length;
      continue;
    }
    const { title: unprefixed, rule, label } = splitTitlePrefix(rawTitle, prefixRules);
    const effects = labelEffects([rule]);
    const labels: RawLabel[] = [
      ...(label ? [{ source: "title.prefix", text: label }] : []),
      ...known.map((note) => ({ source: "block.note", text: note })),
    ];
    const { title, version } = splitVersion(unprefixed);
    const filmKey = slugify(title);
    const listingId = makeId(P, "film", filmKey);

    for (const line of lines) {
      const m = line.match(ROW);
      const date = m ? nearestDate(Number(m[2]), Number(m[3]), raw.from) : undefined;
      const fits =
        date && WEEKDAYS[Temporal.PlainDate.from(date).dayOfWeek - 1] === m![1]!.toLowerCase();
      const start =
        m &&
        date &&
        fits &&
        helsinkiShowTime({
          year: Number(date.slice(0, 4)),
          month: Number(m[3]),
          day: Number(m[2]),
          hour: Number(m[4]),
          minute: Number(m[5]),
        });
      if (!start) {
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
      const audio = version.audio ?? (dubbed ? "fi" : undefined);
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
          dimension: version.dimension ?? (priced?.[2] ? "3d" : "2d"),
          formats: [],
        },
        audio: audio ? [audio] : [],
        ...((version.dubbed !== undefined || dubbed) && { dubbed: version.dubbed ?? dubbed }),
        subtitles: { kind: "unknown" },
        tags: [
          ...new Set([
            ...effects.tags,
            ...(lastRows.includes(line) ? (["last-screening"] as const) : []),
          ]),
        ],
        series: effects.series,
        availability: "unknown",
        ...(price !== undefined && { price: { amountCents: price, currency: "EUR" as const } }),
        // Tickets at the door: the programme page.
        ticketUrl: site.programme,
        unmappedLabels: unmapped,
        ...(labels.length > 0 && { labels }),
        fetchedAt: raw.fetchedAt,
      });
    }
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
