// Harness patterns and signs, on a 56 x 46 grid.
const DARK = "#16120c", WING = "var(--bee-wing)";
const mix = (a, b, p) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('');
const dark = c => mix(c, DARK, .5);
const wing = (x, y, rx, ry, turn, fill, more = 'opacity=".75"') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${turn} ${x} ${y})" fill="${fill}" ${more}/>`;
const eye = (x, y, r = 2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + r * .3}" cy="${y}" r="${r * .5}" fill="${DARK}"/>`;
// A pattern in the shape of the harness's sign, for a body around (25, 23), 40 x 24.
const PATTERN = {
  generic: `<rect x="17" y="17" width="12" height="12" fill="${DARK}"/>`,
  claude: `<path d="M15 9v28M24 9v28M33 9v28" stroke="${DARK}" stroke-width="4"/>`,
  codex: `<path d="M23 11l12 12-12 12-12-12z" fill="${DARK}"/>`,
  pi: `<path d="M9 17.5h29M18 17v22M29 17v22" stroke="${DARK}" stroke-width="4.6"/>`,
  agy: `<path d="M11 9l9 14-9 14M21 9l9 14-9 14" stroke="${DARK}" stroke-width="4.6" fill="none"/>`,
  hermes: `<g fill="${DARK}"><circle cx="14" cy="23" r="4.4"/><circle cx="25" cy="17" r="4"/><circle cx="25" cy="29" r="4"/><circle cx="34" cy="23" r="3"/></g>`,
};
// SVG clipPath uses the body's coordinates. A CSS ellipse would start at
// the pattern's own bounding box and shift some stripes outside the body.
let nextClip = 0;
function patterned(h, rx = 20, ry = 12.5) {
  const id = `bee-body-${++nextClip}`;
  const body = `cx="25" cy="23" rx="${rx}" ry="${ry}"`;
  return `<ellipse ${body} fill="${h.color}"/>
    <clipPath id="${id}"><ellipse ${body}/></clipPath>
    <g clip-path="url(#${id})">${PATTERN[h.key]}</g>`;
}

const head = (h, x = 46) => `<circle cx="${x}" cy="23" r="6.5" fill="${dark(h.color)}"/>${eye(x + 2, 20.5)}`;

// 4 and 2: the sign itself, drawn with thick lines around (0, 0), about 20 high.
const SIGN = {
  generic: c => `<rect x="-7" y="-7" width="14" height="14" fill="${c}"/>`,
  claude: (c, w) => `<path d="M0-10V10M-8.7-5L8.7 5M-8.7 5L8.7-5" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`,
  codex: (c, w) => `<path d="M0-9.5L9.5 0 0 9.5-9.5 0z" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" fill="none"/>`,
  pi: (c, w) => `<path d="M-9.5-6.5H9.5M-4.5-6V8.5M4.5-6V8.5" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`,
  agy: (c, w) => `<path d="M0-8.5L9.5 7.5H-9.5z" fill="${c}" stroke="${c}" stroke-width="${w * .5}" stroke-linejoin="round"/>`,
  hermes: (c, w) => `<circle cy="-2.6" r="5" stroke="${c}" stroke-width="${w * .85}" fill="none"/><path d="M0 2.5V11M-5 7.2H5M-6-11.5Q0-5.5 6-11.5" stroke="${c}" stroke-width="${w * .85}" stroke-linecap="round" fill="none"/>`,
};
const sign = (h, x, y, k, c, w = 4.6) => `<g transform="translate(${x} ${y}) scale(${k})">${SIGN[h.key](c, w)}</g>`;

export const LOUD = { claude: '#ff7a2f', codex: '#f4f4f0', pi: '#2fbf4a', agy: '#a05cff', hermes: '#ffd92e' };


export function classic(n, h, color, main, working) {
  if (n === 2) {
    const fill = main ? WING : color;
    const edge = main ? 'opacity=".4"' : `stroke="${color}" stroke-width="2"`;
    return wing(20, 7, 11, 6, 22, fill, edge) + wing(20, 39, 11, 6, -22, fill, edge)
      + `<ellipse cx="24" cy="23" rx="20" ry="14.5" fill="${h.color}"/>`
      + sign(h, 23, 23, .98, DARK) + head(h);
  }
  if (n === 4) {
    const fill = working ? '#c9f5b5' : WING;
    return wing(15, 9, 11, 6, 32, fill, 'opacity=".7"') + wing(41, 9, 11, 6, -32, fill, 'opacity=".7"')
      + sign(h, 28, 26, 1.42, h.color, 5)
      + (main ? '' : `<circle cx="47" cy="38" r="6" fill="${color}" stroke="${DARK}" stroke-width="1.5"/>`);
  }
  if (n === 8) {
    const wings = working
      ? [6, 40].map(y => wing(23, y, 14, 8, y === 6 ? 14 : -14, '#9be879', 'stroke="#d9ffc8" stroke-width="1.5"')).join('')
      : wing(12, 11.5, 13, 5, 24, WING, 'opacity=".7"') + wing(12, 34.5, 13, 5, -24, WING, 'opacity=".7"');
    return wings + `<ellipse cx="25" cy="23" rx="21" ry="13.5" fill="none" stroke="${DARK}" stroke-width="2"/>`
      + patterned(h, 20.5, 13)
      + `<circle cx="46" cy="23" r="7.5" fill="${main ? '#4a4238' : color}" stroke="${DARK}" stroke-width="1.5"/>${eye(48, 20.5)}`;
  }
  return wing(21, 7.5, 12, 6.5, 22, color, 'opacity=".95"') + wing(21, 38.5, 12, 6.5, -22, color, 'opacity=".95"')
    + patterned(h) + head(h);
}
