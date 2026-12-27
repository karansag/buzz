// Jerseys and enamel pins, on a 64 x 48 grid.
const ink = "#181621", rim = "#918796", pearl = "#fff8df", ice = "#c5eef4";

const path = (d, fill=ink, stroke="none", w=0) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
const line = (d,w=2.6,c=ink) => path(d,"none",c,w);
const oval = (x,y,a,b,c,s="none",w=0) =>
  `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${c}" stroke="${s}" stroke-width="${w}"/>`;
const dot = (x,y,r,c=ink,s="none",w=0) => oval(x,y,r,r,c,s,w);
const pair = a => a+'<g transform="translate(64 0) scale(-1 1)">'+a+'</g>';

// 11. A single bold pattern replaces the little pinstripes.
export function textile(i,c,m) {
  const pattern = [
    path("M16 15L21 15L16 40L11 37ZM29 14L35 15L30 41L24 41Z"),
    path("M7 26H42V32H7Z"),
    dot(16,23,4.3)+dot(28,33,4.3)+dot(32,21,3.6)+dot(14,35,3),
    line("M8 32L16 22L24 34L32 22L40 32",5.6),
    path("M10 27L24 15L38 27L24 40Z")+dot(24,27,4,c)
  ][i];
  return line("M49 21Q51 11 59 12M48 23Q44 10 51 6",2.4,rim)
    +path(["M39 16Q18 -8 16 7Q15 16 29 20Z","M40 18Q30 -5 25 4Q22 8 26 13Q6 0 9 11Q10 19 40 21Z",
           "M40 18L30 2L6 3L18 17Z"][m],[pearl,ice,"#ff8cab"][m],ink,2.4)
    +path("M1 28L11 21V35Z")
    +oval(26,28,22,15,c,ink,3)+pattern
    +oval(48,27,11.5,12,ink,rim,1.8)+dot(52,24,3,pearl)+line("M53 32l-4 1",1.8,pearl);
}

// 12. A tiny bee cut into five different enamel pins.
export function badge(i,c,m) {
  const base = [
    oval(32,24,22,22,c,ink,2.8),
    path("M32 1L62 24L32 47L2 24Z",c,ink,2.8),
    path("M3 4H61V30Q60 40 32 47Q4 40 3 30Z",c,ink,2.8),
    path("M32 1L63 44H1Z",c,ink,2.8),
    path("M18 2H46L61 24L46 46H18L3 24Z",c,ink,2.8)
  ][i];
  const flight = [pearl,"#79e3ff","#ff90be"][m];
  const icon = pair(line("M31 19L27 14",2.2)
    +path(["M31 26Q19 8 16 23Q15 32 31 26Z","M31 26L16 15V28Z","M31 26L21 13L15 22L21 29Z"][m],flight,ink,2))
    +dot(32,22,5.6)+path("M25 25Q24 33 32 39Q40 33 39 25Z")+line("M28 30H36",2.8,c);
  return base+'<g transform="translate(0 '+(i===3?6:-1)+')">'+icon+'</g>';
}
