// Insects, pixels, hats, fur and flying machines, on a 56 x 42 grid.
const SOFT = '#7d6849';
const INK = '#16120c', CREAM = '#f0e6d2', WING = 'var(--bee-wing, #f0e6d2)', RED = '#e5484d';
const line = (d, w = 2, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fill = (d, c, w = 2) => `<path d="${d}" fill="${c}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
const oval = (x, y, rx, ry, c, turn = 0, w = 2) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c}" stroke="${INK}" stroke-width="${w}"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}/>`;
const dot = (x, y, r, c = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const box = (x, y, w, h, c, r = 0, s = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"${s ? ` stroke="${INK}" stroke-width="${s}"` : ''}/>`;

// A mark for a machine other than the main one: a square tag or a round berry.
const tag = m => m === 1 ? box(2, 30, 11, 9, 'var(--machine)', 1) : m === 2 ? `<circle cx="7.5" cy="34" r="5.5" fill="var(--machine)" stroke="${INK}" stroke-width="2"/>` : '';
const INSECT = {
  // A fat bumblebee.
  claude: c => oval(20, 9, 7, 10, WING, -28) + oval(31, 8, 6, 9, WING, 12) + oval(25, 24, 19, 13, c) + line('M18 13v22M29 12v24', 5) + oval(45, 23, 7, 7, SOFT) + dot(47, 21, 2.2, CREAM),
  // A dragonfly from above: a needle and four long wings.
  codex: c => [[-14, 26, 9], [14, 26, 33], [-14, 37, 9], [14, 37, 33]].map(([t, x, y]) => oval(x, y, 4.5, 12, WING, t)).join('') + box(1, 18, 42, 6, c, 3) + line('M10 18v6M18 18v6', 2.5) + `<circle cx="46" cy="21" r="6.5" fill="${c}" stroke="${INK}" stroke-width="2"/>` + dot(48, 17.5, 2.6) + dot(48, 24.5, 2.6),
  // A ladybird: a dome with dots, on feet.
  pi: c => line('M14 32v6M24 32v6M34 32v6', 3.4, SOFT) + line('M46 19l4-6', 2.6, SOFT) + oval(43, 26, 7.5, 7.5, SOFT) + fill('M5 33a19 23 0 0 1 38 0z', c) + dot(15, 25, 3.6) + dot(26, 18, 3.6) + dot(33, 27, 3.6) + dot(46, 24, 1.8, CREAM),
  // A butterfly from above: nearly all wing, in the harness colour.
  agy: c => fill('M28 20C24 4 8-2 6 6c-1 6 6 13 22 14z', c) + fill('M28 22C24 38 8 44 6 36c-1-6 6-13 22-14z', c) + fill('M30 20C32 6 46-1 49 6c2 6-6 13-19 14z', c) + fill('M30 22C32 36 46 43 49 36c2-6-6-13-19-14z', c) + dot(14, 9, 2.8, CREAM) + dot(14, 33, 2.8, CREAM) + line('M43 20l7-5M43 22l7 5', 2.2, SOFT) + box(13, 17.5, 31, 7, SOFT, 3.5),
  // A wasp: two parts, a thin waist and a sting.
  hermes: c => oval(29, 9, 5, 12, WING, -50) + line('M24 23h10', 4, SOFT) + line('M35 27l-3 9M41 27l2 9', 2.6, SOFT) + fill('M0 27C8 12 20 12 27 22 22 34 10 34 0 27z', c) + line('M11 18v13M19 16v15', 4) + oval(38, 21, 7, 7, c) + oval(49, 21, 5.5, 5.5, SOFT) + dot(50.5, 19.5, 1.8, CREAM),
};
const insects = o => INSECT[o.harness](o.color) + tag(o.machine);

// 14 x 9 cells of 4 units. c = colour, k = dark, w = wing, e = light eye.
const SPRITE = {
  claude: ['....ww.ww.....', '...www.www....', '...www.www....', '.cckkcckkccc..', 'ccckkcckkccekc', 'ccckkcckkccccc', '.cckkcckkccc..', '...k..k..k....'],
  codex: ['..www...www...', '...www.www....', '....wwwww.....', 'cckcckcckccc..', 'cckcckcckccekk', '....wwwww.....', '...www.www....', '..www...www...'],
  pi: ['..........k.k.', '....cccc...k..', '..cckccccc.k..', '.ccccccckcckkk', '.ckcccccccckek', '.cccckccckckkk', '..k..k..k..k..', '..k..k..k.....'],
  agy: ['.ccc....ccc...', 'cwwcc..ccwwc..', '.cwwcc.cwwcc..', '..cccckccc....', 'kkkkkkkkkkkek.', '..cccckccc....', '.cwwcc.cwwcc..', 'cwwcc..ccwwc..', '.ccc....ccc...'],
  hermes: ['.....www......', '....wwww......', '..kcckww......', '.ckcckc..cc...', 'cckcckckkccekk', '.ckcckc..cck..', '..kcck...k.k..', '........k..k..'],
};
// The ground says the machine: nothing, one long bar, or three loose blocks.
const ground = m => m === 1 ? `<path d="M8 37h40v5H8z" fill="var(--machine)"/>` : m === 2 ? `<path d="M8 37h8v5H8zM24 37h8v5h-8zM40 37h8v5h-8z" fill="var(--machine)"/>` : '';
const pixels = o => {
  const paint = { c: o.color, k: SOFT, w: WING, e: CREAM }, path = {};
  SPRITE[o.harness].forEach((row, y) => [...row].forEach((cell, x) => { if (cell !== '.') path[cell] = (path[cell] || '') + `M${x * 4} ${y * 4}h4v4h-4z`; }));
  return `<g shape-rendering="crispEdges">${Object.entries(path).map(([k, d]) => `<path d="${d}" fill="${paint[k]}"/>`).join('')}${ground(o.machine)}</g>`;
};

const HAT = {
  // A tall cook's hat.
  claude: () => fill('M27 17v-6c-7 1-8-9-1-9 1-5 9-5 11-1 6-3 11 3 8 7-1 2-3 3-5 3v6z', '#fff7e8'),
  // A top hat.
  codex: () => box(27, -3, 16, 17, '#7284a6', 1) + box(28, 7, 14, 4, CREAM, 0, 0) + box(21, 12.5, 28, 5.5, '#7284a6', 2),
  // A square scholar's cap with a tassel.
  pi: () => fill('M28 11v7h14v-7z', '#5f78a8') + fill('M17 8l18-9 18 9-18 7z', '#5f78a8') + line('M50 9v9', 3, '#e5c14f'),
  // A space helmet round the head.
  agy: () => `<circle cx="38" cy="20" r="14" fill="rgba(210,235,255,.38)" stroke="${INK}" stroke-width="5.5"/><circle cx="38" cy="20" r="14" fill="none" stroke="#dcecff" stroke-width="3"/>` + line('M38 6v-5', 2.5, '#dcecff') + dot(38, 0, 3, RED),
  // A round cap with a wing on each side.
  hermes: () => fill('M26 17a10 10 0 0 1 20 0z', '#c9963a') + fill('M28 14C20 14 14 8 14 1c6 0 14 4 16 9z', '#fff7e8') + fill('M44 14c6 0 11-5 11-12-5 0-11 4-12 9z', '#fff7e8'),
};
// The machine is on the body: plain, one broad band, or three dots.
const belly = m => m === 1 ? '<path d="M14 20v19h9v-19z" fill="#16120c"/>' : m === 2 ? dot(10, 30, 3) + dot(18, 25, 3) + dot(19, 34, 3) : '';
const hats = o => oval(15, 14, 5.5, 10, WING, -35) + oval(19, 29.5, 17, 11, o.color) + belly(o.machine)
  + `<circle cx="37" cy="23" r="10" fill="${o.color}" stroke="${INK}" stroke-width="2"/>` + dot(36, 24, 2.2) + dot(43, 24, 2.2) + line('M37 29q3 2 5 0', 1.8) + HAT[o.harness]();

// A closed line round a centre; r(i) gives the distance of point i of n.
const ring = (n, r, cx = 27, cy = 24) => 'M' + Array.from({ length: n }, (_, i) => {
  const a = i / n * 2 * Math.PI - Math.PI / 2, d = r(i, a);
  return `${(cx + d * 1.12 * Math.cos(a)).toFixed(1)} ${(cy + d * Math.sin(a)).toFixed(1)}`;
}).join('L') + 'z';
const FUR = {
  // A hedgehog: spikes over the head, a round chin.
  claude: c => fill(ring(30, (i, a) => (Math.sin(a) > .35 ? 15.5 : i % 2 ? 14 : 21)), c),
  // Curls, like a small cloud.
  codex: c => [0, 1, 2, 3, 4, 5, 6].map(i => { const a = i / 7 * 2 * Math.PI; return `<circle cx="${(27 + 12 * Math.cos(a)).toFixed(1)}" cy="${(23 + 10 * Math.sin(a)).toFixed(1)}" r="7.5" fill="${c}" stroke="${INK}" stroke-width="2"/>`; }).join('') + `<ellipse cx="27" cy="23" rx="14" ry="12" fill="${c}"/>`,
  // Long hair with a parting, wider at the bottom, and a nose.
  pi: c => fill('M27 7C19 1 12 7 10 16 8 25 5 31 0 36l9-1-3 6 11-3 10 4 10-4 11 3-3-6 9 1c-5-5-8-11-10-20C42 7 35 1 27 7z', c) + line('M27 8v7M15 12c-1 5-2 8-4 12M39 12c1 5 2 8 4 12', 2) + oval(27, 30, 3.6, 2.6, SOFT, 0, 1.2),
  // Smooth, with one high tuft.
  agy: c => fill('M27 40C14 40 8 33 9 25c1-9 9-12 12-17 2-4 6-8 13-9-3 5-1 8 3 12 5 4 8 8 8 14 0 8-6 15-18 15z', c),
  // Two big round ears.
  hermes: c => `<circle cx="13" cy="10" r="8" fill="${c}" stroke="${INK}" stroke-width="2"/><circle cx="41" cy="10" r="8" fill="${c}" stroke="${INK}" stroke-width="2"/>` + oval(27, 24, 17, 15, c),
};
const eyes = o => {
  const open = o.working || o.error;
  const eye = x => open ? `<circle cx="${x}" cy="23" r="4.6" fill="#fff" stroke="${INK}" stroke-width="1.5"/>` + dot(x + 1, 23, 2.4) : line(`M${x - 4} 23q4 4 8 0`, 2.6);
  const both = eye(20) + eye(34);
  if (o.machine === 1) return box(12.5, 17, 13, 12, 'rgba(255,255,255,.75)', 2, 3) + box(28.5, 17, 13, 12, 'rgba(255,255,255,.75)', 2, 3) + both;
  if (o.machine === 2) return eye(34) + line('M9 13l36 9', 2.5) + `<ellipse cx="20" cy="23" rx="7" ry="6.5" fill="${INK}"/>`;
  return both;
};
const fluffy = o => oval(5, 18, 5, 9, WING, -30) + oval(49, 18, 5, 9, WING, 30) + FUR[o.harness](o.color) + eyes(o);

const CRAFT = {
  // A hot-air balloon.
  claude: c => fill('M17 24C4 14 12-3 28-3s24 17 11 27l-6 5H23z', c) + line('M21 1c-5 8-3 18 2 26M35 1c5 8 3 18-2 26', 4) + line('M23 29l1 4M33 29l-1 4', 2, '#a89878') + box(21, 32, 14, 9, '#8a5a34', 2),
  // A helicopter.
  codex: c => line('M12 4h38', 4, 'var(--bee-wing, #f0e6d2)') + line('M31 4v7', 3, '#8fa3ba') + fill('M2 14h5l3 6h12c1-6 6-9 13-9 9 0 15 6 15 13 0 5-4 8-10 8H28c-5 0-8-3-9-7L6 23z', c) + fill('M37 15c6 0 9 4 9 8h-9z', '#eaf6ff', 1.5) + line('M27 13v18', 4) + line('M22 38h24M29 33v5M39 33v5', 2.6, '#8fa3ba'),
  // A plane with two wings, one above the other.
  pi: c => line('M22 10v20M36 10v20', 2.4, '#8fa3ba') + fill('M1 11h7l4 7h28c6 0 8 2 8 5s-3 6-9 6H16C8 28 4 24 1 11z', c) + box(15, 5, 28, 6, c, 3) + box(15, 31, 28, 6, c, 3) + line('M20 19v9', 4) + line('M52 12v22', 3.6, 'var(--bee-wing, #f0e6d2)') + dot(51, 23, 3),
  // A saucer with a beam.
  agy: c => '<path d="M20 26L11 42h34L36 26z" fill="#fff3a8" opacity=".6"/>' + fill('M17 17a11 13 0 0 1 22 0z', '#dcecff') + oval(28, 21, 25, 8, c) + dot(13, 21, 2.6) + dot(23, 23, 2.6) + dot(33, 23, 2.6) + dot(43, 21, 2.6),
  // A rocket.
  hermes: c => fill('M12 21L1 13v16z', '#f2703d') + fill('M12 14L6 3h11l9 9zM12 28L6 39h11l9-9z', '#b5543a') + fill('M10 12h22c10 0 18 4 23 9-5 5-13 9-23 9H10z', c) + line('M18 13v16', 4) + `<circle cx="34" cy="21" r="5" fill="#eaf6ff" stroke="${INK}" stroke-width="2"/>`,
};
// A flag for a machine other than the main one: a square one or a pointed one.
const flag = m => m === 1 ? line('M4 24v17', 2, '#8fa3ba') + box(4, 24, 13, 9, 'var(--machine)', 0, 1.8) : m === 2 ? line('M4 24v17', 2, '#8fa3ba') + fill('M4 24l14 5.500-14 5.500z', 'var(--machine)', 1.8) : '';
const machines = o => CRAFT[o.harness](o.color) + flag(o.machine);


export const figures = { 15: insects, 16: pixels, 17: hats, 18: fluffy, 20: machines };
