import { z } from "zod";
import { LabelRule } from "../labels.ts";
import { defineSites, SiteBase, SiteVenue } from "../sites.ts";

/**
 * Kino Rio (Suonenjoki): the WordPress front page has one `article.kr-front-movie` per film
 * (its own theme since 2026-12-28): the title in `h2`, rows "Pe 16.10. klo 18.30", facts
 * ("Kesto: 2 h 8 min", "Liput: 15 €"), the rating as a symbol and notes ("viimeinen
 * esitys"). Found through nytleffaan.fi's directory (2026-10-16).
 */
export const KinoRioSite = SiteBase.extend({
  /** The page with the programme. */
  programme: z.url(),
  venues: z.array(SiteVenue).length(1),
  /** Site-specific "Prefix: Title" rules, merged over COMMON_TITLE_PREFIXES. */
  titlePrefixes: z.record(z.string(), LabelRule).optional(),
});
export type KinoRioSite = z.infer<typeof KinoRioSite>;

export const KINORIO_SITES: KinoRioSite[] = defineSites(KinoRioSite, [
  {
    provider: "kinorio",
    name: "Kino Rio",
    homepage: "https://kinorio.fi",
    programme: "https://kinorio.fi/",
    verifiedAt: "2026-12-30",
    notes:
      "Address from nytleffaan.fi's directory (Asemakatu 1, 77600 Suonenjoki); OSM has the cinema node. The next week (Fri–Thu) is published by Tuesday. Tickets at the door.",
    venues: [
      {
        slug: "suonenjoki",
        name: "Kino Rio",
        city: "Suonenjoki",
        address: "Asemakatu 1",
        postalCode: "77600",
        geo: { lat: 62.6262457, lon: 27.1267933 },
        geoSource: "osm:node/603326022",
      },
    ],
  },
]);
