import {
  Availability,
  FinnishRating,
  Lang,
  Projection,
  ScreeningTag,
  type ProviderBatch,
} from "@pgtm/model";
import { z } from "zod";
import { own } from "../lib/records.ts";
import { findSeries } from "../series/registry.ts";
import { labelKey } from "./label-key.ts";

/**
 * What a cinema's free-text label (a show type, a tag, a note, a title prefix) means.
 * The shared table is LABELS below; sites override or extend it in their sites.ts.
 * - `{}`: ignore (a label that only means something inside the cinema)
 * - `tags`: screening tags; `series`: a series or festival name (resolved against
 *   config/series.json by the pull); `event: true`: the listing is event cinema
 * - the rest set one fact each: bar service, the age limit that comes with it,
 *   availability, the spoken language, subtitles ("none" or a language), projection.
 * A label with no rule is not guessed at: it goes to `unmappedLabels` (docs/classification.md).
 */
export const LabelRule = z.object({
  tags: z.array(ScreeningTag).optional(),
  series: z.string().optional(),
  event: z.boolean().optional(),
  licensed: z.boolean().optional(),
  ageLimit: FinnishRating.optional(),
  availability: Availability.optional(),
  audio: Lang.optional(),
  dubbed: z.boolean().optional(),
  subtitles: z.union([z.literal("none"), Lang]).optional(),
  projection: Projection.optional(),
});
export type LabelRule = z.infer<typeof LabelRule>;

/**
 * Labels Finnish cinemas print, one meaning each wherever they appear: as a title prefix
 * ("Ennakkonäytös: Pikkuli"), an eTiketti tag, a Nexxo show type, a Kinola note.
 * Matched without regard to case, punctuation or spacing (labelKey).
 */
