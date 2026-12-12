import { z } from "zod";
import { LabelRule } from "../labels.ts";
import { defineSites, SiteBase, SiteVenue } from "../sites.ts";

/**
 * eTiketti sites: small cinemas that sell tickets on the eTiketti platform. They are read
 * from eTiketti's public showtimes API with a personal key (`ETIKETTI_KEY`), by agreement
 * with eTiketti POS Oy (2026-12-12): free while the service is non-commercial, at most one
 * request per 45 minutes, `utm_source` on every link to a cinema, "Lähde: etiketti.app"
 * credited. The API replaces every other automated read of these cinemas' sites.
 *
 * One response holds every cinema: a site is its `clientId`, a venue its `theaterId`.
 * `pnpm pull` warns `unclaimed-theater` for a theater no venue claims.
 *
 * Origin: Leffavuoro (vendor/leffavuoro/scripts/providers/etiketti.py, AGPL-3.0) for the
 * list of cinemas, re-verified 2026-10-10 against the live sites.
 */

export const EtikettiVenue = SiteVenue.extend({
  /**
   * The API's `theater.theaterId`, unique within a client. Absent for a venue not seen in
   * the API yet: its shows then warn `unclaimed-theater` with the id to add.
   */
  theaterId: z.number().int().nonnegative().optional(),
});
export type EtikettiVenue = z.infer<typeof EtikettiVenue>;

export const EtikettiSite = SiteBase.extend({
  /** The API's `clientId` ("indola" is Bio Rex Kokkola). */
  clientId: z.string().min(1),
  venues: z.array(EtikettiVenue).min(1),
  /** "XX" (no subtitles) is given even when there are subtitles: treat as unknown. */
  noSubtitlesUnreliable: z.boolean().optional(),
  /** Site-specific tag rules, looked up before the shared LABELS table. */
  tags: z.record(z.string(), LabelRule).optional(),
  /** Site-specific "Prefix: Title" rules, merged over COMMON_TITLE_PREFIXES. */
  titlePrefixes: z.record(z.string(), LabelRule).optional(),
});
export type EtikettiSite = z.infer<typeof EtikettiSite>;

/** Ours, on every link to an eTiketti cinema's pages (eTiketti's terms). */
export const UTM_SOURCE = "pekkisgoestomovies";

/** A cinema's URL with our `utm_source` added; any other parameters kept. */
export const withUtm = (url: string): string => {
  const u = new URL(url);
  u.searchParams.set("utm_source", UTM_SOURCE);
  return u.toString();
};

const V = "2026-10-10";

