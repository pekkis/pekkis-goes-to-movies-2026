import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import type { APIContext } from "astro";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { createApi } from "../../src/lib/api.ts";
import SearchPage from "../../src/pages/fi/etsi.astro";
import { GET } from "../../src/pages/fi/etsi.json.ts";
import { fakeFetch, NOON_INSTANT, screening } from "../fixtures.ts";

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
  container.addServerRenderer({ renderer: reactRenderer, name: "@astrojs/react" });
  container.addClientRenderer({ name: "@astrojs/react", entrypoint: "@astrojs/react/client.js" });
});

const hit = (id: string, title: string, next: string | null, last: string | null) => ({
  score: 1,
  film: { ...screening().film, id, title, originalTitle: null, year: 2026 },
  nextShowing: next,
  lastShowing: last,
});
const fake = fakeFetch({
  "/v1/films/search": [
    hit("tmdb:1450460", "Lapin sota", "2026-12-04", null),
    hit("finnkino:film:HO1", "Muistojeni kahvila", null, "2026-11-12"),
  ],
});
const api = createApi("http://api", fake.impl);

const renderSearch = async (query: string) => {
  const res = await container.renderToResponse(SearchPage, {
    request: new Request(`http://web/fi/etsi${query}`),
    locals: { api, now: NOON_INSTANT },
  });
  return { res, html: await res.text() };
};

describe("film search page (2026-11-29)", () => {
  it("lists the hits with when they play, linking to their pages", async () => {
    const { res, html } = await renderSearch("?q=lapin");
    expect(res.status).toBe(200);
    expect(html).toContain("<title>Elokuvahaku: lapin | Pekkis goes to movies</title>");
    expect(html).toContain('<a href="/fi/elokuvat/lapin-sota-1450460">Lapin sota</a>');
    expect(html).toContain("seuraava näytös pe 4.12.");
    // A listing without a film page leads to the search page; a past one says when it last played.
    expect(html).toContain(
      '<a href="/fi/haku?elokuva=Muistojeni%20kahvila">Muistojeni kahvila</a>',
    );
    expect(html).toContain("viimeksi esitetty to 12.11.");
    // The box again, filled in.
    expect(html).toContain('value="lapin"');
  });

  it("asks for more than one character, without calling the API", async () => {
    const before = fake.requests.length;
    const { html } = await renderSearch("?q=l");
    expect(html).toContain("Kirjoita vähintään kaksi merkkiä.");
    expect(fake.requests.length).toBe(before);
  });

  it("passes the API's hits on as JSON for the box's suggestions", async () => {
    const res = await GET({
      url: new URL("http://web/fi/etsi.json?q=lapin"),
      locals: { api, now: NOON_INSTANT },
    } as unknown as APIContext);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    const body = (await res.json()) as { film: { title: string } }[];
    expect(body.map((h) => h.film.title)).toEqual(["Lapin sota", "Muistojeni kahvila"]);
    const short = await GET({
      url: new URL("http://web/fi/etsi.json?q=l"),
      locals: { api, now: NOON_INSTANT },
    } as unknown as APIContext);
    expect(await short.json()).toEqual([]);
  });
});