export const LABELS: Record<string, LabelRule> = {
  // Occasion
  "Ennakkoensi-ilta": { tags: ["preview"] },
  Ennakkonäytös: { tags: ["preview"] },
  Ennakkonäytökset: { tags: ["preview"] },
  Ennakko: { tags: ["preview"] },
  "Ensi-ilta": { tags: ["premiere"] },
  // A loyalty programme's preview, the film named only in the synopsis (Finnkino, 2026-11-13).
  "MyFazer-ennakkonäytös": { tags: ["preview"] },
  // A re-run in cinemas again ("RE-RELEASE": BioRex's Dune, 2026-11-10; "Rocky - 50th
  // Anniversary"); how old the film is decides the derived "classic" tag, not the label.
  "Re-release": {},
  "50th Anniversary": {},
  // For students (Bio Rex Kokkola, 2026-11-12); no discount stated.
  Opiskelijanäytös: {},
  // Festival programme headings in titles ("NV26: Avajaiselokuva: …", 2026-11-08).
  Avajaiselokuva: {},
  Päätöselokuva: {},
  "Finlandia-gaala": {},
  // A genre printed as a tag (Savon Kinot); known, says nothing about the screening.
  Dokumentti: {},
  Tekijävieras: { tags: ["guest"] },
  Paneelikeskustelu: {},
  // A discussion after the film (Kino Iiris, Kino Aurora, 2026-11-04): who leads it is not
  // stated, so not "guest"; the label itself is kept.
  Keskustelu: {},
  Keskustelutilaisuus: {},
  // An extra screening added to the run (Savon Kinot, 2026-11-03).
  Lisänäytös: {},
  // The same in Bio Pallas's words, "EXTRANÄYTÖS" (2026-12-17).
  Extranäytös: {},
  // A film back for one more screening, "vielä kerran!" (Kaarre, 2026-12-17).
  "Vielä kerran": {},
  // A screening with an intermission ("Lapin sota: VÄLIAIKA!", "(väliajalla)"), 2026-11-03.
  Väliaika: {},
  Väliajalla: {},
  // Refreshments in the intermission, in the ticket's price (eTiketti's API, 2026-12-12).
  "Väliaikatarjoilu sisältyy lipun hintaan": {},
  // A daytime screening with coffee (Kino-Kuva, 2026-11-02); no audience stated.
  "Leffa-kaffinäytös": {},
  "Suomen ensi-ilta": { tags: ["premiere"] },
  "Viimeinen näytös": { tags: ["last-screening"] },
  "Viimeinen esitys": { tags: ["last-screening"] },
  "Viimeiset näytökset": { tags: ["last-screening"] },
  "Viimeiset esitykset": { tags: ["last-screening"] },
  // A re-run by request (Kino Visio, 2026-12-30).
  Toiveuusinta: {},
  // Kino Pirtti (2026-10-27); Finnkino's attribute of the same name is in its own table.
  Klassikko: { tags: ["classic"] },
  // Audience
  Vauvakino: { tags: ["baby"] },
  Perhekino: { tags: ["kids"] },
  Lastenkino: { tags: ["kids"] },
  Seniorikino: { tags: ["senior"] },
  Seniorinäytös: { tags: ["senior"] },
  // Hopeatähti: daytime screenings for older audiences and pensioners, as series and clubs
  // around Finland (the maintainer, 2026-10-21).
  Hopeatähti: { series: "Hopeatähti", tags: ["senior"] },
  "Hopeatähti-kerho": { series: "Hopeatähti", tags: ["senior"] },
  "Hopeatähti-sarja": { series: "Hopeatähti", tags: ["senior"] },
  // Hopeatähdet: a festival for older audiences at Kino Kuvakukko (not the strand above)
  "Hopeatähdet-festivaali": { series: "Hopeatähdet", tags: ["senior"] },
  "Hopeatähdet-elokuvafestivaali": { series: "Hopeatähdet", tags: ["senior"] },
  "Hopeatähdet-festivaalin avajaisnäytös": { series: "Hopeatähdet", tags: ["senior"] },
  // "First time at the movies", for small children (Bio Marilyn, 2026-10-20).
  "EkaKertaLeffassa-näytös": { series: "EkaKertaLeffassa", tags: ["kids"] },
  EkaKertaLeffassa: { series: "EkaKertaLeffassa", tags: ["kids"] },
  // Knitting screenings, the Neulekino strand by its alias (config/series.json): Cine
  // Mäntsälä's "Neulontanäytös!" (2026-12-07), Bio Pallas's and Kino Hamina's lines.
  Neulontanäytös: { series: "Neulontanäytös" },
  Neulekino: { series: "Neulekino" },
  // Event cinema
  Ooppera: { tags: ["event-cinema"], event: true },
  // The Royal Opera House's seasons in cinemas, as title prefixes (Kino Tapiola, Gilda).
  "The Royal Opera": { tags: ["event-cinema"], event: true, series: "The Royal Opera" },
  "The Royal Ballet": { tags: ["event-cinema"], event: true, series: "The Royal Ballet" },
  Baletti: { tags: ["event-cinema"], event: true },
  "Oopperat ja muut eventit": { tags: ["event-cinema"], event: true },
  // eTiketti's film types and tags (its API, 2026-12-12); "Tapahtuma" (an event) says no more.
  "Ooppera & Baletti": { tags: ["event-cinema"], event: true },
  Konsertti: { tags: ["event-cinema"], event: true },
  Tapahtuma: { event: true },
  // "Other events": a New Year's show on stage (Kino Marilyn, 2026-12-30).
  "Muut tapahtumat": { event: true },
  // A programme of short films as one screening (Cinema Niagara, 2026-12-12), or a day of
  // them, each film named after the prefix (Kino Laika, 2026-12-13): not on TMDB.
  Lyhytelokuvamaraton: { event: true },
  Lyhytelokuvapäivä: { event: true },
  // Live music in the cinema (Bio Marlon's row note, 2026-12-13).
  "Jatsi-ilta": { event: true },
  // Bio Marilyn's Christmas classics, "JouluSpeciaali:Die Hard" (2026-12-13).
  JouluSpeciaali: {},
  // Extras, price
  Tekijävierailu: { tags: ["guest"] },
  // "Kyllä isä osaa Espanjassa TEKIJÄVIERAILULLA" (Kino Lumo, Kino Piispanristi, 2026-11-29).
  Tekijävierailulla: { tags: ["guest"] },
  // A daytime screening: the time says it already (Kino Juha, 2026-11-24).
  Päivänäytös: {},
  // English subtitles, which BioRex's own field states too (2026-11-24).
  "ENG SUB": { subtitles: "en" },
  Tekijöitä: { tags: ["guest"] },
  "Vapaa pääsy": { tags: ["free"] },
  "Ilmainen sisäänpääsy": { tags: ["free"] },
  Ilmaisnäytös: { tags: ["free"] },
  "Edullinen päivänäytös": { tags: ["discount"] },
  // Bar service; the age limit only where the label states it (Finnkino separates the two).
  Anniskelunäytös: { licensed: true },
  "Anniskelunäytös K18": { licensed: true, ageLimit: "K-18" },
  "Anniskelunäytös K-18": { licensed: true, ageLimit: "K-18" },
  // The age first: Bio Rex Kokkola (2026-10-18).
  "K18 - Anniskelunäytös": { licensed: true, ageLimit: "K-18" },
  "K-18 - Anniskelunäytös": { licensed: true, ageLimit: "K-18" },
  // Availability
  // Tickets at the door on the day only (Bio Pallas, 2026-11-13); the model has no field for it.
  "Ei lippuvarauksia": {},
  "Inga biljettbokningar": {},
  Kiirehdi: { availability: "few-left" },
  "Viimeiset liput": { availability: "few-left" },
  Loppuunmyyty: { availability: "sold-out" },
  // "Fully booked": Cinema Niagara's eTiketti tag (2026-10-27).
  Loppuunvarattu: { availability: "sold-out" },
  // Language
  "Puhuttu suomeksi": { audio: "fi", dubbed: true },
  "Puhuttu ruotsiksi": { audio: "sv", dubbed: true },
  "Puhuttu englanniksi": { audio: "en" },
  "Ei tekstitystä": { subtitles: "none" },
  // Kino Pirtti (2026-10-26).
  "Englanninkielinen tekstitys": { subtitles: "en" },
  // Bio Pallas (2026-11-02).
  "Tekstitys vain englanniksi": { subtitles: "en" },
  "Ei puhetta": { audio: "zxx", tags: ["no-dialogue"] },
  "Ei dialogia": { audio: "zxx", tags: ["no-dialogue"] },
  // Accessibility: subtitles describing sound too, for the hard of hearing
  "Kuvaileva tekstitys": { tags: ["captions"] },
  "Tekstitetty heikkokuuloisille": { tags: ["captions"] },
  "Tekstitys heikkokuuloisille": { tags: ["captions"] },
  Kuvailutulkkaus: { tags: ["audio-description"] },
  // Projection
  "35mm": { projection: "35mm" },
  "35 mm": { projection: "35mm" },
  "70mm": { projection: "70mm" },
  "70 mm": { projection: "70mm" },
  // Meaningful only inside the cinema
  Erikoisnäytös: {},
};

