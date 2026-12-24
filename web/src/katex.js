// KaTeX with its styles and fonts: a bundle of its own (static/katex.js). It
// must not import anything the page also uses: the bundler would then have it
// import "./portal.js", which the page loads as "portal.js?v=...", and the
// browser would start a second dashboard.
import "katex/dist/katex.min.css";

export { default } from "katex";
