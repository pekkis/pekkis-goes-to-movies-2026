import reactRenderer from "@astrojs/react/server.js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { createApi } from "../../src/lib/api.ts";
import CitiesPage from "../../src/pages/fi/kaupungit/index.astro";
import { fakeFetch, NOON_INSTANT, venue } from "../fixtures.ts";

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
  container.addServerRenderer({ renderer: reactRenderer, name: "@astrojs/react" });
});

const api = createApi(
  "http://api",
  fakeFetch({
    "/v1/venues": [
      venue(),
      { ...venue(), id: "testchain:venue:2", name: "Kino Toinen" },
      { ...venue(), id: "testchain:venue:3", name: "Plevna", city: "Tampere" },
    ],
  }).impl,
);

describe("cities page (2026-11-29)", () => {
  it("lists every city with its number of cinemas, and the nav leads here", async () => {
    const res = await container.renderToResponse(CitiesPage, {
      request: new Request("http://web/fi/kaupungit"),
      locals: { api, now: NOON_INSTANT },
    });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('<a href="/fi/kaupungit/jyvaskyla">Jyväskylä</a> (2 teatteria)');
    expect(html).toContain('<a href="/fi/kaupungit/tampere">Tampere</a> (1 teatteri)');
    expect(html).toContain('<a href="/fi/kaupungit">Kaupungit</a>');
    expect(html).toContain('<a href="/fi/">Etusivu</a>');
  });
});
