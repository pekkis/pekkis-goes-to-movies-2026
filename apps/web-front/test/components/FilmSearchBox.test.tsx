// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { FilmSearchBox } from "../../src/components/FilmSearchBox.tsx";
import { screening } from "../fixtures.ts";

const hit = (id: string, title: string, nextShowing: string | null) => ({
  score: 1,
  film: { ...screening().film, id, title, originalTitle: null, year: 2026 },
  nextShowing,
  lastShowing: null,
});
const HITS = [hit("tmdb:1450460", "Lapin sota", "2026-12-04"), hit("tmdb:2", "Lapin kulta", null)];

const typeInto = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });

describe("FilmSearchBox (2026-11-29)", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("suggests films as you type, each with when it plays, and moves with the arrow keys", async () => {
    const fetch = vi.fn(async (_url: string) => Response.json(HITS));
    vi.stubGlobal("fetch", fetch);
    render(<FilmSearchBox />);
    const box = screen.getByRole("combobox", { name: "Hae elokuvaa nimellä" });
    typeInto(box, "l");
    typeInto(box, "lapin");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
    // One request for the word, not one per keystroke; nothing for a single letter.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe("/fi/etsi.json?q=lapin");
    expect(box.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("link", { name: "Lapin sota" }).getAttribute("href")).toBe(
      "/fi/elokuvat/lapin-sota-1450460",
    );
    expect(screen.getAllByRole("option")[0]!.textContent).toContain("seuraava näytös pe 4.12.");

    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    const second = screen.getAllByRole("option")[1]!;
    expect(box.getAttribute("aria-activedescendant")).toBe(second.id);
    expect(second.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.getAttribute("aria-expanded")).toBe("false");
  });

  it("opens the highlighted film on Enter; without one, Enter submits the form", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(HITS)),
    );
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    render(<FilmSearchBox initial="lap" />);
    const box = screen.getByRole("combobox");
    expect((box as HTMLInputElement).value).toBe("lap");
    expect(box.closest("form")!.getAttribute("action")).toBe("/fi/etsi");
    typeInto(box, "lapin");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    box.dispatchEvent(enter);
    // Nothing highlighted: the browser's own submit goes ahead.
    expect(enter.defaultPrevented).toBe(false);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(assign).toHaveBeenCalledWith("/fi/elokuvat/lapin-sota-1450460");
  });
});