/** "Prefix: Title" labels: the shared table (kept under its old name for the adapters). */
export const COMMON_TITLE_PREFIXES: Record<string, LabelRule> = LABELS;

export { labelKey };

/** The rule for a label, looked up in each table in turn (site rules first). */
export const findLabel = (
  label: string,
  ...tables: Record<string, LabelRule>[]
): LabelRule | undefined => {
  const key = labelKey(label);
  for (const table of tables) {
    const exact = own(table, label);
    if (exact) {
      return exact;
    }
    const hit = Object.entries(table).find(([k]) => labelKey(k) === key)?.[1];
    if (hit) {
      return hit;
    }
  }
  return undefined;
};

/** What a set of matched rules says, merged; later rules win for single facts. */
export type LabelEffects = {
  tags: ScreeningTag[];
  series: string[];
  event?: boolean;
  licensed?: boolean;
  ageLimit?: FinnishRating;
  availability?: Availability;
  audio?: Lang;
  dubbed?: boolean;
  // "none" never passes Lang's pattern; the union documents the sentinel.
  // oxlint-disable-next-line typescript/no-redundant-type-constituents
  subtitles?: "none" | Lang;
  projection?: Projection;
};

export const labelEffects = (rules: (LabelRule | undefined)[]): LabelEffects => {
  const effects: LabelEffects = { tags: [], series: [] };
  for (const rule of rules) {
    if (!rule) {
      continue;
    }
    effects.tags.push(...(rule.tags ?? []));
    if (rule.series) {
      effects.series.push(rule.series);
    }
    for (const key of [
      "event",
      "licensed",
      "ageLimit",
      "availability",
      "audio",
      "dubbed",
      "subtitles",
      "projection",
    ] as const) {
      if (rule[key] !== undefined) {
        Object.assign(effects, { [key]: rule[key] });
      }
    }
  }
  effects.tags = [...new Set(effects.tags)];
  effects.series = [...new Set(effects.series)];
  return effects;
};

