import type { MouseEvent } from "react";
import { withDate, type FilmDay } from "../lib/film-pages.ts";
import { fi } from "../lib/text.ts";
import { formatShortDay } from "../lib/time.ts";
import * as css from "./Film.css.ts";

/**
 * Another day keeps the page's narrowing (venues, time of day): the address is read when
 * the link is followed, since the facets change it after the page has loaded. A modified
 * click (a new tab) and a browser without JavaScript use the address the page loaded with.
 */
const follow = (date: string) => (e: MouseEvent<HTMLAnchorElement>) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return;
  }
  e.preventDefault();
  window.location.assign(`?${withDate(window.location.search, date)}`);
};

/** The next seven days as links, each with its number of screenings; the chosen one marked. */
export const FilmDays = ({
  days,
  date,
  search = "",
}: {
  days: FilmDay[];
  date: string;
  /** The address's query when the page was made, to keep its narrowing in the links. */
  search?: string;
}) => (
  <nav aria-label={fi.screeningsByDay}>
    <ul role="list" className={css.days}>
      {days.map((d) => (
        <li key={d.date}>
          <a
            className={css.day}
            href={`?${withDate(search, d.date)}`}
            onClick={follow(d.date)}
            {...(d.date === date && { "aria-current": "date" as const })}
          >
            {`${formatShortDay(d.date)} (${d.count})`}
          </a>
        </li>
      ))}
    </ul>
  </nav>
);
