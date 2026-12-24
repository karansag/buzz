// How large the terminal panel draws a pane: a font that shows whole rows,
// and a height that fits them.

// Below this the letters are hard to read; wider rows scroll sideways.
const MIN_FONT = 9;
// Rows left empty under the text, so that it can grow a little in place.
const SPARE_ROWS = 2;
// The panel gets shorter only when more rows than this are empty.
const MAX_EMPTY_ROWS = 7;

// The font size (px) at which `width` px of text, measured at `font` px, fits
// into `room` px: at most `base`, at least MIN_FONT.
export function fitFont({ width, font, room, base }) {
  if (!room || width <= room) return Math.min(font, base);
  // Down to a tenth, so that rounding does not cut the last letter.
  const fits = Math.floor((room / width) * font * 10 + 1e-6) / 10;
  return Math.min(base, Math.max(MIN_FONT, fits));
}

// The panel's height in rows for `rows` of text. A change of a few rows keeps
// the height of before, so the page does not move on each capture.
export function fitRows(rows, before) {
  if (before !== null && rows <= before && before - rows <= MAX_EMPTY_ROWS) return before;
  return rows + SPARE_ROWS;
}