/** A label's rule, matched without regard to case or punctuation. */
// A series the registry knows is a label too: "Kuukauden pohjoismainen: Knyckertz",
// "Geel (Taidekaupungin elokuvajuhlat)". The pull resolves the name to its id.
export const ruleFor = (rules: Record<string, LabelRule>, label: string): LabelRule | undefined =>
  findLabel(label, rules) ?? (findSeries(label) ? { series: label } : undefined);

/**
 * "Ennakkonäytös: Pikkuli" -> { title: "Pikkuli", rule } when the prefix has a rule.
 * Only listed prefixes are touched: "Ryhmä Hau: Dinoelokuva" is a title, not a label.
 * The same labels at the end: "Pirjo i Sverige – Vauvakino", "Pikkuli (Ennakkonäytös!)",
 * "Tonttu ILMAISNÄYTÖS", "Lapin sota: VÄLIAIKA!".
 */
export const splitTitlePrefix = (
  raw: string,
  rules: Record<string, LabelRule>,
): { title: string; rule?: LabelRule; label?: string } => {
  const title = raw.trim();
  // "Ennakkonäytös: Pikkuli", or an exclamation mark: "ERIKOISNÄYTÖS! Lapin sota" (Sun Kino).
  const prefix = title.match(/^([^:]+):\s*(.+)$/) ?? title.match(/^([^:!]+)!\s+(.+)$/);
  const prefixRule = prefix ? ruleFor(rules, prefix[1]!.trim()) : undefined;
  if (prefix && prefixRule) {
    return { title: prefix[2]!.trim(), rule: prefixRule, label: prefix[1]!.trim() };
  }
  // Before a dash: "Opiskelijanäytös - Kojootti vs. ACME" (Bio Rex Kokkola, 2026-11-12).
  const dashed = title.match(/^([^–-]+?)\s+[–-]\s+(.+)$/);
  const dashedRule = dashed ? ruleFor(rules, dashed[1]!.trim()) : undefined;
  if (dashed && dashedRule) {
    return { title: dashed[2]!.trim(), rule: dashedRule, label: dashed[1]!.trim() };
  }
  // The same labels after a dash at the end: "Pirjo i Sverige – Vauvakino".
  const suffix = title.match(/^(.+?)\s+[–-]\s+([^–-]+)$/);
  const suffixRule = suffix ? ruleFor(rules, suffix[2]!.trim()) : undefined;
  if (suffix && suffixRule) {
    return { title: suffix[1]!.trim(), rule: suffixRule, label: suffix[2]!.trim() };
  }
  // A label after a plus at the end: "Metsäsota ja rauha + keskustelu" (Savon Kinot).
  const plus = title.match(/^(.+?)\s+\+\s*([^+]+)$/);
  const plusRule = plus ? ruleFor(rules, plus[2]!.trim()) : undefined;
  if (plus && plusRule) {
    return { title: plus[1]!.trim(), rule: plusRule, label: plus[2]!.trim() };
  }
  // A label hyphenated to the end: "Dyyni: Osa kolme -ennakkonäytös!" (Kinotar, 2026-12-12).
  // Only the rule tables, as below: "Late Lammas -elokuva: …" keeps its title.
  const hyphen = title.match(/^(.*\S)\s+-([^\s–-][^–-]*?)!?$/);
  const hyphenRule = hyphen ? findLabel(hyphen[2]!, rules) : undefined;
  if (hyphen && hyphenRule) {
    return { title: hyphen[1]!.trim(), rule: hyphenRule, label: hyphen[2]! };
  }
  // A label after a colon at the end: "Lapin sota: VÄLIAIKA!" (Sun Kino). Only the rule
  // tables, as below: "Ryhmä Hau: Dinoelokuva" keeps its title.
  const after = title.match(/^(.+):\s*([^:]+?)!?$/);
  const afterRule = after ? findLabel(after[2]!, rules) : undefined;
  if (after && afterRule) {
    return { title: after[1]!.trim(), rule: afterRule, label: after[2]! };
  }
  // A capitalised word at the end, no separator: "Tonttu ILMAISNÄYTÖS" (Ihmekompleksi). Only
  // the rule tables, as below.
  const caps = title.match(/^(.*\S)\s+([A-ZÅÄÖ][A-ZÅÄÖ-]{3,})!?$/);
  const capsRule = caps ? findLabel(caps[2]!, rules) : undefined;
  if (caps && capsRule) {
    return { title: caps[1]!.trim(), rule: capsRule, label: caps[2]! };
  }
  // The whole title is a label: "Knitting Cinema!" (Ritz, the film announced later). Only the
  // rule tables: a film named like a registered series keeps its title.
  const whole = findLabel(title.replace(/!+$/, ""), rules);
  if (whole) {
    return { title, rule: whole, label: title.replace(/!+$/, "") };
  }
  // In parentheses at the end, an exclamation mark allowed: "(Ennakkonäytös!)" (TMB).
  const paren = title.match(/^(.+?)\s*\(([^()]+?)!?\)$/);
  const parenRule = paren ? ruleFor(rules, paren[2]!.trim()) : undefined;
  if (paren && parenRule) {
    return { title: paren[1]!.trim(), rule: parenRule, label: paren[2]!.trim() };
  }
  return { title };
};

