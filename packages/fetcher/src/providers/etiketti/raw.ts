import { z } from "zod";

/**
 * eTiketti's public showtimes API (`/api/public/v1/showtimes`), by agreement with eTiketti
 * POS Oy (2026-12-12). Loose objects with only the fields we read; the rest (descriptions,
 * images, cast) is left alone: posters and synopses come from TMDB only.
 */

const Localized = z.looseObject({ fi: z.string().nullish() });
const Coded = z.looseObject({ code: z.string().nullish() }).nullish();

export const EtikettiShow = z.looseObject({
  /** The cinema's eTiketti client: one per site in sites.ts. */
  clientId: z.string(),
  /** The same id as the old pages' `/salikartta?id=`, so screening ids carry over. */
  showId: z.number().int().positive(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }).nullish(),
  tags: z.array(z.looseObject({ name: Localized })),
  availability: z
    .looseObject({
      available: z.number().int().nullish(),
      status: z.string().nullish(),
    })
    .nullish(),
  price: z.looseObject({ amount: z.number().nullish(), currency: z.string().nullish() }).nullish(),
  /** The cinema's own booking page: copied, never requested. */
  purchaseUrl: z.url().nullish(),
  movie: z.looseObject({
    /** The same id as the old pages' `/elokuvat/{id}`, so listing ids carry over. */
    movieId: z.number().int().positive(),
    title: Localized,
    durationMinutes: z.number().int().nullish(),
    ageRating: z.looseObject({ name: Localized }).nullish(),
    dimension: Coded,
    /** "FI", "EN", "OV" (original: unknown). */
    language: Coded,
    /** "FI-SE", "XX" (none). */
    subtitles: Coded,
    genres: z.array(z.looseObject({ name: Localized })).nullish(),
    externalIds: z.looseObject({ imdbId: z.string().nullish() }).nullish(),
    /** "Elokuva", "Ooppera & Baletti", or a cinema's own strand ("Kuvi"). */
    type: z.looseObject({ name: Localized }).nullish(),
  }),
  screen: z.looseObject({ name: z.string().nullish() }).nullish(),
  theater: z.looseObject({ theaterId: z.number().int(), name: z.string().nullish() }),
});
export type EtikettiShow = z.infer<typeof EtikettiShow>;

/** The whole response: every eTiketti cinema's shows for about a week. */
export const EtikettiResponse = z.looseObject({
  data: z.array(z.unknown()),
  meta: z.looseObject({ from: z.string().nullish(), to: z.string().nullish() }).nullish(),
});

export type EtikettiRawSnapshot = {
  fetchedAt: string;
  from: string;
  days: number;
  /** This site's rows of the shared response, unvalidated (the parser validates each). */
  shows: unknown[];
};
