import {
  makeId,
  type Auditorium,
  type Availability,
  type FilmListing,
  type ProviderBatch,
  type RawLabel,
  type Screening,
  type Subtitles,
  type Venue,
  type Warning,
} from "@pgtm/model";
import { dateWindow, helsinkiShowTimeAt, toHelsinkiIso } from "@pgtm/model/time";
import { own } from "../../lib/records.ts";
import { findSeries } from "../../series/registry.ts";
import {
  COMMON_TITLE_PREFIXES,
  findLabel,
  LABELS,
  labelEffects,
  splitTitleLabels,
  splitVersion,
  type LabelRule,
} from "../labels.ts";
import { parseAudio, parseSubtitles } from "../language-codes.ts";
import { byStartThenId, finnishRating, slugify, tally } from "../parsing.ts";
import { providerOf, toVenue } from "../sites.ts";
import { EtikettiShow, type EtikettiRawSnapshot } from "./raw.ts";
import { withUtm, type EtikettiSite } from "./sites.ts";

/** The API's seat status. */
const AVAILABILITY: Record<string, Availability> = {
  available: "available",
  limited: "few-left",
  soldOut: "sold-out",
};

/** `movie.type` values that say nothing beyond "a film". */
const PLAIN_TYPE = "Elokuva";

/** The age rating's "not known": no rating, nothing to report. */
const RATING_UNKNOWN = "Ei tiedossa";