/**
 * splitTitlePrefix up to `depth` times, for titles with a festival and an occasion:
 * "Rokumentti: Metsäsota ja rauha + keskustelu", "NV26: Avajaiselokuva: Sanguine" (2026-11-08).
 */
export const splitTitleLabels = (
  raw: string,
  rules: Record<string, LabelRule>,
  depth = 2,
): { title: string; rules: LabelRule[]; labels: string[] } => {
  let title = raw.trim();
  const found: LabelRule[] = [];
  const labels: string[] = [];
  for (let i = 0; i < depth; i += 1) {
    const split = splitTitlePrefix(title, rules);
    if (!split.rule) {
      break;
    }
    found.push(split.rule);
    labels.push(split.label ?? "");
    title = split.title;
  }
  return { title, rules: found, labels: labels.filter(Boolean) };
};

/**
 * A label with a date after a comma or dash at the end of a title: "Lapin Sota , Ensi-ilta
 * 23.10." -> { title: "Lapin Sota", label: "Ensi-ilta 23.10.", rule, day: 23, month: 10 }.
 * The rule holds only on that day (the premiere is one screening's, not the run's). Only
 * labels the rules know are taken off; any other text stays in the title.
 */
export const splitDatedLabel = (
  raw: string,
  rules: Record<string, LabelRule>,
): { title: string; label?: string; rule?: LabelRule; day?: number; month?: number } => {
  const title = raw.trim();
  // The last comma, or dash between spaces ("Ensi-ilta" keeps its own hyphen).
  const m = title.match(/^(.+)(?:\s*,\s*|\s+[–-]\s+)(.+?)\s+(\d{1,2})\.(\d{1,2})\.?$/);
  const rule = m ? findLabel(m[2]!, rules) : undefined;
  if (!m || !rule) {
    return { title };
  }
  return {
    title: m[1]!.trim(),
    label: title.slice(m[1]!.length).replace(/^(?:\s*,\s*|\s+[–-]\s+)/, ""),
    rule,
    day: Number(m[3]),
    month: Number(m[4]),
  };
};