export const ETIKETTI_SITES: EtikettiSite[] = defineSites(EtikettiSite, [
  {
    provider: "kotkanleffat",
    clientId: "kotkanleffat",
    name: "Kotkan Leffat",
    homepage: "https://kotkanleffat.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "kinopalatsi",
        geo: { lat: 60.464416, lon: 26.940987 },
        geoSource: "osm:node/1676791935",
        name: "Kinopalatsi",
        city: "Kotka",
        theaterId: 4,
      },
      {
        slug: "trio-123",
        address: "Kotkankatu 9",
        postalCode: "48100",
        geo: { lat: 60.463428, lon: 26.936563 },
        geoSource: "nominatim",
        name: "Trio 123",
        city: "Kotka",
        theaterId: 5,
      },
    ],
  },
  {
    provider: "biorexkokkola",
    clientId: "indola",
    name: "Bio Rex Kokkola",
    homepage: "https://www.biorex.org",
    verifiedAt: V,
    venues: [
      {
        slug: "kokkola",
        address: "Pitkänsillankatu 33",
        postalCode: "67100",
        geo: { lat: 63.837357, lon: 23.133527 },
        geoSource: "osm:node/207728869",
        name: "Bio Rex",
        city: "Kokkola",
        theaterId: 4,
      },
    ],
    notes: "Independent; not the BioRex chain.",
  },
  {
    provider: "savonkinot",
    clientId: "savonkinot",
    name: "Savon Kinot",
    homepage: "https://www.savonkinot.fi",
    verifiedAt: V,
    // A youth night of films in Savonlinna, the cinema's own strand (2026-11-28).
    tags: { "Savonlinnan nuorten leffayö": { series: "Savonlinnan nuorten leffayö" } },
    venues: [
      {
        slug: "tapio",
        address: "Kauppakatu 27",
        postalCode: "80100",
        geo: { lat: 62.602556, lon: 29.762217 },
        geoSource: "osm:node/256080035",
        name: "Tapio",
        city: "Joensuu",
        theaterId: 4,
      },
      {
        slug: "killa",
        address: "Punkaharjuntie 3",
        postalCode: "57130",
        geo: { lat: 61.866741, lon: 28.898677 },
        geoSource: "osm:node/1150666518",
        name: "Killa",
        city: "Savonlinna",
        theaterId: 5,
      },
      {
        slug: "kuvalinna",
        address: "Olavinkatu 13",
        postalCode: "57130",
        geo: { lat: 61.866907, lon: 28.896621 },
        geoSource: "osm:node/7276302404",
        name: "Kuvalinna",
        city: "Savonlinna",
        theaterId: 6,
      },
      {
        slug: "kuvalipas",
        name: "Kuvalipas",
        city: "Iisalmi",
        theaterId: 7,
        address: "Pohjolankatu 6",
        postalCode: "74100",
        geo: { lat: 63.558534, lon: 27.191831 },
        geoSource: "nominatim",
      },
      {
        slug: "maxim",
        address: "Kauppakatu 27",
        postalCode: "78200",
        geo: { lat: 62.314913, lon: 27.876064 },
        geoSource: "osm:node/12304430425",
        name: "Maxim",
        city: "Varkaus",
        theaterId: 8,
      },
      {
        slug: "kinohovi",
        address: "Hovintie 6",
        geo: { lat: 62.100679, lon: 30.13436 },
        geoSource: "osm:way/340118158",
        name: "Kino-Hovi",
        city: "Kitee",
        theaterId: 9,
      },
    ],
  },
  {
    provider: "kinopirtti",
    clientId: "kinopirtti",
    name: "Kinopirtti",
    homepage: "https://kinopirtti.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "kemi",
        address: "Valtakatu 12",
        postalCode: "94100",
        geo: { lat: 65.737297, lon: 24.566197 },
        geoSource: "nominatim",
        name: "Kinopirtti",
        city: "Kemi",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "leffabuumi",
    clientId: "leffabuumi",
    name: "Leffabuumi",
    homepage: "https://leffabuumi.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "kinolinna",
        geo: { lat: 61.69131, lon: 27.27261 },
        geoSource: "osm:node/1100527721",
        name: "Kinolinna",
        city: "Mikkeli",
        theaterId: 1,
      },
      {
        slug: "ritz",
        address: "Mikonkatu",
        postalCode: "50100",
        geo: { lat: 61.686786, lon: 27.26905 },
        geoSource: "osm:node/600298243",
        name: "Ritz",
        city: "Mikkeli",
        theaterId: 2,
      },
      {
        slug: "kino-saimaa",
        address: "Kirkkotie 3",
        postalCode: "52200",
        geo: { lat: 61.526302, lon: 28.174933 },
        geoSource: "osm:node/8734612902",
        name: "Kino Saimaa",
        city: "Puumala",
        theaterId: 3,
      },
    ],
  },
  {
    provider: "studio123jarvenpaa",
    clientId: "jpstudiot",
    name: "Studio 123 Järvenpää",
    homepage: "https://studiot123.com",
    verifiedAt: V,
    // The cinema's own Wednesday strand, as a film type and a title prefix (2026-12-12).
    tags: { "Ke-Kino": { series: "Ke-Kino" } },
    titlePrefixes: { "Ke-Kino": { series: "Ke-Kino" } },
    venues: [
      {
        slug: "jarvenpaa",
        address: "Helsingintie 12",
        postalCode: "04400",
        geo: { lat: 60.471044, lon: 25.088721 },
        geoSource: "osm:node/298100934",
        name: "Studio 123",
        city: "Järvenpää",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "studio123kouvola",
    clientId: "studio123",
    name: "Studio 123 Kouvola",
    homepage: "https://studio123.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "kuusankoski",
        address: "Kymenlaaksonkatu",
        postalCode: "45700",
        geo: { lat: 60.906534, lon: 26.627534 },
        geoSource: "osm:node/473696813",
        name: "Studio 123",
        city: "Kouvola",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "ihmekompleksi",
    clientId: "ihmekompleksi",
    name: "Ihme Kompleksi",
    homepage: "https://ihmekompleksi.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "kankaanpaa",
        name: "Ihme Kompleksi",
        city: "Kankaanpää",
        theaterId: 4,
        address: "Keskuskatu 28",
        postalCode: "38700",
        geo: { lat: 61.807582, lon: 22.385363 },
        geoSource: "nominatim",
      },
    ],
  },
  {
    provider: "kino123",
    clientId: "kino123",
    name: "Kino 123",
    homepage: "https://kino123.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "kouvola",
        address: "Tervasharjunkatu",
        postalCode: "45720",
        geo: { lat: 60.876964, lon: 26.650293 },
        geoSource: "osm:way/206082598",
        name: "Kino 123",
        city: "Kouvola",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "kinotar",
    clientId: "kinotar",
    name: "Kinotar 123",
    homepage: "https://jamsankinotar.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "jamsa",
        address: "Pääskyläntie 25",
        postalCode: "42100",
        geo: { lat: 61.873137, lon: 25.173818 },
        geoSource: "nominatim",
        name: "Kinotar 123",
        city: "Jämsä",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "kinojuha",
    clientId: "kinojuha",
    name: "Kino Juha",
    homepage: "https://kinojuha.fi",
    verifiedAt: V,
    notes: "Two theaters on one client: the main hall and the VIP-Sali, each its own venue.",
    // A daytime screening; the price is the ticket's own, read elsewhere (2026-11-03).
    tags: { "Päivänäytös 12€": {} },
    venues: [
      {
        slug: "kino-juha",
        address: "Keskustie 7",
        postalCode: "01900",
        geo: { lat: 60.461579, lon: 24.806087 },
        geoSource: "osm:way/305580053",
        name: "Kino Juha",
        city: "Nurmijärvi",
        theaterId: 4,
      },
      {
        slug: "vip-sali",
        address: "Keskustie 7",
        postalCode: "01900",
        geo: { lat: 60.462821, lon: 24.804487 },
        geoSource: "osm:node/13684947367",
        name: "Kino Juha VIP-Sali",
        city: "Nurmijärvi",
        theaterId: 5,
      },
    ],
  },
  {
    provider: "biogrand",
    clientId: "biogrand",
    name: "Bio Grand",
    homepage: "https://biogrand.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "vantaa",
        address: "Kielotie 7",
        postalCode: "01300",
        geo: { lat: 60.289696, lon: 25.036234 },
        geoSource: "osm:node/477201172",
        name: "Bio Grand",
        city: "Vantaa",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "biovuoksi",
    clientId: "biovuoksi",
    name: "Bio Vuoksi",
    homepage: "https://biovuoksi.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "imatra",
        address: "Torikatu 13",
        geo: { lat: 61.225873, lon: 28.833082 },
        geoSource: "osm:node/3790585786",
        name: "Bio Vuoksi",
        city: "Imatra",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "kinoiiris",
    clientId: "kinoiiris",
    name: "Kino Iiris",
    homepage: "https://kinoiiris.com",
    verifiedAt: V,
    venues: [
      {
        slug: "lahti",
        address: "Saimaankatu 12",
        postalCode: "15140",
        geo: { lat: 60.982536, lon: 25.666838 },
        geoSource: "osm:node/5261729786",
        name: "Kino Iiris",
        city: "Lahti",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "joutsankino",
    clientId: "joutsankino",
    name: "Joutsan Kino",
    homepage: "https://kino.joutsa.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "joutsa",
        address: "Jousitie 27",
        postalCode: "19650",
        geo: { lat: 61.739517, lon: 26.111957 },
        geoSource: "nominatim",
        name: "Joutsan Kino",
        city: "Joutsa",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "kkino",
    clientId: "k-kino",
    name: "K-Kino",
    homepage: "https://k-kino.fi",
    verifiedAt: V,
    titlePrefixes: { "Kauhujen Kangasala -elokuvanäytös": { series: "Kauhujen Kangasala" } },
    venues: [
      {
        slug: "kangasala",
        address: "Kuohunharjuntie 6",
        postalCode: "36200",
        geo: { lat: 61.46328, lon: 24.073056 },
        geoSource: "nominatim",
        name: "K-Kino",
        city: "Kangasala",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "biograni",
    clientId: "biograni",
    name: "Bio Grani",
    homepage: "https://biograni.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "kauniainen",
        address: "Teinikuja 4",
        postalCode: "02700",
        geo: { lat: 60.21439, lon: 24.725234 },
        geoSource: "osm:node/614453911",
        name: "Bio Grani",
        city: "Kauniainen",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "cine",
    clientId: "cine",
    name: "Cine",
    homepage: "https://kiertue.cine.fi",
    verifiedAt: V,
    notes:
      "Touring cinema. Nikkilä was not in the API's first response (2026-12-12): no theaterId yet.",
    venues: [
      {
        slug: "keuda-talo",
        address: "Keskikatu 3A",
        postalCode: "04200",
        geo: { lat: 60.405191, lon: 25.101092 },
        geoSource: "osm:node/9839721870",
        name: "Cine Keuda-talo",
        city: "Kerava",
        theaterId: 4,
      },
      {
        slug: "nikkila",
        address: "Pohjoinen koulutie 2",
        postalCode: "04130",
        geo: { lat: 60.375475, lon: 25.266763 },
        geoSource: "nominatim",
        name: "Cine Nikkilä",
        city: "Sipoo",
      },
    ],
  },
  {
    provider: "kinokaustinen",
    clientId: "kinokaustinen",
    name: "Kino Kaustinen",
    homepage: "https://kinokaustinen.fi",
    verifiedAt: "2026-10-15",
    notes:
      "No programme in September 2026 (Leffavuoro); five films on 2026-10-15. Address from OSM (the cinema's page prints none).",
    venues: [
      {
        slug: "kaustinen",
        name: "Kino Kaustinen",
        city: "Kaustinen",
        address: "Pajalantie 19",
        postalCode: "69600",
        geo: { lat: 63.5451684, lon: 23.6965105 },
        geoSource: "osm:way/768088981",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "cinemaniagara",
    clientId: "niagara",
    name: "Cinema Niagara",
    homepage: "https://cinemaniagara.fi",
    verifiedAt: V,
    noSubtitlesUnreliable: true,
    // The tag of the special series "PUOLALAISIA ELOKUVIA" (2026-10-16, per the maintainer);
    // elsewhere "Puola" could as well be a language.
    // "Cinemadrome": a night of genre classics, several on 35 mm (2026-10-24; seen 2026-10-18).
    tags: {
      "Ensi-ilta": {},
      Puola: { series: "Puolalaisia elokuvia" },
      Cinemadrome: { series: "Cinemadrome" },
    },
    notes: '"Ensi-ilta" here is the original premiere, not a Finnish one: kept as a label only.',
    venues: [
      {
        slug: "tampere",
        geo: { lat: 61.495435, lon: 23.763675 },
        geoSource: "osm:node/896600870",
        name: "Cinema Niagara",
        city: "Tampere",
        theaterId: 4,
      },
    ],
  },
  {
    provider: "elokuvateatteristar",
    clientId: "star",
    name: "Elokuvateatteri Star",
    homepage: "https://elokuvateatteristar.fi",
    verifiedAt: V,
    // The cinema's own strand, as a title prefix (2026-12-12).
    titlePrefixes: { "Star House Movie": { series: "Star House Movie" } },
    noSubtitlesUnreliable: true,
    venues: [
      {
        slug: "oulu",
        address: "Kalliotie 6",
        postalCode: "90500",
        geo: { lat: 65.024569, lon: 25.48275 },
        geoSource: "osm:node/355551782",
        name: "Star",
        city: "Oulu",
        theaterId: 4,
      },
    ],
  },
  {
    // Moved from Nexxo by 2026-10-24: its Nexxo API answered 404 and /esitysajat/ was gone,
    // while the front page ran on eTiketti. Same provider id and venue slug, so the venue
    // keeps its history.
    provider: "kinomarilyn",
    clientId: "marilyn",
    name: "Kino Marilyn",
    homepage: "https://kinomarilyn.fi",
    verifiedAt: "2026-10-25",
    // The cinema's club for adults, its own strand (2026-10-31).
    tags: { "Aikuisten leffakerho": { series: "Aikuisten leffakerho" } },
    venues: [
      {
        slug: "loviisa",
        name: "Kino Marilyn",
        city: "Loviisa",
        theaterId: 4,
        address: "Kuningattarenkatu 17",
        postalCode: "07900",
        geo: { lat: 60.458467, lon: 26.225406 },
        geoSource: "osm:node/2104773059",
      },
    ],
  },
  {
    provider: "haapamaenelokuvat",
    clientId: "haapamaki",
    name: "Haapamäen Elokuvat",
    homepage: "https://haapamaenelokuvat.fi",
    verifiedAt: V,
    venues: [
      {
        slug: "haapamaki",
        name: "Haapamäen Elokuvat",
        city: "Keuruu",
        theaterId: 4,
        address: "Pihlajavedentie 1A",
        postalCode: "42800",
        geo: { lat: 62.253529, lon: 24.456869 },
        geoSource: "nominatim",
      },
    ],
  },
]);
