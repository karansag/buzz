const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["static/katex.js","static/katex.css"])))=>i.map(i=>d[i]);
//#region \0rolldown/runtime.js
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod), cb = null), mod.exports);
var __exportAll = (all, no_symbols) => {
	let target = {};
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
		key = keys[i];
		if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
			get: ((k) => from[k]).bind(null, key),
			enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
		});
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));
//#endregion
//#region \0vite/modulepreload-polyfill.js
(function polyfill() {
	const relList = document.createElement("link").relList;
	if (relList && relList.supports && relList.supports("modulepreload")) return;
	for (const link of document.querySelectorAll("link[rel=\"modulepreload\"]")) processPreload(link);
	new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			if (mutation.type !== "childList") continue;
			for (const node of mutation.addedNodes) if (node.tagName === "LINK" && node.rel === "modulepreload") processPreload(node);
		}
	}).observe(document, {
		childList: true,
		subtree: true
	});
	function getFetchOpts(link) {
		const fetchOpts = {};
		if (link.integrity) fetchOpts.integrity = link.integrity;
		if (link.referrerPolicy) fetchOpts.referrerPolicy = link.referrerPolicy;
		if (link.crossOrigin === "use-credentials") fetchOpts.credentials = "include";
		else if (link.crossOrigin === "anonymous") fetchOpts.credentials = "omit";
		else fetchOpts.credentials = "same-origin";
		return fetchOpts;
	}
	function processPreload(link) {
		if (link.ep) return;
		link.ep = true;
		const fetchOpts = getFetchOpts(link);
		fetch(link.href, fetchOpts);
	}
})();
//#endregion
//#region web/src/agent-preview.js
function agentPreview(agent) {
	const note = (agent.owner_note || "").trim();
	if (note) return `📌 note: ${note}`;
	return (agent.summaries || []).find((s) => s.source !== "owner")?.text || "";
}
//#endregion
//#region node_modules/preact/dist/preact.module.js
var n$1;
var l$1;
var u$1;
var i$1;
var r$1;
var o$1;
var e$1;
var f$1;
var c$1;
var a$1;
var s$1;
var h$1;
var p$1;
var v$1;
var y$1;
var d$1 = {};
var w$1 = [];
var _$1 = /acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i;
var g$1 = Array.isArray;
function m$2(n, l) {
	for (var u in l) n[u] = l[u];
	return n;
}
function b(n) {
	n && n.parentNode && n.parentNode.removeChild(n);
}
function k$1(l, u, t) {
	var i, r, o, e = {};
	for (o in u) "key" == o ? i = u[o] : "ref" == o ? r = u[o] : e[o] = u[o];
	if (arguments.length > 2 && (e.children = arguments.length > 3 ? n$1.call(arguments, 2) : t), "function" == typeof l && null != l.defaultProps) for (o in l.defaultProps) void 0 === e[o] && (e[o] = l.defaultProps[o]);
	return x$1(l, e, i, r, null);
}
function x$1(n, t, i, r, o) {
	var e = {
		type: n,
		props: t,
		key: i,
		ref: r,
		__k: null,
		__: null,
		__b: 0,
		__e: null,
		__c: null,
		constructor: void 0,
		__v: null == o ? ++u$1 : o,
		__i: -1,
		__u: 0
	};
	return null == o && null != l$1.vnode && l$1.vnode(e), e;
}
function S(n) {
	return n.children;
}
function C$1(n, l) {
	this.props = n, this.context = l;
}
function $(n, l) {
	if (null == l) return n.__ ? $(n.__, n.__i + 1) : null;
	for (var u; l < n.__k.length; l++) if (null != (u = n.__k[l]) && null != u.__e) return u.__e;
	return "function" == typeof n.type ? $(n) : null;
}
function I(n) {
	if (n.__P && n.__d) {
		var u = n.__v, t = u.__e, i = [], r = [], o = m$2({}, u);
		o.__v = u.__v + 1, l$1.vnode && l$1.vnode(o), q(n.__P, o, u, n.__n, n.__P.namespaceURI, 32 & u.__u ? [t] : null, i, null == t ? $(u) : t, !!(32 & u.__u), r), o.__v = u.__v, o.__.__k[o.__i] = o, D$1(i, o, r), u.__e = u.__ = null, o.__e != t && P(o);
	}
}
function P(n) {
	if (null != (n = n.__) && null != n.__c) return n.__e = n.__c.base = null, n.__k.some(function(l) {
		if (null != l && null != l.__e) return n.__e = n.__c.base = l.__e;
	}), P(n);
}
function A$1(n) {
	(!n.__d && (n.__d = !0) && i$1.push(n) && !H.__r++ || r$1 != l$1.debounceRendering) && ((r$1 = l$1.debounceRendering) || o$1)(H);
}
function H() {
	try {
		for (var n, l = 1; i$1.length;) i$1.length > l && i$1.sort(e$1), n = i$1.shift(), l = i$1.length, I(n);
	} finally {
		i$1.length = H.__r = 0;
	}
}
function L(n, l, u, t, i, r, o, e, f, c, a) {
	var s, h, p, v, y, _, g, m = t && t.__k || w$1, b = l.length;
	for (f = T$1(u, l, m, f, b), s = 0; s < b; s++) null != (p = u.__k[s]) && (h = -1 != p.__i && m[p.__i] || d$1, p.__i = s, _ = q(n, p, h, i, r, o, e, f, c, a), v = p.__e, p.ref && h.ref != p.ref && (h.ref && J(h.ref, null, p), a.push(p.ref, p.__c || v, p)), null == y && null != v && (y = v), (g = !!(4 & p.__u)) || h.__k === p.__k ? (f = j$1(p, f, n, g), g && h.__e && (h.__e = null)) : "function" == typeof p.type && void 0 !== _ ? f = _ : v && (f = v.nextSibling), p.__u &= -7);
	return u.__e = y, f;
}
function T$1(n, l, u, t, i) {
	var r, o, e, f, c, a = u.length, s = a, h = 0;
	for (n.__k = new Array(i), r = 0; r < i; r++) null != (o = l[r]) && "boolean" != typeof o && "function" != typeof o ? ("string" == typeof o || "number" == typeof o || "bigint" == typeof o || o.constructor == String ? o = n.__k[r] = x$1(null, o, null, null, null) : g$1(o) ? o = n.__k[r] = x$1(S, { children: o }, null, null, null) : void 0 === o.constructor && o.__b > 0 ? o = n.__k[r] = x$1(o.type, o.props, o.key, o.ref ? o.ref : null, o.__v) : n.__k[r] = o, f = r + h, o.__ = n, o.__b = n.__b + 1, e = null, -1 != (c = o.__i = O(o, u, f, s)) && (s--, (e = u[c]) && (e.__u |= 2)), null == e || null == e.__v ? (-1 == c && (i > a ? h-- : i < a && h++), "function" != typeof o.type && (o.__u |= 4)) : c != f && (c == f - 1 ? h-- : c == f + 1 ? h++ : (c > f ? h-- : h++, o.__u |= 4))) : n.__k[r] = null;
	if (s) for (r = 0; r < a; r++) null != (e = u[r]) && 0 == (2 & e.__u) && (e.__e == t && (t = $(e)), K(e, e));
	return t;
}
function j$1(n, l, u, t) {
	var i, r;
	if ("function" == typeof n.type) {
		for (i = n.__k, r = 0; i && r < i.length; r++) i[r] && (i[r].__ = n, l = j$1(i[r], l, u, t));
		return l;
	}
	n.__e != l && (t && (l && n.type && !l.parentNode && (l = $(n)), u.insertBefore(n.__e, l || null)), l = n.__e);
	do
		l = l && l.nextSibling;
	while (null != l && 8 == l.nodeType);
	return l;
}
function O(n, l, u, t) {
	var i, r, o, e = n.key, f = n.type, c = l[u], a = null != c && 0 == (2 & c.__u);
	if (null === c && null == e || a && e == c.key && f == c.type) return u;
	if (t > (a ? 1 : 0)) {
		for (i = u - 1, r = u + 1; i >= 0 || r < l.length;) if (null != (c = l[o = i >= 0 ? i-- : r++]) && 0 == (2 & c.__u) && e == c.key && f == c.type) return o;
	}
	return -1;
}
function z$1(n, l, u) {
	"-" == l[0] ? n.setProperty(l, null == u ? "" : u) : n[l] = null == u ? "" : "number" != typeof u || _$1.test(l) ? u : u + "px";
}
function N(n, l, u, t, i) {
	var r, o;
	n: if ("style" == l) if ("string" == typeof u) n.style.cssText = u;
	else {
		if ("string" == typeof t && (n.style.cssText = t = ""), t) for (l in t) u && l in u || z$1(n.style, l, "");
		if (u) for (l in u) t && u[l] == t[l] || z$1(n.style, l, u[l]);
	}
	else if ("o" == l[0] && "n" == l[1]) r = l != (l = l.replace(s$1, "$1")), o = l.toLowerCase(), l = o in n || "onFocusOut" == l || "onFocusIn" == l ? o.slice(2) : l.slice(2), n.l || (n.l = {}), n.l[l + r] = u, u ? t ? u[a$1] = t[a$1] : (u[a$1] = h$1, n.addEventListener(l, r ? v$1 : p$1, r)) : n.removeEventListener(l, r ? v$1 : p$1, r);
	else {
		if ("http://www.w3.org/2000/svg" == i) l = l.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
		else if ("width" != l && "height" != l && "href" != l && "list" != l && "form" != l && "tabIndex" != l && "download" != l && "rowSpan" != l && "colSpan" != l && "role" != l && "popover" != l && l in n) try {
			n[l] = null == u ? "" : u;
			break n;
		} catch (n) {}
		"function" == typeof u || (null == u || !1 === u && "-" != l[4] ? n.removeAttribute(l) : n.setAttribute(l, "popover" == l && 1 == u ? "" : u));
	}
}
function V(n) {
	return function(u) {
		if (this.l) {
			var t = this.l[u.type + n];
			if (null == u[c$1]) u[c$1] = h$1++;
			else if (u[c$1] < t[a$1]) return;
			return t(l$1.event ? l$1.event(u) : u);
		}
	};
}
function q(n, u, t, i, r, o, e, f, c, a) {
	var s, h, p, v, y, d, _, k, x, M, $, I, P, A, H, T, j = u.type;
	if (void 0 !== u.constructor) return null;
	128 & t.__u && (c = !!(32 & t.__u), o = [f = u.__e = t.__e]), (s = l$1.__b) && s(u);
	n: if ("function" == typeof j) {
		h = e.length;
		try {
			if (x = u.props, M = j.prototype && j.prototype.render, $ = (s = j.contextType) && i[s.__c], I = s ? $ ? $.props.value : s.__ : i, t.__c ? k = (p = u.__c = t.__c).__ = p.__E : (M ? u.__c = p = new j(x, I) : (u.__c = p = new C$1(x, I), p.constructor = j, p.render = Q), $ && $.sub(p), p.state || (p.state = {}), p.__n = i, v = p.__d = !0, p.__h = [], p._sb = []), M && null == p.__s && (p.__s = p.state), M && null != j.getDerivedStateFromProps && (p.__s == p.state && (p.__s = m$2({}, p.__s)), m$2(p.__s, j.getDerivedStateFromProps(x, p.__s))), y = p.props, d = p.state, p.__v = u, v) M && null == j.getDerivedStateFromProps && null != p.componentWillMount && p.componentWillMount(), M && null != p.componentDidMount && p.__h.push(p.componentDidMount);
			else {
				if (M && null == j.getDerivedStateFromProps && x !== y && null != p.componentWillReceiveProps && p.componentWillReceiveProps(x, I), u.__v == t.__v || !p.__e && null != p.shouldComponentUpdate && !1 === p.shouldComponentUpdate(x, p.__s, I)) {
					u.__v != t.__v && (p.props = x, p.state = p.__s, p.__d = !1), u.__e = t.__e, u.__k = t.__k, u.__k.some(function(n) {
						n && (n.__ = u);
					}), w$1.push.apply(p.__h, p._sb), p._sb = [], p.__h.length && e.push(p);
					break n;
				}
				null != p.componentWillUpdate && p.componentWillUpdate(x, p.__s, I), M && null != p.componentDidUpdate && p.__h.push(function() {
					p.componentDidUpdate(y, d, _);
				});
			}
			if (p.context = I, p.props = x, p.__P = n, p.__e = !1, P = l$1.__r, A = 0, M) p.state = p.__s, p.__d = !1, P && P(u), s = p.render(p.props, p.state, p.context), w$1.push.apply(p.__h, p._sb), p._sb = [];
			else do
				p.__d = !1, P && P(u), s = p.render(p.props, p.state, p.context), p.state = p.__s;
			while (p.__d && ++A < 25);
			p.state = p.__s, null != p.getChildContext && (i = m$2(m$2({}, i), p.getChildContext())), M && !v && null != p.getSnapshotBeforeUpdate && (_ = p.getSnapshotBeforeUpdate(y, d)), H = null != s && s.type === S && null == s.key ? E(s.props.children) : s, f = L(n, g$1(H) ? H : [H], u, t, i, r, o, e, f, c, a), p.base = u.__e, u.__u &= -161, p.__h.length && e.push(p), k && (p.__E = p.__ = null);
		} catch (n) {
			if (e.length = h, u.__v = null, c || null != o) {
				if (n.then) {
					for (u.__u |= c ? 160 : 128; f && 8 == f.nodeType && f.nextSibling;) f = f.nextSibling;
					null != o && (o[o.indexOf(f)] = null), u.__e = f;
				} else if (null != o) for (T = o.length; T--;) b(o[T]);
			} else u.__e = t.__e;
			u.__k ??= t.__k || [], n.then || B$1(u), l$1.__e(n, u, t);
		}
	} else null == o && u.__v == t.__v ? (u.__k = t.__k, u.__e = t.__e) : f = u.__e = G(t.__e, u, t, i, r, o, e, c, a);
	return (s = l$1.diffed) && s(u), 128 & u.__u ? void 0 : f;
}
function B$1(n) {
	n && (n.__c && (n.__c.__e = !0), n.__k && n.__k.some(B$1));
}
function D$1(n, u, t) {
	for (var i = 0; i < t.length; i++) J(t[i], t[++i], t[++i]);
	l$1.__c && l$1.__c(u, n), n.some(function(u) {
		try {
			n = u.__h, u.__h = [], n.some(function(n) {
				n.call(u);
			});
		} catch (n) {
			l$1.__e(n, u.__v);
		}
	});
}
function E(n) {
	return "object" != typeof n || null == n || n.__b > 0 ? n : g$1(n) ? n.map(E) : void 0 !== n.constructor ? null : m$2({}, n);
}
function G(u, t, i, r, o, e, f, c, a) {
	var s, h, p, v, y, w, _, m = i.props || d$1, k = t.props, x = t.type;
	if ("svg" == x ? o = "http://www.w3.org/2000/svg" : "math" == x ? o = "http://www.w3.org/1998/Math/MathML" : o || (o = "http://www.w3.org/1999/xhtml"), null != e) {
		for (s = 0; s < e.length; s++) if ((y = e[s]) && "setAttribute" in y == !!x && (x ? y.localName == x : 3 == y.nodeType)) {
			u = y, e[s] = null;
			break;
		}
	}
	if (null == u) {
		if (null == x) return document.createTextNode(k);
		u = document.createElementNS(o, x, k.is && k), c && (l$1.__m && l$1.__m(t, e), c = !1), e = null;
	}
	if (null == x) m === k || c && u.data == k || (u.data = k);
	else {
		if (e = "textarea" == x && null != k.defaultValue ? null : e && n$1.call(u.childNodes), !c && null != e) for (m = {}, s = 0; s < u.attributes.length; s++) m[(y = u.attributes[s]).name] = y.value;
		for (s in m) y = m[s], "dangerouslySetInnerHTML" == s ? p = y : "children" == s || s in k || "value" == s && "defaultValue" in k || "checked" == s && "defaultChecked" in k || N(u, s, null, y, o);
		for (s in k) y = k[s], "children" == s ? v = y : "dangerouslySetInnerHTML" == s ? h = y : "value" == s ? w = y : "checked" == s ? _ = y : c && "function" != typeof y || m[s] === y || N(u, s, y, m[s], o);
		if (h) c || p && (h.__html == p.__html || h.__html == u.innerHTML) || (u.innerHTML = h.__html), t.__k = [];
		else if (p && (u.innerHTML = ""), L("template" == t.type ? u.content : u, g$1(v) ? v : [v], t, i, r, "foreignObject" == x ? "http://www.w3.org/1999/xhtml" : o, e, f, e ? e[0] : i.__k && $(i, 0), c, a), null != e) for (s = e.length; s--;) b(e[s]);
		c && "textarea" != x || (s = "value", "progress" == x && null == w ? u.removeAttribute("value") : null != w && (w !== u[s] || "progress" == x && !w || "option" == x && w != m[s]) && N(u, s, w, m[s], o), s = "checked", null != _ && _ != u[s] && N(u, s, _, m[s], o));
	}
	return u;
}
function J(n, u, t) {
	try {
		if ("function" == typeof n) {
			var i = "function" == typeof n.__u;
			i && n.__u(), i && null == u || (n.__u = n(u));
		} else n.current = u;
	} catch (n) {
		l$1.__e(n, t);
	}
}
function K(n, u, t) {
	var i, r;
	if (l$1.unmount && l$1.unmount(n), (i = n.ref) && (i.current && i.current != n.__e || J(i, null, u)), null != (i = n.__c)) {
		if (i.componentWillUnmount) try {
			i.componentWillUnmount();
		} catch (n) {
			l$1.__e(n, u);
		}
		i.base = i.__P = i.__n = null;
	}
	if (i = n.__k) for (r = 0; r < i.length; r++) i[r] && K(i[r], u, t || "function" != typeof n.type);
	t || b(n.__e), n.__c = n.__ = n.__e = void 0;
}
function Q(n, l, u) {
	return this.constructor(n, u);
}
function R(u, t, i) {
	var r, o, e, f;
	t == document && (t = document.documentElement), l$1.__ && l$1.__(u, t), o = (r = "function" == typeof i) ? null : i && i.__k || t.__k, e = [], f = [], q(t, u = (!r && i || t).__k = k$1(S, null, [u]), o || d$1, d$1, t.namespaceURI, !r && i ? [i] : o ? null : t.firstChild ? n$1.call(t.childNodes) : null, e, !r && i ? i : o ? o.__e : t.firstChild, r, f), D$1(e, u, f), u.props.children = null;
}
function X(n) {
	function l(n) {
		var u, t;
		return this.getChildContext || (u = /* @__PURE__ */ new Set(), (t = {})[l.__c] = this, this.getChildContext = function() {
			return t;
		}, this.componentWillUnmount = function() {
			u = null;
		}, this.shouldComponentUpdate = function(n) {
			this.props.value != n.value && u.forEach(function(n) {
				n.__e = !0, A$1(n);
			});
		}, this.sub = function(n) {
			u.add(n);
			var l = n.componentWillUnmount;
			n.componentWillUnmount = function() {
				u && u.delete(n), l && l.call(n);
			};
		}), n.children;
	}
	return l.__c = "__cC" + y$1++, l.__ = n, l.Provider = l.__l = (l.Consumer = function(n, l) {
		return n.children(l);
	}).contextType = l, l;
}
n$1 = w$1.slice, l$1 = { __e: function(n, l, u, t) {
	for (var i, r, o; l = l.__;) if ((i = l.__c) && !i.__) try {
		if ((r = i.constructor) && null != r.getDerivedStateFromError && (i.setState(r.getDerivedStateFromError(n)), o = i.__d), null != i.componentDidCatch && (i.componentDidCatch(n, t || {}), o = i.__d), o) return i.__E = i;
	} catch (l) {
		n = l;
	}
	throw n;
} }, u$1 = 0, C$1.prototype.setState = function(n, l) {
	var u = null != this.__s && this.__s != this.state ? this.__s : this.__s = m$2({}, this.state);
	"function" == typeof n && (n = n(m$2({}, u), this.props)), n && m$2(u, n), null != n && this.__v && (l && this._sb.push(l), A$1(this));
}, C$1.prototype.forceUpdate = function(n) {
	this.__v && (this.__e = !0, n && this.__h.push(n), A$1(this));
}, C$1.prototype.render = S, i$1 = [], o$1 = "function" == typeof Promise ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout, e$1 = function(n, l) {
	return n.__v.__b - l.__v.__b;
}, H.__r = 0, f$1 = Math.random().toString(8), c$1 = "__d" + f$1, a$1 = "__a" + f$1, s$1 = /(PointerCapture)$|Capture$/i, h$1 = 0, p$1 = V(!1), v$1 = V(!0), y$1 = 0;
//#endregion
//#region node_modules/htm/dist/htm.module.js
var n = function(t, s, r, e) {
	var u;
	s[0] = 0;
	for (var h = 1; h < s.length; h++) {
		var p = s[h++], a = s[h] ? (s[0] |= p ? 1 : 2, r[s[h++]]) : s[++h];
		3 === p ? e[0] = a : 4 === p ? e[1] = Object.assign(e[1] || {}, a) : 5 === p ? (e[1] = e[1] || {})[s[++h]] = a : 6 === p ? e[1][s[++h]] += a + "" : p ? (u = t.apply(a, n(t, a, r, ["", null])), e.push(u), a[0] ? s[0] |= 2 : (s[h - 2] = 0, s[h] = u)) : e.push(a);
	}
	return e;
};
var t$1 = /* @__PURE__ */ new Map();
function htm_module_default(s) {
	var r = t$1.get(this);
	return r || (r = /* @__PURE__ */ new Map(), t$1.set(this, r)), (r = n(this, r.get(s) || (r.set(s, r = function(n) {
		for (var t, s, r = 1, e = "", u = "", h = [0], p = function(n) {
			1 === r && (n || (e = e.replace(/^\s*\n\s*|\s*\n\s*$/g, ""))) ? h.push(0, n, e) : 3 === r && (n || e) ? (h.push(3, n, e), r = 2) : 2 === r && "..." === e && n ? h.push(4, n, 0) : 2 === r && e && !n ? h.push(5, 0, !0, e) : r >= 5 && ((e || !n && 5 === r) && (h.push(r, 0, e, s), r = 6), n && (h.push(r, n, 0, s), r = 6)), e = "";
		}, a = 0; a < n.length; a++) {
			a && (1 === r && p(), p(a));
			for (var l = 0; l < n[a].length; l++) t = n[a][l], 1 === r ? "<" === t ? (p(), h = [h], r = 3) : e += t : 4 === r ? "--" === e && ">" === t ? (r = 1, e = "") : e = t + e[0] : u ? t === u ? u = "" : e += t : "\"" === t || "'" === t ? u = t : ">" === t ? (p(), r = 1) : r && ("=" === t ? (r = 5, s = e, e = "") : "/" === t && (r < 5 || ">" === n[a][l + 1]) ? (p(), 3 === r && (h = h[0]), r = h, (h = h[0]).push(2, 0, r), r = 0) : " " === t || "	" === t || "\n" === t || "\r" === t ? (p(), r = 2) : e += t), 3 === r && "!--" === e && (r = 4, h = h[0]);
		}
		return p(), h;
	}(s)), r), arguments, [])).length > 1 ? r : r[0];
}
//#endregion
//#region node_modules/htm/preact/index.module.js
var m$1 = htm_module_default.bind(k$1);
//#endregion
//#region node_modules/preact/hooks/dist/hooks.module.js
var t;
var r;
var u;
var i;
var o = 0;
var f = [];
var c = l$1;
var e = c.__b;
var a = c.__r;
var v = c.diffed;
var l = c.__c;
var m = c.unmount;
var p = c.__;
function s(n, t) {
	c.__h && c.__h(r, n, o || t), o = 0;
	var u = r.__H || (r.__H = {
		__: [],
		__h: []
	});
	return n >= u.__.length && u.__.push({}), u.__[n];
}
function d(n) {
	return o = 1, y(D, n);
}
function y(n, u, i) {
	var o = s(t++, 2);
	if (o.t = n, !o.__c && (o.__ = [i ? i(u) : D(void 0, u), function(n) {
		var t = o.__N ? o.__N[0] : o.__[0], r = o.t(t, n);
		t !== r && (o.__N = [r, o.__[1]], o.__c.setState({}));
	}], o.__c = r, !r.__f)) {
		var f = function(n, t, r) {
			if (!o.__c.__H) return !0;
			var u = !1, i = o.__c.props !== n;
			if (o.__c.__H.__.some(function(n) {
				if (n.__N) {
					u = !0;
					var t = n.__[0];
					n.__ = n.__N, n.__N = void 0, t !== n.__[0] && (i = !0);
				}
			}), c) {
				var f = c.call(this, n, t, r);
				return u ? f || i : f;
			}
			return !u || i;
		};
		r.__f = !0;
		var c = r.shouldComponentUpdate, e = r.componentWillUpdate;
		r.componentWillUpdate = function(n, t, r) {
			if (this.__e) {
				var u = c;
				c = void 0, f(n, t, r), c = u;
			}
			e && e.call(this, n, t, r);
		}, r.shouldComponentUpdate = f;
	}
	return o.__N || o.__;
}
function h(n, u) {
	var i = s(t++, 3);
	!c.__s && C(i.__H, u) && (i.__ = n, i.u = u, r.__H.__h.push(i));
}
function _(n, u) {
	var i = s(t++, 4);
	!c.__s && C(i.__H, u) && (i.__ = n, i.u = u, r.__h.push(i));
}
function A(n) {
	return o = 5, T(function() {
		return { current: n };
	}, []);
}
function T(n, r) {
	var u = s(t++, 7);
	return C(u.__H, r) && (u.__ = n(), u.__H = r, u.__h = n), u.__;
}
function x(n) {
	var u = r.context[n.__c], i = s(t++, 9);
	return i.c = n, u ? (i.__ ?? (i.__ = !0, u.sub(r)), u.props.value) : n.__;
}
function g() {
	var n = s(t++, 11);
	if (!n.__) {
		for (var u = r.__v; null !== u && !u.__m && null !== u.__;) u = u.__;
		var i = u.__m || (u.__m = [0, 0]);
		n.__ = "P" + i[0] + "-" + i[1]++;
	}
	return n.__;
}
function j() {
	for (var n; n = f.shift();) {
		var t = n.__H;
		if (n.__P && t) try {
			t.__h.some(z), t.__h.some(B), t.__h = [];
		} catch (r) {
			t.__h = [], c.__e(r, n.__v);
		}
	}
}
c.__b = function(n) {
	r = null, e && e(n);
}, c.__ = function(n, t) {
	n && t.__k && t.__k.__m && (n.__m = t.__k.__m), p && p(n, t);
}, c.__r = function(n) {
	a && a(n), t = 0;
	var i = (r = n.__c).__H;
	i && (u === r ? (i.__h = [], r.__h = [], i.__.some(function(n) {
		n.__N && (n.__ = n.__N), n.u = n.__N = void 0;
	})) : (i.__h.some(z), i.__h.some(B), i.__h = [], t = 0)), u = r;
}, c.diffed = function(n) {
	v && v(n);
	var t = n.__c;
	t && t.__H && (t.__H.__h.length && (1 !== f.push(t) && i === c.requestAnimationFrame || ((i = c.requestAnimationFrame) || w)(j)), t.__H.__.some(function(n) {
		n.u && (n.__H = n.u, n.u = void 0);
	})), u = r = null;
}, c.__c = function(n, t) {
	t.some(function(n) {
		try {
			n.__h.some(z), n.__h = n.__h.filter(function(n) {
				return !n.__ || B(n);
			});
		} catch (r) {
			t.some(function(n) {
				n.__h && (n.__h = []);
			}), t = [], c.__e(r, n.__v);
		}
	}), l && l(n, t);
}, c.unmount = function(n) {
	m && m(n);
	var t, r = n.__c;
	r && r.__H && (r.__H.__.some(function(n) {
		try {
			z(n);
		} catch (n) {
			t = n;
		}
	}), r.__H = void 0, t && c.__e(t, r.__v));
};
var k = "function" == typeof requestAnimationFrame;
function w(n) {
	var t, r = function() {
		clearTimeout(u), k && cancelAnimationFrame(t), setTimeout(n);
	}, u = setTimeout(r, 35);
	k && (t = requestAnimationFrame(r));
}
function z(n) {
	var t = r, u = n.__c;
	"function" == typeof u && (n.__c = void 0, u()), r = t;
}
function B(n) {
	var t = r;
	n.__c = n.__(), r = t;
}
function C(n, t) {
	return !n || n.length !== t.length || t.some(function(t, r) {
		return t !== n[r];
	});
}
function D(n, t) {
	return "function" == typeof t ? t(n) : t;
}
//#endregion
//#region web/src/bee-classic.js
var DARK = "#16120c";
var WING$1 = "var(--bee-wing)";
var mix = (a, b, p) => "#" + [
	1,
	3,
	5
].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, "0")).join("");
var dark = (c) => mix(c, DARK, .5);
var wing = (x, y, rx, ry, turn, fill, more = "opacity=\".75\"") => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${turn} ${x} ${y})" fill="${fill}" ${more}/>`;
var eye = (x, y, r = 2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + r * .3}" cy="${y}" r="${r * .5}" fill="${DARK}"/>`;
var PATTERN = {
	generic: `<rect x="17" y="17" width="12" height="12" fill="${DARK}"/>`,
	claude: `<path d="M15 9v28M24 9v28M33 9v28" stroke="${DARK}" stroke-width="4"/>`,
	codex: `<path d="M23 11l12 12-12 12-12-12z" fill="${DARK}"/>`,
	pi: `<path d="M9 17.5h29M18 17v22M29 17v22" stroke="${DARK}" stroke-width="4.6"/>`,
	agy: `<path d="M11 9l9 14-9 14M21 9l9 14-9 14" stroke="${DARK}" stroke-width="4.6" fill="none"/>`,
	hermes: `<g fill="${DARK}"><circle cx="14" cy="23" r="4.4"/><circle cx="25" cy="17" r="4"/><circle cx="25" cy="29" r="4"/><circle cx="34" cy="23" r="3"/></g>`
};
var nextClip = 0;
function patterned(h, rx = 20, ry = 12.5) {
	const id = `bee-body-${++nextClip}`;
	const body = `cx="25" cy="23" rx="${rx}" ry="${ry}"`;
	return `<ellipse ${body} fill="${h.color}"/>
    <clipPath id="${id}"><ellipse ${body}/></clipPath>
    <g clip-path="url(#${id})">${PATTERN[h.key]}</g>`;
}
var head = (h, x = 46) => `<circle cx="${x}" cy="23" r="6.5" fill="${dark(h.color)}"/>${eye(x + 2, 20.5)}`;
var SIGN = {
	generic: (c) => `<rect x="-7" y="-7" width="14" height="14" fill="${c}"/>`,
	claude: (c, w) => `<path d="M0-10V10M-8.7-5L8.7 5M-8.7 5L8.7-5" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`,
	codex: (c, w) => `<path d="M0-9.5L9.5 0 0 9.5-9.5 0z" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" fill="none"/>`,
	pi: (c, w) => `<path d="M-9.5-6.5H9.5M-4.5-6V8.5M4.5-6V8.5" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`,
	agy: (c, w) => `<path d="M0-8.5L9.5 7.5H-9.5z" fill="${c}" stroke="${c}" stroke-width="${w * .5}" stroke-linejoin="round"/>`,
	hermes: (c, w) => `<circle cy="-2.6" r="5" stroke="${c}" stroke-width="${w * .85}" fill="none"/><path d="M0 2.5V11M-5 7.2H5M-6-11.5Q0-5.5 6-11.5" stroke="${c}" stroke-width="${w * .85}" stroke-linecap="round" fill="none"/>`
};
var sign = (h, x, y, k, c, w = 4.6) => `<g transform="translate(${x} ${y}) scale(${k})">${SIGN[h.key](c, w)}</g>`;
var LOUD = {
	claude: "#ff7a2f",
	codex: "#f4f4f0",
	pi: "#2fbf4a",
	agy: "#a05cff",
	hermes: "#ffd92e"
};
function classic(n, h, color, main, working) {
	if (n === 2) {
		const fill = main ? WING$1 : color;
		const edge = main ? "opacity=\".4\"" : `stroke="${color}" stroke-width="2"`;
		return wing(20, 7, 11, 6, 22, fill, edge) + wing(20, 39, 11, 6, -22, fill, edge) + `<ellipse cx="24" cy="23" rx="20" ry="14.5" fill="${h.color}"/>` + sign(h, 23, 23, .98, DARK) + head(h);
	}
	if (n === 4) {
		const fill = working ? "#c9f5b5" : WING$1;
		return wing(15, 9, 11, 6, 32, fill, "opacity=\".7\"") + wing(41, 9, 11, 6, -32, fill, "opacity=\".7\"") + sign(h, 28, 26, 1.42, h.color, 5) + (main ? "" : `<circle cx="47" cy="38" r="6" fill="${color}" stroke="${DARK}" stroke-width="1.5"/>`);
	}
	if (n === 8) return (working ? [6, 40].map((y) => wing(23, y, 14, 8, y === 6 ? 14 : -14, "#9be879", "stroke=\"#d9ffc8\" stroke-width=\"1.5\"")).join("") : wing(12, 11.5, 13, 5, 24, WING$1, "opacity=\".7\"") + wing(12, 34.5, 13, 5, -24, WING$1, "opacity=\".7\"")) + `<ellipse cx="25" cy="23" rx="21" ry="13.5" fill="none" stroke="${DARK}" stroke-width="2"/>` + patterned(h, 20.5, 13) + `<circle cx="46" cy="23" r="7.5" fill="${main ? "#4a4238" : color}" stroke="${DARK}" stroke-width="1.5"/>${eye(48, 20.5)}`;
	return wing(21, 7.5, 12, 6.5, 22, color, "opacity=\".95\"") + wing(21, 38.5, 12, 6.5, -22, color, "opacity=\".95\"") + patterned(h) + head(h);
}
//#endregion
//#region web/src/bee-pins.js
var ink$1 = "#181621";
var rim = "#918796";
var pearl = "#fff8df";
var ice = "#c5eef4";
var path = (d, fill = ink$1, stroke = "none", w = 0) => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
var line$1 = (d, w = 2.6, c = ink$1) => path(d, "none", c, w);
var oval$1 = (x, y, a, b, c, s = "none", w = 0) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${c}" stroke="${s}" stroke-width="${w}"/>`;
var dot$1 = (x, y, r, c = ink$1, s = "none", w = 0) => oval$1(x, y, r, r, c, s, w);
var pair = (a) => a + "<g transform=\"translate(64 0) scale(-1 1)\">" + a + "</g>";
function textile(i, c, m) {
	const pattern = [
		path("M16 15L21 15L16 40L11 37ZM29 14L35 15L30 41L24 41Z"),
		path("M7 26H42V32H7Z"),
		dot$1(16, 23, 4.3) + dot$1(28, 33, 4.3) + dot$1(32, 21, 3.6) + dot$1(14, 35, 3),
		line$1("M8 32L16 22L24 34L32 22L40 32", 5.6),
		path("M10 27L24 15L38 27L24 40Z") + dot$1(24, 27, 4, c)
	][i];
	return line$1("M49 21Q51 11 59 12M48 23Q44 10 51 6", 2.4, rim) + path([
		"M39 16Q18 -8 16 7Q15 16 29 20Z",
		"M40 18Q30 -5 25 4Q22 8 26 13Q6 0 9 11Q10 19 40 21Z",
		"M40 18L30 2L6 3L18 17Z"
	][m], [
		pearl,
		ice,
		"#ff8cab"
	][m], ink$1, 2.4) + path("M1 28L11 21V35Z") + oval$1(26, 28, 22, 15, c, ink$1, 3) + pattern + oval$1(48, 27, 11.5, 12, ink$1, rim, 1.8) + dot$1(52, 24, 3, pearl) + line$1("M53 32l-4 1", 1.8, pearl);
}
function badge(i, c, m) {
	const base = [
		oval$1(32, 24, 22, 22, c, ink$1, 2.8),
		path("M32 1L62 24L32 47L2 24Z", c, ink$1, 2.8),
		path("M3 4H61V30Q60 40 32 47Q4 40 3 30Z", c, ink$1, 2.8),
		path("M32 1L63 44H1Z", c, ink$1, 2.8),
		path("M18 2H46L61 24L46 46H18L3 24Z", c, ink$1, 2.8)
	][i];
	const flight = [
		pearl,
		"#79e3ff",
		"#ff90be"
	][m];
	const icon = pair(line$1("M31 19L27 14", 2.2) + path([
		"M31 26Q19 8 16 23Q15 32 31 26Z",
		"M31 26L16 15V28Z",
		"M31 26L21 13L15 22L21 29Z"
	][m], flight, ink$1, 2)) + dot$1(32, 22, 5.6) + path("M25 25Q24 33 32 39Q40 33 39 25Z") + line$1("M28 30H36", 2.8, c);
	return base + "<g transform=\"translate(0 " + (i === 3 ? 6 : -1) + ")\">" + icon + "</g>";
}
//#endregion
//#region web/src/bee-figures.js
var SOFT = "#7d6849";
var INK = "#16120c";
var CREAM = "#f0e6d2";
var WING = "var(--bee-wing, #f0e6d2)";
var RED = "#e5484d";
var line = (d, w = 2, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
var fill = (d, c, w = 2) => `<path d="${d}" fill="${c}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
var oval = (x, y, rx, ry, c, turn = 0, w = 2) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c}" stroke="${INK}" stroke-width="${w}"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ""}/>`;
var dot = (x, y, r, c = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
var box = (x, y, w, h, c, r = 0, s = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"${s ? ` stroke="${INK}" stroke-width="${s}"` : ""}/>`;
var tag = (m) => m === 1 ? box(2, 30, 11, 9, "var(--machine)", 1) : m === 2 ? `<circle cx="7.5" cy="34" r="5.5" fill="var(--machine)" stroke="${INK}" stroke-width="2"/>` : "";
var INSECT = {
	claude: (c) => oval(20, 9, 7, 10, WING, -28) + oval(31, 8, 6, 9, WING, 12) + oval(25, 24, 19, 13, c) + line("M18 13v22M29 12v24", 5) + oval(45, 23, 7, 7, SOFT) + dot(47, 21, 2.2, CREAM),
	codex: (c) => [
		[
			-14,
			26,
			9
		],
		[
			14,
			26,
			33
		],
		[
			-14,
			37,
			9
		],
		[
			14,
			37,
			33
		]
	].map(([t, x, y]) => oval(x, y, 4.5, 12, WING, t)).join("") + box(1, 18, 42, 6, c, 3) + line("M10 18v6M18 18v6", 2.5) + `<circle cx="46" cy="21" r="6.5" fill="${c}" stroke="${INK}" stroke-width="2"/>` + dot(48, 17.5, 2.6) + dot(48, 24.5, 2.6),
	pi: (c) => line("M14 32v6M24 32v6M34 32v6", 3.4, SOFT) + line("M46 19l4-6", 2.6, SOFT) + oval(43, 26, 7.5, 7.5, SOFT) + fill("M5 33a19 23 0 0 1 38 0z", c) + dot(15, 25, 3.6) + dot(26, 18, 3.6) + dot(33, 27, 3.6) + dot(46, 24, 1.8, CREAM),
	agy: (c) => fill("M28 20C24 4 8-2 6 6c-1 6 6 13 22 14z", c) + fill("M28 22C24 38 8 44 6 36c-1-6 6-13 22-14z", c) + fill("M30 20C32 6 46-1 49 6c2 6-6 13-19 14z", c) + fill("M30 22C32 36 46 43 49 36c2-6-6-13-19-14z", c) + dot(14, 9, 2.8, CREAM) + dot(14, 33, 2.8, CREAM) + line("M43 20l7-5M43 22l7 5", 2.2, SOFT) + box(13, 17.5, 31, 7, SOFT, 3.5),
	hermes: (c) => oval(29, 9, 5, 12, WING, -50) + line("M24 23h10", 4, SOFT) + line("M35 27l-3 9M41 27l2 9", 2.6, SOFT) + fill("M0 27C8 12 20 12 27 22 22 34 10 34 0 27z", c) + line("M11 18v13M19 16v15", 4) + oval(38, 21, 7, 7, c) + oval(49, 21, 5.5, 5.5, SOFT) + dot(50.5, 19.5, 1.8, CREAM)
};
var insects = (o) => INSECT[o.harness](o.color) + tag(o.machine);
var SPRITE = {
	claude: [
		"....ww.ww.....",
		"...www.www....",
		"...www.www....",
		".cckkcckkccc..",
		"ccckkcckkccekc",
		"ccckkcckkccccc",
		".cckkcckkccc..",
		"...k..k..k...."
	],
	codex: [
		"..www...www...",
		"...www.www....",
		"....wwwww.....",
		"cckcckcckccc..",
		"cckcckcckccekk",
		"....wwwww.....",
		"...www.www....",
		"..www...www..."
	],
	pi: [
		"..........k.k.",
		"....cccc...k..",
		"..cckccccc.k..",
		".ccccccckcckkk",
		".ckcccccccckek",
		".cccckccckckkk",
		"..k..k..k..k..",
		"..k..k..k....."
	],
	agy: [
		".ccc....ccc...",
		"cwwcc..ccwwc..",
		".cwwcc.cwwcc..",
		"..cccckccc....",
		"kkkkkkkkkkkek.",
		"..cccckccc....",
		".cwwcc.cwwcc..",
		"cwwcc..ccwwc..",
		".ccc....ccc..."
	],
	hermes: [
		".....www......",
		"....wwww......",
		"..kcckww......",
		".ckcckc..cc...",
		"cckcckckkccekk",
		".ckcckc..cck..",
		"..kcck...k.k..",
		"........k..k.."
	]
};
var ground = (m) => m === 1 ? `<path d="M8 37h40v5H8z" fill="var(--machine)"/>` : m === 2 ? `<path d="M8 37h8v5H8zM24 37h8v5h-8zM40 37h8v5h-8z" fill="var(--machine)"/>` : "";
var pixels = (o) => {
	const paint = {
		c: o.color,
		k: SOFT,
		w: WING,
		e: CREAM
	}, path = {};
	SPRITE[o.harness].forEach((row, y) => [...row].forEach((cell, x) => {
		if (cell !== ".") path[cell] = (path[cell] || "") + `M${x * 4} ${y * 4}h4v4h-4z`;
	}));
	return `<g shape-rendering="crispEdges">${Object.entries(path).map(([k, d]) => `<path d="${d}" fill="${paint[k]}"/>`).join("")}${ground(o.machine)}</g>`;
};
var HAT = {
	claude: () => fill("M27 17v-6c-7 1-8-9-1-9 1-5 9-5 11-1 6-3 11 3 8 7-1 2-3 3-5 3v6z", "#fff7e8"),
	codex: () => box(27, -3, 16, 17, "#7284a6", 1) + box(28, 7, 14, 4, CREAM, 0, 0) + box(21, 12.5, 28, 5.5, "#7284a6", 2),
	pi: () => fill("M28 11v7h14v-7z", "#5f78a8") + fill("M17 8l18-9 18 9-18 7z", "#5f78a8") + line("M50 9v9", 3, "#e5c14f"),
	agy: () => `<circle cx="38" cy="20" r="14" fill="rgba(210,235,255,.38)" stroke="${INK}" stroke-width="5.5"/><circle cx="38" cy="20" r="14" fill="none" stroke="#dcecff" stroke-width="3"/>` + line("M38 6v-5", 2.5, "#dcecff") + dot(38, 0, 3, RED),
	hermes: () => fill("M26 17a10 10 0 0 1 20 0z", "#c9963a") + fill("M28 14C20 14 14 8 14 1c6 0 14 4 16 9z", "#fff7e8") + fill("M44 14c6 0 11-5 11-12-5 0-11 4-12 9z", "#fff7e8")
};
var belly = (m) => m === 1 ? "<path d=\"M14 20v19h9v-19z\" fill=\"#16120c\"/>" : m === 2 ? dot(10, 30, 3) + dot(18, 25, 3) + dot(19, 34, 3) : "";
var hats = (o) => oval(15, 14, 5.5, 10, WING, -35) + oval(19, 29.5, 17, 11, o.color) + belly(o.machine) + `<circle cx="37" cy="23" r="10" fill="${o.color}" stroke="${INK}" stroke-width="2"/>` + dot(36, 24, 2.2) + dot(43, 24, 2.2) + line("M37 29q3 2 5 0", 1.8) + HAT[o.harness]();
var ring = (n, r, cx = 27, cy = 24) => "M" + Array.from({ length: n }, (_, i) => {
	const a = i / n * 2 * Math.PI - Math.PI / 2, d = r(i, a);
	return `${(cx + d * 1.12 * Math.cos(a)).toFixed(1)} ${(cy + d * Math.sin(a)).toFixed(1)}`;
}).join("L") + "z";
var FUR = {
	claude: (c) => fill(ring(30, (i, a) => Math.sin(a) > .35 ? 15.5 : i % 2 ? 14 : 21), c),
	codex: (c) => [
		0,
		1,
		2,
		3,
		4,
		5,
		6
	].map((i) => {
		const a = i / 7 * 2 * Math.PI;
		return `<circle cx="${(27 + 12 * Math.cos(a)).toFixed(1)}" cy="${(23 + 10 * Math.sin(a)).toFixed(1)}" r="7.5" fill="${c}" stroke="${INK}" stroke-width="2"/>`;
	}).join("") + `<ellipse cx="27" cy="23" rx="14" ry="12" fill="${c}"/>`,
	pi: (c) => fill("M27 7C19 1 12 7 10 16 8 25 5 31 0 36l9-1-3 6 11-3 10 4 10-4 11 3-3-6 9 1c-5-5-8-11-10-20C42 7 35 1 27 7z", c) + line("M27 8v7M15 12c-1 5-2 8-4 12M39 12c1 5 2 8 4 12", 2) + oval(27, 30, 3.6, 2.6, SOFT, 0, 1.2),
	agy: (c) => fill("M27 40C14 40 8 33 9 25c1-9 9-12 12-17 2-4 6-8 13-9-3 5-1 8 3 12 5 4 8 8 8 14 0 8-6 15-18 15z", c),
	hermes: (c) => `<circle cx="13" cy="10" r="8" fill="${c}" stroke="${INK}" stroke-width="2"/><circle cx="41" cy="10" r="8" fill="${c}" stroke="${INK}" stroke-width="2"/>` + oval(27, 24, 17, 15, c)
};
var eyes = (o) => {
	const open = o.working || o.error;
	const eye = (x) => open ? `<circle cx="${x}" cy="23" r="4.6" fill="#fff" stroke="${INK}" stroke-width="1.5"/>` + dot(x + 1, 23, 2.4) : line(`M${x - 4} 23q4 4 8 0`, 2.6);
	const both = eye(20) + eye(34);
	if (o.machine === 1) return box(12.5, 17, 13, 12, "rgba(255,255,255,.75)", 2, 3) + box(28.5, 17, 13, 12, "rgba(255,255,255,.75)", 2, 3) + both;
	if (o.machine === 2) return eye(34) + line("M9 13l36 9", 2.5) + `<ellipse cx="20" cy="23" rx="7" ry="6.5" fill="${INK}"/>`;
	return both;
};
var fluffy = (o) => oval(5, 18, 5, 9, WING, -30) + oval(49, 18, 5, 9, WING, 30) + FUR[o.harness](o.color) + eyes(o);
var CRAFT = {
	claude: (c) => fill("M17 24C4 14 12-3 28-3s24 17 11 27l-6 5H23z", c) + line("M21 1c-5 8-3 18 2 26M35 1c5 8 3 18-2 26", 4) + line("M23 29l1 4M33 29l-1 4", 2, "#a89878") + box(21, 32, 14, 9, "#8a5a34", 2),
	codex: (c) => line("M12 4h38", 4, "var(--bee-wing, #f0e6d2)") + line("M31 4v7", 3, "#8fa3ba") + fill("M2 14h5l3 6h12c1-6 6-9 13-9 9 0 15 6 15 13 0 5-4 8-10 8H28c-5 0-8-3-9-7L6 23z", c) + fill("M37 15c6 0 9 4 9 8h-9z", "#eaf6ff", 1.5) + line("M27 13v18", 4) + line("M22 38h24M29 33v5M39 33v5", 2.6, "#8fa3ba"),
	pi: (c) => line("M22 10v20M36 10v20", 2.4, "#8fa3ba") + fill("M1 11h7l4 7h28c6 0 8 2 8 5s-3 6-9 6H16C8 28 4 24 1 11z", c) + box(15, 5, 28, 6, c, 3) + box(15, 31, 28, 6, c, 3) + line("M20 19v9", 4) + line("M52 12v22", 3.6, "var(--bee-wing, #f0e6d2)") + dot(51, 23, 3),
	agy: (c) => "<path d=\"M20 26L11 42h34L36 26z\" fill=\"#fff3a8\" opacity=\".6\"/>" + fill("M17 17a11 13 0 0 1 22 0z", "#dcecff") + oval(28, 21, 25, 8, c) + dot(13, 21, 2.6) + dot(23, 23, 2.6) + dot(33, 23, 2.6) + dot(43, 21, 2.6),
	hermes: (c) => fill("M12 21L1 13v16z", "#f2703d") + fill("M12 14L6 3h11l9 9zM12 28L6 39h11l9-9z", "#b5543a") + fill("M10 12h22c10 0 18 4 23 9-5 5-13 9-23 9H10z", c) + line("M18 13v16", 4) + `<circle cx="34" cy="21" r="5" fill="#eaf6ff" stroke="${INK}" stroke-width="2"/>`
};
var flag = (m) => m === 1 ? line("M4 24v17", 2, "#8fa3ba") + box(4, 24, 13, 9, "var(--machine)", 0, 1.8) : m === 2 ? line("M4 24v17", 2, "#8fa3ba") + fill("M4 24l14 5.500-14 5.500z", "var(--machine)", 1.8) : "";
var machines = (o) => CRAFT[o.harness](o.color) + flag(o.machine);
var figures = {
	15: insects,
	16: pixels,
	17: hats,
	18: fluffy,
	20: machines
};
//#endregion
//#region web/src/machines.js
var COLORS = [
	"#80bfff",
	"#c4a0f5",
	"#91a4ee",
	"#ed9bc4",
	"#adc87f",
	"#edba83",
	"#65d5c0",
	"#d2bd79"
];
var machineName = (name) => name || "Unknown machine";
function machineIndex(name) {
	let hash = 2166136261;
	for (const c of machineName(name)) hash = Math.imul(hash ^ c.codePointAt(0), 16777619);
	return (hash >>> 0) % COLORS.length;
}
var machineColor = (name) => COLORS[machineIndex(name)];
function machineVariant(name) {
	return machineIndex(name) % 2 ? 1 : 2;
}
function oldBuzz(node) {
	if (!node?.outdated) return null;
	return {
		text: node.connected ? "is out of date" : "was out of date when last connected",
		title: `Fixes that the hub has are missing on ${machineName(node.name)}. Update Buzz there and restart its buzz-node.`
	};
}
function machineList(nodes = [], recipients = []) {
	const all = new Map(nodes.map((n) => [machineName(n.name), {
		...n,
		name: machineName(n.name)
	}]));
	for (const r of recipients) {
		const name = machineName(r.node);
		if (!all.has(name)) all.set(name, {
			name,
			connected: false,
			missing: true
		});
	}
	return [...all.values()].map((n) => {
		const agents = recipients.filter((r) => machineName(r.node) === n.name);
		return {
			...n,
			total: agents.length,
			live: agents.filter((r) => r.pane_alive).length
		};
	}).sort((a, b) => Number(!!b.local) - Number(!!a.local) || a.name.localeCompare(b.name));
}
//#endregion
//#region web/src/storage.js
function readStored(key) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function writeStored(key, value) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {}
}
function readJSON(key, fallback = null) {
	try {
		return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
	} catch {
		return fallback;
	}
}
function writeJSON(key, value) {
	writeStored(key, value === null ? null : JSON.stringify(value));
}
//#endregion
//#region web/src/bees.js
var BEES = [
	[
		1,
		"Wings show the machine",
		"Body colour and pattern show the harness. Wing colour shows the machine."
	],
	[
		2,
		"Only the odd one out",
		"The sign shows the harness. Only remote bees have coloured wings."
	],
	[
		4,
		"The sign can fly",
		"The sign shows the harness. A coloured dot marks a remote machine."
	],
	[
		8,
		"New colours, open wings",
		"Brighter colours and patterns show the harness. Remote bees have coloured heads."
	],
	[
		11,
		"Jerseys",
		"The jersey shows the harness. The wing shape shows the machine."
	],
	[
		12,
		"Enamel pins",
		"The pin shows the harness. The wings show the machine."
	],
	[
		15,
		"Five insects",
		"Each harness has its own insect. A tail tag marks a remote machine."
	],
	[
		16,
		"Pixel bees",
		"Each harness has its own sprite. Remote bees have a bar or blocks below."
	],
	[
		17,
		"Hats",
		"The hat shows the harness. Remote bees have a stripe or spots."
	],
	[
		18,
		"Fluffy",
		"The fur shows the harness. Remote bees wear glasses or a patch."
	],
	[
		20,
		"Flying machines",
		"Each harness has its own aircraft. A flag marks a remote machine."
	]
];
var KEY$2 = "agent-swarm:bee";
function saved() {
	const value = readStored(KEY$2);
	return BEES.find(([n]) => String(n) === value)?.[0] ?? 1;
}
var Choice = X({
	design: 1,
	machines: []
});
var useBees = () => x(Choice);
function BeeProvider({ nodes, children }) {
	const [design, select] = d(saved);
	h(() => {
		const sync = (e) => {
			if (e.key === KEY$2 || e.key === null) select(saved());
		};
		addEventListener("storage", sync);
		return () => removeEventListener("storage", sync);
	}, []);
	const local = nodes?.find((n) => n.local)?.name;
	const machines = (nodes || []).map((n) => n.name).filter(Boolean).sort();
	const value = T(() => ({
		design,
		local,
		machines,
		choose(n) {
			writeStored(KEY$2, String(n));
			select(n);
		}
	}), [
		design,
		local,
		JSON.stringify(machines)
	]);
	return m$1`<${Choice.Provider} value=${value}>${children}</${Choice.Provider}>`;
}
var HARNESSES = Object.freeze({
	claude: {
		key: "claude",
		label: "Claude",
		color: "#d8905f",
		mark: "✳"
	},
	codex: {
		key: "codex",
		label: "Codex",
		color: "#56b4e9",
		mark: "◇"
	},
	pi: {
		key: "pi",
		label: "Pi",
		color: "#3cb44b",
		mark: "π"
	},
	agy: {
		key: "agy",
		label: "Antigravity",
		color: "#a78bfa",
		mark: "▲"
	},
	hermes: {
		key: "hermes",
		label: "Hermes",
		color: "#e5c14f",
		mark: "☿"
	},
	generic: {
		key: "generic",
		label: "Generic",
		color: "#9aa1a8",
		mark: "▪"
	}
});
function harnessStyle(flavor) {
	const key = String(flavor || "generic").toLowerCase();
	return Object.hasOwn(HARNESSES, key) ? HARNESSES[key] : HARNESSES.generic;
}
function harnessChoices(recipients = []) {
	const generic = recipients.some((r) => r.pane_alive && harnessStyle(r.flavor).key === "generic");
	return Object.values(HARNESSES).filter((h) => h.key !== "generic" || generic);
}
var keys = Object.keys(HARNESSES);
var ink = (h, design) => design === 8 && LOUD[h.key] || h.color;
function drawing(design, flavor, node, local, working, error) {
	const h = harnessStyle(flavor);
	const main = node === local;
	const machine = main ? 0 : machineVariant(node);
	const color = ink(h, design);
	if (design <= 8 || h.key === "generic") return classic(design, {
		...h,
		color
	}, machineColor(node), main, working);
	if (design === 11 || design === 12) return (design === 11 ? textile : badge)(keys.indexOf(h.key), color, machine);
	return figures[design]({
		harness: h.key,
		color,
		machine,
		working,
		error: !!error
	});
}
function Bee({ node, flavor, size = "", working = false, error = null, sample }) {
	const { design, local } = useBees();
	const n = sample ?? design;
	return T(() => beeIcon(n, node, local, flavor, working, error, size), [
		n,
		node,
		local,
		flavor,
		working,
		error,
		size
	]);
}
function beeIcon(n, node, local, flavor, working, error, size) {
	const h = harnessStyle(flavor);
	const large = (n === 11 || n === 12) && h.key !== "generic";
	const cy = large ? 24 : n <= 8 || h.key === "generic" ? 23 : 21;
	const cx = large ? 32 : 28;
	const name = h.key === "generic" && flavor ? flavor : h.label;
	const label = `${machineName(node)} machine, ${name} harness${working ? ", working" : ""}${error ? `, error: ${error}` : ""}`;
	const art = { __html: drawing(n, flavor, node, local, working, error) };
	return m$1`<svg class=${`agent-bee ${size}`} data-bee=${n} style=${`--machine:${machineColor(node)}`}
    viewBox=${`0 ${cy - 24} ${cx * 2} 48`} role="img" aria-label=${label}>
    <title>${label}</title>
    ${working && n !== 8 && m$1`<g class="bee-working-halo">
      <circle cx=${cx} cy=${cy} r=${cx - 2} fill="rgba(155,232,121,.14)" stroke="#9be879" stroke-width=${large ? 4 : 2.5} />
    </g>`}
    <g stroke-linejoin="round" stroke-linecap="round" dangerouslySetInnerHTML=${art} />
    ${error && m$1`<g class="bee-error" transform=${`translate(${cx * 2 - 9} ${cy - 13})`}>
      <title>${error}</title>
      <circle r="9" fill="#e5484d" stroke="#16120c" stroke-width="2" />
      <path d="M0 -5v6M0 5v.01" stroke="white" stroke-width="3.2" stroke-linecap="round"/>
    </g>`}
  </svg>`;
}
function HarnessFilter({ recipients, harness, setHarness }) {
	const { design, local } = useBees();
	return m$1`<span class="harness-filter" role="group" aria-label="Filter agents by harness">
    ${harnessChoices(recipients).map((h) => m$1`<button key=${h.key} type="button" class="harness-swatch"
      style=${`--harness:${ink(h, design)}`} aria-pressed=${harness === h.key} aria-label=${`Only ${h.label} agents`}
      title=${harness === h.key ? `Showing only ${h.label} agents. Click to show all.` : `Show only ${h.label} agents`}
      onClick=${() => setHarness(harness === h.key ? null : h.key)}>
      <${Bee} node=${local} flavor=${h.key} />
    </button>`)}
  </span>`;
}
function BeeKey({ recipients }) {
	const { design, machines, local } = useBees();
	return m$1`<div class="bee-key">
    <p>${BEES.find(([n]) => n === design)[2]}</p>
    <div>${harnessChoices(recipients).map((h) => m$1`<span key=${h.key}>
      <${Bee} node=${local} flavor=${h.key} /> ${h.label}</span>`)}</div>
    <div>${machines.map((name) => m$1`<span key=${name}>
      <${Bee} node=${name} flavor="claude" /> ${name}</span>`)}</div>
  </div>`;
}
function BeeSettings() {
	const { design, local, machines, choose } = useBees();
	const remote = machines.find((name) => name !== local);
	const home = local ?? machines[0];
	return m$1`<fieldset class="settings-themes settings-bees">
    <legend>Bees</legend>
    ${BEES.map(([n, name]) => m$1`<label key=${n} class=${design === n ? "on" : ""}>
      <input type="radio" name="bee" value=${n} checked=${design === n} onChange=${() => choose(n)} />
      <span class="bee-sample" aria-hidden="true">
        <${Bee} sample=${n} node=${home} flavor="claude" />
        <${Bee} sample=${n} node=${home} flavor="codex" working />
        <${Bee} sample=${n} node=${remote ?? home} flavor="agy" />
      </span>
      <span>${n} · ${name}</span>
    </label>`)}
    <${BeeKey} />
  </fieldset>`;
}
//#endregion
//#region web/src/agent-route.js
var AGENT_ROUTE = "#/agent/";
function agentHash(user, messageId = null) {
	const base = `${AGENT_ROUTE}${encodeURIComponent(user)}`;
	return messageId ? `${base}?m=${messageId}` : base;
}
function messageParam(query) {
	const value = new URLSearchParams(query).get("m");
	return value && /^\d+$/.test(value) && Number(value) > 0 ? Number(value) : null;
}
function showAgentMessage(user, messageId) {
	history.replaceState(history.state, "", agentHash(user, messageId));
	const event = typeof HashChangeEvent === "function" ? new HashChangeEvent("hashchange") : new Event("hashchange");
	dispatchEvent(event);
}
function parseAgentRoute(hash = "") {
	if (!hash.startsWith("#/agent/")) return null;
	const rest = hash.slice(8);
	const cut = rest.indexOf("?");
	const raw = cut < 0 ? rest : rest.slice(0, cut);
	let user = raw;
	try {
		user = decodeURIComponent(raw);
	} catch {}
	if (!user) return null;
	return {
		user,
		messageId: cut < 0 ? null : messageParam(rest.slice(cut + 1))
	};
}
//#endregion
//#region web/src/shared.js
var POLL_MS$1 = 2e3;
var PEEK_MS = 2e3;
var isServiceSender = (handle) => handle.startsWith("svc:");
var IS_MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "");
var platformModifier = (e) => IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
function stopAgentPrompt(agent) {
	return `Stop ${agent.user_id} on ${machineName(agent.node)}? This kills its tmux pane and ends its session. Messages and tasks are kept. "resume agent" on its page brings it back.`;
}
function goBackPrompt({ user_id, flavor, switched_from, since_switch: count }) {
	return `Go back to ${switched_from} for ${user_id}? Its session from before the switch does not have what ${flavor} received and did since: ${count} message${count === 1 ? "" : "s"}. They stay in the history here.`;
}
var agentShown = (r, harness) => harness === null || harnessStyle(r.flavor).key === harness;
var STATE = {
	working: {
		cls: "working",
		word: "working",
		color: "var(--state-working)"
	},
	needs_attention: {
		cls: "attention",
		word: "needs attention",
		color: "var(--state-attention)"
	},
	idle: {
		cls: "idle",
		word: "idle",
		color: "var(--state-idle)"
	},
	unknown: {
		cls: "unknown",
		word: "not known",
		color: "var(--state-unknown)"
	},
	stopped: {
		cls: "stopped",
		word: "stopped",
		color: "var(--state-stopped)"
	}
};
function agentStatus(r) {
	if (!r.pane_alive) return "stopped";
	const s = r.activity && r.activity.status;
	if (s && s !== "unknown") return s;
	return "unknown";
}
var ANIMAL_EMOJI = {
	otter: "🦦",
	badger: "🦡",
	panda: "🐼",
	raccoon: "🦝",
	hedgehog: "🦔",
	viper: "🐍",
	gecko: "🦎",
	newt: "🦎",
	salamander: "🦎",
	capybara: "🦫",
	manatee: "🦭",
	lemur: "🐒",
	kestrel: "🦅",
	magpie: "🐦‍⬛",
	ibis: "🦩",
	heron: "🪿",
	puffin: "🐧",
	narwhal: "🐳",
	axolotl: "🐟",
	quokka: "🐨",
	wombat: "🐨",
	dormouse: "🐁",
	shrew: "🐁",
	fennec: "🦊",
	mongoose: "🦦",
	stoat: "🦦",
	marten: "🦦",
	ferret: "🦦",
	ocelot: "🐆",
	pangolin: "🦎",
	tapir: "🐗",
	civet: "🐱"
};
function hue(name) {
	let h = 0;
	for (const c of name) h = (h * 31 + c.codePointAt(0)) % 360;
	return h;
}
function rel(ts, now) {
	const d = Math.max(0, now - ts);
	if (d < 50) return "just now";
	if (d < 3600) return `${Math.round(d / 60)}m ago`;
	if (d < 86400) return `${Math.round(d / 3600)}h ago`;
	return `${Math.round(d / 86400)}d ago`;
}
function stamp(ts, now = Date.now() / 1e3, locale = []) {
	const at = /* @__PURE__ */ new Date(ts * 1e3);
	const today = /* @__PURE__ */ new Date(now * 1e3);
	const time = {
		hour: "2-digit",
		minute: "2-digit"
	};
	const full = at.toLocaleString(locale, {
		year: "numeric",
		month: "short",
		day: "numeric",
		...time
	});
	if (at.toDateString() === today.toDateString()) return {
		short: at.toLocaleTimeString(locale, time),
		full
	};
	const day = at.getFullYear() === today.getFullYear() ? {
		month: "short",
		day: "numeric"
	} : {
		year: "numeric",
		month: "short",
		day: "numeric"
	};
	return {
		short: at.toLocaleString(locale, {
			...day,
			...time
		}),
		full
	};
}
function mergeLines(...lists) {
	const seen = /* @__PURE__ */ new Set();
	return lists.flat().filter((s) => {
		const key = `${s.ts} ${s.source} ${s.text}`;
		return !seen.has(key) && seen.add(key);
	}).sort((a, b) => b.ts - a.ts);
}
var SUMMARY_SOURCE = {
	owner: "noted by you",
	agent: "said by the agent",
	title: "from its pane title"
};
var plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function pairKey(a, b) {
	return [a, b].sort().join(" ");
}
var disp = (u) => u === "owner" ? m$1`<span class="owner-name">owner</span>` : u;
var focusHash = (u) => agentHash(u);
function Avatar({ name, size }) {
	const base = name.replace(/-\d+$/, "");
	const emoji = ANIMAL_EMOJI[base];
	return m$1`<div class=${`hex ${size || ""}`} style=${`--hue: hsl(${hue(name)} 42% 58%)`}>
    ${emoji || m$1`<span class="mono2">${base.slice(0, 2)}</span>`}
  </div>`;
}
function MachineBadge({ node }) {
	return m$1`<span class="machine-badge" style=${`--machine:${machineColor(node)}`} title=${`Machine: ${machineName(node)}`}><span class="machine-mark" aria-hidden="true"></span>${machineName(node)}</span>`;
}
function ErrorMark({ error }) {
	return error ? m$1`<span class="agent-error-mark" title=${error} aria-label=${`error: ${error}`}>!</span>` : null;
}
function retiredLabel(agent) {
	const date = (/* @__PURE__ */ new Date(agent.retired_at * 1e3)).toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		timeZone: "UTC"
	});
	return `${agent.original_id} (retired ${date})`;
}
var VOICE_CONTEXT = "walkie-talkie: the owner is listening, so start with 1-3 short spoken sentences and put details after them";
var contextLabel = (context) => context === "walkie-talkie: the owner is listening, so start with 1-3 short spoken sentences and put details after them" ? context.split(":")[0] : context;
function newClientId() {
	return Array.from(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
//#endregion
//#region web/src/shortcuts.js
var SHORTCUTS = [
	{
		title: "Go to",
		rows: [
			{
				id: "agents",
				keys: ["Mod+K"],
				text: "Find an agent"
			},
			{
				id: "teams",
				keys: ["Mod+Shift+K"],
				text: "Find a team"
			},
			{
				id: "overview",
				keys: ["Alt+H"],
				text: "Overview"
			},
			{
				id: "place",
				keys: ["Mod+1", "Mod+9"],
				range: true,
				text: "The view at that place in the header",
				note: `hold ${IS_MAC ? "⌘" : "Ctrl"} to see the numbers`
			},
			{
				id: "views",
				keys: ["Mod+Shift+[", "Mod+Shift+]"],
				text: "Previous or next view",
				note: "a browser may keep these for its tabs"
			},
			{
				id: "supervisor",
				keys: ["Mod+Shift+S"],
				text: "The supervisor's terminal"
			},
			{
				id: "sidebar",
				keys: ["Mod+B"],
				text: "Show or hide the sidebar"
			},
			{
				id: "history",
				keys: ["/"],
				text: "Search",
				note: "in the task history"
			},
			{
				id: "help",
				keys: ["Mod+/", "?"],
				either: true,
				text: "This window",
				note: "? only outside a text field"
			}
		]
	},
	{
		title: "Voice",
		rows: [{
			id: "dictate",
			keys: ["Mod+Shift+D"],
			text: "Hold to dictate, let go to stop"
		}]
	},
	{
		title: "Tasks",
		rows: [{
			id: "task",
			keys: ["Alt+T"],
			text: "New task"
		}]
	},
	{
		title: "Agent and chat",
		rows: [
			{
				id: "teammates",
				keys: ["Alt+[", "Alt+]"],
				text: "Previous or next agent of the team"
			},
			{
				id: "focus",
				keys: ["Mod+Shift+L"],
				text: "Conversation in the whole window"
			},
			{
				id: "terminal",
				keys: ["Mod+Shift+Y"],
				text: "Show or hide the terminal"
			},
			{
				id: "search",
				keys: ["Mod+F"],
				text: "Search the conversation"
			},
			{
				id: "older",
				keys: ["Enter"],
				text: "Older match",
				note: "in the search"
			},
			{
				id: "newer",
				keys: ["Shift+Enter"],
				text: "Newer match",
				note: "in the search"
			},
			{
				id: "leave",
				keys: ["Escape"],
				text: "Leave the search, the whole window or the sidebar"
			}
		]
	},
	{
		title: "Writing",
		rows: [
			{
				id: "send",
				keys: ["Enter"],
				text: "Send or save"
			},
			{
				id: "line",
				keys: ["Shift+Enter"],
				text: "New line"
			},
			{
				id: "unreply",
				keys: ["Escape"],
				text: "Cancel the reply"
			}
		]
	}
];
var MAC = {
	Mod: "⌘",
	Shift: "⇧",
	Alt: "⌥",
	Enter: "↩",
	Escape: "esc"
};
var OTHER$1 = {
	Mod: "Ctrl",
	Escape: "Esc"
};
var ARIA = { Mod: IS_MAC ? "Meta" : "Control" };
var named = (key, names) => key.split("+").map((part) => names[part] ?? part);
var rowOf = (id) => SHORTCUTS.flatMap((group) => group.rows).find((row) => row.id === id);
/** One key as the owner reads it: "⌘⇧K" on a Mac, "Ctrl+Shift+K" elsewhere. */
var keyText = (key) => named(key, IS_MAC ? MAC : OTHER$1).join(IS_MAC ? "" : "+");
/** The keys of a shortcut for a tooltip: "Alt+[ / Alt+]". */
var shortcut = (id) => rowOf(id).keys.map(keyText).join(rowOf(id).either ? " or " : " / ");
/** One key for aria-keyshortcuts: "Control+Shift+K". */
var ariaKey = (key) => named(key, ARIA).join("+");
var ariaKeys = (id) => rowOf(id).keys.map(ariaKey).join(" ");
//#endregion
//#region web/src/queen.js
function queenTeam(teams, user) {
	if (!user) return null;
	return (Array.isArray(teams) ? teams : [teams]).find((t) => t && t.queen === user) || null;
}
function isQueen(teams, user) {
	return queenTeam(teams, user) !== null;
}
function queenSuffix(teams, user) {
	return isQueen(teams, user) ? " · ♛ queen" : "";
}
function teamOption(team) {
	return `⬢ ${team.name} · team`;
}
function Crown({ teams, user, word = false, teamName = false }) {
	const team = queenTeam(teams, user);
	if (!team) return null;
	const said = `queen of ${team.name}`;
	const shown = teamName ? said : word ? "queen" : null;
	return m$1`<span class="crown" title=${said}><span aria-hidden="true">♛</span>${shown && m$1`<span class="crown-word" aria-hidden="true">${shown}</span>`}<span class="sr-only">${said}</span></span>`;
}
//#endregion
//#region web/src/highlight.js
var searchWords = (query) => query.toLowerCase().split(/\s+/).filter(Boolean);
var escapeRe$1 = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var wordsRe = (words) => words.length ? new RegExp(`(${words.map(escapeRe$1).join("|")})`, "gi") : null;
function hl(text, re) {
	if (!re || !text) return text;
	return text.split(re).map((part, i) => i % 2 ? m$1`<mark>${part}</mark>` : part);
}
//#endregion
//#region web/src/quick-switch.js
var OPENED_KEY = "agent-swarm:agent-opened";
var OPENED_LIMIT = 200;
function readOpened$1() {
	const saved = readJSON(OPENED_KEY, {});
	return typeof saved === "object" ? saved : {};
}
function noteOpened(user) {
	const opened = {
		...readOpened$1(),
		[user]: Date.now()
	};
	const kept = Object.entries(opened).sort((a, b) => b[1] - a[1]).slice(0, OPENED_LIMIT);
	writeJSON(OPENED_KEY, Object.fromEntries(kept));
}
function switchOptions(state, mode, query, opened = {}) {
	if (!state) return [];
	const teams = state.teams || [];
	const agents = state.recipients;
	let options;
	if (mode === "teams") options = teams.map((team) => {
		const members = agents.filter((a) => a.team_id === team.id).sort((a, b) => Number(b.pane_alive) - Number(a.pane_alive) || Number(b.user_id === team.queen) - Number(a.user_id === team.queen) || a.user_id.localeCompare(b.user_id));
		const target = members[0];
		return {
			id: `team-${team.id}`,
			name: team.name,
			target,
			detail: target ? `${members.filter((a) => a.pane_alive).length} live · opens ${target.user_id}${queenSuffix(teams, target.user_id)}${target.pane_alive ? "" : " (offline)"}` : "No registered agents",
			search: [team.name, ...members.map((a) => a.user_id)].join(" ")
		};
	});
	else options = agents.map((a) => {
		const team = teams.find((t) => t.id === a.team_id)?.name || "no team";
		const summary = agentPreview(a);
		return {
			id: `agent-${a.user_id}`,
			name: a.user_id,
			target: a,
			summary,
			detail: `${team} · ${a.node || "unknown machine"} · ${a.pane_alive ? STATE[agentStatus(a)].word : "offline"}`,
			search: [
				a.user_id,
				team,
				a.node,
				a.flavor,
				a.model,
				summary
			].filter(Boolean).join(" ")
		};
	});
	const words = searchWords(query);
	return options.filter((o) => words.every((w) => o.search.toLowerCase().includes(w))).sort((a, b) => Number(!a.target) - Number(!b.target) || (mode === "agents" ? (opened[b.name] || 0) - (opened[a.name] || 0) : 0) || Number(!a.target?.pane_alive) - Number(!b.target?.pane_alive) || a.name.localeCompare(b.name));
}
function QuickSwitcher({ state, navigate }) {
	const [mode, setMode] = d(null);
	const [query, setQuery] = d("");
	const [selected, setSelected] = d(null);
	const dialog = A(null), input = A(null), previous = A(null);
	const open = (next) => {
		if (!state) return;
		if (!dialog.current?.open) previous.current = document.activeElement;
		setQuery("");
		setSelected(null);
		setMode(next);
	};
	const close = () => {
		dialog.current?.close();
		setMode(null);
	};
	_(() => {
		const onKey = (e) => {
			if (e.isComposing || e.altKey || !platformModifier(e) || e.code !== "KeyK") return;
			e.preventDefault();
			e.stopImmediatePropagation();
			if (!e.repeat) open(e.shiftKey ? "teams" : "agents");
		};
		addEventListener("keydown", onKey, true);
		return () => removeEventListener("keydown", onKey, true);
	});
	_(() => {
		if (mode) {
			if (!dialog.current.open) dialog.current.showModal();
			input.current?.focus();
		}
	}, [mode]);
	const options = switchOptions(state, mode, query, T(() => mode ? readOpened$1() : {}, [mode]));
	const enabled = options.filter((o) => o.target);
	const current = enabled.find((o) => o.id === selected) || enabled[0];
	_(() => {
		if (mode && current) document.getElementById(`switch-${current.id}`)?.scrollIntoView({ block: "nearest" });
	}, [mode, current?.id]);
	const choose = (option) => {
		if (!option?.target) return;
		close();
		navigate(option.target.user_id, previous.current);
	};
	const onKey = (e) => {
		e.stopPropagation();
		if (e.isComposing) return;
		if (e.key === "Escape") {
			e.preventDefault();
			close();
		}
		if (["ArrowDown", "ArrowUp"].includes(e.key)) {
			e.preventDefault();
			if (enabled.length) {
				const index = enabled.findIndex((o) => o.id === current?.id);
				setSelected(enabled[(index + (e.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length].id);
			}
		}
		if (e.key === "Enter" && e.target === input.current) {
			e.preventDefault();
			choose(current);
		}
	};
	return m$1`<div class="quick-switch-launchers">
    <button type="button" class="mini" disabled=${!state} onClick=${() => open("teams")} title=${`Switch teams (${shortcut("teams")})`} aria-keyshortcuts=${ariaKeys("teams")}>teams</button>
    <button type="button" class="mini" disabled=${!state} onClick=${() => open("agents")} title=${`Switch agents (${shortcut("agents")})`} aria-keyshortcuts=${ariaKeys("agents")}>agents</button>
    <dialog class="quick-switch" ref=${dialog} aria-labelledby="switch-title" onKeyDown=${onKey}
      onCancel=${(e) => {
		e.preventDefault();
		close();
	}}>
      <div class="quick-switch-head"><h2 id="switch-title">${mode === "teams" ? "Switch team" : "Switch agent"}</h2>
        <button type="button" class="mini" onClick=${close}>close</button></div>
      <input ref=${input} type="search" aria-label=${mode === "teams" ? "Find team" : "Find agent"}
        role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="switch-results"
        aria-activedescendant=${current ? `switch-${current.id}` : void 0}
        placeholder=${mode === "teams" ? "Search teams…" : "Search name, team, machine, harness, note, or status…"}
        value=${query} onInput=${(e) => {
		setQuery(e.target.value);
		setSelected(null);
	}} />
      <div id="switch-results" role="listbox" aria-label="Matches" class="quick-switch-results">
        ${options.map((o) => m$1`<div key=${o.id} id=${`switch-${o.id}`} role="option" aria-selected=${current?.id === o.id}
          aria-disabled=${!o.target} class=${`quick-switch-option ${current?.id === o.id ? "selected" : ""}`}
          onClick=${() => choose(o)}>
          ${o.target && m$1`<${Bee} node=${o.target.node} flavor=${o.target.flavor} error=${o.target.activity?.error} size="small" working=${o.target.activity?.status === "working"} />`}
          <span><b>${o.name}</b>${mode === "agents" && m$1`<${Crown} teams=${state.teams} user=${o.target?.user_id} word=${true} />`}<small>${o.detail}</small>
            ${o.summary && m$1`<small class="quick-switch-summary" title=${o.summary}>${o.summary}</small>`}</span>
        </div>`)}
        ${!options.length && m$1`<p class="empty">No matches.</p>`}
      </div>
      <p class="quick-switch-help">↑ ↓ select · Enter open · Esc close</p>
    </dialog>
  </div>`;
}
//#endregion
//#region web/src/chats.js
function agentThreads(messages, { query = "", members = null, gap = 900, fanout = 120 } = {}) {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	const seen = /* @__PURE__ */ new Set();
	const own = [];
	let selfNotes = 0;
	for (const m of messages) {
		if (seen.has(m.id)) continue;
		seen.add(m.id);
		if (m.sender === "owner" || m.recipient === "owner") continue;
		if (m.sender === m.recipient) {
			selfNotes += 1;
			continue;
		}
		own.push(m);
	}
	own.sort((a, b) => a.ts - b.ts || a.id - b.id);
	const items = [];
	const lastCopy = /* @__PURE__ */ new Map();
	for (const m of own) {
		const key = `${m.sender}\u0000${m.content}`;
		const prev = lastCopy.get(key);
		if (prev && m.ts - prev.m.ts <= fanout && !prev.to.includes(m.recipient)) {
			prev.to.push(m.recipient);
			prev.ids.push(m.id);
			continue;
		}
		const item = {
			m,
			to: [m.recipient],
			ids: [m.id]
		};
		lastCopy.set(key, item);
		items.push(item);
	}
	const open = /* @__PURE__ */ new Map();
	const threads = [];
	for (const item of items) {
		const { m } = item;
		const broadcast = item.to.length > 1;
		const key = broadcast ? `${m.sender}\u0000*` : [m.sender, m.recipient].sort().join("\0");
		let t = open.get(key);
		if (!t || m.ts - t.end > gap) {
			t = {
				key: `${key}\u0000${m.id}`,
				broadcast,
				people: broadcast ? [m.sender] : [m.sender, m.recipient].sort(),
				to: /* @__PURE__ */ new Set(),
				start: m.ts,
				end: m.ts,
				items: [],
				count: 0
			};
			open.set(key, t);
			threads.push(t);
		}
		item.to.forEach((r) => t.to.add(r));
		t.items.push(item);
		t.end = m.ts;
		t.count += item.ids.length;
	}
	const kept = threads.filter((t) => {
		const names = [...t.people, ...t.to];
		if (members && !names.some((n) => members.has(n))) return false;
		if (!words.length) return true;
		const text = `${names.join(" ")} ${t.items.map((i) => `${i.m.context || ""} ${i.m.content || ""}`).join(" ")}`.toLowerCase();
		return words.every((w) => text.includes(w));
	});
	kept.sort((a, b) => b.end - a.end);
	kept.forEach((t) => {
		t.to = [...t.to].sort();
	});
	return {
		threads: kept,
		selfNotes
	};
}
//#endregion
//#region node_modules/mdurl/lib/decode.mjs
var decodeCache = {};
function getDecodeCache(exclude) {
	let cache = decodeCache[exclude];
	if (cache) return cache;
	cache = decodeCache[exclude] = [];
	for (let i = 0; i < 128; i++) {
		const ch = String.fromCharCode(i);
		cache.push(ch);
	}
	for (let i = 0; i < exclude.length; i++) {
		const ch = exclude.charCodeAt(i);
		cache[ch] = "%" + ("0" + ch.toString(16).toUpperCase()).slice(-2);
	}
	return cache;
}
function decode$1(string, exclude) {
	if (typeof exclude !== "string") exclude = decode$1.defaultChars;
	const cache = getDecodeCache(exclude);
	return string.replace(/(%[a-f0-9]{2})+/gi, function(seq) {
		let result = "";
		for (let i = 0, l = seq.length; i < l; i += 3) {
			const b1 = parseInt(seq.slice(i + 1, i + 3), 16);
			if (b1 < 128) {
				result += cache[b1];
				continue;
			}
			if ((b1 & 224) === 192 && i + 3 < l) {
				const b2 = parseInt(seq.slice(i + 4, i + 6), 16);
				if ((b2 & 192) === 128) {
					const chr = b1 << 6 & 1984 | b2 & 63;
					if (chr < 128) result += "��";
					else result += String.fromCharCode(chr);
					i += 3;
					continue;
				}
			}
			if ((b1 & 240) === 224 && i + 6 < l) {
				const b2 = parseInt(seq.slice(i + 4, i + 6), 16);
				const b3 = parseInt(seq.slice(i + 7, i + 9), 16);
				if ((b2 & 192) === 128 && (b3 & 192) === 128) {
					const chr = b1 << 12 & 61440 | b2 << 6 & 4032 | b3 & 63;
					if (chr < 2048 || chr >= 55296 && chr <= 57343) result += "���";
					else result += String.fromCharCode(chr);
					i += 6;
					continue;
				}
			}
			if ((b1 & 248) === 240 && i + 9 < l) {
				const b2 = parseInt(seq.slice(i + 4, i + 6), 16);
				const b3 = parseInt(seq.slice(i + 7, i + 9), 16);
				const b4 = parseInt(seq.slice(i + 10, i + 12), 16);
				if ((b2 & 192) === 128 && (b3 & 192) === 128 && (b4 & 192) === 128) {
					let chr = b1 << 18 & 1835008 | b2 << 12 & 258048 | b3 << 6 & 4032 | b4 & 63;
					if (chr < 65536 || chr > 1114111) result += "����";
					else {
						chr -= 65536;
						result += String.fromCharCode(55296 + (chr >> 10), 56320 + (chr & 1023));
					}
					i += 9;
					continue;
				}
			}
			result += "�";
		}
		return result;
	});
}
decode$1.defaultChars = ";/?:@&=+$,#";
decode$1.componentChars = "";
//#endregion
//#region node_modules/mdurl/lib/encode.mjs
var encodeCache = {};
function getEncodeCache(exclude) {
	let cache = encodeCache[exclude];
	if (cache) return cache;
	cache = encodeCache[exclude] = [];
	for (let i = 0; i < 128; i++) {
		const ch = String.fromCharCode(i);
		if (/^[0-9a-z]$/i.test(ch)) cache.push(ch);
		else cache.push("%" + ("0" + i.toString(16).toUpperCase()).slice(-2));
	}
	for (let i = 0; i < exclude.length; i++) cache[exclude.charCodeAt(i)] = exclude[i];
	return cache;
}
function encode$1(string, exclude, keepEscaped) {
	if (typeof exclude !== "string") {
		keepEscaped = exclude;
		exclude = encode$1.defaultChars;
	}
	if (typeof keepEscaped === "undefined") keepEscaped = true;
	const cache = getEncodeCache(exclude);
	let result = "";
	for (let i = 0, l = string.length; i < l; i++) {
		const code = string.charCodeAt(i);
		if (keepEscaped && code === 37 && i + 2 < l) {
			if (/^[0-9a-f]{2}$/i.test(string.slice(i + 1, i + 3))) {
				result += string.slice(i, i + 3);
				i += 2;
				continue;
			}
		}
		if (code < 128) {
			result += cache[code];
			continue;
		}
		if (code >= 55296 && code <= 57343) {
			if (code >= 55296 && code <= 56319 && i + 1 < l) {
				const nextCode = string.charCodeAt(i + 1);
				if (nextCode >= 56320 && nextCode <= 57343) {
					result += encodeURIComponent(string[i] + string[i + 1]);
					i++;
					continue;
				}
			}
			result += "%EF%BF%BD";
			continue;
		}
		result += encodeURIComponent(string[i]);
	}
	return result;
}
encode$1.defaultChars = ";/?:@&=+$,-_.!~*'()#";
encode$1.componentChars = "-_.!~*'()";
//#endregion
//#region node_modules/mdurl/lib/format.mjs
function format(url) {
	let result = "";
	result += url.protocol || "";
	result += url.slashes ? "//" : "";
	result += url.auth ? url.auth + "@" : "";
	if (url.hostname && url.hostname.indexOf(":") !== -1) result += "[" + url.hostname + "]";
	else result += url.hostname || "";
	result += url.port ? ":" + url.port : "";
	result += url.pathname || "";
	result += url.search || "";
	result += url.hash || "";
	return result;
}
//#endregion
//#region node_modules/mdurl/lib/parse.mjs
function Url() {
	this.protocol = null;
	this.slashes = null;
	this.auth = null;
	this.port = null;
	this.hostname = null;
	this.hash = null;
	this.search = null;
	this.pathname = null;
}
var protocolPattern = /^([a-z0-9.+-]+:)/i;
var portPattern = /:[0-9]*$/;
var simplePathPattern = /^(\/\/?(?!\/)[^\?\s]*)(\?[^\s]*)?$/;
var unwise = [
	"{",
	"}",
	"|",
	"\\",
	"^",
	"`"
].concat([
	"<",
	">",
	"\"",
	"`",
	" ",
	"\r",
	"\n",
	"	"
]);
var autoEscape = ["'"].concat(unwise);
var nonHostChars = [
	"%",
	"/",
	"?",
	";",
	"#"
].concat(autoEscape);
var hostEndingChars = [
	"/",
	"?",
	"#"
];
var hostnameMaxLen = 255;
var hostnamePartPattern = /^[+a-z0-9A-Z_-]{0,63}$/;
var hostnamePartStart = /^([+a-z0-9A-Z_-]{0,63})(.*)$/;
var hostlessProtocol = {
	javascript: true,
	"javascript:": true
};
var slashedProtocol = {
	http: true,
	https: true,
	ftp: true,
	gopher: true,
	file: true,
	"http:": true,
	"https:": true,
	"ftp:": true,
	"gopher:": true,
	"file:": true
};
function urlParse(url, slashesDenoteHost) {
	if (url && url instanceof Url) return url;
	const u = new Url();
	u.parse(url, slashesDenoteHost);
	return u;
}
Url.prototype.parse = function(url, slashesDenoteHost) {
	let lowerProto, hec, slashes;
	let rest = url;
	rest = rest.trim();
	if (!slashesDenoteHost && url.split("#").length === 1) {
		const simplePath = simplePathPattern.exec(rest);
		if (simplePath) {
			this.pathname = simplePath[1];
			if (simplePath[2]) this.search = simplePath[2];
			return this;
		}
	}
	let proto = protocolPattern.exec(rest);
	if (proto) {
		proto = proto[0];
		lowerProto = proto.toLowerCase();
		this.protocol = proto;
		rest = rest.substr(proto.length);
	}
	if (slashesDenoteHost || proto || rest.match(/^\/\/[^@\/]+@[^@\/]+/)) {
		slashes = rest.substr(0, 2) === "//";
		if (slashes && !(proto && hostlessProtocol[proto])) {
			rest = rest.substr(2);
			this.slashes = true;
		}
	}
	if (!hostlessProtocol[proto] && (slashes || proto && !slashedProtocol[proto])) {
		let hostEnd = -1;
		for (let i = 0; i < hostEndingChars.length; i++) {
			hec = rest.indexOf(hostEndingChars[i]);
			if (hec !== -1 && (hostEnd === -1 || hec < hostEnd)) hostEnd = hec;
		}
		let auth, atSign;
		if (hostEnd === -1) atSign = rest.lastIndexOf("@");
		else atSign = rest.lastIndexOf("@", hostEnd);
		if (atSign !== -1) {
			auth = rest.slice(0, atSign);
			rest = rest.slice(atSign + 1);
			this.auth = auth;
		}
		hostEnd = -1;
		for (let i = 0; i < nonHostChars.length; i++) {
			hec = rest.indexOf(nonHostChars[i]);
			if (hec !== -1 && (hostEnd === -1 || hec < hostEnd)) hostEnd = hec;
		}
		if (hostEnd === -1) hostEnd = rest.length;
		if (rest[hostEnd - 1] === ":") hostEnd--;
		const host = rest.slice(0, hostEnd);
		rest = rest.slice(hostEnd);
		this.parseHost(host);
		this.hostname = this.hostname || "";
		const ipv6Hostname = this.hostname[0] === "[" && this.hostname[this.hostname.length - 1] === "]";
		if (!ipv6Hostname) {
			const hostparts = this.hostname.split(/\./);
			for (let i = 0, l = hostparts.length; i < l; i++) {
				const part = hostparts[i];
				if (!part) continue;
				if (!part.match(hostnamePartPattern)) {
					let newpart = "";
					for (let j = 0, k = part.length; j < k; j++) if (part.charCodeAt(j) > 127) newpart += "x";
					else newpart += part[j];
					if (!newpart.match(hostnamePartPattern)) {
						const validParts = hostparts.slice(0, i);
						const notHost = hostparts.slice(i + 1);
						const bit = part.match(hostnamePartStart);
						if (bit) {
							validParts.push(bit[1]);
							notHost.unshift(bit[2]);
						}
						if (notHost.length) rest = notHost.join(".") + rest;
						this.hostname = validParts.join(".");
						break;
					}
				}
			}
		}
		if (this.hostname.length > hostnameMaxLen) this.hostname = "";
		if (ipv6Hostname) this.hostname = this.hostname.substr(1, this.hostname.length - 2);
	}
	const hash = rest.indexOf("#");
	if (hash !== -1) {
		this.hash = rest.substr(hash);
		rest = rest.slice(0, hash);
	}
	const qm = rest.indexOf("?");
	if (qm !== -1) {
		this.search = rest.substr(qm);
		rest = rest.slice(0, qm);
	}
	if (rest) this.pathname = rest;
	if (slashedProtocol[lowerProto] && this.hostname && !this.pathname) this.pathname = "";
	return this;
};
Url.prototype.parseHost = function(host) {
	let port = portPattern.exec(host);
	if (port) {
		port = port[0];
		if (port !== ":") this.port = port.substr(1);
		host = host.substr(0, host.length - port.length);
	}
	if (host) this.hostname = host;
};
//#endregion
//#region node_modules/mdurl/index.mjs
var mdurl_exports = /* @__PURE__ */ __exportAll({
	decode: () => decode$1,
	encode: () => encode$1,
	format: () => format,
	parse: () => urlParse
});
//#endregion
//#region node_modules/uc.micro/properties/Any/regex.mjs
var regex_default$5 = /[\0-\uD7FF\uE000-\uFFFF]|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/;
//#endregion
//#region node_modules/uc.micro/categories/Cc/regex.mjs
var regex_default$4 = /[\0-\x1F\x7F-\x9F]/;
//#endregion
//#region node_modules/uc.micro/categories/Cf/regex.mjs
var regex_default$3 = /[\xAD\u0600-\u0605\u061C\u06DD\u070F\u0890\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB]|\uD804[\uDCBD\uDCCD]|\uD80D[\uDC30-\uDC3F]|\uD82F[\uDCA0-\uDCA3]|\uD834[\uDD73-\uDD7A]|\uDB40[\uDC01\uDC20-\uDC7F]/;
//#endregion
//#region node_modules/uc.micro/categories/P/regex.mjs
var regex_default$2 = /[!-#%-\*,-\/:;\?@\[-\]_\{\}\xA1\xA7\xAB\xB6\xB7\xBB\xBF\u037E\u0387\u055A-\u055F\u0589\u058A\u05BE\u05C0\u05C3\u05C6\u05F3\u05F4\u0609\u060A\u060C\u060D\u061B\u061D-\u061F\u066A-\u066D\u06D4\u0700-\u070D\u07F7-\u07F9\u0830-\u083E\u085E\u0964\u0965\u0970\u09FD\u0A76\u0AF0\u0C77\u0C84\u0DF4\u0E4F\u0E5A\u0E5B\u0F04-\u0F12\u0F14\u0F3A-\u0F3D\u0F85\u0FD0-\u0FD4\u0FD9\u0FDA\u104A-\u104F\u10FB\u1360-\u1368\u1400\u166E\u169B\u169C\u16EB-\u16ED\u1735\u1736\u17D4-\u17D6\u17D8-\u17DA\u1800-\u180A\u1944\u1945\u1A1E\u1A1F\u1AA0-\u1AA6\u1AA8-\u1AAD\u1B5A-\u1B60\u1B7D\u1B7E\u1BFC-\u1BFF\u1C3B-\u1C3F\u1C7E\u1C7F\u1CC0-\u1CC7\u1CD3\u2010-\u2027\u2030-\u2043\u2045-\u2051\u2053-\u205E\u207D\u207E\u208D\u208E\u2308-\u230B\u2329\u232A\u2768-\u2775\u27C5\u27C6\u27E6-\u27EF\u2983-\u2998\u29D8-\u29DB\u29FC\u29FD\u2CF9-\u2CFC\u2CFE\u2CFF\u2D70\u2E00-\u2E2E\u2E30-\u2E4F\u2E52-\u2E5D\u3001-\u3003\u3008-\u3011\u3014-\u301F\u3030\u303D\u30A0\u30FB\uA4FE\uA4FF\uA60D-\uA60F\uA673\uA67E\uA6F2-\uA6F7\uA874-\uA877\uA8CE\uA8CF\uA8F8-\uA8FA\uA8FC\uA92E\uA92F\uA95F\uA9C1-\uA9CD\uA9DE\uA9DF\uAA5C-\uAA5F\uAADE\uAADF\uAAF0\uAAF1\uABEB\uFD3E\uFD3F\uFE10-\uFE19\uFE30-\uFE52\uFE54-\uFE61\uFE63\uFE68\uFE6A\uFE6B\uFF01-\uFF03\uFF05-\uFF0A\uFF0C-\uFF0F\uFF1A\uFF1B\uFF1F\uFF20\uFF3B-\uFF3D\uFF3F\uFF5B\uFF5D\uFF5F-\uFF65]|\uD800[\uDD00-\uDD02\uDF9F\uDFD0]|\uD801\uDD6F|\uD802[\uDC57\uDD1F\uDD3F\uDE50-\uDE58\uDE7F\uDEF0-\uDEF6\uDF39-\uDF3F\uDF99-\uDF9C]|\uD803[\uDEAD\uDF55-\uDF59\uDF86-\uDF89]|\uD804[\uDC47-\uDC4D\uDCBB\uDCBC\uDCBE-\uDCC1\uDD40-\uDD43\uDD74\uDD75\uDDC5-\uDDC8\uDDCD\uDDDB\uDDDD-\uDDDF\uDE38-\uDE3D\uDEA9]|\uD805[\uDC4B-\uDC4F\uDC5A\uDC5B\uDC5D\uDCC6\uDDC1-\uDDD7\uDE41-\uDE43\uDE60-\uDE6C\uDEB9\uDF3C-\uDF3E]|\uD806[\uDC3B\uDD44-\uDD46\uDDE2\uDE3F-\uDE46\uDE9A-\uDE9C\uDE9E-\uDEA2\uDF00-\uDF09]|\uD807[\uDC41-\uDC45\uDC70\uDC71\uDEF7\uDEF8\uDF43-\uDF4F\uDFFF]|\uD809[\uDC70-\uDC74]|\uD80B[\uDFF1\uDFF2]|\uD81A[\uDE6E\uDE6F\uDEF5\uDF37-\uDF3B\uDF44]|\uD81B[\uDE97-\uDE9A\uDFE2]|\uD82F\uDC9F|\uD836[\uDE87-\uDE8B]|\uD83A[\uDD5E\uDD5F]/;
//#endregion
//#region node_modules/uc.micro/categories/S/regex.mjs
var regex_default$1 = /[\$\+<->\^`\|~\xA2-\xA6\xA8\xA9\xAC\xAE-\xB1\xB4\xB8\xD7\xF7\u02C2-\u02C5\u02D2-\u02DF\u02E5-\u02EB\u02ED\u02EF-\u02FF\u0375\u0384\u0385\u03F6\u0482\u058D-\u058F\u0606-\u0608\u060B\u060E\u060F\u06DE\u06E9\u06FD\u06FE\u07F6\u07FE\u07FF\u0888\u09F2\u09F3\u09FA\u09FB\u0AF1\u0B70\u0BF3-\u0BFA\u0C7F\u0D4F\u0D79\u0E3F\u0F01-\u0F03\u0F13\u0F15-\u0F17\u0F1A-\u0F1F\u0F34\u0F36\u0F38\u0FBE-\u0FC5\u0FC7-\u0FCC\u0FCE\u0FCF\u0FD5-\u0FD8\u109E\u109F\u1390-\u1399\u166D\u17DB\u1940\u19DE-\u19FF\u1B61-\u1B6A\u1B74-\u1B7C\u1FBD\u1FBF-\u1FC1\u1FCD-\u1FCF\u1FDD-\u1FDF\u1FED-\u1FEF\u1FFD\u1FFE\u2044\u2052\u207A-\u207C\u208A-\u208C\u20A0-\u20C0\u2100\u2101\u2103-\u2106\u2108\u2109\u2114\u2116-\u2118\u211E-\u2123\u2125\u2127\u2129\u212E\u213A\u213B\u2140-\u2144\u214A-\u214D\u214F\u218A\u218B\u2190-\u2307\u230C-\u2328\u232B-\u2426\u2440-\u244A\u249C-\u24E9\u2500-\u2767\u2794-\u27C4\u27C7-\u27E5\u27F0-\u2982\u2999-\u29D7\u29DC-\u29FB\u29FE-\u2B73\u2B76-\u2B95\u2B97-\u2BFF\u2CE5-\u2CEA\u2E50\u2E51\u2E80-\u2E99\u2E9B-\u2EF3\u2F00-\u2FD5\u2FF0-\u2FFF\u3004\u3012\u3013\u3020\u3036\u3037\u303E\u303F\u309B\u309C\u3190\u3191\u3196-\u319F\u31C0-\u31E3\u31EF\u3200-\u321E\u322A-\u3247\u3250\u3260-\u327F\u328A-\u32B0\u32C0-\u33FF\u4DC0-\u4DFF\uA490-\uA4C6\uA700-\uA716\uA720\uA721\uA789\uA78A\uA828-\uA82B\uA836-\uA839\uAA77-\uAA79\uAB5B\uAB6A\uAB6B\uFB29\uFBB2-\uFBC2\uFD40-\uFD4F\uFDCF\uFDFC-\uFDFF\uFE62\uFE64-\uFE66\uFE69\uFF04\uFF0B\uFF1C-\uFF1E\uFF3E\uFF40\uFF5C\uFF5E\uFFE0-\uFFE6\uFFE8-\uFFEE\uFFFC\uFFFD]|\uD800[\uDD37-\uDD3F\uDD79-\uDD89\uDD8C-\uDD8E\uDD90-\uDD9C\uDDA0\uDDD0-\uDDFC]|\uD802[\uDC77\uDC78\uDEC8]|\uD805\uDF3F|\uD807[\uDFD5-\uDFF1]|\uD81A[\uDF3C-\uDF3F\uDF45]|\uD82F\uDC9C|\uD833[\uDF50-\uDFC3]|\uD834[\uDC00-\uDCF5\uDD00-\uDD26\uDD29-\uDD64\uDD6A-\uDD6C\uDD83\uDD84\uDD8C-\uDDA9\uDDAE-\uDDEA\uDE00-\uDE41\uDE45\uDF00-\uDF56]|\uD835[\uDEC1\uDEDB\uDEFB\uDF15\uDF35\uDF4F\uDF6F\uDF89\uDFA9\uDFC3]|\uD836[\uDC00-\uDDFF\uDE37-\uDE3A\uDE6D-\uDE74\uDE76-\uDE83\uDE85\uDE86]|\uD838[\uDD4F\uDEFF]|\uD83B[\uDCAC\uDCB0\uDD2E\uDEF0\uDEF1]|\uD83C[\uDC00-\uDC2B\uDC30-\uDC93\uDCA0-\uDCAE\uDCB1-\uDCBF\uDCC1-\uDCCF\uDCD1-\uDCF5\uDD0D-\uDDAD\uDDE6-\uDE02\uDE10-\uDE3B\uDE40-\uDE48\uDE50\uDE51\uDE60-\uDE65\uDF00-\uDFFF]|\uD83D[\uDC00-\uDED7\uDEDC-\uDEEC\uDEF0-\uDEFC\uDF00-\uDF76\uDF7B-\uDFD9\uDFE0-\uDFEB\uDFF0]|\uD83E[\uDC00-\uDC0B\uDC10-\uDC47\uDC50-\uDC59\uDC60-\uDC87\uDC90-\uDCAD\uDCB0\uDCB1\uDD00-\uDE53\uDE60-\uDE6D\uDE70-\uDE7C\uDE80-\uDE88\uDE90-\uDEBD\uDEBF-\uDEC5\uDECE-\uDEDB\uDEE0-\uDEE8\uDEF0-\uDEF8\uDF00-\uDF92\uDF94-\uDFCA]/;
//#endregion
//#region node_modules/uc.micro/categories/Z/regex.mjs
var regex_default = /[ \xA0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;
//#endregion
//#region node_modules/uc.micro/index.mjs
var uc_micro_exports = /* @__PURE__ */ __exportAll({
	Any: () => regex_default$5,
	Cc: () => regex_default$4,
	Cf: () => regex_default$3,
	P: () => regex_default$2,
	S: () => regex_default$1,
	Z: () => regex_default
});
//#endregion
//#region node_modules/entities/lib/esm/generated/decode-data-html.js
var decode_data_html_default = new Uint16Array("ᵁ<Õıʊҝջאٵ۞ޢߖࠏ੊ઑඡ๭༉༦჊ረዡᐕᒝᓃᓟᔥ\0\0\0\0\0\0ᕫᛍᦍᰒᷝ὾⁠↰⊍⏀⏻⑂⠤⤒ⴈ⹈⿎〖㊺㘹㞬㣾㨨㩱㫠㬮ࠀEMabcfglmnoprstu\\bfms¦³¹ÈÏlig耻Æ䃆P耻&䀦cute耻Á䃁reve;䄂Āiyx}rc耻Â䃂;䐐r;쀀𝔄rave耻À䃀pha;䎑acr;䄀d;橓Āgp¡on;䄄f;쀀𝔸plyFunction;恡ing耻Å䃅Ācs¾Ãr;쀀𝒜ign;扔ilde耻Ã䃃ml耻Ä䃄ЀaceforsuåûþėĜĢħĪĀcrêòkslash;或Ŷöø;櫧ed;挆y;䐑ƀcrtąċĔause;戵noullis;愬a;䎒r;쀀𝔅pf;쀀𝔹eve;䋘còēmpeq;扎܀HOacdefhilorsuōőŖƀƞƢƵƷƺǜȕɳɸɾcy;䐧PY耻©䂩ƀcpyŝŢźute;䄆Ā;iŧŨ拒talDifferentialD;慅leys;愭ȀaeioƉƎƔƘron;䄌dil耻Ç䃇rc;䄈nint;戰ot;䄊ĀdnƧƭilla;䂸terDot;䂷òſi;䎧rcleȀDMPTǇǋǑǖot;抙inus;抖lus;投imes;抗oĀcsǢǸkwiseContourIntegral;戲eCurlyĀDQȃȏoubleQuote;思uote;怙ȀlnpuȞȨɇɕonĀ;eȥȦ户;橴ƀgitȯȶȺruent;扡nt;戯ourIntegral;戮ĀfrɌɎ;愂oduct;成nterClockwiseContourIntegral;戳oss;樯cr;쀀𝒞pĀ;Cʄʅ拓ap;才րDJSZacefiosʠʬʰʴʸˋ˗ˡ˦̳ҍĀ;oŹʥtrahd;椑cy;䐂cy;䐅cy;䐏ƀgrsʿ˄ˇger;怡r;憡hv;櫤Āayː˕ron;䄎;䐔lĀ;t˝˞戇a;䎔r;쀀𝔇Āaf˫̧Ācm˰̢riticalȀADGT̖̜̀̆cute;䂴oŴ̋̍;䋙bleAcute;䋝rave;䁠ilde;䋜ond;拄ferentialD;慆Ѱ̽\0\0\0͔͂\0Ѕf;쀀𝔻ƀ;DE͈͉͍䂨ot;惜qual;扐blèCDLRUVͣͲ΂ϏϢϸontourIntegraìȹoɴ͹\0\0ͻ»͉nArrow;懓Āeo·ΤftƀARTΐΖΡrrow;懐ightArrow;懔eåˊngĀLRΫτeftĀARγιrrow;柸ightArrow;柺ightArrow;柹ightĀATϘϞrrow;懒ee;抨pɁϩ\0\0ϯrrow;懑ownArrow;懕erticalBar;戥ǹABLRTaВЪаўѿͼrrowƀ;BUНОТ憓ar;椓pArrow;懵reve;䌑eft˒к\0ц\0ѐightVector;楐eeVector;楞ectorĀ;Bљњ憽ar;楖ightǔѧ\0ѱeeVector;楟ectorĀ;BѺѻ懁ar;楗eeĀ;A҆҇护rrow;憧ĀctҒҗr;쀀𝒟rok;䄐ࠀNTacdfglmopqstuxҽӀӄӋӞӢӧӮӵԡԯԶՒ՝ՠեG;䅊H耻Ð䃐cute耻É䃉ƀaiyӒӗӜron;䄚rc耻Ê䃊;䐭ot;䄖r;쀀𝔈rave耻È䃈ement;戈ĀapӺӾcr;䄒tyɓԆ\0\0ԒmallSquare;旻erySmallSquare;斫ĀgpԦԪon;䄘f;쀀𝔼silon;䎕uĀaiԼՉlĀ;TՂՃ橵ilde;扂librium;懌Āci՗՚r;愰m;橳a;䎗ml耻Ë䃋Āipժկsts;戃onentialE;慇ʀcfiosօֈ֍ֲ׌y;䐤r;쀀𝔉lledɓ֗\0\0֣mallSquare;旼erySmallSquare;斪Ͱֺ\0ֿ\0\0ׄf;쀀𝔽All;戀riertrf;愱cò׋؀JTabcdfgorstר׬ׯ׺؀ؒؖ؛؝أ٬ٲcy;䐃耻>䀾mmaĀ;d׷׸䎓;䏜reve;䄞ƀeiy؇،ؐdil;䄢rc;䄜;䐓ot;䄠r;쀀𝔊;拙pf;쀀𝔾eater̀EFGLSTصلَٖٛ٦qualĀ;Lؾؿ扥ess;招ullEqual;执reater;檢ess;扷lantEqual;橾ilde;扳cr;쀀𝒢;扫ЀAacfiosuڅڋږڛڞڪھۊRDcy;䐪Āctڐڔek;䋇;䁞irc;䄤r;愌lbertSpace;愋ǰگ\0ڲf;愍izontalLine;攀Āctۃۅòکrok;䄦mpńېۘownHumðįqual;扏܀EJOacdfgmnostuۺ۾܃܇܎ܚܞܡܨ݄ݸދޏޕcy;䐕lig;䄲cy;䐁cute耻Í䃍Āiyܓܘrc耻Î䃎;䐘ot;䄰r;愑rave耻Ì䃌ƀ;apܠܯܿĀcgܴܷr;䄪inaryI;慈lieóϝǴ݉\0ݢĀ;eݍݎ戬Āgrݓݘral;戫section;拂isibleĀCTݬݲomma;恣imes;恢ƀgptݿރވon;䄮f;쀀𝕀a;䎙cr;愐ilde;䄨ǫޚ\0ޞcy;䐆l耻Ï䃏ʀcfosuެ޷޼߂ߐĀiyޱ޵rc;䄴;䐙r;쀀𝔍pf;쀀𝕁ǣ߇\0ߌr;쀀𝒥rcy;䐈kcy;䐄΀HJacfosߤߨ߽߬߱ࠂࠈcy;䐥cy;䐌ppa;䎚Āey߶߻dil;䄶;䐚r;쀀𝔎pf;쀀𝕂cr;쀀𝒦րJTaceflmostࠥࠩࠬࡐࡣ঳সে্਷ੇcy;䐉耻<䀼ʀcmnpr࠷࠼ࡁࡄࡍute;䄹bda;䎛g;柪lacetrf;愒r;憞ƀaeyࡗ࡜ࡡron;䄽dil;䄻;䐛Āfsࡨ॰tԀACDFRTUVarࡾࢩࢱࣦ࣠ࣼयज़ΐ४Ānrࢃ࢏gleBracket;柨rowƀ;BR࢙࢚࢞憐ar;懤ightArrow;懆eiling;挈oǵࢷ\0ࣃbleBracket;柦nǔࣈ\0࣒eeVector;楡ectorĀ;Bࣛࣜ懃ar;楙loor;挊ightĀAV࣯ࣵrrow;憔ector;楎Āerँगeƀ;AVउऊऐ抣rrow;憤ector;楚iangleƀ;BEतथऩ抲ar;槏qual;抴pƀDTVषूौownVector;楑eeVector;楠ectorĀ;Bॖॗ憿ar;楘ectorĀ;B॥०憼ar;楒ightáΜs̀EFGLSTॾঋকঝঢভqualGreater;拚ullEqual;扦reater;扶ess;檡lantEqual;橽ilde;扲r;쀀𝔏Ā;eঽা拘ftarrow;懚idot;䄿ƀnpw৔ਖਛgȀLRlr৞৷ਂਐeftĀAR০৬rrow;柵ightArrow;柷ightArrow;柶eftĀarγਊightáοightáϊf;쀀𝕃erĀLRਢਬeftArrow;憙ightArrow;憘ƀchtਾੀੂòࡌ;憰rok;䅁;扪Ѐacefiosuਗ਼੝੠੷੼અઋ઎p;椅y;䐜Ādl੥੯iumSpace;恟lintrf;愳r;쀀𝔐nusPlus;戓pf;쀀𝕄cò੶;䎜ҀJacefostuણધભીଔଙඑ඗ඞcy;䐊cute;䅃ƀaey઴હાron;䅇dil;䅅;䐝ƀgswે૰଎ativeƀMTV૓૟૨ediumSpace;怋hiĀcn૦૘ë૙eryThiî૙tedĀGL૸ଆreaterGreateòٳessLesóੈLine;䀊r;쀀𝔑ȀBnptଢନଷ଺reak;恠BreakingSpace;䂠f;愕ڀ;CDEGHLNPRSTV୕ୖ୪୼஡௫ఄ౞಄ದ೘ൡඅ櫬Āou୛୤ngruent;扢pCap;扭oubleVerticalBar;戦ƀlqxஃஊ஛ement;戉ualĀ;Tஒஓ扠ilde;쀀≂̸ists;戄reater΀;EFGLSTஶஷ஽௉௓௘௥扯qual;扱ullEqual;쀀≧̸reater;쀀≫̸ess;批lantEqual;쀀⩾̸ilde;扵umpń௲௽ownHump;쀀≎̸qual;쀀≏̸eĀfsఊధtTriangleƀ;BEచఛడ拪ar;쀀⧏̸qual;括s̀;EGLSTవశ఼ౄోౘ扮qual;扰reater;扸ess;쀀≪̸lantEqual;쀀⩽̸ilde;扴estedĀGL౨౹reaterGreater;쀀⪢̸essLess;쀀⪡̸recedesƀ;ESಒಓಛ技qual;쀀⪯̸lantEqual;拠ĀeiಫಹverseElement;戌ghtTriangleƀ;BEೋೌ೒拫ar;쀀⧐̸qual;拭ĀquೝഌuareSuĀbp೨೹setĀ;E೰ೳ쀀⊏̸qual;拢ersetĀ;Eഃആ쀀⊐̸qual;拣ƀbcpഓതൎsetĀ;Eഛഞ쀀⊂⃒qual;抈ceedsȀ;ESTലള഻െ抁qual;쀀⪰̸lantEqual;拡ilde;쀀≿̸ersetĀ;E൘൛쀀⊃⃒qual;抉ildeȀ;EFT൮൯൵ൿ扁qual;扄ullEqual;扇ilde;扉erticalBar;戤cr;쀀𝒩ilde耻Ñ䃑;䎝܀Eacdfgmoprstuvලෂ෉෕ෛ෠෧෼ขภยา฿ไlig;䅒cute耻Ó䃓Āiy෎ීrc耻Ô䃔;䐞blac;䅐r;쀀𝔒rave耻Ò䃒ƀaei෮ෲ෶cr;䅌ga;䎩cron;䎟pf;쀀𝕆enCurlyĀDQฎบoubleQuote;怜uote;怘;橔Āclวฬr;쀀𝒪ash耻Ø䃘iŬื฼de耻Õ䃕es;樷ml耻Ö䃖erĀBP๋๠Āar๐๓r;怾acĀek๚๜;揞et;掴arenthesis;揜Ҁacfhilors๿ງຊຏຒດຝະ໼rtialD;戂y;䐟r;쀀𝔓i;䎦;䎠usMinus;䂱Āipຢອncareplanåڝf;愙Ȁ;eio຺ູ໠໤檻cedesȀ;EST່້໏໚扺qual;檯lantEqual;扼ilde;找me;怳Ādp໩໮uct;戏ortionĀ;aȥ໹l;戝Āci༁༆r;쀀𝒫;䎨ȀUfos༑༖༛༟OT耻\"䀢r;쀀𝔔pf;愚cr;쀀𝒬؀BEacefhiorsu༾གྷཇའཱིྦྷྪྭ႖ႩႴႾarr;椐G耻®䂮ƀcnrཎནབute;䅔g;柫rĀ;tཛྷཝ憠l;椖ƀaeyཧཬཱron;䅘dil;䅖;䐠Ā;vླྀཹ愜erseĀEUྂྙĀlq྇ྎement;戋uilibrium;懋pEquilibrium;楯r»ཹo;䎡ghtЀACDFTUVa࿁࿫࿳ဢဨၛႇϘĀnr࿆࿒gleBracket;柩rowƀ;BL࿜࿝࿡憒ar;懥eftArrow;懄eiling;按oǵ࿹\0စbleBracket;柧nǔည\0နeeVector;楝ectorĀ;Bဝသ懂ar;楕loor;挋Āerိ၃eƀ;AVဵံြ抢rrow;憦ector;楛iangleƀ;BEၐၑၕ抳ar;槐qual;抵pƀDTVၣၮၸownVector;楏eeVector;楜ectorĀ;Bႂႃ憾ar;楔ectorĀ;B႑႒懀ar;楓Āpuႛ႞f;愝ndImplies;楰ightarrow;懛ĀchႹႼr;愛;憱leDelayed;槴ڀHOacfhimoqstuფჱჷჽᄙᄞᅑᅖᅡᅧᆵᆻᆿĀCcჩხHcy;䐩y;䐨FTcy;䐬cute;䅚ʀ;aeiyᄈᄉᄎᄓᄗ檼ron;䅠dil;䅞rc;䅜;䐡r;쀀𝔖ortȀDLRUᄪᄴᄾᅉownArrow»ОeftArrow»࢚ightArrow»࿝pArrow;憑gma;䎣allCircle;战pf;쀀𝕊ɲᅭ\0\0ᅰt;戚areȀ;ISUᅻᅼᆉᆯ斡ntersection;抓uĀbpᆏᆞsetĀ;Eᆗᆘ抏qual;抑ersetĀ;Eᆨᆩ抐qual;抒nion;抔cr;쀀𝒮ar;拆ȀbcmpᇈᇛሉላĀ;sᇍᇎ拐etĀ;Eᇍᇕqual;抆ĀchᇠህeedsȀ;ESTᇭᇮᇴᇿ扻qual;檰lantEqual;扽ilde;承Tháྌ;我ƀ;esሒሓሣ拑rsetĀ;Eሜም抃qual;抇et»ሓրHRSacfhiorsሾቄ቉ቕ቞ቱቶኟዂወዑORN耻Þ䃞ADE;愢ĀHc቎ቒcy;䐋y;䐦Ābuቚቜ;䀉;䎤ƀaeyብቪቯron;䅤dil;䅢;䐢r;쀀𝔗Āeiቻ኉ǲኀ\0ኇefore;戴a;䎘Ācn኎ኘkSpace;쀀  Space;怉ldeȀ;EFTካኬኲኼ戼qual;扃ullEqual;扅ilde;扈pf;쀀𝕋ipleDot;惛Āctዖዛr;쀀𝒯rok;䅦ૡዷጎጚጦ\0ጬጱ\0\0\0\0\0ጸጽ፷ᎅ\0᏿ᐄᐊᐐĀcrዻጁute耻Ú䃚rĀ;oጇገ憟cir;楉rǣጓ\0጖y;䐎ve;䅬Āiyጞጣrc耻Û䃛;䐣blac;䅰r;쀀𝔘rave耻Ù䃙acr;䅪Ādiፁ፩erĀBPፈ፝Āarፍፐr;䁟acĀekፗፙ;揟et;掵arenthesis;揝onĀ;P፰፱拃lus;抎Āgp፻፿on;䅲f;쀀𝕌ЀADETadps᎕ᎮᎸᏄϨᏒᏗᏳrrowƀ;BDᅐᎠᎤar;椒ownArrow;懅ownArrow;憕quilibrium;楮eeĀ;AᏋᏌ报rrow;憥ownáϳerĀLRᏞᏨeftArrow;憖ightArrow;憗iĀ;lᏹᏺ䏒on;䎥ing;䅮cr;쀀𝒰ilde;䅨ml耻Ü䃜ҀDbcdefosvᐧᐬᐰᐳᐾᒅᒊᒐᒖash;披ar;櫫y;䐒ashĀ;lᐻᐼ抩;櫦Āerᑃᑅ;拁ƀbtyᑌᑐᑺar;怖Ā;iᑏᑕcalȀBLSTᑡᑥᑪᑴar;戣ine;䁼eparator;杘ilde;所ThinSpace;怊r;쀀𝔙pf;쀀𝕍cr;쀀𝒱dash;抪ʀcefosᒧᒬᒱᒶᒼirc;䅴dge;拀r;쀀𝔚pf;쀀𝕎cr;쀀𝒲Ȁfiosᓋᓐᓒᓘr;쀀𝔛;䎞pf;쀀𝕏cr;쀀𝒳ҀAIUacfosuᓱᓵᓹᓽᔄᔏᔔᔚᔠcy;䐯cy;䐇cy;䐮cute耻Ý䃝Āiyᔉᔍrc;䅶;䐫r;쀀𝔜pf;쀀𝕐cr;쀀𝒴ml;䅸ЀHacdefosᔵᔹᔿᕋᕏᕝᕠᕤcy;䐖cute;䅹Āayᕄᕉron;䅽;䐗ot;䅻ǲᕔ\0ᕛoWidtè૙a;䎖r;愨pf;愤cr;쀀𝒵௡ᖃᖊᖐ\0ᖰᖶᖿ\0\0\0\0ᗆᗛᗫᙟ᙭\0ᚕ᚛ᚲᚹ\0ᚾcute耻á䃡reve;䄃̀;Ediuyᖜᖝᖡᖣᖨᖭ戾;쀀∾̳;房rc耻â䃢te肻´̆;䐰lig耻æ䃦Ā;r²ᖺ;쀀𝔞rave耻à䃠ĀepᗊᗖĀfpᗏᗔsym;愵èᗓha;䎱ĀapᗟcĀclᗤᗧr;䄁g;樿ɤᗰ\0\0ᘊʀ;adsvᗺᗻᗿᘁᘇ戧nd;橕;橜lope;橘;橚΀;elmrszᘘᘙᘛᘞᘿᙏᙙ戠;榤e»ᘙsdĀ;aᘥᘦ戡ѡᘰᘲᘴᘶᘸᘺᘼᘾ;榨;榩;榪;榫;榬;榭;榮;榯tĀ;vᙅᙆ戟bĀ;dᙌᙍ抾;榝Āptᙔᙗh;戢»¹arr;捼Āgpᙣᙧon;䄅f;쀀𝕒΀;Eaeiop዁ᙻᙽᚂᚄᚇᚊ;橰cir;橯;扊d;手s;䀧roxĀ;e዁ᚒñᚃing耻å䃥ƀctyᚡᚦᚨr;쀀𝒶;䀪mpĀ;e዁ᚯñʈilde耻ã䃣ml耻ä䃤Āciᛂᛈoninôɲnt;樑ࠀNabcdefiklnoprsu᛭ᛱᜰ᜼ᝃᝈ᝸᝽០៦ᠹᡐᜍ᤽᥈ᥰot;櫭Ācrᛶ᜞kȀcepsᜀᜅᜍᜓong;扌psilon;䏶rime;怵imĀ;e᜚᜛戽q;拍Ŷᜢᜦee;抽edĀ;gᜬᜭ挅e»ᜭrkĀ;t፜᜷brk;掶Āoyᜁᝁ;䐱quo;怞ʀcmprtᝓ᝛ᝡᝤᝨausĀ;eĊĉptyv;榰séᜌnoõēƀahwᝯ᝱ᝳ;䎲;愶een;扬r;쀀𝔟g΀costuvwឍឝឳេ៕៛៞ƀaiuបពរðݠrc;旯p»፱ƀdptឤឨឭot;樀lus;樁imes;樂ɱឹ\0\0ើcup;樆ar;昅riangleĀdu៍្own;施p;斳plus;樄eåᑄåᒭarow;植ƀako៭ᠦᠵĀcn៲ᠣkƀlst៺֫᠂ozenge;槫riangleȀ;dlr᠒᠓᠘᠝斴own;斾eft;旂ight;斸k;搣Ʊᠫ\0ᠳƲᠯ\0ᠱ;斒;斑4;斓ck;斈ĀeoᠾᡍĀ;qᡃᡆ쀀=⃥uiv;쀀≡⃥t;挐Ȁptwxᡙᡞᡧᡬf;쀀𝕓Ā;tᏋᡣom»Ꮜtie;拈؀DHUVbdhmptuvᢅᢖᢪᢻᣗᣛᣬ᣿ᤅᤊᤐᤡȀLRlrᢎᢐᢒᢔ;敗;敔;敖;敓ʀ;DUduᢡᢢᢤᢦᢨ敐;敦;敩;敤;敧ȀLRlrᢳᢵᢷᢹ;敝;敚;敜;教΀;HLRhlrᣊᣋᣍᣏᣑᣓᣕ救;敬;散;敠;敫;敢;敟ox;槉ȀLRlrᣤᣦᣨᣪ;敕;敒;攐;攌ʀ;DUduڽ᣷᣹᣻᣽;敥;敨;攬;攴inus;抟lus;択imes;抠ȀLRlrᤙᤛᤝ᤟;敛;敘;攘;攔΀;HLRhlrᤰᤱᤳᤵᤷ᤻᤹攂;敪;敡;敞;攼;攤;攜Āevģ᥂bar耻¦䂦Ȁceioᥑᥖᥚᥠr;쀀𝒷mi;恏mĀ;e᜚᜜lƀ;bhᥨᥩᥫ䁜;槅sub;柈Ŭᥴ᥾lĀ;e᥹᥺怢t»᥺pƀ;Eeįᦅᦇ;檮Ā;qۜۛೡᦧ\0᧨ᨑᨕᨲ\0ᨷᩐ\0\0᪴\0\0᫁\0\0ᬡᬮ᭍᭒\0᯽\0ᰌƀcpr᦭ᦲ᧝ute;䄇̀;abcdsᦿᧀᧄ᧊᧕᧙戩nd;橄rcup;橉Āau᧏᧒p;橋p;橇ot;橀;쀀∩︀Āeo᧢᧥t;恁îړȀaeiu᧰᧻ᨁᨅǰ᧵\0᧸s;橍on;䄍dil耻ç䃧rc;䄉psĀ;sᨌᨍ橌m;橐ot;䄋ƀdmnᨛᨠᨦil肻¸ƭptyv;榲t脀¢;eᨭᨮ䂢räƲr;쀀𝔠ƀceiᨽᩀᩍy;䑇ckĀ;mᩇᩈ朓ark»ᩈ;䏇r΀;Ecefms᩟᩠ᩢᩫ᪤᪪᪮旋;槃ƀ;elᩩᩪᩭ䋆q;扗eɡᩴ\0\0᪈rrowĀlr᩼᪁eft;憺ight;憻ʀRSacd᪒᪔᪖᪚᪟»ཇ;擈st;抛irc;抚ash;抝nint;樐id;櫯cir;槂ubsĀ;u᪻᪼晣it»᪼ˬ᫇᫔᫺\0ᬊonĀ;eᫍᫎ䀺Ā;qÇÆɭ᫙\0\0᫢aĀ;t᫞᫟䀬;䁀ƀ;fl᫨᫩᫫戁îᅠeĀmx᫱᫶ent»᫩eóɍǧ᫾\0ᬇĀ;dኻᬂot;橭nôɆƀfryᬐᬔᬗ;쀀𝕔oäɔ脀©;sŕᬝr;愗Āaoᬥᬩrr;憵ss;朗Ācuᬲᬷr;쀀𝒸Ābpᬼ᭄Ā;eᭁᭂ櫏;櫑Ā;eᭉᭊ櫐;櫒dot;拯΀delprvw᭠᭬᭷ᮂᮬᯔ᯹arrĀlr᭨᭪;椸;椵ɰ᭲\0\0᭵r;拞c;拟arrĀ;p᭿ᮀ憶;椽̀;bcdosᮏᮐᮖᮡᮥᮨ截rcap;橈Āauᮛᮞp;橆p;橊ot;抍r;橅;쀀∪︀Ȁalrv᮵ᮿᯞᯣrrĀ;mᮼᮽ憷;椼yƀevwᯇᯔᯘqɰᯎ\0\0ᯒreã᭳uã᭵ee;拎edge;拏en耻¤䂤earrowĀlrᯮ᯳eft»ᮀight»ᮽeäᯝĀciᰁᰇoninôǷnt;戱lcty;挭ঀAHabcdefhijlorstuwz᰸᰻᰿ᱝᱩᱵᲊᲞᲬᲷ᳻᳿ᴍᵻᶑᶫᶻ᷆᷍rò΁ar;楥Ȁglrs᱈ᱍ᱒᱔ger;怠eth;愸òᄳhĀ;vᱚᱛ怐»ऊūᱡᱧarow;椏aã̕Āayᱮᱳron;䄏;䐴ƀ;ao̲ᱼᲄĀgrʿᲁr;懊tseq;橷ƀglmᲑᲔᲘ耻°䂰ta;䎴ptyv;榱ĀirᲣᲨsht;楿;쀀𝔡arĀlrᲳᲵ»ࣜ»သʀaegsv᳂͸᳖᳜᳠mƀ;oș᳊᳔ndĀ;ș᳑uit;晦amma;䏝in;拲ƀ;io᳧᳨᳸䃷de脀÷;o᳧ᳰntimes;拇nø᳷cy;䑒cɯᴆ\0\0ᴊrn;挞op;挍ʀlptuwᴘᴝᴢᵉᵕlar;䀤f;쀀𝕕ʀ;emps̋ᴭᴷᴽᵂqĀ;d͒ᴳot;扑inus;戸lus;戔quare;抡blebarwedgåúnƀadhᄮᵝᵧownarrowóᲃarpoonĀlrᵲᵶefôᲴighôᲶŢᵿᶅkaro÷གɯᶊ\0\0ᶎrn;挟op;挌ƀcotᶘᶣᶦĀryᶝᶡ;쀀𝒹;䑕l;槶rok;䄑Ādrᶰᶴot;拱iĀ;fᶺ᠖斿Āah᷀᷃ròЩaòྦangle;榦Āci᷒ᷕy;䑟grarr;柿ऀDacdefglmnopqrstuxḁḉḙḸոḼṉṡṾấắẽỡἪἷὄ὎὚ĀDoḆᴴoôᲉĀcsḎḔute耻é䃩ter;橮ȀaioyḢḧḱḶron;䄛rĀ;cḭḮ扖耻ê䃪lon;払;䑍ot;䄗ĀDrṁṅot;扒;쀀𝔢ƀ;rsṐṑṗ檚ave耻è䃨Ā;dṜṝ檖ot;檘Ȁ;ilsṪṫṲṴ檙nters;揧;愓Ā;dṹṺ檕ot;檗ƀapsẅẉẗcr;䄓tyƀ;svẒẓẕ戅et»ẓpĀ1;ẝẤĳạả;怄;怅怃ĀgsẪẬ;䅋p;怂ĀgpẴẸon;䄙f;쀀𝕖ƀalsỄỎỒrĀ;sỊị拕l;槣us;橱iƀ;lvỚớở䎵on»ớ;䏵ȀcsuvỪỳἋἣĀioữḱrc»Ḯɩỹ\0\0ỻíՈantĀglἂἆtr»ṝess»Ṻƀaeiἒ἖Ἒls;䀽st;扟vĀ;DȵἠD;橸parsl;槥ĀDaἯἳot;打rr;楱ƀcdiἾὁỸr;愯oô͒ĀahὉὋ;䎷耻ð䃰Āmrὓὗl耻ë䃫o;悬ƀcipὡὤὧl;䀡sôծĀeoὬὴctatioîՙnentialåչৡᾒ\0ᾞ\0ᾡᾧ\0\0ῆῌ\0ΐ\0ῦῪ \0 ⁚llingdotseñṄy;䑄male;晀ƀilrᾭᾳ῁lig;耀ﬃɩᾹ\0\0᾽g;耀ﬀig;耀ﬄ;쀀𝔣lig;耀ﬁlig;쀀fjƀaltῙ῜ῡt;晭ig;耀ﬂns;斱of;䆒ǰ΅\0ῳf;쀀𝕗ĀakֿῷĀ;vῼ´拔;櫙artint;樍Āao‌⁕Ācs‑⁒α‚‰‸⁅⁈\0⁐β•‥‧‪‬\0‮耻½䂽;慓耻¼䂼;慕;慙;慛Ƴ‴\0‶;慔;慖ʴ‾⁁\0\0⁃耻¾䂾;慗;慜5;慘ƶ⁌\0⁎;慚;慝8;慞l;恄wn;挢cr;쀀𝒻ࢀEabcdefgijlnorstv₂₉₟₥₰₴⃰⃵⃺⃿℃ℒℸ̗ℾ⅒↞Ā;lٍ₇;檌ƀcmpₐₕ₝ute;䇵maĀ;dₜ᳚䎳;檆reve;䄟Āiy₪₮rc;䄝;䐳ot;䄡Ȁ;lqsؾق₽⃉ƀ;qsؾٌ⃄lanô٥Ȁ;cdl٥⃒⃥⃕c;檩otĀ;o⃜⃝檀Ā;l⃢⃣檂;檄Ā;e⃪⃭쀀⋛︀s;檔r;쀀𝔤Ā;gٳ؛mel;愷cy;䑓Ȁ;Eajٚℌℎℐ;檒;檥;檤ȀEaesℛℝ℩ℴ;扩pĀ;p℣ℤ檊rox»ℤĀ;q℮ℯ檈Ā;q℮ℛim;拧pf;쀀𝕘Āci⅃ⅆr;愊mƀ;el٫ⅎ⅐;檎;檐茀>;cdlqr׮ⅠⅪⅮⅳⅹĀciⅥⅧ;檧r;橺ot;拗Par;榕uest;橼ʀadelsↄⅪ←ٖ↛ǰ↉\0↎proø₞r;楸qĀlqؿ↖lesó₈ií٫Āen↣↭rtneqq;쀀≩︀Å↪ԀAabcefkosy⇄⇇⇱⇵⇺∘∝∯≨≽ròΠȀilmr⇐⇔⇗⇛rsðᒄf»․ilôکĀdr⇠⇤cy;䑊ƀ;cwࣴ⇫⇯ir;楈;憭ar;意irc;䄥ƀalr∁∎∓rtsĀ;u∉∊晥it»∊lip;怦con;抹r;쀀𝔥sĀew∣∩arow;椥arow;椦ʀamopr∺∾≃≞≣rr;懿tht;戻kĀlr≉≓eftarrow;憩ightarrow;憪f;쀀𝕙bar;怕ƀclt≯≴≸r;쀀𝒽asè⇴rok;䄧Ābp⊂⊇ull;恃hen»ᱛૡ⊣\0⊪\0⊸⋅⋎\0⋕⋳\0\0⋸⌢⍧⍢⍿\0⎆⎪⎴cute耻í䃭ƀ;iyݱ⊰⊵rc耻î䃮;䐸Ācx⊼⊿y;䐵cl耻¡䂡ĀfrΟ⋉;쀀𝔦rave耻ì䃬Ȁ;inoܾ⋝⋩⋮Āin⋢⋦nt;樌t;戭fin;槜ta;愩lig;䄳ƀaop⋾⌚⌝ƀcgt⌅⌈⌗r;䄫ƀelpܟ⌏⌓inåގarôܠh;䄱f;抷ed;䆵ʀ;cfotӴ⌬⌱⌽⍁are;愅inĀ;t⌸⌹戞ie;槝doô⌙ʀ;celpݗ⍌⍐⍛⍡al;抺Āgr⍕⍙eróᕣã⍍arhk;樗rod;樼Ȁcgpt⍯⍲⍶⍻y;䑑on;䄯f;쀀𝕚a;䎹uest耻¿䂿Āci⎊⎏r;쀀𝒾nʀ;EdsvӴ⎛⎝⎡ӳ;拹ot;拵Ā;v⎦⎧拴;拳Ā;iݷ⎮lde;䄩ǫ⎸\0⎼cy;䑖l耻ï䃯̀cfmosu⏌⏗⏜⏡⏧⏵Āiy⏑⏕rc;䄵;䐹r;쀀𝔧ath;䈷pf;쀀𝕛ǣ⏬\0⏱r;쀀𝒿rcy;䑘kcy;䑔Ѐacfghjos␋␖␢␧␭␱␵␻ppaĀ;v␓␔䎺;䏰Āey␛␠dil;䄷;䐺r;쀀𝔨reen;䄸cy;䑅cy;䑜pf;쀀𝕜cr;쀀𝓀஀ABEHabcdefghjlmnoprstuv⑰⒁⒆⒍⒑┎┽╚▀♎♞♥♹♽⚚⚲⛘❝❨➋⟀⠁⠒ƀart⑷⑺⑼rò৆òΕail;椛arr;椎Ā;gঔ⒋;檋ar;楢ॣ⒥\0⒪\0⒱\0\0\0\0\0⒵Ⓔ\0ⓆⓈⓍ\0⓹ute;䄺mptyv;榴raîࡌbda;䎻gƀ;dlࢎⓁⓃ;榑åࢎ;檅uo耻«䂫rЀ;bfhlpst࢙ⓞⓦⓩ⓫⓮⓱⓵Ā;f࢝ⓣs;椟s;椝ë≒p;憫l;椹im;楳l;憢ƀ;ae⓿─┄檫il;椙Ā;s┉┊檭;쀀⪭︀ƀabr┕┙┝rr;椌rk;杲Āak┢┬cĀek┨┪;䁻;䁛Āes┱┳;榋lĀdu┹┻;榏;榍Ȁaeuy╆╋╖╘ron;䄾Ādi═╔il;䄼ìࢰâ┩;䐻Ȁcqrs╣╦╭╽a;椶uoĀ;rนᝆĀdu╲╷har;楧shar;楋h;憲ʀ;fgqs▋▌উ◳◿扤tʀahlrt▘▤▷◂◨rrowĀ;t࢙□aé⓶arpoonĀdu▯▴own»њp»०eftarrows;懇ightƀahs◍◖◞rrowĀ;sࣴࢧarpoonó྘quigarro÷⇰hreetimes;拋ƀ;qs▋ও◺lanôবʀ;cdgsব☊☍☝☨c;檨otĀ;o☔☕橿Ā;r☚☛檁;檃Ā;e☢☥쀀⋚︀s;檓ʀadegs☳☹☽♉♋pproøⓆot;拖qĀgq♃♅ôউgtò⒌ôছiíলƀilr♕࣡♚sht;楼;쀀𝔩Ā;Eজ♣;檑š♩♶rĀdu▲♮Ā;l॥♳;楪lk;斄cy;䑙ʀ;achtੈ⚈⚋⚑⚖rò◁orneòᴈard;楫ri;旺Āio⚟⚤dot;䅀ustĀ;a⚬⚭掰che»⚭ȀEaes⚻⚽⛉⛔;扨pĀ;p⛃⛄檉rox»⛄Ā;q⛎⛏檇Ā;q⛎⚻im;拦Ѐabnoptwz⛩⛴⛷✚✯❁❇❐Ānr⛮⛱g;柬r;懽rëࣁgƀlmr⛿✍✔eftĀar০✇ightá৲apsto;柼ightá৽parrowĀlr✥✩efô⓭ight;憬ƀafl✶✹✽r;榅;쀀𝕝us;樭imes;樴š❋❏st;戗áፎƀ;ef❗❘᠀旊nge»❘arĀ;l❤❥䀨t;榓ʀachmt❳❶❼➅➇ròࢨorneòᶌarĀ;d྘➃;業;怎ri;抿̀achiqt➘➝ੀ➢➮➻quo;怹r;쀀𝓁mƀ;egল➪➬;檍;檏Ābu┪➳oĀ;rฟ➹;怚rok;䅂萀<;cdhilqrࠫ⟒☹⟜⟠⟥⟪⟰Āci⟗⟙;檦r;橹reå◲mes;拉arr;楶uest;橻ĀPi⟵⟹ar;榖ƀ;ef⠀भ᠛旃rĀdu⠇⠍shar;楊har;楦Āen⠗⠡rtneqq;쀀≨︀Å⠞܀Dacdefhilnopsu⡀⡅⢂⢎⢓⢠⢥⢨⣚⣢⣤ઃ⣳⤂Dot;戺Ȁclpr⡎⡒⡣⡽r耻¯䂯Āet⡗⡙;時Ā;e⡞⡟朠se»⡟Ā;sျ⡨toȀ;dluျ⡳⡷⡻owîҌefôएðᏑker;斮Āoy⢇⢌mma;権;䐼ash;怔asuredangle»ᘦr;쀀𝔪o;愧ƀcdn⢯⢴⣉ro耻µ䂵Ȁ;acdᑤ⢽⣀⣄sôᚧir;櫰ot肻·Ƶusƀ;bd⣒ᤃ⣓戒Ā;uᴼ⣘;横ţ⣞⣡p;櫛ò−ðઁĀdp⣩⣮els;抧f;쀀𝕞Āct⣸⣽r;쀀𝓂pos»ᖝƀ;lm⤉⤊⤍䎼timap;抸ఀGLRVabcdefghijlmoprstuvw⥂⥓⥾⦉⦘⧚⧩⨕⨚⩘⩝⪃⪕⪤⪨⬄⬇⭄⭿⮮ⰴⱧⱼ⳩Āgt⥇⥋;쀀⋙̸Ā;v⥐௏쀀≫⃒ƀelt⥚⥲⥶ftĀar⥡⥧rrow;懍ightarrow;懎;쀀⋘̸Ā;v⥻ే쀀≪⃒ightarrow;懏ĀDd⦎⦓ash;抯ash;抮ʀbcnpt⦣⦧⦬⦱⧌la»˞ute;䅄g;쀀∠⃒ʀ;Eiop඄⦼⧀⧅⧈;쀀⩰̸d;쀀≋̸s;䅉roø඄urĀ;a⧓⧔普lĀ;s⧓ସǳ⧟\0⧣p肻\xA0ଷmpĀ;e௹ఀʀaeouy⧴⧾⨃⨐⨓ǰ⧹\0⧻;橃on;䅈dil;䅆ngĀ;dൾ⨊ot;쀀⩭̸p;橂;䐽ash;怓΀;Aadqsxஒ⨩⨭⨻⩁⩅⩐rr;懗rĀhr⨳⨶k;椤Ā;oᏲᏰot;쀀≐̸uiöୣĀei⩊⩎ar;椨í஘istĀ;s஠டr;쀀𝔫ȀEest௅⩦⩹⩼ƀ;qs஼⩭௡ƀ;qs஼௅⩴lanô௢ií௪Ā;rஶ⪁»ஷƀAap⪊⪍⪑rò⥱rr;憮ar;櫲ƀ;svྍ⪜ྌĀ;d⪡⪢拼;拺cy;䑚΀AEadest⪷⪺⪾⫂⫅⫶⫹rò⥦;쀀≦̸rr;憚r;急Ȁ;fqs఻⫎⫣⫯tĀar⫔⫙rro÷⫁ightarro÷⪐ƀ;qs఻⪺⫪lanôౕĀ;sౕ⫴»శiíౝĀ;rవ⫾iĀ;eచథiäඐĀpt⬌⬑f;쀀𝕟膀¬;in⬙⬚⬶䂬nȀ;Edvஉ⬤⬨⬮;쀀⋹̸ot;쀀⋵̸ǡஉ⬳⬵;拷;拶iĀ;vಸ⬼ǡಸ⭁⭃;拾;拽ƀaor⭋⭣⭩rȀ;ast୻⭕⭚⭟lleì୻l;쀀⫽⃥;쀀∂̸lint;樔ƀ;ceಒ⭰⭳uåಥĀ;cಘ⭸Ā;eಒ⭽ñಘȀAait⮈⮋⮝⮧rò⦈rrƀ;cw⮔⮕⮙憛;쀀⤳̸;쀀↝̸ghtarrow»⮕riĀ;eೋೖ΀chimpqu⮽⯍⯙⬄୸⯤⯯Ȁ;cerല⯆ഷ⯉uå൅;쀀𝓃ortɭ⬅\0\0⯖ará⭖mĀ;e൮⯟Ā;q൴൳suĀbp⯫⯭å೸åഋƀbcp⯶ⰑⰙȀ;Ees⯿ⰀഢⰄ抄;쀀⫅̸etĀ;eഛⰋqĀ;qണⰀcĀ;eലⰗñസȀ;EesⰢⰣൟⰧ抅;쀀⫆̸etĀ;e൘ⰮqĀ;qൠⰣȀgilrⰽⰿⱅⱇìௗlde耻ñ䃱çృiangleĀlrⱒⱜeftĀ;eచⱚñదightĀ;eೋⱥñ೗Ā;mⱬⱭ䎽ƀ;esⱴⱵⱹ䀣ro;愖p;怇ҀDHadgilrsⲏⲔⲙⲞⲣⲰⲶⳓⳣash;抭arr;椄p;쀀≍⃒ash;抬ĀetⲨⲬ;쀀≥⃒;쀀>⃒nfin;槞ƀAetⲽⳁⳅrr;椂;쀀≤⃒Ā;rⳊⳍ쀀<⃒ie;쀀⊴⃒ĀAtⳘⳜrr;椃rie;쀀⊵⃒im;쀀∼⃒ƀAan⳰⳴ⴂrr;懖rĀhr⳺⳽k;椣Ā;oᏧᏥear;椧ቓ᪕\0\0\0\0\0\0\0\0\0\0\0\0\0ⴭ\0ⴸⵈⵠⵥ⵲ⶄᬇ\0\0ⶍⶫ\0ⷈⷎ\0ⷜ⸙⸫⸾⹃Ācsⴱ᪗ute耻ó䃳ĀiyⴼⵅrĀ;c᪞ⵂ耻ô䃴;䐾ʀabios᪠ⵒⵗǈⵚlac;䅑v;樸old;榼lig;䅓Ācr⵩⵭ir;榿;쀀𝔬ͯ⵹\0\0⵼\0ⶂn;䋛ave耻ò䃲;槁Ābmⶈ෴ar;榵Ȁacitⶕ⶘ⶥⶨrò᪀Āir⶝ⶠr;榾oss;榻nå๒;槀ƀaeiⶱⶵⶹcr;䅍ga;䏉ƀcdnⷀⷅǍron;䎿;榶pf;쀀𝕠ƀaelⷔ⷗ǒr;榷rp;榹΀;adiosvⷪⷫⷮ⸈⸍⸐⸖戨rò᪆Ȁ;efmⷷⷸ⸂⸅橝rĀ;oⷾⷿ愴f»ⷿ耻ª䂪耻º䂺gof;抶r;橖lope;橗;橛ƀclo⸟⸡⸧ò⸁ash耻ø䃸l;折iŬⸯ⸴de耻õ䃵esĀ;aǛ⸺s;樶ml耻ö䃶bar;挽ૡ⹞\0⹽\0⺀⺝\0⺢⺹\0\0⻋ຜ\0⼓\0\0⼫⾼\0⿈rȀ;astЃ⹧⹲຅脀¶;l⹭⹮䂶leìЃɩ⹸\0\0⹻m;櫳;櫽y;䐿rʀcimpt⺋⺏⺓ᡥ⺗nt;䀥od;䀮il;怰enk;怱r;쀀𝔭ƀimo⺨⺰⺴Ā;v⺭⺮䏆;䏕maô੶ne;明ƀ;tv⺿⻀⻈䏀chfork»´;䏖Āau⻏⻟nĀck⻕⻝kĀ;h⇴⻛;愎ö⇴sҀ;abcdemst⻳⻴ᤈ⻹⻽⼄⼆⼊⼎䀫cir;樣ir;樢Āouᵀ⼂;樥;橲n肻±ຝim;樦wo;樧ƀipu⼙⼠⼥ntint;樕f;쀀𝕡nd耻£䂣Ԁ;Eaceinosu່⼿⽁⽄⽇⾁⾉⾒⽾⾶;檳p;檷uå໙Ā;c໎⽌̀;acens່⽙⽟⽦⽨⽾pproø⽃urlyeñ໙ñ໎ƀaes⽯⽶⽺pprox;檹qq;檵im;拨iíໟmeĀ;s⾈ຮ怲ƀEas⽸⾐⽺ð⽵ƀdfp໬⾙⾯ƀals⾠⾥⾪lar;挮ine;挒urf;挓Ā;t໻⾴ï໻rel;抰Āci⿀⿅r;쀀𝓅;䏈ncsp;怈̀fiopsu⿚⋢⿟⿥⿫⿱r;쀀𝔮pf;쀀𝕢rime;恗cr;쀀𝓆ƀaeo⿸〉〓tĀei⿾々rnionóڰnt;樖stĀ;e【】䀿ñἙô༔઀ABHabcdefhilmnoprstux぀けさすムㄎㄫㅇㅢㅲㆎ㈆㈕㈤㈩㉘㉮㉲㊐㊰㊷ƀartぇおがròႳòϝail;検aròᱥar;楤΀cdenqrtとふへみわゔヌĀeuねぱ;쀀∽̱te;䅕iãᅮmptyv;榳gȀ;del࿑らるろ;榒;榥å࿑uo耻»䂻rր;abcfhlpstw࿜ガクシスゼゾダッデナp;極Ā;f࿠ゴs;椠;椳s;椞ë≝ð✮l;楅im;楴l;憣;憝Āaiパフil;椚oĀ;nホボ戶aló༞ƀabrョリヮrò៥rk;杳ĀakンヽcĀekヹ・;䁽;䁝Āes㄂㄄;榌lĀduㄊㄌ;榎;榐Ȁaeuyㄗㄜㄧㄩron;䅙Ādiㄡㄥil;䅗ì࿲âヺ;䑀Ȁclqsㄴㄷㄽㅄa;椷dhar;楩uoĀ;rȎȍh;憳ƀacgㅎㅟངlȀ;ipsླྀㅘㅛႜnåႻarôྩt;断ƀilrㅩဣㅮsht;楽;쀀𝔯ĀaoㅷㆆrĀduㅽㅿ»ѻĀ;l႑ㆄ;楬Ā;vㆋㆌ䏁;䏱ƀgns㆕ㇹㇼht̀ahlrstㆤㆰ㇂㇘㇤㇮rrowĀ;t࿜ㆭaéトarpoonĀduㆻㆿowîㅾp»႒eftĀah㇊㇐rrowó࿪arpoonóՑightarrows;應quigarro÷ニhreetimes;拌g;䋚ingdotseñἲƀahm㈍㈐㈓rò࿪aòՑ;怏oustĀ;a㈞㈟掱che»㈟mid;櫮Ȁabpt㈲㈽㉀㉒Ānr㈷㈺g;柭r;懾rëဃƀafl㉇㉊㉎r;榆;쀀𝕣us;樮imes;樵Āap㉝㉧rĀ;g㉣㉤䀩t;榔olint;樒arò㇣Ȁachq㉻㊀Ⴜ㊅quo;怺r;쀀𝓇Ābu・㊊oĀ;rȔȓƀhir㊗㊛㊠reåㇸmes;拊iȀ;efl㊪ၙᠡ㊫方tri;槎luhar;楨;愞ൡ㋕㋛㋟㌬㌸㍱\0㍺㎤\0\0㏬㏰\0㐨㑈㑚㒭㒱㓊㓱\0㘖\0\0㘳cute;䅛quï➺Ԁ;Eaceinpsyᇭ㋳㋵㋿㌂㌋㌏㌟㌦㌩;檴ǰ㋺\0㋼;檸on;䅡uåᇾĀ;dᇳ㌇il;䅟rc;䅝ƀEas㌖㌘㌛;檶p;檺im;择olint;樓iíሄ;䑁otƀ;be㌴ᵇ㌵担;橦΀Aacmstx㍆㍊㍗㍛㍞㍣㍭rr;懘rĀhr㍐㍒ë∨Ā;oਸ਼਴t耻§䂧i;䀻war;椩mĀin㍩ðnuóñt;朶rĀ;o㍶⁕쀀𝔰Ȁacoy㎂㎆㎑㎠rp;景Āhy㎋㎏cy;䑉;䑈rtɭ㎙\0\0㎜iäᑤaraì⹯耻­䂭Āgm㎨㎴maƀ;fv㎱㎲㎲䏃;䏂Ѐ;deglnprካ㏅㏉㏎㏖㏞㏡㏦ot;橪Ā;q኱ኰĀ;E㏓㏔檞;檠Ā;E㏛㏜檝;檟e;扆lus;樤arr;楲aròᄽȀaeit㏸㐈㐏㐗Āls㏽㐄lsetmé㍪hp;樳parsl;槤Ādlᑣ㐔e;挣Ā;e㐜㐝檪Ā;s㐢㐣檬;쀀⪬︀ƀflp㐮㐳㑂tcy;䑌Ā;b㐸㐹䀯Ā;a㐾㐿槄r;挿f;쀀𝕤aĀdr㑍ЂesĀ;u㑔㑕晠it»㑕ƀcsu㑠㑹㒟Āau㑥㑯pĀ;sᆈ㑫;쀀⊓︀pĀ;sᆴ㑵;쀀⊔︀uĀbp㑿㒏ƀ;esᆗᆜ㒆etĀ;eᆗ㒍ñᆝƀ;esᆨᆭ㒖etĀ;eᆨ㒝ñᆮƀ;afᅻ㒦ְrť㒫ֱ»ᅼaròᅈȀcemt㒹㒾㓂㓅r;쀀𝓈tmîñiì㐕aræᆾĀar㓎㓕rĀ;f㓔ឿ昆Āan㓚㓭ightĀep㓣㓪psiloîỠhé⺯s»⡒ʀbcmnp㓻㕞ሉ㖋㖎Ҁ;Edemnprs㔎㔏㔑㔕㔞㔣㔬㔱㔶抂;櫅ot;檽Ā;dᇚ㔚ot;櫃ult;櫁ĀEe㔨㔪;櫋;把lus;檿arr;楹ƀeiu㔽㕒㕕tƀ;en㔎㕅㕋qĀ;qᇚ㔏eqĀ;q㔫㔨m;櫇Ābp㕚㕜;櫕;櫓c̀;acensᇭ㕬㕲㕹㕻㌦pproø㋺urlyeñᇾñᇳƀaes㖂㖈㌛pproø㌚qñ㌗g;晪ڀ123;Edehlmnps㖩㖬㖯ሜ㖲㖴㗀㗉㗕㗚㗟㗨㗭耻¹䂹耻²䂲耻³䂳;櫆Āos㖹㖼t;檾ub;櫘Ā;dሢ㗅ot;櫄sĀou㗏㗒l;柉b;櫗arr;楻ult;櫂ĀEe㗤㗦;櫌;抋lus;櫀ƀeiu㗴㘉㘌tƀ;enሜ㗼㘂qĀ;qሢ㖲eqĀ;q㗧㗤m;櫈Ābp㘑㘓;櫔;櫖ƀAan㘜㘠㘭rr;懙rĀhr㘦㘨ë∮Ā;oਫ਩war;椪lig耻ß䃟௡㙑㙝㙠ዎ㙳㙹\0㙾㛂\0\0\0\0\0㛛㜃\0㜉㝬\0\0\0㞇ɲ㙖\0\0㙛get;挖;䏄rë๟ƀaey㙦㙫㙰ron;䅥dil;䅣;䑂lrec;挕r;쀀𝔱Ȁeiko㚆㚝㚵㚼ǲ㚋\0㚑eĀ4fኄኁaƀ;sv㚘㚙㚛䎸ym;䏑Ācn㚢㚲kĀas㚨㚮pproø዁im»ኬsðኞĀas㚺㚮ð዁rn耻þ䃾Ǭ̟㛆⋧es膀×;bd㛏㛐㛘䃗Ā;aᤏ㛕r;樱;樰ƀeps㛡㛣㜀á⩍Ȁ;bcf҆㛬㛰㛴ot;挶ir;櫱Ā;o㛹㛼쀀𝕥rk;櫚á㍢rime;怴ƀaip㜏㜒㝤dåቈ΀adempst㜡㝍㝀㝑㝗㝜㝟ngleʀ;dlqr㜰㜱㜶㝀㝂斵own»ᶻeftĀ;e⠀㜾ñम;扜ightĀ;e㊪㝋ñၚot;旬inus;樺lus;樹b;槍ime;樻ezium;揢ƀcht㝲㝽㞁Āry㝷㝻;쀀𝓉;䑆cy;䑛rok;䅧Āio㞋㞎xô᝷headĀlr㞗㞠eftarro÷ࡏightarrow»ཝऀAHabcdfghlmoprstuw㟐㟓㟗㟤㟰㟼㠎㠜㠣㠴㡑㡝㡫㢩㣌㣒㣪㣶ròϭar;楣Ācr㟜㟢ute耻ú䃺òᅐrǣ㟪\0㟭y;䑞ve;䅭Āiy㟵㟺rc耻û䃻;䑃ƀabh㠃㠆㠋ròᎭlac;䅱aòᏃĀir㠓㠘sht;楾;쀀𝔲rave耻ù䃹š㠧㠱rĀlr㠬㠮»ॗ»ႃlk;斀Āct㠹㡍ɯ㠿\0\0㡊rnĀ;e㡅㡆挜r»㡆op;挏ri;旸Āal㡖㡚cr;䅫肻¨͉Āgp㡢㡦on;䅳f;쀀𝕦̀adhlsuᅋ㡸㡽፲㢑㢠ownáᎳarpoonĀlr㢈㢌efô㠭ighô㠯iƀ;hl㢙㢚㢜䏅»ᏺon»㢚parrows;懈ƀcit㢰㣄㣈ɯ㢶\0\0㣁rnĀ;e㢼㢽挝r»㢽op;挎ng;䅯ri;旹cr;쀀𝓊ƀdir㣙㣝㣢ot;拰lde;䅩iĀ;f㜰㣨»᠓Āam㣯㣲rò㢨l耻ü䃼angle;榧ހABDacdeflnoprsz㤜㤟㤩㤭㦵㦸㦽㧟㧤㧨㧳㧹㧽㨁㨠ròϷarĀ;v㤦㤧櫨;櫩asèϡĀnr㤲㤷grt;榜΀eknprst㓣㥆㥋㥒㥝㥤㦖appá␕othinçẖƀhir㓫⻈㥙opô⾵Ā;hᎷ㥢ïㆍĀiu㥩㥭gmá㎳Ābp㥲㦄setneqĀ;q㥽㦀쀀⊊︀;쀀⫋︀setneqĀ;q㦏㦒쀀⊋︀;쀀⫌︀Āhr㦛㦟etá㚜iangleĀlr㦪㦯eft»थight»ၑy;䐲ash»ံƀelr㧄㧒㧗ƀ;beⷪ㧋㧏ar;抻q;扚lip;拮Ābt㧜ᑨaòᑩr;쀀𝔳tré㦮suĀbp㧯㧱»ജ»൙pf;쀀𝕧roð໻tré㦴Ācu㨆㨋r;쀀𝓋Ābp㨐㨘nĀEe㦀㨖»㥾nĀEe㦒㨞»㦐igzag;榚΀cefoprs㨶㨻㩖㩛㩔㩡㩪irc;䅵Ādi㩀㩑Ābg㩅㩉ar;機eĀ;qᗺ㩏;扙erp;愘r;쀀𝔴pf;쀀𝕨Ā;eᑹ㩦atèᑹcr;쀀𝓌ૣណ㪇\0㪋\0㪐㪛\0\0㪝㪨㪫㪯\0\0㫃㫎\0㫘ៜ៟tré៑r;쀀𝔵ĀAa㪔㪗ròσrò৶;䎾ĀAa㪡㪤ròθrò৫að✓is;拻ƀdptឤ㪵㪾Āfl㪺ឩ;쀀𝕩imåឲĀAa㫇㫊ròώròਁĀcq㫒ីr;쀀𝓍Āpt៖㫜ré។Ѐacefiosu㫰㫽㬈㬌㬑㬕㬛㬡cĀuy㫶㫻te耻ý䃽;䑏Āiy㬂㬆rc;䅷;䑋n耻¥䂥r;쀀𝔶cy;䑗pf;쀀𝕪cr;쀀𝓎Ācm㬦㬩y;䑎l耻ÿ䃿Ԁacdefhiosw㭂㭈㭔㭘㭤㭩㭭㭴㭺㮀cute;䅺Āay㭍㭒ron;䅾;䐷ot;䅼Āet㭝㭡træᕟa;䎶r;쀀𝔷cy;䐶grarr;懝pf;쀀𝕫cr;쀀𝓏Ājn㮅㮇;怍j;怌".split("").map((c) => c.charCodeAt(0)));
//#endregion
//#region node_modules/entities/lib/esm/generated/decode-data-xml.js
var decode_data_xml_default = new Uint16Array("Ȁaglq	\x1Bɭ\0\0p;䀦os;䀧t;䀾t;䀼uot;䀢".split("").map((c) => c.charCodeAt(0)));
//#endregion
//#region node_modules/entities/lib/esm/decode_codepoint.js
var _a;
var decodeMap = /* @__PURE__ */ new Map([
	[0, 65533],
	[128, 8364],
	[130, 8218],
	[131, 402],
	[132, 8222],
	[133, 8230],
	[134, 8224],
	[135, 8225],
	[136, 710],
	[137, 8240],
	[138, 352],
	[139, 8249],
	[140, 338],
	[142, 381],
	[145, 8216],
	[146, 8217],
	[147, 8220],
	[148, 8221],
	[149, 8226],
	[150, 8211],
	[151, 8212],
	[152, 732],
	[153, 8482],
	[154, 353],
	[155, 8250],
	[156, 339],
	[158, 382],
	[159, 376]
]);
/**
* Polyfill for `String.fromCodePoint`. It is used to create a string from a Unicode code point.
*/
var fromCodePoint$1 = (_a = String.fromCodePoint) !== null && _a !== void 0 ? _a : function(codePoint) {
	let output = "";
	if (codePoint > 65535) {
		codePoint -= 65536;
		output += String.fromCharCode(codePoint >>> 10 & 1023 | 55296);
		codePoint = 56320 | codePoint & 1023;
	}
	output += String.fromCharCode(codePoint);
	return output;
};
/**
* Replace the given code point with a replacement character if it is a
* surrogate or is outside the valid range. Otherwise return the code
* point unchanged.
*/
function replaceCodePoint(codePoint) {
	var _a;
	if (codePoint >= 55296 && codePoint <= 57343 || codePoint > 1114111) return 65533;
	return (_a = decodeMap.get(codePoint)) !== null && _a !== void 0 ? _a : codePoint;
}
//#endregion
//#region node_modules/entities/lib/esm/decode.js
var CharCodes;
(function(CharCodes) {
	CharCodes[CharCodes["NUM"] = 35] = "NUM";
	CharCodes[CharCodes["SEMI"] = 59] = "SEMI";
	CharCodes[CharCodes["EQUALS"] = 61] = "EQUALS";
	CharCodes[CharCodes["ZERO"] = 48] = "ZERO";
	CharCodes[CharCodes["NINE"] = 57] = "NINE";
	CharCodes[CharCodes["LOWER_A"] = 97] = "LOWER_A";
	CharCodes[CharCodes["LOWER_F"] = 102] = "LOWER_F";
	CharCodes[CharCodes["LOWER_X"] = 120] = "LOWER_X";
	CharCodes[CharCodes["LOWER_Z"] = 122] = "LOWER_Z";
	CharCodes[CharCodes["UPPER_A"] = 65] = "UPPER_A";
	CharCodes[CharCodes["UPPER_F"] = 70] = "UPPER_F";
	CharCodes[CharCodes["UPPER_Z"] = 90] = "UPPER_Z";
})(CharCodes || (CharCodes = {}));
/** Bit that needs to be set to convert an upper case ASCII character to lower case */
var TO_LOWER_BIT = 32;
var BinTrieFlags;
(function(BinTrieFlags) {
	BinTrieFlags[BinTrieFlags["VALUE_LENGTH"] = 49152] = "VALUE_LENGTH";
	BinTrieFlags[BinTrieFlags["BRANCH_LENGTH"] = 16256] = "BRANCH_LENGTH";
	BinTrieFlags[BinTrieFlags["JUMP_TABLE"] = 127] = "JUMP_TABLE";
})(BinTrieFlags || (BinTrieFlags = {}));
function isNumber(code) {
	return code >= CharCodes.ZERO && code <= CharCodes.NINE;
}
function isHexadecimalCharacter(code) {
	return code >= CharCodes.UPPER_A && code <= CharCodes.UPPER_F || code >= CharCodes.LOWER_A && code <= CharCodes.LOWER_F;
}
function isAsciiAlphaNumeric(code) {
	return code >= CharCodes.UPPER_A && code <= CharCodes.UPPER_Z || code >= CharCodes.LOWER_A && code <= CharCodes.LOWER_Z || isNumber(code);
}
/**
* Checks if the given character is a valid end character for an entity in an attribute.
*
* Attribute values that aren't terminated properly aren't parsed, and shouldn't lead to a parser error.
* See the example in https://html.spec.whatwg.org/multipage/parsing.html#named-character-reference-state
*/
function isEntityInAttributeInvalidEnd(code) {
	return code === CharCodes.EQUALS || isAsciiAlphaNumeric(code);
}
var EntityDecoderState;
(function(EntityDecoderState) {
	EntityDecoderState[EntityDecoderState["EntityStart"] = 0] = "EntityStart";
	EntityDecoderState[EntityDecoderState["NumericStart"] = 1] = "NumericStart";
	EntityDecoderState[EntityDecoderState["NumericDecimal"] = 2] = "NumericDecimal";
	EntityDecoderState[EntityDecoderState["NumericHex"] = 3] = "NumericHex";
	EntityDecoderState[EntityDecoderState["NamedEntity"] = 4] = "NamedEntity";
})(EntityDecoderState || (EntityDecoderState = {}));
var DecodingMode;
(function(DecodingMode) {
	/** Entities in text nodes that can end with any character. */
	DecodingMode[DecodingMode["Legacy"] = 0] = "Legacy";
	/** Only allow entities terminated with a semicolon. */
	DecodingMode[DecodingMode["Strict"] = 1] = "Strict";
	/** Entities in attributes have limitations on ending characters. */
	DecodingMode[DecodingMode["Attribute"] = 2] = "Attribute";
})(DecodingMode || (DecodingMode = {}));
/**
* Token decoder with support of writing partial entities.
*/
var EntityDecoder = class {
	constructor(decodeTree, emitCodePoint, errors) {
		this.decodeTree = decodeTree;
		this.emitCodePoint = emitCodePoint;
		this.errors = errors;
		/** The current state of the decoder. */
		this.state = EntityDecoderState.EntityStart;
		/** Characters that were consumed while parsing an entity. */
		this.consumed = 1;
		/**
		* The result of the entity.
		*
		* Either the result index of a numeric entity, or the codepoint of a
		* numeric entity.
		*/
		this.result = 0;
		/** The current index in the decode tree. */
		this.treeIndex = 0;
		/** The number of characters that were consumed in excess. */
		this.excess = 1;
		/** The mode in which the decoder is operating. */
		this.decodeMode = DecodingMode.Strict;
	}
	/** Resets the instance to make it reusable. */
	startEntity(decodeMode) {
		this.decodeMode = decodeMode;
		this.state = EntityDecoderState.EntityStart;
		this.result = 0;
		this.treeIndex = 0;
		this.excess = 1;
		this.consumed = 1;
	}
	/**
	* Write an entity to the decoder. This can be called multiple times with partial entities.
	* If the entity is incomplete, the decoder will return -1.
	*
	* Mirrors the implementation of `getDecoder`, but with the ability to stop decoding if the
	* entity is incomplete, and resume when the next string is written.
	*
	* @param string The string containing the entity (or a continuation of the entity).
	* @param offset The offset at which the entity begins. Should be 0 if this is not the first call.
	* @returns The number of characters that were consumed, or -1 if the entity is incomplete.
	*/
	write(str, offset) {
		switch (this.state) {
			case EntityDecoderState.EntityStart:
				if (str.charCodeAt(offset) === CharCodes.NUM) {
					this.state = EntityDecoderState.NumericStart;
					this.consumed += 1;
					return this.stateNumericStart(str, offset + 1);
				}
				this.state = EntityDecoderState.NamedEntity;
				return this.stateNamedEntity(str, offset);
			case EntityDecoderState.NumericStart: return this.stateNumericStart(str, offset);
			case EntityDecoderState.NumericDecimal: return this.stateNumericDecimal(str, offset);
			case EntityDecoderState.NumericHex: return this.stateNumericHex(str, offset);
			case EntityDecoderState.NamedEntity: return this.stateNamedEntity(str, offset);
		}
	}
	/**
	* Switches between the numeric decimal and hexadecimal states.
	*
	* Equivalent to the `Numeric character reference state` in the HTML spec.
	*
	* @param str The string containing the entity (or a continuation of the entity).
	* @param offset The current offset.
	* @returns The number of characters that were consumed, or -1 if the entity is incomplete.
	*/
	stateNumericStart(str, offset) {
		if (offset >= str.length) return -1;
		if ((str.charCodeAt(offset) | TO_LOWER_BIT) === CharCodes.LOWER_X) {
			this.state = EntityDecoderState.NumericHex;
			this.consumed += 1;
			return this.stateNumericHex(str, offset + 1);
		}
		this.state = EntityDecoderState.NumericDecimal;
		return this.stateNumericDecimal(str, offset);
	}
	addToNumericResult(str, start, end, base) {
		if (start !== end) {
			const digitCount = end - start;
			this.result = this.result * Math.pow(base, digitCount) + parseInt(str.substr(start, digitCount), base);
			this.consumed += digitCount;
		}
	}
	/**
	* Parses a hexadecimal numeric entity.
	*
	* Equivalent to the `Hexademical character reference state` in the HTML spec.
	*
	* @param str The string containing the entity (or a continuation of the entity).
	* @param offset The current offset.
	* @returns The number of characters that were consumed, or -1 if the entity is incomplete.
	*/
	stateNumericHex(str, offset) {
		const startIdx = offset;
		while (offset < str.length) {
			const char = str.charCodeAt(offset);
			if (isNumber(char) || isHexadecimalCharacter(char)) offset += 1;
			else {
				this.addToNumericResult(str, startIdx, offset, 16);
				return this.emitNumericEntity(char, 3);
			}
		}
		this.addToNumericResult(str, startIdx, offset, 16);
		return -1;
	}
	/**
	* Parses a decimal numeric entity.
	*
	* Equivalent to the `Decimal character reference state` in the HTML spec.
	*
	* @param str The string containing the entity (or a continuation of the entity).
	* @param offset The current offset.
	* @returns The number of characters that were consumed, or -1 if the entity is incomplete.
	*/
	stateNumericDecimal(str, offset) {
		const startIdx = offset;
		while (offset < str.length) {
			const char = str.charCodeAt(offset);
			if (isNumber(char)) offset += 1;
			else {
				this.addToNumericResult(str, startIdx, offset, 10);
				return this.emitNumericEntity(char, 2);
			}
		}
		this.addToNumericResult(str, startIdx, offset, 10);
		return -1;
	}
	/**
	* Validate and emit a numeric entity.
	*
	* Implements the logic from the `Hexademical character reference start
	* state` and `Numeric character reference end state` in the HTML spec.
	*
	* @param lastCp The last code point of the entity. Used to see if the
	*               entity was terminated with a semicolon.
	* @param expectedLength The minimum number of characters that should be
	*                       consumed. Used to validate that at least one digit
	*                       was consumed.
	* @returns The number of characters that were consumed.
	*/
	emitNumericEntity(lastCp, expectedLength) {
		var _a;
		if (this.consumed <= expectedLength) {
			(_a = this.errors) === null || _a === void 0 || _a.absenceOfDigitsInNumericCharacterReference(this.consumed);
			return 0;
		}
		if (lastCp === CharCodes.SEMI) this.consumed += 1;
		else if (this.decodeMode === DecodingMode.Strict) return 0;
		this.emitCodePoint(replaceCodePoint(this.result), this.consumed);
		if (this.errors) {
			if (lastCp !== CharCodes.SEMI) this.errors.missingSemicolonAfterCharacterReference();
			this.errors.validateNumericCharacterReference(this.result);
		}
		return this.consumed;
	}
	/**
	* Parses a named entity.
	*
	* Equivalent to the `Named character reference state` in the HTML spec.
	*
	* @param str The string containing the entity (or a continuation of the entity).
	* @param offset The current offset.
	* @returns The number of characters that were consumed, or -1 if the entity is incomplete.
	*/
	stateNamedEntity(str, offset) {
		const { decodeTree } = this;
		let current = decodeTree[this.treeIndex];
		let valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
		for (; offset < str.length; offset++, this.excess++) {
			const char = str.charCodeAt(offset);
			this.treeIndex = determineBranch(decodeTree, current, this.treeIndex + Math.max(1, valueLength), char);
			if (this.treeIndex < 0) return this.result === 0 || this.decodeMode === DecodingMode.Attribute && (valueLength === 0 || isEntityInAttributeInvalidEnd(char)) ? 0 : this.emitNotTerminatedNamedEntity();
			current = decodeTree[this.treeIndex];
			valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
			if (valueLength !== 0) {
				if (char === CharCodes.SEMI) return this.emitNamedEntityData(this.treeIndex, valueLength, this.consumed + this.excess);
				if (this.decodeMode !== DecodingMode.Strict) {
					this.result = this.treeIndex;
					this.consumed += this.excess;
					this.excess = 0;
				}
			}
		}
		return -1;
	}
	/**
	* Emit a named entity that was not terminated with a semicolon.
	*
	* @returns The number of characters consumed.
	*/
	emitNotTerminatedNamedEntity() {
		var _a;
		const { result, decodeTree } = this;
		const valueLength = (decodeTree[result] & BinTrieFlags.VALUE_LENGTH) >> 14;
		this.emitNamedEntityData(result, valueLength, this.consumed);
		(_a = this.errors) === null || _a === void 0 || _a.missingSemicolonAfterCharacterReference();
		return this.consumed;
	}
	/**
	* Emit a named entity.
	*
	* @param result The index of the entity in the decode tree.
	* @param valueLength The number of bytes in the entity.
	* @param consumed The number of characters consumed.
	*
	* @returns The number of characters consumed.
	*/
	emitNamedEntityData(result, valueLength, consumed) {
		const { decodeTree } = this;
		this.emitCodePoint(valueLength === 1 ? decodeTree[result] & ~BinTrieFlags.VALUE_LENGTH : decodeTree[result + 1], consumed);
		if (valueLength === 3) this.emitCodePoint(decodeTree[result + 2], consumed);
		return consumed;
	}
	/**
	* Signal to the parser that the end of the input was reached.
	*
	* Remaining data will be emitted and relevant errors will be produced.
	*
	* @returns The number of characters consumed.
	*/
	end() {
		var _a;
		switch (this.state) {
			case EntityDecoderState.NamedEntity: return this.result !== 0 && (this.decodeMode !== DecodingMode.Attribute || this.result === this.treeIndex) ? this.emitNotTerminatedNamedEntity() : 0;
			case EntityDecoderState.NumericDecimal: return this.emitNumericEntity(0, 2);
			case EntityDecoderState.NumericHex: return this.emitNumericEntity(0, 3);
			case EntityDecoderState.NumericStart:
				(_a = this.errors) === null || _a === void 0 || _a.absenceOfDigitsInNumericCharacterReference(this.consumed);
				return 0;
			case EntityDecoderState.EntityStart: return 0;
		}
	}
};
/**
* Creates a function that decodes entities in a string.
*
* @param decodeTree The decode tree.
* @returns A function that decodes entities in a string.
*/
function getDecoder(decodeTree) {
	let ret = "";
	const decoder = new EntityDecoder(decodeTree, (str) => ret += fromCodePoint$1(str));
	return function decodeWithTrie(str, decodeMode) {
		let lastIndex = 0;
		let offset = 0;
		while ((offset = str.indexOf("&", offset)) >= 0) {
			ret += str.slice(lastIndex, offset);
			decoder.startEntity(decodeMode);
			const len = decoder.write(str, offset + 1);
			if (len < 0) {
				lastIndex = offset + decoder.end();
				break;
			}
			lastIndex = offset + len;
			offset = len === 0 ? lastIndex + 1 : lastIndex;
		}
		const result = ret + str.slice(lastIndex);
		ret = "";
		return result;
	};
}
/**
* Determines the branch of the current node that is taken given the current
* character. This function is used to traverse the trie.
*
* @param decodeTree The trie.
* @param current The current node.
* @param nodeIdx The index right after the current node and its value.
* @param char The current character.
* @returns The index of the next node, or -1 if no branch is taken.
*/
function determineBranch(decodeTree, current, nodeIdx, char) {
	const branchCount = (current & BinTrieFlags.BRANCH_LENGTH) >> 7;
	const jumpOffset = current & BinTrieFlags.JUMP_TABLE;
	if (branchCount === 0) return jumpOffset !== 0 && char === jumpOffset ? nodeIdx : -1;
	if (jumpOffset) {
		const value = char - jumpOffset;
		return value < 0 || value >= branchCount ? -1 : decodeTree[nodeIdx + value] - 1;
	}
	let lo = nodeIdx;
	let hi = lo + branchCount - 1;
	while (lo <= hi) {
		const mid = lo + hi >>> 1;
		const midVal = decodeTree[mid];
		if (midVal < char) lo = mid + 1;
		else if (midVal > char) hi = mid - 1;
		else return decodeTree[mid + branchCount];
	}
	return -1;
}
var htmlDecoder = getDecoder(decode_data_html_default);
getDecoder(decode_data_xml_default);
/**
* Decodes an HTML string.
*
* @param str The string to decode.
* @param mode The decoding mode.
* @returns The decoded string.
*/
function decodeHTML(str, mode = DecodingMode.Legacy) {
	return htmlDecoder(str, mode);
}
/**
* Decodes an HTML string, requiring all entities to be terminated by a semicolon.
*
* @param str The string to decode.
* @returns The decoded string.
*/
function decodeHTMLStrict(str) {
	return htmlDecoder(str, DecodingMode.Strict);
}
//#endregion
//#region node_modules/markdown-it/lib/common/utils.mjs
var utils_exports = /* @__PURE__ */ __exportAll({
	arrayReplaceAt: () => arrayReplaceAt,
	asciiTrim: () => asciiTrim,
	assign: () => assign$1,
	escapeHtml: () => escapeHtml$1,
	escapeRE: () => escapeRE$1,
	fromCodePoint: () => fromCodePoint,
	has: () => has,
	isMdAsciiPunct: () => isMdAsciiPunct,
	isPunctChar: () => isPunctChar,
	isPunctCharCode: () => isPunctCharCode,
	isSpace: () => isSpace,
	isString: () => isString$1,
	isValidEntityCode: () => isValidEntityCode,
	isWhiteSpace: () => isWhiteSpace,
	lib: () => lib,
	normalizeReference: () => normalizeReference,
	unescapeAll: () => unescapeAll,
	unescapeMd: () => unescapeMd
});
function _class$1(obj) {
	return Object.prototype.toString.call(obj);
}
function isString$1(obj) {
	return _class$1(obj) === "[object String]";
}
var _hasOwnProperty = Object.prototype.hasOwnProperty;
function has(object, key) {
	return _hasOwnProperty.call(object, key);
}
function assign$1(obj) {
	Array.prototype.slice.call(arguments, 1).forEach(function(source) {
		if (!source) return;
		if (typeof source !== "object") throw new TypeError(source + "must be object");
		Object.keys(source).forEach(function(key) {
			obj[key] = source[key];
		});
	});
	return obj;
}
function arrayReplaceAt(src, pos, newElements) {
	return [].concat(src.slice(0, pos), newElements, src.slice(pos + 1));
}
function isValidEntityCode(c) {
	if (c >= 55296 && c <= 57343) return false;
	if (c >= 64976 && c <= 65007) return false;
	if ((c & 65535) === 65535 || (c & 65535) === 65534) return false;
	if (c >= 0 && c <= 8) return false;
	if (c === 11) return false;
	if (c >= 14 && c <= 31) return false;
	if (c >= 127 && c <= 159) return false;
	if (c > 1114111) return false;
	return true;
}
function fromCodePoint(c) {
	if (c > 65535) {
		c -= 65536;
		const surrogate1 = 55296 + (c >> 10);
		const surrogate2 = 56320 + (c & 1023);
		return String.fromCharCode(surrogate1, surrogate2);
	}
	return String.fromCharCode(c);
}
var UNESCAPE_MD_RE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
var UNESCAPE_ALL_RE = new RegExp(UNESCAPE_MD_RE.source + "|" + /&([a-z#][a-z0-9]{1,31});/gi.source, "gi");
var DIGITAL_ENTITY_TEST_RE = /^#((?:x[a-f0-9]{1,8}|[0-9]{1,8}))$/i;
function replaceEntityPattern(match, name) {
	if (name.charCodeAt(0) === 35 && DIGITAL_ENTITY_TEST_RE.test(name)) {
		const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
		if (isValidEntityCode(code)) return fromCodePoint(code);
		return match;
	}
	const decoded = decodeHTML(match);
	if (decoded !== match) return decoded;
	return match;
}
function unescapeMd(str) {
	if (str.indexOf("\\") < 0) return str;
	return str.replace(UNESCAPE_MD_RE, "$1");
}
function unescapeAll(str) {
	if (str.indexOf("\\") < 0 && str.indexOf("&") < 0) return str;
	return str.replace(UNESCAPE_ALL_RE, function(match, escaped, entity) {
		if (escaped) return escaped;
		return replaceEntityPattern(match, entity);
	});
}
var HTML_ESCAPE_TEST_RE = /[&<>"]/;
var HTML_ESCAPE_REPLACE_RE = /[&<>"]/g;
var HTML_REPLACEMENTS = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	"\"": "&quot;"
};
function replaceUnsafeChar(ch) {
	return HTML_REPLACEMENTS[ch];
}
function escapeHtml$1(str) {
	if (HTML_ESCAPE_TEST_RE.test(str)) return str.replace(HTML_ESCAPE_REPLACE_RE, replaceUnsafeChar);
	return str;
}
var REGEXP_ESCAPE_RE = /[.?*+^$[\]\\(){}|-]/g;
function escapeRE$1(str) {
	return str.replace(REGEXP_ESCAPE_RE, "\\$&");
}
function isSpace(code) {
	switch (code) {
		case 9:
		case 32: return true;
	}
	return false;
}
function isWhiteSpace(code) {
	if (code >= 8192 && code <= 8202) return true;
	switch (code) {
		case 9:
		case 10:
		case 11:
		case 12:
		case 13:
		case 32:
		case 160:
		case 5760:
		case 8239:
		case 8287:
		case 12288: return true;
	}
	return false;
}
function isPunctChar(ch) {
	return regex_default$2.test(ch) || regex_default$1.test(ch);
}
function isPunctCharCode(code) {
	return isPunctChar(fromCodePoint(code));
}
function isMdAsciiPunct(ch) {
	switch (ch) {
		case 33:
		case 34:
		case 35:
		case 36:
		case 37:
		case 38:
		case 39:
		case 40:
		case 41:
		case 42:
		case 43:
		case 44:
		case 45:
		case 46:
		case 47:
		case 58:
		case 59:
		case 60:
		case 61:
		case 62:
		case 63:
		case 64:
		case 91:
		case 92:
		case 93:
		case 94:
		case 95:
		case 96:
		case 123:
		case 124:
		case 125:
		case 126: return true;
		default: return false;
	}
}
function normalizeReference(str) {
	str = str.trim().replace(/\s+/g, " ");
	if ("ẞ".toLowerCase() === "Ṿ")
 /* c8 ignore next 2 */
	str = str.replace(/ẞ/g, "ß");
	return str.toLowerCase().toUpperCase();
}
function isAsciiTrimmable(c) {
	return c === 32 || c === 9 || c === 10 || c === 13;
}
function asciiTrim(str) {
	let start = 0;
	for (; start < str.length; start++) if (!isAsciiTrimmable(str.charCodeAt(start))) break;
	let end = str.length - 1;
	for (; end >= start; end--) if (!isAsciiTrimmable(str.charCodeAt(end))) break;
	return str.slice(start, end + 1);
}
var lib = {
	mdurl: mdurl_exports,
	ucmicro: uc_micro_exports
};
//#endregion
//#region node_modules/markdown-it/lib/helpers/parse_link_label.mjs
function parseLinkLabel(state, start, disableNested) {
	let level, found, marker, prevPos;
	const max = state.posMax;
	const oldPos = state.pos;
	state.pos = start + 1;
	level = 1;
	while (state.pos < max) {
		marker = state.src.charCodeAt(state.pos);
		if (marker === 93) {
			level--;
			if (level === 0) {
				found = true;
				break;
			}
		}
		prevPos = state.pos;
		state.md.inline.skipToken(state);
		if (marker === 91) {
			if (prevPos === state.pos - 1) level++;
			else if (disableNested) {
				state.pos = oldPos;
				return -1;
			}
		}
	}
	let labelEnd = -1;
	if (found) labelEnd = state.pos;
	state.pos = oldPos;
	return labelEnd;
}
//#endregion
//#region node_modules/markdown-it/lib/helpers/parse_link_destination.mjs
function parseLinkDestination(str, start, max) {
	let code;
	let pos = start;
	const result = {
		ok: false,
		pos: 0,
		str: ""
	};
	if (str.charCodeAt(pos) === 60) {
		pos++;
		while (pos < max) {
			code = str.charCodeAt(pos);
			if (code === 10) return result;
			if (code === 60) return result;
			if (code === 62) {
				result.pos = pos + 1;
				result.str = unescapeAll(str.slice(start + 1, pos));
				result.ok = true;
				return result;
			}
			if (code === 92 && pos + 1 < max) {
				pos += 2;
				continue;
			}
			pos++;
		}
		return result;
	}
	let level = 0;
	while (pos < max) {
		code = str.charCodeAt(pos);
		if (code === 32) break;
		if (code < 32 || code === 127) break;
		if (code === 92 && pos + 1 < max) {
			if (str.charCodeAt(pos + 1) === 32) {
				pos++;
				continue;
			}
			pos += 2;
			continue;
		}
		if (code === 40) {
			level++;
			if (level > 32) return result;
		}
		if (code === 41) {
			if (level === 0) break;
			level--;
		}
		pos++;
	}
	if (start === pos) return result;
	if (level !== 0) return result;
	result.str = unescapeAll(str.slice(start, pos));
	result.pos = pos;
	result.ok = true;
	return result;
}
//#endregion
//#region node_modules/markdown-it/lib/helpers/parse_link_title.mjs
function parseLinkTitle(str, start, max, prev_state) {
	let code;
	let pos = start;
	const state = {
		ok: false,
		can_continue: false,
		pos: 0,
		str: "",
		marker: 0
	};
	if (prev_state) {
		state.str = prev_state.str;
		state.marker = prev_state.marker;
	} else {
		if (pos >= max) return state;
		let marker = str.charCodeAt(pos);
		if (marker !== 34 && marker !== 39 && marker !== 40) return state;
		start++;
		pos++;
		if (marker === 40) marker = 41;
		state.marker = marker;
	}
	while (pos < max) {
		code = str.charCodeAt(pos);
		if (code === state.marker) {
			state.pos = pos + 1;
			state.str += unescapeAll(str.slice(start, pos));
			state.ok = true;
			return state;
		} else if (code === 40 && state.marker === 41) return state;
		else if (code === 92 && pos + 1 < max) pos++;
		pos++;
	}
	state.can_continue = true;
	state.str += unescapeAll(str.slice(start, pos));
	return state;
}
//#endregion
//#region node_modules/markdown-it/lib/helpers/index.mjs
var helpers_exports = /* @__PURE__ */ __exportAll({
	parseLinkDestination: () => parseLinkDestination,
	parseLinkLabel: () => parseLinkLabel,
	parseLinkTitle: () => parseLinkTitle
});
//#endregion
//#region node_modules/markdown-it/lib/renderer.mjs
/**
* class Renderer
*
* Generates HTML from parsed token stream. Each instance has independent
* copy of rules. Those can be rewritten with ease. Also, you can add new
* rules if you create plugin and adds new token types.
**/
var default_rules = {};
default_rules.code_inline = function(tokens, idx, options, env, slf) {
	const token = tokens[idx];
	return "<code" + slf.renderAttrs(token) + ">" + escapeHtml$1(token.content) + "</code>";
};
default_rules.code_block = function(tokens, idx, options, env, slf) {
	const token = tokens[idx];
	return "<pre" + slf.renderAttrs(token) + "><code>" + escapeHtml$1(tokens[idx].content) + "</code></pre>\n";
};
default_rules.fence = function(tokens, idx, options, env, slf) {
	const token = tokens[idx];
	const info = token.info ? unescapeAll(token.info).trim() : "";
	let langName = "";
	let langAttrs = "";
	if (info) {
		const arr = info.split(/(\s+)/g);
		langName = arr[0];
		langAttrs = arr.slice(2).join("");
	}
	let highlighted;
	if (options.highlight) highlighted = options.highlight(token.content, langName, langAttrs) || escapeHtml$1(token.content);
	else highlighted = escapeHtml$1(token.content);
	if (highlighted.indexOf("<pre") === 0) return highlighted + "\n";
	if (info) {
		const i = token.attrIndex("class");
		const tmpAttrs = token.attrs ? token.attrs.slice() : [];
		if (i < 0) tmpAttrs.push(["class", options.langPrefix + langName]);
		else {
			tmpAttrs[i] = tmpAttrs[i].slice();
			tmpAttrs[i][1] += " " + options.langPrefix + langName;
		}
		const tmpToken = { attrs: tmpAttrs };
		return `<pre><code${slf.renderAttrs(tmpToken)}>${highlighted}</code></pre>\n`;
	}
	return `<pre><code${slf.renderAttrs(token)}>${highlighted}</code></pre>\n`;
};
default_rules.image = function(tokens, idx, options, env, slf) {
	const token = tokens[idx];
	token.attrs[token.attrIndex("alt")][1] = slf.renderInlineAsText(token.children, options, env);
	return slf.renderToken(tokens, idx, options);
};
default_rules.hardbreak = function(tokens, idx, options) {
	return options.xhtmlOut ? "<br />\n" : "<br>\n";
};
default_rules.softbreak = function(tokens, idx, options) {
	return options.breaks ? options.xhtmlOut ? "<br />\n" : "<br>\n" : "\n";
};
default_rules.text = function(tokens, idx) {
	return escapeHtml$1(tokens[idx].content);
};
default_rules.html_block = function(tokens, idx) {
	return tokens[idx].content;
};
default_rules.html_inline = function(tokens, idx) {
	return tokens[idx].content;
};
/**
* new Renderer()
*
* Creates new [[Renderer]] instance and fill [[Renderer#rules]] with defaults.
**/
function Renderer() {
	/**
	* Renderer#rules -> Object
	*
	* Contains render rules for tokens. Can be updated and extended.
	*
	* ##### Example
	*
	* ```javascript
	* var md = require('markdown-it')();
	*
	* md.renderer.rules.strong_open  = function () { return '<b>'; };
	* md.renderer.rules.strong_close = function () { return '</b>'; };
	*
	* var result = md.renderInline(...);
	* ```
	*
	* Each rule is called as independent static function with fixed signature:
	*
	* ```javascript
	* function my_token_render(tokens, idx, options, env, renderer) {
	*   // ...
	*   return renderedHTML;
	* }
	* ```
	*
	* See [source code](https://github.com/markdown-it/markdown-it/blob/master/lib/renderer.mjs)
	* for more details and examples.
	**/
	this.rules = assign$1({}, default_rules);
}
/**
* Renderer.renderAttrs(token) -> String
*
* Render token attributes to string.
**/
Renderer.prototype.renderAttrs = function renderAttrs(token) {
	let i, l, result;
	if (!token.attrs) return "";
	result = "";
	for (i = 0, l = token.attrs.length; i < l; i++) result += " " + escapeHtml$1(token.attrs[i][0]) + "=\"" + escapeHtml$1(token.attrs[i][1]) + "\"";
	return result;
};
/**
* Renderer.renderToken(tokens, idx, options) -> String
* - tokens (Array): list of tokens
* - idx (Numbed): token index to render
* - options (Object): params of parser instance
*
* Default token renderer. Can be overriden by custom function
* in [[Renderer#rules]].
**/
Renderer.prototype.renderToken = function renderToken(tokens, idx, options) {
	const token = tokens[idx];
	let result = "";
	if (token.hidden) return "";
	if (token.block && token.nesting !== -1 && idx && tokens[idx - 1].hidden) result += "\n";
	result += (token.nesting === -1 ? "</" : "<") + token.tag;
	result += this.renderAttrs(token);
	if (token.nesting === 0 && options.xhtmlOut) result += " /";
	let needLf = false;
	if (token.block) {
		needLf = true;
		if (token.nesting === 1) {
			if (idx + 1 < tokens.length) {
				const nextToken = tokens[idx + 1];
				if (nextToken.type === "inline" || nextToken.hidden) needLf = false;
				else if (nextToken.nesting === -1 && nextToken.tag === token.tag) needLf = false;
			}
		}
	}
	result += needLf ? ">\n" : ">";
	return result;
};
/**
* Renderer.renderInline(tokens, options, env) -> String
* - tokens (Array): list on block tokens to render
* - options (Object): params of parser instance
* - env (Object): additional data from parsed input (references, for example)
*
* The same as [[Renderer.render]], but for single token of `inline` type.
**/
Renderer.prototype.renderInline = function(tokens, options, env) {
	let result = "";
	const rules = this.rules;
	for (let i = 0, len = tokens.length; i < len; i++) {
		const type = tokens[i].type;
		if (typeof rules[type] !== "undefined") result += rules[type](tokens, i, options, env, this);
		else result += this.renderToken(tokens, i, options);
	}
	return result;
};
/** internal
* Renderer.renderInlineAsText(tokens, options, env) -> String
* - tokens (Array): list on block tokens to render
* - options (Object): params of parser instance
* - env (Object): additional data from parsed input (references, for example)
*
* Special kludge for image `alt` attributes to conform CommonMark spec.
* Don't try to use it! Spec requires to show `alt` content with stripped markup,
* instead of simple escaping.
**/
Renderer.prototype.renderInlineAsText = function(tokens, options, env) {
	let result = "";
	for (let i = 0, len = tokens.length; i < len; i++) switch (tokens[i].type) {
		case "text":
			result += tokens[i].content;
			break;
		case "image":
			result += this.renderInlineAsText(tokens[i].children, options, env);
			break;
		case "html_inline":
		case "html_block":
			result += tokens[i].content;
			break;
		case "softbreak":
		case "hardbreak":
			result += "\n";
			break;
		default:
	}
	return result;
};
/**
* Renderer.render(tokens, options, env) -> String
* - tokens (Array): list on block tokens to render
* - options (Object): params of parser instance
* - env (Object): additional data from parsed input (references, for example)
*
* Takes token stream and generates HTML. Probably, you will never need to call
* this method directly.
**/
Renderer.prototype.render = function(tokens, options, env) {
	let result = "";
	const rules = this.rules;
	for (let i = 0, len = tokens.length; i < len; i++) {
		const type = tokens[i].type;
		if (type === "inline") result += this.renderInline(tokens[i].children, options, env);
		else if (typeof rules[type] !== "undefined") result += rules[type](tokens, i, options, env, this);
		else result += this.renderToken(tokens, i, options, env);
	}
	return result;
};
//#endregion
//#region node_modules/markdown-it/lib/ruler.mjs
/**
* class Ruler
*
* Helper class, used by [[MarkdownIt#core]], [[MarkdownIt#block]] and
* [[MarkdownIt#inline]] to manage sequences of functions (rules):
*
* - keep rules in defined order
* - assign the name to each rule
* - enable/disable rules
* - add/replace rules
* - allow assign rules to additional named chains (in the same)
* - cacheing lists of active rules
*
* You will not need use this class directly until write plugins. For simple
* rules control use [[MarkdownIt.disable]], [[MarkdownIt.enable]] and
* [[MarkdownIt.use]].
**/
/**
* new Ruler()
**/
function Ruler() {
	this.__rules__ = [];
	this.__cache__ = null;
}
Ruler.prototype.__find__ = function(name) {
	for (let i = 0; i < this.__rules__.length; i++) if (this.__rules__[i].name === name) return i;
	return -1;
};
Ruler.prototype.__compile__ = function() {
	const self = this;
	const chains = [""];
	self.__rules__.forEach(function(rule) {
		if (!rule.enabled) return;
		rule.alt.forEach(function(altName) {
			if (chains.indexOf(altName) < 0) chains.push(altName);
		});
	});
	self.__cache__ = {};
	chains.forEach(function(chain) {
		self.__cache__[chain] = [];
		self.__rules__.forEach(function(rule) {
			if (!rule.enabled) return;
			if (chain && rule.alt.indexOf(chain) < 0) return;
			self.__cache__[chain].push(rule.fn);
		});
	});
};
/**
* Ruler.at(name, fn [, options])
* - name (String): rule name to replace.
* - fn (Function): new rule function.
* - options (Object): new rule options (not mandatory).
*
* Replace rule by name with new function & options. Throws error if name not
* found.
*
* ##### Options:
*
* - __alt__ - array with names of "alternate" chains.
*
* ##### Example
*
* Replace existing typographer replacement rule with new one:
*
* ```javascript
* var md = require('markdown-it')();
*
* md.core.ruler.at('replacements', function replace(state) {
*   //...
* });
* ```
**/
Ruler.prototype.at = function(name, fn, options) {
	const index = this.__find__(name);
	const opt = options || {};
	if (index === -1) throw new Error("Parser rule not found: " + name);
	this.__rules__[index].fn = fn;
	this.__rules__[index].alt = opt.alt || [];
	this.__cache__ = null;
};
/**
* Ruler.before(beforeName, ruleName, fn [, options])
* - beforeName (String): new rule will be added before this one.
* - ruleName (String): name of added rule.
* - fn (Function): rule function.
* - options (Object): rule options (not mandatory).
*
* Add new rule to chain before one with given name. See also
* [[Ruler.after]], [[Ruler.push]].
*
* ##### Options:
*
* - __alt__ - array with names of "alternate" chains.
*
* ##### Example
*
* ```javascript
* var md = require('markdown-it')();
*
* md.block.ruler.before('paragraph', 'my_rule', function replace(state) {
*   //...
* });
* ```
**/
Ruler.prototype.before = function(beforeName, ruleName, fn, options) {
	const index = this.__find__(beforeName);
	const opt = options || {};
	if (index === -1) throw new Error("Parser rule not found: " + beforeName);
	this.__rules__.splice(index, 0, {
		name: ruleName,
		enabled: true,
		fn,
		alt: opt.alt || []
	});
	this.__cache__ = null;
};
/**
* Ruler.after(afterName, ruleName, fn [, options])
* - afterName (String): new rule will be added after this one.
* - ruleName (String): name of added rule.
* - fn (Function): rule function.
* - options (Object): rule options (not mandatory).
*
* Add new rule to chain after one with given name. See also
* [[Ruler.before]], [[Ruler.push]].
*
* ##### Options:
*
* - __alt__ - array with names of "alternate" chains.
*
* ##### Example
*
* ```javascript
* var md = require('markdown-it')();
*
* md.inline.ruler.after('text', 'my_rule', function replace(state) {
*   //...
* });
* ```
**/
Ruler.prototype.after = function(afterName, ruleName, fn, options) {
	const index = this.__find__(afterName);
	const opt = options || {};
	if (index === -1) throw new Error("Parser rule not found: " + afterName);
	this.__rules__.splice(index + 1, 0, {
		name: ruleName,
		enabled: true,
		fn,
		alt: opt.alt || []
	});
	this.__cache__ = null;
};
/**
* Ruler.push(ruleName, fn [, options])
* - ruleName (String): name of added rule.
* - fn (Function): rule function.
* - options (Object): rule options (not mandatory).
*
* Push new rule to the end of chain. See also
* [[Ruler.before]], [[Ruler.after]].
*
* ##### Options:
*
* - __alt__ - array with names of "alternate" chains.
*
* ##### Example
*
* ```javascript
* var md = require('markdown-it')();
*
* md.core.ruler.push('my_rule', function replace(state) {
*   //...
* });
* ```
**/
Ruler.prototype.push = function(ruleName, fn, options) {
	const opt = options || {};
	this.__rules__.push({
		name: ruleName,
		enabled: true,
		fn,
		alt: opt.alt || []
	});
	this.__cache__ = null;
};
/**
* Ruler.enable(list [, ignoreInvalid]) -> Array
* - list (String|Array): list of rule names to enable.
* - ignoreInvalid (Boolean): set `true` to ignore errors when rule not found.
*
* Enable rules with given names. If any rule name not found - throw Error.
* Errors can be disabled by second param.
*
* Returns list of found rule names (if no exception happened).
*
* See also [[Ruler.disable]], [[Ruler.enableOnly]].
**/
Ruler.prototype.enable = function(list, ignoreInvalid) {
	if (!Array.isArray(list)) list = [list];
	const result = [];
	list.forEach(function(name) {
		const idx = this.__find__(name);
		if (idx < 0) {
			if (ignoreInvalid) return;
			throw new Error("Rules manager: invalid rule name " + name);
		}
		this.__rules__[idx].enabled = true;
		result.push(name);
	}, this);
	this.__cache__ = null;
	return result;
};
/**
* Ruler.enableOnly(list [, ignoreInvalid])
* - list (String|Array): list of rule names to enable (whitelist).
* - ignoreInvalid (Boolean): set `true` to ignore errors when rule not found.
*
* Enable rules with given names, and disable everything else. If any rule name
* not found - throw Error. Errors can be disabled by second param.
*
* See also [[Ruler.disable]], [[Ruler.enable]].
**/
Ruler.prototype.enableOnly = function(list, ignoreInvalid) {
	if (!Array.isArray(list)) list = [list];
	this.__rules__.forEach(function(rule) {
		rule.enabled = false;
	});
	this.enable(list, ignoreInvalid);
};
/**
* Ruler.disable(list [, ignoreInvalid]) -> Array
* - list (String|Array): list of rule names to disable.
* - ignoreInvalid (Boolean): set `true` to ignore errors when rule not found.
*
* Disable rules with given names. If any rule name not found - throw Error.
* Errors can be disabled by second param.
*
* Returns list of found rule names (if no exception happened).
*
* See also [[Ruler.enable]], [[Ruler.enableOnly]].
**/
Ruler.prototype.disable = function(list, ignoreInvalid) {
	if (!Array.isArray(list)) list = [list];
	const result = [];
	list.forEach(function(name) {
		const idx = this.__find__(name);
		if (idx < 0) {
			if (ignoreInvalid) return;
			throw new Error("Rules manager: invalid rule name " + name);
		}
		this.__rules__[idx].enabled = false;
		result.push(name);
	}, this);
	this.__cache__ = null;
	return result;
};
/**
* Ruler.getRules(chainName) -> Array
*
* Return array of active functions (rules) for given chain name. It analyzes
* rules configuration, compiles caches if not exists and returns result.
*
* Default chain name is `''` (empty string). It can't be skipped. That's
* done intentionally, to keep signature monomorphic for high speed.
**/
Ruler.prototype.getRules = function(chainName) {
	if (this.__cache__ === null) this.__compile__();
	return this.__cache__[chainName] || [];
};
//#endregion
//#region node_modules/markdown-it/lib/token.mjs
/**
* class Token
**/
/**
* new Token(type, tag, nesting)
*
* Create new token and fill passed properties.
**/
function Token(type, tag, nesting) {
	/**
	* Token#type -> String
	*
	* Type of the token (string, e.g. "paragraph_open")
	**/
	this.type = type;
	/**
	* Token#tag -> String
	*
	* html tag name, e.g. "p"
	**/
	this.tag = tag;
	/**
	* Token#attrs -> Array
	*
	* Html attributes. Format: `[ [ name1, value1 ], [ name2, value2 ] ]`
	**/
	this.attrs = null;
	/**
	* Token#map -> Array
	*
	* Source map info. Format: `[ line_begin, line_end ]`
	**/
	this.map = null;
	/**
	* Token#nesting -> Number
	*
	* Level change (number in {-1, 0, 1} set), where:
	*
	* -  `1` means the tag is opening
	* -  `0` means the tag is self-closing
	* - `-1` means the tag is closing
	**/
	this.nesting = nesting;
	/**
	* Token#level -> Number
	*
	* nesting level, the same as `state.level`
	**/
	this.level = 0;
	/**
	* Token#children -> Array
	*
	* An array of child nodes (inline and img tokens)
	**/
	this.children = null;
	/**
	* Token#content -> String
	*
	* In a case of self-closing tag (code, html, fence, etc.),
	* it has contents of this tag.
	**/
	this.content = "";
	/**
	* Token#markup -> String
	*
	* '*' or '_' for emphasis, fence string for fence, etc.
	**/
	this.markup = "";
	/**
	* Token#info -> String
	*
	* Additional information:
	*
	* - Info string for "fence" tokens
	* - The value "auto" for autolink "link_open" and "link_close" tokens
	* - The string value of the item marker for ordered-list "list_item_open" tokens
	**/
	this.info = "";
	/**
	* Token#meta -> Object
	*
	* A place for plugins to store an arbitrary data
	**/
	this.meta = null;
	/**
	* Token#block -> Boolean
	*
	* True for block-level tokens, false for inline tokens.
	* Used in renderer to calculate line breaks
	**/
	this.block = false;
	/**
	* Token#hidden -> Boolean
	*
	* If it's true, ignore this element when rendering. Used for tight lists
	* to hide paragraphs.
	**/
	this.hidden = false;
}
/**
* Token.attrIndex(name) -> Number
*
* Search attribute index by name.
**/
Token.prototype.attrIndex = function attrIndex(name) {
	if (!this.attrs) return -1;
	const attrs = this.attrs;
	for (let i = 0, len = attrs.length; i < len; i++) if (attrs[i][0] === name) return i;
	return -1;
};
/**
* Token.attrPush(attrData)
*
* Add `[ name, value ]` attribute to list. Init attrs if necessary
**/
Token.prototype.attrPush = function attrPush(attrData) {
	if (this.attrs) this.attrs.push(attrData);
	else this.attrs = [attrData];
};
/**
* Token.attrSet(name, value)
*
* Set `name` attribute to `value`. Override old value if exists.
**/
Token.prototype.attrSet = function attrSet(name, value) {
	const idx = this.attrIndex(name);
	const attrData = [name, value];
	if (idx < 0) this.attrPush(attrData);
	else this.attrs[idx] = attrData;
};
/**
* Token.attrGet(name)
*
* Get the value of attribute `name`, or null if it does not exist.
**/
Token.prototype.attrGet = function attrGet(name) {
	const idx = this.attrIndex(name);
	let value = null;
	if (idx >= 0) value = this.attrs[idx][1];
	return value;
};
/**
* Token.attrJoin(name, value)
*
* Join value to existing attribute via space. Or create new attribute if not
* exists. Useful to operate with token classes.
**/
Token.prototype.attrJoin = function attrJoin(name, value) {
	const idx = this.attrIndex(name);
	if (idx < 0) this.attrPush([name, value]);
	else this.attrs[idx][1] = this.attrs[idx][1] + " " + value;
};
//#endregion
//#region node_modules/markdown-it/lib/rules_core/state_core.mjs
function StateCore(src, md, env) {
	this.src = src;
	this.env = env;
	this.tokens = [];
	this.inlineMode = false;
	this.md = md;
}
StateCore.prototype.Token = Token;
//#endregion
//#region node_modules/markdown-it/lib/rules_core/normalize.mjs
var NEWLINES_RE = /\r\n?|\n/g;
var NULL_RE = /\0/g;
function normalize(state) {
	let str;
	str = state.src.replace(NEWLINES_RE, "\n");
	str = str.replace(NULL_RE, "�");
	state.src = str;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_core/block.mjs
function block(state) {
	let token;
	if (state.inlineMode) {
		token = new state.Token("inline", "", 0);
		token.content = state.src;
		token.map = [0, 1];
		token.children = [];
		state.tokens.push(token);
	} else state.md.block.parse(state.src, state.md, state.env, state.tokens);
}
//#endregion
//#region node_modules/markdown-it/lib/rules_core/inline.mjs
function inline(state) {
	const tokens = state.tokens;
	for (let i = 0, l = tokens.length; i < l; i++) {
		const tok = tokens[i];
		if (tok.type === "inline") state.md.inline.parse(tok.content, state.md, state.env, tok.children);
	}
}
//#endregion
//#region node_modules/markdown-it/lib/rules_core/linkify.mjs
function isLinkOpen$1(str) {
	return /^<a[>\s]/i.test(str);
}
function isLinkClose$1(str) {
	return /^<\/a\s*>/i.test(str);
}
function linkify$1(state) {
	const blockTokens = state.tokens;
	if (!state.md.options.linkify) return;
	for (let j = 0, l = blockTokens.length; j < l; j++) {
		if (blockTokens[j].type !== "inline" || !state.md.linkify.pretest(blockTokens[j].content)) continue;
		const tokens = blockTokens[j].children;
		const replacements = [];
		let htmlLinkLevel = 0;
		for (let i = tokens.length - 1; i >= 0; i--) {
			const currentToken = tokens[i];
			if (currentToken.type === "link_close") {
				i--;
				while (tokens[i].level !== currentToken.level && tokens[i].type !== "link_open") i--;
				continue;
			}
			if (currentToken.type === "html_inline") {
				if (isLinkOpen$1(currentToken.content) && htmlLinkLevel > 0) htmlLinkLevel--;
				if (isLinkClose$1(currentToken.content)) htmlLinkLevel++;
			}
			if (htmlLinkLevel > 0) continue;
			if (currentToken.type === "text" && state.md.linkify.test(currentToken.content)) {
				const text = currentToken.content;
				let links = state.md.linkify.match(text);
				const nodes = [];
				let level = currentToken.level;
				let lastPos = 0;
				if (links.length > 0 && links[0].index === 0 && i > 0 && tokens[i - 1].type === "text_special") links = links.slice(1);
				for (let ln = 0; ln < links.length; ln++) {
					const url = links[ln].url;
					const fullUrl = state.md.normalizeLink(url);
					if (!state.md.validateLink(fullUrl)) continue;
					let urlText = links[ln].text;
					if (!links[ln].schema) urlText = state.md.normalizeLinkText("http://" + urlText).replace(/^http:\/\//, "");
					else if (links[ln].schema === "mailto:" && !/^mailto:/i.test(urlText)) urlText = state.md.normalizeLinkText("mailto:" + urlText).replace(/^mailto:/, "");
					else urlText = state.md.normalizeLinkText(urlText);
					const pos = links[ln].index;
					if (pos > lastPos) {
						const token = new state.Token("text", "", 0);
						token.content = text.slice(lastPos, pos);
						token.level = level;
						nodes.push(token);
					}
					const token_o = new state.Token("link_open", "a", 1);
					token_o.attrs = [["href", fullUrl]];
					token_o.level = level++;
					token_o.markup = "linkify";
					token_o.info = "auto";
					nodes.push(token_o);
					const token_t = new state.Token("text", "", 0);
					token_t.content = urlText;
					token_t.level = level;
					nodes.push(token_t);
					const token_c = new state.Token("link_close", "a", -1);
					token_c.level = --level;
					token_c.markup = "linkify";
					token_c.info = "auto";
					nodes.push(token_c);
					lastPos = links[ln].lastIndex;
				}
				if (lastPos < text.length) {
					const token = new state.Token("text", "", 0);
					token.content = text.slice(lastPos);
					token.level = level;
					nodes.push(token);
				}
				replacements.push({
					index: i,
					nodes
				});
			}
		}
		if (replacements.length > 0) {
			let newTokensLength = tokens.length;
			for (const replacement of replacements) newTokensLength += replacement.nodes.length - 1;
			const newTokens = new Array(newTokensLength);
			let replacementIndex = 0;
			let newTokenIndex = 0;
			replacements.reverse();
			for (let i = 0; i < tokens.length; i++) {
				const replacement = replacements[replacementIndex];
				if (replacement?.index === i) {
					for (const node of replacement.nodes) newTokens[newTokenIndex++] = node;
					replacementIndex++;
				} else newTokens[newTokenIndex++] = tokens[i];
			}
			blockTokens[j].children = newTokens;
		}
	}
}
//#endregion
//#region node_modules/markdown-it/lib/rules_core/replacements.mjs
var RARE_RE = /\+-|\.\.|\?\?\?\?|!!!!|,,|--/;
var SCOPED_ABBR_TEST_RE = /\((c|tm|r)\)/i;
var SCOPED_ABBR_RE = /\((c|tm|r)\)/gi;
var SCOPED_ABBR = {
	c: "©",
	r: "®",
	tm: "™"
};
function replaceFn(match, name) {
	return SCOPED_ABBR[name.toLowerCase()];
}
function replace_scoped(inlineTokens) {
	let inside_autolink = 0;
	for (let i = inlineTokens.length - 1; i >= 0; i--) {
		const token = inlineTokens[i];
		if (token.type === "text" && !inside_autolink) token.content = token.content.replace(SCOPED_ABBR_RE, replaceFn);
		if (token.type === "link_open" && token.info === "auto") inside_autolink--;
		if (token.type === "link_close" && token.info === "auto") inside_autolink++;
	}
}
function replace_rare(inlineTokens) {
	let inside_autolink = 0;
	for (let i = inlineTokens.length - 1; i >= 0; i--) {
		const token = inlineTokens[i];
		if (token.type === "text" && !inside_autolink) {
			if (RARE_RE.test(token.content)) token.content = token.content.replace(/\+-/g, "±").replace(/\.{2,}/g, "…").replace(/([?!])…/g, "$1..").replace(/([?!]){4,}/g, "$1$1$1").replace(/,{2,}/g, ",").replace(/(^|[^-])---(?=[^-]|$)/gm, "$1—").replace(/(^|\s)--(?=\s|$)/gm, "$1–").replace(/(^|[^-\s])--(?=[^-\s]|$)/gm, "$1–");
		}
		if (token.type === "link_open" && token.info === "auto") inside_autolink--;
		if (token.type === "link_close" && token.info === "auto") inside_autolink++;
	}
}
function replace(state) {
	let blkIdx;
	if (!state.md.options.typographer) return;
	for (blkIdx = state.tokens.length - 1; blkIdx >= 0; blkIdx--) {
		if (state.tokens[blkIdx].type !== "inline") continue;
		if (SCOPED_ABBR_TEST_RE.test(state.tokens[blkIdx].content)) replace_scoped(state.tokens[blkIdx].children);
		if (RARE_RE.test(state.tokens[blkIdx].content)) replace_rare(state.tokens[blkIdx].children);
	}
}
//#endregion
//#region node_modules/markdown-it/lib/rules_core/smartquotes.mjs
var QUOTE_TEST_RE = /['"]/;
var QUOTE_RE = /['"]/g;
var APOSTROPHE = "’";
var MAX_OPENERS = 1e3;
function truncateStack(stack, heads, length) {
	while (stack.length > length) {
		const item = stack.pop();
		if (item.isSingleQuote) heads.single = item.prevSameQuoteIdx;
		else heads.double = item.prevSameQuoteIdx;
	}
}
function addReplacement(replacements, tokenIdx, pos, ch) {
	if (!replacements[tokenIdx]) replacements[tokenIdx] = [];
	replacements[tokenIdx].push({
		pos,
		ch
	});
}
function applyReplacements(str, replacements) {
	let result = "";
	let lastPos = 0;
	replacements.sort((a, b) => a.pos - b.pos);
	for (let i = 0; i < replacements.length; i++) {
		const replacement = replacements[i];
		result += str.slice(lastPos, replacement.pos) + replacement.ch;
		lastPos = replacement.pos + 1;
	}
	return result + str.slice(lastPos);
}
function process_inlines(tokens, state) {
	let j;
	const stack = [];
	const heads = {
		single: -1,
		double: -1
	};
	const replacements = {};
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		const thisLevel = tokens[i].level;
		for (j = stack.length - 1; j >= 0; j--) if (stack[j].level <= thisLevel) break;
		truncateStack(stack, heads, j + 1);
		if (token.type !== "text") continue;
		const text = token.content;
		let pos = 0;
		const max = text.length;
		OUTER: while (pos < max) {
			QUOTE_RE.lastIndex = pos;
			const t = QUOTE_RE.exec(text);
			if (!t) break;
			let canOpen = true;
			let canClose = true;
			pos = t.index + 1;
			const isSingle = t[0] === "'";
			let lastChar = 32;
			if (t.index - 1 >= 0) lastChar = text.charCodeAt(t.index - 1);
			else for (j = i - 1; j >= 0; j--) {
				if (tokens[j].type === "softbreak" || tokens[j].type === "hardbreak") break;
				if (!tokens[j].content) continue;
				lastChar = tokens[j].content.charCodeAt(tokens[j].content.length - 1);
				break;
			}
			let nextChar = 32;
			if (pos < max) nextChar = text.charCodeAt(pos);
			else for (j = i + 1; j < tokens.length; j++) {
				if (tokens[j].type === "softbreak" || tokens[j].type === "hardbreak") break;
				if (!tokens[j].content) continue;
				nextChar = tokens[j].content.charCodeAt(0);
				break;
			}
			const isLastPunctChar = isMdAsciiPunct(lastChar) || isPunctCharCode(lastChar);
			const isNextPunctChar = isMdAsciiPunct(nextChar) || isPunctCharCode(nextChar);
			const isLastWhiteSpace = isWhiteSpace(lastChar);
			const isNextWhiteSpace = isWhiteSpace(nextChar);
			if (isNextWhiteSpace) canOpen = false;
			else if (isNextPunctChar) {
				if (!(isLastWhiteSpace || isLastPunctChar)) canOpen = false;
			}
			if (isLastWhiteSpace) canClose = false;
			else if (isLastPunctChar) {
				if (!(isNextWhiteSpace || isNextPunctChar)) canClose = false;
			}
			if (nextChar === 34 && t[0] === "\"") {
				if (lastChar >= 48 && lastChar <= 57) canClose = canOpen = false;
			}
			if (canOpen && canClose) {
				canOpen = isLastPunctChar;
				canClose = isNextPunctChar;
			}
			if (!canOpen && !canClose) {
				if (isSingle) addReplacement(replacements, i, t.index, APOSTROPHE);
				continue;
			}
			if (canClose) {
				j = isSingle ? heads.single : heads.double;
				if (j >= 0 && stack[j].level === thisLevel) {
					const item = stack[j];
					let openQuote;
					let closeQuote;
					if (isSingle) {
						openQuote = state.md.options.quotes[2];
						closeQuote = state.md.options.quotes[3];
					} else {
						openQuote = state.md.options.quotes[0];
						closeQuote = state.md.options.quotes[1];
					}
					addReplacement(replacements, i, t.index, closeQuote);
					addReplacement(replacements, item.tokenIdx, item.contentPos, openQuote);
					truncateStack(stack, heads, j);
					continue OUTER;
				}
			}
			if (canOpen) {
				if (stack.length >= MAX_OPENERS) return;
				stack.push({
					tokenIdx: i,
					contentPos: t.index,
					isSingleQuote: isSingle,
					level: thisLevel,
					prevSameQuoteIdx: isSingle ? heads.single : heads.double
				});
				if (isSingle) heads.single = stack.length - 1;
				else heads.double = stack.length - 1;
			} else if (canClose && isSingle) addReplacement(replacements, i, t.index, APOSTROPHE);
		}
	}
	Object.keys(replacements).forEach(function(tokenIdx) {
		tokens[tokenIdx].content = applyReplacements(tokens[tokenIdx].content, replacements[tokenIdx]);
	});
}
function smartquotes(state) {
	if (!state.md.options.typographer) return;
	for (let blkIdx = state.tokens.length - 1; blkIdx >= 0; blkIdx--) {
		if (state.tokens[blkIdx].type !== "inline" || !QUOTE_TEST_RE.test(state.tokens[blkIdx].content)) continue;
		process_inlines(state.tokens[blkIdx].children, state);
	}
}
//#endregion
//#region node_modules/markdown-it/lib/rules_core/text_join.mjs
function text_join(state) {
	let curr, last;
	const blockTokens = state.tokens;
	const l = blockTokens.length;
	for (let j = 0; j < l; j++) {
		if (blockTokens[j].type !== "inline") continue;
		const tokens = blockTokens[j].children;
		const max = tokens.length;
		for (curr = 0; curr < max; curr++) if (tokens[curr].type === "text_special") tokens[curr].type = "text";
		for (curr = last = 0; curr < max; curr++) if (tokens[curr].type === "text" && curr + 1 < max && tokens[curr + 1].type === "text") tokens[curr + 1].content = tokens[curr].content + tokens[curr + 1].content;
		else {
			if (curr !== last) tokens[last] = tokens[curr];
			last++;
		}
		if (curr !== last) tokens.length = last;
	}
}
//#endregion
//#region node_modules/markdown-it/lib/parser_core.mjs
/** internal
* class Core
*
* Top-level rules executor. Glues block/inline parsers and does intermediate
* transformations.
**/
var _rules$2 = [
	["normalize", normalize],
	["block", block],
	["inline", inline],
	["linkify", linkify$1],
	["replacements", replace],
	["smartquotes", smartquotes],
	["text_join", text_join]
];
/**
* new Core()
**/
function Core() {
	/**
	* Core#ruler -> Ruler
	*
	* [[Ruler]] instance. Keep configuration of core rules.
	**/
	this.ruler = new Ruler();
	for (let i = 0; i < _rules$2.length; i++) this.ruler.push(_rules$2[i][0], _rules$2[i][1]);
}
/**
* Core.process(state)
*
* Executes core chain rules.
**/
Core.prototype.process = function(state) {
	const rules = this.ruler.getRules("");
	for (let i = 0, l = rules.length; i < l; i++) rules[i](state);
};
Core.prototype.State = StateCore;
//#endregion
//#region node_modules/markdown-it/lib/rules_block/state_block.mjs
function StateBlock(src, md, env, tokens) {
	this.src = src;
	this.md = md;
	this.env = env;
	this.tokens = tokens;
	this.bMarks = [];
	this.eMarks = [];
	this.tShift = [];
	this.sCount = [];
	this.bsCount = [];
	this.blkIndent = 0;
	this.line = 0;
	this.lineMax = 0;
	this.tight = false;
	this.ddIndent = -1;
	this.listIndent = -1;
	this.parentType = "root";
	this.level = 0;
	const s = this.src;
	for (let start = 0, pos = 0, indent = 0, offset = 0, len = s.length, indent_found = false; pos < len; pos++) {
		const ch = s.charCodeAt(pos);
		if (!indent_found) if (isSpace(ch)) {
			indent++;
			if (ch === 9) offset += 4 - offset % 4;
			else offset++;
			continue;
		} else indent_found = true;
		if (ch === 10 || pos === len - 1) {
			if (ch !== 10) pos++;
			this.bMarks.push(start);
			this.eMarks.push(pos);
			this.tShift.push(indent);
			this.sCount.push(offset);
			this.bsCount.push(0);
			indent_found = false;
			indent = 0;
			offset = 0;
			start = pos + 1;
		}
	}
	this.bMarks.push(s.length);
	this.eMarks.push(s.length);
	this.tShift.push(0);
	this.sCount.push(0);
	this.bsCount.push(0);
	this.lineMax = this.bMarks.length - 1;
}
StateBlock.prototype.push = function(type, tag, nesting) {
	const token = new Token(type, tag, nesting);
	token.block = true;
	if (nesting < 0) this.level--;
	token.level = this.level;
	if (nesting > 0) this.level++;
	this.tokens.push(token);
	return token;
};
StateBlock.prototype.isEmpty = function isEmpty(line) {
	return this.bMarks[line] + this.tShift[line] >= this.eMarks[line];
};
StateBlock.prototype.skipEmptyLines = function skipEmptyLines(from) {
	for (let max = this.lineMax; from < max; from++) if (this.bMarks[from] + this.tShift[from] < this.eMarks[from]) break;
	return from;
};
StateBlock.prototype.skipSpaces = function skipSpaces(pos) {
	for (let max = this.src.length; pos < max; pos++) if (!isSpace(this.src.charCodeAt(pos))) break;
	return pos;
};
StateBlock.prototype.skipSpacesBack = function skipSpacesBack(pos, min) {
	if (pos <= min) return pos;
	while (pos > min) if (!isSpace(this.src.charCodeAt(--pos))) return pos + 1;
	return pos;
};
StateBlock.prototype.skipChars = function skipChars(pos, code) {
	for (let max = this.src.length; pos < max; pos++) if (this.src.charCodeAt(pos) !== code) break;
	return pos;
};
StateBlock.prototype.skipCharsBack = function skipCharsBack(pos, code, min) {
	if (pos <= min) return pos;
	while (pos > min) if (code !== this.src.charCodeAt(--pos)) return pos + 1;
	return pos;
};
StateBlock.prototype.getLines = function getLines(begin, end, indent, keepLastLF) {
	if (begin >= end) return "";
	const queue = new Array(end - begin);
	for (let i = 0, line = begin; line < end; line++, i++) {
		let lineIndent = 0;
		const lineStart = this.bMarks[line];
		let first = lineStart;
		let last;
		if (line + 1 < end || keepLastLF) last = this.eMarks[line] + 1;
		else last = this.eMarks[line];
		while (first < last && lineIndent < indent) {
			const ch = this.src.charCodeAt(first);
			if (isSpace(ch)) if (ch === 9) lineIndent += 4 - (lineIndent + this.bsCount[line]) % 4;
			else lineIndent++;
			else if (first - lineStart < this.tShift[line]) lineIndent++;
			else break;
			first++;
		}
		if (lineIndent > indent) queue[i] = new Array(lineIndent - indent + 1).join(" ") + this.src.slice(first, last);
		else queue[i] = this.src.slice(first, last);
	}
	return queue.join("");
};
StateBlock.prototype.Token = Token;
//#endregion
//#region node_modules/markdown-it/lib/rules_block/table.mjs
var MAX_AUTOCOMPLETED_CELLS = 65536;
function getLine(state, line) {
	const pos = state.bMarks[line] + state.tShift[line];
	const max = state.eMarks[line];
	return state.src.slice(pos, max);
}
function escapedSplit(str) {
	const result = [];
	const max = str.length;
	let pos = 0;
	let ch = str.charCodeAt(pos);
	let isEscaped = false;
	let lastPos = 0;
	let current = "";
	while (pos < max) {
		if (ch === 124) if (!isEscaped) {
			result.push(current + str.substring(lastPos, pos));
			current = "";
			lastPos = pos + 1;
		} else {
			current += str.substring(lastPos, pos - 1);
			lastPos = pos;
		}
		isEscaped = ch === 92;
		pos++;
		ch = str.charCodeAt(pos);
	}
	result.push(current + str.substring(lastPos));
	return result;
}
function table(state, startLine, endLine, silent) {
	if (startLine + 2 > endLine) return false;
	let nextLine = startLine + 1;
	if (state.sCount[nextLine] < state.blkIndent) return false;
	if (state.sCount[nextLine] - state.blkIndent >= 4) return false;
	let pos = state.bMarks[nextLine] + state.tShift[nextLine];
	if (pos >= state.eMarks[nextLine]) return false;
	const firstCh = state.src.charCodeAt(pos++);
	if (firstCh !== 124 && firstCh !== 45 && firstCh !== 58) return false;
	if (pos >= state.eMarks[nextLine]) return false;
	const secondCh = state.src.charCodeAt(pos++);
	if (secondCh !== 124 && secondCh !== 45 && secondCh !== 58 && !isSpace(secondCh)) return false;
	if (firstCh === 45 && isSpace(secondCh)) return false;
	while (pos < state.eMarks[nextLine]) {
		const ch = state.src.charCodeAt(pos);
		if (ch !== 124 && ch !== 45 && ch !== 58 && !isSpace(ch)) return false;
		pos++;
	}
	let lineText = getLine(state, startLine + 1);
	let columns = lineText.split("|");
	const aligns = [];
	for (let i = 0; i < columns.length; i++) {
		const t = columns[i].trim();
		if (!t) if (i === 0 || i === columns.length - 1) continue;
		else return false;
		if (!/^:?-+:?$/.test(t)) return false;
		if (t.charCodeAt(t.length - 1) === 58) aligns.push(t.charCodeAt(0) === 58 ? "center" : "right");
		else if (t.charCodeAt(0) === 58) aligns.push("left");
		else aligns.push("");
	}
	lineText = getLine(state, startLine).trim();
	if (lineText.indexOf("|") === -1) return false;
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	columns = escapedSplit(lineText);
	if (columns.length && columns[0] === "") columns.shift();
	if (columns.length && columns[columns.length - 1] === "") columns.pop();
	const columnCount = columns.length;
	if (columnCount === 0 || columnCount !== aligns.length) return false;
	if (silent) return true;
	const oldParentType = state.parentType;
	state.parentType = "table";
	const terminatorRules = state.md.block.ruler.getRules("blockquote");
	const token_to = state.push("table_open", "table", 1);
	const tableLines = [startLine, 0];
	token_to.map = tableLines;
	const token_tho = state.push("thead_open", "thead", 1);
	token_tho.map = [startLine, startLine + 1];
	const token_htro = state.push("tr_open", "tr", 1);
	token_htro.map = [startLine, startLine + 1];
	for (let i = 0; i < columns.length; i++) {
		const token_ho = state.push("th_open", "th", 1);
		if (aligns[i]) token_ho.attrs = [["style", "text-align:" + aligns[i]]];
		const token_il = state.push("inline", "", 0);
		token_il.content = columns[i].trim();
		token_il.children = [];
		state.push("th_close", "th", -1);
	}
	state.push("tr_close", "tr", -1);
	state.push("thead_close", "thead", -1);
	let tbodyLines;
	let autocompletedCells = 0;
	for (nextLine = startLine + 2; nextLine < endLine; nextLine++) {
		if (state.sCount[nextLine] < state.blkIndent) break;
		let terminate = false;
		for (let i = 0, l = terminatorRules.length; i < l; i++) if (terminatorRules[i](state, nextLine, endLine, true)) {
			terminate = true;
			break;
		}
		if (terminate) break;
		lineText = getLine(state, nextLine).trim();
		if (!lineText) break;
		if (state.sCount[nextLine] - state.blkIndent >= 4) break;
		columns = escapedSplit(lineText);
		if (columns.length && columns[0] === "") columns.shift();
		if (columns.length && columns[columns.length - 1] === "") columns.pop();
		autocompletedCells += columnCount - columns.length;
		if (autocompletedCells > MAX_AUTOCOMPLETED_CELLS) break;
		if (nextLine === startLine + 2) {
			const token_tbo = state.push("tbody_open", "tbody", 1);
			token_tbo.map = tbodyLines = [startLine + 2, 0];
		}
		const token_tro = state.push("tr_open", "tr", 1);
		token_tro.map = [nextLine, nextLine + 1];
		for (let i = 0; i < columnCount; i++) {
			const token_tdo = state.push("td_open", "td", 1);
			if (aligns[i]) token_tdo.attrs = [["style", "text-align:" + aligns[i]]];
			const token_il = state.push("inline", "", 0);
			token_il.content = columns[i] ? columns[i].trim() : "";
			token_il.children = [];
			state.push("td_close", "td", -1);
		}
		state.push("tr_close", "tr", -1);
	}
	if (tbodyLines) {
		state.push("tbody_close", "tbody", -1);
		tbodyLines[1] = nextLine;
	}
	state.push("table_close", "table", -1);
	tableLines[1] = nextLine;
	state.parentType = oldParentType;
	state.line = nextLine;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/code.mjs
function code(state, startLine, endLine) {
	if (state.sCount[startLine] - state.blkIndent < 4) return false;
	let nextLine = startLine + 1;
	let last = nextLine;
	while (nextLine < endLine) {
		if (state.isEmpty(nextLine)) {
			nextLine++;
			continue;
		}
		if (state.sCount[nextLine] - state.blkIndent >= 4) {
			nextLine++;
			last = nextLine;
			continue;
		}
		break;
	}
	state.line = last;
	const token = state.push("code_block", "code", 0);
	token.content = state.getLines(startLine, last, 4 + state.blkIndent, false) + "\n";
	token.map = [startLine, state.line];
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/fence.mjs
function fence(state, startLine, endLine, silent) {
	let pos = state.bMarks[startLine] + state.tShift[startLine];
	let max = state.eMarks[startLine];
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	if (pos + 3 > max) return false;
	const marker = state.src.charCodeAt(pos);
	if (marker !== 126 && marker !== 96) return false;
	let mem = pos;
	pos = state.skipChars(pos, marker);
	let len = pos - mem;
	if (len < 3) return false;
	const markup = state.src.slice(mem, pos);
	const params = state.src.slice(pos, max);
	if (marker === 96) {
		if (params.indexOf(String.fromCharCode(marker)) >= 0) return false;
	}
	if (silent) return true;
	let nextLine = startLine;
	let haveEndMarker = false;
	for (;;) {
		nextLine++;
		if (nextLine >= endLine) break;
		pos = mem = state.bMarks[nextLine] + state.tShift[nextLine];
		max = state.eMarks[nextLine];
		if (pos < max && state.sCount[nextLine] < state.blkIndent) break;
		if (state.src.charCodeAt(pos) !== marker) continue;
		if (state.sCount[nextLine] - state.blkIndent >= 4) continue;
		pos = state.skipChars(pos, marker);
		if (pos - mem < len) continue;
		pos = state.skipSpaces(pos);
		if (pos < max) continue;
		haveEndMarker = true;
		break;
	}
	len = state.sCount[startLine];
	state.line = nextLine + (haveEndMarker ? 1 : 0);
	const token = state.push("fence", "code", 0);
	token.info = params;
	token.content = state.getLines(startLine + 1, nextLine, len, true);
	token.markup = markup;
	token.map = [startLine, state.line];
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/blockquote.mjs
function blockquote(state, startLine, endLine, silent) {
	let pos = state.bMarks[startLine] + state.tShift[startLine];
	let max = state.eMarks[startLine];
	const oldLineMax = state.lineMax;
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	if (state.src.charCodeAt(pos) !== 62) return false;
	if (silent) return true;
	const oldBMarks = [];
	const oldBSCount = [];
	const oldSCount = [];
	const oldTShift = [];
	const terminatorRules = state.md.block.ruler.getRules("blockquote");
	const oldParentType = state.parentType;
	state.parentType = "blockquote";
	let lastLineEmpty = false;
	let nextLine;
	for (nextLine = startLine; nextLine < endLine; nextLine++) {
		const isOutdented = state.sCount[nextLine] < state.blkIndent;
		pos = state.bMarks[nextLine] + state.tShift[nextLine];
		max = state.eMarks[nextLine];
		if (pos >= max) break;
		if (state.src.charCodeAt(pos++) === 62 && !isOutdented) {
			let initial = state.sCount[nextLine] + 1;
			let spaceAfterMarker;
			let adjustTab;
			if (state.src.charCodeAt(pos) === 32) {
				pos++;
				initial++;
				adjustTab = false;
				spaceAfterMarker = true;
			} else if (state.src.charCodeAt(pos) === 9) {
				spaceAfterMarker = true;
				if ((state.bsCount[nextLine] + initial) % 4 === 3) {
					pos++;
					initial++;
					adjustTab = false;
				} else adjustTab = true;
			} else spaceAfterMarker = false;
			let offset = initial;
			oldBMarks.push(state.bMarks[nextLine]);
			state.bMarks[nextLine] = pos;
			while (pos < max) {
				const ch = state.src.charCodeAt(pos);
				if (isSpace(ch)) if (ch === 9) offset += 4 - (offset + state.bsCount[nextLine] + (adjustTab ? 1 : 0)) % 4;
				else offset++;
				else break;
				pos++;
			}
			lastLineEmpty = pos >= max;
			oldBSCount.push(state.bsCount[nextLine]);
			state.bsCount[nextLine] = state.sCount[nextLine] + 1 + (spaceAfterMarker ? 1 : 0);
			oldSCount.push(state.sCount[nextLine]);
			state.sCount[nextLine] = offset - initial;
			oldTShift.push(state.tShift[nextLine]);
			state.tShift[nextLine] = pos - state.bMarks[nextLine];
			continue;
		}
		if (lastLineEmpty) break;
		let terminate = false;
		for (let i = 0, l = terminatorRules.length; i < l; i++) if (terminatorRules[i](state, nextLine, endLine, true)) {
			terminate = true;
			break;
		}
		if (terminate) {
			state.lineMax = nextLine;
			if (state.blkIndent !== 0) {
				oldBMarks.push(state.bMarks[nextLine]);
				oldBSCount.push(state.bsCount[nextLine]);
				oldTShift.push(state.tShift[nextLine]);
				oldSCount.push(state.sCount[nextLine]);
				state.sCount[nextLine] -= state.blkIndent;
			}
			break;
		}
		oldBMarks.push(state.bMarks[nextLine]);
		oldBSCount.push(state.bsCount[nextLine]);
		oldTShift.push(state.tShift[nextLine]);
		oldSCount.push(state.sCount[nextLine]);
		state.sCount[nextLine] = -1;
	}
	const oldIndent = state.blkIndent;
	state.blkIndent = 0;
	const token_o = state.push("blockquote_open", "blockquote", 1);
	token_o.markup = ">";
	const lines = [startLine, 0];
	token_o.map = lines;
	state.md.block.tokenize(state, startLine, nextLine);
	const token_c = state.push("blockquote_close", "blockquote", -1);
	token_c.markup = ">";
	state.lineMax = oldLineMax;
	state.parentType = oldParentType;
	lines[1] = state.line;
	for (let i = 0; i < oldTShift.length; i++) {
		state.bMarks[i + startLine] = oldBMarks[i];
		state.tShift[i + startLine] = oldTShift[i];
		state.sCount[i + startLine] = oldSCount[i];
		state.bsCount[i + startLine] = oldBSCount[i];
	}
	state.blkIndent = oldIndent;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/hr.mjs
function hr(state, startLine, endLine, silent) {
	const max = state.eMarks[startLine];
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	let pos = state.bMarks[startLine] + state.tShift[startLine];
	const marker = state.src.charCodeAt(pos++);
	if (marker !== 42 && marker !== 45 && marker !== 95) return false;
	let cnt = 1;
	while (pos < max) {
		const ch = state.src.charCodeAt(pos++);
		if (ch !== marker && !isSpace(ch)) return false;
		if (ch === marker) cnt++;
	}
	if (cnt < 3) return false;
	if (silent) return true;
	state.line = startLine + 1;
	const token = state.push("hr", "hr", 0);
	token.map = [startLine, state.line];
	token.markup = Array(cnt + 1).join(String.fromCharCode(marker));
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/list.mjs
function skipBulletListMarker(state, startLine) {
	const max = state.eMarks[startLine];
	let pos = state.bMarks[startLine] + state.tShift[startLine];
	const marker = state.src.charCodeAt(pos++);
	if (marker !== 42 && marker !== 45 && marker !== 43) return -1;
	if (pos < max) {
		if (!isSpace(state.src.charCodeAt(pos))) return -1;
	}
	return pos;
}
function skipOrderedListMarker(state, startLine) {
	const start = state.bMarks[startLine] + state.tShift[startLine];
	const max = state.eMarks[startLine];
	let pos = start;
	if (pos + 1 >= max) return -1;
	let ch = state.src.charCodeAt(pos++);
	if (ch < 48 || ch > 57) return -1;
	for (;;) {
		if (pos >= max) return -1;
		ch = state.src.charCodeAt(pos++);
		if (ch >= 48 && ch <= 57) {
			if (pos - start >= 10) return -1;
			continue;
		}
		if (ch === 41 || ch === 46) break;
		return -1;
	}
	if (pos < max) {
		ch = state.src.charCodeAt(pos);
		if (!isSpace(ch)) return -1;
	}
	return pos;
}
function markTightParagraphs(state, idx) {
	const level = state.level + 2;
	for (let i = idx + 2, l = state.tokens.length - 2; i < l; i++) if (state.tokens[i].level === level && state.tokens[i].type === "paragraph_open") {
		state.tokens[i + 2].hidden = true;
		state.tokens[i].hidden = true;
		i += 2;
	}
}
function list$1(state, startLine, endLine, silent) {
	let max, pos, start, token;
	let nextLine = startLine;
	let tight = true;
	if (state.sCount[nextLine] - state.blkIndent >= 4) return false;
	if (state.listIndent >= 0 && state.sCount[nextLine] - state.listIndent >= 4 && state.sCount[nextLine] < state.blkIndent) return false;
	let isTerminatingParagraph = false;
	if (silent && state.parentType === "paragraph") {
		if (state.sCount[nextLine] >= state.blkIndent) isTerminatingParagraph = true;
	}
	let isOrdered;
	let markerValue;
	let posAfterMarker;
	if ((posAfterMarker = skipOrderedListMarker(state, nextLine)) >= 0) {
		isOrdered = true;
		start = state.bMarks[nextLine] + state.tShift[nextLine];
		markerValue = Number(state.src.slice(start, posAfterMarker - 1));
		if (isTerminatingParagraph && markerValue !== 1) return false;
	} else if ((posAfterMarker = skipBulletListMarker(state, nextLine)) >= 0) isOrdered = false;
	else return false;
	if (isTerminatingParagraph) {
		if (state.skipSpaces(posAfterMarker) >= state.eMarks[nextLine]) return false;
	}
	if (silent) return true;
	const markerCharCode = state.src.charCodeAt(posAfterMarker - 1);
	const listTokIdx = state.tokens.length;
	if (isOrdered) {
		token = state.push("ordered_list_open", "ol", 1);
		if (markerValue !== 1) token.attrs = [["start", markerValue]];
	} else token = state.push("bullet_list_open", "ul", 1);
	const listLines = [nextLine, 0];
	token.map = listLines;
	token.markup = String.fromCharCode(markerCharCode);
	let prevEmptyEnd = false;
	const terminatorRules = state.md.block.ruler.getRules("list");
	const oldParentType = state.parentType;
	state.parentType = "list";
	while (nextLine < endLine) {
		pos = posAfterMarker;
		max = state.eMarks[nextLine];
		const initial = state.sCount[nextLine] + posAfterMarker - (state.bMarks[nextLine] + state.tShift[nextLine]);
		let offset = initial;
		while (pos < max) {
			const ch = state.src.charCodeAt(pos);
			if (ch === 9) offset += 4 - (offset + state.bsCount[nextLine]) % 4;
			else if (ch === 32) offset++;
			else break;
			pos++;
		}
		const contentStart = pos;
		let indentAfterMarker;
		if (contentStart >= max) indentAfterMarker = 1;
		else indentAfterMarker = offset - initial;
		if (indentAfterMarker > 4) indentAfterMarker = 1;
		const indent = initial + indentAfterMarker;
		token = state.push("list_item_open", "li", 1);
		token.markup = String.fromCharCode(markerCharCode);
		const itemLines = [nextLine, 0];
		token.map = itemLines;
		if (isOrdered) token.info = state.src.slice(start, posAfterMarker - 1);
		const oldTight = state.tight;
		const oldTShift = state.tShift[nextLine];
		const oldSCount = state.sCount[nextLine];
		const oldListIndent = state.listIndent;
		state.listIndent = state.blkIndent;
		state.blkIndent = indent;
		state.tight = true;
		state.tShift[nextLine] = contentStart - state.bMarks[nextLine];
		state.sCount[nextLine] = offset;
		if (contentStart >= max && state.isEmpty(nextLine + 1)) state.line = Math.min(state.line + 2, endLine);
		else state.md.block.tokenize(state, nextLine, endLine, true);
		if (!state.tight || prevEmptyEnd) tight = false;
		prevEmptyEnd = state.line - nextLine > 1 && state.isEmpty(state.line - 1);
		state.blkIndent = state.listIndent;
		state.listIndent = oldListIndent;
		state.tShift[nextLine] = oldTShift;
		state.sCount[nextLine] = oldSCount;
		state.tight = oldTight;
		token = state.push("list_item_close", "li", -1);
		token.markup = String.fromCharCode(markerCharCode);
		nextLine = state.line;
		itemLines[1] = nextLine;
		if (nextLine >= endLine) break;
		if (state.sCount[nextLine] < state.blkIndent) break;
		if (state.sCount[nextLine] - state.blkIndent >= 4) break;
		let terminate = false;
		for (let i = 0, l = terminatorRules.length; i < l; i++) if (terminatorRules[i](state, nextLine, endLine, true)) {
			terminate = true;
			break;
		}
		if (terminate) break;
		if (isOrdered) {
			posAfterMarker = skipOrderedListMarker(state, nextLine);
			if (posAfterMarker < 0) break;
			start = state.bMarks[nextLine] + state.tShift[nextLine];
		} else {
			posAfterMarker = skipBulletListMarker(state, nextLine);
			if (posAfterMarker < 0) break;
		}
		if (markerCharCode !== state.src.charCodeAt(posAfterMarker - 1)) break;
	}
	if (isOrdered) token = state.push("ordered_list_close", "ol", -1);
	else token = state.push("bullet_list_close", "ul", -1);
	token.markup = String.fromCharCode(markerCharCode);
	listLines[1] = nextLine;
	state.line = nextLine;
	state.parentType = oldParentType;
	if (tight) markTightParagraphs(state, listTokIdx);
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/reference.mjs
function reference(state, startLine, _endLine, silent) {
	let pos = state.bMarks[startLine] + state.tShift[startLine];
	let max = state.eMarks[startLine];
	let nextLine = startLine + 1;
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	if (state.src.charCodeAt(pos) !== 91) return false;
	function getNextLine(nextLine) {
		const endLine = state.lineMax;
		if (nextLine >= endLine || state.isEmpty(nextLine)) return null;
		let isContinuation = false;
		if (state.sCount[nextLine] - state.blkIndent > 3) isContinuation = true;
		if (state.sCount[nextLine] < 0) isContinuation = true;
		if (!isContinuation) {
			const terminatorRules = state.md.block.ruler.getRules("reference");
			const oldParentType = state.parentType;
			state.parentType = "reference";
			let terminate = false;
			for (let i = 0, l = terminatorRules.length; i < l; i++) if (terminatorRules[i](state, nextLine, endLine, true)) {
				terminate = true;
				break;
			}
			state.parentType = oldParentType;
			if (terminate) return null;
		}
		const pos = state.bMarks[nextLine] + state.tShift[nextLine];
		const max = state.eMarks[nextLine];
		return state.src.slice(pos, max + 1);
	}
	let str = state.src.slice(pos, max + 1);
	max = str.length;
	let labelEnd = -1;
	for (pos = 1; pos < max; pos++) {
		const ch = str.charCodeAt(pos);
		if (ch === 91) return false;
		else if (ch === 93) {
			labelEnd = pos;
			break;
		} else if (ch === 10) {
			const lineContent = getNextLine(nextLine);
			if (lineContent !== null) {
				str += lineContent;
				max = str.length;
				nextLine++;
			}
		} else if (ch === 92) {
			pos++;
			if (pos < max && str.charCodeAt(pos) === 10) {
				const lineContent = getNextLine(nextLine);
				if (lineContent !== null) {
					str += lineContent;
					max = str.length;
					nextLine++;
				}
			}
		}
	}
	if (labelEnd < 0 || str.charCodeAt(labelEnd + 1) !== 58) return false;
	for (pos = labelEnd + 2; pos < max; pos++) {
		const ch = str.charCodeAt(pos);
		if (ch === 10) {
			const lineContent = getNextLine(nextLine);
			if (lineContent !== null) {
				str += lineContent;
				max = str.length;
				nextLine++;
			}
		} else if (isSpace(ch)) {} else break;
	}
	const destRes = state.md.helpers.parseLinkDestination(str, pos, max);
	if (!destRes.ok) return false;
	const href = state.md.normalizeLink(destRes.str);
	if (!state.md.validateLink(href)) return false;
	pos = destRes.pos;
	const destEndPos = pos;
	const destEndLineNo = nextLine;
	const start = pos;
	for (; pos < max; pos++) {
		const ch = str.charCodeAt(pos);
		if (ch === 10) {
			const lineContent = getNextLine(nextLine);
			if (lineContent !== null) {
				str += lineContent;
				max = str.length;
				nextLine++;
			}
		} else if (isSpace(ch)) {} else break;
	}
	let titleRes = state.md.helpers.parseLinkTitle(str, pos, max);
	while (titleRes.can_continue) {
		const lineContent = getNextLine(nextLine);
		if (lineContent === null) break;
		str += lineContent;
		pos = max;
		max = str.length;
		nextLine++;
		titleRes = state.md.helpers.parseLinkTitle(str, pos, max, titleRes);
	}
	let title;
	if (pos < max && start !== pos && titleRes.ok) {
		title = titleRes.str;
		pos = titleRes.pos;
	} else {
		title = "";
		pos = destEndPos;
		nextLine = destEndLineNo;
	}
	while (pos < max) {
		if (!isSpace(str.charCodeAt(pos))) break;
		pos++;
	}
	if (pos < max && str.charCodeAt(pos) !== 10) {
		if (title) {
			title = "";
			pos = destEndPos;
			nextLine = destEndLineNo;
			while (pos < max) {
				if (!isSpace(str.charCodeAt(pos))) break;
				pos++;
			}
		}
	}
	if (pos < max && str.charCodeAt(pos) !== 10) return false;
	const label = normalizeReference(str.slice(1, labelEnd));
	if (!label) return false;
	/* istanbul ignore if */
	if (silent) return true;
	if (typeof state.env.references === "undefined") state.env.references = {};
	if (typeof state.env.references[label] === "undefined") state.env.references[label] = {
		title,
		href
	};
	state.line = nextLine;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/common/html_blocks.mjs
var html_blocks_default = [
	"address",
	"article",
	"aside",
	"base",
	"basefont",
	"blockquote",
	"body",
	"caption",
	"center",
	"col",
	"colgroup",
	"dd",
	"details",
	"dialog",
	"dir",
	"div",
	"dl",
	"dt",
	"fieldset",
	"figcaption",
	"figure",
	"footer",
	"form",
	"frame",
	"frameset",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"head",
	"header",
	"hr",
	"html",
	"iframe",
	"legend",
	"li",
	"link",
	"main",
	"menu",
	"menuitem",
	"nav",
	"noframes",
	"ol",
	"optgroup",
	"option",
	"p",
	"param",
	"search",
	"section",
	"summary",
	"table",
	"tbody",
	"td",
	"tfoot",
	"th",
	"thead",
	"title",
	"tr",
	"track",
	"ul"
];
//#endregion
//#region node_modules/markdown-it/lib/common/html_re.mjs
var HTML_TAG_RE = /* @__PURE__ */ new RegExp("^(?:<[A-Za-z][A-Za-z0-9\\-]*(?:\\s+[a-zA-Z_:][a-zA-Z0-9:._-]*(?:\\s*=\\s*(?:[^\"'=<>`\\x00-\\x20]+|'[^']*'|\"[^\"]*\"))?)*\\s*\\/?>|<\\/[A-Za-z][A-Za-z0-9\\-]*\\s*>|<!---?>|<!--(?:[^-]|-[^-]|--[^>])*-->|<[?][\\s\\S]*?[?]>|<![A-Za-z][^>]*>|<!\\[CDATA\\[[\\s\\S]*?\\]\\]>)");
var HTML_OPEN_CLOSE_TAG_RE = /* @__PURE__ */ new RegExp("^(?:<[A-Za-z][A-Za-z0-9\\-]*(?:\\s+[a-zA-Z_:][a-zA-Z0-9:._-]*(?:\\s*=\\s*(?:[^\"'=<>`\\x00-\\x20]+|'[^']*'|\"[^\"]*\"))?)*\\s*\\/?>|<\\/[A-Za-z][A-Za-z0-9\\-]*\\s*>)");
//#endregion
//#region node_modules/markdown-it/lib/rules_block/html_block.mjs
var HTML_SEQUENCES = [
	[
		/^<(script|pre|style|textarea)(?=(\s|>|$))/i,
		/<\/(script|pre|style|textarea)>/i,
		true
	],
	[
		/^<!--/,
		/-->/,
		true
	],
	[
		/^<\?/,
		/\?>/,
		true
	],
	[
		/^<![A-Za-z]/,
		/>/,
		true
	],
	[
		/^<!\[CDATA\[/,
		/\]\]>/,
		true
	],
	[
		new RegExp("^</?(" + html_blocks_default.join("|") + ")(?=(\\s|/?>|$))", "i"),
		/^$/,
		true
	],
	[
		new RegExp(HTML_OPEN_CLOSE_TAG_RE.source + "\\s*$"),
		/^$/,
		false
	]
];
function html_block(state, startLine, endLine, silent) {
	let pos = state.bMarks[startLine] + state.tShift[startLine];
	let max = state.eMarks[startLine];
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	if (!state.md.options.html) return false;
	if (state.src.charCodeAt(pos) !== 60) return false;
	let lineText = state.src.slice(pos, max);
	let i = 0;
	for (; i < HTML_SEQUENCES.length; i++) if (HTML_SEQUENCES[i][0].test(lineText)) break;
	if (i === HTML_SEQUENCES.length) return false;
	if (silent) return HTML_SEQUENCES[i][2];
	let nextLine = startLine + 1;
	const endsOnBlankLine = HTML_SEQUENCES[i][1].test("");
	if (!HTML_SEQUENCES[i][1].test(lineText)) for (; nextLine < endLine; nextLine++) {
		if (state.sCount[nextLine] < state.blkIndent) {
			if (endsOnBlankLine || !state.isEmpty(nextLine)) break;
		}
		pos = state.bMarks[nextLine] + state.tShift[nextLine];
		max = state.eMarks[nextLine];
		lineText = state.src.slice(pos, max);
		if (HTML_SEQUENCES[i][1].test(lineText)) {
			if (lineText.length !== 0) nextLine++;
			break;
		}
	}
	state.line = nextLine;
	const token = state.push("html_block", "", 0);
	token.map = [startLine, nextLine];
	token.content = state.getLines(startLine, nextLine, state.blkIndent, true);
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/heading.mjs
function heading(state, startLine, endLine, silent) {
	let pos = state.bMarks[startLine] + state.tShift[startLine];
	let max = state.eMarks[startLine];
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	let ch = state.src.charCodeAt(pos);
	if (ch !== 35 || pos >= max) return false;
	let level = 1;
	ch = state.src.charCodeAt(++pos);
	while (ch === 35 && pos < max && level <= 6) {
		level++;
		ch = state.src.charCodeAt(++pos);
	}
	if (level > 6 || pos < max && !isSpace(ch)) return false;
	if (silent) return true;
	max = state.skipSpacesBack(max, pos);
	const tmp = state.skipCharsBack(max, 35, pos);
	if (tmp > pos && isSpace(state.src.charCodeAt(tmp - 1))) max = tmp;
	state.line = startLine + 1;
	const token_o = state.push("heading_open", "h" + String(level), 1);
	token_o.markup = "########".slice(0, level);
	token_o.map = [startLine, state.line];
	const token_i = state.push("inline", "", 0);
	token_i.content = asciiTrim(state.src.slice(pos, max));
	token_i.map = [startLine, state.line];
	token_i.children = [];
	const token_c = state.push("heading_close", "h" + String(level), -1);
	token_c.markup = "########".slice(0, level);
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/lheading.mjs
function lheading(state, startLine, endLine) {
	const terminatorRules = state.md.block.ruler.getRules("paragraph");
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	const oldParentType = state.parentType;
	state.parentType = "paragraph";
	let level = 0;
	let marker;
	let nextLine = startLine + 1;
	for (; nextLine < endLine && !state.isEmpty(nextLine); nextLine++) {
		if (state.sCount[nextLine] - state.blkIndent > 3) continue;
		if (state.sCount[nextLine] >= state.blkIndent) {
			let pos = state.bMarks[nextLine] + state.tShift[nextLine];
			const max = state.eMarks[nextLine];
			if (pos < max) {
				marker = state.src.charCodeAt(pos);
				if (marker === 45 || marker === 61) {
					pos = state.skipChars(pos, marker);
					pos = state.skipSpaces(pos);
					if (pos >= max) {
						level = marker === 61 ? 1 : 2;
						break;
					}
				}
			}
		}
		if (state.sCount[nextLine] < 0) continue;
		let terminate = false;
		for (let i = 0, l = terminatorRules.length; i < l; i++) if (terminatorRules[i](state, nextLine, endLine, true)) {
			terminate = true;
			break;
		}
		if (terminate) break;
	}
	if (!level) {
		state.parentType = oldParentType;
		return false;
	}
	const content = asciiTrim(state.getLines(startLine, nextLine, state.blkIndent, false));
	state.line = nextLine + 1;
	const token_o = state.push("heading_open", "h" + String(level), 1);
	token_o.markup = String.fromCharCode(marker);
	token_o.map = [startLine, state.line];
	const token_i = state.push("inline", "", 0);
	token_i.content = content;
	token_i.map = [startLine, state.line - 1];
	token_i.children = [];
	const token_c = state.push("heading_close", "h" + String(level), -1);
	token_c.markup = String.fromCharCode(marker);
	state.parentType = oldParentType;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_block/paragraph.mjs
function paragraph(state, startLine, endLine) {
	const terminatorRules = state.md.block.ruler.getRules("paragraph");
	const oldParentType = state.parentType;
	let nextLine = startLine + 1;
	state.parentType = "paragraph";
	for (; nextLine < endLine && !state.isEmpty(nextLine); nextLine++) {
		if (state.sCount[nextLine] - state.blkIndent > 3) continue;
		if (state.sCount[nextLine] < 0) continue;
		let terminate = false;
		for (let i = 0, l = terminatorRules.length; i < l; i++) if (terminatorRules[i](state, nextLine, endLine, true)) {
			terminate = true;
			break;
		}
		if (terminate) break;
	}
	const content = asciiTrim(state.getLines(startLine, nextLine, state.blkIndent, false));
	state.line = nextLine;
	const token_o = state.push("paragraph_open", "p", 1);
	token_o.map = [startLine, state.line];
	const token_i = state.push("inline", "", 0);
	token_i.content = content;
	token_i.map = [startLine, state.line];
	token_i.children = [];
	state.push("paragraph_close", "p", -1);
	state.parentType = oldParentType;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/parser_block.mjs
/** internal
* class ParserBlock
*
* Block-level tokenizer.
**/
var _rules$1 = [
	[
		"table",
		table,
		["paragraph", "reference"]
	],
	["code", code],
	[
		"fence",
		fence,
		[
			"paragraph",
			"reference",
			"blockquote",
			"list"
		]
	],
	[
		"blockquote",
		blockquote,
		[
			"paragraph",
			"reference",
			"blockquote",
			"list"
		]
	],
	[
		"hr",
		hr,
		[
			"paragraph",
			"reference",
			"blockquote",
			"list"
		]
	],
	[
		"list",
		list$1,
		[
			"paragraph",
			"reference",
			"blockquote"
		]
	],
	["reference", reference],
	[
		"html_block",
		html_block,
		[
			"paragraph",
			"reference",
			"blockquote"
		]
	],
	[
		"heading",
		heading,
		[
			"paragraph",
			"reference",
			"blockquote"
		]
	],
	["lheading", lheading],
	["paragraph", paragraph]
];
/**
* new ParserBlock()
**/
function ParserBlock() {
	/**
	* ParserBlock#ruler -> Ruler
	*
	* [[Ruler]] instance. Keep configuration of block rules.
	**/
	this.ruler = new Ruler();
	for (let i = 0; i < _rules$1.length; i++) this.ruler.push(_rules$1[i][0], _rules$1[i][1], { alt: (_rules$1[i][2] || []).slice() });
}
ParserBlock.prototype.tokenize = function(state, startLine, endLine) {
	const rules = this.ruler.getRules("");
	const len = rules.length;
	const maxNesting = state.md.options.maxNesting;
	let line = startLine;
	let hasEmptyLines = false;
	while (line < endLine) {
		state.line = line = state.skipEmptyLines(line);
		if (line >= endLine) break;
		if (state.sCount[line] < state.blkIndent) break;
		if (state.level >= maxNesting) {
			state.line = endLine;
			break;
		}
		const prevLine = state.line;
		let ok = false;
		for (let i = 0; i < len; i++) {
			ok = rules[i](state, line, endLine, false);
			if (ok) {
				if (prevLine >= state.line) throw new Error("block rule didn't increment state.line");
				break;
			}
		}
		if (!ok) throw new Error("none of the block rules matched");
		state.tight = !hasEmptyLines;
		if (state.isEmpty(state.line - 1)) hasEmptyLines = true;
		line = state.line;
		if (line < endLine && state.isEmpty(line)) {
			hasEmptyLines = true;
			line++;
			state.line = line;
		}
	}
};
/**
* ParserBlock.parse(str, md, env, outTokens)
*
* Process input string and push block tokens into `outTokens`
**/
ParserBlock.prototype.parse = function(src, md, env, outTokens) {
	if (!src) return;
	const state = new this.State(src, md, env, outTokens);
	this.tokenize(state, state.line, state.lineMax);
};
ParserBlock.prototype.State = StateBlock;
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/state_inline.mjs
function StateInline(src, md, env, outTokens) {
	this.src = src;
	this.env = env;
	this.md = md;
	this.tokens = outTokens;
	this.tokens_meta = Array(outTokens.length);
	this.pos = 0;
	this.posMax = this.src.length;
	this.level = 0;
	this.pending = "";
	this.pendingLevel = 0;
	this.cache = {};
	this.delimiters = [];
	this._prev_delimiters = [];
	this.backticks = {};
	this.backticksScanned = false;
	this.linkLevel = 0;
}
StateInline.prototype.pushPending = function() {
	const token = new Token("text", "", 0);
	token.content = this.pending;
	token.level = this.pendingLevel;
	this.tokens.push(token);
	this.pending = "";
	return token;
};
StateInline.prototype.push = function(type, tag, nesting) {
	if (this.pending) this.pushPending();
	const token = new Token(type, tag, nesting);
	let token_meta = null;
	if (nesting < 0) {
		this.level--;
		this.delimiters = this._prev_delimiters.pop();
	}
	token.level = this.level;
	if (nesting > 0) {
		this.level++;
		this._prev_delimiters.push(this.delimiters);
		this.delimiters = [];
		token_meta = { delimiters: this.delimiters };
	}
	this.pendingLevel = this.level;
	this.tokens.push(token);
	this.tokens_meta.push(token_meta);
	return token;
};
StateInline.prototype.scanDelims = function(start, canSplitWord) {
	const max = this.posMax;
	const marker = this.src.charCodeAt(start);
	let lastChar;
	if (start === 0) lastChar = 32;
	else if (start === 1) {
		lastChar = this.src.charCodeAt(0);
		if ((lastChar & 63488) === 55296) lastChar = 65533;
	} else {
		lastChar = this.src.charCodeAt(start - 1);
		if ((lastChar & 64512) === 56320) {
			const highSurr = this.src.charCodeAt(start - 2);
			lastChar = (highSurr & 64512) === 55296 ? 65536 + (highSurr - 55296 << 10) + (lastChar - 56320) : 65533;
		} else if ((lastChar & 64512) === 55296) lastChar = 65533;
	}
	let pos = start;
	while (pos < max && this.src.charCodeAt(pos) === marker) pos++;
	const count = pos - start;
	let nextChar = pos < max ? this.src.charCodeAt(pos) : 32;
	if ((nextChar & 64512) === 55296) {
		const lowSurr = this.src.charCodeAt(pos + 1);
		nextChar = (lowSurr & 64512) === 56320 ? 65536 + (nextChar - 55296 << 10) + (lowSurr - 56320) : 65533;
	} else if ((nextChar & 64512) === 56320) nextChar = 65533;
	const isLastPunctChar = isMdAsciiPunct(lastChar) || isPunctCharCode(lastChar);
	const isNextPunctChar = isMdAsciiPunct(nextChar) || isPunctCharCode(nextChar);
	const isLastWhiteSpace = isWhiteSpace(lastChar);
	const isNextWhiteSpace = isWhiteSpace(nextChar);
	const left_flanking = !isNextWhiteSpace && (!isNextPunctChar || isLastWhiteSpace || isLastPunctChar);
	const right_flanking = !isLastWhiteSpace && (!isLastPunctChar || isNextWhiteSpace || isNextPunctChar);
	return {
		can_open: left_flanking && (canSplitWord || !right_flanking || isLastPunctChar),
		can_close: right_flanking && (canSplitWord || !left_flanking || isNextPunctChar),
		length: count
	};
};
StateInline.prototype.Token = Token;
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/text.mjs
function isTerminatorChar(ch) {
	switch (ch) {
		case 10:
		case 33:
		case 35:
		case 36:
		case 37:
		case 38:
		case 42:
		case 43:
		case 45:
		case 58:
		case 60:
		case 61:
		case 62:
		case 64:
		case 91:
		case 92:
		case 93:
		case 94:
		case 95:
		case 96:
		case 123:
		case 125:
		case 126: return true;
		default: return false;
	}
}
function text(state, silent) {
	let pos = state.pos;
	while (pos < state.posMax && !isTerminatorChar(state.src.charCodeAt(pos))) pos++;
	if (pos === state.pos) return false;
	if (!silent) state.pending += state.src.slice(state.pos, pos);
	state.pos = pos;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/linkify.mjs
function isAsciiAlpha(code) {
	return code >= 65 && code <= 90 || code >= 97 && code <= 122;
}
function isSchemeChar(code) {
	return code >= 65 && code <= 90 || code >= 97 && code <= 122 || code >= 48 && code <= 57 || code === 43 || code === 45 || code === 46;
}
function linkify(state, silent) {
	if (!state.md.options.linkify) return false;
	if (state.linkLevel > 0) return false;
	const pos = state.pos;
	const max = state.posMax;
	if (pos + 3 > max) return false;
	if (state.src.charCodeAt(pos) !== 58) return false;
	if (state.src.charCodeAt(pos + 1) !== 47) return false;
	if (state.src.charCodeAt(pos + 2) !== 47) return false;
	const protoMin = pos - Math.min(10, state.pending.length, pos);
	let protoStart = pos;
	while (protoStart > protoMin && isSchemeChar(state.src.charCodeAt(protoStart - 1))) protoStart--;
	if (protoStart === pos || !isAsciiAlpha(state.src.charCodeAt(protoStart))) return false;
	const protoLength = pos - protoStart;
	const link = state.md.linkify.matchAtStart(state.src.slice(protoStart));
	if (!link) return false;
	let url = link.url;
	if (url.length <= protoLength) return false;
	let urlEnd = url.length;
	while (urlEnd > 0 && url.charCodeAt(urlEnd - 1) === 42) urlEnd--;
	if (urlEnd !== url.length) url = url.slice(0, urlEnd);
	const fullUrl = state.md.normalizeLink(url);
	if (!state.md.validateLink(fullUrl)) return false;
	if (!silent) {
		state.pending = state.pending.slice(0, -protoLength);
		const token_o = state.push("link_open", "a", 1);
		token_o.attrs = [["href", fullUrl]];
		token_o.markup = "linkify";
		token_o.info = "auto";
		const token_t = state.push("text", "", 0);
		token_t.content = state.md.normalizeLinkText(url);
		const token_c = state.push("link_close", "a", -1);
		token_c.markup = "linkify";
		token_c.info = "auto";
	}
	state.pos += url.length - protoLength;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/newline.mjs
function newline(state, silent) {
	let pos = state.pos;
	if (state.src.charCodeAt(pos) !== 10) return false;
	const pmax = state.pending.length - 1;
	const max = state.posMax;
	if (!silent) if (pmax >= 0 && state.pending.charCodeAt(pmax) === 32) if (pmax >= 1 && state.pending.charCodeAt(pmax - 1) === 32) {
		let ws = pmax - 1;
		while (ws >= 1 && state.pending.charCodeAt(ws - 1) === 32) ws--;
		state.pending = state.pending.slice(0, ws);
		state.push("hardbreak", "br", 0);
	} else {
		state.pending = state.pending.slice(0, -1);
		state.push("softbreak", "br", 0);
	}
	else state.push("softbreak", "br", 0);
	pos++;
	while (pos < max && isSpace(state.src.charCodeAt(pos))) pos++;
	state.pos = pos;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/escape.mjs
var ESCAPED = [];
for (let i = 0; i < 256; i++) ESCAPED.push(0);
"\\!\"#$%&'()*+,./:;<=>?@[]^_`{|}~-".split("").forEach(function(ch) {
	ESCAPED[ch.charCodeAt(0)] = 1;
});
function escape(state, silent) {
	let pos = state.pos;
	const max = state.posMax;
	if (state.src.charCodeAt(pos) !== 92) return false;
	pos++;
	if (pos >= max) return false;
	let ch1 = state.src.charCodeAt(pos);
	if (ch1 === 10) {
		if (!silent) state.push("hardbreak", "br", 0);
		pos++;
		while (pos < max) {
			ch1 = state.src.charCodeAt(pos);
			if (!isSpace(ch1)) break;
			pos++;
		}
		state.pos = pos;
		return true;
	}
	if (ch1 === 32) {
		if (!silent) {
			const token = state.push("text_special", "", 0);
			token.content = "\\";
			token.markup = "\\";
			token.info = "escape";
		}
		state.pos = pos;
		return true;
	}
	let escapedStr = state.src[pos];
	if (ch1 >= 55296 && ch1 <= 56319 && pos + 1 < max) {
		const ch2 = state.src.charCodeAt(pos + 1);
		if (ch2 >= 56320 && ch2 <= 57343) {
			escapedStr += state.src[pos + 1];
			pos++;
		}
	}
	const origStr = "\\" + escapedStr;
	if (!silent) {
		const token = state.push("text_special", "", 0);
		if (ch1 < 256 && ESCAPED[ch1] !== 0) token.content = escapedStr;
		else token.content = origStr;
		token.markup = origStr;
		token.info = "escape";
	}
	state.pos = pos + 1;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/backticks.mjs
function backtick(state, silent) {
	let pos = state.pos;
	if (state.src.charCodeAt(pos) !== 96) return false;
	const start = pos;
	pos++;
	const max = state.posMax;
	while (pos < max && state.src.charCodeAt(pos) === 96) pos++;
	const marker = state.src.slice(start, pos);
	const openerLength = marker.length;
	if (state.backticksScanned && (state.backticks[openerLength] || 0) <= start) {
		if (!silent) state.pending += marker;
		state.pos += openerLength;
		return true;
	}
	let matchEnd = pos;
	let matchStart;
	while ((matchStart = state.src.indexOf("`", matchEnd)) !== -1) {
		matchEnd = matchStart + 1;
		while (matchEnd < max && state.src.charCodeAt(matchEnd) === 96) matchEnd++;
		const closerLength = matchEnd - matchStart;
		if (closerLength === openerLength) {
			if (!silent) {
				const token = state.push("code_inline", "code", 0);
				token.markup = marker;
				token.content = state.src.slice(pos, matchStart).replace(/\n/g, " ").replace(/^ (.+) $/, "$1");
			}
			state.pos = matchEnd;
			return true;
		}
		state.backticks[closerLength] = matchStart;
	}
	state.backticksScanned = true;
	if (!silent) state.pending += marker;
	state.pos += openerLength;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/strikethrough.mjs
function strikethrough_tokenize(state, silent) {
	const start = state.pos;
	const marker = state.src.charCodeAt(start);
	if (silent) return false;
	if (marker !== 126) return false;
	const scanned = state.scanDelims(state.pos, true);
	let len = scanned.length;
	const ch = String.fromCharCode(marker);
	if (len < 2) return false;
	let token;
	if (len % 2) {
		token = state.push("text", "", 0);
		token.content = ch;
		len--;
	}
	for (let i = 0; i < len; i += 2) {
		token = state.push("text", "", 0);
		token.content = ch + ch;
		state.delimiters.push({
			marker,
			length: 0,
			token: state.tokens.length - 1,
			end: -1,
			open: scanned.can_open,
			close: scanned.can_close
		});
	}
	state.pos += scanned.length;
	return true;
}
function postProcess$1(state, delimiters) {
	let token;
	const loneMarkers = [];
	const max = delimiters.length;
	for (let i = 0; i < max; i++) {
		const startDelim = delimiters[i];
		if (startDelim.marker !== 126) continue;
		if (startDelim.end === -1) continue;
		const endDelim = delimiters[startDelim.end];
		token = state.tokens[startDelim.token];
		token.type = "s_open";
		token.tag = "s";
		token.nesting = 1;
		token.markup = "~~";
		token.content = "";
		token = state.tokens[endDelim.token];
		token.type = "s_close";
		token.tag = "s";
		token.nesting = -1;
		token.markup = "~~";
		token.content = "";
		if (state.tokens[endDelim.token - 1].type === "text" && state.tokens[endDelim.token - 1].content === "~") loneMarkers.push(endDelim.token - 1);
	}
	while (loneMarkers.length) {
		const i = loneMarkers.pop();
		let j = i + 1;
		while (j < state.tokens.length && state.tokens[j].type === "s_close") j++;
		j--;
		if (i !== j) {
			token = state.tokens[j];
			state.tokens[j] = state.tokens[i];
			state.tokens[i] = token;
		}
	}
}
function strikethrough_postProcess(state) {
	const tokens_meta = state.tokens_meta;
	const max = state.tokens_meta.length;
	postProcess$1(state, state.delimiters);
	for (let curr = 0; curr < max; curr++) if (tokens_meta[curr] && tokens_meta[curr].delimiters) postProcess$1(state, tokens_meta[curr].delimiters);
}
var strikethrough_default = {
	tokenize: strikethrough_tokenize,
	postProcess: strikethrough_postProcess
};
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/emphasis.mjs
function emphasis_tokenize(state, silent) {
	const start = state.pos;
	const marker = state.src.charCodeAt(start);
	if (silent) return false;
	if (marker !== 95 && marker !== 42) return false;
	const scanned = state.scanDelims(state.pos, marker === 42);
	for (let i = 0; i < scanned.length; i++) {
		const token = state.push("text", "", 0);
		token.content = String.fromCharCode(marker);
		state.delimiters.push({
			marker,
			length: scanned.length,
			token: state.tokens.length - 1,
			end: -1,
			open: scanned.can_open,
			close: scanned.can_close
		});
	}
	state.pos += scanned.length;
	return true;
}
function postProcess(state, delimiters) {
	const max = delimiters.length;
	for (let i = max - 1; i >= 0; i--) {
		const startDelim = delimiters[i];
		if (startDelim.marker !== 95 && startDelim.marker !== 42) continue;
		if (startDelim.end === -1) continue;
		const endDelim = delimiters[startDelim.end];
		const isStrong = i > 0 && delimiters[i - 1].end === startDelim.end + 1 && delimiters[i - 1].marker === startDelim.marker && delimiters[i - 1].token === startDelim.token - 1 && delimiters[startDelim.end + 1].token === endDelim.token + 1;
		const ch = String.fromCharCode(startDelim.marker);
		const token_o = state.tokens[startDelim.token];
		token_o.type = isStrong ? "strong_open" : "em_open";
		token_o.tag = isStrong ? "strong" : "em";
		token_o.nesting = 1;
		token_o.markup = isStrong ? ch + ch : ch;
		token_o.content = "";
		const token_c = state.tokens[endDelim.token];
		token_c.type = isStrong ? "strong_close" : "em_close";
		token_c.tag = isStrong ? "strong" : "em";
		token_c.nesting = -1;
		token_c.markup = isStrong ? ch + ch : ch;
		token_c.content = "";
		if (isStrong) {
			state.tokens[delimiters[i - 1].token].content = "";
			state.tokens[delimiters[startDelim.end + 1].token].content = "";
			i--;
		}
	}
}
function emphasis_post_process(state) {
	const tokens_meta = state.tokens_meta;
	const max = state.tokens_meta.length;
	postProcess(state, state.delimiters);
	for (let curr = 0; curr < max; curr++) if (tokens_meta[curr] && tokens_meta[curr].delimiters) postProcess(state, tokens_meta[curr].delimiters);
}
var emphasis_default = {
	tokenize: emphasis_tokenize,
	postProcess: emphasis_post_process
};
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/link.mjs
function link(state, silent) {
	let code, label, res, ref;
	let href = "";
	let title = "";
	let start = state.pos;
	let parseReference = true;
	if (state.src.charCodeAt(state.pos) !== 91) return false;
	const oldPos = state.pos;
	const max = state.posMax;
	const labelStart = state.pos + 1;
	const labelEnd = state.md.helpers.parseLinkLabel(state, state.pos, true);
	if (labelEnd < 0) return false;
	let pos = labelEnd + 1;
	if (pos < max && state.src.charCodeAt(pos) === 40) {
		parseReference = false;
		pos++;
		for (; pos < max; pos++) {
			code = state.src.charCodeAt(pos);
			if (!isSpace(code) && code !== 10) break;
		}
		if (pos >= max) return false;
		start = pos;
		res = state.md.helpers.parseLinkDestination(state.src, pos, state.posMax);
		if (res.ok) {
			href = state.md.normalizeLink(res.str);
			if (state.md.validateLink(href)) pos = res.pos;
			else href = "";
			start = pos;
			for (; pos < max; pos++) {
				code = state.src.charCodeAt(pos);
				if (!isSpace(code) && code !== 10) break;
			}
			res = state.md.helpers.parseLinkTitle(state.src, pos, state.posMax);
			if (pos < max && start !== pos && res.ok) {
				title = res.str;
				pos = res.pos;
				for (; pos < max; pos++) {
					code = state.src.charCodeAt(pos);
					if (!isSpace(code) && code !== 10) break;
				}
			}
		}
		if (pos >= max || state.src.charCodeAt(pos) !== 41) parseReference = true;
		pos++;
	}
	if (parseReference) {
		if (typeof state.env.references === "undefined") return false;
		if (pos < max && state.src.charCodeAt(pos) === 91) {
			start = pos + 1;
			pos = state.md.helpers.parseLinkLabel(state, pos);
			if (pos >= 0) label = state.src.slice(start, pos++);
			else pos = labelEnd + 1;
		} else pos = labelEnd + 1;
		if (!label) label = state.src.slice(labelStart, labelEnd);
		ref = state.env.references[normalizeReference(label)];
		if (!ref) {
			state.pos = oldPos;
			return false;
		}
		href = ref.href;
		title = ref.title;
	}
	if (!silent) {
		state.pos = labelStart;
		state.posMax = labelEnd;
		const token_o = state.push("link_open", "a", 1);
		const attrs = [["href", href]];
		token_o.attrs = attrs;
		if (title) attrs.push(["title", title]);
		state.linkLevel++;
		state.md.inline.tokenize(state);
		state.linkLevel--;
		state.push("link_close", "a", -1);
	}
	state.pos = pos;
	state.posMax = max;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/image.mjs
function image(state, silent) {
	let code, content, label, pos, ref, res, title, start;
	let href = "";
	const oldPos = state.pos;
	const max = state.posMax;
	if (state.src.charCodeAt(state.pos) !== 33) return false;
	if (state.src.charCodeAt(state.pos + 1) !== 91) return false;
	const labelStart = state.pos + 2;
	const labelEnd = state.md.helpers.parseLinkLabel(state, state.pos + 1, false);
	if (labelEnd < 0) return false;
	pos = labelEnd + 1;
	if (pos < max && state.src.charCodeAt(pos) === 40) {
		pos++;
		for (; pos < max; pos++) {
			code = state.src.charCodeAt(pos);
			if (!isSpace(code) && code !== 10) break;
		}
		if (pos >= max) return false;
		start = pos;
		res = state.md.helpers.parseLinkDestination(state.src, pos, state.posMax);
		if (res.ok) {
			href = state.md.normalizeLink(res.str);
			if (state.md.validateLink(href)) pos = res.pos;
			else href = "";
		}
		start = pos;
		for (; pos < max; pos++) {
			code = state.src.charCodeAt(pos);
			if (!isSpace(code) && code !== 10) break;
		}
		res = state.md.helpers.parseLinkTitle(state.src, pos, state.posMax);
		if (pos < max && start !== pos && res.ok) {
			title = res.str;
			pos = res.pos;
			for (; pos < max; pos++) {
				code = state.src.charCodeAt(pos);
				if (!isSpace(code) && code !== 10) break;
			}
		} else title = "";
		if (pos >= max || state.src.charCodeAt(pos) !== 41) {
			state.pos = oldPos;
			return false;
		}
		pos++;
	} else {
		if (typeof state.env.references === "undefined") return false;
		if (pos < max && state.src.charCodeAt(pos) === 91) {
			start = pos + 1;
			pos = state.md.helpers.parseLinkLabel(state, pos);
			if (pos >= 0) label = state.src.slice(start, pos++);
			else pos = labelEnd + 1;
		} else pos = labelEnd + 1;
		if (!label) label = state.src.slice(labelStart, labelEnd);
		ref = state.env.references[normalizeReference(label)];
		if (!ref) {
			state.pos = oldPos;
			return false;
		}
		href = ref.href;
		title = ref.title;
	}
	if (!silent) {
		content = state.src.slice(labelStart, labelEnd);
		const tokens = [];
		state.md.inline.parse(content, state.md, state.env, tokens);
		const token = state.push("image", "img", 0);
		const attrs = [["src", href], ["alt", ""]];
		token.attrs = attrs;
		token.children = tokens;
		token.content = content;
		if (title) attrs.push(["title", title]);
	}
	state.pos = pos;
	state.posMax = max;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/autolink.mjs
var EMAIL_RE = /^([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)$/;
var AUTOLINK_RE = /^([a-zA-Z][a-zA-Z0-9+.-]{1,31}):([^<>\x00-\x20]*)$/;
function autolink(state, silent) {
	let pos = state.pos;
	if (state.src.charCodeAt(pos) !== 60) return false;
	const start = state.pos;
	const max = state.posMax;
	for (;;) {
		if (++pos >= max) return false;
		const ch = state.src.charCodeAt(pos);
		if (ch === 60) return false;
		if (ch === 62) break;
	}
	const url = state.src.slice(start + 1, pos);
	if (AUTOLINK_RE.test(url)) {
		const fullUrl = state.md.normalizeLink(url);
		if (!state.md.validateLink(fullUrl)) return false;
		if (!silent) {
			const token_o = state.push("link_open", "a", 1);
			token_o.attrs = [["href", fullUrl]];
			token_o.markup = "autolink";
			token_o.info = "auto";
			const token_t = state.push("text", "", 0);
			token_t.content = state.md.normalizeLinkText(url);
			const token_c = state.push("link_close", "a", -1);
			token_c.markup = "autolink";
			token_c.info = "auto";
		}
		state.pos += url.length + 2;
		return true;
	}
	if (EMAIL_RE.test(url)) {
		const fullUrl = state.md.normalizeLink("mailto:" + url);
		if (!state.md.validateLink(fullUrl)) return false;
		if (!silent) {
			const token_o = state.push("link_open", "a", 1);
			token_o.attrs = [["href", fullUrl]];
			token_o.markup = "autolink";
			token_o.info = "auto";
			const token_t = state.push("text", "", 0);
			token_t.content = state.md.normalizeLinkText(url);
			const token_c = state.push("link_close", "a", -1);
			token_c.markup = "autolink";
			token_c.info = "auto";
		}
		state.pos += url.length + 2;
		return true;
	}
	return false;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/html_inline.mjs
function isLinkOpen(str) {
	return /^<a[>\s]/i.test(str);
}
function isLinkClose(str) {
	return /^<\/a\s*>/i.test(str);
}
function isLetter(ch) {
	const lc = ch | 32;
	return lc >= 97 && lc <= 122;
}
function html_inline(state, silent) {
	if (!state.md.options.html) return false;
	const max = state.posMax;
	const pos = state.pos;
	if (state.src.charCodeAt(pos) !== 60 || pos + 2 >= max) return false;
	const ch = state.src.charCodeAt(pos + 1);
	if (ch !== 33 && ch !== 63 && ch !== 47 && !isLetter(ch)) return false;
	const match = state.src.slice(pos).match(HTML_TAG_RE);
	if (!match) return false;
	if (!silent) {
		const token = state.push("html_inline", "", 0);
		token.content = match[0];
		if (isLinkOpen(token.content)) state.linkLevel++;
		if (isLinkClose(token.content)) state.linkLevel--;
	}
	state.pos += match[0].length;
	return true;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/entity.mjs
var DIGITAL_RE = /^&#((?:x[a-f0-9]{1,6}|[0-9]{1,7}));/i;
var NAMED_RE = /^&([a-z][a-z0-9]{1,31});/i;
function entity(state, silent) {
	const pos = state.pos;
	const max = state.posMax;
	if (state.src.charCodeAt(pos) !== 38) return false;
	if (pos + 1 >= max) return false;
	if (state.src.charCodeAt(pos + 1) === 35) {
		const match = state.src.slice(pos).match(DIGITAL_RE);
		if (match) {
			if (!silent) {
				const code = match[1][0].toLowerCase() === "x" ? parseInt(match[1].slice(1), 16) : parseInt(match[1], 10);
				const token = state.push("text_special", "", 0);
				token.content = isValidEntityCode(code) ? fromCodePoint(code) : fromCodePoint(65533);
				token.markup = match[0];
				token.info = "entity";
			}
			state.pos += match[0].length;
			return true;
		}
	} else {
		const match = state.src.slice(pos).match(NAMED_RE);
		if (match) {
			const decoded = decodeHTMLStrict(match[0]);
			if (decoded !== match[0]) {
				if (!silent) {
					const token = state.push("text_special", "", 0);
					token.content = decoded;
					token.markup = match[0];
					token.info = "entity";
				}
				state.pos += match[0].length;
				return true;
			}
		}
	}
	return false;
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/balance_pairs.mjs
function processDelimiters(delimiters) {
	const openersBottom = {};
	const max = delimiters.length;
	if (!max) return;
	let headerIdx = 0;
	let lastTokenIdx = -2;
	const jumps = [];
	for (let closerIdx = 0; closerIdx < max; closerIdx++) {
		const closer = delimiters[closerIdx];
		jumps.push(0);
		if (delimiters[headerIdx].marker !== closer.marker || lastTokenIdx !== closer.token - 1) headerIdx = closerIdx;
		lastTokenIdx = closer.token;
		closer.length = closer.length || 0;
		if (!closer.close) continue;
		if (!openersBottom.hasOwnProperty(closer.marker)) openersBottom[closer.marker] = [
			-1,
			-1,
			-1,
			-1,
			-1,
			-1
		];
		const minOpenerIdx = openersBottom[closer.marker][(closer.open ? 3 : 0) + closer.length % 3];
		let openerIdx = headerIdx - jumps[headerIdx] - 1;
		let newMinOpenerIdx = openerIdx;
		for (; openerIdx > minOpenerIdx; openerIdx -= jumps[openerIdx] + 1) {
			const opener = delimiters[openerIdx];
			if (opener.marker !== closer.marker) continue;
			if (opener.open && opener.end < 0) {
				let isOddMatch = false;
				if (opener.close || closer.open) {
					if ((opener.length + closer.length) % 3 === 0) {
						if (opener.length % 3 !== 0 || closer.length % 3 !== 0) isOddMatch = true;
					}
				}
				if (!isOddMatch) {
					const lastJump = openerIdx > 0 && !delimiters[openerIdx - 1].open ? jumps[openerIdx - 1] + 1 : 0;
					jumps[closerIdx] = closerIdx - openerIdx + lastJump;
					jumps[openerIdx] = lastJump;
					closer.open = false;
					opener.end = closerIdx;
					opener.close = false;
					newMinOpenerIdx = -1;
					lastTokenIdx = -2;
					break;
				}
			}
		}
		if (newMinOpenerIdx !== -1) openersBottom[closer.marker][(closer.open ? 3 : 0) + (closer.length || 0) % 3] = newMinOpenerIdx;
	}
}
function link_pairs(state) {
	const tokens_meta = state.tokens_meta;
	const max = state.tokens_meta.length;
	processDelimiters(state.delimiters);
	for (let curr = 0; curr < max; curr++) if (tokens_meta[curr] && tokens_meta[curr].delimiters) processDelimiters(tokens_meta[curr].delimiters);
}
//#endregion
//#region node_modules/markdown-it/lib/rules_inline/fragments_join.mjs
function fragments_join(state) {
	let curr, last;
	let level = 0;
	const tokens = state.tokens;
	const max = state.tokens.length;
	for (curr = last = 0; curr < max; curr++) {
		if (tokens[curr].nesting < 0) level--;
		tokens[curr].level = level;
		if (tokens[curr].nesting > 0) level++;
		if (tokens[curr].type === "text" && curr + 1 < max && tokens[curr + 1].type === "text") tokens[curr + 1].content = tokens[curr].content + tokens[curr + 1].content;
		else {
			if (curr !== last) tokens[last] = tokens[curr];
			last++;
		}
	}
	if (curr !== last) tokens.length = last;
}
//#endregion
//#region node_modules/markdown-it/lib/parser_inline.mjs
/** internal
* class ParserInline
*
* Tokenizes paragraph content.
**/
var _rules = [
	["text", text],
	["linkify", linkify],
	["newline", newline],
	["escape", escape],
	["backticks", backtick],
	["strikethrough", strikethrough_default.tokenize],
	["emphasis", emphasis_default.tokenize],
	["link", link],
	["image", image],
	["autolink", autolink],
	["html_inline", html_inline],
	["entity", entity]
];
var _rules2 = [
	["balance_pairs", link_pairs],
	["strikethrough", strikethrough_default.postProcess],
	["emphasis", emphasis_default.postProcess],
	["fragments_join", fragments_join]
];
/**
* new ParserInline()
**/
function ParserInline() {
	/**
	* ParserInline#ruler -> Ruler
	*
	* [[Ruler]] instance. Keep configuration of inline rules.
	**/
	this.ruler = new Ruler();
	for (let i = 0; i < _rules.length; i++) this.ruler.push(_rules[i][0], _rules[i][1]);
	/**
	* ParserInline#ruler2 -> Ruler
	*
	* [[Ruler]] instance. Second ruler used for post-processing
	* (e.g. in emphasis-like rules).
	**/
	this.ruler2 = new Ruler();
	for (let i = 0; i < _rules2.length; i++) this.ruler2.push(_rules2[i][0], _rules2[i][1]);
}
ParserInline.prototype.skipToken = function(state) {
	const pos = state.pos;
	const rules = this.ruler.getRules("");
	const len = rules.length;
	const maxNesting = state.md.options.maxNesting;
	const cache = state.cache;
	if (typeof cache[pos] !== "undefined") {
		state.pos = cache[pos];
		return;
	}
	let ok = false;
	if (state.level < maxNesting) for (let i = 0; i < len; i++) {
		state.level++;
		ok = rules[i](state, true);
		state.level--;
		if (ok) {
			if (pos >= state.pos) throw new Error("inline rule didn't increment state.pos");
			break;
		}
	}
	else state.pos = state.posMax;
	if (!ok) state.pos++;
	cache[pos] = state.pos;
};
ParserInline.prototype.tokenize = function(state) {
	const rules = this.ruler.getRules("");
	const len = rules.length;
	const end = state.posMax;
	const maxNesting = state.md.options.maxNesting;
	while (state.pos < end) {
		const prevPos = state.pos;
		let ok = false;
		if (state.level < maxNesting) for (let i = 0; i < len; i++) {
			ok = rules[i](state, false);
			if (ok) {
				if (prevPos >= state.pos) throw new Error("inline rule didn't increment state.pos");
				break;
			}
		}
		if (ok) {
			if (state.pos >= end) break;
			continue;
		}
		state.pending += state.src[state.pos++];
	}
	if (state.pending) state.pushPending();
};
/**
* ParserInline.parse(str, md, env, outTokens)
*
* Process input string and push inline tokens into `outTokens`
**/
ParserInline.prototype.parse = function(str, md, env, outTokens) {
	const state = new this.State(str, md, env, outTokens);
	this.tokenize(state);
	const rules = this.ruler2.getRules("");
	const len = rules.length;
	for (let i = 0; i < len; i++) rules[i](state);
};
ParserInline.prototype.State = StateInline;
//#endregion
//#region node_modules/linkify-it/lib/re.mjs
function re_default(opts) {
	const re = {};
	opts = opts || {};
	re.src_Any = regex_default$5.source;
	re.src_Cc = regex_default$4.source;
	re.src_Z = regex_default.source;
	re.src_P = regex_default$2.source;
	re.src_ZPCc = [
		re.src_Z,
		re.src_P,
		re.src_Cc
	].join("|");
	re.src_ZCc = [re.src_Z, re.src_Cc].join("|");
	const text_separators = "[><｜]";
	re.src_pseudo_letter = `(?:(?!${text_separators}|${re.src_ZPCc})${re.src_Any})`;
	re.src_ip4 = "(?:(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)";
	re.src_auth = `(?:(?:(?!${re.src_ZCc}|[@/\\[\\]()]).){1,50}@)?`;
	re.src_port = "(?::(?:6(?:[0-4]\\d{3}|5(?:[0-4]\\d{2}|5(?:[0-2]\\d|3[0-5])))|[1-5]?\\d{1,4}))?";
	re.src_host_terminator = `(?=$|${text_separators}|${re.src_ZPCc})(?!${opts["---"] ? "-(?!--)|" : "-|"}_|:\\d|\\.-|\\.(?!$|${re.src_ZPCc}))`;
	re.src_path = `(?:[/?#](?:(?!${re.src_ZCc}|${text_separators}|[()[\\]{}.,"'?!\\-;]).|\\[(?:(?!${re.src_ZCc}|\\]).)*\\]|\\((?:(?!${re.src_ZCc}|[)]).)*\\)|\\{(?:(?!${re.src_ZCc}|[}]).)*\\}|\\"(?:(?!${re.src_ZCc}|["]).)+\\"|\\'(?:(?!${re.src_ZCc}|[']).)+\\'|\\'(?=${re.src_pseudo_letter}|[-])|\\.{2,}[a-zA-Z0-9%/&]|\\.(?!${re.src_ZCc}|[.]|$)|` + (opts["---"] ? "\\-(?!--(?:[^-]|$))(?:-*)|" : "\\-+|") + `,(?!${re.src_ZCc}|$)|;(?!${re.src_ZCc}|$)|\\!+(?!${re.src_ZCc}|[!]|$)|\\?(?!${re.src_ZCc}|[?]|$))+|\\/)?`;
	re.src_email_name = "[\\-;:&=\\+\\$,\\.a-zA-Z0-9_][\\-;:&=\\+\\$,\\\"\\.a-zA-Z0-9_]{0,63}";
	re.src_xn = "xn--[a-z0-9\\-]{1,59}";
	re.src_domain_root = "(?:" + re.src_xn + `|${re.src_pseudo_letter}{1,63})`;
	re.src_domain = "(?:" + re.src_xn + `|(?:${re.src_pseudo_letter})|(?:${re.src_pseudo_letter}(?:-|${re.src_pseudo_letter}){0,61}${re.src_pseudo_letter}))`;
	re.src_host = `(?:(?:(?:(?:${re.src_domain})\\.)*${re.src_domain}))`;
	re.tpl_host_fuzzy = "(?:" + re.src_ip4 + `|(?:(?:(?:${re.src_domain})\\.)+(?:%TLDS%)))`;
	re.tpl_host_no_ip_fuzzy = `(?:(?:(?:${re.src_domain})\\.)+(?:%TLDS%))`;
	re.src_host_strict = re.src_host + re.src_host_terminator;
	re.tpl_host_fuzzy_strict = re.tpl_host_fuzzy + re.src_host_terminator;
	re.src_host_port_strict = re.src_host + re.src_port + re.src_host_terminator;
	re.tpl_host_port_fuzzy_strict = re.tpl_host_fuzzy + re.src_port + re.src_host_terminator;
	re.tpl_host_port_no_ip_fuzzy_strict = re.tpl_host_no_ip_fuzzy + re.src_port + re.src_host_terminator;
	re.tpl_host_fuzzy_test = `localhost|www\\.|\\.\\d{1,3}\\.|(?:\\.(?:%TLDS%)(?:${re.src_ZPCc}|>|$))`;
	re.tpl_email_fuzzy = `(^|${text_separators}|"|\\(|${re.src_ZCc})(${re.src_email_name}@${re.tpl_host_fuzzy_strict})`;
	re.tpl_link_fuzzy = `(^|(?![.:/\\-_@])(?:[$+<=>^\`|\uff5c]|${re.src_ZPCc}))((?![$+<=>^\`|\uff5c])${re.tpl_host_port_fuzzy_strict}${re.src_path})`;
	re.tpl_link_no_ip_fuzzy = `(^|(?![.:/\\-_@])(?:[$+<=>^\`|\uff5c]|${re.src_ZPCc}))((?![$+<=>^\`|\uff5c])${re.tpl_host_port_no_ip_fuzzy_strict}${re.src_path})`;
	return re;
}
//#endregion
//#region node_modules/linkify-it/index.mjs
function assign(obj) {
	Array.prototype.slice.call(arguments, 1).forEach(function(source) {
		if (!source) return;
		Object.keys(source).forEach(function(key) {
			obj[key] = source[key];
		});
	});
	return obj;
}
function _class(obj) {
	return Object.prototype.toString.call(obj);
}
function isString(obj) {
	return _class(obj) === "[object String]";
}
function isObject(obj) {
	return _class(obj) === "[object Object]";
}
function isRegExp(obj) {
	return _class(obj) === "[object RegExp]";
}
function isFunction(obj) {
	return _class(obj) === "[object Function]";
}
function escapeRE(str) {
	return str.replace(/[.?*+^$[\]\\(){}|-]/g, "\\$&");
}
var defaultOptions = {
	fuzzyLink: true,
	fuzzyEmail: true,
	fuzzyIP: false
};
function isOptionsObj(obj) {
	return Object.keys(obj || {}).reduce(function(acc, k) {
		return acc || defaultOptions.hasOwnProperty(k);
	}, false);
}
var defaultSchemas = {
	"http:": { validate: function(text, pos, self) {
		const tail = text.slice(pos);
		if (!self.re.http) self.re.http = new RegExp(`^\\/\\/${self.re.src_auth}${self.re.src_host_port_strict}${self.re.src_path}`, "i");
		if (self.re.http.test(tail)) return tail.match(self.re.http)[0].length;
		return 0;
	} },
	"https:": "http:",
	"ftp:": "http:",
	"//": { validate: function(text, pos, self) {
		const tail = text.slice(pos);
		if (!self.re.no_http) self.re.no_http = new RegExp("^" + self.re.src_auth + `(?:localhost|(?:(?:${self.re.src_domain})\\.)+${self.re.src_domain_root})` + self.re.src_port + self.re.src_host_terminator + self.re.src_path, "i");
		if (self.re.no_http.test(tail)) {
			if (pos >= 3 && text[pos - 3] === ":") return 0;
			if (pos >= 3 && text[pos - 3] === "/") return 0;
			return tail.match(self.re.no_http)[0].length;
		}
		return 0;
	} },
	"mailto:": { validate: function(text, pos, self) {
		const tail = text.slice(pos);
		if (!self.re.mailto) self.re.mailto = new RegExp(`^${self.re.src_email_name}@${self.re.src_host_strict}`, "i");
		if (self.re.mailto.test(tail)) return tail.match(self.re.mailto)[0].length;
		return 0;
	} }
};
var tlds_2ch_src_re = "a[cdefgilmnoqrstuwxz]|b[abdefghijmnorstvwyz]|c[acdfghiklmnoruvwxyz]|d[ejkmoz]|e[cegrstu]|f[ijkmor]|g[abdefghilmnpqrstuwy]|h[kmnrtu]|i[delmnoqrst]|j[emop]|k[eghimnprwyz]|l[abcikrstuvy]|m[acdeghklmnopqrstuvwxyz]|n[acefgilopruz]|om|p[aefghklmnrstwy]|qa|r[eosuw]|s[abcdeghijklmnortuvxyz]|t[cdfghjklmnortvwz]|u[agksyz]|v[aceginu]|w[fs]|y[et]|z[amw]";
var tlds_default = "biz|com|edu|gov|net|org|pro|web|xxx|aero|asia|coop|info|museum|name|shop|рф".split("|");
function createValidator(re) {
	return function(text, pos) {
		const tail = text.slice(pos);
		if (re.test(tail)) return tail.match(re)[0].length;
		return 0;
	};
}
function createNormalizer() {
	return function(match, self) {
		self.normalize(match);
	};
}
function compile(self) {
	const re = self.re = re_default(self.__opts__);
	const tlds = self.__tlds__.slice();
	self.onCompile();
	if (!self.__tlds_replaced__) tlds.push(tlds_2ch_src_re);
	tlds.push(re.src_xn);
	re.src_tlds = tlds.join("|");
	function untpl(tpl) {
		return tpl.replace("%TLDS%", re.src_tlds);
	}
	re.email_fuzzy = RegExp(untpl(re.tpl_email_fuzzy), "i");
	re.email_fuzzy_global = RegExp(untpl(re.tpl_email_fuzzy), "ig");
	re.link_fuzzy = RegExp(untpl(re.tpl_link_fuzzy), "i");
	re.link_fuzzy_global = RegExp(untpl(re.tpl_link_fuzzy), "ig");
	re.link_no_ip_fuzzy = RegExp(untpl(re.tpl_link_no_ip_fuzzy), "i");
	re.link_no_ip_fuzzy_global = RegExp(untpl(re.tpl_link_no_ip_fuzzy), "ig");
	re.host_fuzzy_test = RegExp(untpl(re.tpl_host_fuzzy_test), "i");
	const aliases = [];
	self.__compiled__ = {};
	function schemaError(name, val) {
		throw new Error(`(LinkifyIt) Invalid schema "${name}": ${val}`);
	}
	Object.keys(self.__schemas__).forEach(function(name) {
		const val = self.__schemas__[name];
		if (val === null) return;
		const compiled = {
			validate: null,
			link: null
		};
		self.__compiled__[name] = compiled;
		if (isObject(val)) {
			if (isRegExp(val.validate)) compiled.validate = createValidator(val.validate);
			else if (isFunction(val.validate)) compiled.validate = val.validate;
			else schemaError(name, val);
			if (isFunction(val.normalize)) compiled.normalize = val.normalize;
			else if (!val.normalize) compiled.normalize = createNormalizer();
			else schemaError(name, val);
			return;
		}
		if (isString(val)) {
			aliases.push(name);
			return;
		}
		schemaError(name, val);
	});
	aliases.forEach(function(alias) {
		if (!self.__compiled__[self.__schemas__[alias]]) return;
		self.__compiled__[alias].validate = self.__compiled__[self.__schemas__[alias]].validate;
		self.__compiled__[alias].normalize = self.__compiled__[self.__schemas__[alias]].normalize;
	});
	self.__compiled__[""] = {
		validate: null,
		normalize: createNormalizer()
	};
	const slist = Object.keys(self.__compiled__).filter(function(name) {
		return name.length > 0 && self.__compiled__[name];
	}).map(escapeRE).join("|");
	self.re.schema_test = RegExp(`(^|(?!_)(?:[><\uff5c]|${re.src_ZPCc}))(${slist})`, "i");
	self.re.schema_search = RegExp(`(^|(?!_)(?:[><\uff5c]|${re.src_ZPCc}))(${slist})`, "ig");
	self.re.schema_at_start = RegExp(`^${self.re.schema_search.source}`, "i");
	self.re.pretest = RegExp(`(${self.re.schema_test.source})|(${self.re.host_fuzzy_test.source})|@`, "i");
}
/**
* class Match
*
* Match result. Single element of array, returned by [[LinkifyIt#match]]
**/
function Match(text, schema, index, lastIndex) {
	const raw = text.slice(index, lastIndex);
	/**
	* Match#schema -> String
	*
	* Prefix (protocol) for matched string.
	**/
	this.schema = schema.toLowerCase();
	/**
	* Match#index -> Number
	*
	* First position of matched string.
	**/
	this.index = index;
	/**
	* Match#lastIndex -> Number
	*
	* Next position after matched string.
	**/
	this.lastIndex = lastIndex;
	/**
	* Match#raw -> String
	*
	* Matched string.
	**/
	this.raw = raw;
	/**
	* Match#text -> String
	*
	* Notmalized text of matched string.
	**/
	this.text = raw;
	/**
	* Match#url -> String
	*
	* Normalized url of matched string.
	**/
	this.url = raw;
}
/**
* class LinkifyIt
**/
/**
* new LinkifyIt(schemas, options)
* - schemas (Object): Optional. Additional schemas to validate (prefix/validator)
* - options (Object): { fuzzyLink|fuzzyEmail|fuzzyIP: true|false }
*
* Creates new linkifier instance with optional additional schemas.
* Can be called without `new` keyword for convenience.
*
* By default understands:
*
* - `http(s)://...` , `ftp://...`, `mailto:...` & `//...` links
* - "fuzzy" links and emails (example.com, foo@bar.com).
*
* `schemas` is an object, where each key/value describes protocol/rule:
*
* - __key__ - link prefix (usually, protocol name with `:` at the end, `skype:`
*   for example). `linkify-it` makes shure that prefix is not preceeded with
*   alphanumeric char and symbols. Only whitespaces and punctuation allowed.
* - __value__ - rule to check tail after link prefix
*   - _String_ - just alias to existing rule
*   - _Object_
*     - _validate_ - validator function (should return matched length on success),
*       or `RegExp`.
*     - _normalize_ - optional function to normalize text & url of matched result
*       (for example, for @twitter mentions).
*
* `options`:
*
* - __fuzzyLink__ - recognige URL-s without `http(s):` prefix. Default `true`.
* - __fuzzyIP__ - allow IPs in fuzzy links above. Can conflict with some texts
*   like version numbers. Default `false`.
* - __fuzzyEmail__ - recognize emails without `mailto:` prefix.
*
**/
function LinkifyIt(schemas, options) {
	if (!(this instanceof LinkifyIt)) return new LinkifyIt(schemas, options);
	if (!options) {
		if (isOptionsObj(schemas)) {
			options = schemas;
			schemas = {};
		}
	}
	this.__opts__ = assign({}, defaultOptions, options);
	this.__schemas__ = assign({}, defaultSchemas, schemas);
	this.__compiled__ = {};
	this.__tlds__ = tlds_default;
	this.__tlds_replaced__ = false;
	this.re = {};
	compile(this);
}
/** chainable
* LinkifyIt#add(schema, definition)
* - schema (String): rule name (fixed pattern prefix)
* - definition (String|RegExp|Object): schema definition
*
* Add new rule definition. See constructor description for details.
**/
LinkifyIt.prototype.add = function add(schema, definition) {
	this.__schemas__[schema] = definition;
	compile(this);
	return this;
};
/** chainable
* LinkifyIt#set(options)
* - options (Object): { fuzzyLink|fuzzyEmail|fuzzyIP: true|false }
*
* Set recognition options for links without schema.
**/
LinkifyIt.prototype.set = function set(options) {
	this.__opts__ = assign(this.__opts__, options);
	return this;
};
/**
* LinkifyIt#test(text) -> Boolean
*
* Searches linkifiable pattern and returns `true` on success or `false` on fail.
**/
LinkifyIt.prototype.test = function test(text) {
	if (!text.length) return false;
	let m, re;
	if (this.re.schema_test.test(text)) {
		re = this.re.schema_search;
		re.lastIndex = 0;
		while ((m = re.exec(text)) !== null) if (this.testSchemaAt(text, m[2], re.lastIndex)) return true;
	}
	if (this.__opts__.fuzzyLink && this.__compiled__["http:"]) {
		if (text.search(this.re.host_fuzzy_test) >= 0) {
			if (text.match(this.__opts__.fuzzyIP ? this.re.link_fuzzy : this.re.link_no_ip_fuzzy) !== null) return true;
		}
	}
	if (this.__opts__.fuzzyEmail && this.__compiled__["mailto:"]) {
		if (text.indexOf("@") >= 0) {
			if (text.match(this.re.email_fuzzy) !== null) return true;
		}
	}
	return false;
};
/**
* LinkifyIt#pretest(text) -> Boolean
*
* Very quick check, that can give false positives. Returns true if link MAY BE
* can exists. Can be used for speed optimization, when you need to check that
* link NOT exists.
**/
LinkifyIt.prototype.pretest = function pretest(text) {
	return this.re.pretest.test(text);
};
/**
* LinkifyIt#testSchemaAt(text, name, position) -> Number
* - text (String): text to scan
* - name (String): rule (schema) name
* - position (Number): text offset to check from
*
* Similar to [[LinkifyIt#test]] but checks only specific protocol tail exactly
* at given position. Returns length of found pattern (0 on fail).
**/
LinkifyIt.prototype.testSchemaAt = function testSchemaAt(text, schema, pos) {
	if (!this.__compiled__[schema.toLowerCase()]) return 0;
	return this.__compiled__[schema.toLowerCase()].validate(text, pos, this);
};
/**
* LinkifyIt#match(text) -> Array|null
*
* Returns array of found link descriptions or `null` on fail. We strongly
* recommend to use [[LinkifyIt#test]] first, for best speed.
*
* ##### Result match description
*
* - __schema__ - link schema, can be empty for fuzzy links, or `//` for
*   protocol-neutral  links.
* - __index__ - offset of matched text
* - __lastIndex__ - index of next char after mathch end
* - __raw__ - matched text
* - __text__ - normalized text
* - __url__ - link, generated from matched text
**/
LinkifyIt.prototype.match = function match(text) {
	const result = [];
	const type_schemed = [];
	const type_fuzzy_link = [];
	const type_fuzzy_email = [];
	let m, len, re;
	function choose(a, b) {
		if (!a) return b;
		if (!b) return a;
		if (a.index !== b.index) return a.index < b.index ? a : b;
		return a.lastIndex >= b.lastIndex ? a : b;
	}
	if (!text.length) return null;
	if (this.re.schema_test.test(text)) {
		re = this.re.schema_search;
		re.lastIndex = 0;
		while ((m = re.exec(text)) !== null) {
			len = this.testSchemaAt(text, m[2], re.lastIndex);
			if (len) type_schemed.push({
				schema: m[2],
				index: m.index + m[1].length,
				lastIndex: m.index + m[0].length + len
			});
		}
	}
	if (this.__opts__.fuzzyLink && this.__compiled__["http:"]) {
		re = this.__opts__.fuzzyIP ? this.re.link_fuzzy_global : this.re.link_no_ip_fuzzy_global;
		re.lastIndex = 0;
		while ((m = re.exec(text)) !== null) type_fuzzy_link.push({
			schema: "",
			index: m.index + m[1].length,
			lastIndex: m.index + m[0].length
		});
	}
	if (this.__opts__.fuzzyEmail && this.__compiled__["mailto:"]) {
		re = this.re.email_fuzzy_global;
		re.lastIndex = 0;
		while ((m = re.exec(text)) !== null) type_fuzzy_email.push({
			schema: "mailto:",
			index: m.index + m[1].length,
			lastIndex: m.index + m[0].length
		});
	}
	const indexes = [
		0,
		0,
		0
	];
	let lastIndex = 0;
	for (;;) {
		const candidates = [
			type_schemed[indexes[0]],
			type_fuzzy_email[indexes[1]],
			type_fuzzy_link[indexes[2]]
		];
		const candidate = choose(choose(candidates[0], candidates[1]), candidates[2]);
		if (!candidate) break;
		if (candidate === candidates[0]) indexes[0]++;
		else if (candidate === candidates[1]) indexes[1]++;
		else indexes[2]++;
		if (candidate.index < lastIndex) continue;
		const match = new Match(text, candidate.schema, candidate.index, candidate.lastIndex);
		this.__compiled__[match.schema].normalize(match, this);
		result.push(match);
		lastIndex = candidate.lastIndex;
	}
	if (result.length) return result;
	return null;
};
/**
* LinkifyIt#matchAtStart(text) -> Match|null
*
* Returns fully-formed (not fuzzy) link if it starts at the beginning
* of the string, and null otherwise.
**/
LinkifyIt.prototype.matchAtStart = function matchAtStart(text) {
	if (!text.length) return null;
	const m = this.re.schema_at_start.exec(text);
	if (!m) return null;
	const len = this.testSchemaAt(text, m[2], m[0].length);
	if (!len) return null;
	const match = new Match(text, m[2], m.index + m[1].length, m.index + m[0].length + len);
	this.__compiled__[match.schema].normalize(match, this);
	return match;
};
/** chainable
* LinkifyIt#tlds(list [, keepOld]) -> this
* - list (Array): list of tlds
* - keepOld (Boolean): merge with current list if `true` (`false` by default)
*
* Load (or merge) new tlds list. Those are user for fuzzy links (without prefix)
* to avoid false positives. By default this algorythm used:
*
* - hostname with any 2-letter root zones are ok.
* - biz|com|edu|gov|net|org|pro|web|xxx|aero|asia|coop|info|museum|name|shop|рф
*   are ok.
* - encoded (`xn--...`) root zones are ok.
*
* If list is replaced, then exact match for 2-chars root zones will be checked.
**/
LinkifyIt.prototype.tlds = function tlds(list, keepOld) {
	list = Array.isArray(list) ? list : [list];
	if (!keepOld) {
		this.__tlds__ = list.slice();
		this.__tlds_replaced__ = true;
		compile(this);
		return this;
	}
	this.__tlds__ = this.__tlds__.concat(list).sort().filter(function(el, idx, arr) {
		return el !== arr[idx - 1];
	}).reverse();
	compile(this);
	return this;
};
/**
* LinkifyIt#normalize(match)
*
* Default normalizer (if schema does not define it's own).
**/
LinkifyIt.prototype.normalize = function normalize(match) {
	if (!match.schema) match.url = `http://${match.url}`;
	if (match.schema === "mailto:" && !/^mailto:/i.test(match.url)) match.url = `mailto:${match.url}`;
};
/**
* LinkifyIt#onCompile()
*
* Override to modify basic RegExp-s.
**/
LinkifyIt.prototype.onCompile = function onCompile() {};
//#endregion
//#region node_modules/punycode.js/punycode.es6.js
/** Highest positive signed 32-bit float value */
var maxInt = 2147483647;
/** Bootstring parameters */
var base = 36;
var tMin = 1;
var tMax = 26;
var skew = 38;
var damp = 700;
var initialBias = 72;
var initialN = 128;
var delimiter = "-";
/** Regular expressions */
var regexPunycode = /^xn--/;
var regexNonASCII = /[^\0-\x7F]/;
var regexSeparators = /[\x2E\u3002\uFF0E\uFF61]/g;
/** Error messages */
var errors = {
	"overflow": "Overflow: input needs wider integers to process",
	"not-basic": "Illegal input >= 0x80 (not a basic code point)",
	"invalid-input": "Invalid input"
};
/** Convenience shortcuts */
var baseMinusTMin = base - tMin;
var floor = Math.floor;
var stringFromCharCode = String.fromCharCode;
/**
* A generic error utility function.
* @private
* @param {String} type The error type.
* @returns {Error} Throws a `RangeError` with the applicable error message.
*/
function error(type) {
	throw new RangeError(errors[type]);
}
/**
* A generic `Array#map` utility function.
* @private
* @param {Array} array The array to iterate over.
* @param {Function} callback The function that gets called for every array
* item.
* @returns {Array} A new array of values returned by the callback function.
*/
function map(array, callback) {
	const result = [];
	let length = array.length;
	while (length--) result[length] = callback(array[length]);
	return result;
}
/**
* A simple `Array#map`-like wrapper to work with domain name strings or email
* addresses.
* @private
* @param {String} domain The domain name or email address.
* @param {Function} callback The function that gets called for every
* character.
* @returns {String} A new string of characters returned by the callback
* function.
*/
function mapDomain(domain, callback) {
	const parts = domain.split("@");
	let result = "";
	if (parts.length > 1) {
		result = parts[0] + "@";
		domain = parts[1];
	}
	domain = domain.replace(regexSeparators, ".");
	const encoded = map(domain.split("."), callback).join(".");
	return result + encoded;
}
/**
* Creates an array containing the numeric code points of each Unicode
* character in the string. While JavaScript uses UCS-2 internally,
* this function will convert a pair of surrogate halves (each of which
* UCS-2 exposes as separate characters) into a single code point,
* matching UTF-16.
* @see `punycode.ucs2.encode`
* @see <https://mathiasbynens.be/notes/javascript-encoding>
* @memberOf punycode.ucs2
* @name decode
* @param {String} string The Unicode input string (UCS-2).
* @returns {Array} The new array of code points.
*/
function ucs2decode(string) {
	const output = [];
	let counter = 0;
	const length = string.length;
	while (counter < length) {
		const value = string.charCodeAt(counter++);
		if (value >= 55296 && value <= 56319 && counter < length) {
			const extra = string.charCodeAt(counter++);
			if ((extra & 64512) == 56320) output.push(((value & 1023) << 10) + (extra & 1023) + 65536);
			else {
				output.push(value);
				counter--;
			}
		} else output.push(value);
	}
	return output;
}
/**
* Creates a string based on an array of numeric code points.
* @see `punycode.ucs2.decode`
* @memberOf punycode.ucs2
* @name encode
* @param {Array} codePoints The array of numeric code points.
* @returns {String} The new Unicode string (UCS-2).
*/
var ucs2encode = (codePoints) => String.fromCodePoint(...codePoints);
/**
* Converts a basic code point into a digit/integer.
* @see `digitToBasic()`
* @private
* @param {Number} codePoint The basic numeric code point value.
* @returns {Number} The numeric value of a basic code point (for use in
* representing integers) in the range `0` to `base - 1`, or `base` if
* the code point does not represent a value.
*/
var basicToDigit = function(codePoint) {
	if (codePoint >= 48 && codePoint < 58) return 26 + (codePoint - 48);
	if (codePoint >= 65 && codePoint < 91) return codePoint - 65;
	if (codePoint >= 97 && codePoint < 123) return codePoint - 97;
	return base;
};
/**
* Converts a digit/integer into a basic code point.
* @see `basicToDigit()`
* @private
* @param {Number} digit The numeric value of a basic code point.
* @returns {Number} The basic code point whose value (when used for
* representing integers) is `digit`, which needs to be in the range
* `0` to `base - 1`. If `flag` is non-zero, the uppercase form is
* used; else, the lowercase form is used. The behavior is undefined
* if `flag` is non-zero and `digit` has no uppercase form.
*/
var digitToBasic = function(digit, flag) {
	return digit + 22 + 75 * (digit < 26) - ((flag != 0) << 5);
};
/**
* Bias adaptation function as per section 3.4 of RFC 3492.
* https://tools.ietf.org/html/rfc3492#section-3.4
* @private
*/
var adapt = function(delta, numPoints, firstTime) {
	let k = 0;
	delta = firstTime ? floor(delta / damp) : delta >> 1;
	delta += floor(delta / numPoints);
	for (; delta > 455; k += base) delta = floor(delta / baseMinusTMin);
	return floor(k + 36 * delta / (delta + skew));
};
/**
* Converts a Punycode string of ASCII-only symbols to a string of Unicode
* symbols.
* @memberOf punycode
* @param {String} input The Punycode string of ASCII-only symbols.
* @returns {String} The resulting string of Unicode symbols.
*/
var decode = function(input) {
	const output = [];
	const inputLength = input.length;
	let i = 0;
	let n = initialN;
	let bias = initialBias;
	let basic = input.lastIndexOf(delimiter);
	if (basic < 0) basic = 0;
	for (let j = 0; j < basic; ++j) {
		if (input.charCodeAt(j) >= 128) error("not-basic");
		output.push(input.charCodeAt(j));
	}
	for (let index = basic > 0 ? basic + 1 : 0; index < inputLength;) {
		const oldi = i;
		for (let w = 1, k = base;; k += base) {
			if (index >= inputLength) error("invalid-input");
			const digit = basicToDigit(input.charCodeAt(index++));
			if (digit >= base) error("invalid-input");
			if (digit > floor((maxInt - i) / w)) error("overflow");
			i += digit * w;
			const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
			if (digit < t) break;
			const baseMinusT = base - t;
			if (w > floor(maxInt / baseMinusT)) error("overflow");
			w *= baseMinusT;
		}
		const out = output.length + 1;
		bias = adapt(i - oldi, out, oldi == 0);
		if (floor(i / out) > maxInt - n) error("overflow");
		n += floor(i / out);
		i %= out;
		output.splice(i++, 0, n);
	}
	return String.fromCodePoint(...output);
};
/**
* Converts a string of Unicode symbols (e.g. a domain name label) to a
* Punycode string of ASCII-only symbols.
* @memberOf punycode
* @param {String} input The string of Unicode symbols.
* @returns {String} The resulting Punycode string of ASCII-only symbols.
*/
var encode = function(input) {
	const output = [];
	input = ucs2decode(input);
	const inputLength = input.length;
	let n = initialN;
	let delta = 0;
	let bias = initialBias;
	for (const currentValue of input) if (currentValue < 128) output.push(stringFromCharCode(currentValue));
	const basicLength = output.length;
	let handledCPCount = basicLength;
	if (basicLength) output.push(delimiter);
	while (handledCPCount < inputLength) {
		let m = maxInt;
		for (const currentValue of input) if (currentValue >= n && currentValue < m) m = currentValue;
		const handledCPCountPlusOne = handledCPCount + 1;
		if (m - n > floor((maxInt - delta) / handledCPCountPlusOne)) error("overflow");
		delta += (m - n) * handledCPCountPlusOne;
		n = m;
		for (const currentValue of input) {
			if (currentValue < n && ++delta > maxInt) error("overflow");
			if (currentValue === n) {
				let q = delta;
				for (let k = base;; k += base) {
					const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
					if (q < t) break;
					const qMinusT = q - t;
					const baseMinusT = base - t;
					output.push(stringFromCharCode(digitToBasic(t + qMinusT % baseMinusT, 0)));
					q = floor(qMinusT / baseMinusT);
				}
				output.push(stringFromCharCode(digitToBasic(q, 0)));
				bias = adapt(delta, handledCPCountPlusOne, handledCPCount === basicLength);
				delta = 0;
				++handledCPCount;
			}
		}
		++delta;
		++n;
	}
	return output.join("");
};
/**
* Converts a Punycode string representing a domain name or an email address
* to Unicode. Only the Punycoded parts of the input will be converted, i.e.
* it doesn't matter if you call it on a string that has already been
* converted to Unicode.
* @memberOf punycode
* @param {String} input The Punycoded domain name or email address to
* convert to Unicode.
* @returns {String} The Unicode representation of the given Punycode
* string.
*/
var toUnicode = function(input) {
	return mapDomain(input, function(string) {
		return regexPunycode.test(string) ? decode(string.slice(4).toLowerCase()) : string;
	});
};
/**
* Converts a Unicode string representing a domain name or an email address to
* Punycode. Only the non-ASCII parts of the domain name will be converted,
* i.e. it doesn't matter if you call it with a domain that's already in
* ASCII.
* @memberOf punycode
* @param {String} input The domain name or email address to convert, as a
* Unicode string.
* @returns {String} The Punycode representation of the given domain name or
* email address.
*/
var toASCII = function(input) {
	return mapDomain(input, function(string) {
		return regexNonASCII.test(string) ? "xn--" + encode(string) : string;
	});
};
/** Define the public API */
var punycode = {
	/**
	* A string representing the current Punycode.js version number.
	* @memberOf punycode
	* @type String
	*/
	"version": "2.3.1",
	/**
	* An object of methods to convert from JavaScript's internal character
	* representation (UCS-2) to Unicode code points, and back.
	* @see <https://mathiasbynens.be/notes/javascript-encoding>
	* @memberOf punycode
	* @type Object
	*/
	"ucs2": {
		"decode": ucs2decode,
		"encode": ucs2encode
	},
	"decode": decode,
	"encode": encode,
	"toASCII": toASCII,
	"toUnicode": toUnicode
};
//#endregion
//#region node_modules/markdown-it/lib/index.mjs
var config = {
	default: {
		options: {
			html: false,
			xhtmlOut: false,
			breaks: false,
			langPrefix: "language-",
			linkify: false,
			typographer: false,
			quotes: "“”‘’",
			highlight: null,
			maxNesting: 100
		},
		components: {
			core: {},
			block: {},
			inline: {}
		}
	},
	zero: {
		options: {
			html: false,
			xhtmlOut: false,
			breaks: false,
			langPrefix: "language-",
			linkify: false,
			typographer: false,
			quotes: "“”‘’",
			highlight: null,
			maxNesting: 20
		},
		components: {
			core: { rules: [
				"normalize",
				"block",
				"inline",
				"text_join"
			] },
			block: { rules: ["paragraph"] },
			inline: {
				rules: ["text"],
				rules2: ["balance_pairs", "fragments_join"]
			}
		}
	},
	commonmark: {
		options: {
			html: true,
			xhtmlOut: true,
			breaks: false,
			langPrefix: "language-",
			linkify: false,
			typographer: false,
			quotes: "“”‘’",
			highlight: null,
			maxNesting: 20
		},
		components: {
			core: { rules: [
				"normalize",
				"block",
				"inline",
				"text_join"
			] },
			block: { rules: [
				"blockquote",
				"code",
				"fence",
				"heading",
				"hr",
				"html_block",
				"lheading",
				"list",
				"reference",
				"paragraph"
			] },
			inline: {
				rules: [
					"autolink",
					"backticks",
					"emphasis",
					"entity",
					"escape",
					"html_inline",
					"image",
					"link",
					"newline",
					"text"
				],
				rules2: [
					"balance_pairs",
					"emphasis",
					"fragments_join"
				]
			}
		}
	}
};
var BAD_PROTO_RE = /^(vbscript|javascript|file|data):/;
var GOOD_DATA_RE = /^data:image\/(gif|png|jpeg|webp);/;
function validateLink(url) {
	const str = url.trim().toLowerCase();
	return BAD_PROTO_RE.test(str) ? GOOD_DATA_RE.test(str) : true;
}
var RECODE_HOSTNAME_FOR = [
	"http:",
	"https:",
	"mailto:"
];
function normalizeLink(url) {
	const parsed = urlParse(url, true);
	if (parsed.hostname) {
		if (!parsed.protocol || RECODE_HOSTNAME_FOR.indexOf(parsed.protocol) >= 0) try {
			parsed.hostname = punycode.toASCII(parsed.hostname);
		} catch (er) {}
	}
	return encode$1(format(parsed));
}
function normalizeLinkText(url) {
	const parsed = urlParse(url, true);
	if (parsed.hostname) {
		if (!parsed.protocol || RECODE_HOSTNAME_FOR.indexOf(parsed.protocol) >= 0) try {
			parsed.hostname = punycode.toUnicode(parsed.hostname);
		} catch (er) {}
	}
	return decode$1(format(parsed), decode$1.defaultChars + "%");
}
/**
* class MarkdownIt
*
* Main parser/renderer class.
*
* ##### Usage
*
* ```javascript
* // node.js, "classic" way:
* var MarkdownIt = require('markdown-it'),
*     md = new MarkdownIt();
* var result = md.render('# markdown-it rulezz!');
*
* // node.js, the same, but with sugar:
* var md = require('markdown-it')();
* var result = md.render('# markdown-it rulezz!');
*
* // browser without AMD, added to "window" on script load
* // Note, there are no dash.
* var md = window.markdownit();
* var result = md.render('# markdown-it rulezz!');
* ```
*
* Single line rendering, without paragraph wrap:
*
* ```javascript
* var md = require('markdown-it')();
* var result = md.renderInline('__markdown-it__ rulezz!');
* ```
**/
/**
* new MarkdownIt([presetName, options])
* - presetName (String): optional, `commonmark` / `zero`
* - options (Object)
*
* Creates parser instanse with given config. Can be called without `new`.
*
* ##### presetName
*
* MarkdownIt provides named presets as a convenience to quickly
* enable/disable active syntax rules and options for common use cases.
*
* - ["commonmark"](https://github.com/markdown-it/markdown-it/blob/master/lib/presets/commonmark.mjs) -
*   configures parser to strict [CommonMark](http://commonmark.org/) mode.
* - [default](https://github.com/markdown-it/markdown-it/blob/master/lib/presets/default.mjs) -
*   similar to GFM, used when no preset name given. Enables all available rules,
*   but still without html, typographer & autolinker.
* - ["zero"](https://github.com/markdown-it/markdown-it/blob/master/lib/presets/zero.mjs) -
*   all rules disabled. Useful to quickly setup your config via `.enable()`.
*   For example, when you need only `bold` and `italic` markup and nothing else.
*
* ##### options:
*
* - __html__ - `false`. Set `true` to enable HTML tags in source. Be careful!
*   That's not safe! You may need external sanitizer to protect output from XSS.
*   It's better to extend features via plugins, instead of enabling HTML.
* - __xhtmlOut__ - `false`. Set `true` to add '/' when closing single tags
*   (`<br />`). This is needed only for full CommonMark compatibility. In real
*   world you will need HTML output.
* - __breaks__ - `false`. Set `true` to convert `\n` in paragraphs into `<br>`.
* - __langPrefix__ - `language-`. CSS language class prefix for fenced blocks.
*   Can be useful for external highlighters.
* - __linkify__ - `false`. Set `true` to autoconvert URL-like text to links.
* - __typographer__  - `false`. Set `true` to enable [some language-neutral
*   replacement](https://github.com/markdown-it/markdown-it/blob/master/lib/rules_core/replacements.mjs) +
*   quotes beautification (smartquotes).
* - __quotes__ - `“”‘’`, String or Array. Double + single quotes replacement
*   pairs, when typographer enabled and smartquotes on. For example, you can
*   use `'«»„“'` for Russian, `'„“‚‘'` for German, and
*   `['«\xA0', '\xA0»', '‹\xA0', '\xA0›']` for French (including nbsp).
* - __highlight__ - `null`. Highlighter function for fenced code blocks.
*   Highlighter `function (str, lang)` should return escaped HTML. It can also
*   return empty string if the source was not changed and should be escaped
*   externaly. If result starts with <pre... internal wrapper is skipped.
*
* ##### Example
*
* ```javascript
* // commonmark mode
* var md = require('markdown-it')('commonmark');
*
* // default mode
* var md = require('markdown-it')();
*
* // enable everything
* var md = require('markdown-it')({
*   html: true,
*   linkify: true,
*   typographer: true
* });
* ```
*
* ##### Syntax highlighting
*
* ```js
* var hljs = require('highlight.js') // https://highlightjs.org/
*
* var md = require('markdown-it')({
*   highlight: function (str, lang) {
*     if (lang && hljs.getLanguage(lang)) {
*       try {
*         return hljs.highlight(str, { language: lang, ignoreIllegals: true }).value;
*       } catch (__) {}
*     }
*
*     return ''; // use external default escaping
*   }
* });
* ```
*
* Or with full wrapper override (if you need assign class to `<pre>` or `<code>`):
*
* ```javascript
* var hljs = require('highlight.js') // https://highlightjs.org/
*
* // Actual default values
* var md = require('markdown-it')({
*   highlight: function (str, lang) {
*     if (lang && hljs.getLanguage(lang)) {
*       try {
*         return '<pre><code class="hljs">' +
*                hljs.highlight(str, { language: lang, ignoreIllegals: true }).value +
*                '</code></pre>';
*       } catch (__) {}
*     }
*
*     return '<pre><code class="hljs">' + md.utils.escapeHtml(str) + '</code></pre>';
*   }
* });
* ```
*
**/
function MarkdownIt(presetName, options) {
	if (!(this instanceof MarkdownIt)) return new MarkdownIt(presetName, options);
	if (!options) {
		if (!isString$1(presetName)) {
			options = presetName || {};
			presetName = "default";
		}
	}
	/**
	* MarkdownIt#inline -> ParserInline
	*
	* Instance of [[ParserInline]]. You may need it to add new rules when
	* writing plugins. For simple rules control use [[MarkdownIt.disable]] and
	* [[MarkdownIt.enable]].
	**/
	this.inline = new ParserInline();
	/**
	* MarkdownIt#block -> ParserBlock
	*
	* Instance of [[ParserBlock]]. You may need it to add new rules when
	* writing plugins. For simple rules control use [[MarkdownIt.disable]] and
	* [[MarkdownIt.enable]].
	**/
	this.block = new ParserBlock();
	/**
	* MarkdownIt#core -> Core
	*
	* Instance of [[Core]] chain executor. You may need it to add new rules when
	* writing plugins. For simple rules control use [[MarkdownIt.disable]] and
	* [[MarkdownIt.enable]].
	**/
	this.core = new Core();
	/**
	* MarkdownIt#renderer -> Renderer
	*
	* Instance of [[Renderer]]. Use it to modify output look. Or to add rendering
	* rules for new token types, generated by plugins.
	*
	* ##### Example
	*
	* ```javascript
	* var md = require('markdown-it')();
	*
	* function myToken(tokens, idx, options, env, self) {
	*   //...
	*   return result;
	* };
	*
	* md.renderer.rules['my_token'] = myToken
	* ```
	*
	* See [[Renderer]] docs and [source code](https://github.com/markdown-it/markdown-it/blob/master/lib/renderer.mjs).
	**/
	this.renderer = new Renderer();
	/**
	* MarkdownIt#linkify -> LinkifyIt
	*
	* [linkify-it](https://github.com/markdown-it/linkify-it) instance.
	* Used by [linkify](https://github.com/markdown-it/markdown-it/blob/master/lib/rules_core/linkify.mjs)
	* rule.
	**/
	this.linkify = new LinkifyIt();
	/**
	* MarkdownIt#validateLink(url) -> Boolean
	*
	* Link validation function. CommonMark allows too much in links. By default
	* we disable `javascript:`, `vbscript:`, `file:` schemas, and almost all `data:...` schemas
	* except some embedded image types.
	*
	* You can change this behaviour:
	*
	* ```javascript
	* var md = require('markdown-it')();
	* // enable everything
	* md.validateLink = function () { return true; }
	* ```
	**/
	this.validateLink = validateLink;
	/**
	* MarkdownIt#normalizeLink(url) -> String
	*
	* Function used to encode link url to a machine-readable format,
	* which includes url-encoding, punycode, etc.
	**/
	this.normalizeLink = normalizeLink;
	/**
	* MarkdownIt#normalizeLinkText(url) -> String
	*
	* Function used to decode link url to a human-readable format`
	**/
	this.normalizeLinkText = normalizeLinkText;
	/**
	* MarkdownIt#utils -> utils
	*
	* Assorted utility functions, useful to write plugins. See details
	* [here](https://github.com/markdown-it/markdown-it/blob/master/lib/common/utils.mjs).
	**/
	this.utils = utils_exports;
	/**
	* MarkdownIt#helpers -> helpers
	*
	* Link components parser functions, useful to write plugins. See details
	* [here](https://github.com/markdown-it/markdown-it/blob/master/lib/helpers).
	**/
	this.helpers = assign$1({}, helpers_exports);
	this.options = {};
	this.configure(presetName);
	if (options) this.set(options);
}
/** chainable
* MarkdownIt.set(options)
*
* Set parser options (in the same format as in constructor). Probably, you
* will never need it, but you can change options after constructor call.
*
* ##### Example
*
* ```javascript
* var md = require('markdown-it')()
*             .set({ html: true, breaks: true })
*             .set({ typographer: true });
* ```
*
* __Note:__ To achieve the best possible performance, don't modify a
* `markdown-it` instance options on the fly. If you need multiple configurations
* it's best to create multiple instances and initialize each with separate
* config.
**/
MarkdownIt.prototype.set = function(options) {
	assign$1(this.options, options);
	return this;
};
/** chainable, internal
* MarkdownIt.configure(presets)
*
* Batch load of all options and compenent settings. This is internal method,
* and you probably will not need it. But if you will - see available presets
* and data structure [here](https://github.com/markdown-it/markdown-it/tree/master/lib/presets)
*
* We strongly recommend to use presets instead of direct config loads. That
* will give better compatibility with next versions.
**/
MarkdownIt.prototype.configure = function(presets) {
	const self = this;
	if (isString$1(presets)) {
		const presetName = presets;
		presets = config[presetName];
		if (!presets) throw new Error("Wrong `markdown-it` preset \"" + presetName + "\", check name");
	}
	if (!presets) throw new Error("Wrong `markdown-it` preset, can't be empty");
	if (presets.options) self.set(presets.options);
	if (presets.components) Object.keys(presets.components).forEach(function(name) {
		if (presets.components[name].rules) self[name].ruler.enableOnly(presets.components[name].rules);
		if (presets.components[name].rules2) self[name].ruler2.enableOnly(presets.components[name].rules2);
	});
	return this;
};
/** chainable
* MarkdownIt.enable(list, ignoreInvalid)
* - list (String|Array): rule name or list of rule names to enable
* - ignoreInvalid (Boolean): set `true` to ignore errors when rule not found.
*
* Enable list or rules. It will automatically find appropriate components,
* containing rules with given names. If rule not found, and `ignoreInvalid`
* not set - throws exception.
*
* ##### Example
*
* ```javascript
* var md = require('markdown-it')()
*             .enable(['sub', 'sup'])
*             .disable('smartquotes');
* ```
**/
MarkdownIt.prototype.enable = function(list, ignoreInvalid) {
	let result = [];
	if (!Array.isArray(list)) list = [list];
	[
		"core",
		"block",
		"inline"
	].forEach(function(chain) {
		result = result.concat(this[chain].ruler.enable(list, true));
	}, this);
	result = result.concat(this.inline.ruler2.enable(list, true));
	const missed = list.filter(function(name) {
		return result.indexOf(name) < 0;
	});
	if (missed.length && !ignoreInvalid) throw new Error("MarkdownIt. Failed to enable unknown rule(s): " + missed);
	return this;
};
/** chainable
* MarkdownIt.disable(list, ignoreInvalid)
* - list (String|Array): rule name or list of rule names to disable.
* - ignoreInvalid (Boolean): set `true` to ignore errors when rule not found.
*
* The same as [[MarkdownIt.enable]], but turn specified rules off.
**/
MarkdownIt.prototype.disable = function(list, ignoreInvalid) {
	let result = [];
	if (!Array.isArray(list)) list = [list];
	[
		"core",
		"block",
		"inline"
	].forEach(function(chain) {
		result = result.concat(this[chain].ruler.disable(list, true));
	}, this);
	result = result.concat(this.inline.ruler2.disable(list, true));
	const missed = list.filter(function(name) {
		return result.indexOf(name) < 0;
	});
	if (missed.length && !ignoreInvalid) throw new Error("MarkdownIt. Failed to disable unknown rule(s): " + missed);
	return this;
};
/** chainable
* MarkdownIt.use(plugin, params)
*
* Load specified plugin with given params into current parser instance.
* It's just a sugar to call `plugin(md, params)` with curring.
*
* ##### Example
*
* ```javascript
* var iterator = require('markdown-it-for-inline');
* var md = require('markdown-it')()
*             .use(iterator, 'foo_replace', 'text', function (tokens, idx) {
*               tokens[idx].content = tokens[idx].content.replace(/foo/g, 'bar');
*             });
* ```
**/
MarkdownIt.prototype.use = function(plugin) {
	const args = [this].concat(Array.prototype.slice.call(arguments, 1));
	plugin.apply(plugin, args);
	return this;
};
/** internal
* MarkdownIt.parse(src, env) -> Array
* - src (String): source string
* - env (Object): environment sandbox
*
* Parse input string and return list of block tokens (special token type
* "inline" will contain list of inline tokens). You should not call this
* method directly, until you write custom renderer (for example, to produce
* AST).
*
* `env` is used to pass data between "distributed" rules and return additional
* metadata like reference info, needed for the renderer. It also can be used to
* inject data in specific cases. Usually, you will be ok to pass `{}`,
* and then pass updated object to renderer.
**/
MarkdownIt.prototype.parse = function(src, env) {
	if (typeof src !== "string") throw new Error("Input data should be a String");
	const state = new this.core.State(src, this, env);
	this.core.process(state);
	return state.tokens;
};
/**
* MarkdownIt.render(src [, env]) -> String
* - src (String): source string
* - env (Object): environment sandbox
*
* Render markdown string into html. It does all magic for you :).
*
* `env` can be used to inject additional metadata (`{}` by default).
* But you will not need it with high probability. See also comment
* in [[MarkdownIt.parse]].
**/
MarkdownIt.prototype.render = function(src, env) {
	env = env || {};
	return this.renderer.render(this.parse(src, env), this.options, env);
};
/** internal
* MarkdownIt.parseInline(src, env) -> Array
* - src (String): source string
* - env (Object): environment sandbox
*
* The same as [[MarkdownIt.parse]] but skip all block rules. It returns the
* block tokens list with the single `inline` element, containing parsed inline
* tokens in `children` property. Also updates `env` object.
**/
MarkdownIt.prototype.parseInline = function(src, env) {
	const state = new this.core.State(src, this, env);
	state.inlineMode = true;
	this.core.process(state);
	return state.tokens;
};
/**
* MarkdownIt.renderInline(src [, env]) -> String
* - src (String): source string
* - env (Object): environment sandbox
*
* Similar to [[MarkdownIt.render]] but for single paragraph content. Result
* will NOT be wrapped into `<p>` tags.
**/
MarkdownIt.prototype.renderInline = function(src, env) {
	env = env || {};
	return this.renderer.render(this.parseInline(src, env), this.options, env);
};
var core_default = (/* @__PURE__ */ __toESM((/* @__PURE__ */ __commonJSMin(((exports, module) => {
	function deepFreeze(obj) {
		if (obj instanceof Map) obj.clear = obj.delete = obj.set = function() {
			throw new Error("map is read-only");
		};
		else if (obj instanceof Set) obj.add = obj.clear = obj.delete = function() {
			throw new Error("set is read-only");
		};
		Object.freeze(obj);
		Object.getOwnPropertyNames(obj).forEach((name) => {
			const prop = obj[name];
			const type = typeof prop;
			if ((type === "object" || type === "function") && !Object.isFrozen(prop)) deepFreeze(prop);
		});
		return obj;
	}
	/** @typedef {import('highlight.js').CallbackResponse} CallbackResponse */
	/** @typedef {import('highlight.js').CompiledMode} CompiledMode */
	/** @implements CallbackResponse */
	var Response = class {
		/**
		* @param {CompiledMode} mode
		*/
		constructor(mode) {
			if (mode.data === void 0) mode.data = {};
			this.data = mode.data;
			this.isMatchIgnored = false;
		}
		ignoreMatch() {
			this.isMatchIgnored = true;
		}
	};
	/**
	* @param {string} value
	* @returns {string}
	*/
	function escapeHTML(value) {
		return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
	}
	/**
	* performs a shallow merge of multiple objects into one
	*
	* @template T
	* @param {T} original
	* @param {Record<string,any>[]} objects
	* @returns {T} a single new object
	*/
	function inherit$1(original, ...objects) {
		/** @type Record<string,any> */
		const result = Object.create(null);
		for (const key in original) result[key] = original[key];
		objects.forEach(function(obj) {
			for (const key in obj) result[key] = obj[key];
		});
		return result;
	}
	/**
	* @typedef {object} Renderer
	* @property {(text: string) => void} addText
	* @property {(node: Node) => void} openNode
	* @property {(node: Node) => void} closeNode
	* @property {() => string} value
	*/
	/** @typedef {{scope?: string, language?: string, sublanguage?: boolean}} Node */
	/** @typedef {{walk: (r: Renderer) => void}} Tree */
	/** */
	var SPAN_CLOSE = "</span>";
	/**
	* Determines if a node needs to be wrapped in <span>
	*
	* @param {Node} node */
	var emitsWrappingTags = (node) => {
		return !!node.scope;
	};
	/**
	*
	* @param {string} name
	* @param {{prefix:string}} options
	*/
	var scopeToCSSClass = (name, { prefix }) => {
		if (name.startsWith("language:")) return name.replace("language:", "language-");
		if (name.includes(".")) {
			const pieces = name.split(".");
			return [`${prefix}${pieces.shift()}`, ...pieces.map((x, i) => `${x}${"_".repeat(i + 1)}`)].join(" ");
		}
		return `${prefix}${name}`;
	};
	/** @type {Renderer} */
	var HTMLRenderer = class {
		/**
		* Creates a new HTMLRenderer
		*
		* @param {Tree} parseTree - the parse tree (must support `walk` API)
		* @param {{classPrefix: string}} options
		*/
		constructor(parseTree, options) {
			this.buffer = "";
			this.classPrefix = options.classPrefix;
			parseTree.walk(this);
		}
		/**
		* Adds texts to the output stream
		*
		* @param {string} text */
		addText(text) {
			this.buffer += escapeHTML(text);
		}
		/**
		* Adds a node open to the output stream (if needed)
		*
		* @param {Node} node */
		openNode(node) {
			if (!emitsWrappingTags(node)) return;
			const className = scopeToCSSClass(node.scope, { prefix: this.classPrefix });
			this.span(className);
		}
		/**
		* Adds a node close to the output stream (if needed)
		*
		* @param {Node} node */
		closeNode(node) {
			if (!emitsWrappingTags(node)) return;
			this.buffer += SPAN_CLOSE;
		}
		/**
		* returns the accumulated buffer
		*/
		value() {
			return this.buffer;
		}
		/**
		* Builds a span element
		*
		* @param {string} className */
		span(className) {
			this.buffer += `<span class="${className}">`;
		}
	};
	/** @typedef {{scope?: string, language?: string, children: Node[]} | string} Node */
	/** @typedef {{scope?: string, language?: string, children: Node[]} } DataNode */
	/** @typedef {import('highlight.js').Emitter} Emitter */
	/**  */
	/** @returns {DataNode} */
	var newNode = (opts = {}) => {
		/** @type DataNode */
		const result = { children: [] };
		Object.assign(result, opts);
		return result;
	};
	var TokenTree = class TokenTree {
		constructor() {
			/** @type DataNode */
			this.rootNode = newNode();
			this.stack = [this.rootNode];
		}
		get top() {
			return this.stack[this.stack.length - 1];
		}
		get root() {
			return this.rootNode;
		}
		/** @param {Node} node */
		add(node) {
			this.top.children.push(node);
		}
		/** @param {string} scope */
		openNode(scope) {
			/** @type Node */
			const node = newNode({ scope });
			this.add(node);
			this.stack.push(node);
		}
		closeNode() {
			if (this.stack.length > 1) return this.stack.pop();
		}
		closeAllNodes() {
			while (this.closeNode());
		}
		toJSON() {
			return JSON.stringify(this.rootNode, null, 4);
		}
		/**
		* @typedef { import("./html_renderer").Renderer } Renderer
		* @param {Renderer} builder
		*/
		walk(builder) {
			return this.constructor._walk(builder, this.rootNode);
		}
		/**
		* @param {Renderer} builder
		* @param {Node} node
		*/
		static _walk(builder, node) {
			if (typeof node === "string") builder.addText(node);
			else if (node.children) {
				builder.openNode(node);
				node.children.forEach((child) => this._walk(builder, child));
				builder.closeNode(node);
			}
			return builder;
		}
		/**
		* @param {Node} node
		*/
		static _collapse(node) {
			if (typeof node === "string") return;
			if (!node.children) return;
			if (node.children.every((el) => typeof el === "string")) node.children = [node.children.join("")];
			else node.children.forEach((child) => {
				TokenTree._collapse(child);
			});
		}
	};
	/**
	Currently this is all private API, but this is the minimal API necessary
	that an Emitter must implement to fully support the parser.
	
	Minimal interface:
	
	- addText(text)
	- __addSublanguage(emitter, subLanguageName)
	- startScope(scope)
	- endScope()
	- finalize()
	- toHTML()
	
	*/
	/**
	* @implements {Emitter}
	*/
	var TokenTreeEmitter = class extends TokenTree {
		/**
		* @param {*} options
		*/
		constructor(options) {
			super();
			this.options = options;
		}
		/**
		* @param {string} text
		*/
		addText(text) {
			if (text === "") return;
			this.add(text);
		}
		/** @param {string} scope */
		startScope(scope) {
			this.openNode(scope);
		}
		endScope() {
			this.closeNode();
		}
		/**
		* @param {Emitter & {root: DataNode}} emitter
		* @param {string} name
		*/
		__addSublanguage(emitter, name) {
			/** @type DataNode */
			const node = emitter.root;
			if (name) node.scope = `language:${name}`;
			this.add(node);
		}
		toHTML() {
			return new HTMLRenderer(this, this.options).value();
		}
		finalize() {
			this.closeAllNodes();
			return true;
		}
	};
	/**
	* @param {string} value
	* @returns {RegExp}
	* */
	/**
	* @param {RegExp | string } re
	* @returns {string}
	*/
	function source(re) {
		if (!re) return null;
		if (typeof re === "string") return re;
		return re.source;
	}
	/**
	* @param {RegExp | string } re
	* @returns {string}
	*/
	function lookahead(re) {
		return concat("(?=", re, ")");
	}
	/**
	* @param {RegExp | string } re
	* @returns {string}
	*/
	function anyNumberOfTimes(re) {
		return concat("(?:", re, ")*");
	}
	/**
	* @param {RegExp | string } re
	* @returns {string}
	*/
	function optional(re) {
		return concat("(?:", re, ")?");
	}
	/**
	* @param {...(RegExp | string) } args
	* @returns {string}
	*/
	function concat(...args) {
		return args.map((x) => source(x)).join("");
	}
	/**
	* @param { Array<string | RegExp | Object> } args
	* @returns {object}
	*/
	function stripOptionsFromArgs(args) {
		const opts = args[args.length - 1];
		if (typeof opts === "object" && opts.constructor === Object) {
			args.splice(args.length - 1, 1);
			return opts;
		} else return {};
	}
	/** @typedef { {capture?: boolean} } RegexEitherOptions */
	/**
	* Any of the passed expresssions may match
	*
	* Creates a huge this | this | that | that match
	* @param {(RegExp | string)[] | [...(RegExp | string)[], RegexEitherOptions]} args
	* @returns {string}
	*/
	function either(...args) {
		return "(" + (stripOptionsFromArgs(args).capture ? "" : "?:") + args.map((x) => source(x)).join("|") + ")";
	}
	/**
	* @param {RegExp | string} re
	* @returns {number}
	*/
	function countMatchGroups(re) {
		return new RegExp(re.toString() + "|").exec("").length - 1;
	}
	/**
	* Does lexeme start with a regular expression match at the beginning
	* @param {RegExp} re
	* @param {string} lexeme
	*/
	function startsWith(re, lexeme) {
		const match = re && re.exec(lexeme);
		return match && match.index === 0;
	}
	var BACKREF_RE = new RegExp(either(/\[(?:[^\\\]]|\\.)*\]/, /\(\?<(?![=!])[^>]+>/, /\(\?'[^']+'/, /\(\??/, /\\([1-9][0-9]*)/, /\\./));
	/**
	* @param {(string | RegExp)[]} regexps
	* @param {{joinWith: string}} opts
	* @returns {string}
	*/
	function _rewriteBackreferences(regexps, { joinWith }) {
		let numCaptures = 0;
		return regexps.map((regex) => {
			numCaptures += 1;
			const offset = numCaptures;
			let re = source(regex);
			let out = "";
			while (re.length > 0) {
				const match = BACKREF_RE.exec(re);
				if (!match) {
					out += re;
					break;
				}
				out += re.substring(0, match.index);
				re = re.substring(match.index + match[0].length);
				if (match[0][0] === "\\" && match[1]) out += "\\" + String(Number(match[1]) + offset);
				else {
					out += match[0];
					if (match[0] === "(" || /^\(\?[<']/.test(match[0])) numCaptures++;
				}
			}
			return out;
		}).map((re) => `(${re})`).join(joinWith);
	}
	/** @typedef {import('highlight.js').Mode} Mode */
	/** @typedef {import('highlight.js').ModeCallback} ModeCallback */
	var MATCH_NOTHING_RE = /\b\B/;
	var IDENT_RE = "[a-zA-Z]\\w*";
	var UNDERSCORE_IDENT_RE = "[a-zA-Z_]\\w*";
	var NUMBER_RE = "\\b\\d+(\\.\\d+)?";
	var C_NUMBER_RE = "(-?)(\\b0[xX][a-fA-F0-9]+|(\\b\\d+(\\.\\d*)?|\\.\\d+)([eE][-+]?\\d+)?)";
	var BINARY_NUMBER_RE = "\\b(0b[01]+)";
	var RE_STARTERS_RE = "!|!=|!==|%|%=|&|&&|&=|\\*|\\*=|\\+|\\+=|,|-|-=|/=|/|:|;|<<|<<=|<=|<|===|==|=|>>>=|>>=|>=|>>>|>>|>|\\?|\\[|\\{|\\(|\\^|\\^=|\\||\\|=|\\|\\||~";
	/**
	* @param { Partial<Mode> & {binary?: string | RegExp} } opts
	*/
	var SHEBANG = (opts = {}) => {
		const beginShebang = /^#![ ]*\//;
		if (opts.binary) opts.begin = concat(beginShebang, /.*\b/, opts.binary, /\b.*/);
		return inherit$1({
			scope: "meta",
			begin: beginShebang,
			end: /$/,
			relevance: 0,
			/** @type {ModeCallback} */
			"on:begin": (m, resp) => {
				if (m.index !== 0) resp.ignoreMatch();
			}
		}, opts);
	};
	var BACKSLASH_ESCAPE = {
		begin: "\\\\[\\s\\S]",
		relevance: 0
	};
	var APOS_STRING_MODE = {
		scope: "string",
		begin: "'",
		end: "'",
		illegal: "\\n",
		contains: [BACKSLASH_ESCAPE]
	};
	var QUOTE_STRING_MODE = {
		scope: "string",
		begin: "\"",
		end: "\"",
		illegal: "\\n",
		contains: [BACKSLASH_ESCAPE]
	};
	var PHRASAL_WORDS_MODE = { begin: /\b(a|an|the|are|I'm|isn't|don't|doesn't|won't|but|just|should|pretty|simply|enough|gonna|going|wtf|so|such|will|you|your|they|like|more)\b/ };
	/**
	* Creates a comment mode
	*
	* @param {string | RegExp} begin
	* @param {string | RegExp} end
	* @param {Mode | {}} [modeOptions]
	* @returns {Partial<Mode>}
	*/
	var COMMENT = function(begin, end, modeOptions = {}) {
		const mode = inherit$1({
			scope: "comment",
			begin,
			end,
			contains: []
		}, modeOptions);
		mode.contains.push({
			scope: "doctag",
			begin: "[ ]*(?=(TODO|FIXME|NOTE|BUG|OPTIMIZE|HACK|XXX):)",
			end: /(TODO|FIXME|NOTE|BUG|OPTIMIZE|HACK|XXX):/,
			excludeBegin: true,
			relevance: 0
		});
		const ENGLISH_WORD = either("I", "a", "is", "so", "us", "to", "at", "if", "in", "it", "on", /[A-Za-z]+['](d|ve|re|ll|t|s|n)/, /[A-Za-z]+[-][a-z]+/, /[A-Za-z][a-z]{2,}/);
		mode.contains.push({ begin: concat(/[ ]+/, "(", ENGLISH_WORD, /[.]?[:]?([.][ ]|[ ])/, "){3}") });
		return mode;
	};
	var C_LINE_COMMENT_MODE = COMMENT("//", "$");
	var C_BLOCK_COMMENT_MODE = COMMENT("/\\*", "\\*/");
	var HASH_COMMENT_MODE = COMMENT("#", "$");
	var NUMBER_MODE = {
		scope: "number",
		begin: NUMBER_RE,
		relevance: 0
	};
	var C_NUMBER_MODE = {
		scope: "number",
		begin: C_NUMBER_RE,
		relevance: 0
	};
	var BINARY_NUMBER_MODE = {
		scope: "number",
		begin: BINARY_NUMBER_RE,
		relevance: 0
	};
	var REGEXP_MODE = {
		scope: "regexp",
		begin: /\/(?=[^/\n]*\/)/,
		end: /\/[gimuy]*/,
		contains: [BACKSLASH_ESCAPE, {
			begin: /\[/,
			end: /\]/,
			relevance: 0,
			contains: [BACKSLASH_ESCAPE]
		}]
	};
	var TITLE_MODE = {
		scope: "title",
		begin: IDENT_RE,
		relevance: 0
	};
	var UNDERSCORE_TITLE_MODE = {
		scope: "title",
		begin: UNDERSCORE_IDENT_RE,
		relevance: 0
	};
	var METHOD_GUARD = {
		begin: "\\.\\s*[a-zA-Z_]\\w*",
		relevance: 0
	};
	/**
	* Adds end same as begin mechanics to a mode
	*
	* Your mode must include at least a single () match group as that first match
	* group is what is used for comparison
	* @param {Partial<Mode>} mode
	*/
	var END_SAME_AS_BEGIN = function(mode) {
		return Object.assign(mode, {
			/** @type {ModeCallback} */
			"on:begin": (m, resp) => {
				resp.data._beginMatch = m[1];
			},
			/** @type {ModeCallback} */
			"on:end": (m, resp) => {
				if (resp.data._beginMatch !== m[1]) resp.ignoreMatch();
			}
		});
	};
	var MODES = /*#__PURE__*/ Object.freeze({
		__proto__: null,
		APOS_STRING_MODE,
		BACKSLASH_ESCAPE,
		BINARY_NUMBER_MODE,
		BINARY_NUMBER_RE,
		COMMENT,
		C_BLOCK_COMMENT_MODE,
		C_LINE_COMMENT_MODE,
		C_NUMBER_MODE,
		C_NUMBER_RE,
		END_SAME_AS_BEGIN,
		HASH_COMMENT_MODE,
		IDENT_RE,
		MATCH_NOTHING_RE,
		METHOD_GUARD,
		NUMBER_MODE,
		NUMBER_RE,
		PHRASAL_WORDS_MODE,
		QUOTE_STRING_MODE,
		REGEXP_MODE,
		RE_STARTERS_RE,
		SHEBANG,
		TITLE_MODE,
		UNDERSCORE_IDENT_RE,
		UNDERSCORE_TITLE_MODE
	});
	/**
	@typedef {import('highlight.js').CallbackResponse} CallbackResponse
	@typedef {import('highlight.js').CompilerExt} CompilerExt
	*/
	/**
	* Skip a match if it has a preceding dot
	*
	* This is used for `beginKeywords` to prevent matching expressions such as
	* `bob.keyword.do()`. The mode compiler automatically wires this up as a
	* special _internal_ 'on:begin' callback for modes with `beginKeywords`
	* @param {RegExpMatchArray} match
	* @param {CallbackResponse} response
	*/
	function skipIfHasPrecedingDot(match, response) {
		if (match.input[match.index - 1] === ".") response.ignoreMatch();
	}
	/**
	*
	* @type {CompilerExt}
	*/
	function scopeClassName(mode, _parent) {
		if (mode.className !== void 0) {
			mode.scope = mode.className;
			delete mode.className;
		}
	}
	/**
	* `beginKeywords` syntactic sugar
	* @type {CompilerExt}
	*/
	function beginKeywords(mode, parent) {
		if (!parent) return;
		if (!mode.beginKeywords) return;
		mode.begin = "\\b(" + mode.beginKeywords.split(" ").join("|") + ")(?!\\.)(?=\\b|\\s)";
		mode.__beforeBegin = skipIfHasPrecedingDot;
		mode.keywords = mode.keywords || mode.beginKeywords;
		delete mode.beginKeywords;
		if (mode.relevance === void 0) mode.relevance = 0;
	}
	/**
	* Allow `illegal` to contain an array of illegal values
	* @type {CompilerExt}
	*/
	function compileIllegal(mode, _parent) {
		if (!Array.isArray(mode.illegal)) return;
		mode.illegal = either(...mode.illegal);
	}
	/**
	* `match` to match a single expression for readability
	* @type {CompilerExt}
	*/
	function compileMatch(mode, _parent) {
		if (!mode.match) return;
		if (mode.begin || mode.end) throw new Error("begin & end are not supported with match");
		mode.begin = mode.match;
		delete mode.match;
	}
	/**
	* provides the default 1 relevance to all modes
	* @type {CompilerExt}
	*/
	function compileRelevance(mode, _parent) {
		if (mode.relevance === void 0) mode.relevance = 1;
	}
	var beforeMatchExt = (mode, parent) => {
		if (!mode.beforeMatch) return;
		if (mode.starts) throw new Error("beforeMatch cannot be used with starts");
		const originalMode = Object.assign({}, mode);
		Object.keys(mode).forEach((key) => {
			delete mode[key];
		});
		mode.keywords = originalMode.keywords;
		mode.begin = concat(originalMode.beforeMatch, lookahead(originalMode.begin));
		mode.starts = {
			relevance: 0,
			contains: [Object.assign(originalMode, { endsParent: true })]
		};
		mode.relevance = 0;
		delete originalMode.beforeMatch;
	};
	var COMMON_KEYWORDS = [
		"of",
		"and",
		"for",
		"in",
		"not",
		"or",
		"if",
		"then",
		"parent",
		"list",
		"value"
	];
	var DEFAULT_KEYWORD_SCOPE = "keyword";
	/**
	* Given raw keywords from a language definition, compile them.
	*
	* @param {string | Record<string,string|string[]> | Array<string>} rawKeywords
	* @param {boolean} caseInsensitive
	*/
	function compileKeywords(rawKeywords, caseInsensitive, scopeName = DEFAULT_KEYWORD_SCOPE) {
		/** @type {import("highlight.js/private").KeywordDict} */
		const compiledKeywords = Object.create(null);
		if (typeof rawKeywords === "string") compileList(scopeName, rawKeywords.split(" "));
		else if (Array.isArray(rawKeywords)) compileList(scopeName, rawKeywords);
		else Object.keys(rawKeywords).forEach(function(scopeName) {
			Object.assign(compiledKeywords, compileKeywords(rawKeywords[scopeName], caseInsensitive, scopeName));
		});
		return compiledKeywords;
		/**
		* Compiles an individual list of keywords
		*
		* Ex: "for if when while|5"
		*
		* @param {string} scopeName
		* @param {Array<string>} keywordList
		*/
		function compileList(scopeName, keywordList) {
			if (caseInsensitive) keywordList = keywordList.map((x) => x.toLowerCase());
			keywordList.forEach(function(keyword) {
				const pair = keyword.split("|");
				compiledKeywords[pair[0]] = [scopeName, scoreForKeyword(pair[0], pair[1])];
			});
		}
	}
	/**
	* Returns the proper score for a given keyword
	*
	* Also takes into account comment keywords, which will be scored 0 UNLESS
	* another score has been manually assigned.
	* @param {string} keyword
	* @param {string} [providedScore]
	*/
	function scoreForKeyword(keyword, providedScore) {
		if (providedScore) return Number(providedScore);
		return commonKeyword(keyword) ? 0 : 1;
	}
	/**
	* Determines if a given keyword is common or not
	*
	* @param {string} keyword */
	function commonKeyword(keyword) {
		return COMMON_KEYWORDS.includes(keyword.toLowerCase());
	}
	/**
	* @type {Record<string, boolean>}
	*/
	var seenDeprecations = {};
	/**
	* @param {string} message
	*/
	var error = (message) => {
		console.error(message);
	};
	/**
	* @param {string} message
	* @param {any} args
	*/
	var warn = (message, ...args) => {
		console.log(`WARN: ${message}`, ...args);
	};
	/**
	* @param {string} version
	* @param {string} message
	*/
	var deprecated = (version, message) => {
		if (seenDeprecations[`${version}/${message}`]) return;
		console.log(`Deprecated as of ${version}. ${message}`);
		seenDeprecations[`${version}/${message}`] = true;
	};
	/**
	@typedef {import('highlight.js').CompiledMode} CompiledMode
	*/
	var MultiClassError = /* @__PURE__ */ new Error();
	/**
	* Renumbers labeled scope names to account for additional inner match
	* groups that otherwise would break everything.
	*
	* Lets say we 3 match scopes:
	*
	*   { 1 => ..., 2 => ..., 3 => ... }
	*
	* So what we need is a clean match like this:
	*
	*   (a)(b)(c) => [ "a", "b", "c" ]
	*
	* But this falls apart with inner match groups:
	*
	* (a)(((b)))(c) => ["a", "b", "b", "b", "c" ]
	*
	* Our scopes are now "out of alignment" and we're repeating `b` 3 times.
	* What needs to happen is the numbers are remapped:
	*
	*   { 1 => ..., 2 => ..., 5 => ... }
	*
	* We also need to know that the ONLY groups that should be output
	* are 1, 2, and 5.  This function handles this behavior.
	*
	* @param {CompiledMode} mode
	* @param {Array<RegExp | string>} regexes
	* @param {{key: "beginScope"|"endScope"}} opts
	*/
	function remapScopeNames(mode, regexes, { key }) {
		let offset = 0;
		const scopeNames = mode[key];
		/** @type Record<number,boolean> */
		const emit = {};
		/** @type Record<number,string> */
		const positions = {};
		for (let i = 1; i <= regexes.length; i++) {
			positions[i + offset] = scopeNames[i];
			emit[i + offset] = true;
			offset += countMatchGroups(regexes[i - 1]);
		}
		mode[key] = positions;
		mode[key]._emit = emit;
		mode[key]._multi = true;
	}
	/**
	* @param {CompiledMode} mode
	*/
	function beginMultiClass(mode) {
		if (!Array.isArray(mode.begin)) return;
		if (mode.skip || mode.excludeBegin || mode.returnBegin) {
			error("skip, excludeBegin, returnBegin not compatible with beginScope: {}");
			throw MultiClassError;
		}
		if (typeof mode.beginScope !== "object" || mode.beginScope === null) {
			error("beginScope must be object");
			throw MultiClassError;
		}
		remapScopeNames(mode, mode.begin, { key: "beginScope" });
		mode.begin = _rewriteBackreferences(mode.begin, { joinWith: "" });
	}
	/**
	* @param {CompiledMode} mode
	*/
	function endMultiClass(mode) {
		if (!Array.isArray(mode.end)) return;
		if (mode.skip || mode.excludeEnd || mode.returnEnd) {
			error("skip, excludeEnd, returnEnd not compatible with endScope: {}");
			throw MultiClassError;
		}
		if (typeof mode.endScope !== "object" || mode.endScope === null) {
			error("endScope must be object");
			throw MultiClassError;
		}
		remapScopeNames(mode, mode.end, { key: "endScope" });
		mode.end = _rewriteBackreferences(mode.end, { joinWith: "" });
	}
	/**
	* this exists only to allow `scope: {}` to be used beside `match:`
	* Otherwise `beginScope` would necessary and that would look weird
	
	{
	match: [ /def/, /\w+/ ]
	scope: { 1: "keyword" , 2: "title" }
	}
	
	* @param {CompiledMode} mode
	*/
	function scopeSugar(mode) {
		if (mode.scope && typeof mode.scope === "object" && mode.scope !== null) {
			mode.beginScope = mode.scope;
			delete mode.scope;
		}
	}
	/**
	* @param {CompiledMode} mode
	*/
	function MultiClass(mode) {
		scopeSugar(mode);
		if (typeof mode.beginScope === "string") mode.beginScope = { _wrap: mode.beginScope };
		if (typeof mode.endScope === "string") mode.endScope = { _wrap: mode.endScope };
		beginMultiClass(mode);
		endMultiClass(mode);
	}
	/**
	@typedef {import('highlight.js').Mode} Mode
	@typedef {import('highlight.js').CompiledMode} CompiledMode
	@typedef {import('highlight.js').Language} Language
	@typedef {import('highlight.js').HLJSPlugin} HLJSPlugin
	@typedef {import('highlight.js').CompiledLanguage} CompiledLanguage
	*/
	/**
	* Compiles a language definition result
	*
	* Given the raw result of a language definition (Language), compiles this so
	* that it is ready for highlighting code.
	* @param {Language} language
	* @returns {CompiledLanguage}
	*/
	function compileLanguage(language) {
		/**
		* Builds a regex with the case sensitivity of the current language
		*
		* @param {RegExp | string} value
		* @param {boolean} [global]
		*/
		function langRe(value, global) {
			return new RegExp(source(value), "m" + (language.case_insensitive ? "i" : "") + (language.unicodeRegex ? "u" : "") + (global ? "g" : ""));
		}
		/**
		Stores multiple regular expressions and allows you to quickly search for
		them all in a string simultaneously - returning the first match.  It does
		this by creating a huge (a|b|c) regex - each individual item wrapped with ()
		and joined by `|` - using match groups to track position.  When a match is
		found checking which position in the array has content allows us to figure
		out which of the original regexes / match groups triggered the match.
		
		The match object itself (the result of `Regex.exec`) is returned but also
		enhanced by merging in any meta-data that was registered with the regex.
		This is how we keep track of which mode matched, and what type of rule
		(`illegal`, `begin`, end, etc).
		*/
		class MultiRegex {
			constructor() {
				this.matchIndexes = {};
				this.regexes = [];
				this.matchAt = 1;
				this.position = 0;
			}
			addRule(re, opts) {
				opts.position = this.position++;
				this.matchIndexes[this.matchAt] = opts;
				this.regexes.push([opts, re]);
				this.matchAt += countMatchGroups(re) + 1;
			}
			compile() {
				if (this.regexes.length === 0) this.exec = () => null;
				const terminators = this.regexes.map((el) => el[1]);
				this.matcherRe = langRe(_rewriteBackreferences(terminators, { joinWith: "|" }), true);
				this.lastIndex = 0;
			}
			/** @param {string} s */
			exec(s) {
				this.matcherRe.lastIndex = this.lastIndex;
				const match = this.matcherRe.exec(s);
				if (!match) return null;
				const i = match.findIndex((el, i) => i > 0 && el !== void 0);
				const matchData = this.matchIndexes[i];
				match.splice(0, i);
				return Object.assign(match, matchData);
			}
		}
		class ResumableMultiRegex {
			constructor() {
				this.rules = [];
				this.multiRegexes = [];
				this.count = 0;
				this.lastIndex = 0;
				this.regexIndex = 0;
			}
			getMatcher(index) {
				if (this.multiRegexes[index]) return this.multiRegexes[index];
				const matcher = new MultiRegex();
				this.rules.slice(index).forEach(([re, opts]) => matcher.addRule(re, opts));
				matcher.compile();
				this.multiRegexes[index] = matcher;
				return matcher;
			}
			resumingScanAtSamePosition() {
				return this.regexIndex !== 0;
			}
			considerAll() {
				this.regexIndex = 0;
			}
			addRule(re, opts) {
				this.rules.push([re, opts]);
				if (opts.type === "begin") this.count++;
			}
			/** @param {string} s */
			exec(s) {
				const m = this.getMatcher(this.regexIndex);
				m.lastIndex = this.lastIndex;
				let result = m.exec(s);
				if (this.resumingScanAtSamePosition()) if (result && result.index === this.lastIndex);
				else {
					const m2 = this.getMatcher(0);
					m2.lastIndex = this.lastIndex + 1;
					result = m2.exec(s);
				}
				if (result) {
					this.regexIndex += result.position + 1;
					if (this.regexIndex === this.count) this.considerAll();
				}
				return result;
			}
		}
		/**
		* Given a mode, builds a huge ResumableMultiRegex that can be used to walk
		* the content and find matches.
		*
		* @param {CompiledMode} mode
		* @returns {ResumableMultiRegex}
		*/
		function buildModeRegex(mode) {
			const mm = new ResumableMultiRegex();
			mode.contains.forEach((term) => mm.addRule(term.begin, {
				rule: term,
				type: "begin"
			}));
			if (mode.terminatorEnd) mm.addRule(mode.terminatorEnd, { type: "end" });
			if (mode.illegal) mm.addRule(mode.illegal, { type: "illegal" });
			return mm;
		}
		/** skip vs abort vs ignore
		*
		* @skip   - The mode is still entered and exited normally (and contains rules apply),
		*           but all content is held and added to the parent buffer rather than being
		*           output when the mode ends.  Mostly used with `sublanguage` to build up
		*           a single large buffer than can be parsed by sublanguage.
		*
		*             - The mode begin ands ends normally.
		*             - Content matched is added to the parent mode buffer.
		*             - The parser cursor is moved forward normally.
		*
		* @abort  - A hack placeholder until we have ignore.  Aborts the mode (as if it
		*           never matched) but DOES NOT continue to match subsequent `contains`
		*           modes.  Abort is bad/suboptimal because it can result in modes
		*           farther down not getting applied because an earlier rule eats the
		*           content but then aborts.
		*
		*             - The mode does not begin.
		*             - Content matched by `begin` is added to the mode buffer.
		*             - The parser cursor is moved forward accordingly.
		*
		* @ignore - Ignores the mode (as if it never matched) and continues to match any
		*           subsequent `contains` modes.  Ignore isn't technically possible with
		*           the current parser implementation.
		*
		*             - The mode does not begin.
		*             - Content matched by `begin` is ignored.
		*             - The parser cursor is not moved forward.
		*/
		/**
		* Compiles an individual mode
		*
		* This can raise an error if the mode contains certain detectable known logic
		* issues.
		* @param {Mode} mode
		* @param {CompiledMode | null} [parent]
		* @returns {CompiledMode | never}
		*/
		function compileMode(mode, parent) {
			const cmode = mode;
			if (mode.isCompiled) return cmode;
			[
				scopeClassName,
				compileMatch,
				MultiClass,
				beforeMatchExt
			].forEach((ext) => ext(mode, parent));
			language.compilerExtensions.forEach((ext) => ext(mode, parent));
			mode.__beforeBegin = null;
			[
				beginKeywords,
				compileIllegal,
				compileRelevance
			].forEach((ext) => ext(mode, parent));
			mode.isCompiled = true;
			let keywordPattern = null;
			if (typeof mode.keywords === "object" && mode.keywords.$pattern) {
				mode.keywords = Object.assign({}, mode.keywords);
				keywordPattern = mode.keywords.$pattern;
				delete mode.keywords.$pattern;
			}
			keywordPattern = keywordPattern || /\w+/;
			if (mode.keywords) mode.keywords = compileKeywords(mode.keywords, language.case_insensitive);
			cmode.keywordPatternRe = langRe(keywordPattern, true);
			if (parent) {
				if (!mode.begin) mode.begin = /\B|\b/;
				cmode.beginRe = langRe(cmode.begin);
				if (!mode.end && !mode.endsWithParent) mode.end = /\B|\b/;
				if (mode.end) cmode.endRe = langRe(cmode.end);
				cmode.terminatorEnd = source(cmode.end) || "";
				if (mode.endsWithParent && parent.terminatorEnd) cmode.terminatorEnd += (mode.end ? "|" : "") + parent.terminatorEnd;
			}
			if (mode.illegal) cmode.illegalRe = langRe(mode.illegal);
			if (!mode.contains) mode.contains = [];
			mode.contains = [].concat(...mode.contains.map(function(c) {
				return expandOrCloneMode(c === "self" ? mode : c);
			}));
			mode.contains.forEach(function(c) {
				compileMode(c, cmode);
			});
			if (mode.starts) compileMode(mode.starts, parent);
			cmode.matcher = buildModeRegex(cmode);
			return cmode;
		}
		if (!language.compilerExtensions) language.compilerExtensions = [];
		if (language.contains && language.contains.includes("self")) throw new Error("ERR: contains `self` is not supported at the top-level of a language.  See documentation.");
		language.classNameAliases = inherit$1(language.classNameAliases || {});
		return compileMode(language);
	}
	/**
	* Determines if a mode has a dependency on it's parent or not
	*
	* If a mode does have a parent dependency then often we need to clone it if
	* it's used in multiple places so that each copy points to the correct parent,
	* where-as modes without a parent can often safely be re-used at the bottom of
	* a mode chain.
	*
	* @param {Mode | null} mode
	* @returns {boolean} - is there a dependency on the parent?
	* */
	function dependencyOnParent(mode) {
		if (!mode) return false;
		return mode.endsWithParent || dependencyOnParent(mode.starts);
	}
	/**
	* Expands a mode or clones it if necessary
	*
	* This is necessary for modes with parental dependenceis (see notes on
	* `dependencyOnParent`) and for nodes that have `variants` - which must then be
	* exploded into their own individual modes at compile time.
	*
	* @param {Mode} mode
	* @returns {Mode | Mode[]}
	* */
	function expandOrCloneMode(mode) {
		if (mode.variants && !mode.cachedVariants) mode.cachedVariants = mode.variants.map(function(variant) {
			return inherit$1(mode, { variants: null }, variant);
		});
		if (mode.cachedVariants) return mode.cachedVariants;
		if (dependencyOnParent(mode)) return inherit$1(mode, { starts: mode.starts ? inherit$1(mode.starts) : null });
		if (Object.isFrozen(mode)) return inherit$1(mode);
		return mode;
	}
	var version = "11.12.0";
	var HTMLInjectionError = class extends Error {
		constructor(reason, html) {
			super(reason);
			this.name = "HTMLInjectionError";
			this.html = html;
		}
	};
	/**
	@typedef {import('highlight.js').Mode} Mode
	@typedef {import('highlight.js').CompiledMode} CompiledMode
	@typedef {import('highlight.js').CompiledScope} CompiledScope
	@typedef {import('highlight.js').Language} Language
	@typedef {import('highlight.js').HLJSApi} HLJSApi
	@typedef {import('highlight.js').HLJSPlugin} HLJSPlugin
	@typedef {import('highlight.js').PluginEvent} PluginEvent
	@typedef {import('highlight.js').HLJSOptions} HLJSOptions
	@typedef {import('highlight.js').LanguageFn} LanguageFn
	@typedef {import('highlight.js').HighlightedHTMLElement} HighlightedHTMLElement
	@typedef {import('highlight.js').BeforeHighlightContext} BeforeHighlightContext
	@typedef {import('highlight.js/private').MatchType} MatchType
	@typedef {import('highlight.js/private').KeywordData} KeywordData
	@typedef {import('highlight.js/private').EnhancedMatch} EnhancedMatch
	@typedef {import('highlight.js/private').AnnotatedError} AnnotatedError
	@typedef {import('highlight.js').AutoHighlightResult} AutoHighlightResult
	@typedef {import('highlight.js').HighlightOptions} HighlightOptions
	@typedef {import('highlight.js').HighlightResult} HighlightResult
	*/
	var escape = escapeHTML;
	var inherit = inherit$1;
	var NO_MATCH = Symbol("nomatch");
	var MAX_KEYWORD_HITS = 7;
	/**
	* @param {any} hljs - object that is extended (legacy)
	* @returns {HLJSApi}
	*/
	var HLJS = function(hljs) {
		/** @type {Record<string, Language>} */
		const languages = Object.create(null);
		/** @type {Record<string, string>} */
		const aliases = Object.create(null);
		/** @type {HLJSPlugin[]} */
		const plugins = [];
		let SAFE_MODE = true;
		const LANGUAGE_NOT_FOUND = "Could not find the language '{}', did you forget to load/include a language module?";
		/** @type {Language} */
		const PLAINTEXT_LANGUAGE = {
			disableAutodetect: true,
			name: "Plain text",
			contains: []
		};
		/** @type HLJSOptions */
		let options = {
			ignoreUnescapedHTML: false,
			throwUnescapedHTML: false,
			noHighlightRe: /^(no-?highlight)$/i,
			languageDetectRe: /\blang(?:uage)?-([\w-]+)\b/i,
			classPrefix: "hljs-",
			cssSelector: "pre code",
			languages: null,
			__emitter: TokenTreeEmitter
		};
		/**
		* Tests a language name to see if highlighting should be skipped
		* @param {string} languageName
		*/
		function shouldNotHighlight(languageName) {
			return options.noHighlightRe.test(languageName);
		}
		/**
		* @param {HighlightedHTMLElement} block - the HTML element to determine language for
		*/
		function blockLanguage(block) {
			let classes = block.className + " ";
			classes += block.parentNode ? block.parentNode.className : "";
			const match = options.languageDetectRe.exec(classes);
			if (match) {
				const language = getLanguage(match[1]);
				if (!language) {
					warn(LANGUAGE_NOT_FOUND.replace("{}", match[1]));
					warn("Falling back to no-highlight mode for this block.", block);
				}
				return language ? match[1] : "no-highlight";
			}
			return classes.split(/\s+/).find((_class) => shouldNotHighlight(_class) || getLanguage(_class));
		}
		/**
		* Core highlighting function.
		*
		* OLD API
		* highlight(lang, code, ignoreIllegals, continuation)
		*
		* NEW API
		* highlight(code, {lang, ignoreIllegals})
		*
		* @param {string} codeOrLanguageName - the language to use for highlighting
		* @param {string | HighlightOptions} optionsOrCode - the code to highlight
		* @param {boolean} [ignoreIllegals] - whether to ignore illegal matches, default is to bail
		*
		* @returns {HighlightResult} Result - an object that represents the result
		* @property {string} language - the language name
		* @property {number} relevance - the relevance score
		* @property {string} value - the highlighted HTML code
		* @property {string} code - the original raw code
		* @property {CompiledMode} top - top of the current mode stack
		* @property {boolean} illegal - indicates whether any illegal matches were found
		*/
		function highlight(codeOrLanguageName, optionsOrCode, ignoreIllegals) {
			let code = "";
			let languageName = "";
			if (typeof optionsOrCode === "object") {
				code = codeOrLanguageName;
				ignoreIllegals = optionsOrCode.ignoreIllegals;
				languageName = optionsOrCode.language;
			} else {
				deprecated("10.7.0", "highlight(lang, code, ...args) has been deprecated.");
				deprecated("10.7.0", "Please use highlight(code, options) instead.\nhttps://github.com/highlightjs/highlight.js/issues/2277");
				languageName = codeOrLanguageName;
				code = optionsOrCode;
			}
			if (ignoreIllegals === void 0) ignoreIllegals = true;
			/** @type {BeforeHighlightContext} */
			const context = {
				code,
				language: languageName
			};
			fire("before:highlight", context);
			const result = context.result ? context.result : _highlight(context.language, context.code, ignoreIllegals);
			result.code = context.code;
			fire("after:highlight", result);
			return result;
		}
		/**
		* private highlight that's used internally and does not fire callbacks
		*
		* @param {string} languageName - the language to use for highlighting
		* @param {string} codeToHighlight - the code to highlight
		* @param {boolean?} [ignoreIllegals] - whether to ignore illegal matches, default is to bail
		* @param {CompiledMode?} [continuation] - current continuation mode, if any
		* @returns {HighlightResult} - result of the highlight operation
		*/
		function _highlight(languageName, codeToHighlight, ignoreIllegals, continuation) {
			const keywordHits = Object.create(null);
			/**
			* Return keyword data if a match is a keyword
			* @param {CompiledMode} mode - current mode
			* @param {string} matchText - the textual match
			* @returns {KeywordData | false}
			*/
			function keywordData(mode, matchText) {
				return mode.keywords[matchText];
			}
			function processKeywords() {
				if (!top.keywords) {
					emitter.addText(modeBuffer);
					return;
				}
				let lastIndex = 0;
				top.keywordPatternRe.lastIndex = 0;
				let match = top.keywordPatternRe.exec(modeBuffer);
				let buf = "";
				while (match) {
					buf += modeBuffer.substring(lastIndex, match.index);
					const word = language.case_insensitive ? match[0].toLowerCase() : match[0];
					const data = keywordData(top, word);
					if (data) {
						const [kind, keywordRelevance] = data;
						emitter.addText(buf);
						buf = "";
						keywordHits[word] = (keywordHits[word] || 0) + 1;
						if (keywordHits[word] <= MAX_KEYWORD_HITS) relevance += keywordRelevance;
						if (kind.startsWith("_")) buf += match[0];
						else {
							const cssClass = language.classNameAliases[kind] || kind;
							emitKeyword(match[0], cssClass);
						}
					} else buf += match[0];
					lastIndex = top.keywordPatternRe.lastIndex;
					match = top.keywordPatternRe.exec(modeBuffer);
				}
				buf += modeBuffer.substring(lastIndex);
				emitter.addText(buf);
			}
			function processSubLanguage() {
				if (modeBuffer === "") return;
				/** @type HighlightResult */
				let result = null;
				if (typeof top.subLanguage === "string") {
					if (!languages[top.subLanguage]) {
						emitter.addText(modeBuffer);
						return;
					}
					result = _highlight(top.subLanguage, modeBuffer, true, continuations[top.subLanguage]);
					continuations[top.subLanguage] = result._top;
				} else result = highlightAuto(modeBuffer, top.subLanguage.length ? top.subLanguage : null);
				if (top.relevance > 0) relevance += result.relevance;
				emitter.__addSublanguage(result._emitter, result.language);
			}
			function processBuffer() {
				if (top.subLanguage != null) processSubLanguage();
				else processKeywords();
				modeBuffer = "";
			}
			/**
			* @param {string} text
			* @param {string} scope
			*/
			function emitKeyword(keyword, scope) {
				if (keyword === "") return;
				emitter.startScope(scope);
				emitter.addText(keyword);
				emitter.endScope();
			}
			/**
			* @param {CompiledScope} scope
			* @param {RegExpMatchArray} match
			*/
			function emitMultiClass(scope, match) {
				let i = 1;
				const max = match.length - 1;
				while (i <= max) {
					if (!scope._emit[i]) {
						i++;
						continue;
					}
					const klass = language.classNameAliases[scope[i]] || scope[i];
					const text = match[i];
					if (klass) emitKeyword(text, klass);
					else {
						modeBuffer = text;
						processKeywords();
						modeBuffer = "";
					}
					i++;
				}
			}
			/**
			* @param {CompiledMode} mode - new mode to start
			* @param {RegExpMatchArray} match
			*/
			function startNewMode(mode, match) {
				if (mode.scope && typeof mode.scope === "string") emitter.openNode(language.classNameAliases[mode.scope] || mode.scope);
				if (mode.beginScope) {
					if (mode.beginScope._wrap) {
						emitKeyword(modeBuffer, language.classNameAliases[mode.beginScope._wrap] || mode.beginScope._wrap);
						modeBuffer = "";
					} else if (mode.beginScope._multi) {
						emitMultiClass(mode.beginScope, match);
						modeBuffer = "";
					}
				}
				top = Object.create(mode, { parent: { value: top } });
				return top;
			}
			/**
			* @param {CompiledMode } mode - the mode to potentially end
			* @param {RegExpMatchArray} match - the latest match
			* @param {string} matchPlusRemainder - match plus remainder of content
			* @returns {CompiledMode | void} - the next mode, or if void continue on in current mode
			*/
			function endOfMode(mode, match, matchPlusRemainder) {
				let matched = startsWith(mode.endRe, matchPlusRemainder);
				if (matched) {
					if (mode["on:end"]) {
						const resp = new Response(mode);
						mode["on:end"](match, resp);
						if (resp.isMatchIgnored) matched = false;
					}
					if (matched) {
						while (mode.endsParent && mode.parent) mode = mode.parent;
						return mode;
					}
				}
				if (mode.endsWithParent) return endOfMode(mode.parent, match, matchPlusRemainder);
			}
			/**
			* Handle matching but then ignoring a sequence of text
			*
			* @param {string} lexeme - string containing full match text
			*/
			function doIgnore(lexeme) {
				if (top.matcher.regexIndex === 0) {
					modeBuffer += lexeme[0];
					return 1;
				} else {
					resumeScanAtSamePosition = true;
					return 0;
				}
			}
			/**
			* Handle the start of a new potential mode match
			*
			* @param {EnhancedMatch} match - the current match
			* @returns {number} how far to advance the parse cursor
			*/
			function doBeginMatch(match) {
				const lexeme = match[0];
				const newMode = match.rule;
				const resp = new Response(newMode);
				const beforeCallbacks = [newMode.__beforeBegin, newMode["on:begin"]];
				for (const cb of beforeCallbacks) {
					if (!cb) continue;
					cb(match, resp);
					if (resp.isMatchIgnored) return doIgnore(lexeme);
				}
				if (newMode.skip) modeBuffer += lexeme;
				else {
					if (newMode.excludeBegin) modeBuffer += lexeme;
					processBuffer();
					if (!newMode.returnBegin && !newMode.excludeBegin) modeBuffer = lexeme;
				}
				startNewMode(newMode, match);
				return newMode.returnBegin ? 0 : lexeme.length;
			}
			/**
			* Handle the potential end of mode
			*
			* @param {RegExpMatchArray} match - the current match
			*/
			function doEndMatch(match) {
				const lexeme = match[0];
				const matchPlusRemainder = codeToHighlight.substring(match.index);
				const endMode = endOfMode(top, match, matchPlusRemainder);
				if (!endMode) return NO_MATCH;
				const origin = top;
				if (top.endScope && top.endScope._wrap) {
					processBuffer();
					emitKeyword(lexeme, top.endScope._wrap);
				} else if (top.endScope && top.endScope._multi) {
					processBuffer();
					emitMultiClass(top.endScope, match);
				} else if (origin.skip) modeBuffer += lexeme;
				else {
					if (!(origin.returnEnd || origin.excludeEnd)) modeBuffer += lexeme;
					processBuffer();
					if (origin.excludeEnd) modeBuffer = lexeme;
				}
				do {
					if (top.scope) emitter.closeNode();
					if (!top.skip && !top.subLanguage) relevance += top.relevance;
					top = top.parent;
				} while (top !== endMode.parent);
				if (endMode.starts) startNewMode(endMode.starts, match);
				return origin.returnEnd ? 0 : lexeme.length;
			}
			function processContinuations() {
				const list = [];
				for (let current = top; current !== language; current = current.parent) if (current.scope) list.unshift(current.scope);
				list.forEach((item) => emitter.openNode(item));
			}
			/** @type {{type?: MatchType, index?: number, rule?: Mode}}} */
			let lastMatch = {};
			/**
			*  Process an individual match
			*
			* @param {string} textBeforeMatch - text preceding the match (since the last match)
			* @param {EnhancedMatch} [match] - the match itself
			*/
			function processLexeme(textBeforeMatch, match) {
				const lexeme = match && match[0];
				modeBuffer += textBeforeMatch;
				if (lexeme == null) {
					processBuffer();
					return 0;
				}
				if (lastMatch.type === "begin" && match.type === "end" && lastMatch.index === match.index && lexeme === "") {
					modeBuffer += codeToHighlight.slice(match.index, match.index + 1);
					if (!SAFE_MODE) {
						/** @type {AnnotatedError} */
						const err = /* @__PURE__ */ new Error(`0 width match regex (${languageName})`);
						err.languageName = languageName;
						err.badRule = lastMatch.rule;
						throw err;
					}
					return 1;
				}
				lastMatch = match;
				if (match.type === "begin") return doBeginMatch(match);
				else if (match.type === "illegal" && !ignoreIllegals) {
					/** @type {AnnotatedError} */
					const err = /* @__PURE__ */ new Error("Illegal lexeme \"" + lexeme + "\" for mode \"" + (top.scope || "<unnamed>") + "\"");
					err.mode = top;
					throw err;
				} else if (match.type === "end") {
					const processed = doEndMatch(match);
					if (processed !== NO_MATCH) return processed;
				}
				if (match.type === "illegal" && lexeme === "") {
					if (match.index === codeToHighlight.length);
					else modeBuffer += "\n";
					return 1;
				}
				if (iterations > 1e5 && iterations > match.index * 3) throw /* @__PURE__ */ new Error("potential infinite loop, way more iterations than matches");
				modeBuffer += lexeme;
				return lexeme.length;
			}
			const language = getLanguage(languageName);
			if (!language) {
				error(LANGUAGE_NOT_FOUND.replace("{}", languageName));
				throw new Error("Unknown language: \"" + languageName + "\"");
			}
			const md = compileLanguage(language);
			let result = "";
			/** @type {CompiledMode} */
			let top = continuation || md;
			/** @type Record<string,CompiledMode> */
			const continuations = {};
			const emitter = new options.__emitter(options);
			processContinuations();
			let modeBuffer = "";
			let relevance = 0;
			let index = 0;
			let iterations = 0;
			let resumeScanAtSamePosition = false;
			try {
				if (!language.__emitTokens) {
					top.matcher.considerAll();
					for (;;) {
						iterations++;
						if (resumeScanAtSamePosition) resumeScanAtSamePosition = false;
						else top.matcher.considerAll();
						top.matcher.lastIndex = index;
						const match = top.matcher.exec(codeToHighlight);
						if (!match) break;
						const processedCount = processLexeme(codeToHighlight.substring(index, match.index), match);
						index = match.index + processedCount;
					}
					processLexeme(codeToHighlight.substring(index));
				} else language.__emitTokens(codeToHighlight, emitter);
				emitter.finalize();
				result = emitter.toHTML();
				return {
					language: languageName,
					value: result,
					relevance,
					illegal: false,
					_emitter: emitter,
					_top: top
				};
			} catch (err) {
				if (err.message && err.message.includes("Illegal")) return {
					language: languageName,
					value: escape(codeToHighlight),
					illegal: true,
					relevance: 0,
					_illegalBy: {
						message: err.message,
						index,
						context: codeToHighlight.slice(index - 100, index + 100),
						mode: err.mode,
						resultSoFar: result
					},
					_emitter: emitter
				};
				else if (SAFE_MODE) return {
					language: languageName,
					value: escape(codeToHighlight),
					illegal: false,
					relevance: 0,
					errorRaised: err,
					_emitter: emitter,
					_top: top
				};
				else throw err;
			}
		}
		/**
		* returns a valid highlight result, without actually doing any actual work,
		* auto highlight starts with this and it's possible for small snippets that
		* auto-detection may not find a better match
		* @param {string} code
		* @returns {HighlightResult}
		*/
		function justTextHighlightResult(code) {
			const result = {
				value: escape(code),
				illegal: false,
				relevance: 0,
				_top: PLAINTEXT_LANGUAGE,
				_emitter: new options.__emitter(options)
			};
			result._emitter.addText(code);
			return result;
		}
		/**
		Highlighting with language detection. Accepts a string with the code to
		highlight. Returns an object with the following properties:
		
		- language (detected language)
		- relevance (int)
		- value (an HTML string with highlighting markup)
		- secondBest (object with the same structure for second-best heuristically
		detected language, may be absent)
		
		@param {string} code
		@param {Array<string>} [languageSubset]
		@returns {AutoHighlightResult}
		*/
		function highlightAuto(code, languageSubset) {
			languageSubset = languageSubset || options.languages || Object.keys(languages);
			const plaintext = justTextHighlightResult(code);
			const results = languageSubset.filter(getLanguage).filter(autoDetection).map((name) => _highlight(name, code, false));
			results.unshift(plaintext);
			const [best, secondBest] = results.sort((a, b) => {
				if (a.relevance !== b.relevance) return b.relevance - a.relevance;
				if (a.language && b.language) {
					if (getLanguage(a.language).supersetOf === b.language) return 1;
					else if (getLanguage(b.language).supersetOf === a.language) return -1;
				}
				return 0;
			});
			/** @type {AutoHighlightResult} */
			const result = best;
			result.secondBest = secondBest;
			return result;
		}
		/**
		* Builds new class name for block given the language name
		*
		* @param {HTMLElement} element
		* @param {string} [currentLang]
		* @param {string} [resultLang]
		*/
		function updateClassName(element, currentLang, resultLang) {
			const language = currentLang && aliases[currentLang] || resultLang;
			element.classList.add("hljs");
			element.classList.add(`language-${language}`);
		}
		/**
		* Applies highlighting to a DOM node containing code.
		*
		* @param {HighlightedHTMLElement} element - the HTML element to highlight
		*/
		function highlightElement(element) {
			/** @type HTMLElement */
			let node = null;
			const language = blockLanguage(element);
			if (shouldNotHighlight(language)) return;
			fire("before:highlightElement", {
				el: element,
				language
			});
			if (element.dataset.highlighted) {
				console.log("Element previously highlighted. To highlight again, first unset `dataset.highlighted`.", element);
				return;
			}
			if (element.children.length > 0) {
				if (!options.ignoreUnescapedHTML) {
					console.warn("One of your code blocks includes unescaped HTML. This is a potentially serious security risk.");
					console.warn("https://github.com/highlightjs/highlight.js/wiki/security");
					console.warn("The element with unescaped HTML:");
					console.warn(element);
				}
				if (options.throwUnescapedHTML) throw new HTMLInjectionError("One of your code blocks includes unescaped HTML.", element.innerHTML);
			}
			node = element;
			const text = node.textContent;
			const result = language ? highlight(text, {
				language,
				ignoreIllegals: true
			}) : highlightAuto(text);
			element.innerHTML = result.value;
			element.dataset.highlighted = "yes";
			updateClassName(element, language, result.language);
			element.result = {
				language: result.language,
				re: result.relevance,
				relevance: result.relevance
			};
			if (result.secondBest) element.secondBest = {
				language: result.secondBest.language,
				relevance: result.secondBest.relevance
			};
			fire("after:highlightElement", {
				el: element,
				result,
				text
			});
		}
		/**
		* Updates highlight.js global options with the passed options
		*
		* @param {Partial<HLJSOptions>} userOptions
		*/
		function configure(userOptions) {
			options = inherit(options, userOptions);
		}
		const initHighlighting = () => {
			highlightAll();
			deprecated("10.6.0", "initHighlighting() deprecated.  Use highlightAll() now.");
		};
		function initHighlightingOnLoad() {
			highlightAll();
			deprecated("10.6.0", "initHighlightingOnLoad() deprecated.  Use highlightAll() now.");
		}
		let wantsHighlight = false;
		/**
		* auto-highlights all pre>code elements on the page
		*/
		function highlightAll() {
			function boot() {
				highlightAll();
			}
			if (document.readyState === "loading") {
				if (!wantsHighlight) window.addEventListener("DOMContentLoaded", boot, false);
				wantsHighlight = true;
				return;
			}
			document.querySelectorAll(options.cssSelector).forEach(highlightElement);
		}
		/**
		* Register a language grammar module
		*
		* @param {string} languageName
		* @param {LanguageFn} languageDefinition
		*/
		function registerLanguage(languageName, languageDefinition) {
			let lang = null;
			try {
				lang = languageDefinition(hljs);
			} catch (error$1) {
				error("Language definition for '{}' could not be registered.".replace("{}", languageName));
				if (!SAFE_MODE) throw error$1;
				else error(error$1);
				lang = PLAINTEXT_LANGUAGE;
			}
			if (!lang.name) lang.name = languageName;
			languages[languageName] = lang;
			lang.rawDefinition = languageDefinition.bind(null, hljs);
			if (lang.aliases) registerAliases(lang.aliases, { languageName });
		}
		/**
		* Remove a language grammar module
		*
		* @param {string} languageName
		*/
		function unregisterLanguage(languageName) {
			delete languages[languageName];
			for (const alias of Object.keys(aliases)) if (aliases[alias] === languageName) delete aliases[alias];
		}
		/**
		* @returns {string[]} List of language internal names
		*/
		function listLanguages() {
			return Object.keys(languages);
		}
		/**
		* @param {string} name - name of the language to retrieve
		* @returns {Language | undefined}
		*/
		function getLanguage(name) {
			name = (name || "").toLowerCase();
			return languages[name] || languages[aliases[name]];
		}
		/**
		*
		* @param {string|string[]} aliasList - single alias or list of aliases
		* @param {{languageName: string}} opts
		*/
		function registerAliases(aliasList, { languageName }) {
			if (typeof aliasList === "string") aliasList = [aliasList];
			aliasList.forEach((alias) => {
				aliases[alias.toLowerCase()] = languageName;
			});
		}
		/**
		* Determines if a given language has auto-detection enabled
		* @param {string} name - name of the language
		*/
		function autoDetection(name) {
			const lang = getLanguage(name);
			return lang && !lang.disableAutodetect;
		}
		/**
		* Upgrades the old highlightBlock plugins to the new
		* highlightElement API
		* @param {HLJSPlugin} plugin
		*/
		function upgradePluginAPI(plugin) {
			if (plugin["before:highlightBlock"] && !plugin["before:highlightElement"]) plugin["before:highlightElement"] = (data) => {
				plugin["before:highlightBlock"](Object.assign({ block: data.el }, data));
			};
			if (plugin["after:highlightBlock"] && !plugin["after:highlightElement"]) plugin["after:highlightElement"] = (data) => {
				plugin["after:highlightBlock"](Object.assign({ block: data.el }, data));
			};
		}
		/**
		* @param {HLJSPlugin} plugin
		*/
		function addPlugin(plugin) {
			upgradePluginAPI(plugin);
			plugins.push(plugin);
		}
		/**
		* @param {HLJSPlugin} plugin
		*/
		function removePlugin(plugin) {
			const index = plugins.indexOf(plugin);
			if (index !== -1) plugins.splice(index, 1);
		}
		/**
		*
		* @param {PluginEvent} event
		* @param {any} args
		*/
		function fire(event, args) {
			const cb = event;
			plugins.forEach(function(plugin) {
				if (plugin[cb]) plugin[cb](args);
			});
		}
		/**
		* DEPRECATED
		* @param {HighlightedHTMLElement} el
		*/
		function deprecateHighlightBlock(el) {
			deprecated("10.7.0", "highlightBlock will be removed entirely in v12.0");
			deprecated("10.7.0", "Please use highlightElement now.");
			return highlightElement(el);
		}
		Object.assign(hljs, {
			highlight,
			highlightAuto,
			highlightAll,
			highlightElement,
			highlightBlock: deprecateHighlightBlock,
			configure,
			initHighlighting,
			initHighlightingOnLoad,
			registerLanguage,
			unregisterLanguage,
			listLanguages,
			getLanguage,
			registerAliases,
			autoDetection,
			inherit,
			addPlugin,
			removePlugin
		});
		hljs.debugMode = function() {
			SAFE_MODE = false;
		};
		hljs.safeMode = function() {
			SAFE_MODE = true;
		};
		hljs.versionString = version;
		hljs.regex = {
			concat,
			lookahead,
			either,
			optional,
			anyNumberOfTimes
		};
		for (const key in MODES) if (typeof MODES[key] === "object") deepFreeze(MODES[key]);
		Object.assign(hljs, MODES);
		return hljs;
	};
	var highlight = HLJS({});
	highlight.newInstance = () => HLJS({});
	module.exports = highlight;
	highlight.HighlightJS = highlight;
	highlight.default = highlight;
})))())).default;
//#endregion
//#region node_modules/highlight.js/es/languages/bash.js
/** @type LanguageFn */
function bash(hljs) {
	const regex = hljs.regex;
	const VAR = {};
	const BRACED_VAR = {
		begin: /\$\{/,
		end: /\}/,
		contains: ["self", {
			begin: /:-/,
			contains: [VAR]
		}]
	};
	Object.assign(VAR, {
		className: "variable",
		variants: [{ begin: regex.concat(/\$[\w\d#@][\w\d_]*/, `(?![\\w\\d])(?![$])`) }, BRACED_VAR]
	});
	const SUBST = {
		className: "subst",
		begin: /\$\(/,
		end: /\)/,
		contains: [hljs.BACKSLASH_ESCAPE]
	};
	const COMMENT = hljs.inherit(hljs.COMMENT(), {
		match: [/(^|\s)/, /#.*$/],
		scope: { 2: "comment" }
	});
	const HERE_DOC = {
		begin: /<<-?\s*(?=\w+)/,
		starts: { contains: [hljs.END_SAME_AS_BEGIN({
			begin: /(\w+)/,
			end: /(\w+)/,
			className: "string"
		})] }
	};
	const QUOTE_STRING = {
		className: "string",
		begin: /"/,
		end: /"/,
		contains: [
			hljs.BACKSLASH_ESCAPE,
			VAR,
			SUBST
		]
	};
	SUBST.contains.push(QUOTE_STRING);
	const ESCAPED_QUOTE = { match: /\\"/ };
	const APOS_STRING = {
		className: "string",
		begin: /'/,
		end: /'/
	};
	const ESCAPED_APOS = { match: /\\'/ };
	const ARITHMETIC = {
		begin: /\$?\(\(/,
		end: /\)\)/,
		contains: [
			{
				begin: /\d+#[0-9a-f]+/,
				className: "number"
			},
			hljs.NUMBER_MODE,
			VAR
		]
	};
	const KNOWN_SHEBANG = hljs.SHEBANG({
		binary: `(${[
			"fish",
			"bash",
			"zsh",
			"sh",
			"csh",
			"ksh",
			"tcsh",
			"dash",
			"scsh"
		].join("|")})`,
		relevance: 10
	});
	const FUNCTION = {
		className: "function",
		begin: /\w[\w\d_]*\s*\(\s*\)\s*\{/,
		returnBegin: true,
		contains: [hljs.inherit(hljs.TITLE_MODE, { begin: /\w[\w\d_]*/ })],
		relevance: 0
	};
	const KEYWORDS = [
		"if",
		"then",
		"else",
		"elif",
		"fi",
		"time",
		"for",
		"while",
		"until",
		"in",
		"do",
		"done",
		"case",
		"esac",
		"coproc",
		"function",
		"select"
	];
	const LITERALS = ["true", "false"];
	const PATH_MODE = { match: /(\/[a-z._-]+)+/ };
	const SHELL_BUILT_INS = [
		"break",
		"cd",
		"continue",
		"eval",
		"exec",
		"exit",
		"export",
		"getopts",
		"hash",
		"pwd",
		"readonly",
		"return",
		"shift",
		"test",
		"times",
		"trap",
		"umask",
		"unset"
	];
	const BASH_BUILT_INS = [
		"alias",
		"bind",
		"builtin",
		"caller",
		"command",
		"declare",
		"echo",
		"enable",
		"help",
		"let",
		"local",
		"logout",
		"mapfile",
		"printf",
		"read",
		"readarray",
		"source",
		"sudo",
		"type",
		"typeset",
		"ulimit",
		"unalias"
	];
	const ZSH_BUILT_INS = [
		"autoload",
		"bg",
		"bindkey",
		"bye",
		"cap",
		"chdir",
		"clone",
		"comparguments",
		"compcall",
		"compctl",
		"compdescribe",
		"compfiles",
		"compgroups",
		"compquote",
		"comptags",
		"comptry",
		"compvalues",
		"dirs",
		"disable",
		"disown",
		"echotc",
		"echoti",
		"emulate",
		"fc",
		"fg",
		"float",
		"functions",
		"getcap",
		"getln",
		"history",
		"integer",
		"jobs",
		"kill",
		"limit",
		"log",
		"noglob",
		"popd",
		"print",
		"pushd",
		"pushln",
		"rehash",
		"sched",
		"setcap",
		"setopt",
		"stat",
		"suspend",
		"ttyctl",
		"unfunction",
		"unhash",
		"unlimit",
		"unsetopt",
		"vared",
		"wait",
		"whence",
		"where",
		"which",
		"zcompile",
		"zformat",
		"zftp",
		"zle",
		"zmodload",
		"zparseopts",
		"zprof",
		"zpty",
		"zregexparse",
		"zsocket",
		"zstyle",
		"ztcp"
	];
	const GNU_CORE_UTILS = [
		"chcon",
		"chgrp",
		"chown",
		"chmod",
		"cp",
		"dd",
		"df",
		"dir",
		"dircolors",
		"ln",
		"ls",
		"mkdir",
		"mkfifo",
		"mknod",
		"mktemp",
		"mv",
		"realpath",
		"rm",
		"rmdir",
		"shred",
		"sync",
		"touch",
		"truncate",
		"vdir",
		"b2sum",
		"base32",
		"base64",
		"cat",
		"cksum",
		"comm",
		"csplit",
		"cut",
		"expand",
		"fmt",
		"fold",
		"head",
		"join",
		"md5sum",
		"nl",
		"numfmt",
		"od",
		"paste",
		"ptx",
		"pr",
		"sha1sum",
		"sha224sum",
		"sha256sum",
		"sha384sum",
		"sha512sum",
		"shuf",
		"sort",
		"split",
		"sum",
		"tac",
		"tail",
		"tr",
		"tsort",
		"unexpand",
		"uniq",
		"wc",
		"arch",
		"basename",
		"chroot",
		"date",
		"dirname",
		"du",
		"echo",
		"env",
		"expr",
		"factor",
		"groups",
		"hostid",
		"id",
		"link",
		"logname",
		"nice",
		"nohup",
		"nproc",
		"pathchk",
		"pinky",
		"printenv",
		"printf",
		"pwd",
		"readlink",
		"runcon",
		"seq",
		"sleep",
		"stat",
		"stdbuf",
		"stty",
		"tee",
		"test",
		"timeout",
		"tty",
		"uname",
		"unlink",
		"uptime",
		"users",
		"who",
		"whoami",
		"yes"
	];
	return {
		name: "Bash",
		aliases: ["sh", "zsh"],
		keywords: {
			$pattern: /\b[a-z][a-z0-9._-]+\b/,
			keyword: KEYWORDS,
			literal: LITERALS,
			built_in: [
				...SHELL_BUILT_INS,
				...BASH_BUILT_INS,
				"set",
				"shopt",
				...ZSH_BUILT_INS,
				...GNU_CORE_UTILS
			]
		},
		contains: [
			KNOWN_SHEBANG,
			hljs.SHEBANG(),
			FUNCTION,
			ARITHMETIC,
			COMMENT,
			HERE_DOC,
			PATH_MODE,
			QUOTE_STRING,
			ESCAPED_QUOTE,
			APOS_STRING,
			ESCAPED_APOS,
			VAR
		]
	};
}
//#endregion
//#region node_modules/highlight.js/es/languages/diff.js
/** @type LanguageFn */
function diff(hljs) {
	const regex = hljs.regex;
	return {
		name: "Diff",
		aliases: ["patch"],
		contains: [
			{
				className: "meta",
				relevance: 10,
				match: regex.either(/^@@ +-\d+,\d+ +\+\d+,\d+ +@@/, /^@@ +-\d+ +\+\d+,\d+ +@@/, /^@@ +-\d+,\d+ +\+\d+ +@@/, /^@@ +-\d+ +\+\d+ +@@/, /^\*\*\* +\d+,\d+ +\*\*\*\*$/, /^--- +\d+,\d+ +----$/)
			},
			{
				className: "comment",
				variants: [{
					begin: regex.either(/Index: /, /^index/, /={3,}/, /^-{3}/, /^\*{3} /, /^\+{3}/, /^diff --git/),
					end: /$/
				}, { match: /^\*{15}$/ }]
			},
			{
				className: "addition",
				begin: /^\+/,
				end: /$/
			},
			{
				className: "deletion",
				begin: /^-/,
				end: /$/
			},
			{
				className: "addition",
				begin: /^!/,
				end: /$/
			}
		]
	};
}
//#endregion
//#region node_modules/highlight.js/es/languages/ini.js
function ini(hljs) {
	const regex = hljs.regex;
	const NUMBERS = {
		className: "number",
		relevance: 0,
		variants: [{ begin: /([+-]+)?[\d]+_[\d_]+/ }, { begin: hljs.NUMBER_RE }]
	};
	const COMMENTS = hljs.COMMENT();
	COMMENTS.variants = [{
		begin: /;/,
		end: /$/
	}, {
		begin: /#/,
		end: /$/
	}];
	const VARIABLES = {
		className: "variable",
		variants: [{ begin: /\$[\w\d"][\w\d_]*/ }, { begin: /\$\{(.*?)\}/ }]
	};
	const LITERALS = {
		className: "literal",
		begin: /\bon|off|true|false|yes|no\b/
	};
	const STRINGS = {
		className: "string",
		contains: [hljs.BACKSLASH_ESCAPE],
		variants: [
			{
				begin: "'''",
				end: "'''",
				relevance: 10
			},
			{
				begin: "\"\"\"",
				end: "\"\"\"",
				relevance: 10
			},
			{
				begin: "\"",
				end: "\""
			},
			{
				begin: "'",
				end: "'"
			}
		]
	};
	const ARRAY = {
		begin: /\[/,
		end: /\]/,
		contains: [
			COMMENTS,
			LITERALS,
			VARIABLES,
			STRINGS,
			NUMBERS,
			"self"
		],
		relevance: 0
	};
	const ANY_KEY = regex.either(/[A-Za-z0-9_-]+/, /"(\\"|[^"])*"/, /'[^']*'/);
	return {
		name: "TOML, also INI",
		aliases: ["toml"],
		case_insensitive: true,
		illegal: /\S/,
		contains: [
			COMMENTS,
			{
				className: "section",
				begin: /\[+/,
				end: /\]+/
			},
			{
				begin: regex.concat(ANY_KEY, "(\\s*\\.\\s*", ANY_KEY, ")*", regex.lookahead(/\s*=\s*[^#\s]/)),
				className: "attr",
				starts: {
					end: /$/,
					contains: [
						COMMENTS,
						ARRAY,
						LITERALS,
						VARIABLES,
						STRINGS,
						NUMBERS
					]
				}
			}
		]
	};
}
//#endregion
//#region node_modules/highlight.js/es/languages/json.js
var EXTENDED_NUMBER_MODE = {
	scope: "number",
	match: "([-+]?)(\\b0[xX][a-fA-F0-9]+|(\\b\\d+(\\.\\d*)?|\\.\\d+)([eE][-+]?\\d+)?)|NaN|[-+]?Infinity",
	relevance: 0
};
function json(hljs) {
	const ATTRIBUTE = {
		className: "attr",
		begin: /(("(\\.|[^\\"\r\n])*")|('(\\.|[^\\'\r\n])*'))(?=\s*:)/,
		relevance: 1.01
	};
	const PUNCTUATION = {
		match: /[{}[\],:]/,
		className: "punctuation",
		relevance: 0
	};
	const LITERALS = [
		"true",
		"false",
		"null"
	];
	const LITERALS_MODE = {
		scope: "literal",
		beginKeywords: LITERALS.join(" ")
	};
	return {
		name: "JSON",
		aliases: ["jsonc", "json5"],
		keywords: { literal: LITERALS },
		contains: [
			ATTRIBUTE,
			PUNCTUATION,
			hljs.APOS_STRING_MODE,
			hljs.QUOTE_STRING_MODE,
			LITERALS_MODE,
			EXTENDED_NUMBER_MODE,
			hljs.C_LINE_COMMENT_MODE,
			hljs.C_BLOCK_COMMENT_MODE
		],
		illegal: "\\S"
	};
}
//#endregion
//#region node_modules/highlight.js/es/languages/python.js
function python(hljs) {
	const regex = hljs.regex;
	const IDENT_RE = /[\p{XID_Start}_]\p{XID_Continue}*/u;
	const RESERVED_WORDS = [
		"and",
		"as",
		"assert",
		"async",
		"await",
		"break",
		"case",
		"class",
		"continue",
		"def",
		"del",
		"elif",
		"else",
		"except",
		"finally",
		"for",
		"from",
		"global",
		"if",
		"import",
		"in",
		"is",
		"lambda",
		"lazy",
		"match",
		"nonlocal|10",
		"not",
		"or",
		"pass",
		"raise",
		"return",
		"try",
		"while",
		"with",
		"yield"
	];
	const KEYWORDS = {
		$pattern: /[A-Za-z]\w+|__\w+__/,
		keyword: RESERVED_WORDS,
		built_in: [
			"__import__",
			"abs",
			"aiter",
			"all",
			"anext",
			"any",
			"ascii",
			"bin",
			"bool",
			"breakpoint",
			"bytearray",
			"bytes",
			"callable",
			"chr",
			"classmethod",
			"compile",
			"complex",
			"delattr",
			"dict",
			"dir",
			"divmod",
			"enumerate",
			"eval",
			"exec",
			"filter",
			"float",
			"format",
			"frozendict",
			"frozenset",
			"getattr",
			"globals",
			"hasattr",
			"hash",
			"help",
			"hex",
			"id",
			"input",
			"int",
			"isinstance",
			"issubclass",
			"iter",
			"len",
			"list",
			"locals",
			"map",
			"max",
			"memoryview",
			"min",
			"next",
			"object",
			"oct",
			"open",
			"ord",
			"pow",
			"print",
			"property",
			"range",
			"repr",
			"reversed",
			"round",
			"sentinel",
			"set",
			"setattr",
			"slice",
			"sorted",
			"staticmethod",
			"str",
			"sum",
			"super",
			"tuple",
			"type",
			"vars",
			"zip"
		],
		literal: [
			"__debug__",
			"Ellipsis",
			"False",
			"None",
			"NotImplemented",
			"True"
		],
		type: [
			"Any",
			"Callable",
			"Coroutine",
			"Dict",
			"List",
			"Literal",
			"Generic",
			"Optional",
			"Sequence",
			"Set",
			"Tuple",
			"Type",
			"Union"
		]
	};
	const PROMPT = {
		className: "meta",
		begin: /^(>>>|\.\.\.) /
	};
	const SUBST = {
		className: "subst",
		begin: /\{/,
		end: /\}/,
		keywords: KEYWORDS,
		illegal: /#/
	};
	const LITERAL_BRACKET = {
		begin: /\{\{/,
		relevance: 0
	};
	const STRING = {
		className: "string",
		contains: [hljs.BACKSLASH_ESCAPE],
		variants: [
			{
				begin: /([uU]|[bB]|[rR]|[bB][rR]|[rR][bB])?'''/,
				end: /'''/,
				contains: [hljs.BACKSLASH_ESCAPE, PROMPT],
				relevance: 10
			},
			{
				begin: /([uU]|[bB]|[rR]|[bB][rR]|[rR][bB])?"""/,
				end: /"""/,
				contains: [hljs.BACKSLASH_ESCAPE, PROMPT],
				relevance: 10
			},
			{
				begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])'''/,
				end: /'''/,
				contains: [
					hljs.BACKSLASH_ESCAPE,
					PROMPT,
					LITERAL_BRACKET,
					SUBST
				]
			},
			{
				begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])"""/,
				end: /"""/,
				contains: [
					hljs.BACKSLASH_ESCAPE,
					PROMPT,
					LITERAL_BRACKET,
					SUBST
				]
			},
			{
				begin: /([uU]|[rR])'/,
				end: /'/,
				relevance: 10
			},
			{
				begin: /([uU]|[rR])"/,
				end: /"/,
				relevance: 10
			},
			{
				begin: /([bB]|[bB][rR]|[rR][bB])'/,
				end: /'/
			},
			{
				begin: /([bB]|[bB][rR]|[rR][bB])"/,
				end: /"/
			},
			{
				begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])'/,
				end: /'/,
				contains: [
					hljs.BACKSLASH_ESCAPE,
					LITERAL_BRACKET,
					SUBST
				]
			},
			{
				begin: /([fFtT][rR]|[rR][fFtT]|[fFtT])"/,
				end: /"/,
				contains: [
					hljs.BACKSLASH_ESCAPE,
					LITERAL_BRACKET,
					SUBST
				]
			},
			hljs.APOS_STRING_MODE,
			hljs.QUOTE_STRING_MODE
		]
	};
	const digitpart = "[0-9](_?[0-9])*";
	const pointfloat = `(\\b(${digitpart}))?\\.(${digitpart})|\\b(${digitpart})\\.`;
	const lookahead = `\\b|${RESERVED_WORDS.join("|")}`;
	const NUMBER = {
		className: "number",
		relevance: 0,
		variants: [
			{ begin: `(\\b(${digitpart})|(${pointfloat}))[eE][+-]?(${digitpart})[jJ]?(?=${lookahead})` },
			{ begin: `(${pointfloat})[jJ]?` },
			{ begin: `\\b([1-9](_?[0-9])*|0+(_?0)*)[lLjJ]?(?=${lookahead})` },
			{ begin: `\\b0[bB](_?[01])+[lL]?(?=${lookahead})` },
			{ begin: `\\b0[oO](_?[0-7])+[lL]?(?=${lookahead})` },
			{ begin: `\\b0[xX](_?[0-9a-fA-F])+[lL]?(?=${lookahead})` },
			{ begin: `\\b(${digitpart})[jJ](?=${lookahead})` }
		]
	};
	const COMMENT_TYPE = {
		className: "comment",
		begin: regex.lookahead(/# type:/),
		end: /$/,
		keywords: KEYWORDS,
		contains: [{ begin: /# type:/ }, {
			begin: /#/,
			end: /\b\B/,
			endsWithParent: true
		}]
	};
	const PARAMS = {
		className: "params",
		variants: [{
			className: "",
			begin: /\(\s*\)/,
			skip: true
		}, {
			begin: /\(/,
			end: /\)/,
			excludeBegin: true,
			excludeEnd: true,
			keywords: KEYWORDS,
			contains: [
				"self",
				PROMPT,
				NUMBER,
				STRING,
				hljs.HASH_COMMENT_MODE
			]
		}]
	};
	SUBST.contains = [
		STRING,
		NUMBER,
		PROMPT
	];
	return {
		name: "Python",
		aliases: [
			"py",
			"gyp",
			"ipython"
		],
		unicodeRegex: true,
		keywords: KEYWORDS,
		illegal: /(<\/|\?)|=>/,
		contains: [
			PROMPT,
			NUMBER,
			{
				scope: "variable.language",
				match: /\bself\b/
			},
			{
				beginKeywords: "if",
				relevance: 0
			},
			{
				match: /\bor\b/,
				scope: "keyword"
			},
			STRING,
			COMMENT_TYPE,
			hljs.HASH_COMMENT_MODE,
			{
				match: [
					/\bdef/,
					/\s+/,
					IDENT_RE
				],
				scope: {
					1: "keyword",
					3: "title.function"
				},
				contains: [PARAMS]
			},
			{
				variants: [{ match: [
					/\bclass/,
					/\s+/,
					IDENT_RE,
					/\s*/,
					/\(\s*/,
					IDENT_RE,
					/\s*\)/
				] }, { match: [
					/\bclass/,
					/\s+/,
					IDENT_RE
				] }],
				scope: {
					1: "keyword",
					3: "title.class",
					6: "title.class.inherited"
				}
			},
			{
				className: "meta",
				begin: /^[\t ]*@/,
				end: /(?=#)|$/,
				contains: [
					NUMBER,
					PARAMS,
					STRING
				]
			}
		]
	};
}
//#endregion
//#region node_modules/highlight.js/es/languages/yaml.js
function yaml(hljs) {
	const LITERALS = "true false yes no null";
	const KEY = {
		className: "attr",
		variants: [
			{ begin: /[\w*@][\w*@ :()\./-]*:(?=[ \t]|$)/ },
			{ begin: /"[\w*@][\w*@ :()\./-]*":(?=[ \t]|$)/ },
			{ begin: /'[\w*@][\w*@ :()\./-]*':(?=[ \t]|$)/ }
		]
	};
	const TEMPLATE_VARIABLES = {
		className: "template-variable",
		variants: [{
			begin: /\{\{/,
			end: /\}\}/
		}, {
			begin: /%\{/,
			end: /\}/
		}]
	};
	const SINGLE_QUOTE_STRING = {
		className: "string",
		relevance: 0,
		begin: /'/,
		end: /'/,
		contains: [{
			match: /''/,
			scope: "char.escape",
			relevance: 0
		}]
	};
	const STRING = {
		className: "string",
		relevance: 0,
		variants: [{
			begin: /"/,
			end: /"/
		}, { begin: /\S+/ }],
		contains: [hljs.BACKSLASH_ESCAPE, TEMPLATE_VARIABLES]
	};
	const CONTAINER_STRING = hljs.inherit(STRING, { variants: [
		{
			begin: /'/,
			end: /'/,
			contains: [{
				begin: /''/,
				relevance: 0
			}]
		},
		{
			begin: /"/,
			end: /"/
		},
		{ begin: /[^\s,{}[\]]+/ }
	] });
	const TIMESTAMP = {
		className: "number",
		begin: "\\b[0-9]{4}(-[0-9][0-9]){0,2}([Tt \\t][0-9][0-9]?(:[0-9][0-9]){2})?(\\.[0-9]*)?([ \\t])*(Z|[-+][0-9][0-9]?(:[0-9][0-9])?)?\\b"
	};
	const VALUE_CONTAINER = {
		end: ",",
		endsWithParent: true,
		excludeEnd: true,
		keywords: LITERALS,
		relevance: 0
	};
	const OBJECT = {
		begin: /\{/,
		end: /\}/,
		contains: [VALUE_CONTAINER],
		illegal: "\\n",
		relevance: 0
	};
	const ARRAY = {
		begin: "\\[",
		end: "\\]",
		contains: [VALUE_CONTAINER],
		illegal: "\\n",
		relevance: 0
	};
	const MODES = [
		KEY,
		{
			className: "meta",
			begin: "^---\\s*$",
			relevance: 10
		},
		{
			className: "string",
			begin: "[\\|>]([1-9]?[+-])?[ ]*\\n( +)[^ ][^\\n]*\\n(\\2[^\\n]+\\n?)*"
		},
		{
			begin: "<%[%=-]?",
			end: "[%-]?%>",
			subLanguage: "ruby",
			excludeBegin: true,
			excludeEnd: true,
			relevance: 0
		},
		{
			className: "type",
			begin: "!\\w+![\\w#;/?:@&=+$,.~*'()[\\]]+"
		},
		{
			className: "type",
			begin: "!<[\\w#;/?:@&=+$,.~*'()[\\]]+>"
		},
		{
			className: "type",
			begin: "![\\w#;/?:@&=+$,.~*'()[\\]]+"
		},
		{
			className: "type",
			begin: "!![\\w#;/?:@&=+$,.~*'()[\\]]+"
		},
		{
			className: "meta",
			begin: "&" + hljs.UNDERSCORE_IDENT_RE + "$"
		},
		{
			className: "meta",
			begin: "\\*" + hljs.UNDERSCORE_IDENT_RE + "$"
		},
		{
			className: "bullet",
			begin: "-(?=[ ]|$)",
			relevance: 0
		},
		hljs.HASH_COMMENT_MODE,
		{
			beginKeywords: LITERALS,
			keywords: { literal: LITERALS }
		},
		TIMESTAMP,
		{
			className: "number",
			begin: hljs.C_NUMBER_RE + "\\b",
			relevance: 0
		},
		OBJECT,
		ARRAY,
		SINGLE_QUOTE_STRING,
		STRING
	];
	const VALUE_MODES = [...MODES];
	VALUE_MODES.pop();
	VALUE_MODES.push(CONTAINER_STRING);
	VALUE_CONTAINER.contains = VALUE_MODES;
	return {
		name: "YAML",
		case_insensitive: true,
		aliases: ["yml"],
		contains: MODES
	};
}
//#endregion
//#region web/src/math.js
var ENTITIES = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	"\"": "&quot;"
};
var escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]);
var MAX_TEX = 5e3;
var OPTIONS = {
	output: "htmlAndMathml",
	throwOnError: true,
	strict: "ignore",
	maxSize: 20,
	maxExpand: 500,
	trust: ({ command }) => {
		throw new Error(`${command} is not allowed`);
	}
};
var MAX_EM = 200;
function tooLarge(formula) {
	for (const [style] of formula.matchAll(/style="[^"]*"/g)) for (const [, em] of style.matchAll(/:-?([\d.]+(?:e[+-]?\d+)?)em/g)) if (em > MAX_EM) return true;
	return false;
}
var katex = null;
var wanted = false;
var onWanted = () => {};
function setKatex(library) {
	katex = library;
}
function whenMathWanted(load) {
	onWanted = load;
	if (wanted) load();
}
function renderMath(tex, { display, source }) {
	const plain = `<span class="tex${display ? " display" : ""}">${escapeHtml(source)}</span>`;
	if (tex.length > MAX_TEX) return plain;
	if (!katex) {
		wanted = true;
		onWanted();
		return plain;
	}
	try {
		const formula = katex.renderToString(tex, {
			...OPTIONS,
			displayMode: display
		});
		if (tooLarge(formula)) return plain;
		return `<span class="math${display ? " display" : ""}" data-tex="${escapeHtml(source)}">${formula}</span>`;
	} catch {
		return plain;
	}
}
var outsideMath = (node) => node.nodeType === 1 && node.classList.contains("math") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
//#endregion
//#region web/src/math-syntax.js
var PAIRS = {
	"$$": "$$",
	"\\(": "\\)",
	"\\[": "\\]"
};
var WORD = /[\p{L}\p{N}_]/u;
var MATHY = /[\\^_={}<>+*]/;
var WORDS$1 = /(?<![\p{L}\p{N}])\p{L}{2,}(?![\p{L}\p{N}])/gu;
var wordCount = (text) => (text.match(WORDS$1) || []).length;
function findClose(src, from, max, close) {
	for (let i = from; i < max; i++) {
		if (src.startsWith(close, i)) return i;
		const c = src[i];
		if (c === "`") return -1;
		if (c === "\\") {
			if (close !== "$" && close !== "$$" && (src[i + 1] === "(" || src[i + 1] === "[")) return -1;
			i++;
		}
	}
	return -1;
}
var strayBar = (tex) => (tex.match(/\|/g) || []).length % 2 === 1 && !MATHY.test(tex) && !/\(.*\|.*\)/s.test(tex);
var notMath = (tex) => /"|^[?*]|^[\s.…|]*$/.test(tex) || strayBar(tex);
function displayTex(text, open) {
	const loose = open === "$$" && /^\s|\s$/.test(text);
	if (notMath(text) || !MATHY.test(text) && wordCount(text) >= (loose ? 1 : 2)) return null;
	return text.trim();
}
function looksLikeMath(tex, after) {
	if (notMath(tex)) return false;
	if (/^\d[\d.,]*[kKmMbB]?\s+(?:\p{L}{2,}|[-–—])/u.test(tex) && !MATHY.test(tex)) return false;
	if (/^\{\w+\}|^\(/.test(tex) && /[{(]/.test(after)) return false;
	if (/^[A-Z][A-Z0-9]*_[A-Z0-9_]{2,}/.test(tex)) return false;
	if (/[=/:(]$/.test(tex)) return false;
	return MATHY.test(tex) || wordCount(tex) < 2;
}
function mathAt(src, pos, max = src.length, start = 0) {
	const before = pos > start ? src[pos - 1] : "";
	const two = src.slice(pos, pos + 2);
	const close = PAIRS[two];
	if (close) {
		if (two === "$$" && (src[pos + 2] === "$" || before === "$")) return null;
		const end = findClose(src, pos + 2, max, close);
		if (end < 0 || end + 2 > max) return null;
		const tex = displayTex(src.slice(pos + 2, end), two);
		return tex && {
			tex,
			end: end + 2,
			display: two !== "\\("
		};
	}
	if (src[pos] !== "$" || before === "$" || WORD.test(before)) return null;
	if (!src[pos + 1] || /\s/.test(src[pos + 1])) return null;
	const end = findClose(src, pos + 1, max, "$");
	if (end < 0) return null;
	const after = end + 1 < max ? src[end + 1] : "";
	if (/\s/.test(src[end - 1]) || after === "$" || after && WORD.test(after)) return null;
	const tex = src.slice(pos + 1, end);
	return looksLikeMath(tex, after) ? {
		tex,
		end: end + 1,
		display: false
	} : null;
}
function hideBars(src, stand) {
	if (!src.includes("|") || !/[$\\]/.test(src)) return src;
	return src.split("\n").map((line) => {
		if (!line.includes("|")) return line;
		let out = "";
		for (let i = 0; i < line.length;) {
			if (line[i] === "`") {
				const run = /^`+/.exec(line.slice(i))[0];
				const end = line.indexOf(run, i + run.length);
				const next = end < 0 ? i + run.length : end + run.length;
				out += line.slice(i, next);
				i = next;
				continue;
			}
			const end = mathAt(line, i)?.end ?? i + (line[i] === "\\" ? 2 : 1);
			const part = line.slice(i, end);
			out += part.length > 2 ? part.replace(/(?<!\\)\|/g, stand) : part;
			i = end;
		}
		return out;
	}).join("\n");
}
//#endregion
//#region web/src/markdown.js
for (const [name, lang] of Object.entries({
	bash,
	diff,
	ini,
	json,
	python,
	yaml
})) core_default.registerLanguage(name, lang);
function looksLikeDiff(code) {
	return /^@@ .* @@/m.test(code) || /^--- /m.test(code) && /^\+\+\+ /m.test(code);
}
function highlight(code, info) {
	const lang = (info || "").trim().split(/\s+/)[0].toLowerCase() || (looksLikeDiff(code) ? "diff" : "");
	if (!lang || !core_default.getLanguage(lang)) return "";
	try {
		return core_default.highlight(code, {
			language: lang,
			ignoreIllegals: true
		}).value;
	} catch {
		return "";
	}
}
var md = new MarkdownIt({
	html: false,
	linkify: true,
	breaks: true,
	highlight
});
md.linkify.set({
	fuzzyLink: false,
	fuzzyEmail: false
});
md.disable("image");
md.inline.ruler.before("escape", "math", (state, silent) => {
	const { src, pos, posMax } = state;
	if (src[pos] !== "$" && src[pos] !== "\\") return false;
	const found = mathAt(src, pos, posMax);
	let end = found?.end;
	if (!found) {
		end = pos;
		while (end < posMax && src[end] === "$") end++;
		if (end - pos < 2) return false;
		if (!silent) state.pending += src.slice(pos, end);
	} else if (!silent) {
		const token = state.push("math", "", 0);
		token.content = found.tex;
		token.meta = {
			display: found.display,
			source: src.slice(pos, end)
		};
	}
	state.pos = end;
	return true;
});
md.block.ruler.before("fence", "math_block", (state, startLine, endLine, silent) => {
	if (state.sCount[startLine] - state.blkIndent >= 4) return false;
	const lineAt = (n) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
	const first = lineAt(startLine);
	const open = first.slice(0, 2);
	if (open !== "$$" && open !== "\\[") return false;
	const close = open === "$$" ? "$$" : "\\]";
	const lines = [];
	for (let n = startLine; n < endLine; n++) {
		const line = n === startLine ? first.slice(2) : lineAt(n);
		if (n > startLine && (!line.trim() || state.sCount[n] < state.blkIndent || line.startsWith("\\["))) return false;
		if (line.includes("`")) return false;
		const at = findClose(line, 0, line.length, close);
		if (at < 0) {
			lines.push(line);
			continue;
		}
		const end = line.slice(at + 2).trim();
		if (!/^[.,;:]?$/.test(end)) return false;
		lines.push(line.slice(0, at));
		const text = lines.join("\n");
		const tex = displayTex(text, open);
		if (!tex) return false;
		if (silent) return true;
		const token = state.push("math_block", "", 0);
		token.content = tex + end;
		token.meta = {
			display: true,
			source: open + text + close + end
		};
		token.map = [startLine, n + 1];
		state.line = n + 1;
		return true;
	}
	return false;
}, { alt: [
	"paragraph",
	"reference",
	"blockquote",
	"list"
] });
var BAR = "";
var tableRule = md.block.ruler.__rules__.find((rule) => rule.name === "table").fn;
md.block.ruler.at("table", (state, startLine, endLine, silent) => {
	const { src } = state;
	if (src.includes(BAR)) return tableRule(state, startLine, endLine, silent);
	state.env.hiddenBars ??= hideBars(src, BAR);
	const from = state.tokens.length;
	state.src = state.env.hiddenBars;
	try {
		return tableRule(state, startLine, endLine, silent);
	} finally {
		state.src = src;
		for (const token of state.tokens.slice(from)) token.content = token.content.replaceAll(BAR, "|");
	}
}, { alt: ["paragraph", "reference"] });
md.renderer.rules.math = md.renderer.rules.math_block = (tokens, i) => renderMath(tokens[i].content, tokens[i].meta);
var renderLinkOpen = md.renderer.rules.link_open || ((tokens, i, options, env, self) => self.renderToken(tokens, i, options));
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
	if (!tokens[i].meta?.task) {
		tokens[i].attrSet("target", "_blank");
		tokens[i].attrSet("rel", "noopener noreferrer");
	}
	return renderLinkOpen(tokens, i, options, env, self);
};
var taskIds = /* @__PURE__ */ new Set();
function setTaskIds(ids) {
	const next = new Set(ids);
	if (next.size === taskIds.size && [...next].every((id) => taskIds.has(id))) return;
	taskIds = next;
	cache$1.clear();
}
var taskHref = (id) => `#/tasks?q=%23${id}`;
var taskCommentHref = (id, comment) => `${taskHref(id)}&comment=${comment}`;
var parseTaskComment = (hash) => {
	const m = /^#\/tasks\?q=%23(\d+)&comment=(\d+)$/.exec(hash);
	return m && {
		id: Number(m[1]),
		comment: Number(m[2])
	};
};
var NOT_TASK_WORDS = /* @__PURE__ */ new Set([
	"pr",
	"prs",
	"pull",
	"pulls",
	"request",
	"requests",
	"issue",
	"issues",
	"message",
	"messages",
	"msg",
	"msgs",
	"commit",
	"commits",
	"color",
	"colour",
	"background",
	"fill",
	"stroke",
	"border"
]);
var CSS_PROP = /^(?:[\w-]*colou?r|background(?:-[\w-]+)?|border(?:-[\w-]+)?|fill|stroke|outline|[\w-]*shadow)$/;
var LIST_SEPS = /* @__PURE__ */ new Set([
	",",
	"&",
	"/"
]);
var KEEPS_CONTEXT = /* @__PURE__ */ new Set([
	":",
	"=",
	"(",
	"["
]);
var ITEM = /#(\d+)|[\p{L}\p{N}\p{M}_][\p{L}\p{N}\p{M}_-]*|\s+|./gsu;
var WORDISH = /^[\p{L}\p{N}\p{M}_]/u;
var GLUED = /^[\p{L}\p{N}\p{M}_&/\\:.@\-=?%+~$#]/u;
function lastTwo(text) {
	const chars = Array.from(text.length > 8 ? text.slice(-8) : text);
	return [chars[chars.length - 1], chars[chars.length - 2]];
}
function taskRefScanner() {
	let prev = " ";
	let beforeQuote = " ";
	let lastWord = null;
	let list = null;
	let css = false;
	const endLine = () => {
		css = false;
		if (list?.css) list = null;
	};
	const glued = () => GLUED.test(prev) || /["']/.test(prev) && /[=:]/.test(beforeQuote);
	const see = (text) => {
		const [c, b] = lastTwo(text);
		if (c === "\"" || c === "'") beforeQuote = b ?? prev;
		prev = c;
	};
	const ref = (text) => {
		const free = !glued();
		if (!list) list = {
			blocked: css || NOT_TASK_WORDS.has(lastWord),
			css
		};
		const { blocked } = list;
		lastWord = null;
		see(text);
		return free && !blocked;
	};
	return {
		ref,
		other(text) {
			list = null;
			lastWord = null;
			see(text || "x");
		},
		lineBreak() {
			endLine();
			see("\n");
		},
		text(t) {
			const found = [];
			for (const m of t.matchAll(ITEM)) {
				const s = m[0];
				if (m[1] !== void 0) {
					const after = t.slice(m.index + s.length, m.index + s.length + 2);
					if (!WORDISH.test(after) && after[0] !== "#" && !/^\.\d/.test(after) && m[1][0] !== "0") {
						if (ref(s)) found.push([
							m.index,
							m.index + s.length,
							Number(m[1])
						]);
					} else {
						list = null;
						lastWord = null;
						see(s);
					}
				} else if (/^\s+$/.test(s)) {
					if (s.includes("\n")) endLine();
					see(s);
				} else if (WORDISH.test(s[0])) {
					const w = s.toLowerCase();
					if (list && (w === "and" || w === "or")) {
						see(s);
						continue;
					}
					list = null;
					lastWord = w;
					see(s);
				} else {
					if ((s === ":" || s === "=") && lastWord && CSS_PROP.test(lastWord)) css = true;
					else if (s === ";" || s === "}") css = false;
					if (!(list && LIST_SEPS.has(s)) && !KEEPS_CONTEXT.has(s)) {
						list = null;
						lastWord = null;
					}
					see(s);
				}
			}
			return found;
		}
	};
}
function textToken(state, content) {
	const t = new state.Token("text", "", 0);
	t.content = content;
	return t;
}
function taskLink(state, id, label) {
	const open = new state.Token("link_open", "a", 1);
	open.attrs = [
		["href", taskHref(id)],
		["class", "task-ref"],
		["data-task-id", String(id)]
	];
	open.meta = { task: id };
	return [
		open,
		textToken(state, label),
		new state.Token("link_close", "a", -1)
	];
}
md.core.ruler.push("task_refs", (state) => {
	if (!taskIds.size) return;
	for (const block of state.tokens) {
		if (block.type !== "inline" || !block.children) continue;
		const scan = taskRefScanner();
		const out = [];
		let depth = 0;
		for (const tok of block.children) {
			if (tok.type === "link_open") depth++;
			else if (tok.type === "link_close") depth--;
			if (tok.type === "softbreak" || tok.type === "hardbreak") scan.lineBreak();
			else if (tok.type === "code_inline") {
				const ref = /^#([1-9]\d*)$/.exec(tok.content.trim());
				if (ref) {
					if (scan.ref(tok.content) && depth === 0 && taskIds.has(Number(ref[1]))) tok.meta = { taskRef: Number(ref[1]) };
				} else scan.other(tok.content);
			} else if (tok.type === "text") {
				const found = scan.text(tok.content).filter(([, , id]) => depth === 0 && taskIds.has(id));
				if (found.length) {
					let last = 0;
					for (const [a, b, id] of found) {
						if (a > last) out.push(textToken(state, tok.content.slice(last, a)));
						out.push(...taskLink(state, id, tok.content.slice(a, b)));
						last = b;
					}
					if (last < tok.content.length) out.push(textToken(state, tok.content.slice(last)));
					continue;
				}
			} else if (!/_(open|close)$/.test(tok.type)) scan.other(tok.content);
			out.push(tok);
		}
		block.children = out;
	}
});
var renderCodeInline = md.renderer.rules.code_inline;
var insideLink = (tokens, i) => {
	let depth = 0;
	for (let j = 0; j < i; j++) if (tokens[j].type === "link_open") depth++;
	else if (tokens[j].type === "link_close") depth--;
	return depth > 0;
};
md.renderer.rules.code_inline = (tokens, i, options, env, self) => {
	const url = tokens[i].content.trim();
	const id = tokens[i].meta?.taskRef;
	if (id) return `<a href="${taskHref(id)}" class="task-ref" data-task-id="${id}"><code>#${id}</code></a>`;
	if (/^https?:\/\/\S+$/i.test(url) && !insideLink(tokens, i)) {
		const href = md.normalizeLink(url);
		if (md.validateLink(href)) {
			const { escapeHtml } = md.utils;
			return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><code>${escapeHtml(tokens[i].content)}</code></a>`;
		}
	}
	return renderCodeInline(tokens, i, options, env, self);
};
var cache$1 = /* @__PURE__ */ new Map();
var CACHE_LIMIT$1 = 5e3;
function renderMarkdown(text) {
	const source = text || "";
	let out = cache$1.get(source);
	if (out === void 0) {
		out = md.render(source);
		if (cache$1.size >= CACHE_LIMIT$1) cache$1.delete(cache$1.keys().next().value);
		cache$1.set(source, out);
	}
	return out;
}
function setMathLibrary(katex) {
	setKatex(katex);
	cache$1.clear();
}
function parseMarkdown(text) {
	return md.parse(text || "", {});
}
//#endregion
//#region web/src/newlines.js
var TEX_N = /^\\n(?:abla|atural|cong|e|earrow|eg|eq|ewline|exists|geq|gtr|i|leq|less|mid|obreak|olimits|onumber|ot|otin|parallel|prec|rightarrow|Rightarrow|leftarrow|Leftarrow|sim|subseteq|succ|supseteq|u|warrow)(?![A-Za-z])/;
function breakLines(text) {
	let out = "", mathEnd = 0, start = 0;
	for (let i = 0; i < text.length;) {
		if (i >= mathEnd) mathEnd = mathAt(text, i, text.length, start)?.end ?? 0;
		if (text[i] !== "\\") {
			out += text[i++];
			continue;
		}
		if (text[i + 1] === "n" && !(i < mathEnd && TEX_N.test(text.slice(i, i + 16)))) {
			out += "\n";
			start = i + 2;
		} else out += text.slice(i, i + 2);
		i += 2;
	}
	return out;
}
function shellNewlines(text) {
	if (!text || text.includes("\n") || !text.includes("\\n")) return text;
	return text.split(/(`[^`]*`)/).map((part, i) => i % 2 ? part : breakLines(part)).join("");
}
//#endregion
//#region web/src/api.js
async function api(url, { json, ...init } = {}) {
	if (json !== void 0) init = {
		method: "POST",
		...init,
		headers: {
			"content-type": "application/json",
			...init.headers
		},
		body: JSON.stringify(json)
	};
	let response;
	try {
		response = await fetch(url, init);
	} catch {
		return {
			ok: false,
			status: 0,
			body: null,
			error: "",
			headers: null
		};
	}
	const body = response.status === 304 ? null : await response.json().catch(() => null);
	const ok = response.ok && body?.ok !== false;
	return {
		ok,
		status: response.status,
		body,
		headers: response.headers,
		error: ok ? "" : errorText(body) || `HTTP ${response.status}`
	};
}
var errorText = (body) => [body?.detail?.error, body?.detail?.detail].filter(Boolean).join(" — ");
async function controlRequest(url, init = { method: "POST" }) {
	const res = await api(url, init);
	if (res.ok && res.body?.ok === true) return {
		ok: true,
		body: res.body
	};
	return {
		ok: false,
		error: res.body?.detail?.status === "unknown" || !res.body?.detail?.error ? null : errorText(res.body)
	};
}
async function stopRequest(user) {
	const result = await controlRequest(`/agents/${encodeURIComponent(user)}/stop`);
	if (result.ok) return result;
	return {
		ok: false,
		error: result.error === null ? "Stop not confirmed. Check the agent's status before retrying." : `Could not stop agent: ${result.error}`
	};
}
async function setAgentTeam(user, teamId) {
	return (await api(`/agents/${encodeURIComponent(user)}/team`, { json: { team_id: teamId } })).ok;
}
async function patchTask(id, patch) {
	const res = await api(`/tasks/${id}`, {
		method: "PATCH",
		json: patch
	});
	if (res.ok) return { ok: true };
	return {
		ok: false,
		error: res.status ? res.error : "Update not confirmed. Refresh the board before retrying."
	};
}
function assignTask(id, target) {
	if (target.startsWith("t:")) return patchTask(id, {
		team_id: Number(target.slice(2)),
		assignee: null
	});
	return patchTask(id, target ? { assignee: target } : {
		assignee: null,
		team_id: null
	});
}
function taskTarget(t) {
	return t.assignee || (t.team_id ? `t:${t.team_id}` : "");
}
//#endregion
//#region web/src/board-mentions.js
var MENTION = /(?<![A-Za-z0-9_@.-])(@[A-Za-z0-9][A-Za-z0-9-]{0,47})(?![A-Za-z0-9_-])/g;
function mentionParts(text, members) {
	return text.split(MENTION).map((part, i) => ({
		text: part,
		mention: i % 2 === 1 && members.has(part.slice(1).toLowerCase())
	}));
}
function highlightBoardMentions(markup, members) {
	if (!members?.size || !markup.includes("@")) return markup;
	const root = document.createElement("template");
	root.innerHTML = markup;
	const walker = document.createTreeWalker(root.content, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, outsideMath);
	const matches = [];
	while (walker.nextNode()) {
		const node = walker.currentNode;
		if (!node.data?.includes("@")) continue;
		const parts = mentionParts(node.data, members);
		if (parts.some((part) => part.mention)) matches.push([node, parts]);
	}
	for (const [node, parts] of matches) node.replaceWith(...parts.map(({ text, mention }) => {
		if (!mention) return document.createTextNode(text);
		const mark = document.createElement("mark");
		mark.className = "board-mention";
		mark.textContent = text;
		return mark;
	}));
	return root.innerHTML;
}
//#endregion
//#region web/src/low-bandwidth.js
var LOW_BANDWIDTH_KEY = "agent-swarm:low-bandwidth";
var LOW_POLL_MS = 1e4;
var events$2 = new EventTarget();
var unsaved$2 = null;
function lowBandwidthFrom(stored, saveData) {
	if (stored === "1") return true;
	if (stored === "0") return false;
	return saveData === true;
}
var isLowBandwidth = () => unsaved$2 ?? lowBandwidthFrom(readStored("agent-swarm:low-bandwidth"), globalThis.navigator?.connection?.saveData);
function setLowBandwidth(on) {
	try {
		localStorage.setItem(LOW_BANDWIDTH_KEY, on ? "1" : "0");
		unsaved$2 = null;
	} catch {
		unsaved$2 = on;
	}
	events$2.dispatchEvent(new Event("change"));
}
var pollMs = (low) => low ? LOW_POLL_MS : POLL_MS$1;
function useLowBandwidth() {
	const [low, setLow] = d(isLowBandwidth);
	h(() => {
		const update = () => setLow(isLowBandwidth());
		const stored = (e) => {
			if (e.key === "agent-swarm:low-bandwidth" || e.key === null) {
				unsaved$2 = null;
				update();
			}
		};
		const connection = globalThis.navigator?.connection;
		events$2.addEventListener("change", update);
		addEventListener("storage", stored);
		connection?.addEventListener?.("change", update);
		update();
		return () => {
			events$2.removeEventListener("change", update);
			removeEventListener("storage", stored);
			connection?.removeEventListener?.("change", update);
		};
	}, []);
	return low;
}
function LowBandwidthToggle() {
	return m$1`<label class="low-bandwidth"><input type="checkbox" checked=${useLowBandwidth()}
    onChange=${(e) => setLowBandwidth(e.target.checked)} /> Use less data</label>`;
}
//#endregion
//#region web/src/attachments.js
var attachmentLabel = (name) => name.includes(".file.") ? name.slice(name.indexOf(".file.") + 6) : "Image";
var isImage = (name) => /^[a-f0-9]{64}\.(png|jpg|gif|webp)$/.test(name);
var MAX_FILES = 10;
var MAX_BYTES = 10 * 1024 * 1024;
var hasFiles = (e) => [...e.dataTransfer?.types || []].includes("Files");
function useAttachments(files, setFiles, setStatus, scope) {
	const [uploading, setUploading] = d(0);
	const [dragging, setDragging] = d(false);
	const session = A(null);
	const filesRef = A(files);
	filesRef.current = files;
	h(() => {
		const current = {
			active: true,
			pending: 0
		};
		session.current = current;
		setUploading(0);
		return () => {
			current.active = false;
		};
	}, [scope]);
	const addFiles = async (incoming) => {
		const current = session.current;
		if (!current?.active) return;
		const batch = [...incoming || []];
		if (filesRef.current.length + current.pending + batch.length > MAX_FILES) {
			setStatus(`Up to ${MAX_FILES} attachments per task or message.`);
			return;
		}
		current.pending += batch.length;
		setUploading(current.pending);
		for (const file of batch) {
			if (!current.active) break;
			try {
				if (file.size > MAX_BYTES) throw Error("larger than 10 MB");
				const { ok, status, body, error } = await api("/attachments", {
					method: "POST",
					headers: {
						"content-type": file.type || "application/octet-stream",
						"x-attachment-filename": encodeURIComponent(file.name || "attachment")
					},
					body: file
				});
				if (!status) throw Error("upload not confirmed: the hub did not answer");
				if (!ok || !body?.name) throw Error(ok ? "the hub sent no file name" : error);
				if (current.active) {
					const next = [.../* @__PURE__ */ new Set([...filesRef.current, body.name])];
					filesRef.current = next;
					setFiles(next);
				}
			} catch (error) {
				if (current.active) setStatus(`${file.name || "File"} not added: ${error.message}`);
			} finally {
				current.pending--;
				if (current.active) setUploading(current.pending);
			}
		}
	};
	return {
		uploading,
		dragging,
		addFiles,
		remove: (name) => setFiles((prev) => prev.filter((x) => x !== name)),
		onPaste: (e) => {
			const pasted = [...e.clipboardData?.files || []];
			if (pasted.length) {
				e.preventDefault();
				addFiles(pasted);
			}
		},
		dropProps: {
			onDragOver: (e) => {
				if (hasFiles(e)) {
					e.preventDefault();
					setDragging(true);
				}
			},
			onDragLeave: (e) => {
				if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
			},
			onDrop: (e) => {
				if (hasFiles(e)) {
					e.preventDefault();
					setDragging(false);
					addFiles(e.dataTransfer.files);
				}
			}
		}
	};
}
var revealed = /* @__PURE__ */ new Set();
function AttachmentLink({ name }) {
	const [missing, setMissing] = d(false);
	const low = useLowBandwidth();
	const [, reveal] = d(0);
	if (low && isImage(name) && !revealed.has(name) && !missing) return m$1`<span class="image-deferred">
      <button type="button" class="mini load-image" onClick=${() => {
		revealed.add(name);
		reveal((n) => n + 1);
	}}
        title="Low-bandwidth mode: load this image's preview">load image</button>
      <a href=${`/attachments/${name}`} target="_blank" rel="noopener" title="Open the full image">open ↗</a>
    </span>`;
	if (missing) return m$1`<a class="image-link image-expired" href=${`/attachments/${name}`} target="_blank" rel="noopener">Preview unavailable · open image</a>`;
	return m$1`<a class=${isImage(name) ? "image-link" : "file-link"} href=${`/attachments/${name}`} target="_blank" rel="noopener" title=${isImage(name) ? "Open image" : `Download ${attachmentLabel(name)}`}>
    ${isImage(name) ? m$1`<img src=${`/attachments/${name}/thumb`} alt="Attached image" loading="lazy" decoding="async" onError=${() => setMissing(true)} />` : m$1`<span aria-hidden="true">▤</span> ${attachmentLabel(name)} <span aria-hidden="true">↓</span>`}
  </a>`;
}
function AttachmentList({ files = [] }) {
	return files.length > 0 && m$1`<div class="attachment-list">${files.map((name) => m$1`<${AttachmentLink} key=${name} name=${name} />`)}</div>`;
}
function AttachmentPicker({ files, controls, disabled = false }) {
	const input = A(null);
	return m$1`<div class="attachment-picker">
    <div class="attachment-tools"><button type="button" class="mini" disabled=${disabled} onClick=${() => input.current?.click()}>+ attach files</button><span>Paste or drop files · 10 MB each · up to 10</span></div>
    <input ref=${input} type="file" multiple hidden disabled=${disabled} onChange=${(e) => {
		controls.addFiles(e.target.files);
		e.target.value = "";
	}} />
    ${(files.length > 0 || controls.uploading > 0) && m$1`<div class="compose-images">${files.map((name) => m$1`<figure key=${name} class="compose-image">
      <${AttachmentLink} name=${name} /><button type="button" class="remove" disabled=${disabled} onClick=${() => controls.remove(name)} aria-label=${`Remove ${attachmentLabel(name)}`}>×</button>
    </figure>`)}${controls.uploading > 0 && m$1`<span role="status">Uploading ${controls.uploading}…</span>`}</div>`}
  </div>`;
}
//#endregion
//#region web/src/conversation-search.js
var PAGE_SIZE = 100;
function useConversationSearch(user, returnState = null) {
	const [open, setOpen] = d(() => returnState?.searchOpen ?? false);
	const [query, setQuery] = d(() => returnState?.searchQuery ?? "");
	const restoredQuery = A(returnState?.searchOpen ? returnState.searchQuery?.trim() : null);
	if (returnState) Object.assign(returnState, {
		searchOpen: open,
		searchQuery: query
	});
	const [result, setResult] = d({
		total: 0,
		index: 0,
		busy: false,
		error: "",
		current: null
	});
	const [terms, setTerms] = d(null);
	const input = A(null), previousFocus = A(null), session = A(null);
	const show = () => {
		if (!open) previousFocus.current = document.activeElement;
		setOpen(true);
		requestAnimationFrame(() => {
			input.current?.focus();
			input.current?.select();
		});
	};
	const close = () => {
		session.current?.abort.abort();
		setOpen(false);
		if (previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true });
	};
	_(() => {
		const key = (event) => {
			if (event.isComposing || document.querySelector(".quick-switch[open], dialog.page-dialog[open]")) return;
			if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "f") {
				event.preventDefault();
				event.stopImmediatePropagation();
				show();
			} else if (open && event.key === "Escape") {
				event.preventDefault();
				event.stopImmediatePropagation();
				close();
			}
		};
		addEventListener("keydown", key, true);
		return () => removeEventListener("keydown", key, true);
	}, [open, user]);
	const read = async (s, index) => {
		const offset = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
		if (!s.pages.has(offset)) {
			const { ok, body: page } = await api(`/api/agents/${encodeURIComponent(user)}/messages/search?${new URLSearchParams({
				q: s.query,
				limit: PAGE_SIZE,
				offset
			})}`, { signal: s.abort.signal });
			if (!ok) throw Error("Could not search this conversation. Try again.");
			if (!Array.isArray(page?.matches) || !Number.isInteger(page.total)) throw Error("Invalid search response.");
			s.total = page.total;
			if (Array.isArray(page.terms) && session.current === s) setTerms(page.terms);
			s.pages.set(offset, page.matches);
		}
		return s.pages.get(offset)[index - offset] || null;
	};
	h(() => {
		const s = {
			query: query.trim(),
			pages: /* @__PURE__ */ new Map(),
			abort: new AbortController(),
			index: 0,
			total: 0,
			sequence: 0
		};
		session.current = s;
		if (!open || restoredQuery.current !== s.query) restoredQuery.current = null;
		setTerms(null);
		setResult({
			total: 0,
			index: 0,
			busy: open && !!s.query,
			error: "",
			current: null
		});
		if (!open || !s.query) return () => {
			s.abort.abort();
		};
		const timer = setTimeout(async () => {
			try {
				const current = await read(s, 0);
				if (session.current !== s || s.abort.signal.aborted) return;
				setResult({
					total: s.total,
					index: 0,
					busy: false,
					error: "",
					current
				});
				if (current && restoredQuery.current !== s.query) showAgentMessage(user, current.id);
				restoredQuery.current = null;
			} catch (error) {
				if (!s.abort.signal.aborted) setResult({
					total: 0,
					index: 0,
					busy: false,
					error: error.message,
					current: null
				});
			}
		}, 200);
		return () => {
			clearTimeout(timer);
			s.abort.abort();
		};
	}, [
		user,
		query,
		open
	]);
	const move = async (delta) => {
		const s = session.current;
		if (!s?.total || s.abort.signal.aborted) return;
		const index = (s.index + delta + s.total) % s.total;
		s.index = index;
		const sequence = ++s.sequence;
		setResult((prev) => ({
			...prev,
			index,
			busy: true,
			error: ""
		}));
		try {
			const current = await read(s, index);
			if (session.current !== s || sequence !== s.sequence || s.abort.signal.aborted) return;
			setResult({
				total: s.total,
				index,
				busy: false,
				error: "",
				current
			});
			if (current) showAgentMessage(user, current.id);
		} catch (error) {
			if (!s.abort.signal.aborted && sequence === s.sequence) setResult((prev) => ({
				...prev,
				busy: false,
				error: error.message
			}));
		}
	};
	return {
		open,
		query,
		setQuery,
		input,
		show,
		close,
		...result,
		move,
		words: open ? terms ?? query.trim().split(/\s+/).filter(Boolean) : []
	};
}
function ConversationSearchBar({ search }) {
	if (!search.open) return null;
	const matchNumber = search.total - search.index;
	return m$1`<div class="conversation-search" role="search" aria-label="Search this conversation">
    <div class="conversation-search-controls">
      <input ref=${search.input} type="search" value=${search.query} aria-label="Search conversation history"
        placeholder='Search… "phrase" -word a OR b from:me'
        title='Words: all must match. "exact phrase". -word or -"phrase" leaves out. a OR b: either. from:me / from:agent. after:2026-11-01, before:2026-11-10.' onInput=${(e) => search.setQuery(e.target.value)}
        onKeyDown=${(e) => {
		if (e.key === "Enter" && !e.isComposing) {
			e.preventDefault();
			e.stopPropagation();
			search.move(e.shiftKey ? -1 : 1);
		}
	}} />
      <span class="conversation-search-count" role="status">${search.busy ? "Searching…" : search.error ? "Search unavailable" : search.total ? `${matchNumber} of ${search.total}` : search.query.trim() ? "No matches" : "Full history"}</span>
      <button type="button" aria-label="Older match" title=${`Older match (${shortcut("older")})`} disabled=${!search.total || search.busy} onClick=${() => search.move(1)}>↑</button>
      <button type="button" aria-label="Newer match" title=${`Newer match (${shortcut("newer")})`} disabled=${!search.total || search.busy} onClick=${() => search.move(-1)}>↓</button>
      <button type="button" aria-label="Close conversation search" title=${`Close search (${shortcut("leave")})`} onClick=${search.close}>✕</button>
    </div>
    ${search.error && m$1`<div role="alert">${search.error}</div>`}
  </div>`;
}
var highlights = /* @__PURE__ */ new Map();
function highlightSearch(html, words) {
	if (!words.length) return html;
	const key = JSON.stringify([html, words]);
	if (highlights.has(key)) return highlights.get(key);
	const expression = new RegExp(words.slice().sort((a, b) => b.length - a.length).map(escapeRe$1).join("|"), "giu");
	const root = document.createElement("div");
	root.innerHTML = html;
	for (const math of root.querySelectorAll(".math")) math.classList.toggle("conversation-match", math.dataset.tex.search(expression) >= 0);
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, outsideMath);
	const nodes = [];
	while (walker.nextNode()) if (walker.currentNode.nodeType === 3) nodes.push(walker.currentNode);
	for (const node of nodes) {
		const text = node.textContent;
		expression.lastIndex = 0;
		const matches = [...text.matchAll(expression)];
		if (!matches.length) continue;
		const fragment = document.createDocumentFragment();
		let offset = 0;
		for (const match of matches) {
			fragment.append(document.createTextNode(text.slice(offset, match.index)));
			const mark = document.createElement("mark");
			mark.className = "conversation-match";
			mark.textContent = match[0];
			fragment.append(mark);
			offset = match.index + match[0].length;
		}
		fragment.append(document.createTextNode(text.slice(offset)));
		node.replaceWith(fragment);
	}
	const out = root.innerHTML;
	if (highlights.size >= 500) highlights.delete(highlights.keys().next().value);
	highlights.set(key, out);
	return out;
}
//#endregion
//#region web/src/replies.js
function replySnippet(message, limit = 100) {
	const text = (message.content || "").replace(/\s+/g, " ").trim() || "(files)";
	return text.length > limit ? `${text.slice(0, limit)}…` : text;
}
function selectedReplyQuote(messageBody, selection, textOf = String) {
	if (!messageBody || selection?.rangeCount !== 1 || selection.isCollapsed) return "";
	if (!messageBody.contains(selection.getRangeAt(0).commonAncestorContainer)) return "";
	const chars = Array.from(textOf(selection).trim().replace(/\s+/gu, " "));
	return chars.length <= 300 ? chars.join("") : chars.slice(0, 299).join("").trimEnd() + "…";
}
//#endregion
//#region web/src/reply-preview.js
function ReplyPreview({ message, messages }) {
	const id = message.reply_to;
	const [original, setOriginal] = d(null);
	const [error, setError] = d("");
	const [busy, setBusy] = d(false);
	const [show, setShow] = d(false);
	if (!id) return null;
	const preview = messages.find((m) => m.id === id) || original || message.reply_preview;
	const open = async (event) => {
		const quote = event.currentTarget;
		const target = (quote.closest("dialog") ? null : quote.closest(".thread, .agent-talk-thread"))?.querySelector(`[data-message-id="${id}"]`);
		if (target) {
			target.scrollIntoView({
				block: target.offsetHeight > (target.closest(".msgs")?.clientHeight ?? innerHeight) ? "start" : "center",
				behavior: "instant"
			});
			target.focus({ preventScroll: true });
			target.classList.remove("reply-highlight");
			target.offsetWidth;
			target.classList.add("reply-highlight");
			return;
		}
		if (original) {
			setShow((value) => !value);
			return;
		}
		const loaded = messages.find((m) => m.id === id);
		if (loaded) {
			setOriginal(loaded);
			setShow(true);
			return;
		}
		setBusy(true);
		setError("");
		const { ok, status, body } = await api(`/messages?id=${id}`);
		const found = ok ? body?.messages?.find((m) => m.id === id) : null;
		if (found) {
			setOriginal(found);
			setShow(true);
		} else setError(status ? "Original message is no longer available." : "Could not load the original message: the hub did not answer.");
		setBusy(false);
	};
	return m$1`<div class="reply-reference">
    <button type="button" class="reply-quote" onClick=${open} disabled=${busy}
      aria-label=${`Show original message ${id}`} aria-expanded=${show}>
      <strong>${preview?.sender || `message #${id}`}</strong>
      <span>${busy ? "loading original…" : preview ? replySnippet(preview) : "show original message"}</span>
    </button>
    ${show && original && m$1`<div class="reply-original" tabindex="0">
      <strong>${original.sender} · message #${id}</strong>
      <div class="md" dangerouslySetInnerHTML=${{ __html: renderMarkdown(shellNewlines(original.content)) }} />
      <${AttachmentList} files=${original.attachments} />
    </div>`}
    ${error && m$1`<span class="reply-error" role="alert">${error}</span>`}
  </div>`;
}
//#endregion
//#region web/src/outcome.js
function structured(body) {
	return body !== null && typeof body === "object" && !Array.isArray(body);
}
function deliveryOutcome(httpOk, body) {
	if (!structured(body)) return {
		status: "uncertain",
		reason: "the server's answer could not be read"
	};
	const b = body;
	if (b.status === "delivered") return {
		status: "delivered",
		reason: null
	};
	if (b.status === "unknown") return {
		status: "unknown",
		reason: b.delivery_error || "result lost"
	};
	if (b.status === "held" || b.status === "pending") return {
		status: "held",
		reason: b.delivery_error || "waiting for the agent"
	};
	if (b.status === "cancelled") return {
		status: "cancelled",
		reason: b.delivery_error || "cancelled"
	};
	if (b.status === "failed") return {
		status: "failed",
		reason: b.delivery_error || "delivery failed"
	};
	const detail = structured(b.detail) ? b.detail : {};
	if (detail.status === "unknown") return {
		status: "unknown",
		reason: detail.error || detail.detail || "result lost"
	};
	if (!httpOk && (detail.error || b.error)) return {
		status: "failed",
		reason: detail.error || b.error
	};
	return {
		status: "uncertain",
		reason: "the server's answer was not recognised"
	};
}
function unansweredOutcome(err) {
	return {
		status: "uncertain",
		reason: err && err.message || "no answer from the server"
	};
}
function spawnTarget(nodes, selected, harnesses) {
	const all = Array.isArray(nodes) ? nodes : [];
	const dirsOf = (n) => n && Array.isArray(n.spawn_dirs) ? n.spawn_dirs : [];
	const here = {
		ok: true,
		remote: false,
		node: null,
		harnesses,
		dirs: dirsOf(all.find((n) => n.local) || null),
		reason: null
	};
	if (!selected) return here;
	const n = all.find((x) => x.name === selected);
	const blocked = (reason) => ({
		ok: false,
		remote: true,
		node: selected,
		harnesses: [],
		dirs: [],
		reason
	});
	if (!n) return blocked(`${selected} is no longer enrolled`);
	if (n.local) return here;
	if (!n.connected) return blocked(`${selected} is not connected`);
	const offered = (harnesses || []).filter((h) => (n.harnesses || []).includes(h.flavor));
	if (offered.length === 0) return blocked(`${selected} reports no spawnable harness`);
	return {
		ok: true,
		remote: true,
		node: selected,
		harnesses: offered,
		dirs: dirsOf(n),
		reason: null
	};
}
function spawnOutcome(httpOk, body) {
	if (!structured(body)) return {
		status: "uncertain",
		reason: "the server's answer could not be read"
	};
	const b = body;
	if (b.launch === "ok" && b.user_id) return {
		status: "ok",
		reason: null,
		user: b.user_id
	};
	if (b.launch === "unknown") return {
		status: "unknown",
		reason: b.launch_error || "the launch command did not report back",
		user: b.user_id
	};
	const detail = structured(b.detail) ? b.detail : {};
	if (detail.status === "unknown") return {
		status: "unknown",
		reason: detail.detail || detail.error || "no report"
	};
	if (!httpOk && (detail.status === "failed" || detail.error || detail.detail || b.error)) return {
		status: "failed",
		reason: detail.detail || detail.error || b.error || "spawn failed"
	};
	return {
		status: "uncertain",
		reason: "the server's answer was not recognised"
	};
}
//#endregion
//#region web/src/recordings.js
var DB = "agent-swarm-recordings";
var STORE = "sound";
var ANSWER_MS = 5e3;
var ORPHAN_MS = 24 * 3600 * 1e3;
var TRANSCRIBE_MS = 75e3;
var memory = /* @__PURE__ */ new Map();
var opening = null;
function open() {
	opening ??= new Promise((resolve, reject) => {
		const request = indexedDB.open(DB, 1);
		const late = setTimeout(() => reject(/* @__PURE__ */ new Error("the storage did not open")), ANSWER_MS);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
		request.onerror = () => {
			clearTimeout(late);
			reject(request.error);
		};
		request.onsuccess = () => {
			clearTimeout(late);
			const db = request.result;
			db.onversionchange = () => {
				opening = null;
				db.close();
			};
			db.onclose = () => {
				opening = null;
			};
			resolve(db);
		};
	});
	return opening;
}
async function transact(mode, act) {
	for (let again = false;; again = true) {
		let silent = false;
		try {
			const db = await open();
			return await new Promise((resolve, reject) => {
				const late = setTimeout(() => {
					silent = true;
					reject(/* @__PURE__ */ new Error("the storage did not answer"));
				}, ANSWER_MS);
				const done = (settle) => () => {
					clearTimeout(late);
					settle();
				};
				const tx = db.transaction(STORE, mode);
				const request = act(tx.objectStore(STORE));
				tx.oncomplete = done(() => resolve(request?.result));
				tx.onabort = tx.onerror = done(() => reject(tx.error || /* @__PURE__ */ new Error("not stored")));
			});
		} catch (error) {
			opening = null;
			if (again || silent || error?.name === "QuotaExceededError") throw error;
		}
	}
}
var unstored = () => memory.size > 0;
async function keepSound(id, blob, used = 0) {
	const sound = {
		id,
		data: await blob.arrayBuffer(),
		type: blob.type || "audio/webm",
		made: blob.recording,
		ts: Date.now(),
		words: null
	};
	memory.set(id, sound);
	whole.add(id);
	if (used + blob.size > 104857600) return false;
	try {
		await transact("readwrite", (store) => {
			store.delete(pieces(id));
			return store.put(sound);
		});
		memory.delete(id);
		return true;
	} catch {
		return false;
	}
}
var whole = /* @__PURE__ */ new Set();
var pieces = (id) => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
async function keepPiece(id, number, blob) {
	try {
		const piece = {
			id: `${id}/${String(number).padStart(6, "0")}`,
			data: await blob.arrayBuffer(),
			type: blob.type,
			ts: Date.now()
		};
		if (!whole.has(id)) await transact("readwrite", (store) => store.put(piece));
	} catch {}
}
async function joinPieces(id) {
	const found = await transact("readonly", (store) => store.getAll(pieces(id)));
	if (!found.length) return null;
	const blob = new Blob(found.map((p) => p.data), { type: found[0].type.split(";")[0] });
	return Object.assign(blob, { recording: {
		ms: found.length * 1e3,
		chunks: found.length,
		muted: 0
	} });
}
async function readSound(id) {
	return memory.get(id) ?? await transact("readonly", (store) => store.get(id)) ?? null;
}
async function keepWords(id, words) {
	const sound = await readSound(id);
	if (!sound) return;
	sound.words = words;
	if (!memory.has(id)) await transact("readwrite", (store) => store.put(sound));
}
async function dropSound(id) {
	whole.add(id);
	memory.delete(id);
	try {
		await transact("readwrite", (store) => {
			store.delete(pieces(id));
			return store.delete(id);
		});
	} catch {}
}
async function sweep(named) {
	try {
		await transact("readwrite", (store) => {
			const request = store.openCursor();
			request.onsuccess = () => {
				const at = request.result;
				if (!at) return;
				if (!named.has(at.key.split("/")[0]) && at.value.ts < Date.now() - ORPHAN_MS) at.delete();
				at.continue();
			};
		});
	} catch {}
}
function insertWords(text, cursor, words) {
	const at = cursor !== null && cursor <= text.length ? cursor : text.length;
	const before = text.slice(0, at), after = text.slice(at);
	const joined = `${before}${before && !/\s$/.test(before) ? " " : ""}${words}`;
	return {
		text: `${joined}${after && !/^\s/.test(after) ? " " : ""}${after}`,
		cursor: joined.length
	};
}
function readTranscription(status, body) {
	if (!status) return {
		error: "the hub did not answer",
		kind: "transient"
	};
	if (status === 200) return typeof body?.text === "string" ? { text: body.text } : {
		error: "the hub's answer could not be read",
		kind: "transient"
	};
	const kind = status === 429 ? "busy" : status >= 500 || [
		408,
		425,
		499
	].includes(status) ? "transient" : "refused";
	return {
		error: errorText(body) || `HTTP ${status}`,
		kind
	};
}
async function transcribe(sound, meta, signal) {
	const limit = new AbortController();
	const stop = () => limit.abort();
	signal?.addEventListener("abort", stop, { once: true });
	const late = setTimeout(stop, TRANSCRIBE_MS);
	let status = 0, body = null;
	try {
		const res = await fetch("/voice/transcribe", {
			method: "POST",
			signal: limit.signal,
			body: sound.data,
			headers: {
				"content-type": sound.type,
				"x-recording-ms": String(meta.ms),
				"x-recording-chunks": String(meta.chunks),
				"x-recording-muted": String(meta.muted),
				"x-recording-try": String(meta.tried + 1)
			}
		});
		body = await res.json().catch(() => null);
		status = limit.signal.aborted ? 0 : res.status;
	} catch {} finally {
		clearTimeout(late);
		signal?.removeEventListener("abort", stop);
	}
	return readTranscription(status, body);
}
//#endregion
//#region web/src/outbox.js
var OUTBOX_PREFIX = "agent-swarm:outbox:";
var RECORDING_PREFIX = "agent-swarm:recording:";
var LOCK_PREFIX = "agent-swarm-outbox:";
var RETRY_DELAYS_MS = [
	2e3,
	5e3,
	15e3,
	3e4,
	6e4
];
var REQUEST_TIMEOUT_MS = 3e4;
var TICK_MS = 1e3;
var TRANSCRIBE_TRIES = RETRY_DELAYS_MS.length + 1;
var HUB_BUSY_MS = 2e3;
var LOST_MS = 12e4;
var KEEP_RECORDING_MS = 168 * 3600 * 1e3;
function classify(httpStatus, body) {
	const messageId = body?.message_id ?? body?.detail?.message_id ?? null;
	if (httpStatus === 0) return {
		done: false,
		kind: "transient",
		reason: NO_ANSWER,
		messageId
	};
	const outcome = deliveryOutcome(httpStatus >= 200 && httpStatus < 300, body);
	if ([
		"delivered",
		"unknown",
		"held",
		"cancelled"
	].includes(outcome.status)) return {
		done: true,
		status: outcome.status,
		reason: outcome.reason,
		messageId
	};
	const why = outcome.status === "failed" ? outcome.reason : detailText(body) || `HTTP ${httpStatus}`;
	if (httpStatus === 409) return {
		done: false,
		kind: "offline",
		reason: why,
		messageId
	};
	if (httpStatus >= 400 && httpStatus < 500 && ![
		408,
		425,
		429
	].includes(httpStatus)) return {
		done: false,
		kind: "refused",
		reason: why,
		messageId
	};
	return {
		done: false,
		kind: "transient",
		reason: outcome.status === "uncertain" && httpStatus >= 500 ? `HTTP ${httpStatus}` : why,
		messageId
	};
}
function detailText(body) {
	const d = body?.detail;
	if (typeof d === "string") return d;
	if (d && typeof d === "object" && !Array.isArray(d)) return d.error || d.detail || "";
	if (Array.isArray(d)) return d.map((e) => e?.msg).filter(Boolean).join("; ");
	return "";
}
var retryDelay = (attempts) => RETRY_DELAYS_MS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MS.length) - 1];
function liveness(recipient) {
	if (!recipient) return {
		alive: false,
		sign: "gone"
	};
	return {
		alive: !!recipient.pane_alive,
		sign: [
			recipient.pane_alive,
			recipient.registered_at,
			recipient.tmux_pane,
			recipient.node
		].join("|")
	};
}
function heads(items) {
	const seen = /* @__PURE__ */ new Map();
	for (const item of items) if (!item.recording && !seen.has(item.recipient)) seen.set(item.recipient, item);
	return seen;
}
var NO_ANSWER = "no answer from the hub";
var retried = (item) => item.state === "failed" && (item.wish ? item.wish === "discard" : item.kind === "transient");
function due(items, now, busy = /* @__PURE__ */ new Set()) {
	return [...heads(items).values()].filter((item) => {
		if (busy.has(item.recipient)) return false;
		if (item.state === "queued" || item.state === "sending") return true;
		return retried(item) && (item.nextAt ?? 0) <= now;
	});
}
function parseItems(raw) {
	let list;
	try {
		list = JSON.parse(raw || "[]");
	} catch {
		return [];
	}
	if (!Array.isArray(list)) return [];
	return list.filter((i) => i && typeof i === "object" && typeof i.client_id === "string" && typeof i.recipient === "string" && typeof i.content === "string").map((i) => ({
		error: "",
		kind: null,
		attempts: 0,
		nextAt: 0,
		messageIds: [],
		text: i.content,
		...i
	}));
}
var isOurs = (key) => key.startsWith("agent-swarm:outbox:") || key.startsWith("agent-swarm:recording:");
var keyOf = (item) => (item.recording ? RECORDING_PREFIX : OUTBOX_PREFIX) + item.client_id;
var events$1 = new EventTarget();
var unsaved$1 = /* @__PURE__ */ new Map();
var trimmed = /* @__PURE__ */ new Map();
var busy = /* @__PURE__ */ new Set();
var refresh = null;
var timer = null;
var lastSigns = /* @__PURE__ */ new Map();
var seq = 0;
function stored() {
	const items = [];
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (!key || !isOurs(key)) continue;
			const found = parseItems(`[${localStorage.getItem(key)}]`);
			if (key.startsWith("agent-swarm:outbox:")) items.push(...found);
			else items.unshift(...found);
		}
	} catch {}
	return items;
}
function read() {
	const byId = new Map(stored().map((i) => [i.client_id, i]));
	for (const [id, item] of trimmed) {
		const kept = byId.get(id);
		if (kept && kept.state === item.state && (kept.wish ?? null) === (item.wish ?? null) && (item.wish || kept.kind === item.kind)) byId.set(id, item);
		else trimmed.delete(id);
	}
	for (const [id, item] of unsaved$1) byId.set(id, item);
	return [...byId.values()].sort((a, b) => (a.order ?? a.ts) - (b.order ?? b.ts) || (a.client_id < b.client_id ? -1 : 1));
}
function compact(item) {
	const { error, nextAt, messageIds, offlineSign, reply_preview, text, attempts, ...kept } = item;
	if (kept.wish) delete kept.kind;
	else delete kept.wish;
	const small = text === void 0 || text === item.content ? kept : {
		...kept,
		text
	};
	return item.state === "failed" || attempts === void 0 ? small : {
		...small,
		attempts
	};
}
function save(item) {
	const key = keyOf(item);
	trimmed.delete(item.client_id);
	try {
		localStorage.setItem(key, JSON.stringify(item));
		unsaved$1.delete(item.client_id);
	} catch {
		try {
			localStorage.setItem(key, JSON.stringify(compact(item)));
			unsaved$1.delete(item.client_id);
			trimmed.set(item.client_id, item);
		} catch {
			unsaved$1.set(item.client_id, item);
		}
	}
	if (!item.recording && !unsaved$1.has(item.client_id) && wasRecording(item.client_id)) forgetRecording(item.client_id);
	events$1.dispatchEvent(new Event("change"));
}
var voiced = /* @__PURE__ */ new Set();
function wasRecording(clientId) {
	try {
		return voiced.has(clientId) || localStorage.getItem("agent-swarm:recording:" + clientId) !== null;
	} catch {
		return voiced.has(clientId);
	}
}
function forgetRecording(clientId) {
	voiced.delete(clientId);
	try {
		localStorage.removeItem(RECORDING_PREFIX + clientId);
	} catch {}
	dropSound(clientId);
}
function drop(clientId) {
	const spoken = !!find(clientId)?.recording || wasRecording(clientId);
	unsaved$1.delete(clientId);
	trimmed.delete(clientId);
	if (listening?.id === clientId) listening.controller.abort();
	if (spoken) forgetRecording(clientId);
	try {
		localStorage.removeItem(OUTBOX_PREFIX + clientId);
	} catch {}
	events$1.dispatchEvent(new Event("change"));
}
var find = (clientId) => read().find((i) => i.client_id === clientId);
function patch(clientId, fields) {
	const item = find(clientId);
	if (!item) return false;
	save({
		...item,
		...fields
	});
	return true;
}
var outboxError = () => unsaved$1.size ? "This device could not save the outbox. Keep this tab open until it empties." : unstored() ? "This device could not save a recording. Keep this tab open until it is sent or in the text." : "";
var newOrder = (now) => now + seq++ % 1e3 / 1e3;
function newItem(message) {
	const now = Date.now();
	return {
		state: "queued",
		error: "",
		kind: null,
		attempts: 0,
		nextAt: 0,
		messageIds: [],
		ts: now / 1e3,
		order: newOrder(now),
		...message
	};
}
function enqueue$2(message) {
	const item = newItem(message);
	save(item);
	pump();
	return item;
}
var requeue = (item) => patch(item.client_id, {
	state: "queued",
	kind: null,
	wish: null,
	error: "",
	nextAt: 0,
	attempts: Math.max(1, item.attempts || 0)
});
function retry(clientId) {
	const item = find(clientId);
	if (item?.recording) patch(clientId, {
		state: "queued",
		kind: null,
		error: "",
		nextAt: 0,
		attempts: 0
	});
	else if (item) requeue(item);
	pump();
}
var neverSent = (item) => !!item.recording || item.state === "queued" && !item.attempts;
function withdrawal(httpStatus, body) {
	const known = [
		"cancelled",
		"delivered",
		"unknown",
		"pending"
	].includes(body?.status);
	return httpStatus >= 200 && httpStatus < 300 && known ? body.status : null;
}
async function withdraw(item, { wish = "discard", take = () => true } = {}) {
	const clientId = item.client_id;
	const present = find(clientId);
	if (present && neverSent(present)) {
		if (!take(present)) return null;
		drop(clientId);
		if (present.recording && present.recipient) calledOff(present);
		pump();
		return "cancelled";
	}
	save({
		...present || item,
		state: "failed",
		wish,
		error: "",
		nextAt: Date.now() + 2 * REQUEST_TIMEOUT_MS
	});
	const status = await withRecipient(item.recipient, async () => {
		const now = find(clientId);
		if (now?.wish !== wish) return null;
		patch(clientId, {
			error: "",
			nextAt: Date.now() + REQUEST_TIMEOUT_MS
		});
		const res = await request("/owner/cancel", { client_id: clientId });
		const answer = withdrawal(res.status, res.body);
		if (!answer) {
			const attempts = (now.attempts || 0) + 1;
			patch(clientId, {
				error: res.status ? res.error || `HTTP ${res.status}` : NO_ANSWER,
				attempts,
				nextAt: Date.now() + retryDelay(attempts)
			});
			return null;
		}
		await showHubCopy();
		if (answer === "cancelled" && !take(now)) {
			patch(clientId, { error: "it is cancelled, but the message box could not take it" });
			return null;
		}
		drop(clientId);
		if (answer !== "cancelled") events$1.dispatchEvent(new CustomEvent("kept", { detail: {
			wish,
			status: answer
		} }));
		return answer;
	});
	pump();
	return status;
}
function hiddenIds(items) {
	return new Set(items.flatMap((i) => i.messageIds || []));
}
function standsFor(items) {
	const ids = hiddenIds(items);
	const clientIds = new Set(items.map((i) => i.client_id));
	return (m) => ids.has(m.id) || m.sender === "owner" && !!m.client_id && clientIds.has(m.client_id);
}
function recover() {
	recoverRecordings();
	for (const i of read()) if (!i.recording && retried(i)) patch(i.client_id, { nextAt: 0 });
	pump();
}
function recoverRecordings() {
	for (const i of read()) if (i.recording) {
		if (["transient", "paused"].includes(i.kind)) patch(i.client_id, {
			kind: "transient",
			nextAt: 0,
			attempts: i.kind === "paused" ? 0 : i.attempts
		});
	}
}
function observe(recipients) {
	const byId = new Map((recipients || []).map((r) => [r.user_id, r]));
	lastSigns = new Map([...byId].map(([id, r]) => [id, liveness(r)]));
	let woke = false;
	const items = read();
	for (const head of heads(items).values()) {
		if (head.state !== "failed" || head.kind !== "offline" || head.wish) continue;
		const now = liveness(byId.get(head.recipient));
		if (now.alive && now.sign !== head.offlineSign) {
			woke = true;
			requeue(head);
		}
	}
	if (woke) pump();
}
async function request(url, json) {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
	try {
		return await api(url, {
			signal: controller.signal,
			json
		});
	} finally {
		clearTimeout(timeout);
	}
}
async function showHubCopy() {
	if (refresh) await Promise.race([refresh(), new Promise((resolve) => setTimeout(resolve, 5e3))]);
}
async function withRecipient(recipient, run) {
	while (busy.has(recipient)) await new Promise((resolve) => setTimeout(resolve, 50));
	busy.add(recipient);
	try {
		return navigator.locks?.request ? await navigator.locks.request(LOCK_PREFIX + recipient, run) : await run();
	} finally {
		busy.delete(recipient);
	}
}
async function attempt(clientId, recipient) {
	busy.add(recipient);
	let ran = false;
	try {
		const run = async () => {
			const head = heads(read()).get(recipient);
			if (!head || head.client_id !== clientId || head.wish || !due([head], Date.now()).length) return;
			ran = true;
			patch(clientId, { state: "sending" });
			const res = await request("/owner/send", {
				recipient: head.recipient,
				content: head.content,
				attachments: head.attachments || [],
				...head.context && { context: head.context },
				reply_to: head.reply_to ?? null,
				client_id: head.client_id,
				...head.seen_message_id && { seen_message_id: head.seen_message_id }
			});
			const result = classify(res.status, res.body);
			const takenBack = () => {
				const i = find(clientId);
				return !i || !!i.wish;
			};
			if (takenBack()) return;
			if (result.done) {
				await showHubCopy();
				if (takenBack()) return;
				drop(clientId);
				events$1.dispatchEvent(new CustomEvent("settled", { detail: {
					clientId,
					recipient,
					ok: true,
					status: result.status,
					reason: result.reason,
					messageId: result.messageId
				} }));
				return;
			}
			const ids = result.messageId ? [.../* @__PURE__ */ new Set([...head.messageIds || [], result.messageId])] : head.messageIds || [];
			const attempts = (head.attempts || 0) + 1;
			patch(clientId, {
				state: "failed",
				kind: result.kind,
				error: result.reason,
				attempts,
				messageIds: ids,
				nextAt: result.kind === "transient" ? Date.now() + retryDelay(attempts) : 0,
				offlineSign: lastSigns.get(recipient)?.sign ?? null
			});
			events$1.dispatchEvent(new CustomEvent("settled", { detail: {
				clientId,
				recipient,
				ok: false,
				kind: result.kind,
				reason: result.reason
			} }));
		};
		if (navigator.locks?.request) await navigator.locks.request(LOCK_PREFIX + recipient, { ifAvailable: true }, (lock) => lock ? run() : null);
		else await run();
	} finally {
		busy.delete(recipient);
	}
	if (ran) pump();
}
var live = /* @__PURE__ */ new Set();
var receivers = /* @__PURE__ */ new Map();
var listening = null;
var TAB = newClientId();
var TAB_LOCK = "agent-swarm-outbox:tab:";
globalThis.navigator?.locks?.request(TAB_LOCK + TAB, {}, () => new Promise(() => {}));
var gone = /* @__PURE__ */ new Set();
function elsewhere(tab) {
	if (!tab || tab === TAB || gone.has(tab) || !navigator.locks?.request) return false;
	navigator.locks.request(TAB_LOCK + tab, { ifAvailable: true }, (lock) => !!lock).then((free) => {
		if (free && !gone.has(tab)) {
			gone.add(tab);
			pump();
		}
	});
	return true;
}
function startRecording(into) {
	const item = newItem({
		client_id: newClientId(),
		recipient: "",
		content: "",
		text: "",
		attachments: [],
		into,
		tab: TAB,
		state: "recording",
		recording: { ready: false }
	});
	const id = item.client_id;
	let count = 0;
	live.add(id);
	save(item);
	return {
		id,
		piece: (blob) => keepPiece(id, count++, blob),
		drop: () => {
			live.delete(id);
			drop(id);
		}
	};
}
function record$1(message, sound, id = newClientId()) {
	const item = newItem({
		client_id: id,
		recipient: "",
		content: "",
		text: "",
		attachments: [],
		...message,
		tab: TAB,
		recording: { ready: false }
	});
	live.add(item.client_id);
	save(item);
	settle(item.client_id, sound);
	return item;
}
var savingRecording = () => live.size > 0;
async function settle(id, sound) {
	const { blob, error } = await sound;
	const kept = blob && await keepSound(id, blob, read().reduce((sum, i) => sum + (i.recording?.size || 0), 0));
	live.delete(id);
	if (blob) {
		if (!patch(id, { recording: {
			ready: true,
			ms: 0,
			chunks: 0,
			muted: 0,
			...blob.recording,
			size: blob.size,
			...!kept && { heldBy: TAB }
		} })) dropSound(id);
	} else notTranscribed(id, "lost", error);
	pump();
}
async function pickUp(id) {
	const item = find(id);
	if (!item || item.recording.ready || item.kind === "lost") return;
	let sound, heldBy = null;
	try {
		sound = await readSound(id);
		const pieces = !sound && await joinPieces(id);
		if (pieces) {
			if (!await keepSound(id, pieces)) heldBy = TAB;
			sound = await readSound(id);
		}
	} catch {
		return;
	}
	if (sound) patch(id, {
		recording: {
			ready: true,
			ms: 0,
			chunks: 0,
			muted: 0,
			...sound.made,
			size: sound.data.byteLength,
			...heldBy && { heldBy }
		},
		state: "queued",
		...item.state === "recording" && { tab: null }
	});
	else if (item.state === "recording") drop(id);
	else if (item.ts * 1e3 < Date.now() - LOST_MS) notTranscribed(id, "lost", "the page closed before the recording was saved");
}
function notTranscribed(id, kind, error) {
	const item = find(id);
	if (!item) return;
	const attempts = (item.attempts || 0) + 1;
	if (kind === "transient" && attempts >= TRANSCRIBE_TRIES) kind = "paused";
	patch(id, {
		state: "failed",
		kind,
		error,
		attempts,
		nextAt: kind === "transient" ? Date.now() + retryDelay(attempts) : 0
	});
	if (item.recipient) events$1.dispatchEvent(new CustomEvent("settled", { detail: {
		clientId: id,
		recipient: item.recipient,
		ok: false,
		kind,
		reason: recordingNote({
			kind,
			error
		}),
		recording: true
	} }));
}
function recordingNote({ kind, error }) {
	if (kind === "silent") return "no speech heard";
	if (kind === "lost") return error;
	return `could not transcribe${kind === "refused" ? "" : " yet"}: ${error}`;
}
var underWay = (into) => read().findLast((i) => i.recording && i.into === into && !i.attempts && i.words === void 0 && !["failed", "recording"].includes(i.state));
function sendRecording(id, message) {
	const item = find(id);
	if (!item?.recording || item.words !== void 0) return false;
	save({
		...item,
		...message,
		into: null
	});
	return true;
}
var calledOff = (item) => events$1.dispatchEvent(new CustomEvent("settled", { detail: {
	clientId: item.client_id,
	recipient: item.recipient,
	ok: true,
	status: "cancelled"
} }));
function recordingInto(id, into) {
	const item = find(id);
	if (!item) return;
	patch(id, {
		into,
		tab: TAB,
		recipient: "",
		text: "",
		at: null,
		attachments: [],
		reply: null,
		reply_to: null,
		reply_preview: null
	});
	calledOff(item);
}
function receive(into, receiver) {
	receivers.set(into, receiver);
	setTimeout(pump, 0);
	return () => {
		if (receivers.get(into) === receiver) receivers.delete(into);
	};
}
async function place$1(id) {
	const item = find(id);
	if (item?.words === void 0 || elsewhere(item.tab)) return;
	const receiver = receivers.get(item.into);
	if (!receiver) {
		if (item.tab) patch(id, { tab: null });
		return;
	}
	if (receiver.busy?.()) return;
	if (item.placed && receiver.has?.(item.words)) {
		drop(id);
		return;
	}
	patch(id, { placed: true });
	receiver.take(item.words, id);
	await new Promise((resolve) => setTimeout(resolve, 60));
	if (receivers.get(item.into) === receiver || receiver.holds?.(item.words)) drop(id);
}
var working = /* @__PURE__ */ new Set();
async function withRecording(id, run) {
	if (working.has(id)) return false;
	working.add(id);
	try {
		if (!navigator.locks?.request) {
			await run();
			return true;
		}
		return await navigator.locks.request("agent-swarm-outbox:recording:" + id, { ifAvailable: true }, async (lock) => {
			if (lock) await run();
			return !!lock;
		});
	} finally {
		working.delete(id);
	}
}
function dueRecording(items, now) {
	const open = items.filter((i) => i.recording?.ready && i.words === void 0);
	const fresh = open.find((i) => i.state !== "failed");
	if (fresh) return (fresh.nextAt ?? 0) <= now ? fresh : null;
	return open.find((i) => i.kind === "transient" && (i.nextAt ?? 0) <= now) ?? null;
}
var TAKEN_MS = 2e3;
var taken = /* @__PURE__ */ new Map();
async function listen(id) {
	const controller = new AbortController();
	listening = {
		id,
		controller
	};
	let ran = false;
	try {
		ran = await withRecording(id, () => transcribeOne(id, controller.signal));
	} finally {
		listening = null;
	}
	if (!ran) taken.set(id, Date.now() + TAKEN_MS);
	pump();
}
async function transcribeOne(id, signal) {
	const item = find(id);
	if (!item || dueRecording([item], Date.now()) !== item) return;
	patch(id, { state: "transcribing" });
	let sound;
	try {
		sound = await readSound(id);
	} catch {
		return notTranscribed(id, "transient", "this device's storage did not answer");
	}
	if (!sound) return notTranscribed(id, "lost", "the recording is no longer on this device");
	const result = sound.words === null ? await transcribe(sound, {
		...item.recording,
		tried: item.attempts || 0
	}, signal) : { text: sound.words };
	if (!find(id)) return;
	if (result.kind === "busy") {
		patch(id, {
			state: "queued",
			nextAt: Date.now() + HUB_BUSY_MS
		});
		return;
	}
	if (result.error) return notTranscribed(id, result.kind, result.error);
	const words = result.text.trim();
	if (!words) return notTranscribed(id, "silent", "");
	try {
		await keepWords(id, words);
	} catch {}
	const now = find(id);
	if (!now) return;
	if (now.into) {
		patch(id, {
			words,
			state: "queued"
		});
		return place$1(id);
	}
	const text = insertWords(now.text || "", now.at ?? null, words).text;
	const { recording, words: _, at, into, tab, ...message } = now;
	voiced.add(id);
	save({
		...message,
		text,
		content: [now.reply?.quote && `> ${now.reply.quote}`, text.trim()].filter(Boolean).join("\n\n"),
		state: "queued",
		kind: null,
		error: "",
		attempts: 0,
		nextAt: 0,
		order: newOrder(Date.now())
	});
	events$1.dispatchEvent(new CustomEvent("words", { detail: {
		clientId: id,
		text: words
	} }));
}
function giveUp(now) {
	for (const i of read()) {
		if (!i.recording || i.state === "transcribing") continue;
		if (!i.recording.ready && !live.has(i.client_id) && i.kind !== "lost") {
			if (!elsewhere(i.tab) && (navigator.locks?.request || i.ts * 1e3 < now - 2 * LOST_MS)) withRecording(i.client_id, () => pickUp(i.client_id));
		} else if (i.words !== void 0) {
			if (i.recording.size && i.ts * 1e3 < now - 6048e5) {
				patch(i.client_id, { recording: {
					...i.recording,
					size: 0
				} });
				dropSound(i.client_id);
			}
		} else if (i.kind !== "lost" && i.ts * 1e3 < now - 6048e5) if (i.into || !(i.text?.trim() || i.attachments?.length)) drop(i.client_id);
		else {
			notTranscribed(i.client_id, "lost", "the recording was deleted after 7 days");
			dropSound(i.client_id);
		}
	}
}
function pump() {
	for (const i of read()) if (i.wish === "edit" && !i.error && (i.nextAt ?? 0) <= Date.now()) patch(i.client_id, { error: NO_ANSWER });
	giveUp(Date.now());
	const recordings = read().filter((i) => i.recording);
	for (const i of recordings) if (i.words !== void 0 && i.into && (receivers.has(i.into) || i.tab === TAB)) withRecording(i.client_id, () => place$1(i.client_id));
	const next = listening ? null : dueRecording(recordings.filter((i) => !elsewhere(i.recording.heldBy) && !(taken.get(i.client_id) > Date.now())), Date.now());
	if (next && !working.has(next.client_id)) listen(next.client_id);
	for (const head of due(read(), Date.now(), busy)) if (head.wish) withdraw(head);
	else attempt(head.client_id, head.recipient);
}
function startOutbox(refreshState) {
	refresh = refreshState;
	if (timer) return;
	window.addEventListener("storage", (e) => {
		if (e.key !== null && !isOurs(e.key)) return;
		events$1.dispatchEvent(new Event("change"));
		pump();
	});
	window.addEventListener("online", recover);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) recover();
	});
	timer = setInterval(pump, TICK_MS);
	sweep(new Set(read().map((i) => i.client_id)));
	recoverRecordings();
	pump();
}
function onSettled(listener) {
	events$1.addEventListener("settled", listener);
	return () => events$1.removeEventListener("settled", listener);
}
function onWords(listener) {
	const heard = (e) => listener(e.detail);
	events$1.addEventListener("words", heard);
	return () => events$1.removeEventListener("words", heard);
}
function onKept(listener) {
	const heard = (e) => listener(e.detail);
	events$1.addEventListener("kept", heard);
	return () => events$1.removeEventListener("kept", heard);
}
function useOutbox() {
	const [items, setItems] = d(read);
	h(() => {
		const update = () => setItems(read());
		events$1.addEventListener("change", update);
		update();
		return () => events$1.removeEventListener("change", update);
	}, []);
	return items;
}
var messagesIn = (items) => {
	const messages = items.filter((i) => !i.into);
	return [...messages.filter((i) => !i.recording), ...messages.filter((i) => i.recording)];
};
function outboxMessage(item, isHead) {
	return {
		id: `outbox-${item.client_id}`,
		outbox: {
			...item,
			isHead
		},
		pending: true,
		sender: "owner",
		recipient: item.recipient,
		content: item.recording ? item.text || "" : item.content,
		context: item.context ?? null,
		reply_to: item.reply_to ?? null,
		reply_preview: item.reply_preview ?? null,
		attachments: item.attachments || [],
		ts: item.ts,
		status: item.state === "failed" ? "failed" : "delivered",
		delivery_error: item.error || null
	};
}
var outboxEvents = events$1;
//#endregion
//#region web/src/dialogs.js
var queue$1 = Promise.resolve();
function openDialog(message, { confirmLabel, cancelLabel }) {
	const dialog = document.createElement("dialog");
	dialog.className = "page-dialog";
	dialog.setAttribute("role", "alertdialog");
	const text = document.createElement("p");
	text.className = "page-dialog-message";
	text.id = `page-dialog-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	text.textContent = message;
	dialog.setAttribute("aria-describedby", text.id);
	dialog.setAttribute("aria-label", cancelLabel ? "Confirm" : "Notice");
	const actions = document.createElement("div");
	actions.className = "page-dialog-actions";
	const button = (label, value, className) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = className;
		b.value = value;
		b.textContent = label;
		b.addEventListener("click", () => dialog.close(value));
		actions.append(b);
		return b;
	};
	if (cancelLabel) button(cancelLabel, "cancel", "mini");
	const ok = button(confirmLabel, "ok", "act");
	dialog.append(text, actions);
	const previous = document.activeElement;
	return new Promise((resolve) => {
		dialog.addEventListener("keydown", (e) => {
			if (e.key === "Escape" || e.key === "Enter") e.stopPropagation();
			if (e.key !== "Enter" || e.isComposing || e.target.value === "cancel") return;
			e.preventDefault();
			dialog.close("ok");
		});
		dialog.addEventListener("close", () => {
			const confirmed = dialog.returnValue === "ok";
			dialog.remove();
			if (previous?.isConnected) previous.focus();
			resolve(confirmed);
		});
		document.body.append(dialog);
		dialog.showModal();
		ok.focus();
	});
}
function enqueue$1(open) {
	const result = queue$1.then(open);
	queue$1 = result.catch(() => {});
	return result;
}
/** Ask a yes/no question in the page. Resolves true only when confirmed. */
function confirmDialog(message, { confirmLabel = "OK", cancelLabel = "cancel" } = {}) {
	return enqueue$1(() => openDialog(message, {
		confirmLabel,
		cancelLabel
	}));
}
/** Show a message in the page. Resolves when it is dismissed. */
function showNotice(message) {
	return enqueue$1(() => openDialog(message, {
		confirmLabel: "OK",
		cancelLabel: null
	})).then(() => {});
}
/**
* A modal page dialog for components. It opens as it mounts; `onClose` runs
* when it closes, by Esc, a button, or `dialogRef.current.close()`. While
* `locked` (a request is running), Esc does not close it. Esc, and Enter
* with `ownEnter`, stay inside, so page shortcuts (Esc leaves focus mode or
* closes the agents panel) do not also act on them. `closeOnBackdrop` closes
* it on a click outside its box. Focus goes back to the element that had it
* when the dialog goes away.
*/
function Dialog({ dialogRef, className = "", label = null, labelledBy = null, onClose, locked = false, ownEnter = false, closeOnBackdrop = false, children }) {
	const own = A(null);
	const ref = dialogRef || own;
	_(() => {
		const previous = document.activeElement;
		ref.current.showModal();
		return () => {
			if (previous?.isConnected) previous.focus();
		};
	}, []);
	return m$1`<dialog ref=${ref} class=${`page-dialog ${className}`} aria-label=${label} aria-labelledby=${labelledBy}
      onClose=${onClose} onCancel=${(e) => {
		if (locked) e.preventDefault();
	}}
      onKeyDown=${(e) => {
		if (e.key === "Escape" || ownEnter && e.key === "Enter") e.stopPropagation();
	}}
      onClick=${closeOnBackdrop ? (e) => {
		if (e.target === ref.current) ref.current.close();
	} : void 0}>
    ${children}
  </dialog>`;
}
//#endregion
//#region web/src/hub-clock.js
var RECENT_MS = 600 * 1e3;
var samples = [];
function noteHubClock(hubNow, sentAtMs) {
	if (typeof hubNow !== "number" || !Number.isFinite(hubNow)) return;
	const now = Date.now();
	samples = [...samples.filter((s) => now - s.at < RECENT_MS), {
		at: now,
		ahead: hubNow - sentAtMs / 1e3
	}].slice(-30);
}
function hubAheadAtMost() {
	if (!samples.length) return 0;
	const now = Date.now();
	const newest = samples[samples.length - 1];
	const recent = samples.filter((s) => s === newest || now - s.at < RECENT_MS);
	return Math.min(...recent.map((s) => s.ahead));
}
//#endregion
//#region web/src/math-speech.js
var MAX_WORDS = 12;
var WORDS = {
	times: "times",
	cdot: "times",
	approx: "is about",
	sim: "is about",
	equiv: "is equivalent to",
	propto: "is proportional to",
	le: "is at most",
	leq: "is at most",
	ge: "is at least",
	geq: "is at least",
	lt: "is less than",
	gt: "is more than",
	ll: "is much less than",
	gg: "is much more than",
	ne: "is not equal to",
	neq: "is not equal to",
	pm: "plus or minus",
	mid: "given",
	in: "in",
	to: "to",
	rightarrow: "to",
	infty: "infinity",
	partial: "partial",
	nabla: "nabla",
	sum: "the sum of",
	prod: "the product of",
	int: "the integral of",
	ell: "l",
	ldots: "and so on",
	dots: "and so on",
	log: "log",
	ln: "log",
	exp: "exp",
	max: "max",
	min: "min",
	sin: "sine",
	cos: "cosine",
	tan: "tangent",
	varepsilon: "epsilon",
	varphi: "phi",
	vartheta: "theta"
};
var GREEK = new Set("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega".split(" "));
var SIGNS = {
	"=": "equals",
	"<": "is less than",
	">": "is more than",
	"+": "plus",
	"-": "minus",
	"−": "minus",
	"*": "times"
};
var GROUP = "\\{([^{}]*)\\}";
var FONT = new RegExp(`\\\\(?:math(?:rm|bf|it|sf|tt|bb|cal|frak|scr)|text(?:rm|bf|it)?|operatorname|boldsymbol|bm|boxed)\\s*${GROUP}`, "g");
var FRAC = new RegExp(`\\\\[dt]?frac\\s*${GROUP}\\s*${GROUP}`, "g");
var SQRT = new RegExp(`\\\\sqrt\\s*${GROUP}`, "g");
var POWER = new RegExp(`\\^\\s*(?:${GROUP}|(\\\\[a-zA-Z]+|[\\w*]))`, "g");
var INDEX = new RegExp(`_\\s*(?:${GROUP}|(\\\\[a-zA-Z]+|\\w))`, "g");
var power = (all, group, one) => {
	const p = (group ?? one).trim();
	return p === "2" ? " squared " : p === "3" ? " cubed " : p === "*" ? " star " : ` to the ${p} `;
};
function speakMath(tex) {
	if (tex.length > 300 || /\\begin\b|\\\\|\\\||&/.test(tex)) return null;
	let text = tex.replace(/\\(?:left|right|displaystyle|limits|[bB]igg?[lr]?)(?![a-zA-Z])|\\[,;:! ]|\\q?quad\b|~/g, " ");
	for (let before = ""; before !== text;) {
		before = text;
		text = text.replace(FONT, " $1 ").replace(FRAC, " $1 over $2 ").replace(SQRT, " the square root of $1 ").replace(POWER, power).replace(INDEX, (all, group, one) => ` ${group ?? one} `);
	}
	let known = true;
	text = text.replace(/[{}]/g, " ").replace(/\\%/g, " percent ").replace(/\\([a-zA-Z]+)/g, (all, name) => {
		const word = WORDS[name] ?? (GREEK.has(name.toLowerCase()) ? name.toLowerCase() : null);
		if (!word) known = false;
		return ` ${word} `;
	}).replace(/[=<>+\-−*]/g, (sign) => ` ${SIGNS[sign]} `).replace(/\s+/g, " ").replace(/([(\[]) | (?=[)\],.])/g, "$1").trim();
	if (!known || /[\\^_|]/.test(text) || !text || text.split(" ").length > MAX_WORDS) return null;
	return text;
}
//#endregion
//#region web/src/speech-text.js
var URL_RE = /\b(?:https?|ftp):\/\/\S*[^\s.,;:!?)\]'"]/gi;
var EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu;
var BLOCK_ENDS = /* @__PURE__ */ new Set([
	"paragraph_close",
	"heading_close",
	"list_item_close",
	"blockquote_close"
]);
var NAMED_HASH_RE = /\b(commits?|head|sha|hash|revision|build|blob)(:?) +(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}\b/gi;
var BRACKET_HASH_RE = /\s*\((?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}\)/g;
var LEADING_HASH_RE = /\((?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}, */g;
var HASH_RE = /(?<![\w./-])(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}(?![\w/-]|\.\w)/g;
var UUID_RE = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;
var LONG_ID_RE = /\b(ids?|messages?|requests?|sessions?|jobs?)(:?) +#?\d{9,}(?![\w-]|[.,]\d| ?(?:[a-z]+s|[kmgt]i?b|h|min|%)\b)/gi;
var PATH_RE = /(?<![\w/:.~])(?:(?:~|\.{1,2})\/[^\s"'`,;:()[\]]+|\/[^\s"'`,;:()[\]/]+\/[^\s"'`,;:()[\]]*|[\w@.-]+(?:\/[\w@.-]+)*\/[\w@-][\w@.-]*\.[a-z]\w{0,4}\b)/g;
var LINE_RE = /(\.(?:py|js|ts|tsx|jsx|go|rs|c|h|cpp|sh|md|org|json|toml|ya?ml|css|html|sql|el|clj)):(\d+)(?:-\d+)?\b/g;
function pathName(path) {
	const end = /[.!?]+$/.exec(path)?.[0] || "";
	const name = (path.slice(0, path.length - end.length).split("/").filter((p) => p && !/^[~.]+$/.test(p)).at(-1) || "").replace(/^\./, "");
	return (/[a-z]{2}/i.test(name) && name.length <= 40 ? name : "a file") + end;
}
var UNITS = [
	[
		"Mbit/s|Mbps",
		"megabit per second",
		"megabits per second"
	],
	[
		"Gbit/s|Gbps",
		"gigabit per second",
		"gigabits per second"
	],
	[
		"MB/s",
		"megabyte per second",
		"megabytes per second"
	],
	[
		"GB/s",
		"gigabyte per second",
		"gigabytes per second"
	],
	[
		"ms",
		"millisecond",
		"milliseconds"
	],
	[
		"s",
		"second",
		"seconds"
	],
	[
		"min",
		"minute",
		"minutes"
	],
	[
		"h",
		"hour",
		"hours"
	],
	[
		"[kK]i?B",
		"kilobyte",
		"kilobytes"
	],
	[
		"Mi?B",
		"megabyte",
		"megabytes"
	],
	[
		"Gi?B",
		"gigabyte",
		"gigabytes"
	],
	[
		"Ti?B",
		"terabyte",
		"terabytes"
	],
	[
		"°F",
		"degree Fahrenheit",
		"degrees Fahrenheit"
	],
	[
		"°C",
		"degree Celsius",
		"degrees Celsius"
	],
	[
		"%",
		"percent",
		"percent"
	]
].map(([form, one, many]) => [
	new RegExp(`(?<![\\w.])(\\d[\\d,]*(?:\\.\\d+)?)([ -]?)(?:${form})(?![\\w/])`, "g"),
	one,
	many
]);
function speakUnits(text) {
	for (const [re, one, many] of UNITS) text = text.replace(re, (all, n, gap, at) => one === "second" && !gap && (/^\d{4}$/.test(n) || /\b(?:the|early|late|mid|his|her|their|my|your)[ -]['\u2019]?$/i.test(text.slice(0, at))) ? all : gap === "-" ? `${n} ${one}` : `${n} ${n === "1" ? one : many}`);
	return text;
}
function speakable(text) {
	return speakUnits(text.replace(UUID_RE, "an ID").replace(NAMED_HASH_RE, "$1$2").replace(BRACKET_HASH_RE, "").replace(LEADING_HASH_RE, "(").replace(HASH_RE, "a commit").replace(LONG_ID_RE, "$1").replace(/\bID:? an ID\b/gi, "ID").replace(PATH_RE, pathName).replace(LINE_RE, "$1 line $2").replace(/~(?=\d)/g, "about "));
}
var speakRefs = (text) => text.replace(/\b(PRs?|pull requests?|issues?|tasks?|messages?|comments?)\s+#(\d+)\b/gi, "$1 $2").replace(/(?<![\w/&#])#(\d{2,})\b(?!-)/g, "task $1").replace(/(?<![\w/&#])#(\d)\b(?!-)/g, "number $1");
function codeWords(code) {
	if (/^#\d+$/.test(code)) return code;
	return code.replace(/#/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
}
function inlineText(children) {
	let out = "";
	let link = null;
	for (const t of children || []) if (t.type === "link_open") link = {
		href: t.attrGet("href") || "",
		text: ""
	};
	else if (t.type === "link_close") {
		const label = link.text.trim();
		out += !label || label === link.href || /^\w+:\/\//.test(label) ? " link " : label;
		link = null;
	} else if (t.type === "softbreak" || t.type === "hardbreak") if (link) link.text += " ";
	else out += " ";
	else if (t.type === "text" || t.type === "code_inline") {
		const words = t.type === "text" ? t.content : codeWords(t.content);
		if (link) link.text += words;
		else out += words;
	} else if (t.type === "math") {
		const words = speakMath(t.content) ?? "a formula on screen";
		if (link) link.text += words;
		else out += words;
	}
	return out;
}
function closeSentence(parts) {
	const last = parts.length ? parts[parts.length - 1].trimEnd() : "";
	if (last && !/[.!?:;]$/.test(last)) parts[parts.length - 1] = `${last}.`;
}
var SPEECH_LIMIT = 2e4;
var LONG_TEXT = 1500;
var OPENING = {
	least: 400,
	most: 600,
	limit: 1200
};
function openingEnd(text) {
	const ends = [...text.slice(0, OPENING.limit + 1).matchAll(/[.?!](?= )/g)].map((m) => m.index + 1).filter((at) => at >= OPENING.least);
	return ends.filter((at) => at <= OPENING.most).at(-1) ?? ends[0] ?? Math.max(0, text.lastIndexOf(" ", OPENING.most));
}
function speechParts(text, size) {
	const parts = [];
	let rest = text.trim();
	const opening = rest.length > LONG_TEXT ? openingEnd(rest) : 0;
	if (opening && opening <= size) {
		parts.push(rest.slice(0, opening));
		rest = rest.slice(opening).trim();
	}
	while (rest.length > size) {
		const cut = rest.slice(0, size + 1);
		const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! ")) + 1;
		let at = end > 0 ? end : cut.lastIndexOf(" ");
		if (at <= 0) at = size > 1 && /[\uD800-\uDBFF]/.test(rest[size - 1]) ? size - 1 : size;
		parts.push(rest.slice(0, at).trim());
		rest = rest.slice(at).trim();
	}
	if (rest) parts.push(rest);
	return parts;
}
function speechText(markdown, limit = SPEECH_LIMIT) {
	const parts = [];
	let rows = -1;
	let codeBlocks = 0;
	const nameCode = () => {
		if (codeBlocks) parts.push(codeBlocks === 1 ? "There's a code block on screen." : `There are ${codeBlocks} code blocks on screen.`);
		codeBlocks = 0;
	};
	for (const t of parseMarkdown(markdown)) {
		if (t.type === "fence" || t.type === "code_block") {
			codeBlocks++;
			continue;
		}
		if (t.type === "math_block") {
			nameCode();
			parts.push(speakMath(t.content) ?? "There's a formula on screen");
			closeSentence(parts);
			continue;
		}
		if (t.type === "table_open") {
			nameCode();
			rows = 0;
			continue;
		}
		if (t.type === "table_close") {
			parts.push(`There's a table on screen with ${rows} ${rows === 1 ? "row" : "rows"}.`);
			rows = -1;
			continue;
		}
		if (rows >= 0) {
			if (t.type === "tr_open") rows++;
			else if (t.type === "thead_close") rows = 0;
			continue;
		}
		if (t.type === "inline") {
			nameCode();
			parts.push(inlineText(t.children));
		} else if (BLOCK_ENDS.has(t.type)) closeSentence(parts);
	}
	nameCode();
	let text = speakable(speakRefs(parts.join(" ").replace(URL_RE, "link"))).replace(EMOJI_RE, "").replace(/[*_~`#>|]+/g, " ").replace(/\s+([.,!?;:])/g, "$1").replace(/\.{2,}/g, ".").replace(/\s+/g, " ").trim();
	if (text.length > limit) {
		const cut = text.slice(0, limit - 40);
		const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
		text = `${end > limit / 2 ? cut.slice(0, end + 1) : cut} The rest is cut short.`;
	}
	return text;
}
//#endregion
//#region web/src/voice.js
var STATUS_TTL_MS = 6e4;
var CACHE_LIMIT = 16;
var STOP_MS = 3e4;
var VOICE_KEY = "agent-swarm:voice";
var autoReadKey = (recipient) => `agent-swarm:auto-read:${recipient}`;
var statusPromise = null;
var statusAt = 0;
var lastStatus = null;
function loadStatus() {
	if (!statusPromise || Date.now() - statusAt > STATUS_TTL_MS) {
		statusAt = Date.now();
		statusPromise = fetch("/voice").then((r) => r.ok ? r.json() : null).catch(() => null).then((s) => {
			lastStatus = s;
			return s;
		});
	}
	return statusPromise;
}
function useVoiceStatus() {
	const [status, setStatus] = d(lastStatus);
	h(() => {
		let live = true;
		loadStatus().then((s) => {
			if (live) setStatus(s);
		});
		return () => {
			live = false;
		};
	}, []);
	return status;
}
var browserVoice = () => typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
var canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
function chosenVoice(status) {
	const saved = readStored(VOICE_KEY);
	return status?.voices?.includes(saved) ? saved : status?.default_voice || "eve";
}
var audio = null;
var player = () => audio ??= new Audio();
var state = {
	id: null,
	phase: "idle",
	error: "",
	owner: null,
	brief: false
};
var changes$1 = new EventTarget();
var queue = [];
var generation = 0;
var inflight = null;
var cache = /* @__PURE__ */ new Map();
function setState(next) {
	state = {
		...state,
		...next
	};
	changes$1.dispatchEvent(new Event("change"));
}
var speechState = () => state;
function onSpeech(listener) {
	changes$1.addEventListener("change", listener);
	return () => changes$1.removeEventListener("change", listener);
}
function useSpeech() {
	const [s, setS] = d(state);
	h(() => {
		const on = () => setS(state);
		changes$1.addEventListener("change", on);
		return () => changes$1.removeEventListener("change", on);
	}, []);
	return s;
}
function remember(key, url) {
	const old = cache.get(key);
	cache.delete(key);
	if (old && old !== url) URL.revokeObjectURL(old);
	cache.set(key, url);
	while (cache.size > CACHE_LIMIT) {
		const [oldest, oldUrl] = cache.entries().next().value;
		cache.delete(oldest);
		URL.revokeObjectURL(oldUrl);
	}
}
var Superseded = class extends Error {};
var SUMMARY_WAIT_MS = 4e3;
async function summaryOf(content, signal) {
	const controller = new AbortController();
	const stop = () => controller.abort();
	signal.addEventListener("abort", stop);
	const timer = setTimeout(stop, SUMMARY_WAIT_MS);
	try {
		const response = await fetch("/voice/summary", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ text: content }),
			signal: controller.signal
		});
		const body = response.ok ? await response.json() : null;
		return typeof body?.summary === "string" ? body.summary.trim() : "";
	} catch {
		return "";
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", stop);
	}
}
async function audioUrl(text, voice, signal, current) {
	const key = `${voice}\n${text}`;
	const hit = cache.get(key);
	if (hit) {
		cache.delete(key);
		cache.set(key, hit);
		return hit;
	}
	let response;
	try {
		response = await fetch("/voice/speak", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				text,
				voice
			}),
			signal
		});
	} catch {
		if (!current()) throw new Superseded();
		throw new Error("the hub did not answer");
	}
	if (!current()) throw new Superseded();
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		throw new Error(errorText(body) || `HTTP ${response.status}`);
	}
	let blob;
	try {
		blob = await response.blob();
	} catch {
		blob = null;
	}
	if (!current()) throw new Superseded();
	if (!blob) throw new Error("the audio did not arrive");
	const already = cache.get(key);
	if (already) return already;
	const url = URL.createObjectURL(blob);
	remember(key, url);
	return url;
}
function halt$1() {
	generation++;
	inflight?.abort();
	inflight = null;
	detach();
	audio?.pause();
	if (browserVoice() && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
}
function advance(mine) {
	if (mine !== generation) return;
	setState({
		id: null,
		phase: "idle",
		owner: null
	});
	const next = queue.shift();
	if (next) play(next);
}
function play(item) {
	halt$1();
	const mine = generation;
	setState({
		id: item.id,
		phase: "loading",
		owner: item.owner,
		brief: false
	});
	run(item, mine);
}
async function run({ content, brief }, mine) {
	const controller = new AbortController();
	const current = () => mine === generation && !controller.signal.aborted;
	inflight = controller;
	const status = await loadStatus();
	if (!current()) return;
	const summary = brief ? await summaryOf(content, controller.signal) : "";
	if (!current()) return;
	if (summary) setState({ brief: true });
	const parts = status?.tts || browserVoice() ? speechParts(speechText(summary || content), status?.max_text || 5e3) : [];
	const voice = chosenVoice(status);
	let at = 0;
	const loads = [];
	const load = (n) => {
		if (n >= parts.length || loads[n]) return loads[n];
		loads[n] = audioUrl(parts[n], voice, controller.signal, current);
		loads[n].catch(() => {});
		return loads[n];
	};
	try {
		for (; at < parts.length; at++) {
			if (!status?.tts) {
				await sayPart(parts[at], current);
				continue;
			}
			const url = await load(at);
			if (!current()) return;
			const following = at + 1;
			await playPart(url, current, () => load(following), at === 0);
			if (!current()) return;
		}
	} catch (error) {
		if (!current()) return;
		controller.abort();
		setState({ error: at ? `Reading stopped early, after part ${at} of ${parts.length}: ${error.message}` : `Could not read it aloud: ${error.message}` });
	}
	if (mine !== generation) return;
	inflight = null;
	advance(mine);
}
var NEXT_PART_LEAD_S = 40;
var startPart = null;
function detach() {
	startPart = null;
	if (audio) audio.onended = audio.onerror = audio.ontimeupdate = null;
}
function playPart(url, current, nearEnd, atOnce) {
	return new Promise((resolve, reject) => {
		detach();
		const el = player();
		const over = (settle) => () => {
			if (current()) {
				detach();
				settle();
			}
		};
		const fail = over(() => reject(/* @__PURE__ */ new Error("the audio did not play")));
		el.onended = over(resolve);
		el.onerror = fail;
		el.src = url;
		const start = () => el.play().then(() => {
			if (startPart !== start) return;
			setState({ phase: "playing" });
			if (atOnce) nearEnd();
			else el.ontimeupdate = () => {
				if (el.duration - el.currentTime < NEXT_PART_LEAD_S) nearEnd();
			};
		}, (error) => {
			if (startPart !== start) return;
			if (error?.name === "NotAllowedError") setState({ phase: "blocked" });
			else fail();
		});
		startPart = start;
		start();
	});
}
function sayPart(text, current) {
	return new Promise((resolve, reject) => {
		const utterance = new SpeechSynthesisUtterance(text);
		utterance.onend = () => {
			if (current()) resolve();
		};
		utterance.onerror = () => {
			if (current()) reject(/* @__PURE__ */ new Error("the browser's voice stopped"));
		};
		speechSynthesis.speak(utterance);
		setState({ phase: "playing" });
	});
}
function stopSpeaking() {
	queue = [];
	halt$1();
	setState({
		id: null,
		phase: "idle",
		owner: null
	});
}
function stopConversation(owner) {
	queue = queue.filter((item) => item.owner !== owner);
	if (state.owner === owner && state.phase !== "idle") {
		halt$1();
		setState({
			id: null,
			phase: "idle",
			owner: null
		});
		const next = queue.shift();
		if (next) play(next);
	}
}
function resumeBlocked() {
	if (state.phase === "blocked") startPart?.();
}
function speakNow(id, content, owner, brief = false) {
	if (state.phase === "playing") queue = [];
	else stopSpeaking();
	unlockAudio();
	setState({ error: "" });
	play({
		id,
		content,
		owner,
		brief
	});
}
function enqueue(id, content, owner, brief = false) {
	if (state.phase === "idle" && !queue.length) play({
		id,
		content,
		owner,
		brief
	});
	else queue.push({
		id,
		content,
		owner,
		brief
	});
}
function speakInFull(id, content, owner) {
	setState({ error: "" });
	play({
		id,
		content,
		owner
	});
}
var silence = null;
function silentWav() {
	if (silence) return silence;
	const samples = 800;
	const buffer = /* @__PURE__ */ new ArrayBuffer(844);
	const view = new DataView(buffer);
	const ascii = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
	ascii(0, "RIFF");
	view.setUint32(4, 836, true);
	ascii(8, "WAVE");
	ascii(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, 8e3, true);
	view.setUint32(28, 8e3, true);
	view.setUint16(32, 1, true);
	view.setUint16(34, 8, true);
	ascii(36, "data");
	view.setUint32(40, samples, true);
	new Uint8Array(buffer, 44).fill(128);
	silence = URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
	return silence;
}
function unlockAudio() {
	if (state.phase !== "idle") return;
	const el = player();
	detach();
	el.src = silentWav();
	el.play().catch(() => {});
	if (browserVoice()) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}
function SpeakButton({ m, status, owner }) {
	const speech = useSpeech();
	if (!status || !m.content || !status.tts && !browserVoice()) return null;
	const phase = speech.id === m.id ? speech.phase : "idle";
	const label = {
		idle: "listen",
		loading: "loading…",
		playing: "stop",
		blocked: "tap to play"
	}[phase];
	const click = () => phase === "loading" || phase === "playing" ? stopSpeaking() : phase === "blocked" ? resumeBlocked() : speakNow(m.id, m.content, owner);
	return m$1` <button type="button" class=${`msg-speak ${phase}`} aria-pressed=${phase === "playing"}
    aria-label=${phase === "playing" ? `Stop reading message ${m.id}` : `Read message ${m.id} aloud`}
    title=${phase === "playing" ? "Stop reading" : "Read aloud"} onClick=${click}>
    <span aria-hidden="true">${phase === "playing" ? "■" : "🔊"}</span><span class="msg-speak-label"> ${label}</span></button>`;
}
function SpeechError() {
	const speech = useSpeech();
	return speech.error && m$1`<div class="speech-error" role="status">${speech.error}
    <button type="button" class="mini" onClick=${() => setState({ error: "" })}>dismiss</button></div>`;
}
function useAutoRead(recipient, msgs, status, owner, suspended = false) {
	const [on, setOn] = d(() => !!recipient && readStored(autoReadKey(recipient)) === "1");
	const seen = A(null);
	h(() => {
		setOn(!!recipient && readStored(autoReadKey(recipient)) === "1");
		seen.current = null;
	}, [recipient]);
	const available = !!status && (status.tts || browserVoice());
	const low = useLowBandwidth();
	const active = on && !low && !suspended;
	const resumedAt = A(null);
	const wasLow = A(low);
	h(() => {
		if (low && !suspended) stopConversation(owner);
		else if (wasLow.current) resumedAt.current = Date.now() / 1e3;
		wasLow.current = low;
	}, [low]);
	h(() => {
		const ids = msgs.filter((m) => typeof m.id === "number").map((m) => m.id);
		const newest = ids.length ? Math.max(...ids) : 0;
		if (!active || !available || seen.current === null) {
			seen.current = Math.max(seen.current ?? 0, newest);
			return;
		}
		const cutoff = resumedAt.current === null ? null : resumedAt.current + hubAheadAtMost();
		const fresh = msgs.filter((m) => typeof m.id === "number" && m.id > seen.current && m.sender !== "owner" && m.content && !(cutoff !== null && m.ts < cutoff));
		seen.current = Math.max(seen.current, newest);
		fresh.sort((x, y) => x.id - y.id).forEach((m) => enqueue(m.id, m.content, owner));
	}, [
		msgs,
		active,
		available
	]);
	h(() => () => stopConversation(owner), [owner]);
	const toggle = () => {
		const next = !on;
		if (next) unlockAudio();
		else stopConversation(owner);
		writeStored(autoReadKey(recipient), next ? "1" : null);
		setOn(next);
	};
	return {
		on,
		paused: on && low,
		toggle,
		available: available && !!recipient
	};
}
function AutoReadToggle({ auto }) {
	if (!auto.available) return null;
	const title = auto.paused ? "Low-bandwidth mode pauses auto-read. Tap to turn auto-read off." : auto.on ? "Stop reading new messages aloud" : "Read new messages aloud";
	return m$1`<button type="button" class=${`thread-focus auto-read ${auto.on ? "on" : ""} ${auto.paused ? "paused" : ""}`} aria-pressed=${auto.on}
    aria-label="Read new messages aloud" title=${title}
    onClick=${auto.toggle}><span aria-hidden="true">${auto.paused ? "⏸" : auto.on ? "🔊" : "🔈"}</span><span class="focus-label"> auto-read${auto.paused ? " paused" : ""}</span></button>`;
}
function VoicePicker({ status }) {
	const [, changed] = d(0);
	if (!status?.tts || !status.voices?.length) return null;
	return m$1`<label class="voice-pick">voice
    <select value=${chosenVoice(status)} aria-label="Voice for reading messages aloud"
      onChange=${(e) => {
		writeStored(VOICE_KEY, e.target.value);
		changed((n) => n + 1);
	}}>
      ${status.voices.map((v) => m$1`<option key=${v} value=${v}>${v}</option>`)}
    </select></label>`;
}
function recordingStats(stream) {
	const stats = {
		began: 0,
		ms: 0,
		chunks: 0,
		muted: 0
	};
	stream.getTracks().forEach((t) => t.addEventListener?.("mute", () => {
		stats.muted++;
	}));
	return stats;
}
function labelled(blob, stats) {
	blob.recording = {
		ms: stats.ms,
		chunks: stats.chunks,
		muted: stats.muted
	};
	return blob;
}
function pickMime() {
	for (const type of [
		"audio/webm;codecs=opus",
		"audio/mp4",
		"audio/webm",
		"audio/ogg;codecs=opus"
	]) if (MediaRecorder.isTypeSupported?.(type)) return type;
	return "";
}
var openMics = /* @__PURE__ */ new Set();
function useWordsAtCursor(field, setText) {
	const cursor = A(null);
	const caret = A(null);
	_(() => {
		if (caret.current === null) return;
		field.current?.setSelectionRange(caret.current, caret.current);
		caret.current = null;
	});
	const insert = (words) => {
		const focused = document.activeElement === field.current;
		if (focused) cursor.current = field.current.selectionEnd;
		setText((t) => {
			const next = insertWords(t, cursor.current, words);
			cursor.current = next.cursor;
			if (focused) caret.current = next.cursor;
			return next.text;
		});
	};
	const at = () => document.activeElement === field.current ? field.current.selectionEnd : cursor.current;
	return {
		cursor,
		insert,
		at
	};
}
var HOLD_MIN_MS = 300;
function dropRepeats() {
	const done = () => {
		removeEventListener("keydown", down, true);
		removeEventListener("keyup", up, true);
	};
	const down = (e) => {
		if (e.code !== "KeyD") return;
		if (e.repeat) e.preventDefault();
		else done();
	};
	const up = (e) => {
		if (e.code === "KeyD") done();
	};
	addEventListener("keydown", down, true);
	addEventListener("keyup", up, true);
}
function useHoldToRecord(enabled, mic) {
	_(() => {
		if (!enabled) return;
		let held = null;
		const letGo = () => {
			if (!held) return;
			const { recording, at } = held;
			held = null;
			if (performance.now() - at < HOLD_MIN_MS) mic.current.cancel(recording);
			else mic.current.stop(recording);
		};
		const down = (e) => {
			if (e.code !== "KeyD" || !platformModifier(e) || !e.shiftKey || e.altKey || e.isComposing || !mic.current.meant()) return;
			e.preventDefault();
			if (e.repeat || held || !mic.current.ready()) return;
			dropRepeats();
			held = {
				at: performance.now(),
				recording: mic.current.start()
			};
		};
		const up = (e) => {
			if (e.code === "KeyD" || [
				"Shift",
				"Meta",
				"Control"
			].includes(e.key)) letGo();
		};
		const hide = () => {
			if (document.hidden) letGo();
		};
		addEventListener("keydown", down, true);
		addEventListener("keyup", up, true);
		addEventListener("blur", letGo);
		document.addEventListener("visibilitychange", hide);
		return () => {
			removeEventListener("keydown", down, true);
			removeEventListener("keyup", up, true);
			removeEventListener("blur", letGo);
			document.removeEventListener("visibilitychange", hide);
		};
	}, [enabled]);
}
function MicButton({ status, into, onError, disabled, onPhase, handle, what = "a message", hold = false }) {
	const mine = A(null);
	if (mine.current === null) mine.current = underWay(into)?.client_id ?? "";
	const [phase, showPhase] = d(mine.current ? "transcribing" : "idle");
	const now = A(phase);
	const setPhase = (next) => {
		now.current = next;
		showPhase(next);
	};
	const [seconds, setSeconds] = d(0);
	const rec = A(null);
	const claim = A(null);
	const attempt = A(0);
	const mounted = A(true);
	const sendAfter = A(false);
	const button = A(null);
	const holdMic = A(null);
	const tell = A(onError);
	tell.current = onError;
	useHoldToRecord(hold && !!status, holdMic);
	h(() => {
		onPhase?.(phase);
	}, [phase]);
	const closeMic = (r) => {
		clearInterval(r.timer);
		r.stream.getTracks().forEach((t) => t.stop());
		openMics.delete(r.claim);
		if (rec.current === r) rec.current = null;
	};
	const end = (r, message = null) => {
		r.ended = true;
		r.stats.ms = Math.round(performance.now() - r.stats.began);
		mine.current = record$1(message ?? { into }, new Promise((resolve) => {
			r.resolve = resolve;
		}), r.stored.id).client_id;
		if (message) mine.current = "";
		let quick = false;
		try {
			if (r.recorder.state !== "inactive") r.recorder.stop();
			else quick = true;
		} catch {
			quick = true;
		}
		setTimeout(() => deliver(r), quick ? 1e3 : STOP_MS);
		closeMic(r);
		if (mounted.current) setPhase(message ? "idle" : "transcribing");
	};
	const deliver = (r) => {
		if (!r.resolve || r.delivered) return;
		r.delivered = true;
		const blob = labelled(new Blob(r.chunks, { type: (r.recorder.mimeType || r.type || "audio/webm").split(";")[0] }), r.stats);
		r.resolve(blob.size ? { blob } : { error: "Nothing was recorded." });
	};
	const discard = () => {
		attempt.current++;
		openMics.delete(claim.current);
		const r = rec.current;
		if (!r) return;
		r.cancelled = true;
		r.stored?.drop();
		try {
			if (r.recorder.state !== "inactive") r.recorder.stop();
		} catch {}
		closeMic(r);
	};
	h(() => {
		const watch = () => {
			if (now.current !== "transcribing") return;
			const item = find(mine.current);
			if (item && item.into === into && item.words === void 0 && item.state !== "failed") return;
			setPhase("idle");
			if (item?.state !== "failed" || item.into !== into) return;
			sendAfter.current = false;
			const why = recordingNote(item);
			if (item.kind === "lost") withdraw(item);
			tell.current(`${why[0].toUpperCase()}${why.slice(1)}`, item.kind !== "lost");
		};
		outboxEvents.addEventListener("change", watch);
		watch();
		return () => outboxEvents.removeEventListener("change", watch);
	}, [into]);
	h(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			onPhase?.("idle");
			if (handle) handle.current = null;
			if (rec.current && now.current === "recording") end(rec.current);
			discard();
		};
	}, []);
	if (!status) return null;
	const usable = status.stt && canRecord();
	const why = !status.stt ? "Speech to text is not running on the hub" : !canRecord() ? "This browser cannot record here (it needs HTTPS)" : "";
	const fail = (message) => {
		sendAfter.current = false;
		if (mounted.current) {
			setPhase("idle");
			onError(message);
		}
	};
	const stop = () => {
		if (rec.current && !rec.current.ended) end(rec.current);
	};
	const start = async () => {
		if (openMics.size) {
			onError("Another recording is running on this page. Stop it first.");
			return;
		}
		const turn = ++attempt.current;
		const held = claim.current = {};
		openMics.add(held);
		sendAfter.current = false;
		setPhase("starting");
		let stream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (error) {
			openMics.delete(held);
			if (turn === attempt.current) fail(error?.name === "NotAllowedError" ? "Microphone permission was denied." : "Could not open the microphone.");
			return;
		}
		if (!mounted.current || turn !== attempt.current) {
			stream.getTracks().forEach((t) => t.stop());
			return;
		}
		const r = {
			recorder: null,
			stream,
			claim: held,
			timer: null,
			cancelled: false,
			ended: false,
			chunks: [],
			type: pickMime(),
			stats: recordingStats(stream)
		};
		try {
			r.recorder = new MediaRecorder(stream, r.type ? { mimeType: r.type } : void 0);
			r.recorder.ondataavailable = (e) => {
				if (e.data?.size) {
					r.chunks.push(e.data);
					r.stats.chunks++;
					if (!r.ended && !r.cancelled) r.stored?.piece(e.data);
				}
			};
			r.recorder.onerror = () => {
				if (r.cancelled) return;
				if (!r.ended) {
					end(r);
					tell.current("The recording stopped early. What was recorded is kept.");
				}
				setTimeout(() => deliver(r), 1e3);
			};
			r.recorder.onstop = () => {
				if (r.cancelled) return;
				if (!r.ended) end(r);
				deliver(r);
			};
			rec.current = r;
			r.recorder.start(1e3);
			r.stored = startRecording(into);
			r.stats.began = performance.now();
		} catch {
			closeMic(r);
			fail("Could not start recording.");
			return;
		}
		const began = Date.now();
		setSeconds(0);
		setPhase("recording");
		r.timer = setInterval(() => {
			const s = Math.floor((Date.now() - began) / 1e3);
			setSeconds(s);
			if (s >= 120) stop();
		}, 250);
	};
	if (handle) handle.current = {
		send(message) {
			if (now.current === "recording") {
				end(rec.current, message);
				return true;
			}
			return now.current === "transcribing" && sendRecording(mine.current, message);
		},
		finish() {
			if (now.current !== "recording" && now.current !== "transcribing") return false;
			sendAfter.current = true;
			if (now.current === "recording") stop();
			return true;
		},
		takeSend(id) {
			const send = sendAfter.current && id === mine.current;
			if (send) sendAfter.current = false;
			return send;
		},
		discard() {
			if (now.current === "transcribing") {
				const item = find(mine.current);
				if (item) withdraw(item);
				return;
			}
			discard();
			setPhase("idle");
		},
		phase: () => now.current
	};
	const holding = (recording) => recording === attempt.current && (now.current === "starting" || now.current === "recording");
	const cancelHold = (recording) => {
		if (holding(recording)) {
			discard();
			setPhase("idle");
		}
	};
	holdMic.current = {
		meant: () => typeof hold !== "function" || hold(),
		ready() {
			if (now.current !== "idle" || !button.current || button.current.disabled) return false;
			const dialogs = [...document.querySelectorAll("dialog[open]")];
			if (dialogs.length) return dialogs.every((d) => d.contains(button.current));
			const focused = document.querySelector(".thread.focused");
			return (!focused || focused.contains(button.current)) && !document.documentElement.classList.contains("terminal-full");
		},
		start() {
			start();
			return attempt.current;
		},
		stop(recording) {
			if (!holding(recording)) return;
			if (now.current === "recording") {
				stop();
				return;
			}
			cancelHold(recording);
			onError("The microphone was not open yet, so nothing was recorded.");
		},
		cancel: cancelHold
	};
	const click = () => now.current === "recording" ? stop() : now.current === "idle" ? start() : null;
	const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
	return m$1`<button ref=${button} type="button" class=${`mic ${phase}`} disabled=${disabled || !usable || phase === "starting" || phase === "transcribing"}
    aria-pressed=${phase === "recording"}
    aria-label=${phase === "recording" ? "Stop dictation" : `Dictate ${what}`}
    title=${why || (phase === "recording" ? "Stop and transcribe" : `Dictate (tap again to stop${hold ? `, or hold ${shortcut("dictate")}` : ""})`)}
    aria-keyshortcuts=${hold ? ariaKeys("dictate") : null} onClick=${click}>
    ${phase === "recording" ? m$1`<span class="rec-dot" aria-hidden="true"></span>${clock}` : phase === "transcribing" ? "…" : m$1`<span aria-hidden="true">🎤</span>`}</button>`;
}
async function openRecording(onFail = () => {}, signal = null, onPiece = () => {}) {
	const claim = {};
	openMics.add(claim);
	signal?.addEventListener("abort", () => {
		if (!stream) openMics.delete(claim);
	}, { once: true });
	let stream;
	try {
		stream = await navigator.mediaDevices.getUserMedia({ audio: true });
	} catch (error) {
		openMics.delete(claim);
		throw new Error(error?.name === "NotAllowedError" ? "Microphone permission was denied." : "Could not open the microphone.");
	}
	if (signal?.aborted) {
		stream.getTracks().forEach((t) => t.stop());
		throw new Error("The recording was called off.");
	}
	let released = false;
	const release = () => {
		if (!released) {
			released = true;
			openMics.delete(claim);
			stream.getTracks().forEach((t) => t.stop());
		}
	};
	const chunks = [];
	const stats = recordingStats(stream);
	let phase = "recording";
	let settle = null;
	let stopped = null;
	const end = (blob) => {
		phase = "done";
		release();
		settle?.(blob);
	};
	const type = pickMime();
	const sound = () => labelled(new Blob(chunks, { type: (recorder?.mimeType || type || "audio/webm").split(";")[0] }), stats);
	let broke = "";
	const lost = () => {
		if (phase === "done") return;
		const blob = sound();
		const asked = !!settle;
		end(blob.size ? blob : null);
		if (!asked) onFail(broke, blob.size ? blob : null);
	};
	const breakOff = (message) => {
		if (broke || phase === "done") return;
		broke = message;
		if (phase === "recording") stats.ms = Math.round(performance.now() - stats.began);
		release();
		setTimeout(lost, 1e3);
	};
	let recorder;
	try {
		recorder = new MediaRecorder(stream, type ? { mimeType: type } : void 0);
		recorder.ondataavailable = (e) => {
			if (phase !== "done" && e.data?.size) {
				chunks.push(e.data);
				stats.chunks++;
				if (phase === "recording") onPiece(e.data);
			}
		};
		recorder.onerror = () => {
			breakOff("Recording failed. Nothing was sent.");
		};
		recorder.onstop = () => {
			if (phase === "done") return;
			if (phase === "recording") {
				breakOff("Recording stopped unexpectedly. Nothing was sent.");
				lost();
				return;
			}
			const blob = sound();
			end(blob.size ? blob : null);
		};
		recorder.start(1e3);
		stats.began = performance.now();
	} catch {
		release();
		throw new Error("Could not start recording.");
	}
	return {
		stop() {
			if (stopped) return stopped;
			if (phase === "done") return stopped = Promise.resolve(null);
			phase = "stopping";
			stats.ms = Math.round(performance.now() - stats.began);
			stopped = new Promise((resolve) => {
				settle = resolve;
			});
			try {
				if (recorder.state !== "inactive") recorder.stop();
				else recorder.onstop();
			} catch {
				lost();
			}
			release();
			setTimeout(lost, STOP_MS);
			return stopped;
		},
		cancel() {
			if (phase === "done") return;
			chunks.length = 0;
			end(null);
			try {
				if (recorder.state !== "inactive") recorder.stop();
			} catch {}
		}
	};
}
//#endregion
//#region web/src/recording-controls.js
var recordingLength = ({ ms }) => {
	const s = Math.max(1, Math.round((ms || 0) / 1e3));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
function recordingLabel(item) {
	if (!item.recording.ready && item.state !== "failed") return "saving the recording…";
	if (item.state !== "failed") return item.into ? "transcribing…" : "transcribing, then sending…";
	const note = `${recordingNote(item)}${item.into ? "" : item.kind === "transient" ? "" : ". Not sent"}`;
	if (item.kind === "transient") return `${note} (retrying by itself)`;
	if (item.kind === "lost") return note;
	return `${note}. Kept on this device until ${new Date(item.ts * 1e3 + KEEP_RECORDING_MS).toLocaleDateString([], {
		month: "short",
		day: "numeric"
	})}`;
}
function RecordingButtons({ item }) {
	const audio = A(null);
	const [playing, setPlaying] = d(false);
	const [note, setNote] = d("");
	const stop = () => {
		const playedNow = audio.current;
		audio.current = null;
		if (playedNow) {
			playedNow.pause();
			URL.revokeObjectURL(playedNow.src);
		}
		setPlaying(false);
	};
	h(() => stop, []);
	const play = async () => {
		if (audio.current) return stop();
		setNote("");
		try {
			const sound = await readSound(item.client_id);
			if (!sound) throw new Error();
			stopSpeaking();
			const next = audio.current = new Audio();
			next.src = URL.createObjectURL(new Blob([sound.data], { type: sound.type }));
			next.onended = stop;
			setPlaying(true);
			await next.play();
		} catch {
			stop();
			setNote("could not play it");
		}
	};
	return m$1`${item.recording.ready && item.kind !== "lost" && m$1`<button type="button" class="mini" onClick=${play}>${playing ? "stop" : "play"}</button>`}
    ${item.state === "failed" && item.kind !== "lost" && m$1`<button type="button" class="mini" onClick=${() => retry(item.client_id)}>try again</button>`}
    ${note && m$1`<span class="ctx" role="status">${note}</span>`}`;
}
function Recordings({ into, sending = false }) {
	const items = useOutbox().filter((i) => i.recording && into.includes(i.into) && (i.words === void 0 ? i.state === "failed" || i.attempts : sending && !i.placed));
	const remove = async (item) => {
		if (await confirmDialog("Delete this recording? Its words are not in the text.", { confirmLabel: "delete" }) && find(item.client_id)?.into) withdraw(item);
	};
	return items.map((item) => m$1`<div key=${item.client_id} class="kept-recording" role="status">
    <span>🎤 ${recordingLength(item.recording)} · ${item.words === void 0 ? recordingLabel(item) : "transcribed, waits until this is sent"}</span>
    ${item.words === void 0 && m$1`<span class="kept-recording-actions"><${RecordingButtons} item=${item} />
      <button type="button" class="mini" onClick=${() => remove(item)}>delete</button></span>`}
  </div>`);
}
//#endregion
//#region web/src/chat-message.js
function outboxLabel(item) {
	if (item.recording) return recordingLabel(item);
	if (item.wish === "discard") return item.error ? `not discarded yet: ${item.error} (asking again by itself)` : "discarding…";
	if (item.wish === "edit") return item.error ? `not taken back yet: ${item.error}. It is not sent meanwhile` : "taking it back…";
	if (item.state === "sending") return "sending…";
	if (item.state === "queued") return item.isHead ? "queued" : "queued behind an earlier message";
	const when = item.kind === "transient" ? " (retrying by itself)" : item.kind === "offline" ? " (retrying when the agent is back)" : "";
	return `failed: ${item.error || "not delivered"}${when}`;
}
var isWaiting = (m) => !m.outbox && (m.status === "held" || m.status === "pending");
function waitingLabel(m) {
	if (m.cancel_wanted) return "cancelling: the hub is typing it now";
	const reason = m.held_reason || m.delivery_error;
	if (m.status === "pending" && (!reason || reason === FIRST_IN_QUEUE)) return "delivering…";
	return reason || "held";
}
var FIRST_IN_QUEUE = "held: not typed yet";
function ChatMessage({ m, now, messages, right, pinned, fresh, words = [], mentions, historyId, onContextMenu, children }) {
	const markup = m.content && highlightSearch(renderMarkdown(shellNewlines(m.content)), words);
	return m$1`<div data-message-id=${historyId} tabindex=${historyId === void 0 ? null : "-1"}
      onAnimationEnd=${(e) => e.currentTarget.classList.remove("reply-highlight")}
      onContextMenu=${onContextMenu} class=${[
		"msg",
		right ? "right" : "",
		fresh ? "fresh" : "",
		m.status === "failed" ? "failed" : m.status === "unknown" ? "unknown" : isWaiting(m) ? "held" : m.status === "cancelled" ? "cancelled" : "",
		m.sender === "owner" ? "from-owner" : "",
		m.pending ? "pending" : ""
	].join(" ")}>
    <div class="bubble">
      <${ReplyPreview} message=${m} messages=${messages} />
      ${m.outbox?.recording && m$1`<div class="voice-note">🎤 voice message${m.outbox.recording.ms ? ` · ${recordingLength(m.outbox.recording)}` : ""}</div>`}
      ${m.content && m$1`<div class="md" dangerouslySetInnerHTML=${{ __html: highlightBoardMentions(markup, mentions) }} />`}
      ${m.attachments?.length > 0 && m$1`<div class=${`msg-images ${m.content ? "" : "only"}`}>
        ${m.attachments.map((name) => m$1`<${AttachmentLink} key=${name} name=${name} />`)}
      </div>`}
    </div>
    <div class="tag">${pinned && m$1`<span class="pin-mark" role="img" aria-label="pinned" title="Pinned">📌</span> `}
      ${!!m.notify && m$1`<span class="notification-mark" role="img" aria-label="notification" title="Agent notification">🔔</span> `}
      ${disp(m.sender)}${m.context && m$1` · <span class="ctx">${contextLabel(m.context)}</span>`} · ${m.outbox ? m$1`<span class=${`outbox-state ${m.outbox.state}`} role="status">${outboxLabel(m.outbox)}</span>` : m.pending ? "sending…" : rel(m.ts, now)}
      ${m.status === "failed" && !m.outbox && m$1` · <span class="ctx">undelivered${m.delivery_error ? `: ${m.delivery_error}` : ""}</span>`}
      ${m.status === "unknown" && m$1` · <span class="ctx">outcome unknown${m.delivery_error ? `: ${m.delivery_error}` : ""}</span>`}
      ${isWaiting(m) && m$1` · <span class="ctx" role="status">${waitingLabel(m)}</span>`}
      ${!!m.cancel_wanted && ["delivered", "unknown"].includes(m.status) && m$1` · <span class="ctx">too late to cancel</span>`}
      ${m.status === "cancelled" && m$1` · <span class="ctx">cancelled, not delivered</span>`}
      ${children}
    </div>
  </div>`;
}
//#endregion
//#region web/src/pins.js
async function setPinned(id, pinned, refresh) {
	if (!(await api(`/api/messages/${id}/pin`, { json: { pinned } })).ok) {
		showNotice(pinned ? "Could not pin the message. Try again." : "Could not unpin the message. Try again.");
		return;
	}
	refresh?.();
}
var flat = (text, width) => {
	const one = (text || "").replace(/[*`~]+|^#+\s|^>\s?/gm, "").replace(/\s+/g, " ").trim();
	return one.length > width ? `${one.slice(0, width)}…` : one;
};
var pinPage = (m) => m.sender === "owner" ? m.recipient : m.recipient === "owner" ? m.sender : m.recipient;
var pinHref = (m) => agentHash(pinPage(m), m.id);
var pinsOf = (pins, a, b) => (pins || []).filter((m) => pairKey(m.sender, m.recipient) === pairKey(a, b));
function PinStrip({ pins, open }) {
	const row = A(null);
	const [more, setMore] = d("");
	const measure = () => {
		const el = row.current;
		if (!el) return;
		setMore(`${el.scrollLeft > 1 ? " more-left" : ""}${el.scrollLeft + el.clientWidth < el.scrollWidth - 1 ? " more-right" : ""}`);
	};
	_(() => {
		if (!row.current) return;
		measure();
		const sizes = new ResizeObserver(measure);
		sizes.observe(row.current);
		return () => sizes.disconnect();
	}, [pins.map((m) => m.id).join()]);
	if (!pins.length) return null;
	return m$1`<div class="pin-strip">
    <span class="pin-count" title=${`${pins.length} pinned`}><span aria-hidden="true">📌</span>${pins.length > 1 && m$1` ${pins.length}`}</span>
    <div class=${`pin-row${more}`} ref=${row} role="list" aria-label="Pinned messages" onScroll=${measure}>
      ${pins.map((m) => m$1`<div role="listitem" key=${m.id}><button type="button" class="pin-chip" onClick=${() => open(m)}
          title=${`Open the pinned message from ${disp(m.sender)}`}>
        ${m.recipient !== "owner" && m$1`<b>${disp(m.sender)}</b> `}<span class="pin-text">${flat(m.content, 140) || "(attachment)"}</span>
      </button></div>`)}
    </div>
  </div>`;
}
function PinDialog({ m, now, close, refresh, messages, right, inChat = null }) {
	const ref = A(null);
	return m$1`<${Dialog} dialogRef=${ref} className="pin-dialog" label="Pinned message" onClose=${close} closeOnBackdrop>
    <div class="pin-dialog-body" tabindex="0">
      <${ChatMessage} m=${m} now=${now} messages=${messages} right=${right} pinned=${true} />
    </div>
    <div class="page-dialog-actions pin-dialog-actions">
      <button type="button" class="mini" onClick=${() => {
		setPinned(m.id, false, refresh);
		ref.current.close();
	}}>unpin</button>
      ${inChat && m$1`<button type="button" class="mini" onClick=${() => {
		ref.current.close();
		inChat(m);
	}}>show in chat</button>`}
      <button type="button" class="act" autofocus onClick=${() => ref.current.close()}>close</button>
    </div>
  </${Dialog}>`;
}
function PinnedList({ pins, now, refresh }) {
	if (!pins?.length) return null;
	return m$1`<section class="pinned-list" aria-label="Pinned messages">
    <h2>pinned <span class="count">· ${pins.length}</span></h2>
    <ul>
      ${pins.map((m) => m$1`<li key=${m.id}>
        <a href=${pinHref(m)} title="Go to this message in its chat">
          <span class="pin-who"><span aria-hidden="true">📌</span> ${disp(m.sender)} <span class="swap">→</span> ${disp(m.recipient)} <span class="age">· ${rel(m.ts, now)}</span></span>
          <span class="pin-text">${flat(m.content, 240) || "(attachment)"}</span>
        </a>
        <button type="button" class="mini" aria-label=${`Unpin message ${m.id}`} onClick=${() => setPinned(m.id, false, refresh)}>unpin</button>
      </li>`)}
    </ul>
  </section>`;
}
//#endregion
//#region web/src/chats-view.js
var CHATS_ROUTE = "#/chats";
var chatsParams = () => new URLSearchParams(location.hash.split("?")[1] || "");
var chatsQuery = () => chatsParams().get("q") || "";
var AGENT_TALK_LIMIT = 4e3;
function snippet(text, words, width = 240) {
	const flat = (text || "").replace(/\s+/g, " ").trim();
	const at = words.length ? flat.toLowerCase().indexOf(words[0]) : -1;
	const start = at > 80 ? at - 60 : 0;
	const cut = flat.slice(start, start + width);
	return `${start ? "…" : ""}${cut}${start + width < flat.length ? "…" : ""}`;
}
function ChatsView({ state, unreadFor, refresh }) {
	const [view, setView] = d(() => {
		const selected = chatsParams().get("view");
		return ["agents", "queens"].includes(selected) ? selected : "you";
	});
	const pick = (v) => {
		setView(v);
		history.replaceState(history.state, "", v === "you" ? CHATS_ROUTE : `${CHATS_ROUTE}?view=${v}`);
	};
	return m$1`<div class="chats">
    <${PinnedList} pins=${state.pins} now=${state.now} refresh=${refresh} />
    <div class="agents-view-switch chats-switch" role="group" aria-label="Which chats">
      <button type="button" aria-pressed=${view === "you"} onClick=${() => pick("you")}>with you</button>
      <button type="button" aria-pressed=${view === "queens"} onClick=${() => pick("queens")}>you and queens</button>
      <button type="button" aria-pressed=${view === "agents"} onClick=${() => pick("agents")}>between agents</button>
    </div>
    ${view === "agents" ? m$1`<${AgentTalk} state=${state} />` : m$1`<${OwnerChats} key=${view} state=${state} unreadFor=${unreadFor} queensOnly=${view === "queens"} />`}
  </div>`;
}
var clock$1 = (ts) => (/* @__PURE__ */ new Date(ts * 1e3)).toLocaleTimeString([], {
	hour: "2-digit",
	minute: "2-digit"
});
var dayOf$1 = (ts) => (/* @__PURE__ */ new Date(ts * 1e3)).toLocaleDateString([], {
	weekday: "short",
	month: "short",
	day: "numeric"
});
function useChatRows(path, field, version = "", delay = 0) {
	const [rows, setRows] = d(null);
	const [error, setError] = d("");
	const [attempt, setAttempt] = d(0);
	h(() => {
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const { ok, status, body, error } = await api(path, { signal: controller.signal });
				if (!status) throw new Error("The hub did not answer.");
				if (!ok) throw new Error(error);
				if (!Array.isArray(body?.[field])) throw new Error("Unexpected response");
				if (!controller.signal.aborted) {
					setRows(body[field]);
					setError("");
				}
			} catch (error) {
				if (!controller.signal.aborted) {
					setRows(null);
					setError(error.message);
				}
			}
		}, delay);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [
		path,
		field,
		version,
		delay,
		attempt
	]);
	return {
		rows,
		error,
		retry: () => setAttempt((n) => n + 1)
	};
}
function ChatLoadError({ name, error, retry }) {
	return m$1`<p class="chat-load-error" role="alert">
    Could not load ${name}. ${error}
    <button type="button" class="mini" onClick=${retry}>try again</button>
  </p>`;
}
function AgentTalk({ state }) {
	const [query, setQuery] = d(chatsQuery);
	const [team, setTeam] = d("");
	const { rows: full, error, retry } = useChatRows(`/messages?limit=${AGENT_TALK_LIMIT}`, "messages");
	const update = (q) => {
		setQuery(q);
		history.replaceState(history.state, "", `${CHATS_ROUTE}?view=agents${q ? `&q=${encodeURIComponent(q)}` : ""}`);
	};
	const teams = state.teams || [];
	const members = T(() => team ? new Set(state.recipients.filter((r) => String(r.team_id) === team).map((r) => r.user_id)) : null, [team, state.recipients]);
	const { threads, selfNotes } = T(() => agentThreads([...state.messages, ...full || []], {
		query,
		members
	}), [
		state.messages,
		full,
		query,
		members
	]);
	const words = searchWords(query);
	const oldest = full && full.length >= AGENT_TALK_LIMIT ? full[full.length - 1].ts : null;
	let day = null;
	return m$1`
    <h2>between agents <span class="count">· ${plural(threads.length, "conversation")}${full === null && !error ? " · loading…" : ""}</span></h2>
    <div class="agent-talk-filters">
      <input type="text" class="h-search chats-search" value=${query} autofocus
        placeholder="search agent talk: a name, a task, a word…"
        aria-label="Search agent talk" onInput=${(e) => update(e.target.value)}
        onKeyDown=${(e) => {
		if (e.key === "Escape" && query) {
			e.stopPropagation();
			update("");
		}
	}} />
      ${teams.length > 0 && m$1`<select aria-label="Team" value=${team} onChange=${(e) => setTeam(e.target.value)}>
        <option value="">all teams</option>
        ${teams.map((t) => m$1`<option key=${t.id} value=${String(t.id)}>${t.name}</option>`)}
      </select>`}
    </div>
    <p class="agent-talk-note">Grouped by pair. A 15 min gap starts a new conversation. Text sent to several agents shows once.
      ${selfNotes > 0 && ` ${selfNotes} notes agents left themselves are hidden.`}
      ${oldest && ` Showing talk since ${dayOf$1(oldest)} ${clock$1(oldest)}.`}</p>
    ${error && m$1`<${ChatLoadError} name="agent chat history" error=${error} retry=${retry} />`}
    ${threads.length === 0 ? !error && m$1`<div class="empty">${full === null ? "Loading…" : query || team ? "No agent talk matches." : "No agent talk yet."}</div>` : m$1`<div class="agent-talk">${threads.map((t) => {
		const d = dayOf$1(t.end);
		return m$1`${d !== day ? (day = d, m$1`<h3 class="agent-talk-day">${d}</h3>`) : null}<${TalkThread} key=${t.key} t=${t} words=${words} />`;
	})}</div>`}`;
}
function TalkThread({ t, words }) {
	const [open, setOpen] = d(false);
	const last = t.items[t.items.length - 1];
	return m$1`<details class="agent-talk-thread" onToggle=${(e) => setOpen(e.currentTarget.open)}>
    <summary>
      <span class="chat-who">${t.broadcast ? m$1`${t.people[0]} <span class="agent-talk-arrow">→</span> ${t.to.join(", ")}` : m$1`${t.people[0]} <span class="agent-talk-arrow">↔</span> ${t.people[1]}`}<span class="chat-when">${clock$1(t.start)}${t.end - t.start >= 60 ? `–${clock$1(t.end)}` : ""} · ${plural(t.count, "msg")}</span></span>
      <span class="chat-line"><b>${last.m.sender}:</b> ${hl(snippet(last.m.content, words, 200), wordsRe(words))}</span>
    </summary>
    ${open && m$1`<div class="agent-talk-msgs">${t.items.map((i) => m$1`<div key=${i.ids[0]} class="agent-talk-msg" data-message-id=${i.m.id} tabindex="-1" onAnimationEnd=${(e) => e.currentTarget.classList.remove("reply-highlight")}>
      <div class="agent-talk-hdr"><b>${i.m.sender}</b> → ${i.to.join(", ")} · ${clock$1(i.m.ts)}${i.m.context ? ` · ${contextLabel(i.m.context)}` : ""}</div>
      <${ReplyPreview} message=${i.m} messages=${t.items.map((item) => item.m)} />
      <div class="md" dangerouslySetInnerHTML=${{ __html: renderMarkdown(shellNewlines(i.m.content)) }} />
    </div>`)}</div>`}
  </details>`;
}
function OwnerChats({ state, unreadFor, queensOnly = false }) {
	const [query, setQuery] = d(chatsQuery);
	const newest = state.messages.reduce((n, m) => Math.max(n, m.id), 0);
	const queens = (state.teams || []).map((t) => t.queen || "").join(",");
	const archives = new Map((state.retired_agents || []).map((r) => [r.archive_id, retiredLabel(r)]));
	const params = new URLSearchParams({ q: query });
	if (queensOnly) params.set("queens", "true");
	const version = JSON.stringify([
		newest,
		queens,
		...archives.keys()
	]);
	const { rows: chats, error, retry } = useChatRows(`/api/chats?${params}`, "chats", version, query ? 150 : 0);
	const update = (q) => {
		setQuery(q);
		const params = new URLSearchParams();
		if (queensOnly) params.set("view", "queens");
		if (q) params.set("q", q);
		history.replaceState(history.state, "", params.size ? `${CHATS_ROUTE}?${params}` : CHATS_ROUTE);
	};
	const words = searchWords(query);
	const byId = new Map(state.recipients.map((r) => [r.user_id, r]));
	return m$1`
    <h2>${queensOnly ? "you and queens" : "with you"} ${!error && m$1`<span class="count">· ${chats?.length ?? "loading…"}</span>`}</h2>
    <input type="text" class="h-search chats-search" value=${query} autofocus
      placeholder=${queensOnly ? "search your conversations with queens…" : "search your conversations: who did I ask about…"}
      aria-label=${queensOnly ? "Search your conversations with queens" : "Search your conversations"} onInput=${(e) => update(e.target.value)}
      onKeyDown=${(e) => {
		if (e.key === "Escape" && query) {
			e.stopPropagation();
			update("");
		}
	}} />
    ${error ? m$1`<${ChatLoadError} name="conversations" error=${error} retry=${retry} />` : chats === null ? null : chats.length === 0 ? m$1`<div class="empty">${query ? m$1`No conversation mentions "<b>${query}</b>".` : queensOnly ? "No conversations with current team queens yet." : "No conversations yet."}</div>` : m$1`<div class="chat-list">${chats.map((c) => {
		const r = byId.get(c.agent);
		const service = isServiceSender(c.agent);
		const st = STATE[r ? agentStatus(r) : "unknown"] || STATE.unknown;
		const m = c.match || c.last;
		const matchId = c.match?.id ?? null;
		return m$1`<a key=${c.agent} class="chat-row" href=${agentHash(c.agent, matchId)}>
            ${r ? m$1`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />` : m$1`<span class="chat-gone" aria-hidden="true">${service ? "⚙" : "◌"}</span>`}
            <span class="chat-main">
              <span class="chat-who">${archives.get(c.agent) || c.agent}<${ErrorMark} error=${r?.activity?.error} /><${Crown} teams=${state.teams} user=${c.agent} word=${!queensOnly} />${!service && m$1`<span class=${`status ${st.cls}`} title=${r ? st.word : "no longer registered"}></span>`}
                ${unreadFor(c.agent) && m$1`<span class="team-mate-unread" title="new reply">●</span>`}
                <span class="chat-when">${rel(m.ts, state.now)}${` · ${c.match ? plural(c.matches, "match", "matches") : plural(c.count, "msg")}`}</span></span>
              <span class="chat-line">${!!m.notify && m$1`<span class="notification-mark" role="img" aria-label="notification" title="Agent notification">🔔</span> `}<b>${m.sender === "owner" ? "you" : m.sender}:</b> ${hl(snippet(m.content, words), wordsRe(words))}</span>
            </span>
          </a>`;
	})}</div>`}`;
}
//#endregion
//#region web/src/use-poll.js
function usePoll(tick, ms, deps = [], { visible = false } = {}) {
	const latest = A(tick);
	latest.current = tick;
	h(() => {
		if (ms === null) return;
		const controller = new AbortController();
		const run = () => {
			if (visible && document.hidden) return;
			latest.current(controller.signal);
		};
		run();
		const timer = setInterval(run, ms);
		if (visible) document.addEventListener("visibilitychange", run);
		return () => {
			controller.abort();
			clearInterval(timer);
			if (visible) document.removeEventListener("visibilitychange", run);
		};
	}, [
		ms,
		visible,
		...deps
	]);
}
//#endregion
//#region web/src/theme.js
var THEME_KEY = "agent-swarm:theme";
var THEMES = [
	{
		key: "honey",
		label: "Honey",
		bar: "#16120c"
	},
	{
		key: "blue",
		label: "Blue",
		bar: "#0d1520"
	},
	{
		key: "graphite",
		label: "Graphite",
		bar: "#141415"
	},
	{
		key: "green",
		label: "Green",
		bar: "#0e1711"
	},
	{
		key: "red",
		label: "Red",
		bar: "#1a0f10"
	},
	{
		key: "solarized-dark",
		label: "Solarized dark",
		bar: "#002b36"
	},
	{
		key: "solarized-light",
		label: "Solarized light",
		bar: "#fdf6e3"
	}
];
var themeFrom = (stored) => THEMES.find((t) => t.key === stored) || THEMES[0];
var events = new EventTarget();
var unsaved = null;
var current = () => themeFrom(unsaved ?? readStored("agent-swarm:theme"));
function apply$1() {
	const { key, bar } = current();
	document.documentElement.dataset.theme = key;
	document.querySelector("meta[name=\"theme-color\"]").content = bar;
	events.dispatchEvent(new Event("change"));
}
function startTheme() {
	apply$1();
	addEventListener("storage", (e) => {
		if (e.key === "agent-swarm:theme" || e.key === null) {
			unsaved = null;
			apply$1();
		}
	});
}
function setTheme(key) {
	try {
		localStorage.setItem(THEME_KEY, key);
		unsaved = null;
	} catch {
		unsaved = key;
	}
	apply$1();
}
function onTheme(listener) {
	events.addEventListener("change", listener);
	return () => events.removeEventListener("change", listener);
}
function useTheme() {
	const [key, setKey] = d(() => current().key);
	h(() => onTheme(() => setKey(current().key)), []);
	return key;
}
//#endregion
//#region web/src/settings.js
function Notifications() {
	const [permission, setPermission] = d(globalThis.Notification?.permission);
	const [error, setError] = d("");
	const [asking, setAsking] = d(false);
	if (globalThis.__TAURI__) return m$1`<span>The app shows them.</span>`;
	if (!globalThis.Notification) return m$1`<span>This browser cannot show them here.</span>`;
	if (permission === "granted") return m$1`<span>On, while Buzz is in the background.</span>`;
	if (permission === "denied") return m$1`<span>Blocked. Allow them in your browser's site settings.</span>`;
	return m$1`<span><button type="button" class="mini" disabled=${asking}
    title="Notify you when Buzz is in the background"
    onClick=${async () => {
		setAsking(true);
		try {
			setPermission(await Notification.requestPermission());
			setError("");
		} catch {
			setError("Could not enable notifications");
		} finally {
			setAsking(false);
		}
	}}>enable notifications</button>${error && m$1` <span role="status">${error}</span>`}</span>`;
}
function SettingsDialog({ onClose }) {
	const dialog = A(null);
	const theme = useTheme();
	return m$1`<${Dialog} dialogRef=${dialog} className="settings" labelledBy="settings-title" closeOnBackdrop=${true} onClose=${onClose}>
    <h2 id="settings-title">Settings</h2>
    <fieldset class="settings-themes">
      <legend>Theme</legend>
      ${THEMES.map((t) => m$1`<label key=${t.key} class=${theme === t.key ? "on" : ""}>
        <input type="radio" name="theme" value=${t.key} checked=${theme === t.key} autofocus=${theme === t.key}
          onChange=${() => setTheme(t.key)} />
        <span class="settings-sample" data-theme=${t.key} aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <span>${t.label}</span></label>`)}
    </fieldset>
    <${BeeSettings} />
    <div class="settings-row"><h3>Low data</h3><${LowBandwidthToggle} />
      <p>Checks for news every 10 s, loads images and the terminal when you tap them, and does not read aloud by itself.</p></div>
    <div class="settings-row"><h3>Notifications</h3><${Notifications} /></div>
    <p class="settings-note">Kept in this browser.</p>
    <div class="page-dialog-actions"><button type="button" class="act" onClick=${() => dialog.current.close()}>done</button></div>
  </${Dialog}>`;
}
function Settings() {
	const [open, setOpen] = d(false);
	const low = useLowBandwidth();
	return m$1`<button type="button" class=${`settings-button ${low ? "on" : ""}`} aria-haspopup="dialog"
      title="Theme, bees, low data, notifications" onClick=${() => setOpen(true)}>settings${low && m$1`<span> · low data</span>`}</button>
    ${open && m$1`<${SettingsDialog} onClose=${() => setOpen(false)} />`}`;
}
//#endregion
//#region web/src/shortcut-help.js
var TYPING = "input, select, textarea, [contenteditable], .scope";
function ShortcutsDialog({ onClose }) {
	const dialog = A(null);
	return m$1`<${Dialog} dialogRef=${dialog} className="shortcuts" labelledBy="shortcuts-title" closeOnBackdrop=${true} onClose=${onClose}>
    <div class="shortcuts-head"><h2 id="shortcuts-title">Keyboard shortcuts</h2>
      <button type="button" class="mini" autofocus onClick=${() => dialog.current.close()}>close</button></div>
    <div class="shortcuts-groups">
      ${SHORTCUTS.map((group) => m$1`<section key=${group.title}>
        <h3>${group.title}</h3>
        <dl>${group.rows.map((row) => m$1`<div key=${row.id}>
          <dt>${row.text}${row.note && m$1` <small>${row.note}</small>`}</dt>
          <dd>${row.keys.map((key, i) => m$1`${i > 0 && row.range && "–"}<kbd key=${key}>${keyText(key)}</kbd>`)}</dd>
        </div>`)}</dl>
      </section>`)}
    </div>
  </${Dialog}>`;
}
function ShortcutHelp() {
	const [open, setOpen] = d(false);
	_(() => {
		const onKey = (e) => {
			const anywhere = e.key === "/" && platformModifier(e);
			const outside = e.key === "?" && !e.ctrlKey && !e.metaKey && !document.activeElement?.closest(TYPING);
			if (!(anywhere || outside) || e.altKey || e.isComposing || e.defaultPrevented || document.querySelector("dialog[open]")) return;
			e.preventDefault();
			if (!e.repeat) setOpen(true);
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, []);
	return m$1`<button type="button" class="shortcuts-button" aria-haspopup="dialog" aria-label="Keyboard shortcuts"
      aria-keyshortcuts=${ariaKeys("help")} title=${`Keyboard shortcuts (${shortcut("help")})`} onClick=${() => setOpen(true)}>
      <svg viewBox="0 0 24 16" width="21" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
        <rect x="1" y="1" width="22" height="14" rx="2.5" /><path d="M5 5h.01M8.5 5h.01M12 5h.01M15.5 5h.01M19 5h.01M5 8h.01M8.5 8h.01M12 8h.01M15.5 8h.01M19 8h.01M8 11.5h8" /></svg></button>
    ${open && m$1`<${ShortcutsDialog} onClose=${() => setOpen(false)} />`}`;
}
//#endregion
//#region web/src/views.js
var TAB_ROUTE = "#/tab/";
var tabHash = (name) => `${TAB_ROUTE}${encodeURIComponent(name)}`;
/** Whether the page at `hash` is this view, whatever it shows of it. */
var atView = (hash, view) => (hash || "#/") === view || hash.startsWith(`${view}?`);
function stepView(hash, views, by) {
	return views[(Math.max(0, views.findIndex((v) => atView(hash, v))) + by + views.length) % views.length];
}
//#endregion
//#region web/src/view-keys.js
var MODIFIER = IS_MAC ? "Meta" : "Control";
var HOLD_MS$2 = 500;
var dialogOpen = () => !!document.querySelector("dialog[open]");
function digitOf(e) {
	const [, pad, digit] = /^(Digit|Numpad)([1-9])$/.exec(e.code) || [];
	return digit && (pad === "Digit" || e.key === digit) ? Number(digit) : 0;
}
/** `views` is the header in order, null for a place that is empty now. Returns whether to show the numbers. */
function useViewKeys(views) {
	const now = A(views);
	now.current = views;
	const [shown, setShown] = d(false);
	h(() => {
		let timer;
		const hide = () => {
			clearTimeout(timer);
			setShown(false);
		};
		const down = (e) => {
			if (e.key === MODIFIER && e.repeat) return;
			hide();
			if (!platformModifier(e) || e.shiftKey || e.altKey || e.isComposing || dialogOpen()) return;
			if (e.key === MODIFIER) {
				timer = setTimeout(() => setShown(!dialogOpen()), HOLD_MS$2);
				return;
			}
			const digit = digitOf(e);
			if (!digit) return;
			e.preventDefault();
			const view = now.current[digit - 1];
			if (view && !atView(location.hash, view.href)) location.hash = view.href;
		};
		const up = (e) => {
			if (e.key === MODIFIER) hide();
		};
		addEventListener("keydown", down);
		addEventListener("keyup", up);
		addEventListener("blur", hide);
		return () => {
			hide();
			removeEventListener("keydown", down);
			removeEventListener("keyup", up);
			removeEventListener("blur", hide);
		};
	}, []);
	return shown;
}
//#endregion
//#region web/src/state-delta.js
var UNKNOWN_ACTIVITY = Object.freeze({
	status: "unknown",
	detail: null,
	error: null,
	since: null,
	context: null,
	queued: false
});
function haveHeader(last) {
	if (!last?.boot || !last.raw) return null;
	const parts = [`boot:${last.boot}`];
	if (last.raw.messages) parts.push(`rev:${Math.max(0, ...last.raw.messages.map((m) => m.rev || 0))}`);
	for (const [key, stamp] of Object.entries(last.stamps || {})) if (key in last.raw) parts.push(`${key}:${stamp}`);
	return parts.join(",");
}
function rebuildMessages(held, delta) {
	const { window, items } = delta && typeof delta === "object" ? delta : {};
	const pair = (p) => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1]);
	if (!Array.isArray(held) || !Array.isArray(window) || !window.every(pair) || !Array.isArray(items) || !items.every((m) => m && Number.isInteger(m.id))) return null;
	const fresh = new Map(items.map((m) => [m.id, m]));
	const old = new Map(held.map((m) => [m.id, m]));
	const out = [];
	for (const [id, rev] of window) {
		const m = fresh.get(id) ?? old.get(id);
		if (!m || m.rev !== rev) return null;
		out.push(m);
	}
	return out;
}
function applyState(reply, last) {
	const { messages_delta: delta, ...s } = reply;
	const same = !!last && last.boot === reply.boot;
	const prev = same ? last.raw || {} : {};
	const was = same ? last.stamps || {} : {};
	const raw = {};
	for (const [key, stamp] of Object.entries(s.stamps || {})) if (key in s) raw[key] = s[key];
	else if (was[key] === stamp && key in prev) raw[key] = prev[key];
	else if (key === "messages" && delta) {
		raw.messages = rebuildMessages(prev.messages, delta);
		if (!raw.messages) return null;
	} else return null;
	Object.assign(s, raw);
	s.raw = raw;
	if (raw.activity && raw.recipients) s.recipients = prev.recipients === raw.recipients && prev.activity === raw.activity ? last.recipients : raw.recipients.map((r) => ({
		...r,
		activity: raw.activity[r.user_id] ?? UNKNOWN_ACTIVITY
	}));
	return s;
}
//#endregion
//#region web/src/safari-links.js
var FALLBACK_MS = 1500;
var fromHomeScreen = (nav) => nav.standalone === true && nav.maxTouchPoints > 0;
function openLinksInSafari() {
	if (!fromHomeScreen(navigator)) return;
	addEventListener("click", (e) => {
		const link = e.target.closest?.("a[href]");
		if (e.defaultPrevented || !link || link.protocol !== "https:" || link.origin === location.origin) return;
		e.preventDefault();
		const { href } = link;
		const settle = () => {
			clearTimeout(timer);
			removeEventListener("blur", settle);
			removeEventListener("pagehide", settle);
			document.removeEventListener("visibilitychange", settle);
		};
		addEventListener("blur", settle);
		addEventListener("pagehide", settle);
		document.addEventListener("visibilitychange", settle);
		const timer = setTimeout(() => {
			settle();
			location.assign(href);
		}, FALLBACK_MS);
		location.assign(`x-safari-${href}`);
	});
}
//#endregion
//#region web/src/use-media.js
var COMPACT_LAYOUT = "(max-width: 1000px), (max-width: 1200px) and (pointer: coarse)";
function useMedia(query) {
	const [matches, setMatches] = d(() => matchMedia(query).matches);
	h(() => {
		const media = matchMedia(query);
		const update = () => setMatches(media.matches);
		update();
		media.addEventListener("change", update);
		return () => media.removeEventListener("change", update);
	}, [query]);
	return matches;
}
//#endregion
//#region web/src/one-press.js
var RETRY_AFTER_MS = 1e3;
function useRetryPause() {
	const failedAt = A(-Infinity);
	const clear = () => {
		failedAt.current = -Infinity;
	};
	return {
		start: () => {
			failedAt.current = performance.now();
		},
		clear,
		edit: (set) => (value) => {
			clear();
			set(value);
		},
		on: () => performance.now() - failedAt.current < RETRY_AFTER_MS
	};
}
var heldEnter = (e) => {
	if (e.key === "Enter" && e.repeat && !e.shiftKey) e.preventDefault();
};
//#endregion
//#region web/src/text-form.js
var ENTER_HINT = "Shift + Enter for a new line";
var lastForm = null;
var saw = (e) => {
	lastForm = e.target.closest?.("form.text-form") || null;
};
globalThis.addEventListener?.("focusin", saw, true);
globalThis.addEventListener?.("pointerdown", saw, true);
function keysForm() {
	const focused = document.activeElement;
	if (focused && focused !== document.body) return focused.closest("form.text-form");
	return lastForm?.isConnected ? lastForm : null;
}
function useDictation(setText) {
	const field = A(null);
	const mic = A(null);
	const [phase, setPhase] = d("idle");
	const { cursor, insert } = useWordsAtCursor(field, setText);
	const refocus = () => {
		const el = field.current;
		if (!el || document.activeElement && document.activeElement !== document.body || matchMedia("(pointer: coarse)").matches) return;
		const at = cursor.current ?? el.value.length;
		el.focus({ preventScroll: true });
		el.setSelectionRange(at, at);
	};
	return {
		field,
		mic,
		phase,
		setPhase,
		insert,
		refocus,
		onBlur: (e) => {
			cursor.current = e.target.selectionEnd;
		}
	};
}
/**
* place: names this form, so a recording made here keeps its field and its words
*   come to no other one, also after the form was closed or the page reloaded.
* fields: [{ value, set, what, oneLine, optional }], always the same ones.
*   `what` is what its mic dictates; the keys skip an `optional` field.
* ready(i): whether the form can be submitted, with the words for field i still
*   on the way (-1: none are).
* submit(): sends it. It returns false when that failed; the form then ignores
*   a second press for a moment.
* waiting, failed: shown while a submit waits for words, and when it gets none.
* popup: the form is a dialog of its own. It has the keys wherever the focus is,
*   and after a dictation they go on to the next empty field.
*
* Returns { props, field(i), mic(i), recordings(), submit, canSubmit, active, busy, pending,
* locked, note, edit(set) }. Spread `props` on the <form class="text-form …">.
*/
function useTextForm({ place, fields, ready, submit: send, waiting, failed, popup = false }) {
	const formRef = A(null);
	const voice = useVoiceStatus();
	const mics = fields.map((f) => useDictation(f.set));
	const pause = useRetryPause();
	const [busy, setBusy] = d(false);
	const [note, setNote] = d("");
	const [pending, setPending] = d(null);
	const underway = A(false);
	const used = A(false);
	const sending = A(null);
	const locked = busy || !!pending;
	const active = mics.findIndex((m) => m.phase !== "idle");
	const can = (i, phase) => !locked && phase !== "starting" && !!ready(i);
	const canSubmit = can(active, mics[active]?.phase);
	const holding = async (send) => {
		const mine = sending.current = {};
		let sent = false;
		try {
			return sent = await send() !== false;
		} finally {
			if (!(sent && popup)) setTimeout(() => {
				if (sending.current === mine) {
					sending.current = null;
					pump();
				}
			}, 0);
		}
	};
	const run = async () => {
		if (!ready(-1)) {
			sending.current = null;
			underway.current = false;
			pause.start();
			setNote(failed);
			return;
		}
		setBusy(true);
		setNote("");
		let sent = false;
		try {
			sent = used.current = await holding(send);
		} finally {
			if (!sent) pause.start();
			underway.current = false;
			setBusy(false);
		}
	};
	const submit = (e) => {
		e?.preventDefault();
		const live = mics.findIndex((m) => (m.mic.current?.phase() ?? "idle") !== "idle");
		if (!can(live, mics[live]?.mic.current.phase()) || underway.current || pause.on()) return;
		underway.current = true;
		if (live >= 0) {
			setPending("words");
			setNote(waiting);
			if (mics[live].mic.current.finish()) return;
			setPending(null);
			setNote("");
		}
		run();
	};
	h(() => {
		if (pending !== "send") return;
		setPending(null);
		run();
	}, [pending]);
	const micFailed = (m, message, listed = false) => {
		if (!popup && !underway.current) m.refocus();
		setNote(underway.current ? `${message.replace(/\.?$/, ".")} ${failed}` : listed ? "" : message);
		underway.current = false;
		pause.start();
		setPending(null);
	};
	const dictated = (i, words, thenSend) => {
		used.current = false;
		if (!popup && !thenSend) mics[i].refocus();
		mics[i].insert(fields[i].oneLine ? words.trim().replace(/\s+/g, " ") : words);
		setNote("");
		if (thenSend) {
			sending.current = {};
			setPending("send");
		}
	};
	const into = (i) => `form:${place}:${i}`;
	const latest = A(null);
	latest.current = (i, words, id) => dictated(i, words, !!mics[i].mic.current?.takeSend(id));
	h(() => {
		const off = fields.map((_, i) => receive(into(i), {
			busy: () => !!sending.current,
			take: (words, id) => latest.current(i, words, id),
			has: (words) => !!mics[i].field.current?.value.includes(fields[i].oneLine ? words.trim().replace(/\s+/g, " ") : words),
			holds: () => used.current
		}));
		return () => off.forEach((end) => end());
	}, [place]);
	const holdMic = () => {
		if (!popup && keysForm() !== formRef.current) return -1;
		const focused = mics.findIndex((m) => m.field.current === document.activeElement);
		if (focused >= 0) return focused;
		const empty = mics.findIndex((m, i) => !fields[i].optional && !m.field.current?.value.trim());
		return empty >= 0 ? empty : mics.length - 1;
	};
	const mic = (i) => voice?.stt && canRecord() && m$1`<${MicButton} key=${into(i)} into=${into(i)} status=${voice} what=${fields[i].what} hold=${() => holdMic() === i}
    disabled=${locked || active >= 0 && active !== i} handle=${mics[i].mic}
    onPhase=${(phase) => {
		mics[i].setPhase(phase);
		if (phase === "starting") setNote("");
	}}
    onError=${(message, listed) => micFailed(mics[i], message, listed)} />`;
	const drop = () => mics.forEach((m) => m.mic.current?.discard());
	const recordings = () => m$1`<${Recordings} into=${fields.map((_, i) => into(i))} sending=${busy} />`;
	const field = (i) => ({
		ref: mics[i].field,
		value: fields[i].value,
		readOnly: locked,
		onBlur: mics[i].onBlur,
		onInput: (e) => pause.edit(fields[i].set)(e.target.value),
		...!fields[i].oneLine && { onKeyDown: (e) => {
			if (e.key === "Enter" && !e.repeat && !e.shiftKey && !e.isComposing) submit(e);
		} }
	});
	return {
		props: {
			ref: formRef,
			onSubmit: submit,
			onKeyDown: heldEnter
		},
		field,
		mic,
		recordings,
		submit,
		canSubmit,
		drop,
		holding,
		active,
		recording: ["recording", "transcribing"].includes(mics[active]?.phase),
		starting: mics[active]?.phase === "starting",
		busy,
		pending,
		locked,
		note,
		edit: pause.edit
	};
}
//#endregion
//#region web/src/place.js
var KEY$1 = "agent-swarm:places";
var MOST = 60;
var places = /* @__PURE__ */ new Map();
var at = null;
var asked = null;
var halt = null;
var viewTop = () => scrollY + (document.querySelector(".stage")?.getBoundingClientRect().top ?? 0);
var alike = (href) => [...document.querySelectorAll(".stage a[href]")].filter((a) => a.getAttribute("href") === href && a.getClientRects().length);
var settled = () => at !== null && history.state?.place === at;
function record(what) {
	const last = places.get(at);
	places.delete(at);
	places.set(at, {
		y: 0,
		past: 0,
		...last,
		hash: location.hash || "#/",
		...what
	});
	if (places.size > MOST) places.delete(places.keys().next().value);
}
function note(a = null) {
	if (halt || !settled()) return;
	const href = a?.getAttribute("href");
	record({
		y: scrollY,
		past: scrollY - viewTop(),
		link: a && {
			href,
			n: alike(href).indexOf(a),
			top: a.getBoundingClientRect().top
		}
	});
}
function startPlaces() {
	history.scrollRestoration = "manual";
	try {
		places = new Map(JSON.parse(sessionStorage.getItem(KEY$1)));
	} catch {}
	const store = () => {
		try {
			sessionStorage.setItem(KEY$1, JSON.stringify([...places]));
		} catch {}
	};
	addEventListener("scroll", () => note(), { passive: true });
	document.addEventListener("click", (e) => {
		const a = e.target.closest?.(".stage a[href^='#']");
		if (a) note(a.closest(".msgs") ? null : a);
	}, true);
	addEventListener("pagehide", store);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) store();
	});
}
/** Call when the page of a new address is drawn. True: its place is known, or
* it is the same entry under another address; false: it is a new visit. */
function arrive() {
	const id = history.state?.place;
	if (id !== void 0 && id === at) return true;
	halt?.();
	const place = id === void 0 ? asked : places.get(id);
	asked = null;
	at = id ?? `${Date.now()}-${Math.random()}`;
	if (id === void 0) history.replaceState({
		...history.state,
		place: at
	}, "");
	if (place) {
		places.set(at, place);
		returnTo(place);
	} else note();
	return !!place;
}
/** useState for what makes a page longer ("show all"): Back finds it as it was. */
function useKept(name, first) {
	const [value, set] = d(() => {
		const id = history.state?.place;
		return (id === void 0 ? asked : places.get(id))?.kept?.[name] ?? first;
	});
	return [value, (next) => set((was) => {
		const now = typeof next === "function" ? next(was) : next;
		if (settled()) record({ kept: {
			...places.get(at)?.kept,
			[name]: now
		} });
		return now;
	})];
}
/** The app's own way back to a page: to its latest place. */
var backLink = (hash) => (e) => {
	if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
	e.preventDefault();
	goBackTo(hash);
};
function goBackTo(hash) {
	asked = [...places.values()].filter((p) => p.hash === hash).pop() ?? null;
	location.hash = hash;
}
var HANDS = [
	"pointerdown",
	"keydown",
	"wheel",
	"touchstart"
];
function returnTo({ y, past, link }) {
	const go = () => {
		const same = link ? alike(link.href) : [], a = same[link?.n] ?? same.at(-1);
		const top = a ? scrollY + a.getBoundingClientRect().top - link.top : past > 0 ? viewTop() + past : y;
		scrollTo({
			top,
			behavior: "instant"
		});
		if (!link && Math.abs(scrollY - top) < 2) halt?.();
	};
	const size = new ResizeObserver(go), timer = setTimeout(() => halt?.(), 5e3);
	halt = () => {
		halt = null;
		size.disconnect();
		clearTimeout(timer);
		for (const type of HANDS) removeEventListener(type, stop, true);
	};
	const stop = () => halt?.();
	for (const type of HANDS) addEventListener(type, stop, {
		capture: true,
		passive: true
	});
	size.observe(document.body);
}
//#endregion
//#region web/src/board.js
var BOARD_ROUTE = "#/board";
var POLL_MS = 5e3;
var BODY_LIMIT = 16384;
var SUBJECT_LIMIT = 120;
function boardHash(team, post, view) {
	const params = new URLSearchParams();
	if (team != null) params.set("team", team);
	if (post != null) params.set("post", post);
	else if (view === "forum") params.set("view", view);
	return params.size ? `${BOARD_ROUTE}?${params}` : BOARD_ROUTE;
}
function parseBoardRoute(hash) {
	const [path, search] = hash.split("?");
	if (path !== "#/board") return null;
	const params = new URLSearchParams(search);
	const id = (name) => {
		const value = params.get(name);
		return /^[1-9]\d*$/.test(value ?? "") && Number.isSafeInteger(Number(value)) ? Number(value) : null;
	};
	const post = id("post");
	return {
		team: id("team"),
		post,
		view: post !== null || params.get("view") === "forum" ? "forum" : "tasks"
	};
}
function UnreadBadge({ count }) {
	return count > 0 ? m$1`<span class="board-unread" aria-label=${`${count} unread posts`}>${count}</span>` : null;
}
function BoardLink({ team, iconOnly = false }) {
	return m$1`<a class="team-board-link" href=${boardHash(team.id)} title=${`Open ${team.name} board`}
      aria-label=${`${team.name} board${team.board_unread > 0 ? `, ${team.board_unread} unread posts` : ""}`}>
    ${iconOnly ? m$1`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
      <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16M6 8h3M6 11h3M15 8h3" /></svg>` : "Board"} <${UnreadBadge} count=${team.board_unread} />
  </a>`;
}
function TeamTaskButton({ team, onCreateTask }) {
	return m$1`<button type="button" class="team-board-link team-task-button"
      aria-label=${`Create task for ${team.name}`} aria-haspopup="dialog"
      onClick=${(e) => {
		e.preventDefault();
		e.stopPropagation();
		onCreateTask({ team });
	}}>+ task</button>`;
}
var BOARD_ERRORS = {
	board_archived: "This board is archived. Posts can still be read.",
	invalid_reply_target: "This post can no longer be replied to.",
	client_id_conflict: "The server has a different post under this submission ID."
};
async function boardRequest(url, options, failure) {
	const { ok, body: result } = await api(url, options);
	if (!ok || !result) {
		const error = result?.detail?.error;
		throw Error(Object.hasOwn(BOARD_ERRORS, error) ? BOARD_ERRORS[error] : typeof error === "string" ? error : failure);
	}
	return result;
}
function useBoard(teamId, postId) {
	const [data, setData] = d(null);
	const [busy, setBusy] = d(false);
	const [error, setError] = d("");
	const readRef = A(null);
	const [oldest, setOldest] = useKept("oldest", null);
	h(() => {
		if (teamId === null) return;
		const controller = new AbortController();
		const { signal } = controller;
		const endpoint = `/teams/${teamId}/board`;
		let current = null;
		let reading = false;
		let queued = false;
		let timer;
		let wanted = postId === null ? oldest : null;
		const read = async (mode) => {
			if (signal.aborted) return;
			if (document.hidden) {
				clearTimeout(timer);
				timer = setTimeout(() => read("refresh"), POLL_MS);
				return;
			}
			if (reading) {
				if (mode === "afterWrite") queued = true;
				return;
			}
			const older = mode === "older";
			if (older && !current?.has_older) return;
			clearTimeout(timer);
			reading = true;
			setBusy(true);
			try {
				if (postId !== null) current = await boardRequest(`${endpoint}/${postId}`, {
					signal,
					cache: "no-store"
				}, "Could not load the post.");
				else {
					const query = new URLSearchParams({ mark: "1" });
					if (older) query.set("before", current.posts[0].id);
					else if (current) query.set("after", current.posts.at(-1)?.id ?? 0);
					const page = await boardRequest(`${endpoint}?${query}`, {
						signal,
						cache: "no-store"
					}, "Could not load the board.");
					current = current ? {
						...page,
						posts: older ? [...page.posts, ...current.posts] : [...current.posts, ...page.posts],
						has_older: older ? page.has_older : current.has_older,
						has_newer: older ? current.has_newer : page.has_newer
					} : page;
					if (older && !signal.aborted) setOldest(current.posts[0]?.id ?? null);
				}
				if (!signal.aborted) {
					setData(current);
					setError("");
				}
			} catch (error) {
				wanted = null;
				if (!signal.aborted) setError(error.message);
			} finally {
				reading = false;
				if (!signal.aborted) {
					setBusy(false);
					if (queued) {
						queued = false;
						read("refresh");
					} else if (wanted !== null && current?.has_older && current.posts[0].id > wanted) read("older");
					else {
						wanted = null;
						timer = setTimeout(() => read("refresh"), POLL_MS);
					}
				}
			}
		};
		readRef.current = read;
		read("refresh");
		return () => {
			clearTimeout(timer);
			controller.abort();
			readRef.current = null;
		};
	}, [teamId, postId]);
	return {
		data,
		busy,
		error,
		read: (mode) => readRef.current?.(mode)
	};
}
function MentionText({ text, members }) {
	return mentionParts(text, members).map(({ text, mention }) => mention ? m$1`<mark class="board-mention">${text}</mark>` : text);
}
function BoardComposer({ teamId, replyTo, onPosted }) {
	const [subject, setSubject] = d("");
	const [body, setBody] = d("");
	const [error, setError] = d("");
	const attempt = A(null);
	const tooLong = new TextEncoder().encode(body).length > BODY_LIMIT;
	const post = async () => {
		const title = subject.trim() || null;
		const clientId = attempt.current?.body === body && attempt.current.subject === title ? attempt.current.id : newClientId();
		attempt.current = {
			body,
			subject: title,
			id: clientId
		};
		setError("");
		const uncertain = "Could not confirm the post. Retry to check without posting a duplicate.";
		try {
			const result = await boardRequest(`/teams/${teamId}/board`, { json: {
				body,
				subject: title,
				reply_to: replyTo,
				client_id: clientId
			} }, uncertain);
			if (!Number.isSafeInteger(result.id)) throw Error(uncertain);
			attempt.current = null;
			setSubject("");
			setBody("");
			onPosted();
		} catch (error) {
			setError(error.message);
			return false;
		}
	};
	const text = useTextForm({
		place: `board:${teamId}:${replyTo ?? "new"}`,
		fields: [{
			value: subject,
			set: setSubject,
			what: "the subject",
			oneLine: true,
			optional: true
		}, {
			value: body,
			set: setBody,
			what: replyTo === null ? "the post" : "the reply"
		}],
		ready: (live) => !tooLong && (!!body.trim() || live === 1),
		submit: post,
		waiting: "Transcribing, then posting…",
		failed: "Not posted; draft kept."
	});
	const name = replyTo === null ? "New post" : "Reply";
	return m$1`<form class="text-form board-composer" ...${text.props}>
    <div class="text-form-heading">${name}</div>
    ${replyTo === null && m$1`<div class="text-field">
      <input aria-label="Subject (optional)" placeholder="Subject (optional)" maxlength=${SUBJECT_LIMIT} ...${text.field(0)} />
      ${text.mic(0)}
    </div>`}
    <div class="text-field">
      <textarea aria-label=${name} rows="4" placeholder=${`Enter to ${replyTo === null ? "post" : "reply"} · ${ENTER_HINT}`} ...${text.field(1)} />
      ${text.mic(1)}
    </div>
    ${text.recordings()}
    <div class="board-compose-actions">
      ${tooLong && m$1`<span role="alert">Post exceeds the 16 KB limit.</span>`}
      ${error && m$1`<span role="alert">${error}</span>`}
      ${text.note && m$1`<span role="status">${text.note}</span>`}
      <button type="submit" class="act" disabled=${!text.canSubmit}>${text.busy ? "posting…" : text.pending ? "transcribing…" : replyTo === null ? "post" : "reply"}</button>
    </div>
  </form>`;
}
function BoardFeed({ data, read, busy, teamId, members, now }) {
	return m$1`<div class="board-feed">
    ${data.has_older && m$1`<button type="button" class="mini board-page-button" disabled=${busy}
      onClick=${() => read("older")}>${busy ? "loading…" : "load older posts"}</button>`}
    ${data.posts.length === 0 && m$1`<p class="board-status">No posts yet.</p>`}
    <ol class="board-posts">
      ${data.posts.map((post) => m$1`<li key=${post.id} class="board-preview">
        <a class="board-preview-link" href=${boardHash(teamId, post.id)}>
          <${MentionText} text=${post.preview} members=${members} />
        </a>
        <div class="board-post-meta">
          <span>#${post.id} · ${disp(post.author)} · ${rel(post.created_at, now)}</span>
          ${post.reply_to !== null ? m$1`<a href=${boardHash(teamId, post.reply_to)}>Reply to #${post.reply_to}</a>` : post.replies > 0 && m$1`<a href=${boardHash(teamId, post.id)}>${plural(post.replies, "reply", "replies")}</a>`}
        </div>
      </li>`)}
    </ol>
    ${data.has_newer && m$1`<button type="button" class="mini board-page-button" disabled=${busy}
      onClick=${() => read("refresh")}>load newer posts</button>`}
  </div>`;
}
function BoardPost({ post, teamId, now, members }) {
	const message = {
		sender: post.author,
		content: post.body,
		ts: post.created_at
	};
	return m$1`<article class="board-post" aria-label=${`Post #${post.id}`}>
    ${post.subject && m$1`<h2><${MentionText} text=${post.subject} members=${members} /></h2>`}
    <${ChatMessage} m=${message} now=${now} right=${post.author === "owner"} mentions=${members}>
      <a class="board-permalink" href=${boardHash(teamId, post.id)} aria-label=${`Permalink to post #${post.id}`}>#${post.id}</a>
    </${ChatMessage}>
  </article>`;
}
function Forum({ teamId, postId, team, now, onLoad }) {
	const { data, busy, error, read } = useBoard(teamId, postId);
	const members = T(() => new Set((team?.members || []).map((name) => name.toLowerCase())), [team?.members]);
	const archived = !team || data?.archived;
	h(() => {
		if (data?.name) onLoad(data.name);
	}, [data?.name, onLoad]);
	return m$1`<${S}>
    ${archived && data && m$1`<span class="board-status">Archived · read-only</span>`}
    ${error && m$1`<div class="board-error" role="alert">${error}
      <button type="button" class="mini" onClick=${() => read("refresh")}>retry</button>
    </div>`}
    ${!data && !error && m$1`<p class="board-status" role="status">Loading board…</p>`}
    ${data && (postId === null ? m$1`<${BoardFeed} data=${data} read=${read} busy=${busy} teamId=${teamId} members=${members} now=${now} />` : m$1`<div class="board-thread">
          ${data.post.reply_to !== null && m$1`<a href=${boardHash(teamId, data.post.reply_to)}>Open thread #${data.post.reply_to}</a>`}
          <${BoardPost} post=${data.post} teamId=${teamId} members=${members} now=${now} />
          ${data.replies.length > 0 && m$1`<ol class="board-replies" aria-label="Replies">
            ${data.replies.map((post) => m$1`<li key=${post.id}>
              <${BoardPost} post=${post} teamId=${teamId} members=${members} now=${now} />
            </li>`)}
          </ol>`}
        </div>`)}
    ${data && !archived && (postId === null || data.post.reply_to === null) && m$1`
      <${BoardComposer} teamId=${teamId} replyTo=${postId} onPosted=${() => read("afterWrite")} />`}
  </${S}>`;
}
function BoardView({ teamId, postId, view, teams, now, tasksView, onCreateTask }) {
	const [forumName, setForumName] = d(null);
	const team = teams.find((team) => team.id === teamId);
	if (teamId === null) return m$1`<section class="team-board" aria-label="Team boards">
    <h2>Team boards</h2>
    ${teams.length ? m$1`<ul class="board-teams">
      ${teams.map((team) => m$1`<li key=${team.id}><a href=${boardHash(team.id)}>
        ${team.name} <${UnreadBadge} count=${team.board_unread} />
      </a></li>`)}
    </ul>` : m$1`<p class="board-status">No teams yet.</p>`}
  </section>`;
	const title = team?.name || forumName || `Team #${teamId}`;
	const forum = view === "forum" || !team;
	const feed = boardHash(teamId, null, "forum");
	return m$1`<section class="team-board" aria-label=${`${title} board`}>
    <header class="board-head">
      <a href=${boardHash()}>Team boards</a>
      <h2>${title} board</h2>
      ${team && m$1`<${TeamTaskButton} team=${team} onCreateTask=${onCreateTask} />`}
    </header>
    ${team && m$1`<nav class="board-views" aria-label="Team board views">
      <a href=${boardHash(teamId)} aria-current=${forum ? null : "page"}>Tasks</a>
      <a href=${feed} aria-current=${forum ? "page" : null}>Forum <${UnreadBadge} count=${team.board_unread} /></a>
    </nav>`}
    ${postId !== null && m$1`<a href=${feed} onClick=${backLink(feed)}>Back to feed</a>`}
    ${forum ? m$1`<${Forum} key=${postId ?? "feed"} teamId=${teamId} postId=${postId} team=${team} now=${now} onLoad=${setForumName} />` : tasksView}
  </section>`;
}
//#endregion
//#region web/src/combs.js
var CELL = 44;
var LARGE_CELL = 60;
function cells(count, width) {
	const columns = Math.min(6, Math.max(2, Math.floor(width / CELL)));
	const w = Math.min(LARGE_CELL, width / columns), h = w * 1.15, places = [];
	for (let row = 0; places.length < count; row++) for (let x = 0; x < columns - row % 2 && places.length < count; x++) places.push({
		left: (x + row % 2 / 2) * w,
		top: row * w * .87,
		width: w,
		height: h
	});
	return {
		places,
		height: count ? places[count - 1].top + h : 0
	};
}
function Tip({ r, state, mark, at, pinned, onCreateTask }) {
	const box = A(null), st = STATE[agentStatus(r)] || STATE.unknown;
	const team = (state.teams || []).find((t) => t.id === r.team_id);
	_(() => {
		const el = box.current, room = el.offsetParent.getBoundingClientRect(), cell = at.getBoundingClientRect();
		const below = cell.bottom + 6 + el.offsetHeight <= innerHeight || cell.top - 6 - el.offsetHeight < 0;
		el.style.left = `${Math.max(0, Math.min(room.width - el.offsetWidth, cell.left + cell.width / 2 - el.offsetWidth / 2 - room.left))}px`;
		el.style.top = `${(below ? cell.bottom + 6 : cell.top - 6 - el.offsetHeight) - room.top}px`;
	});
	const does = r.activity?.error || st.cls === "attention" && r.activity?.detail || agentPreview(r);
	return m$1`<div ref=${box} class=${`comb-tip ${pinned ? "pinned" : ""}`} role=${pinned ? "group" : "tooltip"} id="comb-tip" aria-label=${pinned ? r.user_id : null}>
    <p><b>${r.user_id}</b><${Crown} teams=${state.teams} user=${r.user_id} word /> <span class="dim">${team?.name || "no team"} · ${harnessStyle(r.flavor).label} · ${machineName(r.node)}</span></p>
    <p><span class=${`status ${st.cls}`}></span> ${mark ? m$1`<b class=${mark.cls}>${mark.word}</b> · ` : ""}${st.word}${r.activity?.since ? m$1` <span class="dim">· since ${rel(r.activity.since, state.now)}</span>` : ""}</p>
    ${does && m$1`<p class="comb-does">${does}</p>`}
    ${pinned && m$1`<p class="comb-actions"><a class="act" href=${agentHash(r.user_id)}>open chat</a>
      <button type="button" class="mini" onClick=${() => onCreateTask({ user: r.user_id })}>+ task</button></p>`}
  </div>`;
}
var MARKS = {
	question: {
		sign: "?",
		word: "asks you",
		cls: "asks"
	},
	screen: {
		sign: "!",
		word: "its screen asks",
		cls: "trouble"
	},
	stuck: {
		sign: "!",
		word: "stuck",
		cls: "trouble"
	},
	error: {
		sign: "!",
		word: "error",
		cls: "trouble"
	}
};
/** `cards`: what waits for the owner (waiting.js), marked on the bees. */
function Combs({ state, cards, harness = null, onCreateTask }) {
	const grid = A(null), root = A(null), touch = A(false);
	const [width, setWidth] = d(0);
	const [tip, setTip] = d(null);
	_(() => {
		const measure = () => {
			const el = grid.current?.querySelector(".comb-cells");
			if (el) setWidth(el.clientWidth);
		};
		const watch = new ResizeObserver(measure);
		watch.observe(grid.current);
		measure();
		return () => watch.disconnect();
	}, []);
	h(() => {
		if (!tip?.pinned) return;
		const away = (e) => {
			if (!root.current?.contains(e.target) || !e.target.closest(".comb-tip, .comb-cell")) setTip(null);
		};
		const key = (e) => {
			if (e.key === "Escape") {
				e.preventDefault();
				setTip(null);
			}
		};
		document.addEventListener("pointerdown", away);
		document.addEventListener("keydown", key);
		return () => {
			document.removeEventListener("pointerdown", away);
			document.removeEventListener("keydown", key);
		};
	}, [tip?.pinned]);
	const { design } = useBees();
	const marks = /* @__PURE__ */ new Map();
	for (const card of [...cards].reverse()) marks.set(card.user, MARKS[card.kind]);
	const live = state.recipients.filter((r) => r.pane_alive), teams = state.teams || [];
	const combs = [...teams, null].map((team) => ({
		team,
		members: live.filter((r) => team ? r.team_id === team.id : !teams.some((t) => t.id === r.team_id)).sort((a, b) => (b.user_id === team?.queen) - (a.user_id === team?.queen) || a.user_id.localeCompare(b.user_id))
	})).filter((c) => c.members.length);
	const works = (r) => agentStatus(r) === "working";
	const unclear = live.filter((r) => agentStatus(r) === "unknown").length;
	const shown = tip && live.find((r) => r.user_id === tip.user);
	return m$1`<section class="combs-box" aria-label="Agents by team" ref=${root}>
    <h2>agents <span class="count">· ${unclear && unclear === live.length ? `${unclear}, not known yet if they work` : `${live.filter(works).length} of ${live.length} work${unclear ? `, ${unclear} not known yet` : ""}`}</span></h2>
    <div class="combs" ref=${grid}>
      ${combs.map(({ team, members }) => {
		const { places, height } = cells(members.length, width || 174), busy = members.filter(works).length;
		return m$1`<section class="comb" key=${team?.id ?? "none"} style=${`--hue:${hue(team?.name || "")}`}>
          <h3>${team ? m$1`<a href=${boardHash(team.id)} title=${`Open ${team.name}'s board`}>${team.name}</a>` : m$1`<span>no team</span>`}
            <span class="dim">${members.length}</span>${busy > 0 && m$1`<span class="comb-busy" title=${`${busy} work`}>● ${busy}</span>`}</h3>
          <div class="comb-cells" style=${`height:${height}px`}>${members.map((r, i) => {
			const mark = marks.get(r.user_id), on = works(r), place = places[i];
			const st = STATE[agentStatus(r)] || STATE.unknown;
			const queen = isQueen(team, r.user_id);
			const large = r.user_id.length * 6 > place.width * .8;
			const named = on || mark;
			return m$1`<a key=${r.user_id} href=${agentHash(r.user_id)}
              class=${`comb-cell ${on ? "works" : ""} ${mark?.cls || ""} ${large ? "large" : ""} ${named ? "named" : ""} ${agentShown(r, harness) ? "" : "faded"}`}
              style=${`left:${place.left}px;top:${place.top}px;width:${place.width}px;height:${place.height}px`}
              aria-label=${[
				r.user_id,
				queen && "queen",
				mark?.word,
				st.word,
				machineName(r.node),
				harnessStyle(r.flavor).label
			].filter(Boolean).join(", ")}
              aria-describedby=${tip?.user === r.user_id ? "comb-tip" : null}
              onPointerDown=${(e) => {
				touch.current = e.pointerType === "touch";
			}}
              onPointerEnter=${(e) => {
				const at = e.currentTarget;
				if (e.pointerType === "mouse") setTip((t) => t?.pinned ? t : {
					user: r.user_id,
					at
				});
			}}
              onPointerLeave=${() => setTip((t) => t?.pinned ? t : null)}
              onFocus=${(e) => {
				const at = e.currentTarget;
				if (!touch.current && at.matches(":focus-visible")) setTip({
					user: r.user_id,
					at
				});
			}}
              onBlur=${() => setTip((t) => t?.pinned ? t : null)}
              onKeyDown=${() => {
				touch.current = false;
			}}
              onClick=${(e) => {
				if (!touch.current) return;
				e.preventDefault();
				const at = e.currentTarget;
				setTip((t) => t?.pinned && t.user === r.user_id ? null : {
					user: r.user_id,
					at,
					pinned: true
				});
			}}>
              <svg class="comb-wax" viewBox="0 0 50 58" aria-hidden="true"><path d="M25 2 48 15.5V42.5L25 56 2 42.5V15.5Z" /></svg>
              <${Bee} node=${r.node} flavor=${r.flavor} working=${on} error=${!mark && r.activity?.error} />
              ${queen && m$1`<span class="crown comb-queen" aria-hidden="true">♛</span>`}
              ${mark && m$1`<span class="comb-mark" aria-hidden="true">${mark.sign}</span>`}
              ${named && m$1`<span class="comb-name" aria-hidden="true"><span>${r.user_id.slice(0, -2)}</span>${r.user_id.slice(-2)}</span>`}
            </a>`;
		})}</div>
        </section>`;
	})}
    </div>
    ${!live.length && m$1`<p class="empty">No agent runs now.</p>`}
    ${shown && m$1`<${Tip} key=${shown.user_id} r=${shown} state=${state} mark=${marks.get(shown.user_id)} at=${tip.at} pinned=${tip.pinned} onCreateTask=${onCreateTask} />`}
    <details class="comb-key"><summary>what the bees show</summary>
      <p>Large, with ${design === 8 ? "open green wings" : "a green ring"}: works. Small: idle, or not known yet. <b class="asks">?</b> asks you something. <b class="trouble">!</b> stuck, an error, or its screen asks. <span class="crown" aria-hidden="true">♛</span> the queen of the team, always first.</p>
      <${BeeKey} recipients=${state.recipients} />
    </details>
  </section>`;
}
//#endregion
//#region web/src/seen.js
var shown = /* @__PURE__ */ new Map();
var showing = (agent, id) => {
	if (id) shown.set(agent, id);
	else shown.delete(agent);
};
var seenIn = (agent) => shown.has(agent) && !document.hidden ? shown.get(agent) : null;
//#endregion
//#region web/src/composer.js
async function ownerSend(message) {
	const res = await api("/owner/send", { json: message });
	return res.status ? deliveryOutcome(res.status >= 200 && res.status < 300, res.body) : null;
}
function Resend({ m, refresh }) {
	const [busy, setBusy] = d(false);
	const [sent, setSent] = d(false);
	const [note, setNote] = d("");
	const clientId = A(null);
	const resend = async () => {
		if (busy || sent) return;
		if (m.status === "unknown" && !await confirmDialog("The agent may already have it. Send it again as a new message?")) return;
		if (!clientId.current) clientId.current = newClientId();
		setBusy(true);
		setNote("");
		const outcome = await ownerSend({
			recipient: m.recipient,
			content: m.content,
			context: m.context,
			attachments: m.attachments || [],
			reply_to: m.reply_to ?? null,
			client_id: clientId.current
		});
		if (!outcome) setNote(`not confirmed: ${unansweredOutcome().reason}`);
		else if (["delivered", "held"].includes(outcome.status)) setSent(true);
		else setNote(`${outcome.status}: ${outcome.reason}`);
		setBusy(false);
		refresh();
	};
	return m$1`<button type="button" class="resend" disabled=${busy || sent} onClick=${resend}
    aria-label=${m.status === "failed" ? `Retry message ${m.id}` : null}
    title="Send again as a new message">${busy ? "sending…" : sent ? "sent" : m.status === "failed" ? "retry" : "send again"}</button>${note && m$1` <span class="ctx" role="status">${note}</span>`}`;
}
function CancelHeld({ m, refresh }) {
	const [busy, setBusy] = d(false);
	const [note, setNote] = d("");
	const cancel = async () => {
		if (busy) return;
		setBusy(true);
		setNote("");
		const result = await controlRequest(`/api/messages/${m.id}/cancel`);
		if (!result.ok) setNote(result.error ? `not cancelled: ${result.error}` : "cancel not confirmed");
		setBusy(false);
		refresh();
	};
	return m$1`<button type="button" class="resend" disabled=${busy || !!m.cancel_wanted} onClick=${cancel}
    aria-label=${`Cancel message ${m.id}`} title="Cancel this message: it is never typed">${busy || m.cancel_wanted ? "cancelling…" : "cancel"}</button>${note && m$1` <span class="ctx" role="status">${note}</span>`}`;
}
var sentNow = /* @__PURE__ */ new Set();
function SendNow({ m, say }) {
	const [state, setState] = d("");
	const press = async () => {
		if (sentNow.has(m.id)) return;
		sentNow.add(m.id);
		setState("busy");
		say("");
		const result = await controlRequest(`/agents/${encodeURIComponent(m.recipient)}/terminal`, { json: { send_queued: true } });
		if (result.ok && result.body.queued === false) {
			sentNow.delete(m.id);
			say("nothing is queued any more", "back");
			setState("none");
			return;
		}
		if (result.ok) {
			setState("sent");
			return;
		}
		sentNow.delete(m.id);
		if (result.error) say(`not pressed: ${result.error}`, "gone");
		else say("not confirmed: check the terminal before you try again");
		setState("");
	};
	h(() => {
		if (state !== "sent" && state !== "none") return;
		const timer = setTimeout(() => setState(""), 3e3);
		return () => clearTimeout(timer);
	}, [state]);
	if (state === "sent") return m$1`<span class="ctx" role="status">sent</span>`;
	if (state === "none" || state === "" && sentNow.has(m.id)) return null;
	return m$1`<button type="button" class="resend send-now" disabled=${state === "busy"} onClick=${press}
    aria-label=${`Send message ${m.id} now`}
    title="Do not wait for the end of the turn: the agent takes all its queued messages now">${state === "busy" ? "sending…" : "send now"}</button>`;
}
function MarkSeen({ m, refresh }) {
	const [busy, setBusy] = d(false);
	const [note, setNote] = d("");
	const seen = async () => {
		if (busy) return;
		setBusy(true);
		setNote("");
		const result = await controlRequest(`/api/messages/${m.id}/seen`);
		if (!result.ok) setNote(result.error ? `not marked: ${result.error}` : "not confirmed");
		setBusy(false);
		refresh();
	};
	return m$1`<button type="button" class="resend" disabled=${busy} onClick=${seen}
    aria-label=${`Mark message ${m.id} seen`}
    title="The agent has this message (or it does not matter): a restart or switch no longer waits for it in the transcript">${busy ? "marking…" : "seen"}</button>${note && m$1` <span class="ctx" role="status">${note}</span>`}`;
}
var draftEvents = new EventTarget();
var mountedDrafts = /* @__PURE__ */ new Set();
var joinText = (before, after) => {
	if (!after) return before || "";
	const head = (before || "").replace(/\s+$/, "");
	return head ? `${head}\n\n${after}` : after;
};
var joinImages = (a, b) => [.../* @__PURE__ */ new Set([...Array.isArray(a) ? a : [], ...b || []])];
var draftKeyFor = (recipient) => `agent-swarm:draft:${recipient}:thread`;
function intoDraft(item) {
	const key = draftKeyFor(item.recipient);
	const mounted = mountedDrafts.has(key);
	const draft = readJSON(key) || {};
	const merged = {
		text: joinText(draft.text, item.text ?? item.content),
		images: joinImages(draft.images, item.attachments),
		reply: draft.reply || item.reply || null
	};
	writeJSON(key, merged);
	if (readStored(key) !== JSON.stringify(merged) && !mounted) return false;
	if (mounted) draftEvents.dispatchEvent(new CustomEvent("reload", { detail: {
		key,
		item
	} }));
	return true;
}
var editIntoDraft = async (item) => {
	const now = find(item.client_id);
	if (!now?.recording) return withdraw(item, {
		wish: "edit",
		take: intoDraft
	});
	if (!intoDraft(now)) return null;
	if (now.kind === "lost") withdraw(now);
	else recordingInto(now.client_id, draftKeyFor(now.recipient));
	return "cancelled";
};
function MessageComposer({ recipient, refresh, autoFocus = false, focused = false, answers = null, replyTo = null, clearReply = () => {}, hidden = false }) {
	const narrow = useMedia(COMPACT_LAYOUT);
	const compact = !!answers || focused && narrow;
	const [optionsOpen, setOptionsOpen] = d(false);
	const [text, setText] = d("");
	const [images, setImages] = d([]);
	const [status, setStatus] = d(null);
	const [draftReply, setDraftReply] = d(null);
	const picked = replyTo || draftReply;
	const reply = picked || answers && (answers.id ? answers : {
		...answers,
		quote: answers.content.replace(/\n/g, "\n> ")
	});
	const cancelReply = () => {
		clearReply();
		setDraftReply(null);
	};
	const composerRef = A(null);
	const { cursor, insert, at } = useWordsAtCursor(composerRef, setText);
	const voice = useVoiceStatus();
	const mic = A(null);
	const [micPhase, setMicPhase] = d("idle");
	const pause = useRetryPause();
	const draftKey = answers?.draftKey || draftKeyFor(recipient);
	const attachments = useAttachments(images, pause.edit(setImages), (message) => setStatus({
		tone: "error",
		message
	}), draftKey);
	const { uploading, dragging } = attachments;
	const loadDraft = () => {
		const draft = readJSON(draftKey);
		setText(draft?.text || "");
		setImages(Array.isArray(draft?.images) ? draft.images : []);
		setDraftReply(draft?.reply || null);
	};
	h(() => {
		loadDraft();
		setStatus(null);
		cursor.current = null;
		pause.clear();
		const reload = (e) => {
			if (e.detail.key !== draftKey) return;
			const { item } = e.detail;
			setText((t) => joinText(t, item.text ?? item.content));
			setImages((i) => joinImages(i, item.attachments));
			setDraftReply((r) => r || item.reply || null);
		};
		mountedDrafts.add(draftKey);
		draftEvents.addEventListener("reload", reload);
		const holds = (words) => !!readJSON(draftKey)?.text?.includes(words);
		const off = receive(draftKey, {
			take: insert,
			has: holds,
			holds
		});
		return () => {
			off();
			mountedDrafts.delete(draftKey);
			draftEvents.removeEventListener("reload", reload);
		};
	}, [draftKey]);
	h(() => {
		const el = composerRef.current;
		const busy = document.activeElement?.closest?.("input, textarea, select, [contenteditable]");
		if (autoFocus && el && (!busy || busy === el) && !matchMedia("(pointer: coarse)").matches) el.focus({ preventScroll: true });
	}, [autoFocus, recipient]);
	h(() => {
		const el = composerRef.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
	}, [text, compact]);
	h(() => {
		if (replyTo) composerRef.current?.focus({ preventScroll: true });
	}, [replyTo]);
	h(() => {
		let timer;
		const off = onSettled((e) => {
			if (e.detail.recipient !== recipient) return;
			const { ok, status: hub, kind, reason, recording } = e.detail;
			const next = ok ? hub === "delivered" ? {
				tone: "sent",
				message: "delivered"
			} : hub === "held" ? {
				tone: "sent",
				message: "waiting: the hub delivers it when the agent is ready"
			} : hub === "cancelled" ? {
				tone: "warning",
				message: "cancelled: the agent does not get it"
			} : {
				tone: "warning",
				message: `outcome unknown: ${reason}. The agent may have it; see the marked message.`
			} : {
				tone: kind === "transient" ? "warning" : "error",
				message: `not sent: ${reason.replace(/\.$/, "")}. ${kind === "transient" ? "It waits in the outbox and will be tried again." : !recording ? "It waits in the outbox." : kind === "lost" ? "The message is kept above." : "The recording is kept above."}${outboxError() ? ` ${outboxError()}` : ""}`
			};
			setStatus(next);
			clearTimeout(timer);
			if (next.tone === "sent") timer = setTimeout(() => setStatus((st) => st === next ? null : st), 2500);
		});
		return () => {
			clearTimeout(timer);
			off();
		};
	}, [recipient]);
	const loadedKey = A(null);
	_(() => {
		if (loadedKey.current !== draftKey) {
			loadedKey.current = draftKey;
			return;
		}
		writeJSON(draftKey, text || images.length || draftReply ? {
			text,
			images,
			reply: draftReply
		} : null);
	}, [
		draftKey,
		text,
		images,
		draftReply
	]);
	const hasContent = !!text.trim() || images.length > 0;
	const micBusy = micPhase === "recording" || micPhase === "transcribing";
	const ready = uploading === 0;
	const [here, setHere] = d(false);
	const words = hasContent || !!draftReply || !ready;
	_(() => {
		answers?.onUse({
			here: here || micPhase !== "idle" || !ready,
			words
		});
	}, [
		here,
		micPhase,
		ready,
		words
	]);
	const sendable = (phase) => ready && phase !== "starting" && (hasContent || phase !== "idle");
	const canSend = sendable(micPhase);
	const sentText = A(null);
	_(() => {
		sentText.current = null;
	}, [text, images]);
	const send = (e) => {
		e?.preventDefault();
		const phase = mic.current?.phase() ?? "idle";
		if (!sendable(phase) || pause.on()) return;
		const message = {
			recipient,
			attachments: images,
			text,
			seen_message_id: answers ? answers.id : seenIn(recipient),
			...answers && { answers: answers.key },
			reply_to: reply?.id || null,
			reply_preview: reply ? {
				sender: reply.sender,
				content: replySnippet(reply)
			} : null,
			reply: reply ? {
				id: reply.id,
				sender: reply.sender,
				quote: reply.quote || "",
				content: replySnippet(reply)
			} : null
		};
		if (sentText.current === text && phase === "idle" && hasContent) return;
		if (phase === "idle" || !mic.current.send({
			...message,
			at: at()
		})) {
			if (!hasContent) return;
			const content = [reply?.quote && `> ${reply.quote}`, text.trim()].filter(Boolean).join("\n\n");
			enqueue$2({
				client_id: newClientId(),
				content,
				...message
			});
		}
		sentText.current = text;
		clearReply();
		setDraftReply(null);
		setOptionsOpen(false);
		setStatus(outboxError() ? {
			tone: "warning",
			message: outboxError()
		} : null);
		setText("");
		setImages([]);
		writeStored(draftKey, null);
		setHere(false);
		answers?.onUse({
			here: false,
			words: false,
			done: true
		});
	};
	const clearDraft = () => {
		setText("");
		setImages([]);
		setStatus(null);
		composerRef.current?.focus();
	};
	_(() => {
		pause.clear();
	}, [reply?.id, reply?.quote]);
	const wasHidden = A(hidden);
	h(() => {
		if (hidden && !wasHidden.current && (micBusy || micPhase === "starting")) setStatus({
			tone: "warning",
			message: "Dictation stopped for walkie-talkie mode. Nothing was sent; its words come into the draft.",
			mic: true
		});
		wasHidden.current = hidden;
	}, [hidden]);
	const micButton = m$1`<${MicButton} key=${recipient} into=${draftKey} hold=${() => answers ? composerRef.current?.form.contains(document.activeElement) : focused || !keysForm()} status=${voice}
    onPhase=${(phase) => {
		setMicPhase(phase);
		if (phase === "recording") setStatus((s) => s?.mic ? null : s);
	}} handle=${mic}
    onError=${(message, listed) => {
		pause.start();
		if (!listed) setStatus({
			tone: "error",
			message,
			mic: true
		});
	}} />`;
	const submit = m$1`<button class="act" type="submit" disabled=${!canSend}
    title=${micPhase === "recording" ? "Stop dictation and send" : micPhase === "starting" ? "Waiting for the microphone" : null}>
    ${uploading ? "uploading…" : "send"}
  </button>`;
	const feedback = status && m$1`<span class=${`compose-status ${status.tone}`} role="status">${status.message}</span>`;
	const optionsId = `compose-options-${encodeURIComponent(recipient)}`;
	return m$1`<form class=${`composer ${compact ? "compact-composer" : ""} ${optionsOpen ? "options-open" : ""} ${dragging ? "dragging" : ""}`} hidden=${hidden} onSubmit=${send} onKeyDown=${heldEnter}
    onFocusIn=${() => setHere(true)} onInput=${() => setHere(true)} onFocusOut=${(e) => {
		if (!e.currentTarget.contains(e.relatedTarget)) setHere(false);
	}} ...${attachments.dropProps}>
    ${picked && m$1`<div class="compose-reply">
      <span>Replying to <b>${reply.sender}</b>: ${reply.quote ? `“${reply.quote}”` : replySnippet(reply)}</span>
      <button type="button" class="mini" aria-label="Cancel reply" onClick=${cancelReply}>×</button>
    </div>`}
    <div class="compose-row">
      ${compact ? m$1`<button type="button" class="compose-options-toggle" aria-label="Message options"
        aria-expanded=${optionsOpen} aria-controls=${optionsId}
        onClick=${() => setOptionsOpen((v) => !v)}>${optionsOpen ? "×" : "+"}</button>` : m$1`<span class="mark">❯</span>`}
      <textarea ref=${composerRef} value=${text} rows=${compact ? 1 : 2}
        onInput=${(e) => pause.edit(setText)(e.target.value)}
        onBlur=${(e) => {
		cursor.current = e.target.selectionEnd;
	}}
        onPaste=${attachments.onPaste}
        onKeyDown=${(e) => {
		if (e.key === "Enter" && !e.shiftKey && !(e.metaKey || e.ctrlKey) && !e.isComposing) if (e.repeat) e.preventDefault();
		else send(e);
		else if (e.key === "Escape" && picked) {
			e.stopPropagation();
			cancelReply();
		}
	}}
        placeholder=${answers ? `Answer ${recipient}…` : compact ? "Message…" : `Message ${recipient}…`} aria-label=${`Message ${recipient} as owner`} />
      ${!hidden && micButton}
      ${compact && submit}
    </div>
    <${AttachmentPicker} files=${images} controls=${attachments} />
    <${Recordings} into=${[draftKey]} />
    <div id=${optionsId} class="compose-meta" hidden=${compact && !optionsOpen}>
      <span class="count">${plural(text.length, "character")}${images.length > 0 ? ` · ${plural(images.length, "file")}` : ""}</span>
      ${!compact && m$1`<span class="hint">Enter to send · Shift + Enter for a new line</span>`}
      <${VoicePicker} status=${voice} />
      <div class="actions">
        ${!compact && feedback}
        ${(text || images.length > 0) && m$1`<button type="button" class="mini" onClick=${clearDraft}>clear</button>`}
        ${!compact && submit}
      </div>
    </div>
    ${compact && feedback}
  </form>`;
}
var EVENT = "agent-swarm:full-terminal";
var pending = null;
function requestFullTerminal(user, { toggle = false } = {}) {
	pending = user;
	dispatchEvent(new CustomEvent(EVENT, { detail: {
		user,
		toggle
	} }));
}
function takeFullTerminal(user) {
	if (pending !== user) return false;
	pending = null;
	return true;
}
function onFullTerminal(listener) {
	addEventListener(EVENT, listener);
	return () => removeEventListener(EVENT, listener);
}
function supervisorTarget(state) {
	return state?.supervisor?.user_id || null;
}
//#endregion
//#region web/src/held-cards.js
var KEY = "agent-swarm:overview-answers";
var answerDraftKey = (card) => `agent-swarm:draft:${card.user}:${card.key}`;
var LET_GO_MS = 1e3;
var filled = (draft) => !!(draft?.text || draft?.images?.length || draft?.reply);
/** `outbox`: a card also stays while its answer, or a recording for its box,
* waits there. Returns { held: the cards, busy: whether the owner is at one of
* them now, use(card, {here, words, done}) }. `done`: sent or closed. */
function useHeldCards(outbox) {
	const [cards, setCards] = d(() => readJSON(KEY, []));
	const [here, setHereNow] = d(null);
	const at = A(null);
	const setHere = (key) => {
		at.current = key;
		setHereNow(key);
	};
	const timer = A(null);
	h(() => () => clearTimeout(timer.current), []);
	const waits = (card) => filled(readJSON(answerDraftKey(card))) || outbox.some((i) => i.into === answerDraftKey(card) || !i.into && i.recipient === card.user && i.answers === card.key);
	const held = cards.filter((c) => c.key === here || waits(c));
	h(() => {
		if (held.length === cards.length) return;
		const gone = new Set(cards.filter((c) => !held.includes(c)).map((c) => c.key));
		writeJSON(KEY, readJSON(KEY, []).filter((c) => !gone.has(c.key)));
		setCards(held);
	});
	const use = (card, { here: isHere, words, done }) => {
		if (isHere || words) setCards((list) => {
			if (list.some((c) => c.key === card.key)) return list;
			const { agent, earlier, ...kept } = card;
			writeJSON(KEY, [...readJSON(KEY, []).filter((c) => c.key !== card.key), kept]);
			return [...list, kept];
		});
		if (!isHere && at.current !== card.key) return;
		clearTimeout(timer.current);
		if (isHere) setHere(card.key);
		else if (done) setHere(null);
		else timer.current = setTimeout(() => setHere(null), LET_GO_MS);
	};
	return {
		held,
		busy: here !== null,
		use
	};
}
/** `cards` in the order they had, new ones at the end: nothing moves the box
* under the owner's hand. */
function inOldOrder(cards, order) {
	const at = new Map(order.map((key, i) => [key, i]));
	return cards.map((c, i) => [c, at.get(c.key) ?? order.length + i]).sort((a, b) => a[1] - b[1]).map(([c]) => c);
}
//#endregion
//#region web/src/kept-lines.js
function useKeptLines(user, key, enabled, gapMs = 0) {
	const [got, setGot] = d({
		lines: null,
		key: null,
		attempt: 0,
		failed: false
	});
	const [attempt, setAttempt] = d(0);
	const lastFetch = A(0);
	h(() => {
		if (!enabled || got.key === key && got.attempt === attempt) return;
		let live = true;
		const timer = setTimeout(() => {
			lastFetch.current = Date.now();
			api(user == null ? "/api/summaries" : `/api/summaries?user=${encodeURIComponent(user)}`).then(({ ok, body }) => {
				if (!live) return;
				const all = ok && body?.summaries && typeof body.summaries === "object" ? body.summaries : null;
				const lines = all && (user == null ? all : Array.isArray(all[user]) ? all[user] : []);
				setGot((prev) => lines ? {
					lines,
					key,
					attempt,
					failed: false
				} : {
					...prev,
					key,
					attempt,
					failed: true
				});
			});
		}, attempt !== got.attempt ? 0 : Math.max(0, lastFetch.current + gapMs - Date.now()));
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [
		enabled,
		key,
		attempt,
		user
	]);
	const current = got.key === key && got.attempt === attempt;
	return {
		lines: got.lines,
		fresh: current && !got.failed,
		failed: current && got.failed,
		retry: () => setAttempt((a) => a + 1)
	};
}
//#endregion
//#region web/src/prose.js
function agentNameRe(names) {
	if (!names.length) return null;
	const any = [...names].sort((a, b) => b.length - a.length).map(escapeRe$1).join("|");
	return new RegExp(`(?<![\\p{L}\\p{N}_@./#:=~-])(@?(?:${any}))(?![\\p{L}\\p{N}_/=@-]|[.:]\\w)`, "giu");
}
function replaceText(root, re, skip, make) {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, outsideMath);
	const found = [];
	while (walker.nextNode()) {
		const node = walker.currentNode;
		if (node.nodeType !== 3 || skip(node.parentElement)) continue;
		const parts = node.data.split(re);
		if (parts.length > 1) found.push([node, parts]);
	}
	for (const [node, parts] of found) node.replaceWith(...parts.map((part, i) => i % 2 ? make(part) : part));
}
function proseHtml(text, names, re) {
	const markup = renderMarkdown(shellNewlines(text));
	const agents = agentNameRe(names);
	if (!agents && !re) return markup;
	const root = document.createElement("template");
	root.innerHTML = markup;
	if (agents) {
		const known = new Map(names.map((name) => [name.toLowerCase(), name]));
		replaceText(root.content, agents, (el) => el?.closest("a, code, pre"), (said) => {
			const link = document.createElement("a");
			link.className = "agent-ref";
			link.href = agentHash(known.get(said.replace("@", "").toLowerCase()));
			link.textContent = said;
			return link;
		});
	}
	if (re) replaceText(root.content, re, () => false, (word) => {
		const mark = document.createElement("mark");
		mark.textContent = word;
		return mark;
	});
	return root.innerHTML;
}
var NONE = [];
function Prose({ text, names = NONE, re = null }) {
	return m$1`<div class="md" dangerouslySetInnerHTML=${{ __html: T(() => proseHtml(text, names, re), [
		renderMarkdown(shellNewlines(text)),
		names.join(" "),
		re?.source
	]) }} />`;
}
//#endregion
//#region web/src/task-thread.js
var GROUP_SECONDS = 600;
var CUT_LINES = 15;
var SEEN_KEY = "agent-swarm:task-comments-seen";
var readSeen = (id) => (readJSON(SEEN_KEY) || {})[id];
function writeSeen(id, comment) {
	const { [id]: _, ...rest } = readJSON(SEEN_KEY) || {};
	const kept = Object.entries(rest).slice(-399);
	writeJSON(SEEN_KEY, Object.fromEntries([...kept, [id, comment]]));
}
var dayOf = (ts) => (/* @__PURE__ */ new Date(ts * 1e3)).toDateString();
function dayLabel(ts, now) {
	if (dayOf(ts) === dayOf(now)) return "Today";
	if (dayOf(ts) === dayOf(now - 86400)) return "Yesterday";
	const at = /* @__PURE__ */ new Date(ts * 1e3), sameYear = at.getFullYear() === (/* @__PURE__ */ new Date(now * 1e3)).getFullYear();
	return at.toLocaleDateString([], {
		month: "short",
		day: "numeric",
		...!sameYear && { year: "numeric" }
	});
}
function threadRows(comments, seen, now) {
	const rows = [];
	let day = null, last = null, marked = seen === void 0;
	for (const c of comments) {
		if (dayOf(c.created_at) !== day) {
			day = dayOf(c.created_at);
			rows.push({ day: dayLabel(c.created_at, now) });
			last = null;
		}
		if (!marked && c.id > seen && c.author !== "owner") {
			marked = true;
			rows.push({ fresh: true });
			last = null;
		}
		if (c.kind === "ping") {
			rows.push({ ping: c });
			last = null;
			continue;
		}
		if (last && last.author === c.author && c.created_at - last.comments.at(-1).created_at < GROUP_SECONDS) last.comments.push(c);
		else rows.push(last = {
			author: c.author,
			comments: [c]
		});
	}
	return rows;
}
var isAgent = (name) => name !== "owner" && !isServiceSender(name);
var nameStyle = (name) => `--hue: hsl(${hue(name)} 60% 55%)`;
function AgentFace({ name, agents }) {
	const r = agents.find((a) => a.user_id === name);
	return r ? m$1`<${Bee} node=${r.node} flavor=${r.flavor} size="small" />` : m$1`<${Avatar} name=${name} size="tiny" />`;
}
function Cut({ whole, children }) {
	const box = A(null);
	const [open, setOpen] = d(whole);
	const [long, setLong] = d(false);
	_(() => {
		if (open) return;
		const line = parseFloat(getComputedStyle(box.current).lineHeight);
		setLong(box.current.scrollHeight > line * 18);
	});
	return m$1`<div ref=${box} class=${`cut ${!open && long ? "is-cut" : ""}`} style=${`--cut-lines:${CUT_LINES}`}>${children}</div>
    ${!open && long && m$1`<button type="button" class="cut-more" onClick=${() => setOpen(true)}>show all</button>`}`;
}
function CommentTime({ task, comment: c, now, age = false }) {
	const [said, setSaid] = d("");
	const copy = async (e) => {
		if (e.ctrlKey || e.metaKey || e.shiftKey) return;
		e.preventDefault();
		const url = new URL(taskCommentHref(task.id, c.id), location.href).href;
		try {
			await navigator.clipboard.writeText(url);
			setSaid("link copied");
		} catch {
			setSaid("could not copy");
		}
		setTimeout(() => setSaid(""), 1500);
	};
	const { full } = stamp(c.created_at, now);
	return m$1`<a class="task-comment-time" href=${taskCommentHref(task.id, c.id)} onClick=${copy} title=${`${full} · click to copy a link`}>
    ${stamp(c.created_at, c.created_at).short}${age && ` · ${rel(c.created_at, now)}`}</a><span class="link-said" role="status">${said}</span>`;
}
var Latest = () => m$1`<span class="newest-mark">latest</span>`;
function Group({ row, task, newest, target, names, agents, teams, now }) {
	const { author, comments } = row, mine = author === "owner", [first] = comments;
	return m$1`<li class=${`comment-group ${mine ? "mine" : ""}`} style=${isAgent(author) ? nameStyle(author) : null}>
    ${!mine && m$1`<div class="comment-face" aria-hidden="true"><${AgentFace} name=${author} agents=${agents} /></div>`}
    <div class="comment-stack">
      <div class="task-comment-head">
        ${isAgent(author) ? m$1`<a class="task-comment-author" href=${focusHash(author)}>${author}</a><${Crown} teams=${teams} user=${author} />` : m$1`<span class="task-comment-author">${mine ? "you" : author}</span>`}
        <${CommentTime} task=${task} comment=${first} now=${now} age />
        ${first.id === newest && m$1`<${Latest} />`}
      </div>
      ${comments.map((c) => m$1`<div key=${c.id} data-comment-id=${c.id} tabindex="-1"
          class=${`task-comment msg ${mine ? "right from-owner" : ""} ${c.id === newest ? "newest" : ""} ${c.id === target ? "is-target" : ""}`}>
        <div class="bubble"><${Cut} whole=${c.id === newest || c.id === target}><${Prose} text=${c.body} names=${names} /></${Cut}></div>
        <${AttachmentList} files=${c.attachments} />
        ${(c !== first || c.readers?.length > 0) && m$1`<div class="comment-foot">
          ${c.readers?.length > 0 && m$1`<span class="comment-readers">to ${c.readers.join(", ")}</span>`}
          ${c !== first && m$1`<${CommentTime} task=${task} comment=${c} now=${now} />${c.id === newest && m$1`<${Latest} />`}`}
        </div>`}
      </div>`)}
    </div>
  </li>`;
}
function choices(readers, { assignee, team }) {
	if (!readers) return [{
		kind: "assignee",
		label: assignee || "the assignee",
		names: [assignee || "the assignee"]
	}];
	const first = readers.assignee;
	return [
		{
			kind: "assignee",
			label: first[0] || "nobody",
			names: first
		},
		readers.thread.length > first.length && {
			kind: "thread",
			label: `this thread · ${readers.thread.length}`,
			names: readers.thread
		},
		readers.team.length > first.length && {
			kind: "team",
			label: `team ${team || ""} · ${readers.team.length}`,
			names: readers.team
		},
		first.length && {
			kind: "nobody",
			label: "nobody",
			names: []
		}
	].filter(Boolean);
}
var list = (names) => names.join(", ");
var isOffline = (d) => /^held: recipient offline/.test(d.delivery_error);
function deliveryText(deliveries) {
	if (!deliveries.length) return "Posted. Sent to nobody.";
	const by = (test) => deliveries.filter(test).map((d) => d.recipient);
	const sent = by((d) => d.ok), waits = (d) => d.status === "held" || d.status === "pending";
	const later = by((d) => waits(d) && !isOffline(d)), away = by((d) => waits(d) && isOffline(d)), unclear = by((d) => d.status === "unknown");
	const lost = deliveries.filter((d) => !d.ok && ![
		"held",
		"pending",
		"unknown"
	].includes(d.status));
	return [
		sent.length ? `Posted and sent to ${list(sent)}.` : "Posted.",
		later.length && `The hub delivers it to ${list(later)} when ${later.length > 1 ? "they are" : "it is"} ready.`,
		away.length && `${list(away)} ${away.length > 1 ? "are offline and get it when they are" : "is offline and gets it when it is"} back.`,
		unclear.length && `Unknown whether ${list(unclear)} got it; check the pane before posting again.`,
		...lost.map((d) => `Not delivered to ${d.recipient}: ${d.delivery_error?.error || d.delivery_error || d.status}.`)
	].filter(Boolean).join(" ");
}
function useTaskThread(t, people) {
	const [thread, setThread] = d(null);
	const [error, setError] = d("");
	const load = async (signal) => {
		const { ok, body, error: err } = await api(`/tasks/${t.id}/comments`, {
			signal,
			cache: "no-store"
		});
		if (signal?.aborted) return;
		if (ok && Array.isArray(body?.comments)) {
			setThread(body);
			setError("");
		} else setError(err || "could not load the thread");
	};
	h(() => {
		const controller = new AbortController();
		load(controller.signal);
		return () => controller.abort();
	}, [
		t.id,
		t.last_comment_at,
		t.assignee,
		t.team_id,
		people
	]);
	return {
		comments: thread?.comments ?? null,
		readers: thread?.readers ?? null,
		error,
		load
	};
}
function TaskThread({ task: t, thread: { comments, error }, now, names, agents, teams, target = null }) {
	const [seen] = d(() => readSeen(t.id));
	const list = A(null);
	const newest = comments?.at(-1);
	h(() => {
		if (newest) writeSeen(t.id, newest.id);
	}, [newest?.id]);
	h(() => {
		if (!comments || !target) return;
		const el = list.current?.querySelector(`[data-comment-id="${target}"]`);
		el?.scrollIntoView({ block: "center" });
		el?.focus({ preventScroll: true });
	}, [!!comments, target]);
	const jump = () => {
		const el = list.current.querySelector(`[data-comment-id="${newest.id}"]`);
		el.scrollIntoView({ block: el.offsetHeight > el.closest(".task-details-body").clientHeight * .7 ? "start" : "end" });
		el.focus({ preventScroll: true });
	};
	const group = {
		task: t,
		newest: newest?.id,
		target,
		names,
		agents,
		teams,
		now
	};
	return m$1`<section class="task-thread">
    <div class="thread-bar">
      <h3>Thread</h3>
      ${newest && m$1`<span>${plural(comments.length, "comment")} · <span class="wide-only">latest </span>${rel(newest.created_at, now)}</span>
        ${comments.length > 1 && m$1`<button type="button" class="mini" aria-label="Jump to the latest comment" onClick=${jump}><span class="wide-only">jump to </span>latest ↓</button>`}`}
    </div>
    ${error && m$1`<p class="task-thread-error" role="alert">${error}</p>`}
    ${comments === null && !error && m$1`<p class="task-thread-empty">Loading…</p>`}
    ${comments?.length === 0 && m$1`<p class="task-thread-empty">No comments yet.</p>`}
    ${newest && m$1`<ol class="task-thread-list" ref=${list}>
      ${threadRows(comments, seen, now).map((row) => row.day ? m$1`<li key=${`day ${row.day}`} class="thread-day"><span>${row.day}</span></li>` : row.fresh ? m$1`<li key="new" class="thread-day thread-new"><span>new</span></li>` : row.ping ? m$1`<li key=${row.ping.id} data-comment-id=${row.ping.id} tabindex="-1" class="task-comment ping"><span class="task-comment-kind">ping</span> you asked for an update · ${rel(row.ping.created_at, now)}</li>` : m$1`<${Group} key=${row.comments[0].id} row=${row} ...${group} />`)}
    </ol>`}
  </section>`;
}
function TaskCommentForm({ task: t, thread, teamName }) {
	const [draft, setDraft] = d("");
	const [status, setStatus] = d("");
	const [kind, setKind] = d(null);
	const options = choices(thread.readers, {
		assignee: t.assignee,
		team: teamName
	});
	const to = options.find((o) => o.kind === kind) || options[0];
	const attempt = A(null);
	const post = async () => {
		setStatus("Posting…");
		const body = {
			body: draft.trim(),
			to: to.kind
		};
		const key = JSON.stringify(body);
		if (attempt.current?.key !== key) attempt.current = {
			key,
			id: newClientId()
		};
		const res = await api(`/tasks/${t.id}/comments`, { json: {
			...body,
			client_id: attempt.current.id
		} });
		if (!res.ok || res.body?.ok !== true) {
			if (!res.ok && res.body?.detail?.error) setStatus(`Not posted: ${res.error}. Draft kept.`);
			else {
				setStatus("Unknown whether it was posted; draft kept. Posting the same text again adds and sends nothing twice.");
				await thread.load();
			}
			return false;
		}
		attempt.current = null;
		setDraft("");
		setKind(null);
		setStatus(deliveryText(res.body.deliveries));
		await thread.load();
	};
	const text = useTextForm({
		place: `comment:${t.id}`,
		fields: [{
			value: draft,
			set: setDraft,
			what: "the comment"
		}],
		ready: (live) => !!draft.trim() || live === 0,
		submit: post,
		waiting: "Transcribing, then posting…",
		failed: "Not posted; draft kept."
	});
	const who = to.names.length > 1 ? ` to ${to.names.length} agents` : to.names.length ? ` to ${to.names[0]}` : "";
	return m$1`<form class="text-form task-thread-form" ...${text.props}>
    <div class="text-field">
      <textarea aria-label=${`Comment on task #${t.id}`} rows="2" title="Shift + Enter for a new line"
        placeholder=${`Comment${who} · Enter to post`} ...${text.field(0)} />
      ${text.mic(0)}
    </div>
    ${text.recordings()}
    <div class="task-thread-actions">
      <label class="comment-to">to <select aria-label="Who gets this comment" value=${to.kind} disabled=${text.locked}
        title=${to.names.join(", ")} onChange=${(e) => text.edit(setKind)(e.target.value)}>
        ${options.map((o) => m$1`<option value=${o.kind}>${o.label}</option>`)}
      </select></label>
      <button class="act" disabled=${!text.canSubmit}>${text.busy ? "posting…" : text.pending ? "transcribing…" : to.names.length > 1 ? `post to ${to.names.length}` : "post"}</button>
    </div>
    <p class="text-form-status" role="status">${text.note || status}</p>
  </form>`;
}
var nowSeconds$1 = () => Date.now() / 1e3;
function taskHolder(t, teams, liveIds) {
	const name = t.assignee || (teams || []).find((x) => x.id === t.team_id)?.queen;
	if (!name) return void 0;
	return {
		name,
		online: liveIds ? liveIds.includes(name) : void 0
	};
}
function quietHint(t, now = nowSeconds$1()) {
	if (t.status !== "picked_up") return "";
	const hours = (now - Math.max(t.updated_at || 0, t.last_reply_at || 0)) / 3600;
	return hours >= 4 ? `no update for ${Math.floor(hours)}h` : "";
}
function TaskPing({ task: t, holder, knownPingAt, onPinged }) {
	const [busy, setBusy] = d(false);
	const [refused, setRefused] = d(null);
	const [status, setStatus] = d("");
	const [sentAt, setSentAt] = d(0);
	if (t.status !== "picked_up") return null;
	const now = nowSeconds$1();
	const hint = quietHint(t, now);
	const lastPing = Math.max(t.last_ping_at || 0, knownPingAt || 0, sentAt);
	const pingedAgo = lastPing && now - lastPing < 600 ? rel(lastPing, now) : "";
	const refusal = refused && now - refused.at < 60 ? refused.text : "";
	const label = busy ? "pinging…" : pingedAgo ? `pinged ${pingedAgo}` : holder?.online === false ? `${holder.name} offline` : refusal || "ping for update";
	const ping = async () => {
		setBusy(true);
		setStatus("");
		setRefused(null);
		try {
			const res = await api(`/tasks/${t.id}/ping`, { json: {} });
			if (res.ok && res.body?.ok === true) {
				setSentAt(res.body.comment.created_at);
				const d = res.body.delivery;
				if (!d.ok) setStatus(d.status === "unknown" ? `Unknown whether ${d.recipient} got the ping.` : d.status === "held" ? `Ping saved; the hub delivers it when ${d.recipient} is ready.` : `Ping saved, but not delivered to ${d.recipient}.`);
			} else if (res.status === 409 || res.status === 429) {
				const detail = res.body?.detail || {};
				if (res.status === 429) setSentAt(detail.last_ping_at || nowSeconds$1());
				else setRefused({
					text: detail.error || "cannot ping",
					at: nowSeconds$1()
				});
				return;
			} else if (res.status && res.status < 500 && res.body?.detail?.error) {
				setStatus(`Not pinged: ${res.error}.`);
				return;
			} else setStatus("Unknown whether the ping went out; check the thread.");
			await onPinged?.();
		} finally {
			setBusy(false);
		}
	};
	const blocked = busy || Boolean(pingedAgo) || holder?.online === false || Boolean(refusal);
	return m$1`<span class="task-ping">
    ${hint && m$1`<span class="task-quiet" title="No task change and no post from its holder on the thread">${hint}</span>`}
    <button type="button" class="mini" disabled=${blocked} onClick=${ping}
      title=${blocked ? "" : `Ask ${holder?.name || "its holder"} to post a status update on this task's thread`}>${label}</button>
    ${status && m$1`<span class="task-action-error" role="status">${status}</span>`}
  </span>`;
}
//#endregion
//#region web/src/task-details.js
var fmtDate = (ts) => (/* @__PURE__ */ new Date(ts * 1e3)).toLocaleString([], {
	month: "short",
	day: "numeric",
	hour: "2-digit",
	minute: "2-digit"
});
function taskFields(t, teams) {
	return {
		title: t.title || "",
		description: t.description || "",
		note: t.note || "",
		assignee: t.assignee || "",
		worktree: t.worktree || "",
		team: (teams || []).find((x) => x.id === t.team_id)?.name || ""
	};
}
var nowSeconds = () => Date.now() / 1e3;
var plainLabel = (id) => id;
function TaskMeta({ task: t, fields: f, re, now = nowSeconds() }) {
	return m$1`<div class="h-meta">
      <span title=${fmtDate(t.created_at)}>created ${fmtDate(t.created_at)}</span>
      ${t.status === "done" ? m$1`<span title=${`last updated ${fmtDate(t.updated_at)}`}>closed ${fmtDate(t.updated_at)} · ${rel(t.updated_at, now)}</span>` : m$1`<span>updated ${rel(t.updated_at, now)}</span>`}
      ${f.team && m$1`<span>team ${hl(f.team, re)}</span>`}
      ${f.worktree && m$1`<span class="h-wt" title=${f.worktree}>${hl(f.worktree, re)}</span>`}
    </div>`;
}
function commentSummary(t, now = nowSeconds()) {
	return t.comment_count > 0 ? `${plural(t.comment_count, "comment")} · latest ${rel(t.last_comment_at, now)}` : "";
}
var PageState = X(null);
var plainClick = (e) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
function TaskDetails({ task: t, fields: f, re, now, close, agentLabel, holder, comment = null }) {
	const ref = A(null);
	const state = x(PageState);
	const agents = state?.recipients || [], teams = state?.teams || [];
	const names = agents.map((a) => a.user_id).filter(isAgent);
	const thread = useTaskThread(t, `${names} / ${teams.find((x) => x.id === t.team_id)?.members || []}`);
	const leave = (e) => {
		const link = e.target.closest?.("a[href^=\"#/\"]");
		if (link && !e.defaultPrevented && !link.classList.contains("task-ref") && plainClick(e)) ref.current.close();
	};
	return m$1`<${Dialog} dialogRef=${ref} className="task-details" labelledBy=${`task-details-title-${t.id}`} onClose=${close}>
    <header class="task-details-header">
      <span class="tid">#${t.id}</span>
      <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
      <button type="button" class="mini" autofocus onClick=${() => ref.current.close()}>close</button>
    </header>
    <div class="task-details-body" tabindex="0" onClick=${leave}>
      <div class="task-details-top">
        <h2 id=${`task-details-title-${t.id}`}>${hl(f.title, re)}</h2>
        <div class="task-facts">
          ${t.assignee ? m$1`<span class="task-holder"><${AgentFace} name=${t.assignee} agents=${agents} />
              <a class="agent-link" href=${focusHash(t.assignee)}>${hl(agentLabel(t.assignee), re)}</a><${Crown} teams=${teams} user=${t.assignee} /></span>` : m$1`<span class="task-unassigned">unassigned</span>`}
          ${f.team && m$1`<span>team <a class="agent-link" href=${boardHash(t.team_id)}>${hl(f.team, re)}</a></span>`}
          <span>created ${fmtDate(t.created_at)}</span>
          ${t.status === "done" ? m$1`<span title=${`last updated ${fmtDate(t.updated_at)}`}>closed ${fmtDate(t.updated_at)} · ${rel(t.updated_at, now)}</span>` : m$1`<span title=${fmtDate(t.updated_at)}>updated ${rel(t.updated_at, now)}</span>`}
          <${TaskPing} task=${t} holder=${holder} onPinged=${() => thread.load()}
            knownPingAt=${Math.max(0, ...(thread.comments || []).filter((c) => c.kind === "ping").map((c) => c.created_at))} />
        </div>
        ${f.worktree && m$1`<div class="h-wt" title="Worktree">${hl(f.worktree, re)}</div>`}
      </div>
      ${f.description && m$1`<div class="task-details-text prose"><${Prose} text=${f.description} names=${names} re=${re} /></div>`}
      <${AttachmentList} files=${t.attachments} />
      ${f.note && m$1`<section class="task-verify">
        <h3>How to verify</h3>
        <div class="task-details-text prose"><${Prose} text=${f.note} names=${names} re=${re} /></div>
      </section>`}
      <${TaskThread} task=${t} thread=${thread} now=${now} names=${names} agents=${agents} teams=${teams} target=${comment} />
    </div>
    <${TaskCommentForm} task=${t} thread=${thread} teamName=${f.team} />
  </${Dialog}>`;
}
function TaskOpener({ task, teams, fields, re, now, agentLabel = plainLabel, holder, className = "", children }) {
	const [open, setOpen] = d(false);
	return m$1`<${S}>
    <button type="button" class=${`task-open ${className}`} aria-haspopup="dialog" title=${`Open task #${task.id}`}
      onClick=${(e) => {
		e.currentTarget.focus();
		setOpen(true);
	}}><span class="task-open-label">${children}</span></button>
    ${open && m$1`<${TaskDetails} task=${task} fields=${fields || taskFields(task, teams)} re=${re}
      now=${now ?? nowSeconds()} agentLabel=${agentLabel} holder=${holder} close=${() => setOpen(false)} />`}
  </${S}>`;
}
function TaskRefDialog({ id, comment = null, state, close }) {
	const live = (state.tasks || []).find((t) => t.id === id);
	const [fetched, setFetched] = d(null);
	h(() => {
		if (live) return;
		let on = true;
		api(`/tasks/${id}`).then(({ ok, body }) => {
			if (!on) return;
			if (ok && body?.task) setFetched(body.task);
			else {
				close();
				location.hash = taskHref(id);
			}
		});
		return () => {
			on = false;
		};
	}, [id, !!live]);
	const t = live || fetched;
	if (!t) return null;
	const liveIds = (state.recipients || []).filter((r) => r.pane_alive).map((r) => r.user_id);
	return m$1`<${TaskDetails} task=${t} fields=${taskFields(t, state.teams)} now=${state.now ?? nowSeconds()}
    agentLabel=${plainLabel} holder=${taskHolder(t, state.teams, liveIds)} comment=${comment} close=${close} />`;
}
//#endregion
//#region web/src/agent-counts.js
function agentCounts(agentCount, recipients, selected) {
	const live = new Set(recipients.filter((r) => r.pane_alive).map((r) => r.user_id));
	const counts = new Map([...agentCount].filter(([a]) => live.has(a) || a === selected));
	if (selected && !counts.has(selected)) counts.set(selected, 0);
	return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
//#endregion
//#region web/src/agent-filter.js
var GAP$1 = 6;
var EDGE = 8;
var ROOM = 300;
function AgentFilter({ agents, counts, total, selected, heading, teams, agentLabel, pick }) {
	const [open, setOpen] = d(false);
	const [query, setQuery] = d("");
	const [active, setActive] = d(null);
	const button = A(null), dialog = A(null), field = A(null), list = A(null);
	const kept = A([]);
	const pressedOutside = A(false);
	const words = searchWords(query);
	if (open) {
		for (const [a] of agents) if (!kept.current.includes(a)) kept.current.push(a);
	}
	const rows = !open ? [] : [...words.length ? [] : [["", total]], ...kept.current.filter((a) => words.every((w) => agentLabel(a).toLowerCase().includes(w))).map((a) => [a, counts.get(a) || 0])];
	const at = Math.max(0, rows.findIndex(([a]) => a === active));
	const activeId = rows.length ? `h-agent-row-${at}` : void 0;
	const show = () => {
		kept.current = agents.map(([a]) => a);
		setQuery("");
		setActive(selected);
		setOpen(true);
	};
	const close = () => dialog.current.close();
	const choose = (a) => {
		close();
		if (a !== selected) pick(a);
	};
	_(() => {
		if (!open) return;
		const fit = () => {
			const box = button.current.getBoundingClientRect();
			const view = window.visualViewport;
			const [top, left] = [view.offsetTop + EDGE, view.offsetLeft + EDGE];
			const [bottom, right] = [view.offsetTop + view.height - EDGE, view.offsetLeft + view.width - EDGE];
			const below = Math.max(top, box.bottom + GAP$1), above = Math.min(bottom, box.top - GAP$1);
			const under = bottom - below, over = above - top;
			const style = dialog.current.style;
			const width = Math.min(340, right - left);
			style.width = `${width}px`;
			style.left = `${Math.max(left, Math.min(box.left, right - width))}px`;
			style.top = style.bottom = "auto";
			if (under >= ROOM || under >= over && under >= bottom - top - 2 * GAP$1) {
				style.top = `${below}px`;
				style.maxHeight = `${Math.min(under, 480)}px`;
			} else if (over >= ROOM) {
				style.bottom = `${document.documentElement.clientHeight - above}px`;
				style.maxHeight = `${Math.min(over, 480)}px`;
			} else {
				style.top = `${top}px`;
				style.maxHeight = `${bottom - top}px`;
			}
		};
		button.current.focus();
		dialog.current.showModal();
		fit();
		(matchMedia("(pointer: coarse)").matches ? list : field).current.focus();
		const view = window.visualViewport;
		view.addEventListener("resize", fit);
		view.addEventListener("scroll", fit);
		document.addEventListener("scroll", fit, true);
		return () => {
			view.removeEventListener("resize", fit);
			view.removeEventListener("scroll", fit);
			document.removeEventListener("scroll", fit, true);
		};
	}, [open]);
	_(() => {
		if (open) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
	}, [
		open,
		active,
		query
	]);
	const onKey = (e) => {
		e.stopPropagation();
		if (e.isComposing) return;
		const step = {
			ArrowDown: 1,
			ArrowUp: -1
		}[e.key];
		if (e.key === "Escape") {
			e.preventDefault();
			close();
		} else if (step && rows.length) {
			e.preventDefault();
			setActive(rows[(at + step + rows.length) % rows.length][0]);
		} else if (e.key === "Enter" && rows.length) {
			e.preventDefault();
			choose(rows[at][0]);
		}
	};
	const name = selected ? agentLabel(selected) : "all";
	return m$1`<div class="h-agentfilter">
    <button type="button" ref=${button} class=${`h-chip h-agentbutton ${selected ? "on" : ""}`}
      aria-haspopup="dialog" aria-expanded=${open} title=${selected ? `Only ${name}'s tasks` : "Show only one agent's tasks"}
      onClick=${show}><span class="h-agentbutton-name">agent: ${name}</span><span aria-hidden="true">▾</span></button>
    ${selected && m$1`<button type="button" class="h-chip h-agentclear" aria-label=${`Clear the agent filter (${name})`} title="Show all agents"
      onClick=${() => {
		pick("");
		button.current.focus();
	}}>×</button>`}
    <dialog ref=${dialog} class="h-agentlist" aria-label="Filter by agent" onKeyDown=${onKey}
      onClose=${() => setOpen(false)}
      onPointerDown=${(e) => {
		pressedOutside.current = e.target === dialog.current;
	}}
      onClick=${(e) => {
		if (pressedOutside.current && e.target === dialog.current) close();
	}}>
      <div class="h-agentlist-body">
        <input ref=${field} type="search" placeholder="find an agent…" aria-label="Find an agent" autocomplete="off" spellcheck=${false}
          role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="h-agent-rows" aria-activedescendant=${activeId}
          value=${query} onInput=${(e) => {
		setQuery(e.target.value);
		setActive(null);
	}} />
        <div class="h-label" id="h-agent-heading">${heading}</div>
        <div ref=${list} id="h-agent-rows" class="h-agentrows" role="listbox" tabindex="-1"
          aria-labelledby="h-agent-heading" aria-activedescendant=${activeId}>
          ${rows.map(([a, n], i) => m$1`<div key=${a || "all agents"} id=${`h-agent-row-${i}`} role="option"
            class=${`h-agentrow ${i === at ? "active" : ""} ${a === selected ? "on" : ""}`} aria-selected=${a === selected}
            style=${a ? `--hue: hsl(${hue(a)} 42% 58%)` : ""} onClick=${() => choose(a)}>
            <span class="h-agentrow-name">${a ? agentLabel(a) : "all agents"}</span>${a && m$1`<${Crown} teams=${teams} user=${a} />`}
            <span class="n">${n}<span class="sr-only"> tasks</span></span></div>`)}
        </div>
        ${rows.length === 0 && m$1`<p class="h-noagent" role="status">No agent matches.</p>`}
      </div>
    </dialog>
  </div>`;
}
//#endregion
//#region web/src/task-status.js
function VerificationForm({ taskId, complete, cancel }) {
	const [note, setNote] = d("");
	const text = useTextForm({
		place: `verify:${taskId}`,
		fields: [{
			value: note,
			set: setNote,
			what: "the verification note"
		}],
		ready: (live) => !!note.trim() || live === 0,
		submit: () => complete(note.trim()),
		waiting: "Transcribing, then completing the task…",
		failed: "Task not completed; note kept."
	});
	return m$1`<form class="text-form task-verification" ...${text.props}>
    <div class="text-form-heading">Verification note</div>
    <div class="text-field">
      <textarea aria-label=${`Verification note for task #${taskId}`} rows="3" autofocus
        placeholder="How to use or verify the result, and where to look." ...${text.field(0)} />
      ${text.mic(0)}
    </div>
    ${text.recordings()}
    <div class="text-form-actions">
      <span class="text-form-hint">Enter to complete · ${ENTER_HINT}</span>
      <button type="button" class="mini" disabled=${text.locked} onClick=${() => {
		text.drop();
		cancel();
	}}>cancel</button>
      <button class="mini" disabled=${!text.canSubmit}>${text.busy ? "updating…" : text.pending ? "transcribing…" : "complete task"}</button>
    </div>
    ${text.note && m$1`<p class="text-form-status" role="status">${text.note}</p>`}
  </form>`;
}
function TaskStatusActions({ task, refresh }) {
	const [editing, setEditing] = d(false);
	const [busy, setBusy] = d(false);
	const [error, setError] = d("");
	const change = async (patch) => {
		setBusy(true);
		setError("");
		try {
			const result = await patchTask(task.id, patch);
			if (!result.ok) {
				setError(result.error);
				return false;
			}
			setEditing(false);
			await refresh();
		} catch {
			setError("Could not update the task. Try again.");
			return false;
		} finally {
			setBusy(false);
		}
	};
	const complete = (note) => note ? change({
		status: "done",
		note
	}) : setEditing(true);
	return m$1`<div class=${`task-status-actions ${editing ? "editing" : ""}`}>
    ${task.status === "done" ? m$1`<button type="button" class="mini" disabled=${busy}
          onClick=${() => change({ status: task.assignee || task.team_id ? "picked_up" : "open" })}>reopen</button>` : m$1`${task.status === "open" && m$1`<button type="button" class="mini"
          disabled=${busy || !(task.assignee || task.team_id)}
          title=${task.assignee || task.team_id ? "Start work on this task" : "Assign this task first"}
          onClick=${() => change({ status: "picked_up" })}>start work</button>`}
        ${!editing && m$1`<button type="button" class="mini" disabled=${busy}
          onClick=${() => complete((task.note || "").trim())}>${busy ? "updating…" : "complete task"}</button>`}`}
    ${editing && task.status !== "done" && m$1`<${VerificationForm} taskId=${task.id} complete=${complete}
      cancel=${() => {
		setEditing(false);
		setError("");
	}} />`}
    ${error && m$1`<span class="task-action-error" role="alert">${error}</span>`}
  </div>`;
}
//#endregion
//#region web/src/task-assign.js
function TaskAssign({ task: t, teams, agentIds, live = agentIds, refresh }) {
	const [error, setError] = d("");
	const assign = async (e) => {
		const result = await assignTask(t.id, e.target.value);
		setError(result.ok ? "" : result.error);
		if (result.ok) refresh();
	};
	const ids = t.assignee && !agentIds.includes(t.assignee) ? agentIds.concat(t.assignee) : agentIds;
	return m$1`<${S}><select title="assignee" aria-label=${`Assign task #${t.id}`} value=${taskTarget(t)} disabled=${t.status === "done"} onChange=${assign}>
      <option value="">unassigned</option>
      ${teams?.length > 0 && m$1`<optgroup label="teams">${teams.map((x) => m$1`<option key=${x.id} value=${`t:${x.id}`}>${teamOption(x)}</option>`)}</optgroup>`}
      ${ids.map((a) => m$1`<option key=${a} value=${a}>${a}${queenSuffix(teams, a)}${live.includes(a) ? "" : " (stopped)"}</option>`)}
    </select>
    ${error && m$1`<span class="task-action-error" role="alert">${error}</span>`}</${S}>`;
}
function TaskAssignButton(props) {
	const [open, setOpen] = d(false);
	const box = A(null);
	h(() => {
		if (!open) return;
		const menu = box.current.querySelector("select");
		menu.focus();
		try {
			menu.showPicker?.();
		} catch {}
	}, [open]);
	if (!open) return m$1`<button type="button" class="mini" aria-label=${`Assign task #${props.task.id}`} onClick=${() => setOpen(true)}>assign</button>`;
	return m$1`<span class="task-assign" ref=${box}><${TaskAssign} ...${props} /></span>`;
}
//#endregion
//#region web/src/task-trash.js
async function trashTask(task) {
	if (!await confirmDialog(`Permanently trash task #${task.id}: ${task.title}? This cannot be undone. Agent conversations and working files are kept.`)) return false;
	const res = await api(`/tasks/${task.id}`, { method: "DELETE" });
	if (!res.ok) throw new Error(res.status ? `Could not trash task: ${res.error}.` : "Trash not confirmed.");
	return true;
}
function TaskTrash({ task, refresh, onDeleted }) {
	const [busy, setBusy] = d(false);
	const [error, setError] = d("");
	const remove = async () => {
		setBusy(true);
		setError("");
		try {
			if (!await trashTask(task)) return;
			onDeleted?.();
			refresh();
		} catch (err) {
			setError(`${err.message} Refresh to check the task before retrying.`);
		} finally {
			setBusy(false);
		}
	};
	return m$1`<span class="task-trash"><button type="button" class="mini danger" disabled=${busy}
    title=${`Permanently trash task #${task.id}`} onClick=${remove}>${busy ? "trashing…" : "⌫ trash"}</button>
    ${error && m$1`<span role="alert" class="tnote-err">${error}</span>`}</span>`;
}
//#endregion
//#region web/src/task-search.js
var CH = "[\\p{L}\\p{N}]";
var START = `(?<!${CH})`;
var END = `(?!${CH})`;
var GAP = "[^\\p{L}\\p{N}]+";
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var wordsOf = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
function wordPattern(w) {
	return w.length < 3 ? `${START}${escapeRe(w)}s?${END}` : `${START}${escapeRe(w)}${CH}*`;
}
function phrasePattern(words) {
	return `${START}${words.map(escapeRe).join(GAP)}${END}`;
}
function textTerm(words) {
	if (!words.length) return null;
	const source = words.length === 1 ? wordPattern(words[0]) : phrasePattern(words);
	return {
		kind: "text",
		source,
		re: new RegExp(source, "iu")
	};
}
function refTerm(source, id = null) {
	return {
		kind: "ref",
		source,
		id,
		re: new RegExp(source, "iu")
	};
}
function parseQuery(query) {
	const terms = [];
	for (const m of query.matchAll(/"([^"]*)"?|(\S+)/g)) {
		if (m[1] !== void 0) {
			const t = textTerm(wordsOf(m[1]));
			if (t) terms.push(t);
			continue;
		}
		const tok = m[2];
		const id = /^#(\d+)$/.exec(tok);
		if (id) {
			terms.push({
				kind: "id",
				id: Number(id[1])
			});
			continue;
		}
		if (/^\d+$/.test(tok)) {
			terms.push(refTerm(`(?<!\\p{N})${tok}(?!\\p{N})`, Number(tok)));
			continue;
		}
		if (tok.includes("/")) {
			terms.push(refTerm(escapeRe(tok)));
			continue;
		}
		const t = textTerm(wordsOf(tok));
		if (t) terms.push(t);
	}
	return terms;
}
function pickedTask(terms, tasks) {
	if (terms.length !== 1) return null;
	const id = terms[0].id;
	return id === void 0 || id === null ? null : tasks.find((t) => t.id === id) || null;
}
var PRIMARY = [
	"title",
	"assignee",
	"team",
	"status",
	"agent"
];
function rankRecord(rec, terms, { descriptions = false } = {}) {
	const f = rec.fields;
	const hit = (re, names) => names.some((n) => f[n] && re.test(f[n]));
	const secondary = descriptions ? ["note", "description"] : ["note"];
	const rest = Object.keys(f).filter((n) => !PRIMARY.includes(n));
	let rank = 0;
	for (const t of terms) {
		if (t.kind === "id") {
			if (rec.id !== t.id) return null;
			continue;
		}
		if (t.id != null && rec.id === t.id) continue;
		if (hit(t.re, PRIMARY)) continue;
		if (!hit(t.re, t.kind === "ref" ? rest : secondary)) return null;
		rank = 1;
	}
	return rank;
}
function markPattern(terms) {
	const parts = terms.filter((t) => t.source).map((t) => t.source);
	return parts.length ? new RegExp(`((?:${parts.join(")|(?:")}))`, "giu") : null;
}
//#endregion
//#region web/src/history.js
var HISTORY_ROUTE = "#/tasks";
var LINES_KEY = "agent-swarm.history.statusLines";
var readLines = () => readStored(LINES_KEY) === "1";
var saveLines = (on) => writeStored(LINES_KEY, on ? "1" : "0");
var DESC_KEY = "agent-swarm.history.descriptions";
var readDesc = () => readStored(DESC_KEY) === "1";
var saveDesc = (on) => writeStored(DESC_KEY, on ? "1" : "0");
var GROUP_KEY = "agent-swarm.history.groupByTeam";
var readGroup = () => readStored(GROUP_KEY) !== "0";
var saveGroup = (on) => writeStored(GROUP_KEY, on ? "1" : "0");
var OPEN_KEY = "agent-swarm.history.openTeams";
var readOpened = () => {
	const keys = readJSON(OPEN_KEY, []);
	return new Set(Array.isArray(keys) ? keys.filter((k) => typeof k === "string") : []);
};
var STATUSES = [
	["", "all"],
	["open", "open"],
	["picked_up", "picked up"],
	["done", "done"]
];
function historyHash({ q = "", status = "", agent = "", sort = "newest", teamId = null } = {}) {
	const p = new URLSearchParams();
	if (q) p.set("q", q);
	if (status) p.set("status", status);
	if (agent) p.set("agent", agent);
	if (teamId !== null) p.set("team", teamId);
	if (sort === "oldest") p.set("sort", "oldest");
	const s = p.toString();
	return s ? `${HISTORY_ROUTE}?${s}` : HISTORY_ROUTE;
}
function parseHash(hash) {
	const i = hash.indexOf("?");
	const p = new URLSearchParams(i < 0 ? "" : hash.slice(i + 1));
	const team = p.get("team") || "";
	return {
		q: p.get("q") || "",
		status: p.get("status") || "",
		agent: p.get("agent") || "",
		teamId: /^[1-9]\d*$/.test(team) && Number.isSafeInteger(Number(team)) ? Number(team) : null,
		sort: p.get("sort") === "oldest" ? "oldest" : "newest"
	};
}
function taskRecords(tasks, teams) {
	return tasks.map((t) => ({
		key: `task:${t.id}`,
		kind: "task",
		id: t.id,
		status: t.status,
		ts: t.created_at,
		agents: t.assignee ? [t.assignee] : [],
		fields: taskFields(t, teams),
		src: t
	}));
}
function statusRecords(recipients) {
	return (recipients || []).flatMap((r) => (r.summaries || []).map((s, i) => ({
		key: `status:${r.user_id}:${s.ts}:${i}`,
		kind: "status",
		ts: s.ts,
		agents: [r.user_id],
		fields: {
			status: s.text,
			agent: r.user_id
		},
		src: {
			...s,
			user_id: r.user_id,
			current: !r.archive_id && i === 0
		}
	})));
}
var CLIP = 220;
function excerpt(text, re) {
	if (text.length <= CLIP) return text;
	let start = 0;
	if (re) {
		re.lastIndex = 0;
		const m = re.exec(text);
		re.lastIndex = 0;
		if (m && m.index > CLIP - 60) start = Math.max(0, m.index - 70);
	}
	const end = Math.min(text.length, start + CLIP);
	return `${start > 0 ? "…" : ""}${text.slice(start, end).trimEnd()}${end < text.length ? "…" : ""}`;
}
function Clipped({ label, text, re }) {
	const [open, setOpen] = d(false);
	if (!text) return null;
	const long = text.length > CLIP;
	return m$1`<div class="h-field">
    ${label && m$1`<span class="h-label">${label}</span>`}
    <span class="h-text">${hl(open || !long ? text : excerpt(text, re), re)}</span>
    ${long && m$1` <button type="button" class="h-more" onClick=${() => setOpen(!open)}>${open ? "less" : "more"}</button>`}
  </div>`;
}
function TaskEdit({ task, refresh, done }) {
	const [title, setTitle] = d(task.title);
	const [description, setDescription] = d(task.description || "");
	const [error, setError] = d("");
	const save = async () => {
		setError("");
		const result = await patchTask(task.id, {
			title,
			description
		});
		if (!result.ok) {
			setError(result.error);
			return false;
		}
		done();
		await refresh();
	};
	const text = useTextForm({
		place: `task-edit:${task.id}`,
		fields: [{
			value: title,
			set: setTitle,
			what: "the title",
			oneLine: true
		}, {
			value: description,
			set: setDescription,
			what: "the description"
		}],
		ready: (live) => !!title.trim() || live === 0,
		submit: save,
		waiting: "Transcribing, then saving…",
		failed: "Not saved; your changes are kept here."
	});
	return m$1`<form class="text-form h-edit" ...${text.props}>
    <div class="text-field">
      <input aria-label="Title" placeholder="Title" required=${text.active !== 0} autofocus ...${text.field(0)} />
      ${text.mic(0)}
    </div>
    <div class="text-field">
      <textarea aria-label="Description" rows="5" placeholder="Description (optional)" ...${text.field(1)} />
      ${text.mic(1)}
    </div>
    ${text.recordings()}
    <div class="text-form-actions">
      <span class="text-form-hint">Enter to save · ${ENTER_HINT}</span>
      <button type="button" class="mini" disabled=${text.locked} onClick=${() => {
		text.drop();
		done();
	}}>cancel</button>
      <button type="submit" class="mini" disabled=${!text.canSubmit}>${text.busy ? "saving…" : text.pending ? "transcribing…" : "save"}</button>
    </div>
    ${text.note && m$1`<p class="text-form-status" role="status">${text.note}</p>`}
    ${error && m$1`<span class="task-action-error" role="alert">${error}</span>`}
  </form>`;
}
function TaskTile({ rec, re, now, teams, liveIds, filterAgent, refresh, agentLabel, inGroup }) {
	const t = rec.src;
	const compact = inGroup && t.status === "done" && !re;
	const f = rec.fields;
	const [editing, setEditing] = d(false);
	if (editing) return m$1`<article class=${`htile ${t.status}`}>
      <div class="h-title"><span class="h-id">#${t.id}</span> editing</div>
      <${TaskEdit} task=${t} refresh=${refresh} done=${() => setEditing(false)} />
    </article>`;
	return m$1`<article class=${`htile ${t.status}${compact ? " compact" : ""}`}>
    <div class="h-who">
      ${t.assignee ? m$1`<${Avatar} name=${t.assignee} size="tiny" />
          <a class="agent-link h-agent" href=${focusHash(t.assignee)}
            title=${`Open ${agentLabel(t.assignee)}`}>${hl(agentLabel(t.assignee), re)}</a><${Crown} teams=${teams} user=${t.assignee} />
          <button type="button" class="h-only" onClick=${() => filterAgent(t.assignee)}
            title=${`Show only ${t.assignee}'s tasks`} aria-label=${`Show only ${t.assignee}'s tasks`}>⌕</button>` : m$1`<span class="h-noagent">unassigned</span>`}
      <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
    </div>
    <div class="h-title"><${TaskOpener} task=${t} fields=${f} re=${re} now=${now} agentLabel=${agentLabel}
      holder=${taskHolder(t, teams, liveIds)}>
      <span class="h-id">#${t.id}</span> ${hl(f.title, re)}</${TaskOpener}></div>
    ${!compact && m$1`<${Clipped} text=${f.description} re=${re} />
    <${AttachmentList} files=${t.attachments} />
    <${Clipped} label="how to verify" text=${f.note} re=${re} />`}
    <${TaskMeta} task=${t} fields=${inGroup ? {
		...f,
		team: ""
	} : f} re=${re} now=${now} />
    <div class="h-actions">
      <button type="button" class="mini" onClick=${() => setEditing(true)}
        aria-label=${`Edit task #${t.id}`}>edit</button>
      ${t.status !== "done" && m$1`<${TaskAssignButton} task=${t} teams=${teams} agentIds=${liveIds} refresh=${refresh} />`}
      <${TaskStatusActions} task=${t} refresh=${refresh} />
      <${TaskTrash} task=${t} refresh=${refresh} />
    </div>
  </article>`;
}
function StatusTile({ rec, re, now, teams, filterAgent, agentLabel }) {
	const s = rec.src;
	return m$1`<article class="htile status-line">
    <div class="h-who">
      <${Avatar} name=${s.user_id} size="tiny" />
      <a class="agent-link h-agent" href=${focusHash(s.user_id)}
        title=${`Open ${agentLabel(s.user_id)}`}>${hl(agentLabel(s.user_id), re)}</a><${Crown} teams=${teams} user=${s.user_id} />
      <button type="button" class="h-only" onClick=${() => filterAgent(s.user_id)}
        title=${`Show only ${s.user_id}`} aria-label=${`Show only ${s.user_id}`}>⌕</button>
      <span class="pill statusline">${s.current ? "status now" : "status"}</span>
    </div>
    <div class="h-title">${hl(s.text, re)}</div>
    <div class="h-meta">
      <span title=${fmtDate(s.ts)}>${fmtDate(s.ts)} · ${rel(s.ts, now)}</span>
      <span>${SUMMARY_SOURCE[s.source] || s.source}</span>
    </div>
  </article>`;
}
var TILE = {
	task: TaskTile,
	status: StatusTile
};
var HISTORY_PAGE_SIZE = 50;
var PART_FIRST = 5;
var PART_MORE = 20;
var CARD_ACTIVE = 4;
var OTHER = "other";
function teamGroups(records, shown, teams, recipients) {
	const known = new Set((teams || []).map((t) => t.id));
	const agentTeam = new Map((recipients || []).map((r) => [r.user_id, r.team_id]));
	const keyOf = (r) => {
		const id = r.kind === "task" ? r.src.team_id : agentTeam.get(r.agents[0]);
		return known.has(id) ? `team:${id}` : OTHER;
	};
	const groups = [...(teams || []).map((t) => ({
		key: `team:${t.id}`,
		name: t.name,
		queen: t.queen || ""
	})), {
		key: OTHER,
		name: "Other",
		queen: ""
	}].map((g) => ({
		...g,
		counts: {
			open: 0,
			picked_up: 0,
			done: 0
		},
		working: [],
		active: [],
		done: [],
		lines: []
	}));
	const byKey = new Map(groups.map((g) => [g.key, g]));
	for (const r of records) {
		const g = byKey.get(keyOf(r));
		if (r.status in g.counts) g.counts[r.status] += 1;
		if (r.status === "picked_up") g.working.push(r);
	}
	for (const r of shown) {
		const g = byKey.get(keyOf(r));
		(r.kind !== "task" ? g.lines : r.status === "done" ? g.done : g.active).push(r);
	}
	for (const g of groups) g.active.sort((a, b) => (b.status === "picked_up") - (a.status === "picked_up"));
	return groups;
}
var COUNT_WORDS = [
	["picked_up", "in progress"],
	["open", "open"],
	["done", "done"]
];
function TeamCard({ group: g, open, toggle, filtered, bodyId, re, now, teams, liveIds, agentLabel }) {
	const matches = g.active.length + g.done.length + g.lines.length;
	return m$1`<header class="h-team-head">
    <button type="button" class="h-team-toggle" aria-expanded=${open} aria-controls=${bodyId} onClick=${toggle}>
      <span class="h-caret" aria-hidden="true">${open ? "▾" : "▸"}</span>
      <span class="h-team-name">${g.name}</span>
      ${filtered && m$1`<span class="h-team-matches">${matches} ${matches === 1 ? "match" : "matches"}</span>`}
    </button>
    ${g.queen && m$1`<span class="h-team-queen"><span class="crown" aria-hidden="true">♛</span>
      <a class="agent-link" href=${focusHash(g.queen)} title=${`Open ${agentLabel(g.queen)}, queen of ${g.name}`}>${agentLabel(g.queen)}</a></span>`}
    <div class="h-team-counts">
      ${COUNT_WORDS.map(([k, w]) => m$1`<span key=${k} class=${`h-count ${k}${g.counts[k] ? "" : " zero"}`}><b>${g.counts[k]}</b> ${w}</span>`)}
    </div>
    ${!open && m$1`<ul class="h-team-working" aria-label=${`${g.name}: in progress`}>
      ${g.working.length === 0 ? m$1`<li class="h-noagent">nothing in progress</li>` : g.working.slice(0, CARD_ACTIVE).map((r) => m$1`<li key=${r.key}>
            <${TaskOpener} task=${r.src} fields=${r.fields} re=${re} now=${now} agentLabel=${agentLabel}
              holder=${taskHolder(r.src, teams, liveIds)}><span class="h-id">#${r.id}</span> ${r.fields.title}</${TaskOpener}>
            ${r.src.assignee && m$1`<span class="h-working-who"><${Avatar} name=${r.src.assignee} size="tiny" />${agentLabel(r.src.assignee)}</span>`}
          </li>`)}
      ${g.working.length > CARD_ACTIVE && m$1`<li class="h-noagent">+${g.working.length - CARD_ACTIVE} more in progress</li>`}
    </ul>`}
  </header>`;
}
function HistoryView({ state, refresh }) {
	const [s, setS] = d(() => parseHash(location.hash));
	const [showLines, setShowLines] = d(readLines);
	const [showDesc, setShowDesc] = d(readDesc);
	const [limit, setLimit] = useKept("tasks", HISTORY_PAGE_SIZE);
	const [grouped, setGrouped] = d(readGroup);
	const [opened, setOpened] = d(readOpened);
	const [shut, setShut] = d(() => /* @__PURE__ */ new Set());
	const [groupLimit, setGroupLimit] = useKept("teamTasks", {});
	const inputRef = A(null);
	h(() => {
		const onHash = () => {
			if (!location.hash.startsWith("#/tasks")) return;
			setS(parseHash(location.hash));
			setLimit(HISTORY_PAGE_SIZE);
			setGroupLimit({});
			setShut(/* @__PURE__ */ new Set());
		};
		const onKey = (e) => {
			if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector("dialog[open]") && ![
				"INPUT",
				"SELECT",
				"TEXTAREA"
			].includes(document.activeElement.tagName)) {
				e.preventDefault();
				inputRef.current?.focus();
			}
		};
		addEventListener("hashchange", onHash);
		addEventListener("keydown", onKey);
		return () => {
			removeEventListener("hashchange", onHash);
			removeEventListener("keydown", onKey);
		};
	}, []);
	const update = (patch) => {
		const next = {
			...s,
			...patch
		};
		setS(next);
		setLimit(HISTORY_PAGE_SIZE);
		setGroupLimit({});
		setShut(/* @__PURE__ */ new Set());
		history.replaceState(history.state, "", historyHash(next));
	};
	const filterAgent = (a) => update({ agent: s.agent === a ? "" : a });
	const [allTasks, setAllTasks] = d([]);
	h(() => {
		let live = true;
		api("/tasks").then(({ ok, body }) => {
			if (live && ok && body) setAllTasks(body.tasks);
		});
		return () => {
			live = false;
		};
	}, [state.task_counts]);
	const tasks = T(() => {
		const byId = new Map(allTasks.map((t) => [t.id, t]));
		for (const t of state.tasks) byId.set(t.id, t);
		return taskRecords([...byId.values()].filter((t) => s.teamId === null || t.team_id === s.teamId).sort((a, b) => b.id - a.id), state.teams);
	}, [
		allTasks,
		state.tasks,
		state.teams,
		s.teamId
	]);
	const archives = new Map((state.retired_agents || []).map((r) => [r.archive_id, retiredLabel(r)]));
	const agentLabel = (id) => archives.get(id) || id;
	const speakers = T(() => [...state.recipients, ...(state.retired_agents || []).map((r) => ({
		...r,
		user_id: r.archive_id
	}))], [state.recipients, state.retired_agents]);
	const kept = useKeptLines(null, speakers.map((r) => `${r.user_id}:${r.summary_total}:${r.summaries?.[0]?.ts}`).join(","), true, 15e3);
	const lines = T(() => statusRecords(speakers.map((r) => kept.lines?.[r.user_id] ? {
		...r,
		summaries: mergeLines(r.summaries || [], kept.lines[r.user_id])
	} : r)), [speakers, kept.lines]);
	const terms = parseQuery(s.q);
	const re = markPattern(terms);
	const picked = pickedTask(terms, tasks);
	const linesPossible = s.teamId === null && !picked && !!(terms.length || s.agent) && !s.status;
	const withLines = linesPossible && showLines;
	const records = picked ? [picked] : withLines ? tasks.concat(lines) : tasks;
	const rank = /* @__PURE__ */ new Map();
	const textHits = !terms.length || picked ? records : records.filter((r) => {
		const n = rankRecord(r, terms, { descriptions: showDesc });
		if (n !== null) rank.set(r, n);
		return n !== null;
	});
	const hasWords = !picked && terms.some((t) => t.kind === "text");
	const descOnly = hasWords ? tasks.filter((r) => rankRecord(r, terms, { descriptions: true }) !== null && rankRecord(r, terms) === null).length : 0;
	const inStatus = (r) => !s.status || r.status === s.status;
	const hasAgent = (r) => !s.agent || r.agents.includes(s.agent);
	const lineCount = linesPossible ? lines.filter((r) => (!terms.length || rankRecord(r, terms) !== null) && hasAgent(r)).length : 0;
	const statusCount = {};
	for (const r of textHits) {
		if (!hasAgent(r)) continue;
		statusCount[""] = (statusCount[""] || 0) + 1;
		if (r.status) statusCount[r.status] = (statusCount[r.status] || 0) + 1;
	}
	const agentCount = /* @__PURE__ */ new Map();
	for (const r of textHits) {
		if (!inStatus(r)) continue;
		for (const a of r.agents) agentCount.set(a, (agentCount.get(a) || 0) + 1);
	}
	const allAgents = textHits.filter((r) => inStatus(r) && (terms.length || r.kind === "task")).length;
	const agents = agentCounts(agentCount, state.recipients, s.agent);
	const liveIds = T(() => (state.recipients || []).filter((r) => r.pane_alive).map((r) => r.user_id), [state.recipients]);
	const shown = textHits.filter((r) => inStatus(r) && hasAgent(r)).sort((a, b) => (rank.get(a) || 0) - (rank.get(b) || 0) || (s.sort === "oldest" ? a.ts - b.ts : b.ts - a.ts));
	const deeper = showDesc || terms.some((t) => t.kind === "ref") ? "notes or descriptions" : "notes";
	const canGroup = s.teamId === null;
	const byTeam = canGroup && grouped;
	const filtered = !!(s.q || s.status || s.agent);
	const groups = byTeam ? teamGroups(tasks, shown, state.teams, state.recipients).filter((g) => !filtered || g.active.length + g.done.length + g.lines.length > 0) : [];
	const isOpen = (key) => filtered ? !shut.has(key) : opened.has(key);
	const toggleTeam = (key) => {
		const flip = (set) => {
			const next = new Set(set);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		};
		if (filtered) {
			setShut(flip(shut));
			return;
		}
		const next = flip(opened);
		writeJSON(OPEN_KEY, [...next]);
		setOpened(next);
	};
	const resetPaging = () => {
		setLimit(HISTORY_PAGE_SIZE);
		setGroupLimit({});
	};
	const tiles = (list, max) => {
		const firstNoteHit = byTeam ? -1 : list.findIndex((r) => rank.get(r) === 1);
		return m$1`<div class="h-grid">
      ${list.slice(0, max).map((r, i) => {
			const Tile = TILE[r.kind];
			return m$1`${i === firstNoteHit && m$1`<div class="h-tier" key="tier">${i === 0 ? "" : "also "}matched in ${deeper}</div>`}
          <${Tile} key=${r.key} rec=${r} re=${re} now=${state.now} teams=${state.teams} liveIds=${liveIds}
          filterAgent=${filterAgent} refresh=${refresh} agentLabel=${agentLabel} inGroup=${byTeam} />`;
		})}
    </div>`;
	};
	const teamName = state.teams?.find((t) => t.id === s.teamId)?.name || `Team #${s.teamId}`;
	return m$1`<div class="history">
    <h2>${s.teamId === null ? "task history" : `${teamName} task history`} <span class="count">· ${shown.length} of ${tasks.length} tasks${withLines ? ` + ${lines.length} status lines` : ""}</span></h2>
    <div class="h-controls">
      <input ref=${inputRef} type="text" class="h-search" value=${s.q} autofocus
        placeholder='search titles, agent, #id, PR number or link, "exact phrase"…  ( / to focus )'
        title='Words match task titles, whole words or word starts; all must match. "a phrase" matches exactly. Titles rank first, then "how to verify" notes. A number or link also searches notes and descriptions.'
        aria-label=${s.teamId === null ? "Search all tasks" : "Search team tasks"}
        onInput=${(e) => update({ q: e.target.value })}
        onKeyDown=${(e) => {
		if (e.key === "Escape" && s.q) {
			e.stopPropagation();
			update({ q: "" });
		}
	}} />
      <div class="h-chips" role="group" aria-label="Filter by status">
        ${STATUSES.map(([v, label]) => m$1`<button type="button" key=${v}
          class=${`h-chip ${s.status === v ? "on" : ""}`} aria-pressed=${s.status === v}
          onClick=${() => update({ status: v })}>${label} <span class="n">${statusCount[v] || 0}</span></button>`)}
      </div>
      <${AgentFilter} agents=${agents} counts=${agentCount} total=${allAgents} selected=${s.agent}
        heading=${terms.length ? "who worked on this" : "tasks by agent"}
        teams=${state.teams} agentLabel=${agentLabel} pick=${(a) => update({ agent: a })} />
      ${linesPossible && m$1`<button type="button" class=${`h-chip h-lines ${showLines ? "on" : ""}`} aria-pressed=${showLines}
        title=${showLines ? "Hide agents' status lines" : "Also search agents' status lines"}
        onClick=${() => {
		saveLines(!showLines);
		setShowLines(!showLines);
		resetPaging();
	}}>status lines <span class="n">${lineCount}</span></button>`}
      ${hasWords && m$1`<button type="button" class=${`h-chip h-desc ${showDesc ? "on" : ""}`} aria-pressed=${showDesc}
        title=${showDesc ? "Stop matching words in task descriptions" : "Also match words in task descriptions"}
        onClick=${() => {
		saveDesc(!showDesc);
		setShowDesc(!showDesc);
		resetPaging();
	}}>descriptions <span class="n">${showDesc ? `−${descOnly}` : `+${descOnly}`}</span></button>`}
      ${canGroup && m$1`<button type="button" class=${`h-chip h-group ${grouped ? "on" : ""}`} aria-pressed=${grouped}
        title=${grouped ? "Show one list of all tasks" : "Group the tasks under their teams"}
        onClick=${() => {
		saveGroup(!grouped);
		setGrouped(!grouped);
		resetPaging();
	}}>group by team</button>`}
      <button type="button" class="mini h-sort" onClick=${() => update({ sort: s.sort === "oldest" ? "newest" : "oldest" })}
        title="Flip the order (by creation time)">${s.sort === "oldest" ? "oldest first ↑" : "newest first ↓"}</button>
      ${filtered && m$1`<button type="button" class="mini" onClick=${() => update({
		q: "",
		status: "",
		agent: ""
	})}>clear filters</button>`}
    </div>
    ${withLines && kept.failed && m$1`<p class="h-lines-failed" role="status">Could not load older status lines; only each agent's newest ones are searched.
      <button type="button" class="h-more" onClick=${kept.retry}>try again</button></p>`}
    ${shown.length === 0 ? m$1`<div class="empty">No tasks match${s.q ? m$1` "<b>${s.q}</b>"` : ""}.</div>` : byTeam ? m$1`<div class="h-teams">${groups.map((g) => {
		const open = isOpen(g.key);
		const bodyId = `h-team-${g.key.replace(":", "-")}`;
		const part = (kind, label, more, list) => {
			if (list.length === 0) return null;
			const pageKey = `${g.key}:${kind}`;
			const max = groupLimit[pageKey] || PART_FIRST;
			const left = list.length - max;
			return m$1`<div class=${`h-team-part ${kind}`} key=${kind}>
                <div class="h-tier">${label} · ${list.length}</div>
                ${tiles(list, max)}
                ${left > 0 && m$1`<button type="button" class="mini h-more"
                  onClick=${() => setGroupLimit((m) => ({
				...m,
				[pageKey]: max + PART_MORE
			}))}>show ${Math.min(PART_MORE, left)} more ${more}${left > PART_MORE ? ` · ${left} not shown` : ""}</button>`}
              </div>`;
		};
		return m$1`<section class=${`h-team${open ? " open" : ""}`} key=${g.key} data-team=${g.key} aria-label=${`${g.name} tasks`}>
              <${TeamCard} group=${g} open=${open} toggle=${() => toggleTeam(g.key)} filtered=${filtered}
                bodyId=${bodyId} re=${re} now=${state.now} teams=${state.teams} liveIds=${liveIds} agentLabel=${agentLabel} />
              <div id=${bodyId} class="h-team-body" hidden=${!open}>
                ${open && (g.active.length + g.done.length + g.lines.length === 0 ? m$1`<div class="empty h-team-empty">No tasks.</div>` : m$1`${g.active.length > 0 && tiles(g.active, g.active.length)}
                    ${part("done", "done", "done", g.done)}
                    ${part("lines", "status lines", "status lines", g.lines)}`)}
              </div>
            </section>`;
	})}</div>` : tiles(shown, limit)}
    ${!byTeam && shown.length > limit && m$1`<button type="button" class="mini h-more"
      onClick=${() => setLimit((value) => value + HISTORY_PAGE_SIZE)}>show more · ${shown.length - limit} remaining</button>`}
  </div>`;
}
//#endregion
//#region web/src/idle-compact.js
var when = (t) => (/* @__PURE__ */ new Date(t * 1e3)).toLocaleString([], {
	month: "short",
	day: "numeric",
	hour: "2-digit",
	minute: "2-digit"
});
function IdleCompactPanel() {
	const [open, setOpen] = d(false);
	const [view, setView] = d(null);
	const [error, setError] = d("");
	const [saving, setSaving] = d(false);
	const [draft, setDraft] = d(null);
	const endDraft = (key) => setDraft((d) => d?.key === key ? null : d);
	const saves = A(0), underway = A(false);
	usePoll(async (signal) => {
		const before = saves.current;
		const res = await api("/idle-compact", { signal });
		if (signal.aborted || saves.current !== before) return;
		if (res.ok) {
			setView(res.body);
			setError("");
		} else setError(res.error || "The hub did not answer.");
	}, open ? 6e4 : null, [open]);
	const change = async (changes) => {
		saves.current++;
		underway.current = true;
		setSaving(true);
		const res = await api("/idle-compact", {
			method: "PUT",
			json: changes
		});
		saves.current++;
		underway.current = false;
		setSaving(false);
		if (res.ok) {
			setView(res.body);
			setError("");
		} else setError(res.status ? `Not changed: ${res.error}` : "Change not confirmed. Reopen the panel to see the settings.");
	};
	const number = (key, label, min) => m$1`<label>${label}
    <input type="number" min=${min} value=${draft?.key === key ? draft.text : view.settings[key]} disabled=${saving}
      onInput=${(e) => setDraft({
		key,
		text: e.currentTarget.value
	})}
      onChange=${async (e) => {
		const v = Number(e.currentTarget.value);
		if (Number.isInteger(v) && v >= min) await change({ [key]: v });
		endDraft(key);
	}}
      onBlur=${() => {
		if (!underway.current) endDraft(key);
	}} /></label>`;
	const s = view?.settings;
	return m$1`<details class="idle-compact" onToggle=${(e) => setOpen(e.currentTarget.open)}>
    <summary>idle compaction${s ? s.enabled ? " · on" : " · off" : ""}</summary>
    ${error && m$1`<p class="idle-compact-error" role="status">${error}</p>`}
    ${view && m$1`<div class="idle-compact-body">
      <p>Types /compact into a queen's or the supervisor's agy pane (agy 1.6.1 or newer, on this machine) after it has been idle a while with a large context. One agent a minute at most, once per idle period.</p>
      <div class="idle-compact-settings">
        <label><input type="checkbox" checked=${s.enabled} disabled=${saving} onChange=${(e) => change({ enabled: e.currentTarget.checked })} /> on</label>
        ${number("min_tokens", "from tokens", 1e3)}
        ${number("idle_minutes", "after idle minutes", 1)}
      </div>
      <table class="idle-compact-harnesses"><tbody>
        ${view.harnesses.map((h) => m$1`<tr key=${h.flavor}><th>${h.flavor}</th><td>${h.mode}</td><td>${h.note}</td></tr>`)}
      </tbody></table>
      <h4>at the last check</h4>
      ${view.agents.length ? m$1`<ul class="idle-compact-agents">
        ${view.agents.map((a) => m$1`<li key=${a.user_id}><b>${a.user_id}</b> ${a.state}${a.reason ? `: ${a.reason}` : ""}</li>`)}
      </ul>` : m$1`<p>No queen or supervisor is registered, or no check has run yet.</p>`}
      ${view.recent.length > 0 && m$1`<h4>last attempts</h4><ul class="idle-compact-recent">
        ${view.recent.map((c) => m$1`<li key=${c.id}>${when(c.claimed_at)} <b>${c.user_id}</b> ${c.result}${c.detail ? `: ${c.detail}` : ""}${c.tokens ? ` · ${c.tokens.toLocaleString()} tokens` : ""}</li>`)}
      </ul>`}
    </div>`}
  </details>`;
}
//#endregion
//#region web/src/page-update.js
var PLACE_KEY = "agent-swarm:update-place";
var RESTART_LATE_S = 120;
var mine = globalThis.document?.querySelector("meta[name=\"buzz-page\"]")?.content || "";
var changes = new EventTarget();
var told = {
	outdated: false,
	waiting: null
};
var place = () => ({});
function noteUpdate({ page, restart_since: since, now }) {
	told = {
		outdated: !!mine && !!page && page !== mine,
		waiting: since ? Date.now() / 1e3 - (now - since) : null
	};
	changes.dispatchEvent(new Event("change"));
}
function UpdateNote() {
	const [{ outdated, waiting }, setShown] = d(told);
	const [, tick] = d(0);
	usePoll(() => tick((n) => n + 1), waiting ? 1e4 : null);
	h(() => {
		const update = () => setShown(told);
		changes.addEventListener("change", update);
		update();
		return () => changes.removeEventListener("change", update);
	}, []);
	const waited = waiting ? Date.now() / 1e3 - waiting : 0;
	const late = waited >= RESTART_LATE_S;
	return (outdated || late) && m$1`<p class="update-note">
    ${late && m$1`<span role="status">An update waits for a hub restart</span><span>${waited < 5400 ? `${Math.round(waited / 60)}m` : `${Math.round(waited / 3600)}h`}</span>`}
    ${outdated && m$1`<span role="status">Buzz was updated</span><button type="button" class="mini" onClick=${reloadPage}>reload</button>`}
  </p>`;
}
function keepPlace(read) {
	place = read;
}
var KEPT = ".composer, .task-composer, .h-search, [type=search]";
var NO_TEXT = [
	"checkbox",
	"radio",
	"file",
	"number"
].map((type) => `[type=${type}]`).join();
var RECORDING = [".mic.recording"].concat(["starting", "listening"].map((phase) => `.walkie-talk.${phase}`));
var UPLOADING = ".compose-images [role=status]";
var loses = () => !!outboxError() || savingRecording() || !!document.querySelector([...RECORDING, UPLOADING].join()) || [...document.querySelectorAll(`textarea, input:not(${NO_TEXT})`)].some((field) => field.value.trim() && !field.closest(KEPT));
async function reloadPage() {
	if (loses() && !await confirmDialog("Something on this page is not saved or sent yet. Reload anyway?", { confirmLabel: "reload" })) return;
	const now = {
		hash: location.hash,
		...place()
	};
	for (const kept of [now, {
		...now,
		conversation: null
	}]) try {
		sessionStorage.setItem(PLACE_KEY, JSON.stringify(kept));
		break;
	} catch {}
	location.reload();
}
function takePlace() {
	try {
		const kept = JSON.parse(sessionStorage.getItem(PLACE_KEY));
		sessionStorage.removeItem(PLACE_KEY);
		return kept?.hash === location.hash ? kept : null;
	} catch {
		return null;
	}
}
//#endregion
//#region web/src/terminal-fit.js
var MIN_FONT = 9;
var SPARE_ROWS = 2;
var MAX_EMPTY_ROWS = 7;
function fitFont({ width, font, room, base }) {
	if (!room || width <= room) return Math.min(font, base);
	const fits = Math.floor(room / width * font * 10 + 1e-6) / 10;
	return Math.min(base, Math.max(MIN_FONT, fits));
}
function fitRows(rows, before) {
	if (before !== null && rows <= before && before - rows <= MAX_EMPTY_ROWS) return before;
	return rows + SPARE_ROWS;
}
//#endregion
//#region web/src/ansi.js
var BASIC = [
	"#2b2419",
	"#e06c55",
	"#8fbf6f",
	"#f2c14e",
	"#6fa8dc",
	"#c38fd6",
	"#5fc4bf",
	"#d8ccb4",
	"#7a6a52",
	"#ff8f78",
	"#b5e08f",
	"#ffd97a",
	"#9cc8f0",
	"#ddb0ee",
	"#8ee6e0",
	"#f8f1e3"
];
var CUBE = [
	0,
	95,
	135,
	175,
	215,
	255
];
function hex(r, g, b) {
	return "#" + [
		r,
		g,
		b
	].map((v) => v.toString(16).padStart(2, "0")).join("");
}
function color256(n) {
	if (n < 16) return BASIC[n];
	if (n < 232) {
		const i = n - 16;
		return hex(CUBE[Math.floor(i / 36)], CUBE[Math.floor(i / 6) % 6], CUBE[i % 6]);
	}
	const v = 8 + (n - 232) * 10;
	return hex(v, v, v);
}
var byte = (v) => Number.isInteger(v) && v >= 0 && v <= 255;
function styles(params) {
	const groups = params.split(";").map((group) => group.split(":").map(Number));
	const out = [];
	for (let i = 0; i < groups.length; i++) {
		let [code, ...values] = groups[i];
		if (code === 38 || code === 48 || code === 58) if (values.length) {
			if (values[0] === 2 && values.length >= 5) values.splice(1, 1);
		} else {
			const size = {
				5: 2,
				2: 4
			}[groups[i + 1]?.[0]] || 0;
			values = groups.slice(i + 1, i + 1 + size).map((group) => group[0]);
			i += size;
		}
		out.push([code, ...values]);
	}
	return out;
}
function color([mode, ...values]) {
	if (mode === 5) return byte(values[0]) ? color256(values[0]) : null;
	if (mode !== 2) return null;
	const [r, g, b] = values;
	return byte(r) && byte(g) && byte(b) ? hex(r, g, b) : null;
}
function apply(style, params) {
	const s = { ...style };
	for (const [c, ...values] of styles(params)) if (c === 0) Object.keys(s).forEach((k) => delete s[k]);
	else if (c === 1) s.bold = true;
	else if (c === 2) s.dim = true;
	else if (c === 3) s.italic = true;
	else if (c === 4 && values[0] !== 0) s.underline = true;
	else if (c === 7) s.reverse = true;
	else if (c === 9) s.strike = true;
	else if (c === 22) {
		delete s.bold;
		delete s.dim;
	} else if (c === 23) delete s.italic;
	else if (c === 24 || c === 4) delete s.underline;
	else if (c === 27) delete s.reverse;
	else if (c === 29) delete s.strike;
	else if (c >= 30 && c <= 37) s.fg = BASIC[c - 30];
	else if (c >= 90 && c <= 97) s.fg = BASIC[c - 90 + 8];
	else if (c >= 40 && c <= 47) s.bg = BASIC[c - 40];
	else if (c >= 100 && c <= 107) s.bg = BASIC[c - 100 + 8];
	else if (c === 39) delete s.fg;
	else if (c === 49) delete s.bg;
	else if (c === 38 || c === 48) {
		const value = color(values);
		if (value) s[c === 38 ? "fg" : "bg"] = value;
	}
	return s;
}
var ESCAPE = /\x1b(?:\[([0-9;:?<=>]*)([@-~])|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\-_]?)/g;
function parseAnsi(input) {
	const text = input || "";
	const runs = [];
	let style = {};
	let last = 0;
	const push = (chunk) => {
		if (!chunk) return;
		const prev = runs[runs.length - 1];
		if (prev && prev.style === style) prev.text += chunk;
		else runs.push({
			text: chunk,
			style
		});
	};
	for (const m of text.matchAll(ESCAPE)) {
		push(text.slice(last, m.index));
		last = m.index + m[0].length;
		if (m[2] === "m" && /^[0-9;:]*$/.test(m[1])) style = apply(style, m[1]);
	}
	push(text.slice(last));
	return runs;
}
function runStyle(style) {
	let fg = style.fg, bg = style.bg;
	if (style.reverse) [fg, bg] = [bg || "var(--term-bg)", fg || "var(--term-fg)"];
	const css = {};
	if (fg) css.color = fg;
	if (bg) css.background = bg;
	if (style.bold) css.fontWeight = "bold";
	if (style.dim) css.opacity = "0.65";
	if (style.italic) css.fontStyle = "italic";
	const lines = [style.underline && "underline", style.strike && "line-through"].filter(Boolean);
	if (lines.length) css.textDecoration = lines.join(" ");
	return Object.keys(css).length ? css : void 0;
}
function trimAnsiEnd(text) {
	return (text || "").replace(/(?:\s|\x1b\[[0-9;:]*m)+$/, "");
}
//#endregion
//#region web/src/terminal.js
function terminalRuns(text) {
	const runs = parseAnsi(trimAnsiEnd(text));
	if (!runs.some((r) => r.text.trim())) return "(pane is blank)";
	return runs.map((r) => {
		const css = runStyle(r.style);
		return css ? m$1`<span style=${css}>${r.text}</span>` : r.text;
	});
}
var px = (value) => parseFloat(value) || 0;
function useFit(preRef, pinned, { user, open, full, data }) {
	const fit = A({});
	const apply = () => {
		const pre = preRef.current;
		const text = pre?.firstElementChild;
		if (!text || !pre.clientWidth) return;
		const css = getComputedStyle(pre);
		const last = fit.current;
		const key = [
			user,
			full,
			pre.offsetWidth
		].join();
		if (last.key !== key) {
			pre.style.removeProperty("--term-font");
			fit.current = {
				key,
				font: px(css.fontSize),
				rows: null
			};
		}
		const now = fit.current;
		const font = fitFont({
			width: text.getBoundingClientRect().width,
			font: px(css.fontSize),
			base: now.font,
			room: pre.clientWidth - px(css.paddingLeft) - px(css.paddingRight)
		});
		if (font !== px(css.fontSize)) pre.style.setProperty("--term-font", `${font}px`);
		now.font = font;
		const line = px(css.lineHeight);
		now.rows = fitRows(Math.round(text.getBoundingClientRect().height / line), now.rows);
		const around = px(css.paddingTop) + px(css.paddingBottom) + pre.offsetHeight - pre.clientHeight;
		pre.style.setProperty("--term-height", `${Math.ceil(now.rows * line + around)}px`);
		if (pinned.current) pre.scrollTop = pre.scrollHeight;
	};
	_(() => {
		if (!open) fit.current = {};
	}, [open]);
	_(apply, [
		user,
		open,
		full,
		data
	]);
	h(() => {
		const pre = preRef.current;
		if (!pre || !open) return;
		const watch = new ResizeObserver(apply);
		watch.observe(pre);
		return () => watch.disconnect();
	}, [
		user,
		open,
		full,
		!data?.error
	]);
}
function Scope({ user, open, setOpen, button }) {
	const [full, setFull] = d(false);
	const fullRef = A(false);
	fullRef.current = full;
	const scopeRef = A(null);
	const reveal = A(false);
	const showFull = (next) => {
		const scope = scopeRef.current;
		if (!scope) return;
		if (next) {
			scope.open = true;
			setOpen(true);
			requestAnimationFrame(() => scope.querySelector(".terminal-input input")?.focus({ preventScroll: true }));
		} else if (scope.contains(document.activeElement)) scope.querySelector("summary")?.focus({ preventScroll: true });
		setFull(next);
	};
	_(() => {
		if (takeFullTerminal(user)) showFull(true);
		const stop = onFullTerminal((e) => {
			if (e.detail.user !== user) return;
			takeFullTerminal(user);
			showFull(!(e.detail.toggle && fullRef.current));
		});
		const onKey = (e) => {
			if (e.key === "Escape" && fullRef.current && !e.isComposing && !document.querySelector("dialog[open]")) {
				e.preventDefault();
				e.stopImmediatePropagation();
				showFull(false);
				return;
			}
			if (!platformModifier(e) || !e.shiftKey || e.altKey || e.code !== "KeyY" || e.isComposing || e.defaultPrevented || document.querySelector("dialog[open], .thread.focused")) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			if (e.repeat) return;
			const scope = scopeRef.current;
			const next = !scope.open;
			if (!next && scope.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
			scope.open = next;
			setOpen(next);
			if (!next) setFull(false);
			reveal.current = next;
			if (next) scope.scrollIntoView({ block: "nearest" });
		};
		addEventListener("keydown", onKey, true);
		return () => {
			stop();
			removeEventListener("keydown", onKey, true);
		};
	}, []);
	_(() => {
		document.documentElement.classList.toggle("terminal-full", full);
		return () => document.documentElement.classList.remove("terminal-full");
	}, [full]);
	const [data, setData] = d(null);
	const preRef = A(null);
	const pinned = A(true);
	h(() => {
		setData(null);
		pinned.current = true;
	}, [user, open]);
	const low = useLowBandwidth();
	const [snapshot, setSnapshot] = d(0);
	const capture = async (signal) => {
		const { body } = await api(`/api/peek/${encodeURIComponent(user)}`, { signal });
		if (!signal.aborted && body) setData(body);
	};
	usePoll(capture, open && !low ? PEEK_MS : null, [user]);
	h(() => {
		if (!open || !low) return;
		const controller = new AbortController();
		capture(controller.signal);
		return () => controller.abort();
	}, [
		user,
		open,
		low,
		snapshot
	]);
	const refresh = () => setSnapshot((n) => n + 1);
	useFit(preRef, pinned, {
		user,
		open,
		full,
		data
	});
	h(() => {
		if (!data || !reveal.current) return;
		reveal.current = false;
		scopeRef.current.scrollIntoView({ block: "nearest" });
	}, [data]);
	const onScroll = (e) => {
		const el = e.target;
		pinned.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
	};
	const fullLabel = full ? "Return the terminal to the page (Esc)" : "Fill the window with the terminal";
	return m$1`<details class=${`scope ${full ? "full" : ""}`} ref=${scopeRef} open=${open}
    onToggle=${(e) => {
		const now = e.currentTarget.open;
		setOpen(now);
		if (now) return;
		setFull(false);
		if ([document.body, null].includes(document.activeElement) || e.currentTarget.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
	}}>
    <summary class="bar" title=${`Hide the terminal (${shortcut("terminal")})`}>
      <span class="t">terminal</span>
      <span class="pane">${data ? data.pane_label : ""}</span>
      <span class="state">${low ? m$1`snapshot<span class="long"> · low data</span>` : m$1`live<span class="long"> capture</span> · 2s`}</span>
      ${open && low && m$1`<button type="button" class="mini scope-refresh" aria-label="Refresh the terminal snapshot"
        title="Take a new snapshot of the terminal" onClick=${(e) => {
		e.preventDefault();
		e.stopPropagation();
		refresh();
	}}>↻<span class="long"> refresh</span></button>`}
      <button type="button" class="mini scope-full" aria-pressed=${full} aria-label=${fullLabel} title=${fullLabel}
        onClick=${(e) => {
		e.preventDefault();
		e.stopPropagation();
		showFull(!full);
	}}>${full ? "⤡ exit" : "⤢ full"}</button>
    </summary>
    ${full && m$1`<${UpdateNote} />`}
    ${data && data.error ? m$1`<div class="err">could not capture pane: ${data.error}</div>` : m$1`<pre ref=${preRef} onScroll=${onScroll}><span class="rows">${data ? terminalRuns(data.text) : "capturing pane…"}</span></pre>`}
    <${TerminalInput} user=${user} onSent=${() => {
		if (low) setTimeout(refresh, 400);
	}} />
  </details>`;
}
var TERMINAL_KEYS = [
	["Escape", "esc"],
	["Up", "↑"],
	["Down", "↓"],
	["Enter", "⏎"],
	["Tab", "tab"]
];
var ANSWER_KEYS = [..."1234567890yn"];
var terminalUrl = (user) => `/agents/${encodeURIComponent(user)}/terminal`;
var typeInto = (user, body) => api(terminalUrl(user), { json: body });
function InterruptAgent({ r, report }) {
	const [busy, setBusy] = d(false);
	const [cooling, setCooling] = d(false);
	const flight = A(false);
	const cooldown = A({
		until: 0,
		timer: null
	});
	h(() => () => clearTimeout(cooldown.current.timer), []);
	const keys = r.control_keys || [];
	if (!keys.length || !r.pane_alive) return null;
	const press = async (key, label) => {
		if (!r.pane_alive || flight.current || key === "C-c" && Date.now() < cooldown.current.until) return;
		flight.current = true;
		setBusy(true);
		report("");
		if (key === "C-c") setCooling(true);
		const result = await controlRequest(terminalUrl(r.user_id), { json: { key } });
		report(result.ok ? `${label} sent.` : result.error === null ? `${label} not confirmed. Check the terminal before trying again.` : `Could not send ${label}: ${result.error}`, result.ok);
		if (key === "C-c") {
			cooldown.current.until = Date.now() + 2e3;
			clearTimeout(cooldown.current.timer);
			cooldown.current.timer = setTimeout(() => setCooling(false), 2e3);
		}
		flight.current = false;
		setBusy(false);
	};
	return m$1`<div class="agent-control-group agent-interrupt" role="group" aria-label=${`Keys for ${r.user_id}`}>
    <span class="agent-control-label" aria-hidden="true">Keys</span>
    <div class="agent-control-buttons">${keys.map(({ key, label, title }) => {
		const wait = key === "C-c" && cooling;
		return m$1`<button key=${key} type="button" class="mini" disabled=${busy || wait}
        aria-label=${`Send ${label} to ${r.user_id}`} aria-description=${title}
        title=${wait ? "Wait two seconds between Ctrl+C presses" : `${label}: ${title}`}
        onClick=${() => press(key, label)}>${label}</button>`;
	})}</div>
  </div>`;
}
function TerminalInput({ user, onSent }) {
	const [text, setText] = d("");
	const [busy, setBusy] = d(false);
	const [status, setStatus] = d("");
	const send = async (body) => {
		setBusy(true);
		setStatus("");
		const res = await typeInto(user, body);
		setBusy(false);
		if (!res.status) {
			setStatus("The hub did not answer. Please try again.");
			return false;
		}
		if (!res.ok) {
			setStatus(res.error);
			return false;
		}
		onSent?.();
		return true;
	};
	const submit = async (e) => {
		e.preventDefault();
		if (!text.trim() || busy) return;
		if (await send({ text })) setText("");
	};
	return m$1`<form class="composer terminal-input" onSubmit=${submit}>
    <div class="compose-row">
      <span class="mark">$</span>
      <input type="text" value=${text} disabled=${busy} aria-label=${`Type into ${user}'s terminal`}
        placeholder="e.g. /model sonnet"
        onInput=${(e) => setText(e.target.value)} />
      <button type="submit" class="mini" disabled=${busy || !text.trim()}>enter</button>
    </div>
    <div class="compose-meta">
      <span>keys</span>
      ${TERMINAL_KEYS.map(([key, label]) => m$1`<button key=${key} type="button" class="mini"
        disabled=${busy} title=${`Press ${key} in ${user}'s pane`} onClick=${() => send({ key })}>${label}</button>`)}
      <span class="answer-keys" role="group" aria-label="Answer with one key, without Enter">${ANSWER_KEYS.map((key) => m$1`<button key=${key} type="button" class="mini"
        disabled=${busy} title=${`Press ${key} in ${user}'s pane, without Enter`} onClick=${() => send({ key })}>${key}</button>`)}</span>
      ${status && m$1`<span class="err">${status}</span>`}
    </div>
  </form>`;
}
//#endregion
//#region web/src/stuck.js
var lasted = (minutes) => minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
function Screen({ user }) {
	const [data, setData] = d(null);
	const [asked, setAsked] = d(0);
	const low = useLowBandwidth();
	const look = async (signal) => {
		const { body } = await api(`/api/peek/${encodeURIComponent(user)}`, { signal });
		if (!signal.aborted && body) setData(body);
	};
	usePoll(look, low ? null : PEEK_MS, [user]);
	h(() => {
		if (!low) return;
		const controller = new AbortController();
		look(controller.signal);
		return () => controller.abort();
	}, [low, asked]);
	const text = data?.text && trimAnsiEnd(data.text).split("\n").slice(-12).join("\n");
	return m$1`<div class="stuck-screen">
    ${data?.error ? m$1`<p class="err">could not capture pane: ${data.error}</p>` : m$1`<pre aria-label=${`The last lines of ${user}'s screen`}>${data ? terminalRuns(text || "") : "capturing pane…"}</pre>`}
    <${TerminalInput} user=${user} onSent=${() => setTimeout(() => setAsked((n) => n + 1), 400)} />
  </div>`;
}
function Line({ agent, here }) {
	const [open, setOpen] = d(here);
	h(() => {
		if (here) setOpen(true);
	}, [here]);
	const user = agent.user_id;
	return m$1`<li>
    <p><span role="status"><a href=${focusHash(user)}>${user}</a> has not taken messages for ${lasted(agent.minutes)}: ${agent.why}. <span class="stuck-count">${agent.waiting} waiting</span></span>
      ${agent.running && m$1`<span class="stuck-buttons"><button type="button" class="mini" aria-expanded=${open} aria-label=${`${open ? "Hide" : "Show"} ${user}'s screen`} onClick=${() => setOpen(!open)}>${open ? "hide screen" : "show screen"}</button>
      <button type="button" class="mini" aria-label=${`Open ${user}'s terminal`} onClick=${() => {
		location.hash = focusHash(user);
		requestFullTerminal(user);
	}}>terminal</button></span>`}</p>
    ${open && agent.running && m$1`<${Screen} user=${user} />`}
  </li>`;
}
function StuckAgents({ stuck, focusUser }) {
	if (!stuck?.length) return null;
	const list = m$1`<ul class="stuck" aria-label="Agents that cannot take messages">
    ${stuck.map((agent) => m$1`<${Line} key=${agent.user_id} agent=${agent} here=${agent.user_id === focusUser} />`)}
  </ul>`;
	return stuck.length < 3 ? list : m$1`<details class="stuck-many">
    <summary role="status">${stuck.length} agents cannot take messages</summary>${list}</details>`;
}
//#endregion
//#region web/src/unblock.js
function UnblockPanel() {
	const [open, setOpen] = d(false);
	const [view, setView] = d(null);
	const [error, setError] = d("");
	const [saving, setSaving] = d(false);
	const sequence = A(0);
	const show = (res) => {
		if (res.ok) {
			setView(res.body);
			setError("");
		} else setError(res.error || "Could not read the current setting.");
	};
	usePoll(async (signal) => {
		const current = ++sequence.current;
		const res = await api("/unblock", { signal });
		if (!signal.aborted && current === sequence.current) show(res);
	}, open && !saving ? 15e3 : null, [open, saving]);
	h(() => {
		const controller = new AbortController(), current = ++sequence.current;
		api("/unblock", { signal: controller.signal }).then((res) => {
			if (!controller.signal.aborted && current === sequence.current) show(res);
		});
		return () => controller.abort();
	}, []);
	const change = async (enabled) => {
		sequence.current++;
		setSaving(true);
		const res = await api("/unblock", {
			method: "PUT",
			json: { enabled }
		});
		setSaving(false);
		show(res);
	};
	return m$1`<details class="unblock" onToggle=${(e) => setOpen(e.currentTarget.open)}>
    <summary>stuck agents${view ? view.enabled ? " · automatic help is on" : " · automatic help is off" : ""}</summary>
    <div class="idle-compact-body">
      <p>After 20 minutes, Buzz can send the question and your unblock policy to a model and try one choice.
         You get a notification if it needs you or the choice didn’t help. Questions that need you from the start still notify after 10 minutes.</p>
      ${error && m$1`<p role="alert">${error}</p>`}
      ${view && m$1`<label><input type="checkbox" disabled=${saving} checked=${view.enabled}
          onChange=${(e) => change(e.currentTarget.checked)} /> Automatic help for stuck agents</label>
        <p>Policy on the hub in <code>~/.agent-swarm/unblock-policy.org</code></p>
        ${view.looks.length ? m$1`<ol class="idle-compact-recent">
          ${view.looks.map((r) => m$1`<li key=${r.id}>
            <time>${(/* @__PURE__ */ new Date(r.started * 1e3)).toLocaleString()}</time> · <b>${r.agent}</b>
            · ${r.question} · ${r.rule || "no rule"} · ${r.key || "no key"} · ${r.result}
          </li>`)}
        </ol>` : m$1`<p>No decisions yet.</p>`}`}
    </div>
  </details>`;
}
//#endregion
//#region web/src/waiting.js
var waitingKey = (w) => `w:${w.id ?? w.message.id}`;
var errorKey = (r) => `e:${r.user_id}:${r.activity.since}`;
var newestOf = (user, waiting) => Math.max(0, ...waiting.filter((w) => w.user_id === user).map((w) => w.message.id || 0));
var newer = (card, waiting) => newestOf(card.user, waiting) > card.newest ? "newer" : null;
/** { cards, rest }: what waits, most urgent kind first (questions in the
* hub's order, the others oldest first); and the chats that end with an agent's
* message but wait for nothing.
* `aside`: the keys that the owner has put aside. `held`: cards that stay as
* they are (held-cards.js); `changed` says what happened to such a question. */
function needs(state, aside = [], held = []) {
	const agents = new Map((state.recipients || []).map((r) => [r.user_id, r]));
	const off = new Set(aside), kinds = {
		screen: [],
		question: [],
		stuck: [],
		error: []
	}, rest = [];
	const stuck = new Set((state.stuck || []).map((s) => s.user_id));
	for (const s of state.stuck || []) kinds.stuck.push({
		key: `s:${s.user_id}`,
		kind: "stuck",
		user: s.user_id,
		agent: agents.get(s.user_id),
		at: state.now - s.minutes * 60,
		stuck: s
	});
	for (const r of agents.values()) {
		if (!r.pane_alive) continue;
		const activity = r.activity || {};
		if (activity.status === "needs_attention" && !stuck.has(r.user_id)) kinds.screen.push({
			key: `a:${r.user_id}`,
			kind: "screen",
			user: r.user_id,
			agent: r,
			at: activity.since,
			text: activity.detail || ""
		});
		if (activity.error && !off.has(errorKey(r))) kinds.error.push({
			key: errorKey(r),
			kind: "error",
			user: r.user_id,
			agent: r,
			at: activity.since,
			text: activity.error
		});
	}
	const waiting = state.waiting || [], heldBy = new Map(held.map((h) => [h.key, h]));
	const keyOf = (w) => (held.find((h) => !h.id && h.message.id && h.message.id === w.message.id) || { key: waitingKey(w) }).key;
	const open = /* @__PURE__ */ new Set();
	for (const w of waiting) {
		const card = {
			key: keyOf(w),
			kind: "question",
			why: w.why,
			id: w.id,
			version: w.version,
			question: w.question,
			maybeAnswered: !!w.maybe_answered,
			tasks: w.tasks,
			reason: w.reason,
			user: w.user_id,
			agent: agents.get(w.user_id),
			at: w.message.ts,
			message: w.message,
			newest: newestOf(w.user_id, waiting),
			under: heldBy.get(keyOf(w))?.under
		};
		const aside = w.id ? !!w.closed : off.has(card.key) && w.why !== "last";
		if (heldBy.has(card.key) && (w.why === "last" || aside)) continue;
		if (w.why === "last" || aside) rest.push({
			...card,
			aside,
			resolution: w.resolution
		});
		else {
			kinds.question.push(heldBy.has(card.key) ? {
				...card,
				message: heldBy.get(card.key).message,
				question: heldBy.get(card.key).question,
				newest: heldBy.get(card.key).newest
			} : card);
			open.add(card.key);
		}
	}
	for (const h of kinds.question) if (heldBy.has(h.key)) h.changed = newer(h, waiting);
	kinds.question.unshift(...held.filter((h) => !open.has(h.key)).map((h) => ({
		...h,
		agent: agents.get(h.user),
		changed: newer(h, waiting) || "gone"
	})));
	const oldest = (a, b) => (a.at ?? 0) - (b.at ?? 0);
	return {
		cards: [
			...kinds.screen.sort(oldest),
			...kinds.question,
			...kinds.stuck.sort(oldest),
			...kinds.error.sort(oldest)
		],
		rest
	};
}
/** The cards that show, each with `earlier`: its agent's other questions that
* may have an answer, newest first. They fold under the newest one that waits
* for sure, or the newest of all. `held`: a card in use stays where it was,
* in a fold (`under`) or out of it. `was`: while the owner is at a card, the
* place that every card had, by key. */
function folded(cards, held = [], was = /* @__PURE__ */ new Map()) {
	const inUse = new Set(held.map((h) => h.key)), users = /* @__PURE__ */ new Map(), top = new Set(cards);
	for (const c of cards) if (c.kind === "question") users.set(c.user, [...users.get(c.user) || [], c]);
	const under = /* @__PURE__ */ new Map();
	for (const all of users.values()) {
		const newest = [...all].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
		const folds = (c) => was.has(c.key) ? was.get(c.key) : inUse.has(c.key) ? c.under : c.id && c.maybeAnswered;
		const host = newest.find((c) => !folds(c)) || newest[0];
		for (const c of newest) {
			if (c === host || !folds(c)) continue;
			top.delete(c);
			const over = newest.find((h) => h.key === was.get(c.key) && !folds(h)) || host;
			under.set(over, [...under.get(over) || [], {
				...c,
				under: over.key
			}]);
		}
	}
	return cards.filter((c) => top.has(c)).map((c) => ({
		...c,
		under: null,
		earlier: under.get(c) || []
	}));
}
var DAY = 24 * 3600;
/** The visit that a look at `now` belongs to: `since` is the end of the one
* before it, `seen` the last look. The first visit ever goes back a day. */
function visitAt(last, now) {
	if (!Number.isFinite(last?.since) || !Number.isFinite(last?.seen)) return {
		since: now - DAY,
		seen: now
	};
	if (now - last.seen > 600) return {
		since: last.seen,
		seen: now
	};
	return {
		since: last.since,
		seen: Math.max(last.seen, now)
	};
}
/** The tasks closed since then, newest first. The page holds every task closed
* in the last day, so it never claims more than that. */
function finishedSince(tasks, since, now) {
	const from = Math.max(since, now - DAY);
	return {
		from,
		all: since > now - DAY,
		tasks: (tasks || []).filter((t) => t.status === "done" && t.updated_at > from).sort((a, b) => b.updated_at - a.updated_at)
	};
}
//#endregion
//#region web/src/overview.js
var ASIDE_KEY = "agent-swarm:overview-aside";
var VISIT_KEY = "agent-swarm:overview-visit";
var SHOWN = 8;
var CARDS = 10;
function useAside() {
	const [aside, setAside] = d(() => readJSON(ASIDE_KEY, []));
	const change = (make) => {
		const next = make(readJSON(ASIDE_KEY, [])).slice(-300);
		writeJSON(ASIDE_KEY, next);
		setAside(next);
	};
	return {
		aside,
		put: (key) => change((list) => [...list.filter((k) => k !== key), key]),
		back: (key) => change((list) => list.filter((k) => k !== key))
	};
}
function useVisit(now) {
	const [visit, setVisit] = d(() => visitAt(readJSON(VISIT_KEY), now));
	const look = (make) => {
		if (document.hidden) return;
		const next = make(readJSON(VISIT_KEY));
		writeJSON(VISIT_KEY, next);
		setVisit(next);
	};
	h(() => {
		look((last) => visitAt(last, now));
	}, [now]);
	return {
		since: visit.since,
		clear: () => look(() => ({
			since: now,
			seen: now
		}))
	};
}
function MessageText({ text, names }) {
	const box = A(null);
	const [open, setOpen] = d(false), [long, setLong] = d(false);
	_(() => {
		const el = box.current;
		if (open) return;
		setLong(el.scrollHeight > el.clientHeight + 4);
		el.scrollTop = el.scrollHeight;
	}, [text, open]);
	return m$1`${(long || open) && m$1`<button type="button" class="need-link" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? "show less" : "show all of it"}</button>`}
    <div ref=${box} class=${`need-text prose ${open ? "open" : ""} ${long && !open ? "cut" : ""}`}><${Prose} text=${text} names=${names} /></div>`;
}
var WHY = {
	screen: "its screen asks, it cannot go on",
	error: "stopped with an error"
};
var why = (card) => card.kind === "stuck" ? `cannot take messages, ${card.stuck.waiting} waiting` : card.kind === "question" ? `${card.why === "asked" ? "waits for your answer" : "ends with a question"}${card.maybeAnswered ? ", maybe answered" : ""}` : WHY[card.kind];
function OnItsWay({ item }) {
	return item.state === "failed" ? m$1`<p class="need-sent failed" role="status">Not sent yet: ${item.error || "no answer from the hub"}. <a href=${focusHash(item.recipient)}>open chat</a></p>` : m$1`<p class="need-sent" role="status">Your message is on its way.</p>`;
}
var plain = (text) => text.replace(/[\s*_`~#>]+/g, "").toLowerCase();
var behind = ({ question, message }) => {
	if (!question) return null;
	const words = plain(message.content) !== plain(question), files = message.attachments || [];
	const what = [words && "message", files.length > 0 && plural(files.length, files.every(isImage) ? "picture" : "file")].filter(Boolean).join(" and ");
	return what && {
		what,
		words,
		files
	};
};
function Earlier({ card, open, toggle }) {
	const n = card.earlier.length, before = card.earlier.every((c) => c.at <= card.at);
	return m$1`<button type="button" class="need-link need-fold" aria-expanded=${open} onClick=${toggle}><span aria-hidden="true">${open ? "▾" : "▸"}</span> ${n} ${before ? "earlier" : "other"} ${n === 1 ? "question" : "questions"}, maybe answered</button>`;
}
function Need({ card, state, refresh, names, outbox, put, use, note, fold }) {
	const { agent: r, user, kind } = card;
	const [screen, setScreen] = d(false), [words, setWords] = d(false), [message, setMessage] = d(false);
	const more = behind(card);
	const task = kind === "question" ? null : (state.tasks || []).find((t) => t.assignee === user && t.status === "picked_up");
	const team = (state.teams || []).find((t) => t.id === r?.team_id);
	const runs = kind === "stuck" ? card.stuck.running : true;
	const sent = kind === "question" && outbox.find((i) => !i.into && i.recipient === user && (!i.reply_to || i.reply_to === card.message.id));
	return m$1`<li class=${`need need-${kind} ${card.under ? "need-under" : ""}`}>
    <header>
      ${r && m$1`<${Bee} node=${r.node} flavor=${r.flavor} working=${r.activity?.status === "working"} error=${r.activity?.error} />`}
      <div><p><a class="need-name" href=${agentHash(user, card.message?.id)}>${user}</a> <span class="dim">${team?.name || "no team"}${r && !r.pane_alive ? " · stopped" : ""}${task ? ` · #${task.id} ${task.title}` : ""}</span></p>
        <p><span class="need-why">${why(card)}</span>${card.at ? m$1` <span class="dim">· ${kind === "stuck" ? lasted(card.stuck.minutes) : rel(card.at, state.now)}</span>` : ""}</p></div>
    </header>
    ${card.question ? m$1`<p class="need-text need-asked">${card.question}</p>` : kind === "question" ? m$1`<${MessageText} text=${card.message.content} names=${names} />` : m$1`<p class="need-text">${kind === "stuck" ? `${card.stuck.why[0].toUpperCase()}${card.stuck.why.slice(1)}.` : card.text}</p>`}
    ${!card.question && kind === "question" && m$1`<${AttachmentList} files=${card.message.attachments} />`}
    ${kind === "question" && !card.message.id && card.reason && m$1`<p class="need-text">${card.reason}</p>`}
    ${card.tasks?.map((t) => m$1`<p key=${t.id} class="need-task"><a class="task-ref" data-task-id=${t.id} href=${taskHref(t.id)}>#${t.id} ${t.title}</a></p>`)}
    ${card.changed && !sent && m$1`<p class="need-changed" role="status">${card.changed === "newer" ? m$1`${user} wrote again: <a href=${focusHash(user)}>show</a>. This box still answers the ${card.question ? "question" : "message"} above.` : "This waits no longer: it has an answer, or was closed. This box still answers it."}</p>`}
    ${sent && m$1`<${OnItsWay} item=${sent} />`}
    ${kind === "question" && m$1`<${MessageComposer} recipient=${user} refresh=${refresh} answers=${{
		...card.message,
		sender: user,
		key: card.key,
		draftKey: answerDraftKey(card),
		onUse: (how) => {
			setWords(how.words);
			use(card, how);
		}
	}} />`}
    ${screen && runs && m$1`<${Screen} user=${user} />`}
    <p class="need-actions">
      ${more && m$1`<button type="button" class="need-link" aria-expanded=${message} aria-label=${`${message ? "Hide" : "Show"} ${more.what} from ${user}`}
        onClick=${() => setMessage(!message)}>${message ? "hide" : "show"} ${more.what}</button>`}
      ${["stuck", "screen"].includes(kind) && runs && m$1`<button type="button" class="act" aria-expanded=${screen} aria-label=${`${screen ? "Hide" : "Show"} ${user}'s screen`}
          onClick=${() => setScreen(!screen)}>${screen ? "hide screen" : "show screen"}</button>
        <button type="button" class="mini" aria-label=${`Open ${user}'s terminal`} onClick=${() => {
		location.hash = focusHash(user);
		requestFullTerminal(user);
	}}>terminal</button>`}
      ${(kind !== "question" || card.message.id) && m$1`<a class="need-link" href=${agentHash(user, card.message?.id)}>open chat</a>`}
      ${["question", "error"].includes(kind) && m$1`<button type="button" class="need-link" disabled=${words} title=${words ? "Send or clear your words first" : null} onClick=${() => {
		use(card, {
			here: false,
			words: false,
			done: true
		});
		put(card);
	}}>${kind === "error" ? "I know" : "no answer needed"}</button>`}
    </p>
    ${message && more && m$1`${more.words && m$1`<${MessageText} text=${card.message.content} names=${names} />`}<${AttachmentList} files=${more.files} />`}
    ${note && m$1`<p class="need-sent failed" role="alert">${note}</p>`}
    ${card.earlier?.length > 0 && m$1`<${Earlier} card=${card} ...${fold} />`}
  </li>`;
}
function Resolved({ rows, now, back }) {
	const [open, setOpen] = useKept("closed", false);
	if (!rows.length) return null;
	return m$1`<details class="need-rest brief-closed" open=${open} onToggle=${(e) => setOpen(e.currentTarget.open)}>
    <summary>Closed by the brief · ${rows.length} in the last 7 days</summary>
    <ul>${rows.map((c) => m$1`<li key=${c.key}>
      <div>
        <a href=${agentHash(c.user, c.message.id)}><b>${c.user}</b> ${c.message.content}</a>
        ${c.resolution.sender ? m$1`<a class="need-link" href=${agentHash(c.resolution.sender, c.resolution.id)}>Settled by ${c.resolution.sender} · message #${c.resolution.id}</a>` : m$1`<span class="dim">Evidence message #${c.resolution.id} unavailable</span>`}
      </div>
      <div><button type="button" class="need-link" onClick=${() => back(c)}>put back</button>
        <span class="dim">${rel(c.resolution.ts, now)}</span></div>
    </li>`)}</ul>
  </details>`;
}
function Rest({ rest, now, back }) {
	const [all, setAll] = useKept("allChats", false), [open, setOpen] = useKept("chats", false);
	if (!rest.length) return null;
	return m$1`<details class="need-rest" open=${open} onToggle=${(e) => setOpen(e.currentTarget.open)}><summary>${rest.length} more ${rest.length === 1 ? "chat ends" : "chats end"} with a message to you, without a question</summary>
    <ul>${(all ? rest : rest.slice(0, SHOWN * 2)).map((c) => m$1`<li key=${c.key}>
      ${c.agent && m$1`<${Bee} node=${c.agent.node} flavor=${c.agent.flavor} working=${c.agent.activity?.status === "working"} error=${c.agent.activity?.error} />`}
      <a href=${agentHash(c.user, c.message.id)}><b>${c.user}</b> <span>${c.message.content.replace(/[\s*_\`#>|]+/g, " ").trim().slice(0, 200)}</span></a>
      ${c.aside && m$1`<button type="button" class="need-link" title="It waits for you again" onClick=${() => back(c)}>put back</button>`}
      <span class="dim">${rel(c.at, now)}</span></li>`)}</ul>
    ${!all && rest.length > SHOWN * 2 && m$1`<button type="button" class="need-link" onClick=${() => setAll(true)}>show all ${rest.length}</button>`}
  </details>`;
}
function Finished({ state, names }) {
	const { since, clear } = useVisit(state.now);
	const [all, setAll] = useKept("finished", false);
	const done = finishedSince(state.tasks, since, state.now);
	const live = state.recipients.filter((r) => r.pane_alive).map((r) => r.user_id);
	return m$1`<section class="finished" aria-label="Finished tasks">
    <h2>finished <span class="count">${done.all ? `since your last visit, ${rel(done.from, state.now)}` : "in the last 24 hours"} · ${done.tasks.length}</span>
      ${done.tasks.length > 0 && m$1`<button type="button" class="need-link" title="Start the list again from now" onClick=${clear}>seen</button>`}</h2>
    ${done.tasks.slice(0, all ? void 0 : SHOWN).map((t) => m$1`<details key=${t.id}>
      <summary><span class="finished-mark" aria-hidden="true">✓</span><span class="finished-title">${t.title}</span><span class="dim">${t.assignee ? `${t.assignee} · ` : ""}${rel(t.updated_at, state.now)}</span></summary>
      <div class="prose">${t.note && m$1`<${Prose} text=${t.note} names=${names} />`}</div>
      <${TaskOpener} task=${t} teams=${state.teams} holder=${taskHolder(t, state.teams, live)}>open #${t.id}</${TaskOpener}>
    </details>`)}
    <p>${!all && done.tasks.length > SHOWN && m$1`<button type="button" class="need-link" onClick=${() => setAll(true)}>show all ${done.tasks.length}</button> `}
      <a class="need-link" href=${historyHash({ status: "done" })}>${done.tasks.length ? "older ones" : "nothing new; older ones"}</a></p>
  </section>`;
}
function Machines({ state }) {
	const lines = machineList(state.nodes, state.recipients).filter((n) => !n.missing).flatMap((n) => [...n.connected ? [] : [{
		key: `${n.name} away`,
		cls: "away",
		text: `${n.name} is away${n.last_seen ? `, last here ${rel(n.last_seen, state.now)}` : ""} · ${plural(n.total, "agent")}`
	}], ...oldBuzz(n) ? [{
		key: `${n.name} old`,
		cls: "old-buzz",
		text: `Buzz on ${n.name} ${oldBuzz(n).text}`,
		title: oldBuzz(n).title
	}] : []]);
	return lines.length > 0 && m$1`<ul class="machine-lines" aria-label="Machines">${lines.map((l) => m$1`<li key=${l.key} class=${l.cls} title=${l.title}>${l.text}</li>`)}</ul>`;
}
function AgentList({ children }) {
	const box = A(null);
	_(() => {
		if (CSS.supports("overflow-anchor", "auto")) return;
		let height = box.current.offsetHeight;
		const watch = new ResizeObserver(() => {
			const before = height, top = box.current.getBoundingClientRect().top;
			height = box.current.offsetHeight;
			if (top + before <= 0) scrollBy(0, height - before);
		});
		watch.observe(box.current);
		return () => watch.disconnect();
	}, []);
	return m$1`<section id="overview-agents" ref=${box} aria-label="Agents by team">${children}</section>`;
}
/** `listInPage`: a small window, with the sidebar's list (`agentsPanel`, or
* nothing while it is closed) at the top in place of the hive. */
function Overview({ state, refresh, outbox, harness, onCreateTask, listInPage = false, agentsPanel = null }) {
	const needsList = A(null);
	const toCards = () => {
		needsList.current.scrollIntoView({ block: "start" });
		needsList.current.focus({ preventScroll: true });
	};
	const { aside, put, back } = useAside();
	const { held, busy, use } = useHeldCards(outbox);
	const { cards: all, rest } = needs(state, aside, held);
	const stood = A([]);
	const cards = folded(busy ? inOldOrder(all, stood.current.map(([key]) => key)) : all, held, new Map(busy ? stood.current : []));
	_(() => {
		stood.current = cards.flatMap((c) => [c, ...c.earlier]).map((c) => [c.key, c.under]);
	});
	const [unfolded, setUnfolded] = useKept("earlier", []);
	const inUse = (c) => held.some((h) => h.key === c.key);
	const [showAll, setShowAll] = useKept("cards", false);
	const shown = showAll ? cards : cards.filter((c, i) => i < CARDS || inUse(c) || c.earlier.some(inUse));
	const listed = shown.flatMap((c) => [c, ...c.earlier.filter((e) => unfolded.includes(c.user) || inUse(e))]);
	const [note, setNote] = d(null);
	const move = (step, local) => async (card) => {
		if (!card.id) return local(card.key);
		setNote(null);
		const res = await api(`/waiting/${card.id}/${step}`, { json: { version: card.version } });
		if (!res.ok) setNote({
			key: card.key,
			text: res.status === 409 ? "It changed meanwhile. Look at it again." : `Not saved: ${res.error || "no answer from the hub"}.`
		});
		refresh();
	};
	const names = state.recipients.map((r) => r.user_id);
	const count = m$1`<b>${cards.length}</b> ${cards.length === 1 ? "thing waits" : "things wait"} for you`;
	return m$1`<div class="overview">
    <div class="overview-top"><h2>${cards.length === 0 ? "Nothing waits for you" : agentsPanel ? m$1`<button type="button" class="to-cards" onClick=${toCards}>${count} <span aria-hidden="true">↓</span></button>` : m$1`<span>${count}</span>`}</h2>
      <button type="button" class="act" onClick=${() => onCreateTask({})}>+ task</button></div>
    <${Machines} state=${state} />
    ${listInPage && m$1`<${AgentList}>${agentsPanel}</${AgentList}>`}
    <div class="overview-columns">
      <div>
        <ul class="needs" ref=${needsList} tabindex="-1" aria-label="What waits for you">${listed.map((card) => m$1`<${Need} key=${card.key} card=${card} state=${state} refresh=${refresh} names=${names} outbox=${outbox}
          put=${move("close", put)} use=${use} note=${note?.key === card.key && note.text}
          fold=${{
		open: unfolded.includes(card.user),
		toggle: () => setUnfolded((list) => list.includes(card.user) ? list.filter((u) => u !== card.user) : [...list, card.user])
	}} />`)}</ul>
        ${shown.length < cards.length && m$1`<button type="button" class="act need-all" onClick=${() => setShowAll(true)}>show all ${cards.length}</button>`}
        <${Resolved} rows=${rest.filter((c) => c.resolution)} now=${state.now} back=${move("reopen", back)} />
        <${Rest} rest=${rest.filter((c) => !c.resolution)} now=${state.now} back=${move("reopen", back)} />
        ${note && !listed.some((c) => c.key === note.key) && m$1`<p class="need-sent failed" role="alert">${note.text}</p>`}
        <${Finished} state=${state} names=${names} />
      </div>
      ${!listInPage && m$1`<${Combs} state=${state} cards=${cards} harness=${harness} onCreateTask=${onCreateTask} />`}
    </div>
    <${IdleCompactPanel} />
    <${UnblockPanel} />
  </div>`;
}
//#endregion
//#region web/src/tabs.js
function forwardShortcuts(frame) {
	let win;
	try {
		win = frame.contentWindow;
		win.document;
	} catch {
		return;
	}
	win.addEventListener("keydown", (e) => {
		if (!(e.altKey || e.ctrlKey || e.metaKey)) return;
		const copy = new KeyboardEvent("keydown", {
			key: e.key,
			code: e.code,
			altKey: e.altKey,
			ctrlKey: e.ctrlKey,
			metaKey: e.metaKey,
			shiftKey: e.shiftKey,
			repeat: e.repeat,
			cancelable: true
		});
		if (!window.dispatchEvent(copy)) e.preventDefault();
	});
	win.addEventListener("keyup", (e) => {
		if (e.key === "Control" || e.key === "Meta") window.dispatchEvent(new KeyboardEvent("keyup", {
			key: e.key,
			code: e.code
		}));
	});
	win.addEventListener("blur", () => window.dispatchEvent(new Event("blur")));
}
function TabView({ name, tabs }) {
	if (!tabs.includes(name)) return m$1`<div class="empty">No tab named <b>${name}</b>. Tabs come from the hub's
      <code>AGENT_SWARM_TABS</code> setting, e.g. <code>usage=http://127.0.0.1:8531</code>.</div>`;
	const src = `/tabs/${encodeURIComponent(name)}/`;
	return m$1`<section class="tab-view">
    <div class="tab-bar"><h2>${name}</h2><a class="mini" href=${src} target="_blank" rel="noopener">open alone ↗</a></div>
    <iframe key=${name} class="tab-frame" src=${src} title=${name} onLoad=${(e) => forwardShortcuts(e.currentTarget)}></iframe>
  </section>`;
}
//#endregion
//#region web/src/nav-more.js
var Place = ({ n }) => n ? m$1`<span class="view-place" aria-hidden="true">${n}</span>` : null;
function MoreMenu({ items }) {
	const [open, setOpen] = d(false);
	const wrap = A(null);
	const button = A(null);
	const id = g();
	const active = items.find((i) => i.on);
	const places = items.map((i) => i.n).filter(Boolean);
	_(() => {
		if (!open) return;
		const outside = (e) => {
			if (!wrap.current?.contains(e.target)) setOpen(false);
		};
		const key = (e) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			setOpen(false);
			button.current?.focus();
		};
		let later;
		const left = () => {
			clearTimeout(later);
			later = setTimeout(() => {
				if (document.activeElement?.tagName === "IFRAME") setOpen(false);
			});
		};
		document.addEventListener("pointerdown", outside, true);
		document.addEventListener("keydown", key);
		addEventListener("blur", left);
		return () => {
			clearTimeout(later);
			document.removeEventListener("pointerdown", outside, true);
			document.removeEventListener("keydown", key);
			removeEventListener("blur", left);
		};
	}, [open]);
	return m$1`<div class="nav-more" ref=${wrap}
    onFocusOut=${(e) => {
		if (e.relatedTarget && !wrap.current?.contains(e.relatedTarget)) setOpen(false);
	}}>
    <button type="button" ref=${button} class=${`nav-more-button ${active ? "on" : ""}`}
      aria-expanded=${open} aria-controls=${id}
      aria-label=${active ? `More views, showing ${active.label}` : "More views"}
      onClick=${() => setOpen(!open)}>
      ${active ? m$1`<span class="nav-more-word">more ·</span><span class="nav-more-current">${active.label}</span>` : "more"}<span class="nav-more-caret" aria-hidden="true">▾</span>
      ${places.length > 0 && m$1`<${Place} n=${[.../* @__PURE__ */ new Set([places[0], places.at(-1)])].join("–")} />`}
    </button>
    <div class="nav-more-list" id=${id} hidden=${!open}>
      ${items.map((i) => m$1`<a key=${i.href} href=${i.href} class=${i.on ? "on" : ""}
        aria-current=${i.on ? "page" : null} ...${i.keys}
        onClick=${(e) => {
		if (!(e.ctrlKey || e.metaKey || e.shiftKey)) setOpen(false);
	}}>${i.label}<${Place} n=${i.n} /></a>`)}
    </div>
  </div>`;
}
//#endregion
//#region web/src/usage-summary.js
var REFRESH_MS = 12e4;
var resetFormat = new Intl.DateTimeFormat(void 0, {
	weekday: "short",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23"
});
function ProviderUsage({ provider, now, fallback }) {
	const { label, percent, resets_at, severity, error } = provider;
	const read = Date.parse(provider.fetched_at === void 0 ? fallback : provider.fetched_at);
	const minutes = Math.floor((now - read) / 6e4);
	const age = minutes >= 1440 ? `${Math.floor(minutes / 1440)}d` : minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes}m`;
	const updated = Number.isFinite(read) ? ` · last update ${resetFormat.format(read)}` : "";
	const expired = Date.parse(resets_at) <= now;
	const measured = !expired && Number.isInteger(percent) && percent >= 0 && percent <= 100;
	const reset = resets_at ? new Date(resets_at) : null;
	const resets = reset && Number.isFinite(reset.getTime()) ? ` · resets ${resetFormat.format(reset)}` : "";
	const detail = measured ? `${label} ${percent}% used${resets}${updated}` : expired ? `${label}: reset since last update${updated}` : `${label}: unavailable${error ? ` · ${error}` : ""}`;
	return m$1`<span class=${`usage-provider ${measured ? severity === "critical" || severity === "warning" ? severity : "normal" : "unavailable"}`}
    role="img" aria-label=${detail} title=${detail}>
    <span class="usage-provider-label">${label}</span>
    <span class="usage-percent">${measured ? `${percent}%` : "—"}</span>
    <span class="usage-track" aria-hidden="true">
      ${measured && m$1`<span class="usage-fill" style=${{ width: `${percent}%` }}></span>`}
    </span>
    ${measured && minutes >= 15 && m$1`<span class="usage-age">${age} ago</span>`}
  </span>`;
}
function UsageSummary({ tabs }) {
	const [summary, setSummary] = d(null);
	const [now, setNow] = d(Date.now);
	usePoll(() => setNow(Date.now()), summary ? 15e3 : null, [], { visible: true });
	const loading = A(false);
	usePoll(async (signal) => {
		if (loading.current) return;
		loading.current = true;
		const { ok, body: next } = await api("/api/usage-summary", {
			signal,
			cache: "no-store"
		});
		loading.current = false;
		if (signal.aborted) return;
		setNow(Date.now());
		if (ok && Array.isArray(next?.providers)) setSummary(next);
		else setSummary((current) => current && {
			...current,
			stale: true
		});
	}, REFRESH_MS, [], { visible: true });
	const providers = summary?.providers.filter((p) => typeof p?.label === "string" && p.label);
	if (!providers?.length) return null;
	const detailsTab = tabs.includes("usage");
	const content = m$1`
    <span class="usage-summary-caption">weekly${summary.stale && m$1`<span class="usage-stale">stale</span>`}</span>
    <span class="usage-providers">
      ${providers.map((p, i) => m$1`<${ProviderUsage} key=${p.id ?? i} provider=${p} now=${now} fallback=${summary.fetched_at} />`)}
    </span>`;
	return detailsTab ? m$1`<a class="usage-summary" href=${tabHash("usage")} title="Open the usage tab">${content}</a>` : m$1`<div class="usage-summary" role="group" aria-label="Weekly usage">${content}</div>`;
}
//#endregion
//#region web/src/native.js
function attentionAgents(recipients) {
	return recipients.filter((r) => r.pane_alive && r.activity?.status === "needs_attention").map((r) => r.user_id).sort();
}
function attentionReporter(invoke) {
	if (!invoke) return () => {};
	let sent = null;
	return (recipients) => {
		const agents = attentionAgents(recipients);
		const key = agents.join("\n");
		if (key === sent) return;
		sent = key;
		Promise.resolve(invoke("attention", { agents })).catch(() => {
			sent = null;
		});
	};
}
//#endregion
//#region web/src/notifications.js
function notificationReporter({ invoke, Notification: Notice = globalThis.Notification, document: doc = globalThis.document, open = (agent) => {
	globalThis.focus();
	location.hash = `#/agent/${encodeURIComponent(agent)}`;
} } = {}) {
	let cursor = null;
	const pending = /* @__PURE__ */ new Map();
	return (messages) => {
		const newest = Math.max(0, ...messages.map((m) => m.id));
		if (cursor === null) {
			cursor = newest;
			return;
		}
		for (const m of messages) if (m.id > cursor && m.notify && m.recipient === "owner") pending.set(m.id, m);
		cursor = Math.max(cursor, newest);
		for (const [id, m] of pending) {
			pending.delete(id);
			if (invoke) Promise.resolve().then(() => invoke("agent_notification", {
				id,
				agent: m.sender,
				body: m.content
			})).catch(() => pending.set(id, m));
			else if (doc?.hidden && Notice?.permission === "granted") try {
				const notice = new Notice(m.sender, {
					body: m.content,
					tag: `buzz-message-${id}`
				});
				notice.onclick = () => {
					notice.close();
					open(m.sender);
				};
			} catch {}
		}
	};
}
//#endregion
//#region web/src/teammates.js
function teammates(recipients, teams, user) {
	const me = recipients.find((r) => r.user_id === user);
	const team = me && (teams || []).find((t) => t.id === me.team_id);
	if (!team) return null;
	return {
		team,
		members: recipients.filter((r) => r.team_id === team.id && (r.pane_alive || r.user_id === user)).sort((a, b) => (b.user_id === team.queen) - (a.user_id === team.queen) || a.user_id.localeCompare(b.user_id))
	};
}
function stepTeammate(members, user, by) {
	const ids = members.map((m) => m.user_id);
	if (ids.length < 2) return null;
	return ids[(Math.max(0, ids.indexOf(user)) + by + ids.length) % ids.length];
}
//#endregion
//#region web/src/context.js
function contextChip(context) {
	if (!context) return null;
	const { percent, window } = context;
	const span = window ? ` of a ${window}-token window` : "";
	if (typeof percent !== "number") return {
		text: "context ?",
		level: "normal",
		title: `The harness shows no context figure right now${window ? ` (window ${window})` : ""}`
	};
	const shown = Number.isInteger(percent) ? String(percent) : percent.toFixed(1);
	return {
		text: `context ${context.estimated ? "≈" : ""}${shown}%`,
		level: percent >= 90 ? "critical" : percent >= 70 ? "warn" : "normal",
		title: context.estimated ? `Estimated from the last Gemini model call, assuming a ${window}-token window` : `Context window ${shown}% full${span}, as the harness's own footer shows it`
	};
}
//#endregion
//#region web/src/owner-note.js
var NOTE_LIMIT = 1e3;
function NoteForm({ agent, save, cancel }) {
	const [note, setNote] = d(agent.owner_note || "");
	const [clearing, setClearing] = d(false);
	const tooLong = note.length > NOTE_LIMIT;
	const text = useTextForm({
		place: `note:${agent.user_id}`,
		fields: [{
			value: note,
			set: setNote,
			what: "your note"
		}],
		ready: () => !clearing && !tooLong,
		submit: () => save(note),
		waiting: "Transcribing, then saving the note…",
		failed: "Note not saved; draft kept."
	});
	const locked = text.locked || clearing;
	return m$1`<form class="text-form" ...${text.props}>
    <div class="text-form-heading">Your note</div>
    <div class="text-field">
      <textarea aria-label=${`Your note for ${agent.user_id}`} maxLength=${NOTE_LIMIT} rows="2"
        placeholder=${`Enter to save · ${ENTER_HINT}`} ...${text.field(0)} />
      ${text.mic(0)}
    </div>
    ${text.recordings()}
    <div class="owner-note-actions"><button class="mini" disabled=${!text.canSubmit}>${text.busy ? "saving…" : text.pending ? "transcribing…" : "save note"}</button>
      <button type="button" class="mini" disabled=${locked} onClick=${() => {
		text.drop();
		cancel();
	}}>cancel</button>
      ${agent.owner_note && m$1`<button type="button" class="mini" disabled=${locked}
        onClick=${async () => {
		text.drop();
		setClearing(true);
		if (!await text.holding(() => save(""))) setClearing(false);
	}}>clear note</button>`}</div>
    ${tooLong && m$1`<p class="text-form-status" role="alert">The note is too long: ${note.length} characters, the limit is ${NOTE_LIMIT}.</p>`}
    ${text.note && m$1`<p class="text-form-status" role="status">${text.note}</p>`}
  </form>`;
}
function OwnerNote({ agent, refresh }) {
	const [editing, setEditing] = d(false);
	const [error, setError] = d("");
	const save = async (value) => {
		setError("");
		const res = await api(`/agents/${encodeURIComponent(agent.user_id)}/owner-note`, {
			method: "PUT",
			json: { text: value }
		});
		if (res.ok) {
			setEditing(false);
			refresh?.();
		} else setError(res.status ? `Could not save note: ${res.error}` : "Could not save note: the hub did not answer.");
		return !!res.ok;
	};
	const edit = (on) => {
		setError("");
		setEditing(on);
	};
	return m$1`<div class="owner-note" aria-label=${`Owner note for ${agent.user_id}`}>
    ${editing ? m$1`<${NoteForm} agent=${agent} save=${save} cancel=${() => edit(false)} />` : m$1`<button type="button" class=${agent.owner_note ? "owner-note-edit" : "mini"} aria-label=${`${agent.owner_note ? "Edit" : "Add"} owner note for ${agent.user_id}`}
      onClick=${() => edit(true)}>
      ${agent.owner_note ? `📌 you: ${agent.owner_note}` : "add a note"}</button>`}
    ${error && m$1`<span role="alert">${error}</span>`}
  </div>`;
}
//#endregion
//#region web/src/history-spans.js
function addSpan(spans, lo, hi) {
	const merged = [];
	for (const span of [...spans, {
		lo,
		hi
	}].sort((a, b) => a.lo - b.lo)) {
		const last = merged[merged.length - 1];
		if (last && span.lo <= last.hi + 1) last.hi = Math.max(last.hi, span.hi);
		else merged.push({ ...span });
	}
	return merged;
}
function spanOf(ids) {
	return ids.length ? {
		lo: Math.min(...ids),
		hi: Math.max(...ids)
	} : null;
}
function gapsOf(spans) {
	return spans.slice(1).map((span, i) => ({
		after: spans[i].hi,
		before: span.lo
	}));
}
//#endregion
//#region web/src/agent-history.js
var PAGE = 300;
var FILL_PAGES = 10;
function useAgentHistory(user, returnState = null) {
	const [history, setHistory] = d(() => returnState?.history ?? {
		messages: [],
		loaded: false,
		more: false,
		busy: false,
		error: "",
		gaps: []
	});
	const [caughtUp, setCaughtUp] = d(false);
	const [lookup, setLookup] = d({
		id: null,
		status: "idle"
	});
	const commands = A({
		poll: () => {},
		older: () => {},
		around: () => {},
		gap: () => {}
	});
	h(() => {
		let active = true, polling = false, busy = false;
		let spans = returnState?.spans ?? [];
		let newest = returnState?.newest ?? null;
		const abort = new AbortController();
		const read = async (query) => {
			const { ok, body: page } = await api(`/api/agents/${encodeURIComponent(user)}/messages?${query}`, { signal: abort.signal });
			if (!ok) throw Error("History unavailable");
			if (!Array.isArray(page?.messages) || typeof page.has_more !== "boolean") throw Error("Invalid history");
			return page;
		};
		const oldest = () => spans.length ? spans[0].lo : null;
		const merge = (page, more) => {
			if (!active) return;
			const ids = page.messages.map((m) => m.id);
			const span = spanOf(ids);
			if (span) {
				spans = addSpan(spans, span.lo, span.hi);
				newest = Math.max(newest ?? 0, ...ids);
			} else if (newest === null) newest = 0;
			setHistory((prev) => ({
				...prev,
				loaded: true,
				error: "",
				more: more === void 0 ? prev.more : more,
				messages: [...new Map([...prev.messages, ...page.messages].map((m) => [m.id, m])).values()]
			}));
			checkGaps();
		};
		const fail = (message) => {
			if (active) setHistory((prev) => ({
				...prev,
				error: message
			}));
		};
		const counts = /* @__PURE__ */ new Map();
		const showGap = (gap, count) => setHistory((prev) => prev.gaps.some((g) => g.after === gap.after && g.before === gap.before) ? prev : {
			...prev,
			gaps: [...prev.gaps, {
				...gap,
				count
			}].sort((a, b) => a.after - b.after)
		});
		const pruneGaps = (candidates) => setHistory((prev) => ({
			...prev,
			gaps: prev.gaps.filter((gap) => candidates.some((c) => c.after === gap.after && c.before === gap.before))
		}));
		const verify = async (gap) => {
			const key = `${gap.after}:${gap.before}`;
			if (counts.has(key)) {
				const known = counts.get(key);
				if (known) showGap(gap, known);
				return;
			}
			counts.set(key, 0);
			try {
				const { ok, body } = await api(`/api/agents/${encodeURIComponent(user)}/messages/count?after=${gap.after}&before=${gap.before}`, { signal: abort.signal });
				if (!ok || !body) throw Error("count unavailable");
				const { count } = body;
				if (!active) return;
				counts.set(key, count);
				if (count) showGap(gap, count);
			} catch {
				counts.delete(key);
			}
		};
		const checkGaps = () => {
			const candidates = gapsOf(spans);
			pruneGaps(candidates);
			for (const gap of candidates) verify(gap);
		};
		const poll = async () => {
			if (polling) return;
			polling = true;
			try {
				const initial = newest === null;
				let page = await read(initial ? `limit=${PAGE}` : `after=${newest}&limit=${PAGE}`);
				merge(page, initial ? page.has_more : void 0);
				while (active && !initial && page.has_more) {
					page = await read(`after=${newest}&limit=${PAGE}`);
					merge(page);
				}
				if (active) setCaughtUp(true);
			} catch {
				fail("Could not load conversation history. Retrying…");
			} finally {
				polling = false;
			}
		};
		commands.current.older = async () => {
			const before = oldest();
			if (busy || before === null) return;
			busy = true;
			setHistory((prev) => ({
				...prev,
				busy: true
			}));
			try {
				const page = await read(`before=${before}&limit=${PAGE}`);
				merge(page, page.has_more);
			} catch {
				fail("Could not load older messages. Try again.");
			} finally {
				busy = false;
				if (active) setHistory((prev) => ({
					...prev,
					busy: false
				}));
			}
		};
		commands.current.around = async (mid) => {
			if (busy) return;
			busy = true;
			setLookup({
				id: mid,
				status: "loading"
			});
			setHistory((prev) => ({
				...prev,
				busy: true
			}));
			try {
				const page = await read(`around=${mid}&limit=${PAGE}`);
				const found = page.messages.some((m) => m.id === mid);
				const below = oldest();
				const extendsBottom = page.messages.length > 0 && (below === null || Math.min(...page.messages.map((m) => m.id)) < below);
				merge(page, extendsBottom ? page.has_more : void 0);
				setLookup({
					id: mid,
					status: found ? "found" : "missing"
				});
			} catch {
				setLookup({
					id: mid,
					status: "failed"
				});
			} finally {
				busy = false;
				if (active) setHistory((prev) => ({
					...prev,
					busy: false
				}));
			}
		};
		commands.current.gap = async (gap) => {
			if (busy) return;
			busy = true;
			setHistory((prev) => ({
				...prev,
				busy: true
			}));
			try {
				let from = gap.after;
				for (let page = 0; page < FILL_PAGES && active && from < gap.before; page += 1) {
					const body = await read(`after=${from}&limit=${PAGE}`);
					const ids = body.messages.map((m) => m.id);
					merge(body);
					if (!ids.length) break;
					from = Math.max(...ids);
					if (!body.has_more) break;
				}
			} catch {
				fail("Could not load the missing messages. Try again.");
			} finally {
				busy = false;
				if (active) setHistory((prev) => ({
					...prev,
					busy: false
				}));
			}
		};
		commands.current.poll = poll;
		return () => {
			active = false;
			abort.abort();
			commands.current.poll = () => {};
			if (returnState) Object.assign(returnState, {
				spans,
				newest
			});
		};
	}, [user]);
	usePoll(() => commands.current.poll(), pollMs(useLowBandwidth()), [user]);
	if (returnState) returnState.history = {
		...history,
		busy: false
	};
	return {
		...history,
		caughtUp,
		lookup,
		loadOlder: () => commands.current.older(),
		loadAround: (mid) => commands.current.around(mid),
		loadGap: (gap) => commands.current.gap(gap)
	};
}
//#endregion
//#region web/src/model-label.js
var SWITCHABLE = [
	"claude",
	"codex",
	"pi",
	"agy"
];
var REX_BLOCK = /^block:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
var OTHER_MODEL = "\0other";
function ModelLabel({ r, refresh }) {
	const [editing, setEditing] = d(false);
	const [value, setValue] = d("");
	const [known, setKnown] = d([]);
	const [busy, setBusy] = d(false);
	const [other, setOther] = d(false);
	const inputRef = A(null);
	h(() => {
		if (editing) inputRef.current?.focus();
	}, [editing, other]);
	const flavor = (r.flavor || "generic").toLowerCase();
	const start = () => {
		setValue(r.model || "");
		setOther(false);
		setEditing(true);
		api("/api/spawn-options").then(({ body }) => {
			if (body) setKnown(((body.harnesses || []).find((h) => h.flavor === flavor) || {}).models || []);
		});
	};
	const switchable = SWITCHABLE.includes(flavor);
	const blocked = flavor === "agy" && REX_BLOCK.test(r.tmux_pane || "") ? "Not for agy in a Rex block: the change needs a restart." : "";
	const why = `model-why-${r.user_id}`;
	const save = async () => {
		if (busy) return;
		if (value.trim() === (r.model || "")) {
			setEditing(false);
			return;
		}
		if (switchable && !value.trim()) return;
		setBusy(true);
		const path = switchable ? "switch-model" : "model";
		const res = await api(`/agents/${encodeURIComponent(r.user_id)}/${path}`, { json: { model: value.trim() } });
		setBusy(false);
		if (!res.ok) {
			const why = res.status ? res.error : "no answer from the hub";
			const screen = res.body?.detail?.screen ? `\n\nLast screen:\n${res.body.detail.screen}` : "";
			await showNotice(switchable ? `Could not switch ${r.user_id} to ${value.trim()}: ${why}${screen}` : `Could not update the model label for ${r.user_id}: ${why}`);
			return;
		}
		setEditing(false);
		refresh();
	};
	if (!editing || blocked) return m$1`<button type="button" class="model-label" onClick=${start}
      disabled=${!!blocked} aria-describedby=${blocked ? why : null}
      title=${blocked || (switchable ? "Switch this agent's model for its current session (drives /model in its pane)." : "Edit the model label. Display only: switch the real model in the agent's pane first.")}>
      ${r.model ? m$1`<b>${r.model}</b>` : m$1`<span class="unset">set model</span>`} ${!blocked && m$1`<span class="pen">✎</span>`}
    </button>${blocked && m$1` <span class="agent-action-why" id=${why}>${blocked}</span>`}`;
	const options = [.../* @__PURE__ */ new Set([...r.model ? [r.model] : [], ...known])];
	const typing = other || options.length === 0;
	const keys = (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			save();
		}
		if (e.key === "Escape") setEditing(false);
	};
	return m$1`<span class="model-edit">
    ${typing ? m$1`<input type="text" value=${value} placeholder=${flavor === "claude" ? "e.g. claude-opus-5-6" : "model id"}
          aria-label=${`Model for ${r.user_id}`} disabled=${busy} ref=${inputRef}
          onInput=${(e) => setValue(e.target.value)} onKeyDown=${keys} />` : m$1`<select value=${value} aria-label=${`Model for ${r.user_id}`} disabled=${busy} ref=${inputRef}
          onChange=${(e) => e.target.value === OTHER_MODEL ? (setOther(true), setValue("")) : setValue(e.target.value)}
          onKeyDown=${keys}>
          ${!value && m$1`<option value="" disabled>pick a model</option>`}
          ${options.map((m) => m$1`<option key=${m} value=${m}>${m}</option>`)}
          <option value=${OTHER_MODEL}>other…</option>
        </select>`}
    <button type="button" class="mini" disabled=${busy} onClick=${save}>${busy ? switchable ? "switching…" : "saving…" : switchable ? "switch" : "save"}</button>
    <button type="button" class="mini" disabled=${busy} onClick=${() => setEditing(false)}>cancel</button>
  </span>`;
}
//#endregion
//#region web/src/restart-agent.js
async function restartRequest(user, force, dryRun) {
	const res = await api(`/agents/${encodeURIComponent(user)}/restart`, { json: {
		force,
		dry_run: dryRun
	} });
	if (!res.status) throw new Error("the hub did not answer");
	if (res.status >= 200 && res.status < 300 && res.body) return res.body;
	return { reason: errorText(res.body) };
}
var hasPlan = (result) => result.ok === true && result.status === "planned" && typeof result.launch === "string" && result.launch.length > 0;
var canForce = (result) => result.ok === true && result.status === "skipped" && result.forceable === true;
function RestartDialog({ user, initial, onClose }) {
	const dialog = A(null);
	const [plan, setPlan] = d(initial);
	const [force, setForce] = d(false);
	const [checking, setChecking] = d(false);
	const [error, setError] = d("");
	const forceable = canForce(initial);
	const activity = initial.activity ?? "unknown";
	const changeForce = async (event) => {
		const checked = event.currentTarget.checked;
		setForce(checked);
		setError("");
		if (!checked || hasPlan(plan)) return;
		setChecking(true);
		try {
			const result = await restartRequest(user, true, true);
			if (hasPlan(result)) setPlan(result);
			else setError(result.reason || "Could not get a restart plan.");
		} catch {
			setError("Could not get a restart plan.");
		} finally {
			setChecking(false);
		}
	};
	return m$1`<${Dialog} dialogRef=${dialog} className="restart-dialog" label=${`Restart ${user}`} ownEnter
      onClose=${() => onClose(dialog.current.returnValue === "restart", force)}>
    <form method="dialog">
      <h2>Restart ${user}?</h2>
      <p>Restarts the harness in the same pane and resumes its saved session. Work running in the pane will stop.</p>
      ${forceable && m$1`
        <p>${activity === "unknown" ? "The hub could not verify that the agent is idle." : activity === "idle" ? `Agent is idle but not ready: ${initial.reason}.` : `Agent is currently ${activity.replaceAll("_", " ")}.`} Restarting may interrupt an active turn.</p>
        <label class="restart-force"><input type="checkbox" checked=${force}
          disabled=${checking} onChange=${changeForce} /> Force restart</label>
        ${!force && !hasPlan(plan) && m$1`<p class="restart-hint">Check Force restart to preview the launch.</p>`}`}
      ${checking && m$1`<p role="status">Checking restart plan…</p>`}
      ${error && m$1`<p class="restart-error" role="alert">${error}</p>`}
      ${hasPlan(plan) && m$1`<div>
        <p>${plan.node} · pane ${plan.pane}</p>
        <pre aria-label="Launch command and working directory">${plan.launch}</pre>
      </div>`}
      <div class="page-dialog-actions">
        <button type="submit" value="cancel" class="mini" autofocus>cancel</button>
        <button type="submit" value="restart" class="act" disabled=${checking || !hasPlan(plan) || forceable && !force}>restart</button>
      </div>
    </form>
  </${Dialog}>`;
}
function RestartAgentButton({ r, refresh, report }) {
	const inFlight = A(false);
	const [busy, setBusy] = d("");
	const [review, setReview] = d(null);
	const user = r.user_id;
	const preview = async (event) => {
		if (!r.pane_alive || inFlight.current || review) return;
		event.currentTarget.focus();
		inFlight.current = true;
		setBusy("checking…");
		report("");
		try {
			const result = await restartRequest(user, false, true);
			if (hasPlan(result) || canForce(result)) setReview(result);
			else report(`Could not plan restart: ${result.reason || "the hub did not return a plan"}.`);
		} catch {
			report("Could not get a restart plan. Try again.");
		} finally {
			inFlight.current = false;
			setBusy("");
		}
	};
	const confirm = async (approved, force) => {
		setReview(null);
		if (!approved || inFlight.current) return;
		inFlight.current = true;
		setBusy("restarting…");
		try {
			const result = await restartRequest(user, force, false);
			if (result.ok === true && result.status === "restarted") report(`Restarted on ${result.node} in pane ${result.pane}.`, true);
			else if (result.ok === true && result.status === "registering") report(`Restarted on ${result.node} in pane ${result.pane}: ${result.reason}.`);
			else if (result.status === "skipped") report(`Restart skipped: ${result.reason || "the agent is no longer eligible"}.`);
			else if (["unknown", "superseded"].includes(result.status) || !result.reason) report(`Restart not confirmed. ${result.reason || "Check the agent's status before retrying."}`);
			else report(`Could not restart agent: ${result.reason}`);
		} catch {
			report("Restart not confirmed. Check the agent's status before retrying.");
		} finally {
			inFlight.current = false;
			setBusy("");
			refresh();
		}
	};
	return m$1`<button type="button" class="mini restart-agent" disabled=${!r.pane_alive}
      aria-disabled=${busy || review ? "true" : null} aria-label=${busy ? null : "restart agent"} onClick=${preview}>${busy || "restart"}</button>
    ${review && m$1`<${RestartDialog} user=${user} initial=${review} onClose=${confirm} />`}`;
}
//#endregion
//#region web/src/switch-harness.js
var TARGETS = [
	"claude",
	"codex",
	"pi",
	"agy"
];
async function switchRequest(user, { to, model, convert }, fingerprint, signal) {
	const dryRun = fingerprint === null;
	const res = await api(`/agents/${encodeURIComponent(user)}/switch`, {
		json: {
			to,
			...model && { model },
			...convert && { convert },
			dry_run: dryRun,
			...!dryRun && { fingerprint }
		},
		signal
	});
	if (!res.status) throw new Error(dryRun ? "Could not get a switch plan." : "Switch not confirmed. Check the agent before retrying.");
	if (res.status < 200 || res.status >= 300) {
		const error = new Error(errorText(res.body) || res.body?.error || `The hub returned HTTP ${res.status}.`);
		if (res.body?.detail?.changed) error.newPlan = res.body.detail.plan;
		throw error;
	}
	return res.body;
}
function SwitchHarnessDialog({ r, reason, onClose, onApplied }) {
	const dialog = A(null);
	const applying = A(false);
	const [switchModels, setSwitchModels] = d({});
	const [optionsError, setOptionsError] = d(false);
	const [choice, setChoice] = d({
		to: "",
		model: ""
	});
	const [preview, setPreview] = d(null);
	const [busy, setBusy] = d(false);
	const [error, setError] = d("");
	const [changed, setChanged] = d("");
	const user = r.user_id;
	const targets = TARGETS.filter((target) => target !== r.flavor);
	const models = switchModels[choice.to] ?? [];
	const available = !reason && targets.includes(choice.to);
	const currentPreview = available && preview?.choice === choice && preview.flavor === r.flavor ? preview : null;
	const plan = currentPreview?.plan;
	h(() => {
		const controller = new AbortController();
		api("/api/spawn-options", { signal: controller.signal }).then(({ ok, body }) => {
			if (controller.signal.aborted) return;
			if (ok && body?.switch_models) setSwitchModels(body.switch_models);
			else setOptionsError(true);
		});
		return () => controller.abort();
	}, []);
	h(() => {
		if (!available) return;
		const controller = new AbortController();
		const save = (result) => {
			if (!controller.signal.aborted) setPreview({
				choice,
				flavor: r.flavor,
				...result
			});
		};
		switchRequest(user, choice, null, controller.signal).then((result) => {
			const plan = result?.plan;
			if (result?.applied !== false || plan?.from_flavor !== r.flavor || plan?.to !== choice.to) save({ error: "The hub did not return a matching switch plan." });
			else save({ plan });
		}).catch((error) => save({ error: error.message }));
		return () => controller.abort();
	}, [
		user,
		r.flavor,
		choice,
		available
	]);
	const changeChoice = (next) => {
		setError("");
		setChanged("");
		setChoice(next);
	};
	const apply = async () => {
		if (!plan || error || applying.current) return;
		applying.current = true;
		setBusy(true);
		setError("");
		setChanged("");
		try {
			const result = await switchRequest(user, choice, plan.fingerprint);
			if (result?.applied !== true || result.plan?.to !== choice.to) throw new Error("Switch not confirmed. Check the agent before retrying.");
			dialog.current?.close();
			const waits = result.plan.review_note && `waits for you: ${result.plan.review_note}`;
			onApplied(choice.to, [result.warning, waits].filter(Boolean).join(" · "));
		} catch (error) {
			if (error.newPlan?.from_flavor === r.flavor) {
				setPreview({
					choice,
					flavor: r.flavor,
					plan: error.newPlan
				});
				setChanged(error.message);
			} else setError(error.message);
		} finally {
			applying.current = false;
			setBusy(false);
		}
	};
	return m$1`<${Dialog} dialogRef=${dialog} className="switch-harness-dialog" label=${`Switch harness for ${user}`}
      onClose=${onClose} locked=${busy} ownEnter>
    <h2>Switch harness for ${user}</h2>
    <label>Target harness
      <select autofocus disabled=${busy} value=${targets.includes(choice.to) ? choice.to : ""}
          onChange=${(event) => changeChoice({
		to: event.currentTarget.value,
		model: ""
	})}>
        <option value="">Choose a harness</option>
        ${targets.map((target) => m$1`<option key=${target} value=${target}>${target}</option>`)}
      </select>
    </label>
    ${available && m$1`<label>Model
      <select disabled=${busy} value=${choice.model}
          onChange=${(event) => changeChoice({
		...choice,
		model: event.currentTarget.value
	})}>
        <option value="">Harness default</option>
        ${models.map((model) => m$1`<option key=${model} value=${model}>${model}</option>`)}
      </select>
    </label>`}
    ${optionsError && m$1`<p>Model options are unavailable. You can use the harness default.</p>`}
    ${(error || reason || currentPreview?.error) && m$1`<p class="switch-harness-error" role="alert">
      ${error || reason || currentPreview?.error}
    </p>`}
    ${changed && m$1`<p class="switch-harness-warning" role="alert">${changed}.</p>`}
    ${(plan?.returns || choice.convert) && m$1`<label class="switch-harness-convert">
      <input type="checkbox" disabled=${busy} checked=${!!choice.convert}
        onChange=${(event) => changeChoice({
		...choice,
		convert: event.currentTarget.checked
	})} />
      Convert the conversation instead
    </label>`}
    ${plan?.returns && m$1`<p class="switch-harness-plan" aria-live="polite">
      ${user}: ${plan.return_note}.${plan.cwd && m$1` Folder: <code>${plan.cwd}</code>.`}
      ${plan.dropped > 0 && m$1`${" "}<span class="switch-harness-warning">${plan.dropped} of the turns since then dropped</span> to fit ${plan.max_chars} chars.`}
    </p>`}
    ${plan && !plan.returns && m$1`<p class="switch-harness-plan" aria-live="polite">
      Moves ${plan.turns} turns (${plan.chars} chars) from ${plan.from_flavor} to ${plan.to}
      ${plan.cwd && m$1` in <code>${plan.cwd}</code>`}.${" "}
      <span class=${plan.dropped > 0 ? "switch-harness-warning" : null}>${plan.dropped} older turns dropped</span>
      ${" "}to fit ${plan.max_chars} chars.
    </p>`}
    ${plan?.return_note && !plan.returns && m$1`<p>Note: ${plan.return_note}.</p>`}
    ${plan?.given_note && m$1`<p>Note: ${plan.given_note}.</p>`}
    ${plan?.copy_note && m$1`<p>Note: ${plan.copy_note}.</p>`}
    ${plan?.access_note && m$1`<p class="switch-harness-warning">${plan.access_note}.</p>`}
    ${plan?.model_note && m$1`<p class="switch-harness-warning">${plan.model_note}.</p>`}
    ${plan?.effort_note && m$1`<p>Note: ${plan.effort_note}.</p>`}
    ${plan?.startup_note && m$1`<p>Note: ${plan.startup_note}.</p>`}
    ${plan?.image_note && m$1`<p>Note: ${plan.image_note}.</p>`}
    ${plan?.budget_note && m$1`<p class="switch-harness-warning">${plan.budget_note}.</p>`}
    ${plan?.review_note && m$1`<p class="switch-harness-warning">
      ${user} will wait for you after the switch: ${plan.review_note}.
    </p>`}
    ${plan?.unchecked && m$1`<p class="switch-harness-warning">${plan.unchecked}.</p>`}
    ${plan && r.activity?.status === "working" && m$1`<p class="switch-harness-warning">
      This agent is working. Switching will interrupt its active turn.
    </p>`}
    ${available && !currentPreview && m$1`<p role="status">Checking switch plan…</p>`}
    ${busy && m$1`<p role="status">Switching to ${choice.to}…</p>`}
    <div class="page-dialog-actions">
      <button type="button" class="mini" disabled=${busy} onClick=${() => dialog.current.close()}>cancel</button>
      <button type="button" class="act" disabled=${busy || !plan || !!error} onClick=${apply}>switch</button>
    </div>
  </${Dialog}>`;
}
function SwitchHarnessButton({ r, refresh, report }) {
	const [open, setOpen] = d(0);
	const opened = A(0);
	const reason = r.no_switch ? `${r.no_switch}.` : !r.pane_alive ? "The agent is not running." : "";
	const why = `switch-why-${r.user_id}`;
	return m$1`
    <button type="button" class="mini" disabled=${!!reason} title=${reason || null}
      aria-describedby=${reason ? why : null} onClick=${(event) => {
		event.currentTarget.focus();
		report("");
		setOpen(opened.current += 1);
	}}>switch harness</button>
    ${reason && m$1`<span class="agent-action-why" id=${why}>${reason}</span>`}
    ${open > 0 && m$1`<${SwitchHarnessDialog} key=${open} r=${r} reason=${reason}
        onClose=${() => setOpen((now) => now === open ? 0 : now)}
        onApplied=${(to, warning) => {
		report(warning ? `now ${to} · ${warning}` : `now ${to}`, !warning);
		refresh();
	}} />`}
  `;
}
//#endregion
//#region web/src/agent-controls.js
function CopyPaneCommand({ command, paneLabel }) {
	const [copied, setCopied] = d(false);
	const copy = async (e) => {
		e.stopPropagation();
		try {
			await navigator.clipboard.writeText(command);
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		} catch {
			prompt("Copy this, then paste it at tmux's command prompt (prefix, then :)", command);
		}
	};
	return m$1`<button type="button" class="mini" title=${`Copy "${command}". Paste it at tmux's command prompt (prefix, then :) to go to ${paneLabel}.`} onClick=${copy}>${copied ? "copied" : "copy pane"}</button>`;
}
var NOTE_MS = 5e3;
function AgentControls({ r, refresh, terminal, toggleTerminal, terminalButton }) {
	const [more, setMore] = d(false);
	const [note, setNote] = d(null);
	const report = (text, ok = false) => setNote(text ? {
		text,
		ok
	} : null);
	h(() => {
		if (!note?.ok) return;
		const timer = setTimeout(() => setNote(null), NOTE_MS);
		return () => clearTimeout(timer);
	}, [note]);
	const panel = A(null), moreButton = A(null);
	_(() => {
		if (!more) return;
		const onKey = (e) => {
			if (e.key !== "Escape" || e.isComposing || document.querySelector("dialog[open], .thread.focused, .scope.full")) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			if (panel.current.contains(document.activeElement)) moreButton.current.focus({ preventScroll: true });
			setMore(false);
		};
		const onPress = (e) => {
			if (!panel.current.contains(e.target) && !moreButton.current.contains(e.target) && !e.target.closest?.("dialog")) setMore(false);
		};
		addEventListener("keydown", onKey, true);
		addEventListener("pointerdown", onPress, true);
		return () => {
			removeEventListener("keydown", onKey, true);
			removeEventListener("pointerdown", onPress, true);
		};
	}, [more]);
	const command = (r.pane_alive || (r.offline_reason || "").includes("bare shell")) && String(r.tmux_pane).startsWith("%") ? `switch-client -t ${r.tmux_pane}` : null;
	const result = m$1`<span class=${`agent-note ${note && !note.ok ? "problem" : ""}`} role="status">${note?.text}</span>`;
	return m$1`<div class="agent-controls">
    <div class="agent-primary-controls">
      ${!r.pane_alive && m$1`<${ResumeAgentButton} r=${r} refresh=${refresh} report=${report} />`}
      ${!r.pane_alive && r.switched_from && m$1`<${ResumeAgentButton} r=${r} refresh=${refresh} report=${report} source=${r.switched_from} />`}
      ${command && m$1`<${CopyPaneCommand} command=${command} paneLabel=${r.pane_label} />`}
      <${CompactButton} r=${r} />
      <button type="button" ref=${terminalButton} class="mini agent-toggle" aria-expanded=${terminal}
        title=${`${terminal ? "Hide" : "Show"} the terminal (${shortcut("terminal")})`} aria-keyshortcuts=${ariaKeys("terminal")} onClick=${toggleTerminal}>terminal<span class="agent-caret" aria-hidden="true">▾</span></button>
      <button type="button" ref=${moreButton} class="mini agent-toggle agent-more" aria-expanded=${more} aria-controls="agent-more-controls"
        onClick=${() => setMore(!more)}>more<span class="agent-caret" aria-hidden="true">▾</span></button>
      ${!more && result}
      <div ref=${panel} id="agent-more-controls" class="agent-more-controls" hidden=${!more}>
        <div class="agent-control-group" role="group" aria-label="Agent lifecycle">
          <span class="agent-control-label" aria-hidden="true">Agent</span>
          <div class="agent-control-buttons">
            <${RestartAgentButton} r=${r} refresh=${refresh} report=${report} />
            <${SwitchHarnessButton} r=${r} refresh=${refresh} report=${report} />
          </div>
        </div>
        <${InterruptAgent} r=${r} report=${report} />
        ${!r.owner_note && m$1`<div class="agent-control-group">
          <span class="agent-control-label" aria-hidden="true">Note</span>
          <${OwnerNote} agent=${r} refresh=${refresh} />
        </div>`}
        <div class="agent-control-group agent-end" role="group" aria-label="End this agent">
          <span class="agent-control-label" aria-hidden="true">End</span>
          <div class="agent-control-buttons">
            <${EndAgentButtons} r=${r} refresh=${refresh} report=${report} />
            ${more && result}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}
function CompactButton({ r }) {
	const [busy, setBusy] = d(false);
	if (!r.pane_alive || !r.compact_command) return null;
	const compact = async () => {
		if (!await confirmDialog(`Compact ${r.user_id}'s context? This types ${r.compact_command} into its pane.`)) return;
		setBusy(true);
		const res = await typeInto(r.user_id, { text: r.compact_command });
		setBusy(false);
		if (!res.status) await showNotice(`Could not compact ${r.user_id}: the hub did not answer.`);
		else if (!res.ok) await showNotice(`Could not compact ${r.user_id}: ${res.error}`);
	};
	return m$1`<button type="button" class="mini" disabled=${busy}
    title=${`Type ${r.compact_command} into ${r.user_id}'s pane to compact its context`}
    onClick=${compact}>${busy ? "compacting…" : "compact"}</button>`;
}
async function retireOne(user, refresh) {
	if (!await confirmDialog(`Retire ${user}? This stops its pane if running, archives its history, reopens unfinished tasks, and frees the name for a new agent.`)) return;
	const res = await api(`/agents/${encodeURIComponent(user)}/retire`, { method: "POST" });
	if (!res.body) {
		await showNotice("Retirement not confirmed. Check the agent's status before retrying.");
		return;
	}
	if (!res.ok) {
		await showNotice(`Could not retire ${user}: ${res.error}`);
		return;
	}
	location.hash = agentHash(res.body.archive_id);
	refresh();
	if (res.body.reopened_tasks.length) await showNotice("Reopened and unassigned: " + res.body.reopened_tasks.map((t) => `#${t.id} ${t.title}`).join(", "));
}
function EndAgentButtons({ r, refresh, report }) {
	const [busy, setBusy] = d("");
	const stop = async () => {
		if (busy || !await confirmDialog(stopAgentPrompt(r))) return;
		setBusy("stopping…");
		report("");
		const result = await stopRequest(r.user_id);
		report(!result.ok ? result.error : result.body.already_stopped ? "Already stopped." : "Agent stopped. Messages and tasks are kept.", result.ok);
		setBusy("");
		refresh();
	};
	const stopping = busy === "stopping…";
	return m$1`${r.pane_alive && m$1`<button type="button" class="mini stop-agent" disabled=${!!busy}
      aria-label=${stopping ? null : "stop agent"} onClick=${stop}>${stopping ? busy : "stop"}</button>`}
    <button type="button" class="mini retire" disabled=${!!busy} aria-label="retire agent" onClick=${async () => {
		setBusy("retiring");
		try {
			await retireOne(r.user_id, refresh);
		} finally {
			setBusy("");
		}
	}}>retire</button>`;
}
function ResumeAgentButton({ r, refresh, report, source }) {
	const [busy, setBusy] = d(false);
	const resume = async () => {
		if (busy || source && !await confirmDialog(goBackPrompt(r))) return;
		setBusy(true);
		report("");
		const { ok, status, body, error } = await api(`/agents/${encodeURIComponent(r.user_id)}/resume`, source ? { json: {
			source: true,
			apply: true
		} } : { method: "POST" });
		if (!status) report("Resume not confirmed. Check the agent's status before retrying.");
		else if (ok && body) {
			const launched = body.launch === "ok";
			report(launched ? `Resuming in ${body.pane_label} (${body.cwd}).` : `Window ${body.pane_label} opened; the launch was not confirmed.`, launched);
		} else report(`Could not resume: ${error}`);
		setBusy(false);
		refresh();
	};
	return m$1`<button type="button" class="mini resume-agent" disabled=${busy} onClick=${resume}>
    ${busy ? "resuming…" : source ? `go back to ${source}` : "resume agent"}</button>`;
}
//#endregion
//#region web/src/tasks.js
function TaskCard({ t, agentIds, teams, blockers, refresh }) {
	const holder = taskHolder(t, teams, agentIds);
	const [showNote, setShowNote] = d(false);
	const when = stamp(t.created_at);
	const blocked = blockers.length > 0 && t.status !== "done";
	const deps = t.depends_on || [];
	return m$1`<div class=${`tcard ${blocked ? "blocked" : ""}`}>
    <div class="t"><${TaskOpener} task=${t} teams=${teams} holder=${holder}>${t.title}</${TaskOpener}></div>
    <div class="meta"><span class="tid">#${t.id}</span> · <span title=${`created ${when.full}`}>created ${when.short}</span>${deps.length > 0 ? ` · after ${deps.map((d) => `#${d}`).join(" ")}` : ""}${t.description ? ` · ${t.description}` : ""}${t.worktree ? ` · worktree ${t.worktree}` : ""}</div>
    ${blocked && m$1`<div class="meta blocked-tag" title="dependencies not yet done">blocked by ${blockers.map((d) => `#${d}`).join(" ")}</div>`}
    <${AttachmentList} files=${t.attachments} />
    ${t.assignee && m$1`<div class="meta">${t.status === "open" ? "assigned to" : t.status === "done" ? "done by" : "picked up by"} <a class="agent-link" href=${focusHash(t.assignee)}
        title=${`Open ${t.assignee}`}>${t.assignee}</a><${Crown} teams=${teams} user=${t.assignee} /></div>`}
    ${t.note && m$1`<div class="tnote">
      <button type="button" class="tnote-toggle" onClick=${() => setShowNote(!showNote)}>${showNote ? "▾" : "▸"} how to verify</button>
      ${showNote && m$1`<div class="tnote-body">${t.note}</div>`}
    </div>`}
    ${t.comment_count > 0 && m$1`<div class="meta tcomments" title=${`latest comment ${stamp(t.last_comment_at).full}`}>💬 ${commentSummary(t)}</div>`}
    <div class="foot">
      <${TaskTrash} task=${t} refresh=${refresh} />
      <${TaskAssign} task=${t} teams=${teams} agentIds=${agentIds} refresh=${refresh} />
      <${TaskPing} task=${t} holder=${holder} onPinged=${refresh} />
      <${TaskStatusActions} task=${t} refresh=${refresh} />
    </div>
  </div>`;
}
var DONE_ON_BOARD = 10;
var CREATE_TIMEOUT_MS = 2e4;
function TaskComposer({ state, refresh, user = "", team = null, onClose, onCreated }) {
	const dialog = A(null);
	const draftKey = `agent-swarm:task-draft:${team ? `team:${team.id}` : user || "board"}`;
	const [draft] = d(() => readJSON(draftKey) || {});
	const [title, setTitle] = d(draft.title || "");
	const [description, setDescription] = d(draft.description || "");
	const ownTeam = team || queenTeam(state.teams || [], user);
	const [assignee, setAssignee] = d(() => draft.assignee ?? (ownTeam ? `t:${ownTeam.id}` : user));
	const [files, setFiles] = d(Array.isArray(draft.files) ? draft.files.filter((f) => typeof f === "string") : []);
	const [status, setStatus] = d("");
	const agents = state.recipients.filter((r) => r.pane_alive || r.user_id === user || r.user_id === assignee);
	const teams = state.teams || [];
	const targetExists = !assignee || (assignee.startsWith("t:") ? teams.some((t) => `t:${t.id}` === assignee) : agents.some((r) => r.user_id === assignee));
	const attachments = useAttachments(files, (next) => text.edit(setFiles)(next), setStatus, draftKey);
	const text = useTextForm({
		place: `${draftKey}`,
		fields: [{
			value: title,
			set: setTitle,
			what: "the title",
			oneLine: true
		}, {
			value: description,
			set: setDescription,
			what: "the details"
		}],
		ready: (live) => !attachments.uploading && targetExists && (!!title.trim() || live === 0),
		submit: () => submit(),
		waiting: "Transcribing, then creating the task…",
		failed: "Task not created; draft kept.",
		popup: true
	});
	const { busy, pending, locked } = text;
	const posting = A(false);
	const [openedAt] = d(() => location.hash);
	h(() => {
		const left = () => {
			if (location.hash !== openedAt && !posting.current) onClose();
		};
		addEventListener("hashchange", left);
		return () => removeEventListener("hashchange", left);
	}, []);
	h(() => {
		writeJSON(draftKey, title || description || files.length ? {
			title,
			description,
			assignee,
			files
		} : null);
	}, [
		draftKey,
		title,
		description,
		assignee,
		files
	]);
	const submit = async () => {
		posting.current = true;
		setStatus("Creating task…");
		const body = {
			title: title.trim(),
			description: description.trim() || null,
			attachments: files
		};
		if (assignee.startsWith("t:")) body.team_id = Number(assignee.slice(2));
		else {
			if (team) body.team_id = team.id;
			if (assignee) body.assignee = assignee;
		}
		const wait = new AbortController();
		const timer = setTimeout(() => wait.abort(), CREATE_TIMEOUT_MS);
		try {
			const { ok, status: code, body: result, error } = await api("/tasks", {
				json: body,
				signal: wait.signal
			});
			if (!ok || !result?.task?.id) {
				setStatus(code >= 400 && code < 500 ? `Task not created: ${result?.detail?.error || error}. Draft kept.` : `Creation not confirmed${error ? ` (${error})` : ""}. Check the task history before retrying; draft kept.`);
				return false;
			}
			const confirmation = `Created task #${result.task.id}${result.task.assignee ? ` · assigned to ${result.task.assignee}` : result.task.team_id ? " · assigned to team" : " · unassigned"}.`;
			writeJSON(draftKey, null);
			setTitle("");
			setDescription("");
			setFiles([]);
			onCreated(confirmation);
			dialog.current?.close();
			refresh();
		} finally {
			clearTimeout(timer);
			posting.current = false;
		}
	};
	const form = m$1`<form class=${`text-form task-composer ${attachments.dragging ? "dragging" : ""}`} ...${text.props} ...${locked ? {} : attachments.dropProps}>
    <div class="text-field">
      <input class="task-title" aria-label="Task title" placeholder="What needs doing?" autofocus required=${text.active !== 0}
        ...${text.field(0)} onPaste=${locked ? void 0 : attachments.onPaste} />
      ${text.mic(0)}
    </div>
    <div class="text-field">
      <textarea aria-label="Task details" placeholder=${`Details (optional) · Enter to create · ${ENTER_HINT}`} rows="3"
        ...${text.field(1)} onPaste=${locked ? void 0 : attachments.onPaste} />
      ${text.mic(1)}
    </div>
    ${text.recordings()}
    <${AttachmentPicker} files=${files} controls=${attachments} disabled=${locked} />
    <div class="task-compose-actions"><label>Assign to <select aria-label="Task assignee" value=${assignee} disabled=${locked} onChange=${(e) => text.edit(setAssignee)(e.target.value)}>
      <option value="">Unassigned</option>
      ${!targetExists && m$1`<option value=${assignee} disabled>${assignee} (unavailable)</option>`}
      ${teams.length > 0 && m$1`<optgroup label="Teams">${teams.map((t) => m$1`<option value=${`t:${t.id}`}>${teamOption(t)}</option>`)}</optgroup>`}
      <optgroup label="Agents">${agents.map((r) => m$1`<option value=${r.user_id}>${r.user_id}${queenSuffix(teams, r.user_id)} · ${machineName(r.node)}${r.pane_alive ? "" : " (offline)"}</option>`)}</optgroup>
    </select></label><button class="act" disabled=${!text.canSubmit}
      title=${text.recording && !pending ? "Stop dictation and create the task" : text.starting ? "Waiting for the microphone" : null}>${busy ? "creating…" : pending ? "transcribing…" : "create task"}</button></div>
    ${!targetExists && m$1`<p class="task-compose-status">Assignee unavailable. Pick another.</p>`}
    ${text.note && m$1`<p class="task-compose-status" role="status">${text.note}</p>`}
    ${status && m$1`<p class="task-compose-status" role="status">${status}</p>`}
  </form>`;
	return m$1`<${Dialog} dialogRef=${dialog} className="task-dialog" labelledBy="task-dialog-title"
      onClose=${onClose} locked=${busy || !!attachments.uploading}>
    <header class="task-dialog-heading">
      <h2 id="task-dialog-title">New task${team || user ? ` for ${team ? team.name : user}` : ""}</h2>
      <button type="button" class="mini" disabled=${busy || !!attachments.uploading}
        onClick=${() => dialog.current.close()}>close</button>
    </header>
    ${form}
  </${Dialog}>`;
}
function TeamBoard({ state, refresh, tasks, teamId }) {
	const agentIds = state.recipients.filter((r) => r.pane_alive).map((r) => r.user_id);
	const teams = state.teams || [];
	const byId = new Map(state.tasks.map((t) => [t.id, t]));
	return m$1`<div>
    <div class="board">
      ${[
		["open", "open"],
		["picked_up", "picked up"],
		["done", "done"]
	].map(([status, label]) => {
		const all = tasks.filter((t) => t.status === status);
		const items = status === "done" ? [...all].sort((a, b) => b.updated_at - a.updated_at).slice(0, DONE_ON_BOARD) : all;
		return m$1`<div key=${status} class=${`col ${status}`}>
          <div class="colhead">${label}<span class="n">${all.length}</span></div>
          <div class="cards">
            ${items.length === 0 ? m$1`<div class="colempty">none</div>` : items.map((t) => m$1`<${TaskCard} key=${t.id} t=${t}
                  agentIds=${agentIds} teams=${teams}
                  blockers=${(t.depends_on || []).filter((d) => (byId.get(d) || {}).status !== "done")}
                  refresh=${refresh} />`)}
          </div>
          ${status === "done" && all.length > 0 && m$1`<a class="col-more" href=${historyHash({
			status: "done",
			teamId
		})}
            title="Search this team's done tasks">${all.length > items.length ? `all ${all.length} done tasks →` : "search done tasks →"}</a>`}
        </div>`;
	})}
    </div>
  </div>`;
}
function TeamTasks({ teamId, state, refresh }) {
	const [tasks, setTasks] = d(null);
	const [error, setError] = d(false);
	const [retry, setRetry] = d(0);
	h(() => {
		const controller = new AbortController();
		const { signal } = controller;
		api(`/teams/${teamId}/tasks`, {
			signal,
			cache: "no-store"
		}).then(({ ok, body }) => {
			if (signal.aborted) return;
			const valid = ok && Array.isArray(body?.tasks);
			if (valid) setTasks(body.tasks.filter((t) => t.team_id === teamId));
			setError(!valid);
		});
		return () => controller.abort();
	}, [
		teamId,
		state.tasks,
		state.task_counts,
		retry
	]);
	return m$1`<${S}>
    ${error && m$1`<div class="board-error" role="alert">Could not load team tasks.
      <button type="button" class="mini" onClick=${() => setRetry((n) => n + 1)}>retry</button>
    </div>`}
    ${tasks ? m$1`<${TeamBoard} state=${state} refresh=${refresh} tasks=${tasks} teamId=${teamId} />` : !error && m$1`<p class="board-status" role="status">Loading team tasks…</p>`}
  </${S}>`;
}
function AgentTaskRow({ t, taskIds, agentIds, teams, refresh }) {
	const holder = taskHolder(t, teams, agentIds);
	return m$1`<div class=${`trow ${t.status}`}>
    <span class="t"><${TaskOpener} task=${t} teams=${teams} holder=${holder}><span class="tid">#${t.id}</span> ${t.title}</${TaskOpener}><${AttachmentList} files=${t.attachments} />
      ${t.comment_count > 0 && m$1`<span class="trow-comments" title=${`latest comment ${stamp(t.last_comment_at).full}`}>💬 ${commentSummary(t)}</span>`}
      ${t.note && m$1`<details class="task-row-note"><summary>How to verify</summary><div>${t.note}</div></details>`}
    </span>
    <span class=${`pill ${t.status}`}>${t.status.replace("_", " ")}</span>
    <${TaskAssign} task=${t} teams=${teams} agentIds=${taskIds} live=${agentIds} refresh=${refresh} />
    ${t.assignee && m$1`<a class="trow-agent" href=${focusHash(t.assignee)}
      title=${`Open ${t.assignee}`}><span>open ${t.assignee} →</span></a>`}
    <${TaskPing} task=${t} holder=${holder} onPinged=${refresh} />
    <${TaskStatusActions} task=${t} refresh=${refresh} />
  </div>`;
}
//#endregion
//#region web/src/spawn-control.js
var DEFAULT_MODEL = "default";
var DEFAULT_EFFORT = "";
var machineLabel = (n) => n.local ? `${n.name} (hub)` : n.gone ? `${n.name} (no longer enrolled)` : n.connected ? n.name : `${n.name} (not connected)`;
function SpawnControl({ refresh, nodes }) {
	const [harnesses, setHarnesses] = d([]);
	const [terminals, setTerminals] = d({});
	const [terminal, setTerminal] = d("tmux");
	const [node, setNode] = d("");
	const [flavor, setFlavor] = d("claude");
	const [model, setModel] = d(DEFAULT_MODEL);
	const [effort, setEffort] = d(DEFAULT_EFFORT);
	const [dir, setDir] = d("");
	const [busy, setBusy] = d(false);
	const [err, setErr] = d("");
	h(() => {
		let live = true;
		const load = () => api("/api/spawn-options").then(({ body }) => {
			if (!live) return;
			if (body?.harnesses) setHarnesses(body.harnesses);
			if (body?.terminals && typeof body.terminals === "object") setTerminals(body.terminals);
		});
		const onVisible = () => {
			if (document.visibilityState === "visible") load();
		};
		load();
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			live = false;
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, []);
	const target = spawnTarget(nodes, node, harnesses);
	const offered = target.harnesses || [];
	const harness = offered.find((h) => h.flavor === flavor) || {};
	const models = harness.models || [];
	const levels = (model === DEFAULT_MODEL ? null : (harness.model_efforts || {})[model]) || harness.efforts || [];
	const level = levels.includes(effort) ? effort : DEFAULT_EFFORT;
	const dirs = target.dirs || [];
	const cwd = dirs.includes(dir) ? dir : dirs[0] || "";
	const localName = (nodes || []).find((n) => n.local)?.name;
	const rexOn = (machineName) => {
		const listed = terminals[machineName];
		return Array.isArray(listed) ? listed.find((t) => t.name === "rex") || null : null;
	};
	const machine = target.node || localName;
	const rexChoice = rexOn(machine);
	const term = terminal;
	const rexBlocked = term === "rex" && !rexChoice?.available ? `Rex cannot start an agent on ${machine} now: ${rexChoice?.reason || "not reported"}` : null;
	const pickFlavor = (f) => {
		setFlavor(f);
		setModel(DEFAULT_MODEL);
		setEffort(DEFAULT_EFFORT);
	};
	const pickNode = (n) => {
		setNode(n);
		const next = spawnTarget(nodes, n, harnesses);
		if (next.ok && next.harnesses.length && !next.harnesses.some((h) => h.flavor === flavor)) pickFlavor(next.harnesses[0].flavor);
		if (!rexOn(next.node || localName)?.available) setTerminal("tmux");
	};
	const enrolled = nodes || [];
	const choices = enrolled.some((n) => n.name === node) || !node ? enrolled : enrolled.concat([{
		name: node,
		connected: false,
		gone: true
	}]);
	const spawn = async (e) => {
		e.preventDefault();
		if (!target.ok) {
			setErr(target.reason);
			return;
		}
		if (rexBlocked) {
			setErr(rexBlocked);
			return;
		}
		setBusy(true);
		setErr("");
		const body = {
			flavor,
			model: model === DEFAULT_MODEL ? null : model
		};
		if (level) body.effort = level;
		if (target.remote) body.node = target.node;
		if (cwd) body.cwd = cwd;
		if (term !== "tmux") body.terminal = term;
		const res = await api("/agents/spawn", { json: body });
		const outcome = res.status ? spawnOutcome(res.status >= 200 && res.status < 300, res.body) : null;
		if (!outcome) setErr(`not confirmed: ${unansweredOutcome().reason}`);
		else if (outcome.status === "failed") setErr(`spawn failed: ${outcome.reason}`);
		else if (outcome.status === "unknown") setErr(`spawn outcome unknown: ${outcome.reason}${outcome.user ? ` (registered as ${outcome.user})` : ""}`);
		else if (outcome.status === "uncertain") setErr(`spawn not confirmed: ${outcome.reason}; check the agents list`);
		setBusy(false);
		refresh();
	};
	const flavors = offered.length ? offered.map((h) => h.flavor) : [];
	return m$1`<form class="spawn" onSubmit=${spawn}>
    <div class="spawn-heading">Spawn agent</div>
    ${(enrolled.length > 1 || node) && m$1`<select title="machine" value=${node} onChange=${(e) => pickNode(e.target.value)}>
      ${choices.map((n) => m$1`<option key=${n.name} value=${n.local ? "" : n.name} disabled=${!n.local && !n.connected}>${machineLabel(n)}</option>`)}
    </select>`}
    ${!target.ok && m$1`<span class="spawn-note">${target.reason}. Pick a connected machine.</span>`}
    <select title="harness" value=${flavor} onChange=${(e) => pickFlavor(e.target.value)} disabled=${!target.ok}>
      ${flavors.map((f) => m$1`<option key=${f} value=${f}>${f}</option>`)}
    </select>
    <select title="model" value=${model} onChange=${(e) => setModel(e.target.value)}
      disabled=${models.length === 0}>
      <option value=${DEFAULT_MODEL}>default model</option>
      ${models.map((m) => m$1`<option key=${m} value=${m}>${m}</option>`)}
    </select>
    <select title="reasoning effort" aria-label="reasoning effort" value=${level}
      onChange=${(e) => setEffort(e.target.value)} disabled=${levels.length === 0}>
      <option value=${DEFAULT_EFFORT}>default effort</option>
      ${levels.map((l) => m$1`<option key=${l} value=${l}>${l} effort</option>`)}
    </select>
    ${dirs.length > 0 && m$1`<select title="start folder" aria-label="start folder" value=${cwd} onChange=${(e) => setDir(e.target.value)}>
      ${dirs.map((d) => m$1`<option key=${d} value=${d}>${d}</option>`)}
    </select>`}
    ${(rexChoice || term === "rex") && m$1`<select title="terminal" aria-label="terminal" value=${term} onChange=${(e) => setTerminal(e.target.value)}>
      <option value="tmux">tmux</option>
      <option value="rex" disabled=${!rexChoice?.available}>${rexChoice?.available ? "Rex" : `Rex (${rexChoice?.reason || "unavailable"})`}</option>
    </select>`}
    ${rexBlocked && m$1`<span class="spawn-note">${rexBlocked}. Pick tmux, or start a Rex server there.</span>`}
    <button class="act" type="submit" disabled=${busy || !target.ok || !!rexBlocked}>${busy ? "spawning…" : "spawn agent"}</button>
    ${err && m$1`<span style="color:var(--alert); font-size:11px">${err}</span>`}
  </form>`;
}
//#endregion
//#region web/src/long-press.js
var HOLD_MS$1 = 500;
var SLOP_PX = 8;
var press = null;
var cancel = () => {
	if (press) clearTimeout(press.timer);
	press = null;
};
function longPressProps(onPress) {
	return {
		onContextMenu: (e) => {
			if (e.shiftKey) return;
			e.preventDefault();
			if (press?.fired) return;
			cancel();
			onPress();
		},
		onTouchStart: (e) => {
			cancel();
			if (e.touches.length !== 1) return;
			const { clientX, clientY } = e.touches[0];
			const p = {
				x: clientX,
				y: clientY,
				fired: false
			};
			p.timer = setTimeout(() => {
				p.fired = true;
				onPress();
			}, HOLD_MS$1);
			press = p;
		},
		onTouchMove: (e) => {
			if (!press || press.fired) return;
			const t = e.touches[0];
			if (!t || Math.hypot(t.clientX - press.x, t.clientY - press.y) > SLOP_PX) cancel();
		},
		onTouchEnd: (e) => {
			const fired = press?.fired;
			cancel();
			if (fired && e.cancelable) e.preventDefault();
		},
		onTouchCancel: cancel
	};
}
//#endregion
//#region web/src/agent-tiles.js
function AgentTiles({ state, harness = null, onCreateTask }) {
	const agents = (state.recipients || []).filter((r) => r.pane_alive && agentShown(r, harness));
	return m$1`<nav class="agent-tiles" aria-label="Live agents">
    <div class="agent-tiles-heading"><span>${agents.length} live agents</span><span>Tap a bee to open · hold for a task</span></div>
    <div class="bee-grid">${agents.map((r) => {
		const status = agentStatus(r);
		const st = STATE[status] || STATE.unknown;
		const harness = harnessStyle(r.flavor);
		return m$1`<a key=${r.user_id} class="bee-tile" href=${focusHash(r.user_id)}
        ...${longPressProps(() => onCreateTask({ user: r.user_id }))}
        title=${[
			r.user_id,
			machineName(r.node),
			harness.label,
			st.word,
			agentPreview(r)
		].filter(Boolean).join(" · ")} style=${`--machine:${machineColor(r.node)}`}>
        <${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} working=${status === "working"} />
        <span class="bee-name">${r.user_id}<${Crown} teams=${state.teams} user=${r.user_id} /></span>
        <span class="bee-machine">${machineName(r.node)}</span>
        <span class="bee-state"><span class=${`status ${st.cls}`} aria-hidden="true"></span>${st.word} · ${harness.mark} ${harness.label}</span>
      </a>`;
	})}</div>
    ${!agents.length && m$1`<p class="agent-tiles-empty">No live ${harness ? `${harnessStyle(harness).label} ` : ""}agents. Offline agents are listed under their team.</p>`}
  </nav>`;
}
//#endregion
//#region web/src/team-bees.js
async function stopAgent(r, state, focusUser, refresh) {
	if (!await confirmDialog(stopAgentPrompt(r))) return;
	const result = await stopRequest(r.user_id);
	if (!result.ok) await showNotice(result.error);
	else if (focusUser === r.user_id) {
		const next = state.recipients.find((x) => x.pane_alive && x.user_id !== r.user_id);
		location.hash = next ? focusHash(next.user_id) : "#/";
	}
	refresh();
}
async function retireAgents(ids, refresh) {
	const names = ids.length > 6 ? `${ids.slice(0, 6).join(", ")} and ${ids.length - 6} more` : ids.join(", ");
	if (!ids.length || !await confirmDialog(`Retire ${names}? ${ids.length > 1 ? "They leave" : "It leaves"} the dashboard and ${ids.length > 1 ? "their teams" : "its team"}. History is archived, unfinished tasks are reopened, and the names can be used again.`)) return null;
	const { ok, status, body, error } = await api("/recipients/retire", { json: { user_ids: ids } });
	try {
		if (!ok || !body) {
			await showNotice(status ? `Could not retire: ${error}` : "Could not retire. Try again.");
			return null;
		}
		if (body.kept_live.length) await showNotice(`Still running, so not retired: ${body.kept_live.join(", ")}`);
		if (Object.keys(body.failures || {}).length) await showNotice(Object.entries(body.failures).map(([user, error]) => `Could not retire ${user}: ${error}`).join("\n"));
		return body;
	} finally {
		refresh();
	}
}
function RetireButton({ ids, refresh, label, onDone = () => {} }) {
	const [busy, setBusy] = d(false);
	return m$1`<button type="button" class="mini retire" disabled=${busy || !ids.length} onClick=${async (e) => {
		e.preventDefault();
		e.stopPropagation();
		setBusy(true);
		const body = await retireAgents(ids, refresh);
		setBusy(false);
		if (body?.retired.length) onDone(body);
	}}>${busy ? "retiring…" : label}</button>`;
}
var AGENT_DRAG_TYPE = "application/x-agent-swarm-agent";
async function moveAgent(user, teamId, refresh) {
	if (!await setAgentTeam(user, teamId)) await showNotice(`Could not move ${user}. Check the hub and try again.`);
	refresh();
}
function AgentMenu({ user, state, refresh, focusUser, onCreateTask, onDone }) {
	const dialog = A(null);
	const [busy, setBusy] = d(false);
	const r = state.recipients.find((x) => x.user_id === user);
	const teams = state.teams || [];
	const current = teams.some((t) => t.id === r?.team_id) ? r.team_id : null;
	const close = () => dialog.current?.close();
	const move = async (teamId) => {
		setBusy(true);
		await moveAgent(user, teamId, refresh);
		close();
	};
	const choice = (teamId, label) => m$1`<button key=${teamId ?? "none"} type="button" role="menuitemradio"
    aria-checked=${current === teamId} disabled=${busy || current === teamId} onClick=${() => move(teamId)}>${label}</button>`;
	return m$1`<${Dialog} dialogRef=${dialog} className="agent-menu" label=${`Actions for ${user}`} onClose=${onDone} locked=${busy} closeOnBackdrop>
    <h2>${user}</h2>
    <div class="agent-menu-actions">
      <button type="button" class="act" disabled=${busy} onClick=${() => {
		onDone();
		onCreateTask({ user });
	}}>+ new task</button>
      <a href=${agentHash(user)} onClick=${close}>open page</a>
    </div>
    <h3 id="agent-menu-teams">move to team</h3>
    <div class="agent-menu-teams" role="menu" aria-labelledby="agent-menu-teams">
      ${teams.map((t) => choice(t.id, t.name))}
      ${choice(null, "no team")}
    </div>
    <div class="agent-menu-end">
      ${r?.pane_alive && m$1`<button type="button" class="mini danger" disabled=${busy}
        onClick=${() => {
		onDone();
		stopAgent(r, state, focusUser, refresh);
	}}>stop agent</button>`}
      <button type="button" class="mini" disabled=${busy} onClick=${close}>close</button>
    </div>
  </${Dialog}>`;
}
async function persistTeamOrder(teamIds, refresh) {
	const res = await api("/teams/reorder", { json: { order: teamIds } });
	if (res.ok) await refresh();
	else await showNotice(res.status ? `Could not save team order: ${res.error}` : "Could not save team order. Check the hub before moving more teams.");
}
function agentDropProps(setOver, onDropUser) {
	return {
		onDragOver: (e) => {
			if (![...e.dataTransfer.types].includes(AGENT_DRAG_TYPE)) return;
			e.preventDefault();
			e.dataTransfer.dropEffect = "move";
			setOver(true);
		},
		onDragLeave: (e) => {
			if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
		},
		onDrop: (e) => {
			e.preventDefault();
			setOver(false);
			const user = e.dataTransfer.getData(AGENT_DRAG_TYPE);
			if (user) onDropUser(user);
		}
	};
}
function NewTeam({ refresh }) {
	const [name, setName] = d("");
	const [busy, setBusy] = d(false);
	const [error, setError] = d("");
	const create = async (e) => {
		e.preventDefault();
		if (!name.trim() || busy) return;
		setBusy(true);
		setError("");
		const res = await api("/teams", { json: { name: name.trim() } });
		if (res.ok) {
			setName("");
			refresh();
		} else setError(res.status ? res.error : "Team creation not confirmed. Check the team list before retrying.");
		setBusy(false);
	};
	return m$1`<form class="newteam" onSubmit=${create}>
    <input type="text" placeholder="team name" value=${name} disabled=${busy}
      onInput=${(e) => {
		setName(e.target.value);
		setError("");
	}} />
    <button class="act" type="submit" disabled=${busy}>${busy ? "creating…" : "new team"}</button>
    ${error && m$1`<p class="team-manage-error" role="alert">${error}</p>`}
  </form>`;
}
var VIEW_KEY = "agent-swarm:sidebar-agents-view";
var AGENTS_VIEWS = [["teams", "teams"], ["tiles", "tiles"]];
var COLLAPSED_TEAMS_KEY = "agent-swarm:collapsed-teams";
function TeamManage({ team, members, focusQueen, refresh, onDone }) {
	const [name, setName] = d(team.name);
	const [queen, setQueen] = d(team.queen || "");
	const [objective, setObjective] = d("");
	const [busy, setBusy] = d(false);
	const [error, setError] = d("");
	const dialog = A(null);
	const close = () => dialog.current?.close();
	const remove = async () => {
		if (busy || !await confirmDialog(`Remove team ${team.name}? Its agents keep running.`, { confirmLabel: "remove team" })) return;
		setBusy(true);
		const res = await api(`/teams/${team.id}`, { method: "DELETE" });
		if (!res.ok) {
			setError(res.status ? `Could not remove ${team.name}: ${res.error}` : `Could not remove ${team.name}: the hub did not answer.`);
			setBusy(false);
			return;
		}
		close();
		refresh();
	};
	const save = async (e) => {
		e.preventDefault();
		if (busy) return;
		const trimmed = name.trim();
		if (!trimmed) {
			setError("Team name cannot be empty.");
			return;
		}
		const body = {};
		if (trimmed !== team.name) body.name = trimmed;
		if (queen !== (team.queen || "")) {
			body.queen = queen || null;
			if (queen) body.objective = objective.trim() || null;
		}
		if (!Object.keys(body).length) {
			close();
			return;
		}
		setError("");
		setBusy(true);
		const res = await api(`/teams/${team.id}`, {
			method: "PATCH",
			json: body
		});
		if (!res.ok) {
			setError(res.status ? res.error : "Could not save team: the hub did not answer.");
			setBusy(false);
			return;
		}
		setBusy(false);
		close();
		refresh();
	};
	const offlineQueen = team.queen && !members.some((r) => r.user_id === team.queen);
	return m$1`<${Dialog} dialogRef=${dialog} className="team-edit-dialog" label=${`Edit team ${team.name}`}
      onClose=${onDone} locked=${busy}>
    <h2>Edit team ${team.name}</h2>
    <form class="team-manage" onSubmit=${save}>
    <label>Team name <input autofocus=${!focusQueen} type="text" aria-label="Team name" value=${name} disabled=${busy}
      onInput=${(e) => {
		setName(e.target.value);
		setError("");
	}} /></label>
    <label>Queen <select autofocus=${focusQueen} aria-label=${`Queen of ${team.name}`} value=${queen} disabled=${busy} onChange=${(e) => setQueen(e.target.value)}>
      <option value="">no queen</option>
      ${members.map((r) => m$1`<option key=${r.user_id} value=${r.user_id}>${r.user_id}${r.pane_alive ? "" : " (offline)"}</option>`)}
      ${offlineQueen && m$1`<option value=${team.queen}>${team.queen} (offline)</option>`}
    </select></label>
    ${queen && queen !== team.queen && m$1`<input type="text" aria-label="Objective for the queen" placeholder="objective (optional)"
      value=${objective} disabled=${busy} onInput=${(e) => setObjective(e.target.value)} />`}
    ${error && m$1`<p class="team-manage-error" role="alert">${error}</p>`}
    <div class="page-dialog-actions">
      <button type="button" class="mini" disabled=${busy} onClick=${close}>cancel</button>
      <button class="act" disabled=${busy}>${busy ? "saving…" : "save"}</button>
    </div>
    </form>
    <div class="team-edit-remove"><button type="button" class="mini danger" disabled=${busy}
      aria-label=${`Remove team ${team.name}`} onClick=${remove}>remove team</button></div>
  </${Dialog}>`;
}
function TeamMate({ r, team, unread, supervisor = false }) {
	const st = STATE[agentStatus(r)] || STATE.unknown;
	return m$1`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />
    <span class="team-mate-name">${r.user_id}</span>
    <${ErrorMark} error=${r.activity?.error} />
    <${Crown} teams=${team} user=${r.user_id} />
    ${supervisor && m$1`<span class="crown supervisor" title="swarm supervisor">✪</span>`}
    <span class=${`status ${st.cls}`}></span>
    ${unread && m$1`<span class="team-mate-unread" title="new reply">●</span>`}`;
}
function TeamBees({ state, refresh, harness = null, unreadFor, focusUser = null, onCreateTask, onHold, inPage }) {
	const [dragging, setDragging] = d(null);
	const [over, setOver] = d(null);
	const [managing, setManaging] = d(null);
	const [teamDrag, setTeamDragState] = d(null);
	const teamDragRef = A(null);
	const setTeamDrag = (drag) => {
		teamDragRef.current = drag;
		setTeamDragState(drag);
	};
	const [reorderBusy, setReorderBusy] = d(false);
	const teamRowsRef = A(/* @__PURE__ */ new Map());
	const [collapsed, setCollapsed] = d(() => new Set(readJSON(COLLAPSED_TEAMS_KEY, [])));
	const toggle = (key, open) => setCollapsed((prev) => {
		const next = new Set(prev);
		if (open) next.delete(key);
		else next.add(key);
		writeJSON(COLLAPSED_TEAMS_KEY, [...next]);
		return next;
	});
	const live = state.recipients.filter((r) => r.pane_alive && agentShown(r, harness));
	const offline = state.recipients.filter((r) => !r.pane_alive && !r.reserved && agentShown(r, harness));
	const teams = state.teams || [];
	const groups = teams.map((t) => ({
		key: `t:${t.id}`,
		name: t.name,
		queen: t.queen,
		members: live.filter((r) => r.team_id === t.id).sort((a, b) => (b.user_id === t.queen) - (a.user_id === t.queen) || a.user_id.localeCompare(b.user_id)),
		gone: offline.filter((r) => r.team_id === t.id).map((r) => r.user_id).sort(),
		teamId: t.id
	}));
	const loners = live.filter((r) => !teams.some((t) => t.id === r.team_id)).sort((a, b) => a.user_id.localeCompare(b.user_id));
	const lonersGone = offline.filter((r) => !teams.some((t) => t.id === r.team_id)).map((r) => r.user_id).sort();
	let teamIndex = 0;
	groups.forEach((g) => {
		g.teamIndex = g.teamId === null ? null : teamIndex++;
	});
	groups.push({
		key: "none",
		name: "no team",
		queen: null,
		members: loners,
		gone: lonersGone,
		teamId: null,
		teamIndex: null
	});
	const orderedGroups = dragging ? [...groups].sort((a, b) => Number(!a.members.length) - Number(!b.members.length)) : teamDrag ? groups : groups.filter((g) => g.teamId !== null || g.members.length || g.gone.length);
	const editingTeam = teams.find((t) => t.id === managing?.id);
	const teamGroups = groups.filter((g) => g.teamId !== null);
	const insertionIndex = (clientY, draggedId) => {
		let at = 0;
		for (const group of teamGroups) {
			if (group.teamId === draggedId) continue;
			const el = teamRowsRef.current.get(group.teamId);
			if (!el) continue;
			const rect = el.getBoundingClientRect();
			if (clientY >= rect.top + rect.height / 2) at += 1;
		}
		return at;
	};
	const resetTeamDrag = () => setTeamDrag(null);
	const moveRelative = async (teamId, delta) => {
		if (reorderBusy) return;
		const current = teams.map((t) => t.id);
		const from = current.indexOf(teamId);
		const to = Math.max(0, Math.min(current.length - 1, from + delta));
		if (from === to) return;
		const next = [...current];
		[next[from], next[to]] = [next[to], next[from]];
		setReorderBusy(true);
		await persistTeamOrder(next, refresh);
		setReorderBusy(false);
	};
	const moveTeamDrag = (e) => {
		const drag = teamDragRef.current;
		if (!drag) return;
		e.preventDefault();
		setTeamDrag({
			...drag,
			target: insertionIndex(e.clientY, drag.id)
		});
	};
	const startTeamDrag = (e, group) => {
		if (reorderBusy || e.button !== void 0 && e.button !== 0) return;
		e.preventDefault();
		e.currentTarget.setPointerCapture?.(e.pointerId);
		setTeamDrag({
			id: group.teamId,
			target: group.teamIndex
		});
	};
	const finishTeamDrag = async () => {
		const drag = teamDragRef.current;
		if (!drag) return;
		const current = teams.map((t) => t.id);
		const filtered = current.filter((id) => id !== drag.id);
		const at = Math.max(0, Math.min(filtered.length, drag.target));
		const next = [
			...filtered.slice(0, at),
			drag.id,
			...filtered.slice(at)
		];
		setTeamDrag(null);
		if (next.join(",") === current.join(",")) return;
		setReorderBusy(true);
		await persistTeamOrder(next, refresh);
		setReorderBusy(false);
	};
	const stopOver = over === "stop";
	const dropAgent = (user, target) => {
		const from = live.find((r) => r.user_id === user);
		if (!from) return;
		if (target === "stop") return stopAgent(from, state, focusUser, refresh);
		const teamId = target === "none" ? null : Number(target.slice(2));
		if ((teams.some((t) => t.id === from.team_id) ? from.team_id : null) !== teamId) moveAgent(user, teamId, refresh);
	};
	const stopDrop = agentDropProps((on) => setOver((cur) => on ? "stop" : cur === "stop" ? null : cur), (user) => {
		setDragging(null);
		dropAgent(user, "stop");
	});
	const forms = m$1`<${NewTeam} refresh=${refresh} /><${SpawnControl} refresh=${refresh} nodes=${state.nodes || []} />`;
	return m$1`<div class="team-bees">
    ${!live.length && m$1`<p class="agent-tiles-empty">No live ${harness ? `${harnessStyle(harness).label} ` : ""}agents.</p>`}
    ${orderedGroups.map((g) => {
		const busy = g.members.filter((r) => agentStatus(r) === "working").length;
		const attention = g.members.filter((r) => agentStatus(r) === "needs_attention").length;
		const drop = agentDropProps((on) => setOver((cur) => on ? g.key : cur === g.key ? null : cur), (user) => {
			setDragging(null);
			dropAgent(user, g.key);
		});
		const edit = (e, focusQueen) => {
			e.preventDefault();
			e.stopPropagation();
			setManaging({
				id: g.teamId,
				focusQueen
			});
		};
		const team = g.teamId === null ? null : teams.find((t) => t.id === g.teamId);
		const empty = !g.members.length && !g.gone.length;
		const others = teamDrag ? teamGroups.filter((t) => t.teamId !== teamDrag.id) : [];
		const reorderClass = !teamDrag || g.teamId === null ? "" : others[teamDrag.target]?.teamId === g.teamId ? "reorder-before" : teamDrag.target >= others.length && others.at(-1)?.teamId === g.teamId ? "reorder-after" : "";
		const teamRowRef = g.teamId === null ? void 0 : (el) => {
			if (el) teamRowsRef.current.set(g.teamId, el);
			else teamRowsRef.current.delete(g.teamId);
		};
		return m$1`<details key=${g.key} ref=${teamRowRef} data-team-id=${g.teamId} class=${`team-bees-group ${g.key === "none" ? "loose" : ""} ${empty && !dragging ? "empty" : ""} ${over === g.key ? "over" : ""} ${reorderClass} ${teamDrag?.id === g.teamId ? "dragging" : ""}`}
        open=${!collapsed.has(g.key)} onToggle=${(e) => toggle(g.key, e.currentTarget.open)} ...${drop}>
      <summary>${team && m$1`<button type="button" class="team-bees-drag" aria-label=${`Reorder team ${g.name}`} title="Drag or use arrow keys to reorder" disabled=${reorderBusy}
          onClick=${(e) => {
			e.preventDefault();
			e.stopPropagation();
		}}
          onPointerDown=${(e) => startTeamDrag(e, g)} onPointerMove=${moveTeamDrag} onPointerUp=${finishTeamDrag} onPointerCancel=${resetTeamDrag}
          onKeyDown=${(e) => {
			if (e.key === "ArrowUp" || e.key === "ArrowDown") {
				e.preventDefault();
				e.stopPropagation();
				moveRelative(g.teamId, e.key === "ArrowUp" ? -1 : 1);
			} else if (e.key === "Escape") {
				e.preventDefault();
				resetTeamDrag();
			}
		}}><span aria-hidden="true">⠿</span></button>`}<span class="team-bees-title"><span class="team-bees-name">${g.name}</span>
        ${team && m$1`<button type="button" class=${`team-bees-queen ${team.queen ? "" : "none"}`}
          aria-label=${`Choose queen for ${team.name}${team.queen ? `, currently ${team.queen}` : ""}`}
          title=${`Choose queen for ${team.name}`} aria-haspopup="dialog" onClick=${(e) => edit(e, true)}>
          ${team.queen ? `♛ ${team.queen}` : "no queen"}</button>`}</span>
        <span class="team-bees-counts" title=${`${g.members.length} agents${busy ? `, ${busy} working` : ""}${attention ? `, ${attention} need you` : ""}`}>${g.members.length}${attention ? m$1` · <span class="attn">${attention}!</span>` : ""}</span>
        ${team && m$1`<span class="team-bees-actions">
          <${BoardLink} team=${team} iconOnly />
          <${TeamTaskButton} team=${team} onCreateTask=${onCreateTask} />
          <button type="button" aria-haspopup="dialog" aria-label=${`Manage team ${g.name}`} title=${`Edit team ${g.name}`}
            onClick=${(e) => edit(e, false)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
              <path d="m4 16-.8 4.8L8 20 20 8l-4-4zM14 6l4 4" /></svg>
          </button></span>`}</summary>
      <div class="team-bees-chips">${empty && dragging && m$1`<span class="team-bees-empty">drop here</span>`}${g.members.map((r) => {
			const st = STATE[agentStatus(r)] || STATE.unknown;
			return m$1`<a key=${r.user_id} class=${`team-mate ${focusUser === r.user_id ? "here" : ""}`}
          aria-current=${focusUser === r.user_id ? "page" : null} href=${agentHash(r.user_id)}
          style=${`--machine:${machineColor(r.node)}`} title=${[
				r.user_id,
				machineName(r.node),
				harnessStyle(r.flavor).label,
				st.word,
				agentPreview(r)
			].filter(Boolean).join(" · ")}
          ...${longPressProps(() => onHold(r.user_id))}
          draggable="true" onDragStart=${(e) => {
				e.dataTransfer.effectAllowed = "move";
				e.dataTransfer.setData(AGENT_DRAG_TYPE, r.user_id);
				e.dataTransfer.setData("text/plain", r.user_id);
				setDragging(r.user_id);
			}} onDragEnd=${() => {
				setDragging(null);
				setOver(null);
			}}>
          <${TeamMate} r=${r} team=${team} unread=${unreadFor(r.user_id)} supervisor=${state.supervisor?.user_id === r.user_id} />
        </a>`;
		})}</div>
      ${g.gone.length > 0 && m$1`<div class="team-bees-offline"><span title=${g.gone.join(", ")}>${g.gone.length} offline: ${g.gone.map((id, i) => m$1`${i ? ", " : ""}${id}<${Crown} teams=${team} user=${id} />`)}</span>
        <${RetireButton} ids=${g.gone} refresh=${refresh} label=${g.gone.length > 1 ? `retire all ${g.gone.length}` : "retire"} /></div>`}
    </details>`;
	})}
    ${editingTeam && m$1`<${TeamManage} team=${editingTeam}
      focusQueen=${managing.focusQueen} members=${state.recipients.filter((r) => r.team_id === editingTeam.id)} refresh=${refresh} onDone=${() => setManaging(null)} />`}
    ${dragging && m$1`<div class=${`team-bees-stop ${stopOver ? "over" : ""}`} ...${stopDrop}>drop here to stop ${dragging}</div>`}
    ${inPage ? m$1`<details class="team-bees-more"><summary>new team, new agent</summary>${forms}</details>` : forms}
  </div>`;
}
/** `inPage`: on the overview of a small window, where it has to be short: the
* forms are folded, and styles.css leaves out what a team's edit button has too. */
function AgentsPanel({ state, refresh, harness, setHarness, unreadFor, focusUser = null, onClose, onCreateTask, inPage = false }) {
	const [view, setView] = d(() => readStored(VIEW_KEY) === "tiles" ? "tiles" : "teams");
	const pick = (v) => {
		setView(v);
		writeStored(VIEW_KEY, v);
	};
	const [menuFor, setMenuFor] = d(null);
	const live = state.recipients.filter((r) => r.pane_alive && agentShown(r, harness)).length;
	return m$1`<div class="agents-panel">
    <div class="roster-heading"><h2>agents ${live > 0 && m$1`<span class="count">· ${live}</span>`}</h2>
      <${HarnessFilter} recipients=${state.recipients} harness=${harness} setHarness=${setHarness} />
      <button type="button" class="mini" aria-label="Hide agents" onClick=${onClose}>hide${inPage ? "" : " →"}</button></div>
    <div class="agents-view-switch" role="group" aria-label="Agents view">
      <span>view</span>
      ${AGENTS_VIEWS.map(([v, label]) => m$1`<button key=${v} type="button" aria-pressed=${view === v} onClick=${() => pick(v)}>${label}</button>`)}
    </div>
    ${view === "tiles" ? m$1`<${AgentTiles} state=${state} harness=${harness} onCreateTask=${({ user }) => setMenuFor(user)} />` : m$1`<${TeamBees} state=${state} refresh=${refresh} harness=${harness} unreadFor=${unreadFor} focusUser=${focusUser}
          onCreateTask=${onCreateTask} onHold=${setMenuFor} inPage=${inPage} />`}
    ${menuFor && state.recipients.some((r) => r.user_id === menuFor) && m$1`<${AgentMenu} key=${menuFor} user=${menuFor} state=${state} refresh=${refresh}
      focusUser=${focusUser} onCreateTask=${onCreateTask} onDone=${() => setMenuFor(null)} />`}
  </div>`;
}
//#endregion
//#region web/src/math-copy.js
function selectionWithTex(selection) {
	if (!selection?.rangeCount || selection.isCollapsed) return null;
	const range = selection.getRangeAt(0).cloneRange();
	const formula = (node) => (node.nodeType === 1 ? node : node.parentElement)?.closest(".math");
	const start = formula(range.startContainer), end = formula(range.endContainer);
	if (start) range.setStartBefore(start);
	if (end) range.setEndAfter(end);
	const content = range.cloneContents();
	const formulas = content.querySelectorAll(".math");
	if (!formulas.length) return null;
	for (const math of formulas) {
		const source = document.createElement("span");
		source.style.whiteSpace = "pre-wrap";
		source.textContent = math.dataset.tex;
		math.replaceWith(source);
	}
	const box = document.createElement("div");
	box.append(content);
	return box;
}
function shownText(box) {
	box.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
	document.body.append(box);
	try {
		return box.innerText;
	} finally {
		box.remove();
	}
}
function selectionText(selection) {
	const box = selectionWithTex(selection);
	return box ? shownText(box) : String(selection ?? "");
}
function copyTex(event) {
	if (event.defaultPrevented || event.target.closest?.("input, textarea")) return;
	const box = selectionWithTex(getSelection());
	if (!box) return;
	event.clipboardData.setData("text/html", box.innerHTML);
	event.clipboardData.setData("text/plain", shownText(box));
	event.preventDefault();
}
//#endregion
//#region web/src/scroll-follow.js
function createBottomFollower() {
	let pinned = true;
	let lastTop = 0;
	return {
		onScroll(el) {
			const top = Math.max(0, el.scrollTop);
			if (top + el.clientHeight >= el.scrollHeight - 8) pinned = true;
			else if (top < lastTop - 1) pinned = false;
			lastTop = top;
		},
		follow(el) {
			if (pinned) el.scrollTop = el.scrollHeight;
			lastTop = Math.max(0, el.scrollTop);
		},
		unpin() {
			pinned = false;
		},
		pinned() {
			return pinned;
		},
		pin() {
			pinned = true;
		}
	};
}
function createWalkie(deps) {
	let s = {
		phase: "idle",
		mode: null,
		since: 0,
		transcript: "",
		reply: null,
		note: "",
		summary: null,
		more: 0
	};
	let opening = null;
	let rec = null;
	let attempt = 0;
	let pressedAt = 0;
	let pending = null;
	let heard = 0;
	const spoken = /* @__PURE__ */ new Map();
	let reading = null;
	let newest = null;
	let latest = [];
	const listeners = /* @__PURE__ */ new Set();
	const set = (next) => {
		s = {
			...s,
			...next
		};
		listeners.forEach((l) => l(s));
	};
	const off = () => s.phase === "off";
	const rest = () => pending && !pending.sent && !pending.failed ? "sending" : pending?.sent && !pending.answered ? "waiting" : "idle";
	const shown = () => ({
		reply: reading ?? newest,
		more: reading ? [...spoken.keys()].filter((id) => id > reading.id).length : 0
	});
	const talking = () => [
		"starting",
		"listening",
		"transcribing"
	].includes(s.phase);
	function begin() {
		const mine = ++attempt;
		pressedAt = deps.now();
		reading = null;
		set({
			phase: "starting",
			mode: null,
			note: "",
			summary: null,
			...shown()
		});
		let broke = null;
		const onFail = (message) => {
			broke = message;
			if (mine !== attempt || s.phase !== "listening") return;
			attempt++;
			rec = null;
			set({
				phase: rest(),
				mode: null,
				note: message
			});
		};
		const controller = new AbortController();
		opening = controller;
		const opened = () => {
			if (opening === controller) opening = null;
		};
		deps.open(onFail, controller.signal).then((r) => {
			opened();
			if (mine !== attempt) {
				r.cancel();
				return;
			}
			if (broke) {
				r.cancel();
				set({
					phase: rest(),
					mode: null,
					note: broke
				});
				return;
			}
			rec = r;
			set({
				phase: "listening",
				since: deps.now()
			});
		}, (error) => {
			opened();
			if (mine !== attempt) return;
			set({
				phase: rest(),
				mode: null,
				note: error?.message || "Could not open the microphone."
			});
		});
	}
	function finish() {
		const r = rec;
		if (!r) return;
		rec = null;
		const floor = Math.max(0, ...latest.filter((m) => typeof m.id === "number").map((m) => m.id));
		pending = {
			clientId: deps.send(r.stop(), r.id),
			sent: false,
			failed: false,
			ownId: null,
			floor,
			answered: false
		};
		heard = Math.max(heard, floor);
		newest = null;
		set({
			phase: "transcribing",
			mode: null,
			transcript: "",
			note: "",
			...shown()
		});
	}
	const api = {
		state: () => s,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		press() {
			if (off() || s.phase === "starting" || s.phase === "transcribing") return;
			if (s.phase === "listening") {
				if (s.mode === "tap") finish();
				return;
			}
			if (s.phase === "blocked") {
				deps.resume();
				return;
			}
			deps.stopAll();
			begin();
		},
		release() {
			if (s.mode || !(s.phase === "starting" || s.phase === "listening")) return;
			if (s.phase === "starting") {
				set({ mode: "tap" });
				return;
			}
			if (deps.now() - pressedAt >= 350) {
				set({ mode: "hold" });
				finish();
			} else set({ mode: "tap" });
		},
		cancelHold() {
			if (!s.mode && (s.phase === "starting" || s.phase === "listening")) set({ mode: "tap" });
		},
		tap() {
			if (s.phase === "listening") {
				finish();
				return;
			}
			api.press();
			if (s.phase === "starting") set({ mode: "tap" });
		},
		limit() {
			if (s.phase === "listening") finish();
		},
		discard() {
			if (s.phase !== "starting" && s.phase !== "listening") return;
			attempt++;
			opening?.abort();
			opening = null;
			rec?.cancel();
			rec = null;
			set({
				phase: rest(),
				mode: null,
				note: "Recording discarded. Nothing sent."
			});
		},
		words({ clientId, text }) {
			if (off() || clientId !== pending?.clientId) return;
			pending.failed = false;
			set({
				transcript: text,
				note: "",
				phase: ["transcribing", "idle"].includes(s.phase) ? "sending" : s.phase
			});
		},
		settled({ clientId, ok, status, kind, reason, messageId }) {
			if (off() || !pending || clientId !== pending.clientId) return;
			if (ok && status === "cancelled") {
				pending = null;
				set({
					phase: rest(),
					note: "Cancelled. Nothing was sent."
				});
			} else if (ok) {
				pending.sent = true;
				pending.typed = status === "delivered" || status === "unknown";
				pending.ownId = typeof messageId === "number" ? messageId : null;
				set({
					note: status === "delivered" ? "" : status === "held" ? `Waiting: ${reason || "held"}. The hub delivers it when the agent is ready.` : `Outcome unknown: ${reason || status}. The agent may have it.`,
					phase: s.phase === "sending" ? "waiting" : s.phase
				});
				api.messages(latest);
			} else if (kind === "transient") set({
				note: `Not sent yet: ${reason}. The outbox will try again.`,
				phase: s.phase === "transcribing" ? "idle" : s.phase
			});
			else {
				pending.failed = true;
				set({
					note: `Not sent: ${reason}. It waits in the outbox.`,
					phase: ["sending", "transcribing"].includes(s.phase) ? "idle" : s.phase
				});
			}
		},
		messages(list) {
			latest = list;
			if (off() || !pending) return;
			if (!pending.sent) {
				const row = list.find((m) => typeof m.id === "number" && m.sender === "owner" && m.client_id === pending.clientId && [
					"delivered",
					"unknown",
					"held"
				].includes(m.status));
				if (!row) return;
				pending.sent = true;
				pending.failed = false;
				pending.ownId = row.id;
				pending.typed = row.status !== "held" && row.status !== "pending";
				set({
					note: row.status === "unknown" ? "Outcome unknown: the agent may have it." : row.status === "held" ? "Waiting: the hub delivers it when the agent is ready." : "",
					phase: s.phase === "sending" || s.phase === "idle" && !pending.answered ? "waiting" : s.phase
				});
			}
			if (!pending.sent) return;
			const own = pending.ownId == null ? null : list.find((m) => m.id === pending.ownId);
			if (own?.status === "cancelled" || own?.status === "failed") {
				const note = own.status === "cancelled" ? "Cancelled. Nothing was sent." : `Not delivered: ${own.delivery_error || "failed"}.`;
				pending = null;
				set({
					phase: rest(),
					note
				});
				return;
			}
			if (own) pending.typed = own.status !== "held" && own.status !== "pending";
			if (!pending.typed) return;
			const since = typeof own?.typed_at === "number" ? own.typed_at : null;
			const floor = Math.max(pending.ownId ?? pending.floor, heard);
			const fresh = list.filter((m) => typeof m.id === "number" && m.id > floor && m.sender === deps.agent && m.content && (since === null || typeof m.ts === "number" && m.ts >= since)).sort((x, y) => x.id - y.id);
			if (!fresh.length) return;
			heard = fresh[fresh.length - 1].id;
			pending.answered = true;
			newest = fresh[fresh.length - 1];
			if (talking()) {
				set(shown());
				return;
			}
			fresh.forEach((m) => spoken.set(m.id, m));
			set({
				phase: s.phase === "blocked" ? "blocked" : "speaking",
				note: "",
				...shown()
			});
			deps.speak(fresh);
		},
		readFull() {
			if (off() || talking() || !s.summary) return;
			deps.readFull(s.summary);
		},
		speech(p) {
			if (off() || talking()) return;
			const ours = p.owner === deps.owner && spoken.has(p.id);
			reading = ours && p.phase !== "idle" ? spoken.get(p.id) : null;
			const view = shown();
			const summary = reading ? p.brief ? reading : null : s.summary === view.reply ? s.summary : null;
			if (summary !== s.summary || view.reply !== s.reply || view.more !== s.more) set({
				summary,
				...view
			});
			if (ours && p.phase === "blocked") set({ phase: "blocked" });
			else if (ours && (p.phase === "loading" || p.phase === "playing")) set({ phase: "speaking" });
			else if (s.phase === "speaking" || s.phase === "blocked") set({ phase: rest() });
		},
		exit() {
			if (off()) return;
			attempt++;
			opening?.abort();
			opening = null;
			if (rec && s.phase === "listening" && deps.now() - s.since > 1e3) rec.keep();
			else rec?.cancel();
			rec = null;
			deps.stopOwn();
			set({ phase: "off" });
		}
	};
	return api;
}
//#endregion
//#region web/src/walkie.js
var walkieAvailable = (voice) => !!voice?.stt && canRecord();
var modeOn = /* @__PURE__ */ new Set();
var sessions = /* @__PURE__ */ new Map();
var holders = /* @__PURE__ */ new Map();
var modeChanges = new EventTarget();
var speechKey = (recipient) => `walkie:${recipient}`;
function setWalkieMode(recipient, on) {
	if (on) {
		modeOn.add(recipient);
		unlockAudio();
	} else {
		modeOn.delete(recipient);
		sessions.get(recipient)?.exit();
		sessions.delete(recipient);
	}
	modeChanges.dispatchEvent(new Event("change"));
}
function useWalkieMode(recipient) {
	const [, changed] = d(0);
	h(() => {
		const on = () => changed((n) => n + 1);
		modeChanges.addEventListener("change", on);
		return () => modeChanges.removeEventListener("change", on);
	}, []);
	return !!recipient && modeOn.has(recipient);
}
function hold(recipient) {
	holders.set(recipient, (holders.get(recipient) || 0) + 1);
}
function letGo(recipient) {
	holders.set(recipient, (holders.get(recipient) || 1) - 1);
	setTimeout(() => {
		if (holders.get(recipient)) return;
		holders.delete(recipient);
		if (modeOn.has(recipient)) setWalkieMode(recipient, false);
	}, 0);
}
function session(recipient) {
	let walkie = sessions.get(recipient);
	if (walkie) return walkie;
	const owner = speechKey(recipient);
	walkie = createWalkie({
		agent: recipient,
		owner,
		async open(onFail, signal) {
			const into = draftKeyFor(recipient);
			let stored = null, over = false;
			const opened = await openRecording((message, blob) => {
				over = true;
				if (blob) record$1({ into }, Promise.resolve({ blob }), stored?.id);
				else stored?.drop();
				onFail(blob ? `${message} What was recorded goes into the message box.` : message);
			}, signal, (piece) => stored?.piece(piece));
			stored = startRecording(into);
			const keep = () => record$1({ into }, opened.stop().then((blob) => blob ? { blob } : { error: "Nothing was recorded." }), stored.id);
			return {
				id: stored.id,
				keep,
				stop: opened.stop,
				cancel: () => {
					opened.cancel();
					if (!over) stored.drop();
				}
			};
		},
		send: (blob, id) => record$1({
			recipient,
			context: VOICE_CONTEXT,
			seen_message_id: seenIn(recipient)
		}, blob.then((b) => b ? { blob: b } : { error: "Nothing was recorded." }), id).client_id,
		speak(list) {
			const now = speechState();
			const busy = now.owner === owner && now.phase !== "idle";
			list.forEach((m, i) => (i === 0 && !busy ? speakNow : enqueue)(m.id, m.content, owner, true));
		},
		readFull: (m) => speakInFull(m.id, m.content, owner),
		resume: resumeBlocked,
		stopAll: () => {
			if (speechState().phase !== "idle") stopSpeaking();
		},
		stopOwn: () => stopConversation(owner),
		now: () => Date.now()
	});
	sessions.set(recipient, walkie);
	return walkie;
}
function WalkieToggle({ on, toggle }) {
	return m$1`<button type="button" class=${`thread-focus walkie-toggle ${on ? "on" : ""}`} aria-pressed=${on}
    aria-label="Walkie-talkie mode" title=${on ? "Back to the message box" : "Walkie-talkie: talk, and hear the replies"}
    onClick=${toggle}><span aria-hidden="true">📻</span><span class="focus-label"> walkie</span></button>`;
}
var clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
function statusLine(s, agent) {
	switch (s.phase) {
		case "starting": return "Opening the microphone…";
		case "listening": return s.mode === "tap" ? "Listening… tap to send" : "Listening… release to send";
		case "transcribing": return "Sending… (transcribing)";
		case "sending": return "Sending…";
		case "waiting": return `Waiting for ${agent}…`;
		case "speaking": return s.summary ? "Speaking a summary…" : "Speaking…";
		case "blocked": return `Tap to hear ${agent}'s reply`;
		default: return "Hold or tap to talk";
	}
}
var NO_MESSAGES = [];
function WalkiePanel({ recipient, msgs = NO_MESSAGES }) {
	const machine = A(null);
	if (!machine.current) machine.current = session(recipient);
	const walkie = machine.current;
	const [s, setS] = d(walkie.state());
	const [seconds, setSeconds] = d(0);
	_(() => {
		hold(recipient);
		const offState = walkie.subscribe(setS);
		setS(walkie.state());
		const offSettled = onSettled((e) => walkie.settled(e.detail));
		const offWords = onWords((e) => walkie.words(e));
		const offSpeech = onSpeech(() => walkie.speech(speechState()));
		return () => {
			offState();
			offSettled();
			offWords();
			offSpeech();
			letGo(recipient);
		};
	}, []);
	h(() => {
		walkie.messages(msgs);
	}, [msgs]);
	h(() => {
		if (s.phase !== "listening") return;
		const tick = () => {
			const n = Math.floor((Date.now() - s.since) / 1e3);
			setSeconds(n);
			if (n >= 120) walkie.limit();
		};
		tick();
		const timer = setInterval(tick, 250);
		return () => clearInterval(timer);
	}, [s.phase, s.since]);
	const listening = s.phase === "listening" || s.phase === "starting";
	const exitHintId = `walkie-exit-hint-${encodeURIComponent(recipient)}`;
	const busy = s.phase === "transcribing";
	const label = s.phase === "listening" ? "Stop and send" : s.phase === "blocked" ? `Play ${recipient}'s reply` : `Talk to ${recipient}`;
	const down = (e) => {
		if (e.button !== 0) return;
		e.preventDefault();
		try {
			e.currentTarget.setPointerCapture(e.pointerId);
		} catch {}
		walkie.press();
	};
	return m$1`<section class=${`walkie ${s.phase}`} aria-label=${`Walkie-talkie with ${recipient}`}>
    <div class="walkie-status" role="status" aria-live="polite">${statusLine(s, recipient)}${s.phase === "listening" && m$1` <span class="walkie-clock">${clock(seconds)}</span>`}</div>
    <button type="button" class=${`walkie-talk ${s.phase} ${s.mode || ""}`} aria-label=${label} aria-pressed=${listening}
      disabled=${busy}
      onPointerDown=${down} onPointerUp=${() => walkie.release()} onPointerCancel=${() => walkie.cancelHold()}
      onTouchStart=${(e) => e.preventDefault()} onContextMenu=${(e) => e.preventDefault()}
      onClick=${(e) => {
		if (e.detail === 0) walkie.tap();
	}}>
      <span aria-hidden="true">${s.phase === "listening" ? "■" : s.phase === "blocked" ? "▶" : "🎙"}</span>
    </button>
    <div class="walkie-hint">${listening ? m$1`<button type="button" class="mini walkie-discard" onClick=${() => walkie.discard()}>discard</button>` : "Hold to talk, or tap to start and tap again to send."}</div>
    ${s.note && m$1`<p class="walkie-note" role="alert">${s.note}</p>`}
    ${s.transcript && m$1`<p class="walkie-said"><b>You:</b> ${s.transcript}</p>`}
    ${s.summary && !listening && !busy && s.phase !== "blocked" && m$1`<button type="button" class="mini walkie-full" onClick=${() => walkie.readFull()}>read in full</button>`}
    ${s.reply && m$1`<p class="walkie-reply"><b>${recipient}:</b> ${s.reply.content}${s.more > 0 && m$1` <span class="walkie-more">${s.more} more</span>`}</p>`}
    <div class="walkie-leave">
      <button type="button" class="mini walkie-exit" aria-describedby=${exitHintId}
        onClick=${() => setWalkieMode(recipient, false)}>✕ back to chat</button>
      <span id=${exitHintId} class="walkie-exit-hint">Leaving puts an unfinished recording into the message box as text, not sent. Messages already sent still go.</span>
    </div>
  </section>`;
}
//#endregion
//#region web/src/thread.js
var switchCarry = null;
var setSwitchCarry = (carry) => {
	switchCarry = carry;
};
var FOCUS_FONT = {
	min: 12,
	max: 26,
	start: 16,
	step: 2
};
var FOCUS_FONT_KEY = "agent-swarm:focus-font";
var THREAD_FOCUS_KEY = "agent-swarm:thread-focus";
var savedFocus = (agent) => readJSON(THREAD_FOCUS_KEY, {})[agent];
var saveFocus = (agent, on) => writeJSON(THREAD_FOCUS_KEY, {
	...readJSON(THREAD_FOCUS_KEY, {}),
	[agent]: on
});
var FIT_MIN = 240;
var FIT_EDGE = 10;
var FOCUS_HOLD_MS = 500;
function sentByViewer(sender, a, b, page) {
	if (a === "owner" || b === "owner") return sender === "owner";
	if (page === a || page === b) return sender === page;
	return sender !== a;
}
var JUMP_SHOW_PX = 160;
var OLDER_PX = 300;
var gapLabel = ({ count, after, before }) => `${plural(count, "message")} between #${after} and #${before} ${count === 1 ? "is" : "are"} not loaded`;
function awaitingReply(msgs, agent) {
	const i = msgs.findLastIndex((m) => m.sender === "owner" && m.recipient === agent);
	if (i < 0) return false;
	const m = msgs[i];
	if (m.status !== "delivered" || m.outbox || m.pending) return false;
	const since = typeof m.typed_at === "number" ? m.typed_at : null;
	return !msgs.slice(i + 1).some((x) => x.sender === agent && (since == null || typeof x.ts !== "number" || x.ts >= since));
}
function Thread({ a, b, msgs, freshIds, now, refresh, page = null, agents = null, search = null, jumpTo = null, gaps = [], loadGap = null, older = null, pins = [], readOnly = false, returnState = null, caughtUp = true, newTask = null, working = false, queued = false }) {
	_(() => {
		if (search?.open) setExpanded(true);
	}, [search?.open]);
	const boxRef = A(null);
	const follower = A(null);
	if (!follower.current) follower.current = createBottomFollower();
	const resizeRef = A(null);
	const previousHistory = A(null);
	const [historyHeight, setHistoryHeight] = d(null);
	const recipient = readOnly ? null : a === "owner" ? b : b === "owner" ? a : null;
	const [awayFrom, setAwayFrom] = d(null);
	const [replyTo, setReplyTo] = d(null);
	const [menu, setMenu] = d(null);
	const [openPin, setOpenPin] = d(null);
	const [sendNote, setSendNote] = d(null);
	const canReply = (m) => !!recipient && !m.pending && typeof m.id === "number";
	const voice = useVoiceStatus();
	const voiceOwner = `${a}|${b}`;
	const canWalkie = !!recipient && walkieAvailable(voice);
	const walkieOn = useWalkieMode(recipient) && canWalkie;
	const autoRead = useAutoRead(recipient, msgs, voice, voiceOwner, walkieOn);
	const awaited = !!recipient && working && awaitingReply(msgs, recipient);
	const typing = awaited && !walkieOn;
	const awaitedId = awaited ? msgs.findLast((m) => m.sender === "owner" && m.recipient === recipient).id : null;
	const canSend = queued && awaited;
	h(() => setSendNote((note) => note?.until === (canSend ? "back" : "gone") ? null : note), [canSend]);
	const openMenu = (e, m) => {
		if (e.shiftKey || !canReply(m)) return;
		e.preventDefault();
		e.stopPropagation();
		const quote = selectedReplyQuote(e.currentTarget.closest(".msg").querySelector(".bubble > .md"), window.getSelection(), selectionText);
		setMenu({
			m,
			quote,
			x: Math.min(e.clientX, innerWidth - 160),
			y: Math.min(e.clientY, innerHeight - 160)
		});
	};
	_(() => {
		if (!menu) return;
		const close = () => setMenu(null);
		const onKey = (e) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				close();
			}
		};
		addEventListener("click", close);
		addEventListener("scroll", close, true);
		addEventListener("keydown", onKey, true);
		return () => {
			removeEventListener("click", close);
			removeEventListener("scroll", close, true);
			removeEventListener("keydown", onKey, true);
		};
	}, [menu]);
	const other = recipient || a === b ? null : page === a ? b : page === b ? a : null;
	const lastPeerMessage = a !== "owner" && b !== "owner" ? msgs.at(-1) : null;
	const lastActive = lastPeerMessage && stamp(lastPeerMessage.ts, now);
	const held = msgs.filter(isWaiting).length;
	const peer = other && agents?.has(other) ? other : null;
	const [expanded, setExpanded] = d(() => returnState?.expanded ?? (!!recipient || isServiceSender(page || "")));
	const [focused, setFocused] = d(() => !!recipient && (savedFocus(recipient) ?? !!switchCarry?.focus));
	const threadRef = A(null);
	const [focusFont, setFocusFont] = d(() => Number(readStored(FOCUS_FONT_KEY)) || FOCUS_FONT.start);
	const scrollAnchor = A(null);
	const holdUntil = A(0);
	const rememberScroll = () => {
		const el = boxRef.current;
		if (!el || !expanded) return;
		scrollAnchor.current = {
			distance: Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight),
			pinned: follower.current.pinned()
		};
		holdUntil.current = performance.now() + FOCUS_HOLD_MS;
	};
	const linked = A(null);
	const showLinked = () => {
		const el = boxRef.current;
		if (follower.current.pinned()) linked.current = null;
		const target = linked.current && el?.querySelector(`[data-message-id="${linked.current.id}"]`);
		if (!target) return;
		const at = target.getBoundingClientRect(), box = el.getBoundingClientRect();
		el.scrollTop += at.height > el.clientHeight ? at.top - box.top - el.clientTop : at.top + at.height / 2 - box.top - box.height / 2;
		Object.assign(linked.current, {
			top: el.scrollTop,
			height: el.scrollHeight
		});
	};
	const scrolledAway = (el) => {
		const at = linked.current;
		if (at && el.scrollHeight === at.height && Math.abs(el.scrollTop - at.top) > 1) linked.current = null;
	};
	const releaseScroll = () => {
		holdUntil.current = 0;
		linked.current = null;
	};
	const stepFont = (by) => {
		rememberScroll();
		setFocusFont((size) => {
			const next = Math.max(FOCUS_FONT.min, Math.min(FOCUS_FONT.max, size + by));
			writeStored(FOCUS_FONT_KEY, String(next));
			return next;
		});
	};
	_(() => {
		if (!recipient || !page || focused || !expanded) return;
		const el = threadRef.current, tops = document.querySelectorAll("header.top, .update-bar");
		const topHeight = () => [...tops].reduce((sum, top) => sum + top.offsetHeight, 0);
		let width = 0, room = 0, above = 0;
		const set = () => {
			if (room >= FIT_MIN) el.style.setProperty("--history-fit", `${room}px`);
			else el.style.removeProperty("--history-fit");
		};
		const fit = () => {
			if (width === innerWidth && matchMedia("(pointer: coarse)").matches) return;
			width = innerWidth;
			let top = 0;
			for (let e = el; e; e = e.offsetParent) top += e.offsetTop;
			above = topHeight();
			room = innerHeight - top - (el.offsetHeight - boxRef.current.offsetHeight) - FIT_EDGE;
			set();
		};
		fit();
		addEventListener("resize", fit);
		const topSize = new ResizeObserver(() => {
			const grown = topHeight() - above;
			above += grown;
			if (!grown || room < FIT_MIN) return;
			room = Math.max(FIT_MIN, room - grown);
			set();
		});
		for (const top of tops) topSize.observe(top);
		return () => {
			removeEventListener("resize", fit);
			topSize.disconnect();
		};
	}, [
		recipient,
		page,
		focused,
		expanded
	]);
	const savedScroll = A(0);
	const returning = A(returnState?.scroll);
	const checkNewOnReturn = A(returnState?.scroll ?? null);
	const bodyId = `thread-${encodeURIComponent(pairKey(a, b))}`;
	_(() => {
		if (expanded && boxRef.current) boxRef.current.scrollTop = savedScroll.current;
	}, [expanded]);
	const lastId = msgs.length ? msgs[msgs.length - 1].id : null;
	const gapAt = /* @__PURE__ */ new Map();
	if (expanded) {
		for (const gap of gaps) if (msgs.some((m) => m.id === gap.after) && msgs.some((m) => m.id === gap.before)) gapAt.set(gap.before, gap);
	}
	const pinned = new Set(expanded ? pins.map((m) => m.id) : []);
	const applyAnchor = () => {
		const el = boxRef.current;
		const anchor = scrollAnchor.current;
		if (!el || !anchor) return;
		if (anchor.pinned) {
			follower.current.pin();
			el.scrollTop = el.scrollHeight;
		} else {
			const max = Math.max(0, el.scrollHeight - el.clientHeight);
			el.scrollTop = Math.max(0, Math.min(max, max - anchor.distance));
		}
		previousHistory.current = {
			first: msgs[0]?.id,
			height: el.scrollHeight,
			top: el.scrollTop
		};
		noteAway(el);
	};
	_(() => {
		const el = boxRef.current;
		if (!el || !expanded) return;
		const saved = returning.current;
		returning.current = null;
		if (saved && !jumpTo && saved.lastId === lastId && !saved.pinned) {
			follower.current.unpin();
			el.scrollTop = el.scrollHeight - el.clientHeight - saved.distance;
		}
		if (caughtUp && checkNewOnReturn.current) {
			if (!jumpTo && lastId !== checkNewOnReturn.current.lastId) follower.current.pin();
			checkNewOnReturn.current = null;
		}
		const previous = previousHistory.current;
		if (previous && previous.first !== msgs[0]?.id && msgs.some((m) => m.id === previous.first)) el.scrollTop = previous.top + el.scrollHeight - previous.height;
		const stick = () => {
			if (performance.now() < holdUntil.current) applyAnchor();
			showLinked();
			follower.current.follow(el);
			previousHistory.current = {
				first: msgs[0]?.id,
				height: el.scrollHeight,
				top: el.scrollTop
			};
			noteAway(el);
			saveReturnScroll(el);
		};
		const ro = new ResizeObserver(stick);
		ro.observe(el);
		for (const child of el.children) ro.observe(child);
		stick();
		for (const type of [
			"wheel",
			"touchstart",
			"pointerdown",
			"keydown"
		]) el.addEventListener(type, releaseScroll, { passive: true });
		return () => {
			ro.disconnect();
			for (const type of [
				"wheel",
				"touchstart",
				"pointerdown",
				"keydown"
			]) el.removeEventListener(type, releaseScroll);
		};
	}, [
		msgs.length,
		lastId,
		historyHeight,
		expanded,
		caughtUp,
		typing
	]);
	const jumpedTo = A(null);
	_(() => {
		if (!jumpTo || jumpedTo.current === jumpTo) return;
		if (!expanded) {
			setExpanded(true);
			return;
		}
		const el = boxRef.current;
		const target = el?.querySelector(`[data-message-id="${jumpTo}"]`);
		if (!target) return;
		const typing = document.activeElement?.isContentEditable || ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
		follower.current.unpin();
		previousHistory.current = null;
		target.scrollIntoView({
			block: target.offsetHeight > el.clientHeight ? "start" : "center",
			behavior: "instant"
		});
		if (!typing) target.focus({ preventScroll: true });
		target.classList.remove("reply-highlight");
		target.offsetWidth;
		target.classList.add("reply-highlight");
		jumpedTo.current = jumpTo;
		linked.current = {
			id: jumpTo,
			top: el.scrollTop,
			height: el.scrollHeight
		};
	}, [
		jumpTo,
		expanded,
		msgs.length
	]);
	const setFocus = (next) => {
		rememberScroll();
		setExpanded(true);
		setFocused(next);
		if (recipient) saveFocus(recipient, next);
	};
	const toggleFocus = () => setFocus(!focused);
	h(() => {
		document.documentElement.classList.toggle("thread-focus-open", focused);
		return () => document.documentElement.classList.remove("thread-focus-open");
	}, [focused]);
	_(() => {
		const viewport = window.visualViewport;
		if (!focused || !viewport) return;
		const el = threadRef.current;
		const fitViewport = () => {
			el.style.setProperty("--chat-top", `${viewport.offsetTop}px`);
			el.style.setProperty("--chat-height", `${viewport.height}px`);
		};
		fitViewport();
		viewport.addEventListener("resize", fitViewport);
		viewport.addEventListener("scroll", fitViewport);
		return () => {
			viewport.removeEventListener("resize", fitViewport);
			viewport.removeEventListener("scroll", fitViewport);
		};
	}, [focused]);
	_(() => {
		if (!scrollAnchor.current || !expanded) return;
		applyAnchor();
	}, [focused, focusFont]);
	_(() => {
		const onKey = (e) => {
			if (e.isComposing || document.querySelector(".quick-switch[open], dialog.page-dialog[open]")) return;
			if (e.key === "Escape" && search?.open) return;
			if (e.key === "Escape" && focused) {
				e.preventDefault();
				e.stopImmediatePropagation();
				setFocus(false);
				return;
			}
			if (page && (recipient || focused) && (!document.querySelector(".thread.focused") || focused) && e.code === "KeyL" && e.shiftKey && platformModifier(e) && !e.altKey) {
				e.preventDefault();
				e.stopImmediatePropagation();
				if (!e.repeat) toggleFocus();
			}
		};
		addEventListener("keydown", onKey, true);
		return () => removeEventListener("keydown", onKey, true);
	}, [
		focused,
		recipient,
		search?.open
	]);
	const noteAway = (el) => {
		const away = el.scrollHeight - el.scrollTop - el.clientHeight > JUMP_SHOW_PX;
		const newest = msgs.findLast((m) => typeof m.id === "number")?.id ?? 0;
		setAwayFrom((prev) => away ? prev ?? newest : null);
	};
	const seenId = recipient && expanded && awayFrom === null && caughtUp && !jumpTo ? msgs.findLast((m) => m.sender === recipient && typeof m.id === "number")?.id : null;
	_(() => {
		if (!recipient) return;
		showing(recipient, seenId);
		return () => showing(recipient, null);
	}, [recipient, seenId]);
	const jumpToBottom = () => {
		const el = boxRef.current;
		if (!el) return;
		el.scrollTo({
			top: el.scrollHeight,
			behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
		});
	};
	const newSinceAway = awayFrom === null ? 0 : msgs.filter((m) => typeof m.id === "number" && m.id > awayFrom && m.sender !== "owner").length;
	const nearTop = A(false);
	const wantOlder = (el) => {
		nearTop.current = el.scrollTop < OLDER_PX;
		if (nearTop.current && older?.more && !older.busy) older.load();
	};
	h(() => {
		if (nearTop.current && boxRef.current && expanded) wantOlder(boxRef.current);
	}, [older?.busy, older?.more]);
	const saveReturnScroll = (el) => {
		if (returnState) returnState.scroll = {
			lastId,
			pinned: follower.current.pinned(),
			distance: el.scrollHeight - el.clientHeight - el.scrollTop
		};
	};
	_(() => {
		if (returnState) returnState.expanded = expanded;
	}, [expanded, returnState]);
	const onScroll = (e) => {
		if (!expanded) return;
		wantOlder(e.currentTarget);
		noteAway(e.currentTarget);
		scrolledAway(e.currentTarget);
		savedScroll.current = e.currentTarget.scrollTop;
		if (previousHistory.current) previousHistory.current.top = e.currentTarget.scrollTop;
		follower.current.onScroll(e.currentTarget);
		saveReturnScroll(e.currentTarget);
	};
	const resizeBounds = () => ({
		min: 120,
		max: Math.max(120, Math.floor(innerHeight * .85))
	});
	const resizeTo = (height) => {
		const { min, max } = resizeBounds();
		setHistoryHeight(Math.max(min, Math.min(max, Math.round(height))));
	};
	const resizeStart = (e) => {
		e.preventDefault();
		e.currentTarget.setPointerCapture(e.pointerId);
		resizeRef.current = {
			y: e.clientY,
			height: boxRef.current.getBoundingClientRect().height
		};
	};
	const resizeMove = (e) => {
		if (!resizeRef.current) return;
		resizeTo(resizeRef.current.height + e.clientY - resizeRef.current.y);
	};
	const resizeEnd = (e) => {
		if (!resizeRef.current) return;
		resizeRef.current = null;
		if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
	};
	const resizeKey = (e) => {
		const current = historyHeight ?? boxRef.current.getBoundingClientRect().height;
		const { min, max } = resizeBounds();
		const next = e.key === "ArrowUp" ? current - 40 : e.key === "ArrowDown" ? current + 40 : e.key === "Home" ? min : e.key === "End" ? max : null;
		if (next === null) return;
		e.preventDefault();
		resizeTo(next);
	};
	return m$1`<div ref=${threadRef} class=${`thread ${focused ? "focused" : ""}`} role=${focused ? "dialog" : null}
      style=${focused ? { "--focus-font": `${focusFont}px` } : null}
      aria-label=${focused ? `Conversation ${a} and ${b}` : null}>
    ${focused && m$1`<${UpdateNote} />`}
    <div class="thread-head">
      <button type="button" class="bar thread-toggle" aria-expanded=${expanded} aria-controls=${bodyId}
          disabled=${focused} onClick=${() => setExpanded((v) => !v)}>
        <span class="thread-chevron" aria-hidden="true">${expanded ? "▾" : "▸"}</span>
        <span class="thread-participants">${disp(a)} <span class="swap">⇄</span> ${disp(b)}</span>
        <span class="n">${plural(msgs.length, "msg")}${held > 0 && m$1` · <span class="held-count" title="Messages waiting until the agent is ready">${held} held</span>`}${lastActive && m$1`${" · "}<time datetime=${(/* @__PURE__ */ new Date(lastPeerMessage.ts * 1e3)).toISOString()}
            title=${`Last active ${lastActive.full}`}>${lastActive.short}</time>`}</span>
      </button>
      ${search && m$1`<button type="button" class="thread-focus" aria-label="Search conversation" title=${`Search conversation (${shortcut("search")})`} aria-keyshortcuts=${ariaKeys("search")} onClick=${search.show}>⌕</button>`}
      ${focused && m$1`
        <button type="button" class="thread-focus" title="Smaller text" aria-label="Smaller text"
          disabled=${focusFont <= FOCUS_FONT.min} onClick=${() => stepFont(-FOCUS_FONT.step)}>A−</button>
        <button type="button" class="thread-focus" title="Larger text" aria-label="Larger text"
          disabled=${focusFont >= FOCUS_FONT.max} onClick=${() => stepFont(FOCUS_FONT.step)}>A+</button>`}
      ${recipient && m$1`<${AutoReadToggle} auto=${autoRead} />`}
      ${canWalkie && m$1`<${WalkieToggle} on=${walkieOn} toggle=${() => setWalkieMode(recipient, !walkieOn)} />`}
      ${focused && newTask && m$1`<button type="button" class="thread-focus thread-task" aria-haspopup="dialog"
        aria-label=${`Create task for ${recipient}`} title="New task" onClick=${newTask}>+<span class="focus-label"> task</span></button>`}
      ${peer && !focused && m$1`<a class="thread-focus thread-goto" href=${agentHash(peer)}
        title=${`Open ${peer}'s page`}>open ${peer} →</a>`}
      <button type="button" class="thread-focus thread-focus-toggle" aria-pressed=${focused} onClick=${toggleFocus}
        aria-label=${focused ? "Close focused conversation" : "Focus conversation"}
        title=${focused ? `Back to the page (${shortcut("leave")} or ${shortcut("focus")})` : `Fill the window${recipient ? ` (${shortcut("focus")})` : ""}`} aria-keyshortcuts=${recipient ? ariaKeys("focus") : null}>
        <span aria-hidden="true">${focused ? "✕" : "⤢"}</span><span class="focus-label">${focused ? " close" : " focus"}</span></button>
    </div>
    <div id=${bodyId} class="thread-body" hidden=${!expanded}>
    ${search && m$1`<${ConversationSearchBar} search=${search} />`}
    <${PinStrip} pins=${pins} open=${setOpenPin} />
    ${expanded && m$1`<div class="msgs" ref=${boxRef} onScroll=${onScroll}
      style=${historyHeight === null ? null : { height: `${historyHeight}px` }}>
      ${older?.more && m$1`<button type="button" key="older" class="mini older-history" disabled=${older.busy} onClick=${older.load}>
        ${older.busy ? "loading older messages…" : "scroll up or click for older messages"}</button>`}
      ${msgs.map((m) => m$1`${gapAt.has(m.id) && m$1`<div key=${`gap-${m.id}`} class="msg-gap" role="note">
        <span>${gapLabel(gapAt.get(m.id))}</span>
        ${loadGap && m$1`<button type="button" class="mini" onClick=${() => loadGap(gapAt.get(m.id))}>load them</button>`}</div>`}
        <${ChatMessage} key=${m.id} historyId=${m.id} m=${m} now=${now} messages=${msgs}
            right=${sentByViewer(m.sender, a, b, page)} pinned=${pinned.has(m.id)} fresh=${freshIds.has(m.id)}
            words=${search?.words} onContextMenu=${(e) => openMenu(e, m)}>
          ${m.outbox && m$1` <${OutboxControls} item=${m.outbox} />`}
          ${m.sender === "owner" && !m.outbox && ["failed", "unknown"].includes(m.status) && m$1` <${Resend} m=${m} refresh=${refresh} />`}
          ${isWaiting(m) && typeof m.id === "number" && m$1` <${CancelHeld} m=${m} refresh=${refresh} />`}
          ${typeof m.id === "number" && !!m.history_wait && !m.in_history && ["delivered", "unknown"].includes(m.status) && m$1` <${MarkSeen} m=${m} refresh=${refresh} />`}
          ${canSend && m.id === awaitedId && m$1` <${SendNow} m=${m} say=${(text, until) => setSendNote({
		id: m.id,
		text,
		until
	})} />`}
          ${canReply(m) && m$1` <button type="button" class="msg-reply"
            title="Reply to this message" aria-label=${`Reply to message ${m.id}`} onClick=${() => setReplyTo(m)}>↩<span class="msg-reply-label"> reply</span></button>
            <button type="button" class="msg-reply msg-more" aria-haspopup="menu" title="Copy or pin"
              aria-label=${`More for message ${m.id}`} onClick=${(e) => openMenu(e, m)}>⋯</button>`}
          ${m.sender !== "owner" && typeof m.id === "number" && m$1`<${SpeakButton} m=${m} status=${voice} owner=${voiceOwner} />`}
          ${m.id === awaitedId && sendNote?.id === m.id && sendNote.text && (canSend || sendNote.until !== "gone") && m$1`<div class="ctx send-note" role="status">${sendNote.text}</div>`}
        </${ChatMessage}>`)}
      ${typing && m$1`<div key="typing" class="msg typing" role="status" aria-label=${`${recipient} is working on a reply`}>
        <div class="bubble"><span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span></div>
        <div class="tag">${disp(recipient)} · working</div>
      </div>`}
      ${recipient && m$1`<div class="jump-dock">${awayFrom !== null && m$1`<button type="button" class="jump-bottom" onClick=${jumpToBottom}
        title="Scroll to the newest message">↓ jump to bottom${newSinceAway > 0 ? m$1` <span class="jump-new">· ${newSinceAway} new</span>` : ""}</button>`}</div>`}
    </div>`}
    ${menu && m$1`<div class="msg-menu" role="menu" style=${{
		left: `${menu.x}px`,
		top: `${menu.y}px`
	}}
        onClick=${(e) => e.stopPropagation()}>
      <button type="button" role="menuitem" autofocus onClick=${() => {
		setReplyTo({
			...menu.m,
			quote: menu.quote
		});
		setMenu(null);
	}}>↩ reply</button>
      <button type="button" role="menuitem" onClick=${async () => {
		setMenu(null);
		if (!await copyText(menu.m.content || "")) showNotice("Could not copy the text.");
	}}>copy text</button>
      <button type="button" role="menuitem" onClick=${() => {
		setPinned(menu.m.id, !pinned.has(menu.m.id), refresh);
		setMenu(null);
	}}>
        ${pinned.has(menu.m.id) ? "unpin" : "📌 pin"}</button>
    </div>`}
    ${openPin && m$1`<${PinDialog} m=${pins.find((p) => p.id === openPin.id) || openPin} now=${now} refresh=${refresh}
      messages=${msgs} right=${sentByViewer(openPin.sender, a, b, page)}
      close=${() => setOpenPin(null)} inChat=${(m) => {
		location.hash = pinHref(m);
	}} />`}
    <button type="button" class="history-resizer" role="separator" aria-orientation="horizontal"
      aria-label="Resize conversation history"
      aria-valuemin="120" aria-valuemax=${resizeBounds().max}
      aria-valuenow=${historyHeight ?? Math.round(boxRef.current?.getBoundingClientRect().height || 0)} title="Drag to resize conversation history"
      onPointerDown=${resizeStart} onPointerMove=${resizeMove}
      onPointerUp=${resizeEnd} onPointerCancel=${resizeEnd} onKeyDown=${resizeKey}>
      <span>drag to resize history</span>
    </button>
    <${SpeechError} />
    ${walkieOn && m$1`<${WalkiePanel} key=${recipient} recipient=${recipient} msgs=${msgs} />`}
    ${recipient && m$1`<${MessageComposer} recipient=${recipient} refresh=${refresh} autoFocus=${!!page && !walkieOn} focused=${focused}
      replyTo=${replyTo} clearReply=${() => setReplyTo(null)} hidden=${walkieOn} />`}
    </div>
  </div>`;
}
async function copyText(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}
function OutboxControls({ item }) {
	const takingBack = !!item.wish;
	const busy = item.state === "sending" || takingBack && !item.error;
	const [copied, setCopied] = d(false);
	const [note, setNote] = d("");
	const copy = async () => {
		if (!await copyText(item.content)) return setNote("could not copy it");
		setCopied(true);
		setTimeout(() => setCopied(false), 1500);
	};
	const discard = async () => {
		if (await (item.recording ? confirmDialog("Delete this recording and its message? The agent will not get it.", { confirmLabel: "delete" }) : confirmDialog("Discard this message? The agent will not get it."))) withdraw(item);
	};
	const edit = async () => {
		setNote("");
		if (await editIntoDraft(item) === null && neverSent(item)) setNote("could not move it to the message box; it stays here");
	};
	return m$1`<span class="outbox-actions">
    ${item.recording ? m$1`<${RecordingButtons} item=${item} />` : m$1`${item.state === "failed" && !takingBack && m$1`<button type="button" class="mini" onClick=${() => retry(item.client_id)}>retry</button>`}
        <button type="button" class="mini" onClick=${copy}>${copied ? "copied" : "copy"}</button>`}
    <button type="button" class="mini" disabled=${busy} title="Put it back in the message box" onClick=${edit}>edit</button>
    <button type="button" class="mini" disabled=${busy} onClick=${discard}>${item.recording ? "delete" : "discard"}</button>
    ${note && m$1`<span class="ctx" role="status">${note}</span>`}
  </span>`;
}
//#endregion
//#region web/src/agent-page.js
function Doing({ user, summaries, total = summaries.length, now }) {
	const [open, setOpen] = d(false);
	const kept = useKeptLines(user, `${total}|${summaries.map((s) => `${s.ts} ${s.source}`).join(",")}`, open && total > summaries.length);
	if (summaries.length === 0) return m$1`<div class="doing-box empty-doing" title="Claude Code and Codex pane titles show up here too.">No status yet.
      Agents post one with <code>buzz status "working on …"</code></div>`;
	const lines = kept.fresh ? mergeLines(summaries, kept.lines) : summaries;
	const cur = lines.find((s) => s.source !== "owner");
	const past = lines.filter((s) => s !== cur).slice(0, 19);
	const earlier = Math.min(19, Math.max(past.length, total - (cur ? 1 : 0)));
	const line = (s) => m$1`<span class="src" title=${SUMMARY_SOURCE[s.source] || s.source}>${s.source === "owner" ? "📌" : s.source === "agent" ? "✎" : "▭"}</span>`;
	const newest = cur && m$1`<span class="now">${line(cur)} ${cur.text}</span> <span class="age">· ${rel(cur.ts, now)}</span>`;
	if (!earlier) return m$1`<div class="doing-box">${newest}</div>`;
	return m$1`<details class="doing-box status-history" onToggle=${(e) => setOpen(e.currentTarget.open)}>
    <summary title=${open ? "Hide the earlier updates" : "Show the whole status and the earlier updates"}>${newest}<span class="earlier">${earlier}<span class="earlier-word"> earlier</span></span></summary>
    <ol class="past">
      ${past.map((s) => m$1`<li>${line(s)} ${s.source === "owner" ? s.text ? `you noted: ${s.text}` : "you cleared your note" : s.text} <span class="age">· ${rel(s.ts, now)}</span></li>`)}
      ${past.length < earlier && (kept.failed ? m$1`<li class="loading-older" role="status">Could not load older updates. <button type="button" class="h-more" onClick=${kept.retry}>try again</button></li>` : m$1`<li class="loading-older" role="status">Loading older updates…</li>`)}
    </ol>
  </details>`;
}
function useTeammateKeys(members) {
	const current = A(null);
	current.current = members;
	h(() => {
		const onKey = (e) => {
			if (!e.altKey || e.ctrlKey || e.metaKey || document.querySelector("dialog[open]")) return;
			const members = current.current;
			const here = parseAgentRoute(location.hash)?.user ?? null;
			const by = e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0;
			const known = members && members.some((m) => m.user_id === here);
			const next = by && known && stepTeammate(members, here, by);
			if (!next) return;
			e.preventDefault();
			setSwitchCarry({
				composer: !!document.activeElement?.closest?.(".thread .composer"),
				focus: !!document.querySelector(".thread.focused")
			});
			location.hash = agentHash(next);
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, []);
}
function TeamStrip({ crew, user, unreadFor }) {
	const strip = A(null);
	_(() => {
		const here = strip.current.querySelector(".here");
		if (here) strip.current.scrollLeft = here.offsetLeft - strip.current.offsetLeft - (strip.current.clientWidth - here.offsetWidth) / 2;
	}, [user]);
	return m$1`<nav ref=${strip} class="team-strip" aria-label=${`Team ${crew.team.name}`}>
    <span class="team-strip-name">${crew.team.name}</span>
    <${BoardLink} team=${crew.team} />
    ${crew.members.map((m) => {
		const st = STATE[agentStatus(m)] || STATE.unknown;
		const here = m.user_id === user;
		return m$1`<a key=${m.user_id} href=${agentHash(m.user_id)}
        class=${`team-mate ${here ? "here" : ""}`} aria-current=${here ? "page" : null}
        title=${`${m.user_id} · ${st.word}\n${shortcut("teammates")} go through the team`}>
        <${TeamMate} r=${m} team=${crew.team} unread=${unreadFor(m.user_id)} />
      </a>`;
	})}
  </nav>`;
}
function FocusView({ user, messageId = null, state, refresh, freshIds, unreadFor, returnState, onCreateTask }) {
	const history = useAgentHistory(user, returnState);
	const conversationSearch = useConversationSearch(user, returnState);
	const [showAgentChats, setShowAgentChats] = d(false);
	const messages = [...new Map([...history.messages.filter((m) => !state.outboxHides?.(m)), ...state.messages].filter((m) => m.sender === user || m.recipient === user).map((m) => [m.id, m])).values()].sort((a, b) => a.ts - b.ts || a.id - b.id);
	const jumpId = messageId && messages.some((m) => m.id === messageId) ? messageId : null;
	const look = history.lookup;
	h(() => {
		if (!messageId || jumpId || !history.loaded) return;
		if (look.id === messageId && look.status !== "failed") return;
		history.loadAround(messageId);
	}, [
		messageId,
		jumpId,
		history.loaded,
		look.id,
		look.status
	]);
	const crew = T(() => teammates(state.recipients, state.teams, user), [
		state.recipients,
		state.teams,
		user
	]);
	const [terminal, setTerminal] = d(false);
	const terminalButton = A(null);
	const voice = useVoiceStatus();
	const walkieMode = useWalkieMode(user);
	h(() => {
		const carry = switchCarry;
		setSwitchCarry(null);
		if (carry?.composer) requestAnimationFrame(() => document.querySelector(".thread .composer textarea")?.focus());
	}, [user]);
	const registered = new Set(state.recipients.map((x) => x.user_id));
	const r = state.recipients.find((x) => x.user_id === user);
	const archived = state.retired_agents?.find((x) => x.archive_id === user);
	const service = isServiceSender(user);
	const readOnly = !!archived || service;
	if (!r && !readOnly) return m$1`<div class="empty">No agent named "${user}".
    <br /><br /><button class="mini" onClick=${() => goBackTo("#/")}>back to overview</button></div>`;
	const flavor = (r?.flavor || "generic").toLowerCase();
	const status = r ? agentStatus(r) : "unknown";
	const st = STATE[status] || STATE.unknown;
	const detail = r?.activity?.detail;
	const old = r ? oldBuzz((state.nodes || []).find((n) => n.name === r.node)) : null;
	const ctx = r?.pane_alive ? contextChip(r.activity?.context) : null;
	const queened = (state.teams || []).filter((t) => t.queen === user);
	const teamIds = new Set(queened.map((t) => t.id));
	const myTasks = state.tasks.filter((t) => t.assignee === user || teamIds.has(t.team_id));
	const agentIds = state.recipients.filter((x) => x.pane_alive).map((x) => x.user_id);
	const taskIds = archived || agentIds.includes(user) ? agentIds : agentIds.concat(user);
	const groups = /* @__PURE__ */ new Map();
	for (const m of messages) {
		if (m.sender !== user && m.recipient !== user) continue;
		const k = pairKey(m.sender, m.recipient);
		if (!groups.has(k)) groups.set(k, []);
		groups.get(k).push(m);
	}
	const ownerThread = pairKey("owner", user);
	const hasOwnerThread = groups.has(ownerThread);
	const peerThreads = [...groups.entries()].filter(([key]) => key !== ownerThread).map(([, msgs]) => msgs).sort((a, b) => b.at(-1).ts - a.at(-1).ts || b.at(-1).id - a.at(-1).id);
	const threads = hasOwnerThread ? [groups.get(ownerThread), ...peerThreads] : peerThreads;
	const jumpThread = jumpId && threads.find((msgs) => msgs.some((m) => m.id === jumpId));
	const looseGaps = history.gaps.filter((gap) => !threads.some((msgs) => msgs.some((m) => m.id === gap.after) && msgs.some((m) => m.id === gap.before)));
	const jumpIsPeer = !!jumpThread && pairKey(jumpThread[0].sender, jumpThread[0].recipient) !== ownerThread;
	h(() => {
		if (jumpIsPeer) setShowAgentChats(true);
	}, [jumpIsPeer]);
	const peerChatsId = `agent-chats-${encodeURIComponent(user)}`;
	const newTask = readOnly ? null : () => onCreateTask({ user });
	const renderThread = (msgs) => {
		const [a, b] = pairKey(msgs[0].sender, msgs[0].recipient).split(" ");
		return m$1`<${Thread} key=${pairKey(a, b)} a=${a} b=${b} msgs=${msgs} page=${user} agents=${registered}
      freshIds=${freshIds} now=${state.now} refresh=${refresh}
      search=${a === "owner" || b === "owner" ? conversationSearch : null}
      jumpTo=${msgs === jumpThread ? jumpId : null}
      gaps=${history.gaps} loadGap=${history.loadGap}
      older=${{
			more: history.more,
			busy: history.busy,
			load: history.loadOlder
		}}
      pins=${pinsOf(state.pins, a, b)} readOnly=${readOnly}
      returnState=${pairKey(a, b) === ownerThread ? returnState : null} caughtUp=${history.caughtUp}
      newTask=${pairKey(a, b) === ownerThread ? newTask : null}
      working=${pairKey(a, b) === ownerThread && status === "working"} queued=${!!r?.activity?.queued} />`;
	};
	return m$1`<div class="agent-page">
    <div class="focus-top">
      <button type="button" class="focus-back" aria-label="back to overview" onClick=${() => goBackTo("#/")}>←<span class="focus-back-word"> back to overview</span></button>
      ${newTask && m$1`<button type="button" class="team-board-link team-task-button" aria-haspopup="dialog"
        aria-label=${`Create task for ${user}`} title="New task (Alt+T)" onClick=${newTask}>+ task</button>`}
      ${crew && m$1`<${TeamStrip} crew=${crew} user=${user} unreadFor=${unreadFor} />`}
    </div>
    ${service ? m$1`<h1>${user}</h1>` : archived ? m$1`<h1>${retiredLabel(archived)}</h1>
      <${Doing} key=${archived.archive_id} user=${archived.archive_id} summaries=${archived.summaries || []} total=${archived.summary_total} now=${state.now} />` : m$1`<div class="fhead">
      <${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} working=${status === "working"} />
      <div class="who">
        <div class="nm">${user}<${Crown} teams=${state.teams} user=${user} word=${true} teamName=${true} /><span class=${`status ${st.cls}`} title=${st.word}></span></div>
        <div class="meta">
          <span class="meta-group">
            <span class="meta-item"><span class="chip">${harnessStyle(flavor).mark} ${flavor}</span> <${ModelLabel} r=${r} refresh=${refresh} /></span>
          </span>
          <span class="meta-group">
            <span class="meta-item"><${MachineBadge} node=${r.node} /></span>
            ${old && m$1`<span class="meta-item old-buzz" title=${old.title}>Buzz on ${r.node} ${old.text}</span>`}
            <span class="meta-item">pane <b>${r.pane_label}</b>${r.pane_alive ? "" : " (stopped)"}</span>
          </span>
          <span class="meta-group">
            <span class="meta-item joined">joined ${rel(r.registered_at, state.now)}</span>
            ${ctx && m$1`<span class="meta-item"><span class=${`ctx-use ${ctx.level}`} title=${ctx.title}>${ctx.text}</span></span>`}
            <span class="meta-item"><span style=${`color:${st.color}`}>${st.word}</span></span>
            ${status === "needs_attention" && detail ? m$1`<span class="attn">${detail}</span>` : ""}${r.activity?.error ? m$1`<span class="agent-error">! ${r.activity.error}</span>` : ""}
          </span>
        </div>
        <${AgentControls} key=${user} r=${r} refresh=${refresh}
          terminal=${terminal} toggleTerminal=${() => setTerminal((on) => !on)} terminalButton=${terminalButton} />
        ${r.conversation_note && m$1`<div class="inst" role="status">${r.conversation_note}</div>`}
        ${r.instructions && m$1`<div class="inst">"${r.instructions}"</div>`}
      </div>
    </div>
    <h2 class="sr-only">status updates</h2>
    <${Doing} key=${user} user=${user} summaries=${r.summaries || []} total=${r.summary_total} now=${state.now} />
    ${r.owner_note && m$1`<${OwnerNote} key=${user} agent=${r} refresh=${refresh} />`}
    <${Scope} key=${user} user=${user} open=${terminal} setOpen=${setTerminal} button=${terminalButton} />`}
    <h2 class="sr-only">conversations</h2>
    ${history.error && m$1`<p role="status">${history.error}</p>`}
    ${!hasOwnerThread && !history.loaded && !history.error && m$1`<p role="status">Loading conversation history…</p>`}
    ${messageId && look.id === messageId && look.status === "loading" && m$1`<p role="status">Loading the linked message…</p>`}
    ${messageId && look.id === messageId && look.status === "missing" && m$1`<p class="jump-missing" role="status">
      Message #${messageId} is not part of this conversation.</p>`}
    ${messageId && look.id === messageId && look.status === "failed" && m$1`<p role="status">
      Could not load message #${messageId}.
      <button type="button" class="mini" onClick=${() => history.loadAround(messageId)}>try again</button></p>`}
    ${looseGaps.map((gap) => m$1`<p class="history-gap" role="status">
      ${`${gapLabel(gap)}.`}
      <button type="button" class="mini" disabled=${history.busy} onClick=${() => history.loadGap(gap)}>
        ${history.busy ? "loading…" : "load the missing messages"}</button></p>`)}
    ${!hasOwnerThread && history.more && m$1`<button type="button" class="mini" disabled=${history.busy} onClick=${history.loadOlder}>
      ${history.busy ? "loading older messages…" : "load older messages"}</button>`}
    ${hasOwnerThread ? renderThread(groups.get(ownerThread)) : m$1`<div class="thread">
      <${ConversationSearchBar} search=${conversationSearch} />
      ${threads.length > 0 ? m$1`<div class="bar">${disp("owner")} <span class="swap">⇄</span> ${user}</div>` : history.loaded && m$1`<div class="empty">No conversation history.</div>`}
      ${!readOnly && walkieAvailable(voice) && m$1`<div class="lone-walkie">
        <${WalkieToggle} on=${walkieMode} toggle=${() => setWalkieMode(user, !walkieMode)} /></div>`}
      ${!readOnly && walkieMode && walkieAvailable(voice) && m$1`<${WalkiePanel} key=${user} recipient=${user} />`}
      ${!readOnly && m$1`<${MessageComposer} recipient=${user} refresh=${refresh} autoFocus=${!walkieMode}
        hidden=${walkieMode && walkieAvailable(voice)} />`}</div>`}
    ${peerThreads.length > 0 && m$1`<button type="button" class="mini agent-chats-toggle"
      aria-label=${showAgentChats ? "Hide agent chats" : "Show agent chats"}
      aria-expanded=${showAgentChats} aria-controls=${peerChatsId}
      onClick=${() => setShowAgentChats((v) => !v)}>${showAgentChats ? "hide agent chats" : "show agent chats"}
      <span class="count"> · ${peerThreads.length}</span></button>
      <div id=${peerChatsId} hidden=${!showAgentChats}>${showAgentChats && peerThreads.map(renderThread)}</div>`}
    ${!service && m$1`<h2 style="margin-top:26px">tasks ${myTasks.length > 0 && m$1`<span class="count">· ${myTasks.length}</span>`}
      ${queened.length > 0 && m$1`<span class="count team-scope">· whole team</span>`}
      ${myTasks.length > 0 && m$1`<a class="h2-link" href=${historyHash({ agent: user })}>search ${user}'s history →</a>`}</h2>
    ${myTasks.length === 0 ? m$1`<div class="empty">No tasks assigned to ${user}${queened.length ? " or their team" : ""} yet.</div>` : myTasks.map((t) => m$1`<${AgentTaskRow} key=${t.id} t=${t} taskIds=${taskIds}
          agentIds=${agentIds} teams=${state.teams} refresh=${refresh} />`)}`}
  </div>`;
}
//#endregion
//#region web/src/supervisor-pin.js
function useSupervisorShortcut(state, route) {
	const stateRef = A(state);
	stateRef.current = state;
	_(() => {
		const onKey = (e) => {
			if (!platformModifier(e) || !e.shiftKey || e.altKey || e.code !== "KeyS" || e.isComposing || document.querySelector("dialog[open]")) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			if (e.repeat) return;
			const id = supervisorTarget(stateRef.current);
			if (!id) {
				showNotice(`No supervisor is set, so ${shortcut("supervisor")} has nothing to open. Appoint one with: buzz supervisor <handle>`);
				return;
			}
			const here = parseAgentRoute(location.hash)?.user === id;
			requestFullTerminal(id, { toggle: here });
			if (!here) location.hash = agentHash(id);
		};
		addEventListener("keydown", onKey, true);
		return () => removeEventListener("keydown", onKey, true);
	}, []);
	const loaded = !!state;
	h(() => {
		if (route !== "#/supervisor" || !loaded) return;
		const id = supervisorTarget(stateRef.current);
		if (id) requestFullTerminal(id);
		history.replaceState(history.state, "", id ? agentHash(id) : "#/");
		dispatchEvent(new HashChangeEvent("hashchange"));
	}, [route, loaded]);
}
function SupervisorPin({ state, focusUser }) {
	const id = state.supervisor?.user_id;
	if (!id) return null;
	const r = (state.recipients || []).find((a) => a.user_id === id);
	const st = r ? STATE[agentStatus(r)] || STATE.unknown : STATE.stopped;
	const line = r ? agentPreview(r) : "not registered";
	const here = focusUser === id;
	return m$1`<a class=${`supervisor-pin ${here ? "on" : ""}`} href=${focusHash(id)}
    aria-current=${here ? "page" : null} aria-label=${`Open supervisor ${id}`}
    aria-keyshortcuts=${ariaKeys("supervisor")}
    title=${`${line ? `${id} (${st.word}): ${line}` : `${id} (${st.word})`}. ${shortcut("supervisor")} opens its terminal full-window.`}>
    ${r ? m$1`<${Bee} node=${r.node} flavor=${r.flavor} error=${r.activity?.error} size="small" working=${st.cls === "working"} />` : m$1`<span class="crown supervisor" aria-hidden="true">✪</span>`}
    <span class="supervisor-pin-label"><span aria-hidden="true">✪</span> supervisor</span>
    <span class="supervisor-pin-name">${id}</span>
    <span class=${`status ${st.cls}`} title=${st.word}></span>
    ${line && m$1`<span class="supervisor-pin-line">${line}</span>`}
    <span class="supervisor-pin-go" aria-hidden="true">→</span>
  </a>`;
}
//#endregion
//#region \0vite/preload-helper.js
var scriptRel = "modulepreload";
var assetsURL = function(dep) {
	return "/" + dep;
};
var seen = {};
var __vitePreload = function preload(baseModule, deps, importerUrl) {
	let promise = Promise.resolve();
	if (deps && deps.length > 0) {
		const links = document.getElementsByTagName("link");
		const cspNonceMeta = document.querySelector("meta[property=csp-nonce]");
		const cspNonce = cspNonceMeta?.nonce || cspNonceMeta?.getAttribute("nonce");
		function allSettled(promises) {
			return Promise.all(promises.map((p) => Promise.resolve(p).then((value) => ({
				status: "fulfilled",
				value
			}), (reason) => ({
				status: "rejected",
				reason
			}))));
		}
		function importMetaResolve(specifier) {
			if (import.meta.resolve) return import.meta.resolve(specifier);
			return new URL(
				specifier,
				/** #__KEEP__ */
				import.meta.url
			).href;
		}
		promise = allSettled(deps.map((dep) => {
			dep = assetsURL(dep, importerUrl);
			dep = importMetaResolve(dep);
			if (dep in seen) return;
			seen[dep] = true;
			const isCss = dep.endsWith(".css");
			for (let i = links.length - 1; i >= 0; i--) {
				const link = links[i];
				if (link.href === dep && (!isCss || link.rel === "stylesheet")) return;
			}
			const link = document.createElement("link");
			link.rel = isCss ? "stylesheet" : scriptRel;
			if (!isCss) link.as = "script";
			link.crossOrigin = "";
			link.href = dep;
			if (cspNonce) link.setAttribute("nonce", cspNonce);
			document.head.appendChild(link);
			if (isCss) return new Promise((res, rej) => {
				link.addEventListener("load", res);
				link.addEventListener("error", () => rej(/* @__PURE__ */ new Error(`Unable to preload CSS for ${dep}`)));
			});
		}));
	}
	function handlePreloadError(err) {
		const e = new Event("vite:preloadError", { cancelable: true });
		e.payload = err;
		window.dispatchEvent(e);
		if (!e.defaultPrevented) throw err;
	}
	return promise.then((res) => {
		for (const item of res || []) {
			if (item.status !== "rejected") continue;
			handlePreloadError(item.reason);
		}
		return baseModule().catch(handlePreloadError);
	});
};
//#endregion
//#region web/src/math-load.js
var RETRY_MS = 15e3;
async function reloadStyles() {
	const link = document.querySelector("link[rel=\"stylesheet\"][href*=\"/katex.css\"]");
	if (!link) return;
	const fresh = link.cloneNode();
	await new Promise((resolve, reject) => {
		fresh.onload = resolve;
		fresh.onerror = reject;
		link.replaceWith(fresh);
	});
}
function loadMathWhenWanted(loaded) {
	let started = false;
	const load = async (again) => {
		try {
			if (again) await reloadStyles();
			setMathLibrary((await __vitePreload(async () => {
				const { default: __vite_default__ } = await import("./katex.js");
				return { default: __vite_default__ };
			}, __vite__mapDeps([0,1]))).default);
		} catch {
			setTimeout(load, RETRY_MS, true);
			return;
		}
		loaded();
	};
	whenMathWanted(() => {
		if (started) return;
		started = true;
		load(false);
	});
}
//#endregion
//#region web/src/main.js
var HIDDEN_POLL_MS = 1e4;
var CLOCK_REFRESH_MS = 3e4;
var STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
var ROSTER_OPEN_KEY = "swarm-roster-open";
var LIST_OPEN_KEY = "agent-swarm:overview-agents-open";
var LAST_AGENT_KEY = "swarm-last-agent";
var before = takePlace();
var reportNotifications = notificationReporter({ invoke: globalThis.__TAURI__?.core?.invoke });
var reportAttention = attentionReporter(globalThis.__TAURI__?.core?.invoke);
function Clock() {
	const [time, setTime] = d(() => (/* @__PURE__ */ new Date()).toLocaleTimeString());
	usePoll(() => setTime((/* @__PURE__ */ new Date()).toLocaleTimeString()), 1e3);
	return m$1`<span class="clock">${time}</span>`;
}
function outboxView(state, items) {
	if (!items.length) return state;
	const hidden = standsFor(items);
	const first = heads(items);
	return {
		...state,
		outboxHides: hidden,
		messages: [...state.messages.filter((m) => !hidden(m)), ...messagesIn(items).map((i) => outboxMessage(i, first.get(i.recipient) === i))]
	};
}
function App() {
	const compact = useMedia(COMPACT_LAYOUT);
	const [state, setState] = d(null);
	const [taskTarget, setTaskTarget] = d(null);
	const [taskNotice, setTaskNotice] = d("");
	const openTask = (target) => {
		setTaskNotice("");
		setTaskTarget(target);
	};
	const [refTask, setRefTask] = d(() => parseTaskComment(location.hash));
	h(() => {
		const onClick = (e) => {
			const a = e.target.closest?.("a.task-ref[data-task-id]");
			if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
			e.preventDefault();
			setRefTask({ id: Number(a.dataset.taskId) });
		};
		const onHash = () => {
			const link = parseTaskComment(location.hash);
			if (link) setRefTask(link);
		};
		document.addEventListener("click", onClick);
		addEventListener("hashchange", onHash);
		return () => {
			document.removeEventListener("click", onClick);
			removeEventListener("hashchange", onHash);
		};
	}, []);
	const closeRefTask = () => {
		if (parseTaskComment(location.hash)) history.replaceState(history.state, "", taskHref(refTask.id));
		setRefTask(null);
	};
	h(() => {
		for (const key of [
			"agent-swarm:task-popup",
			"agent-swarm-hive-team-pos",
			"agent-swarm:mobile-agents-view"
		]) writeStored(key, null);
	}, []);
	const taskKeys = A(null);
	h(() => {
		if (!taskNotice) return;
		const timer = setTimeout(() => setTaskNotice(""), 8e3);
		return () => clearTimeout(timer);
	}, [taskNotice]);
	const [harness, setHarness] = d(before?.harness ?? null);
	const [route, setRoute] = d(location.hash);
	const agentRoute = parseAgentRoute(route);
	const focusUser = agentRoute?.user ?? null;
	const onHistory = route.startsWith(HISTORY_ROUTE);
	const onChats = route.startsWith(CHATS_ROUTE);
	const onTab = route.startsWith("#/tab/") ? decodeURIComponent(route.slice(TAB_ROUTE.length)) : null;
	const boardRoute = parseBoardRoute(route);
	const onOverview = !focusUser && !onHistory && !onChats && !onTab && !boardRoute;
	const listInPage = compact && onOverview;
	const [listOpen, setListOpen] = d(() => (readStored(LIST_OPEN_KEY) ?? "true") === "true");
	const [rosterPinned, setRosterPinned] = d(() => (readStored(ROSTER_OPEN_KEY) ?? "true") === "true");
	const [rosterOver, setRosterOver] = d(false);
	const rosterOpen = listInPage ? listOpen : compact ? rosterOver : rosterPinned;
	const drawerOpen = rosterOpen && !listInPage;
	const rosterOpenRef = A(rosterOpen);
	rosterOpenRef.current = rosterOpen;
	const compactRef = A(compact);
	compactRef.current = compact;
	const listInPageRef = A(listInPage);
	listInPageRef.current = listInPage;
	const toggleRef = A(null);
	const drawerRef = A(null);
	const updateRoster = (open) => {
		rosterOpenRef.current = open;
		if (listInPageRef.current) {
			setListOpen(open);
			return writeStored(LIST_OPEN_KEY, String(open));
		}
		if (compactRef.current) return setRosterOver(open);
		setRosterPinned(open);
		writeStored(ROSTER_OPEN_KEY, String(open));
	};
	const toggleRoster = () => updateRoster(!rosterOpen);
	h(() => {
		if (compact && rosterOver) drawerRef.current?.querySelector("[aria-label=\"Hide agents\"]")?.focus();
	}, [compact, rosterOver]);
	h(() => {
		setRosterOver(false);
	}, [location.hash, compact]);
	const drawerClick = (e) => {
		if (compact && e.target.closest?.("a[href]")) setRosterOver(false);
	};
	const [rosterLingers, setRosterLingers] = d(false);
	h(() => {
		if (!compact) return setRosterLingers(false);
		if (rosterOver) return setRosterLingers(true);
		const timer = setTimeout(() => setRosterLingers(false), 260);
		return () => clearTimeout(timer);
	}, [compact, rosterOver]);
	const swipeRef = A(null);
	const swipeStart = (e) => {
		const t = e.touches[0];
		let el = e.target, sideways = false;
		for (; el && el !== e.currentTarget; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) sideways = true;
		swipeRef.current = !compact || sideways || e.touches.length !== 1 ? null : {
			id: t.identifier,
			x: t.clientX,
			y: t.clientY
		};
	};
	const swipeCancel = () => {
		swipeRef.current = null;
	};
	const swipeEnd = (e) => {
		const from = swipeRef.current, t = [...e.changedTouches].find((t) => t.identifier === from?.id);
		if (!t) return;
		swipeRef.current = null;
		if (t.clientX - from.x > 60 && Math.abs(t.clientY - from.y) < (t.clientX - from.x) / 2) closeRoster();
	};
	const closeRoster = () => {
		updateRoster(false);
		requestAnimationFrame(() => toggleRef.current?.focus());
	};
	_(() => {
		const onKey = (e) => {
			if (!platformModifier(e) || e.code !== "KeyB" || e.shiftKey || e.altKey || e.isComposing || e.defaultPrevented || document.activeElement?.isContentEditable || document.querySelector("dialog[open], .thread.focused")) return;
			e.preventDefault();
			if (e.repeat) return;
			if (rosterOpenRef.current && document.activeElement?.closest?.("#agent-sidebar, #overview-agents")) closeRoster();
			else updateRoster(!rosterOpenRef.current);
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, []);
	const [connected, setConnected] = d(true);
	const routeUser = parseAgentRoute(route)?.user ?? null;
	const routeCrew = T(() => teammates(state?.recipients || [], state?.teams || [], routeUser), [
		state?.recipients,
		state?.teams,
		routeUser
	]);
	useTeammateKeys(routeCrew && routeCrew.members);
	useSupervisorShortcut(state, route);
	const [freshIds, setFreshIds] = d(/* @__PURE__ */ new Set());
	const seen = A({
		maxId: before?.seen?.maxId ?? 0,
		first: true,
		byAgent: before?.seen?.byAgent ?? {},
		archives: new Set(before?.seen?.archives)
	});
	const polling = A({
		generation: 0,
		inFlight: null,
		queued: false,
		active: true,
		shown: null
	});
	const outbox = useOutbox();
	const [lastAgent, setLastAgent] = d(() => readJSON(LAST_AGENT_KEY));
	const retirement = (user) => (state?.retired_agents || []).filter((r) => r.original_id === user).map((r) => r.archive_id).sort().join(",");
	const currentAgent = state?.recipients.find((r) => r.user_id === focusUser);
	const currentRetirement = retirement(focusUser);
	const savedAgent = lastAgent?.user && lastAgent.retirement === retirement(lastAgent.user) ? state?.recipients.find((r) => r.user_id === lastAgent.user) : null;
	const recentChat = !currentAgent && !savedAgent && state ? (() => {
		const known = new Map(state.recipients.map((r) => [r.user_id, r]));
		const retiredAt = /* @__PURE__ */ new Map();
		for (const r of state.retired_agents || []) retiredAt.set(r.original_id, Math.max(retiredAt.get(r.original_id) ?? 0, r.retired_at ?? 0));
		let best = null;
		for (const m of state.messages) {
			const other = m.sender === "owner" ? m.recipient : m.recipient === "owner" ? m.sender : null;
			if (!other || !known.has(other) || m.ts <= (retiredAt.get(other) ?? -Infinity)) continue;
			if (!best || m.id > best.id) best = {
				id: m.id,
				agent: known.get(other)
			};
		}
		return best?.agent ?? null;
	})() : null;
	const agentTab = currentAgent || savedAgent || recentChat;
	const agentTabHash = agentTab ? focusHash(agentTab.user_id) : null;
	const views = [
		{
			href: "#/",
			label: "overview",
			on: onOverview
		},
		agentTab ? {
			href: agentTabHash,
			label: `Return to ${agentTab.user_id}`,
			on: !!focusUser
		} : null,
		{
			href: CHATS_ROUTE,
			label: "chats",
			on: onChats
		},
		{
			href: HISTORY_ROUTE,
			label: "task history",
			on: onHistory
		},
		{
			href: BOARD_ROUTE,
			label: "boards",
			on: !!boardRoute
		},
		...(state?.tabs || []).map((t) => ({
			href: tabHash(t),
			label: t,
			on: onTab === t
		}))
	];
	const viewsRef = A(null);
	viewsRef.current = views;
	const numbered = useViewKeys(views);
	views.forEach((view, i) => {
		if (!view || i > 8) return;
		const key = `Mod+${i + 1}`;
		if (numbered) view.n = i + 1;
		const also = i === 0 && "overview";
		view.keys = {
			title: `${view.label[0].toUpperCase() + view.label.slice(1)} (${keyText(key)}${also ? ` or ${shortcut(also)}` : ""})`,
			"aria-keyshortcuts": `${ariaKey(key)}${also ? ` ${ariaKeys(also)}` : ""}`
		};
	});
	_(() => {
		if (!currentAgent) return;
		const next = {
			user: focusUser,
			retirement: currentRetirement
		};
		setLastAgent(next);
		writeJSON(LAST_AGENT_KEY, next);
	}, [currentAgent?.user_id, currentRetirement]);
	const conversation = A(before?.conversation ?? null);
	if (currentAgent && (conversation.current?.user !== focusUser || conversation.current.retirement !== currentRetirement)) conversation.current = {
		user: focusUser,
		retirement: currentRetirement
	};
	if (state && !agentTab) conversation.current = null;
	keepPlace(() => ({
		harness,
		conversation: conversation.current,
		roster: drawerRef.current?.querySelector(".roster")?.scrollTop ?? 0,
		seen: {
			...seen.current,
			archives: [...seen.current.archives]
		}
	}));
	const loaded = !!state;
	_(() => {
		if (!loaded || !before) return;
		const roster = drawerRef.current?.querySelector(".roster");
		if (roster) roster.scrollTop = before.roster;
	}, [loaded]);
	h(() => {
		if (focusUser) noteOpened(focusUser);
	}, [focusUser]);
	const boardKey = boardRoute ? `${boardRoute.team}:${boardRoute.post}:${boardRoute.view}` : null;
	const previousView = A({
		focusUser,
		onHistory,
		boardKey
	});
	_(() => {
		if (!loaded) return;
		const before = previousView.current;
		previousView.current = {
			focusUser,
			onHistory,
			boardKey
		};
		if (arrive()) return;
		if ((before.focusUser !== focusUser || before.onHistory !== onHistory || before.boardKey !== boardKey) && compact) document.querySelector(".stage")?.scrollIntoView({ block: "start" });
	}, [route, loaded]);
	const poll = (refresh = true) => {
		const job = polling.current;
		if (!job.active) return Promise.resolve();
		if (job.inFlight) {
			if (refresh) {
				job.generation++;
				job.queued = true;
			}
			return job.inFlight;
		}
		job.generation++;
		job.inFlight = (async () => {
			let retried = false;
			do {
				job.queued = false;
				const generation = job.generation;
				try {
					const have = haveHeader(job.shown?.state);
					const sentAt = Date.now();
					const r = await api("/api/state", {
						cache: "no-store",
						headers: {
							...job.shown?.etag ? { "If-None-Match": job.shown.etag } : {},
							...have ? { "X-State-Have": have } : {}
						}
					});
					if (r.status === 304) {
						if (!job.active || generation !== job.generation) continue;
						setConnected(true);
						if (Date.now() - job.shown.at > CLOCK_REFRESH_MS) {
							job.shown.at = Date.now();
							const now = Date.now() / 1e3 + job.shown.skew;
							setState((prev) => prev && {
								...prev,
								now
							});
						}
						continue;
					}
					if (!r.ok || !r.body) throw new Error("Snapshot unavailable");
					noteHubClock(r.body.now, sentAt);
					if (!job.active || generation !== job.generation) continue;
					const s = applyState(r.body, job.shown?.state);
					if (!s) {
						job.shown = null;
						if (!retried) {
							retried = true;
							job.queued = true;
						}
						continue;
					}
					job.shown = {
						state: s,
						etag: r.headers.get("ETag"),
						at: Date.now(),
						skew: s.now - Date.now() / 1e3
					};
					const st = seen.current;
					const maxId = Math.max(st.maxId, ...s.messages.map((m) => m.id), 0);
					const fresh = s.messages.filter((m) => m.id > st.maxId);
					if (!st.first && fresh.length) setFreshIds(new Set(fresh.map((m) => m.id)));
					for (const { archive_id, original_id } of s.retired_agents || []) {
						if (st.archives.has(archive_id)) continue;
						st.archives.add(archive_id);
						st.byAgent[archive_id] = st.byAgent[original_id] ?? maxId;
						delete st.byAgent[original_id];
					}
					for (const rec of s.recipients) if (!(rec.user_id in st.byAgent)) st.byAgent[rec.user_id] = maxId;
					st.maxId = maxId;
					const opened = parseAgentRoute(location.hash);
					if (st.first && opened && !s.recipients.some((r) => r.user_id === opened.user) && !s.retired_agents?.some((r) => r.archive_id === opened.user)) location.replace("#/");
					st.first = false;
					setState(s);
					noteUpdate(s);
					setConnected(true);
					reportAttention(s.recipients);
					reportNotifications(s.messages);
				} catch {
					if (job.active && generation === job.generation) setConnected(false);
				}
			} while (job.active && job.queued);
		})().finally(() => {
			job.inFlight = null;
			if (job.active && job.queued) return poll(false);
		});
		return job.inFlight;
	};
	const hiddenPoll = A(0);
	usePoll(() => {
		if (document.hidden) {
			if (!(!!globalThis.__TAURI__?.core?.invoke || globalThis.Notification?.permission === "granted") || Date.now() - hiddenPoll.current < HIDDEN_POLL_MS) return;
			hiddenPoll.current = Date.now();
		}
		poll(false);
	}, pollMs(useLowBandwidth()));
	h(() => {
		const shown = () => {
			if (!document.hidden) poll(false);
		};
		document.addEventListener("visibilitychange", shown);
		return () => document.removeEventListener("visibilitychange", shown);
	}, []);
	h(() => {
		startOutbox(() => poll());
	}, []);
	h(() => onKept(({ wish, status }) => showNotice(`${wish === "edit" ? "Not taken back" : "Not discarded"}: ${{
		delivered: "the agent already has this message.",
		unknown: "it was typed, and the agent may have it.",
		pending: "the hub is typing it now. It is cancelled only if nothing reaches the agent. The chat shows how it ends."
	}[status]}`)), []);
	const wasConnected = A(true);
	h(() => {
		if (connected && !wasConnected.current) recover();
		wasConnected.current = connected;
	}, [connected]);
	h(() => {
		if (state?.recipients) observe(state.recipients);
	}, [state?.recipients]);
	h(() => {
		const onHash = () => setRoute(location.hash);
		const onKey = (e) => {
			if (e.key === "Escape" && !e.defaultPrevented && !e.repeat && ![
				"INPUT",
				"SELECT",
				"TEXTAREA"
			].includes(document.activeElement.tagName) && !document.activeElement.isContentEditable && !document.querySelector("dialog[open]")) {
				if (rosterOpenRef.current && !listInPageRef.current) closeRoster();
			}
			if (e.code === "KeyH" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.isComposing && !document.querySelector("dialog[open]") && location.hash !== "#/" && location.hash !== "") {
				e.preventDefault();
				location.hash = "#/";
			}
			if (e.code === "KeyT" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.isComposing && !document.querySelector("dialog[open]")) {
				e.preventDefault();
				const user = parseAgentRoute(location.hash)?.user;
				const recipients = taskKeys.current;
				openTask(recipients.some((r) => r.user_id === user) ? { user } : {});
			}
			const by = e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0;
			if (by && platformModifier(e) && e.shiftKey && !e.altKey && !e.isComposing && !document.querySelector("dialog[open]")) {
				e.preventDefault();
				location.hash = stepView(location.hash, viewsRef.current.filter(Boolean).map((v) => v.href), by);
			}
		};
		addEventListener("hashchange", onHash);
		addEventListener("keydown", onKey);
		return () => {
			polling.current.active = false;
			polling.current.generation++;
			removeEventListener("hashchange", onHash);
			removeEventListener("keydown", onKey);
		};
	}, []);
	taskKeys.current = state?.recipients || [];
	const [allTaskIds, setAllTaskIds] = d([]);
	h(() => {
		if (!state) return;
		let live = true;
		api("/tasks/ids").then(({ ok, body }) => {
			if (live && ok && Array.isArray(body?.ids)) setAllTaskIds(body.ids);
		});
		return () => {
			live = false;
		};
	}, [state ? JSON.stringify(state.task_counts ?? {}) : null]);
	setTaskIds(T(() => [...allTaskIds, ...(state?.tasks || []).map((t) => t.id)], [allTaskIds, state?.tasks]));
	const [, redraw] = d(0);
	h(() => {
		loadMathWhenWanted(() => redraw((n) => n + 1));
		document.addEventListener("copy", copyTex);
		return () => document.removeEventListener("copy", copyTex);
	}, []);
	if (focusUser && seen.current.byAgent[focusUser] !== void 0) seen.current.byAgent[focusUser] = seen.current.maxId;
	const unreadFor = (u) => {
		if (!state || u === focusUser) return false;
		const since = seen.current.byAgent[u] ?? seen.current.maxId;
		return state.messages.some((m) => m.id > since && m.sender === u && m.recipient === "owner");
	};
	const [overview, agentView, ...others] = views;
	const inBar = others.splice(0, compact ? 1 : 3);
	const viewLink = (v) => m$1`<a key=${v.href} href=${v.href} class=${v.on ? "on" : ""} ...${v.keys}>${v.label}<${Place} n=${v.n} /></a>`;
	const header = m$1`<header class="top">
    <h1 style="cursor:pointer" onClick=${() => {
		location.hash = "#/";
	}}>Buzz</h1>
    <nav class="views" aria-label="views" title=${`Switch views: ${shortcut("views")}`}>
      ${viewLink(overview)}
      ${agentView && m$1`<a class=${`agent-view-tab ${focusUser ? "on" : ""}`} href=${agentTabHash}
        aria-current=${focusUser ? "page" : null} ...${agentView.keys}>
        <span aria-hidden="true">${harnessStyle(agentTab.flavor).mark}</span>
        <span class="agent-view-label">${agentTab.user_id}</span><${Place} n=${agentView.n} />
      </a>`}
      ${inBar.map(viewLink)}
      ${others.length > 0 && m$1`<${MoreMenu} key=${route} items=${others} />`}
    </nav>
    <${QuickSwitcher} state=${state} navigate=${(user, previous) => {
		if (location.hash === focusHash(user)) return;
		setSwitchCarry({
			composer: !!previous?.closest?.(".thread .composer"),
			focus: !!document.querySelector(".thread.focused")
		});
		location.hash = focusHash(user);
	}} />
    <button type="button" ref=${toggleRef} class=${`mini roster-toggle ${rosterOpen ? "is-open" : ""}`}
      aria-pressed=${rosterOpen} aria-expanded=${rosterOpen} aria-controls=${listInPage ? "overview-agents" : "agent-sidebar"} onClick=${toggleRoster}
      title=${`Toggle agent sidebar (${shortcut("sidebar")})`} aria-keyshortcuts=${ariaKeys("sidebar")}>
      sidebar ${state?.recipients?.filter((r) => r.pane_alive).length ?? 0}
    </button>
    <div class="right">
      ${state && m$1`<${UsageSummary} tabs=${state.tabs || []} />`}
      <span class="live"><span class=${`beacon ${connected ? "" : "down"}`}></span>${connected ? "watching" : "server unreachable"}</span>
      <${ShortcutHelp} />
      <${Settings} />
      <${Clock} />
      ${STANDALONE && m$1`<button type="button" class="reload" title="Reload the dashboard" aria-label="Reload the dashboard"
        onClick=${reloadPage}><span aria-hidden="true">↻</span><span class="reload-word" aria-hidden="true"> reload</span></button>`}
    </div>
  </header>
  <div class="update-bar"><${UpdateNote} /></div>
  ${!onOverview && m$1`<${StuckAgents} stuck=${state?.stuck} focusUser=${focusUser} />`}`;
	const layout = `dashboard-layout ${drawerOpen ? "roster-open" : ""}`;
	if (!state) return m$1`<${BeeProvider}>${header}<main class=${layout}><div class="stage"><div class="empty">connecting…</div></div></main></${BeeProvider}>`;
	const view = outboxView(state, outbox);
	const agentsPanel = m$1`<${AgentsPanel} state=${state} refresh=${poll} harness=${harness} setHarness=${setHarness} unreadFor=${unreadFor}
    focusUser=${focusUser} onClose=${closeRoster} onCreateTask=${openTask} inPage=${listInPage} />`;
	return m$1`<${BeeProvider} nodes=${state.nodes}><${PageState.Provider} value=${state}><main class=${layout}>
    <div class="main-col" inert=${compact && drawerOpen}>
    ${header}
    <${SupervisorPin} state=${state} focusUser=${focusUser} />
    <div class="stage">
      ${focusUser ? m$1`<${FocusView} key=${`${focusUser}:${currentRetirement}`} user=${focusUser} messageId=${agentRoute?.messageId ?? null}
            state=${view} refresh=${poll} freshIds=${freshIds} unreadFor=${unreadFor}
            returnState=${currentAgent ? conversation.current : null}
            onCreateTask=${openTask} />` : onHistory ? m$1`<${HistoryView} state=${state} refresh=${poll} />` : onChats ? m$1`<${ChatsView} state=${state} unreadFor=${unreadFor} refresh=${poll} />` : boardRoute ? m$1`<${BoardView} key=${boardRoute.team ?? "index"} teamId=${boardRoute.team} postId=${boardRoute.post}
                  view=${boardRoute.view} teams=${state.teams || []} now=${state.now}
                  tasksView=${m$1`<${TeamTasks} teamId=${boardRoute.team} state=${state} refresh=${poll} />`}
                  onCreateTask=${openTask} />` : onTab !== null ? m$1`<${TabView} name=${onTab} tabs=${state.tabs || []} />` : m$1`<${Overview} state=${state} refresh=${poll} outbox=${outbox} harness=${harness} onCreateTask=${openTask}
                    listInPage=${listInPage} agentsPanel=${listInPage && listOpen && agentsPanel} />`}
    </div>
    </div>
    ${compact && drawerOpen && m$1`<div class="roster-backdrop" onClick=${closeRoster}
      onTouchStart=${swipeStart} onTouchEnd=${swipeEnd} onTouchCancel=${swipeCancel}></div>`}
    <div id="agent-sidebar" ref=${drawerRef} class=${`roster-drawer ${drawerOpen ? "is-open" : ""}`} inert=${!drawerOpen} aria-hidden=${!drawerOpen}
      onClick=${drawerClick} onTouchStart=${swipeStart} onTouchEnd=${swipeEnd} onTouchCancel=${swipeCancel}>
      <aside class="roster">
        ${(!compact || drawerOpen || rosterLingers) && agentsPanel}
      </aside>
    </div>
    ${taskTarget && m$1`<${TaskComposer} key=${taskTarget.team ? `team:${taskTarget.team.id}` : taskTarget.user}
      state=${state} refresh=${poll} team=${taskTarget.team ?? null} user=${taskTarget.user ?? ""}
      onClose=${() => setTaskTarget(null)} onCreated=${setTaskNotice} />`}
    ${refTask !== null && m$1`<${TaskRefDialog} key=${`${refTask.id} ${refTask.comment}`} id=${refTask.id} comment=${refTask.comment} state=${state} close=${closeRefTask} />`}
    <div role="status" class=${taskNotice ? "task-notice" : null}>${taskNotice}</div>
  </main></${PageState.Provider}></${BeeProvider}>`;
}
startTheme();
startPlaces();
openLinksInSafari();
R(m$1`<${App} />`, document.getElementById("app"));
//#endregion
