// A short formula in words, for reading a message aloud: "$\beta=0.5$" is
// "beta equals 0.5". null for one that only makes sense on screen.

const MAX_WORDS = 12;

const WORDS = {
  times: "times", cdot: "times", approx: "is about", sim: "is about", equiv: "is equivalent to", propto: "is proportional to",
  le: "is at most", leq: "is at most", ge: "is at least", geq: "is at least", lt: "is less than", gt: "is more than",
  ll: "is much less than", gg: "is much more than", ne: "is not equal to", neq: "is not equal to",
  pm: "plus or minus", mid: "given", in: "in", to: "to", rightarrow: "to", infty: "infinity", partial: "partial", nabla: "nabla",
  sum: "the sum of", prod: "the product of", int: "the integral of", ell: "l", ldots: "and so on", dots: "and so on",
  log: "log", ln: "log", exp: "exp", max: "max", min: "min", sin: "sine", cos: "cosine", tan: "tangent",
  varepsilon: "epsilon", varphi: "phi", vartheta: "theta",
};
const GREEK = new Set(("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau "
  + "upsilon phi chi psi omega").split(" "));
const SIGNS = { "=": "equals", "<": "is less than", ">": "is more than", "+": "plus", "-": "minus", "−": "minus", "*": "times" };

const GROUP = "\\{([^{}]*)\\}";
const FONT = new RegExp(`\\\\(?:math(?:rm|bf|it|sf|tt|bb|cal|frak|scr)|text(?:rm|bf|it)?|operatorname|boldsymbol|bm|boxed)\\s*${GROUP}`, "g");
const FRAC = new RegExp(`\\\\[dt]?frac\\s*${GROUP}\\s*${GROUP}`, "g");
const SQRT = new RegExp(`\\\\sqrt\\s*${GROUP}`, "g");
const POWER = new RegExp(`\\^\\s*(?:${GROUP}|(\\\\[a-zA-Z]+|[\\w*]))`, "g");
const INDEX = new RegExp(`_\\s*(?:${GROUP}|(\\\\[a-zA-Z]+|\\w))`, "g");

const power = (all, group, one) => {
  const p = (group ?? one).trim();
  return p === "2" ? " squared " : p === "3" ? " cubed " : p === "*" ? " star " : ` to the ${p} `;
};

export function speakMath(tex) {
  if (tex.length > 300 || /\\begin\b|\\\\|\\\||&/.test(tex)) return null;
  let text = tex.replace(/\\(?:left|right|displaystyle|limits|[bB]igg?[lr]?)(?![a-zA-Z])|\\[,;:! ]|\\q?quad\b|~/g, " ");
  // From the inside out: each pass opens the innermost braces.
  for (let before = ""; before !== text;) {
    before = text;
    text = text.replace(FONT, " $1 ").replace(FRAC, " $1 over $2 ").replace(SQRT, " the square root of $1 ")
      .replace(POWER, power).replace(INDEX, (all, group, one) => ` ${group ?? one} `);
  }
  let known = true;
  text = text.replace(/[{}]/g, " ")
    .replace(/\\%/g, " percent ")
    .replace(/\\([a-zA-Z]+)/g, (all, name) => {
      const word = WORDS[name] ?? (GREEK.has(name.toLowerCase()) ? name.toLowerCase() : null);
      if (!word) known = false;
      return ` ${word} `;
    })
    .replace(/[=<>+\-−*]/g, sign => ` ${SIGNS[sign]} `)
    .replace(/\s+/g, " ").replace(/([(\[]) | (?=[)\],.])/g, "$1").trim();
  if (!known || /[\\^_|]/.test(text) || !text || text.split(" ").length > MAX_WORDS) return null;
  return text;
}
