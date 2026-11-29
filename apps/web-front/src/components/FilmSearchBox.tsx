import { useId, useRef, useState, type KeyboardEvent } from "react";
import { hitDetail, hitPath, hitWhen, queryOf, type FilmHit } from "../lib/film-search.ts";
import { fi } from "../lib/text.ts";
import { button } from "../styles/recipes/button.css.ts";
import * as css from "./FilmSearchBox.css.ts";

/** A pause in typing before asking for suggestions, so a word is one request, not five. */
const PAUSE_MS = 200;

/**
 * The film search box (front page, results page): suggestions as you type, each leading to
 * its film's page; Enter on a highlighted one opens it, otherwise Enter submits the plain
 * GET form to /fi/etsi, which also works without JavaScript. An ARIA 1.2 combobox: arrow
 * keys move, Escape closes. Suggestions come from /fi/etsi.json, the API's search as is.
 */
export const FilmSearchBox = ({ initial = "" }: { initial?: string }) => {
  const id = useId();
  const listId = `${id}-ehdotukset`;
  const [query, setQuery] = useState(initial);
  const [hits, setHits] = useState<FilmHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<AbortController>(undefined);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const suggest = (value: string) => {
    clearTimeout(timer.current);
    pending.current?.abort();
    const q = queryOf(value);
    if (!q) {
      setHits([]);
      close();
      return;
    }
    timer.current = setTimeout(() => {
      const controller = new AbortController();
      pending.current = controller;
      fetch(`/fi/etsi.json?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<FilmHit[]>) : []))
        .then((found) => {
          setHits(found);
          setOpen(true);
          setActive(-1);
        })
        // Cancelled by the next keystroke, or offline: the form still submits.
        .catch(() => undefined);
    }, PAUSE_MS);
  };

  const shown = open && hits.length > 0;
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && hits.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % hits.length);
    } else if (e.key === "ArrowUp" && hits.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? hits.length - 1 : i - 1));
    } else if (e.key === "Enter" && shown && active >= 0) {
      e.preventDefault();
      window.location.assign(hitPath(hits[active]!));
    } else if (e.key === "Escape") {
      close();
    }
  };

  return (
    <form className={css.form} action="/fi/etsi" method="get" role="search">
      <label htmlFor={`${id}-q`}>{fi.filmSearchLabel}</label>
      <div className={css.row}>
        <input
          id={`${id}-q`}
          className={css.field}
          type="search"
          name="q"
          autoComplete="off"
          placeholder={fi.filmSearchPlaceholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={listId}
          {...(shown && active >= 0 && { "aria-activedescendant": `${listId}-${active}` })}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            suggest(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
        />
        <button type="submit" className={button({ tone: "primary", size: "sm" })}>
          {fi.search}
        </button>
      </div>
      <ul
        id={listId}
        role="listbox"
        aria-label={fi.filmSearchSuggestions}
        className={css.list}
        hidden={!shown}
        // Keeps the focus in the field, so a click reaches the link before the list closes.
        onMouseDown={(e) => e.preventDefault()}
      >
        {hits.map((hit, i) => (
          <li
            key={hit.film.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className={css.option}
          >
            <a href={hitPath(hit)} tabIndex={-1}>
              {hit.film.title}
            </a>
            <span className={css.muted}>
              {[hitDetail(hit), hitWhen(hit)].filter(Boolean).join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </form>
  );
};