/** "SALI 3" -> "Sali 3", "VIP-SALI" -> "VIP-sali"; mixed-case names stay as given. */
export const roomName = (raw: string): string => {
  if (raw !== raw.toUpperCase()) {
    return raw;
  }
  const lower = raw.toLowerCase().replace(/\b(vip|imax|3d|4dx)\b/g, (m) => m.toUpperCase());
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

/** Pure: a site's rows of the API response -> normalized batch. Broken rows become warnings. */
export const parseEtiketti = (raw: EtikettiRawSnapshot, site: EtikettiSite): ProviderBatch => {
  const P = site.provider;
  const window = dateWindow(raw.from, raw.days);
  const warnings: Warning[] = [];
  const tagRules = site.tags ?? {};
  const prefixRules = { ...COMMON_TITLE_PREFIXES, ...site.titlePrefixes };

  const venues: Venue[] = site.venues.map((v) => toVenue(P, v, v.slug));
  const auditoriums = new Map<string, Auditorium>();
  const listings = new Map<string, FilmListing>();
  const screenings = new Map<string, Screening>();
  const unclaimed = new Map<string, number>();

  /** A tag or strand: the label table, then the series registry; otherwise reported. */
  const ruleFor = (text: string, unmapped: string[], prefix: string): LabelRule | undefined => {
    const rule = findLabel(text, tagRules, LABELS);
    if (rule) {
      return rule;
    }
    if (findSeries(text)) {
      return { series: text };
    }
    unmapped.push(`${prefix}:${text}`);
    return undefined;
  };

  for (const item of raw.shows) {
    const parsed = EtikettiShow.safeParse(item);
    if (!parsed.success) {
      warnings.push({ code: "invalid-show", message: parsed.error.message, context: {} });
      continue;
    }
    const s = parsed.data;
    const venue = site.venues.find((v) => v.theaterId === s.theater.theaterId);
    if (!venue) {
      tally(unclaimed, `${s.theater.theaterId} ${s.theater.name ?? ""}`.trim());
      continue;
    }
    const showTime = helsinkiShowTimeAt(s.startsAt);
    if (!showTime) {
      warnings.push({
        code: "invalid-start",
        message: `Unreadable start ${s.startsAt}`,
        context: { showId: s.showId },
      });
      continue;
    }
    const { startsAt, businessDate } = showTime;
    if (businessDate < window.from || businessDate > window.to) {
      continue;
    }

    const m = s.movie;
    const unmapped: string[] = [];
    // Title: "Ennakkonäytös: Pikkuli (DUB)" -> "Pikkuli", preview tag, Finnish dub.
    const rawTitle = m.title.fi?.trim() ?? "";
    if (rawTitle === "") {
      warnings.push({
        code: "invalid-film",
        message: "No Finnish title",
        context: { movieId: m.movieId },
      });
      continue;
    }
    const {
      title: unprefixed,
      rules: titleRules,
      labels: titleLabels,
    } = splitTitleLabels(rawTitle, prefixRules);
    const { title, version } = splitVersion(unprefixed);

    const language = parseAudio(m.language?.code);
    unmapped.push(...language.unknown.map((code) => `language:${code}`));
    const subtitles: Subtitles =
      site.noSubtitlesUnreliable && m.subtitles?.code?.toUpperCase() === "XX"
        ? { kind: "unknown" }
        : parseSubtitles(m.subtitles?.code);

    const ratingName = m.ageRating?.name.fi?.trim();
    const rating = ratingName ? finnishRating(ratingName) : undefined;
    if (ratingName && !rating && ratingName !== RATING_UNKNOWN) {
      unmapped.push(`age:${ratingName}`);
    }

    // Tags, and the film's type when it is more than "a film": "Ooppera & Baletti", or a
    // cinema's own strand ("Kuvi", "Ke-Kino") that the title's prefix usually repeats.
    const tags = s.tags.map((t) => t.name.fi?.trim() ?? "").filter(Boolean);
    const type = m.type?.name.fi?.trim();
    const typeRule = type && type !== PLAIN_TYPE ? ruleFor(type, unmapped, "type") : undefined;
    const effects = labelEffects([
      ...titleRules,
      typeRule,
      ...tags.map((tag) => ruleFor(tag, unmapped, "tag")),
    ]);
    const labels: RawLabel[] = [
      ...titleLabels.map((text) => ({ source: "title.prefix", text })),
      ...(type && type !== PLAIN_TYPE ? [{ source: "etiketti.type", text: type }] : []),
      ...tags.map((text) => ({ source: "etiketti.tag", text })),
    ];

    const listingId = makeId(P, "film", String(m.movieId));
    const listing = listings.get(listingId);
    if (listing) {
      if (effects.event) {
        listing.kind = "event";
      }
    } else {
      const imdbId = m.externalIds?.imdbId?.match(/^tt\d+$/)?.[0];
      const runtime = m.durationMinutes ?? 0;
      const genres = (m.genres ?? []).map((g) => g.name.fi?.trim() ?? "").filter(Boolean);
      listings.set(listingId, {
        id: listingId,
        provider: P,
        sourceId: String(m.movieId),
        title: { fi: title },
        ...(imdbId && { imdbId }),
        ...(runtime > 0 && { runtimeMinutes: runtime }),
        ...(rating && { rating }),
        genres,
        countries: [],
        kind: titleRules.some((r) => r.event) || effects.event ? "event" : "film",
      });
    }

    const venueId = makeId(P, "venue", venue.slug);
    const room = s.screen?.name?.trim();
    const auditoriumId = room ? makeId(P, "screen", `${venue.slug}-${slugify(room)}`) : undefined;
    if (auditoriumId && room && !auditoriums.has(auditoriumId)) {
      auditoriums.set(auditoriumId, {
        id: auditoriumId,
        venueId,
        name: roomName(room),
        features: [],
      });
    }

    const showId = String(s.showId);
    const id = makeId(P, "show", showId);
    const dimension = m.dimension?.code?.toUpperCase() === "3D" ? "3d" : undefined;
    const amount = s.price?.amount;
    const price =
      amount !== null &&
      amount !== undefined &&
      amount > 0 &&
      (s.price?.currency ?? "EUR") === "EUR"
        ? Math.round(amount * 100)
        : undefined;
    const status = s.availability?.status;
    const availability = status ? own(AVAILABILITY, status) : undefined;
    if (status && !availability) {
      unmapped.push(`availability:${status}`);
    }
    const audio = effects.audio
      ? [effects.audio]
      : version.audio
        ? [version.audio]
        : language.audio;
    const dubbed = effects.dubbed ?? version.dubbed;
    screenings.set(id, {
      id,
      provider: P,
      sourceId: showId,
      venueId,
      ...(auditoriumId && { auditoriumId }),
      listingId,
      startsAt,
      ...(s.endsAt && { endsAt: toHelsinkiIso(s.endsAt) }),
      businessDate,
      presentation: {
        projection: effects.projection ?? "digital",
        dimension: version.dimension ?? dimension ?? "2d",
        formats: [],
      },
      audio,
      ...(dubbed !== undefined && { dubbed }),
      subtitles:
        effects.subtitles === "none"
          ? { kind: "none" as const }
          : effects.subtitles
            ? { kind: "languages" as const, languages: [effects.subtitles] }
            : subtitles,
      tags: effects.tags,
      series: effects.series,
      ...(effects.licensed && { licensed: true }),
      ...(effects.ageLimit && { ageLimit: effects.ageLimit }),
      availability: effects.availability ?? availability ?? "unknown",
      ...(price && { price: { amountCents: price, currency: "EUR" as const } }),
      // Copied from the API, with the utm_source eTiketti's terms ask for; never requested.
      ...(s.purchaseUrl && { ticketUrl: withUtm(s.purchaseUrl) }),
      unmappedLabels: unmapped,
      ...(labels.length > 0 && { labels }),
      fetchedAt: raw.fetchedAt,
    });
  }

  for (const [theater, shows] of unclaimed) {
    warnings.push({
      code: "unclaimed-theater",
      message: `Theater "${theater}" belongs to no venue (${shows} shows skipped); add its theaterId to etiketti/sites.ts`,
      context: { theater, shows },
    });
  }

  return {
    provider: { ...providerOf(site, "etiketti", "buy"), homepage: withUtm(site.homepage) },
    fetchedAt: raw.fetchedAt,
    window,
    venues,
    auditoriums: [...auditoriums.values()],
    listings: [...listings.values()],
    screenings: [...screenings.values()].toSorted(byStartThenId),
    warnings,
  };
};