/**
 * A booking that is no public screening, listed in a programme: "Yksityistilaisuus"
 * (Kino Tervakoski 2026-10-17, Bio Pallas 2026-10-19), "Yksityisnäytös", a corporate event
 * ("Yritystapahtuma"), a hall rented out ("Tilavaraus - 6h", BioRex 2026-10-20) or a press
 * screening ("Lehdistönäytös", Gilda 2026-12-13). Nothing
 * to list and nothing missing, so parsers skip it without a warning.
 */
export const isPrivateBooking = (title: string): boolean =>
  /^(?:yksityistilaisuus|yksityisnäytös|yksityinen tilaisuus|suljettu tilaisuus|yritystapahtuma|tilavaraus|lehdistönäytös)\b/i.test(
    title.trim(),
  );

export type Version = {
  dubbed?: boolean;
  /** Audio language the version marker states. */
  audio?: Lang;
  dimension?: "2d" | "3d";
};

/** Version markers at the end of a title, as Finnish cinemas write them. */
const VERSIONS: [RegExp, Version][] = [
  [
    // "DUP." is a typo seen in the wild for DUB.
    /^(?:dub|dup|dubattu|suomeksi|suomeksi puhuttu|puhuttu suomeksi|puhu(?:mme|taan) suomea!?)\.?$/i,
    { dubbed: true, audio: "fi" },
  ],
  [/^(?:på svenska|ruotsiksi)$/i, { dubbed: true, audio: "sv" }],
  [/^(?:englanniksi|eng|english|eng(?:lish)? audio)$/i, { dubbed: false, audio: "en" }],
  [/^(?:orig|original|alkuperäinen|sub|tekstitetty)$/i, { dubbed: false }],
  // A cut of the film, not a different film: strip it so TMDB matching sees the title.
  [/^(?:ohjaajan versio|director's cut|restauroitu|restored)$/i, {}],
  // A restoration, not a different film: "Hard Boiled 4k" (Night Visions, 2026-11-08).
  [/^4k$/i, {}],
  [/^2d$/i, { dimension: "2d" }],
  [/^3d$/i, { dimension: "3d" }],
];

/**
 * Strips version markers ("(DUB)", "SUB", "(suomeksi)", "2D") off the end of a title and
 * returns what they say, so all versions of a film share one title for TMDB matching.
 */
export const splitVersion = (raw: string): { title: string; version: Version } => {
  let title = raw.trim();
  const version: Version = {};
  // A leading marker: "På svenska: Bortglömda ön" (Bio Forum).
  const lead = title.match(/^([^:]+):\s*(.+)$/);
  const leadHit = lead && VERSIONS.find(([re]) => re.test(lead[1]!.trim()));
  if (lead && leadHit) {
    Object.assign(version, leadHit[1]);
    title = lead[2]!.trim();
  }
  // A sentence after the title: "Late Lammas -elokuva: Hämäräpuuhissa Elokuva on tekstitetty!"
  // (Kino Olympia, 2026-10-29), with any marker above: "Elokuva on suomeksi puhuttu".
  const sentence = title.match(/^(.*\S)\s+Elokuva on ([^!.]+)[!.]?$/);
  const sentenceHit = sentence && VERSIONS.find(([re]) => re.test(sentence[2]!.trim()));
  if (sentence && sentenceHit) {
    Object.assign(version, sentenceHit[1]);
    title = sentence[1]!.trim();
  }
  // A trailing capitalised language: "Unohdettu saari SUOMEKSI", "… PÅ SVENSKA" (Cinemahouse).
  // Upper case only, so a title that merely ends in the word is left alone.
  const caps = title.match(/^(.*\S)\s+(SUOMEKSI|RUOTSIKSI|ENGLANNIKSI|PÅ SVENSKA)$/);
  const capsHit = caps && VERSIONS.find(([re]) => re.test(caps[2]!));
  if (caps && capsHit) {
    Object.assign(version, capsHit[1]);
    title = caps[1]!.trim();
  }
  for (;;) {
    // A bare marker at the very end comes first, so a dash earlier in the title does not hide
    // it: "Escape from New York - Pako New Yorkista 4K" (Finnkino, 2026-11-10).
    const bare = title.match(/^(.*?)\s*\b(DU[BP]\.?|SUB|ORIG|ENG|2D|3D|4K)$/i);
    const bareHit = bare && VERSIONS.find(([re]) => re.test(bare[2]!));
    if (bare && bareHit && bare[1]) {
      Object.assign(version, bareHit[1]);
      title = bare[1].trim();
      continue;
    }
    // "(DUB)", "[Eng Audio]" (Ritz), "*Puhumme suomea!*" (Kino Kellokas, 2026-12-13), or after
    // a comma or dash: "Unohdettu saari, englanniksi".
    const m = title.match(
      /^(.*?)\s*(?:\(([^()]+)\)|\[([^[\]]+)\]|\*([^*]+)\*|(?:,|\s[–-])\s*([^,()–-]+))$/i,
    );
    const marker = m && (m[2] ?? m[3] ?? m[4] ?? m[5])?.trim();
    const hit = marker ? VERSIONS.find(([re]) => re.test(marker)) : undefined;
    if (!m || !hit || !m[1]) {
      return { title, version };
    }
    Object.assign(version, hit[1]);
    title = m[1].trim();
  }
};

/**
 * Tags that follow from other facts, whichever parser set them: a screening whose only
 * audio is "zxx" (no linguistic content: "Ei puhetta", a silent film) has no dialogue.
 */
export const deriveTags = (batch: ProviderBatch): ProviderBatch => ({
  ...batch,
  screenings: batch.screenings.map((s) =>
    s.audio.length === 1 && s.audio[0] === "zxx" && !s.tags.includes("no-dialogue")
      ? { ...s, tags: [...s.tags, "no-dialogue"] }
      : s,
  ),
});

/**
 * A film released this many years ago or more is shown again, whoever shows it: a derived
 * `classic` tag, next to the cinemas' own "Klassikko" (Finnkino). The front page lists these
 * as re-runs ("Uusintaesitykset"). 5 years, the maintainer's choice (2026-10-20), takes in
 * anniversary and re-releases like Avengers: Endgame Encore (2019), not this year's films.
 */
export const CLASSIC_AGE_YEARS = 5;

/**
 * The screening tagged `domestic` when Finland is among its film's production countries (TMDB's,
 * or the cinema's own for an unmatched listing); unchanged otherwise.
 */
export const withDomesticTag = <S extends { tags: ScreeningTag[] }>(
  screening: S,
  countries: readonly string[] | undefined,
): S =>
  countries?.includes("FI") && !screening.tags.includes("domestic")
    ? { ...screening, tags: [...screening.tags, "domestic"] }
    : screening;

/** The screening tagged `classic` when its film's `year` is old enough; unchanged otherwise. */
export const withClassicTag = <S extends { tags: ScreeningTag[] }>(
  screening: S,
  year: number | undefined,
  currentYear: number,
): S =>
  year !== undefined &&
  currentYear - year >= CLASSIC_AGE_YEARS &&
  !screening.tags.includes("classic")
    ? { ...screening, tags: [...screening.tags, "classic"] }
    : screening;
