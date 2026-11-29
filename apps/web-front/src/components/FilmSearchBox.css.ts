import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../styles/theme.css.ts";

/** The film search box: a field and its button in a row, the suggestions below in the flow. */
export const form = style({ display: "grid", gap: vars.space.xs, marginBottom: vars.space.md });

export const row = style({ display: "flex", flexWrap: "wrap", gap: vars.space.xs });

export const field = style({
  flex: "1 1 16rem",
  padding: `${vars.space.xs} ${vars.space.sm}`,
  border: `${vars.border.width} solid ${vars.color.border}`,
  background: vars.color.surface,
  color: vars.color.text,
  font: "inherit",
  maxWidth: "100%",
});

export const list = style({
  display: "grid",
  border: `${vars.border.width} solid ${vars.color.border}`,
  background: vars.color.surface,
});

export const option = style({
  display: "grid",
  gap: vars.space.xxs,
  padding: `${vars.space.xs} ${vars.space.sm}`,
  borderBottom: `${vars.border.width} solid ${vars.color.border}`,
});

// The highlighted suggestion: a heavier frame and bold text, not a colour alone.
globalStyle(`${option}[aria-selected="true"]`, {
  outline: `${vars.border.strongWidth} solid ${vars.color.text}`,
  outlineOffset: `calc(-1 * ${vars.border.strongWidth})`,
  fontWeight: vars.font.weight.bold,
});

export const muted = style({ color: vars.color.textMuted, fontSize: vars.font.size.sm });
