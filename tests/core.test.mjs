import { test, mock } from "node:test";
import assert from "node:assert/strict";

// The core uses window.setTimeout (Obsidian's rule for pop-outs); in Node the global object stands in.
globalThis.window = globalThis;
const L = await import("./core.bundle.mjs");

/** The file as one raw text, read and written by the host API of 0.9.1 (read, writeOver, create, keep) and by the one
 *  before it (loadData, saveData, stamp, backups), so the same tests run on the old code too. h.file is the file as an
 *  object ("THROW": damaged text, "FAIL": cannot be read). */
const FAIL = Symbol("cannot be read");
function toText(v) {
	if (v === null || v === undefined) return null;
	if (v === "THROW") return '{"schema": 1, "com';
	if (v === "FAIL") return FAIL;
	if (typeof v === "string") return v;
	return JSON.stringify(v, null, 2);
}
function fakeHost(initial) {
	let text = toText(initial);
	// The file's «date»: a number that grows with every change of the file (as its mtime would).
	let version = 1;
	const h = {
		get text() {
			return text;
		},
		set text(v) {
			text = v;
			version++;
		},
		get file() {
			if (text === null) return null;
			if (text === FAIL) return "FAIL";
			try {
				return JSON.parse(text);
			} catch {
				return "THROW";
			}
		},
		set file(v) {
			text = toText(v);
			version++;
		},
		/** A read that gives other text while the file itself (its date) stays the same. */
		quiet(v) {
			text = toText(v);
		},
		writes: [],
		backups: 0,
		beforeLoad: 0,
		copies: [],
		local: {},
		fail: false,
		// 0.9.1
		async read() {
			if (text === FAIL) throw new Error("disk busy");
			return text;
		},
		async writeOver(base, t) {
			if (h.fail) throw new Error("disk");
			if (text === FAIL) throw new Error("disk busy");
			if (text === null) throw new (L.NoFile ?? Error)();
			if (text !== base) throw new (L.FileChanged ?? Error)();
			h.writes.push(JSON.parse(t));
			text = t;
			version++;
		},
		async create(t) {
			if (h.fail) throw new Error("disk");
			if (text !== null) return false;
			h.writes.push(JSON.parse(t));
			text = t;
			version++;
			return true;
		},
		async keep(prefix, t) {
			if (prefix === "data.broken") h.backups++;
			else h.beforeLoad++;
			h.copies.push({ prefix, text: t });
			return `${prefix}-2026-12-15-000000-${h.copies.length}.json`;
		},
		// before 0.9.1
		async loadData() {
			if (text === FAIL) throw new Error("disk busy");
			if (text === null) return null;
			if (!text.trim()) throw new SyntaxError("data.json is empty");
			return JSON.parse(text);
		},
		async stamp() {
			return text === null ? "none" : String(version);
		},
		async backupBeforeLoad() {
			h.beforeLoad++;
		},
		async saveData(d) {
			if (h.fail) throw new Error("disk");
			h.writes.push(JSON.parse(JSON.stringify(d)));
			text = JSON.stringify(d, null, 2);
			version++;
		},
		async backupBroken() {
			h.backups++;
			h.copies.push({ prefix: "data.broken", text });
		},
		loadLocal(k) {
			return h.local[k] ?? null;
		},
		saveLocal(k, d) {
			h.local[k] = JSON.parse(JSON.stringify(d));
		},
	};
	return h;
}

/** The checks of a damaged file made short for tests: 10 s → 60 ms, every 2 s → every 10 ms. */
const QUICK = { checkFor: 60, checkEvery: 10 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("clampToStep: range, step and decimals", () => {
	const d = { min: 0, max: 1, step: 0.1 };
	assert.equal(L.clampToStep(d, 0.30000000000000004), 0.3);
	assert.equal(L.clampToStep(d, 5), 1);
	assert.equal(L.clampToStep(d, -2), 0);
	assert.equal(L.clampToStep({ min: 0, max: 100, step: 5 }, 47), 45);
	assert.equal(L.clampToStep({ min: 0, max: 100, step: 5 }, Number.NaN), 0);
});

test("parseShared: empty, broken, old schema, newer, wrong values", async () => {
	assert.equal(L.parseShared(null).status, "empty");
	assert.equal(L.parseShared([1, 2]).status, "broken");
	const old = L.parseShared({ common: { lessMotion: true }, dark: { view: "v2-dark" } });
	assert.equal(old.status, "ok");
	assert.equal(old.data.schema, 1);
	assert.equal(old.data.common.lessMotion, true);
	assert.equal(old.data.dark.view, "v2-dark");
	assert.equal(old.data.light.view, "v1-light", "missing side gets our advice");
	// Круг 2, Б2: values this version does not understand stay as they are in data.json; the plugin applies advice.
	const wrong = L.parseShared({ schema: 1, common: { lessMotion: "yes", futureThing: 7 }, dark: { view: "v1-light" } });
	assert.equal(wrong.status, "ok");
	assert.equal(wrong.data.common.lessMotion, "yes", "a value of the wrong type is kept in the file");
	assert.equal(wrong.data.common.futureThing, 7, "an unknown setting is kept for a newer version");
	assert.equal(wrong.data.dark.view, "v1-light", "a light look on the dark side is kept in the file");
	const ws = new L.Store(fakeHost({ schema: 1, common: { lessMotion: "yes" }, dark: { view: "v1-light" } }), 100000);
	await ws.load();
	assert.equal(ws.stored("lessMotion", "dark"), undefined, "advice applies for a value of the wrong type");
	assert.equal(ws.view("dark"), "v1-dark", "advice applies for a light look on the dark side");
	const newer = L.parseShared({ schema: 99, common: {}, extra: { a: 1 } });
	assert.equal(newer.status, "newer");
	assert.deepEqual(newer.data.extra, { a: 1 });
});

test("Store: only changed values are kept, reset forgets, debounce writes once", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 10);
	await s.load();
	assert.equal(s.status, "empty");
	s.set("lessMotion", "dark", true);
	s.set("lessMotion", "dark", false);
	s.set("lessMotion", "dark", true);
	await new Promise((r) => setTimeout(r, 40));
	await s.flush();
	assert.equal(h.writes.length, 1);
	assert.deepEqual(h.writes[0].common, { lessMotion: true });
	s.reset("lessMotion", "dark");
	await s.flush();
	assert.deepEqual(h.file.common, {});
});

test("Store: a damaged file is checked first, then copied; a change never writes over it (plan v4, 2.3–2.5)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	assert.equal(s.status, "checking", "maybe Sync is still writing it");
	assert.equal(h.backups, 0, "no copy while it is checked");
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(h.backups, 1);
	assert.equal(s.canWrite, false);
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.writes.length, 0, "the person's change does not write over it");
	assert.equal(s.canRewrite, true, "only the button can");
	s.stop();
});

test("Store: a broken file whose copy failed is never written", async () => {
	const h = fakeHost("THROW");
	h.keep = async () => {
		throw new Error("no copy");
	};
	h.backupBroken = async () => {
		throw new Error("no copy");
	};
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.writes.length, 0);
	assert.equal(s.canRewrite, false);
	s.stop();
});

test("Store: a newer file is read but not written", async () => {
	const h = fakeHost({ schema: 5, common: { lessMotion: true }, dark: { view: "v2-dark" }, light: { view: "v2-light" } });
	const s = new L.Store(h, 0);
	await s.load();
	assert.equal(s.status, "newer");
	assert.equal(s.view("dark"), "v2-dark");
	s.setView("dark", "v1-dark");
	await s.flush();
	assert.equal(h.writes.length, 0);
});

test("Store: a failed write is kept and reported, the next write still goes", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 0);
	let errors = 0;
	s.onWriteError = () => errors++;
	await s.load();
	h.fail = true;
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(errors, 1);
	h.fail = false;
	await s.flush();
	assert.equal(h.writes.length, 1);
	assert.equal(h.writes[0].common.lessMotion, true);
});

test("Store: local values and first run stay on the device", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 0);
	await s.load();
	s.set("economy", "dark", true);
	s.setFirstRunDone();
	await s.flush();
	assert.equal(h.writes.length, 0, "nothing local goes into data.json");
	const saved = h.local["lucent-glass-studio"];
	assert.equal(saved.firstRunDone, true);
	assert.equal(saved.values.economy, true);
});

test("Store: views only of their own side", async () => {
	const s = new L.Store(fakeHost(null), 0);
	await s.load();
	s.setView("dark", "v1-light");
	assert.equal(s.view("dark"), "v1-dark");
	s.setView("light", "v1-white");
	assert.equal(s.view("light"), "v1-white");
});

test("export and import (Р6)", async () => {
	const a = new L.Store(fakeHost(null), 0);
	await a.load();
	a.set("lessMotion", "dark", true);
	a.setView("light", "v2-light");
	const text = a.exportJson();
	const b = new L.Store(fakeHost(null), 0);
	await b.load();
	assert.equal(await b.importJson("not json"), "bad");
	assert.equal(await b.importJson(JSON.stringify({ schema: 1 })), "bad", "a file without our mark is refused");
	assert.equal(await b.importJson(JSON.stringify({ app: "lucent-glass-studio", schema: 42 })), "newer");
	assert.equal(await b.importJson(text), "ok");
	assert.equal(b.stored("lessMotion", "dark"), true);
	assert.equal(b.view("light"), "v2-light");
	assert.equal(b.shared.app, undefined, "the file mark is not kept in data.json");
	// Step 6 (Codex п. 4): «__proto__» in a crafted file does not become the prototype of the values.
	const c = new L.Store(fakeHost(null), 0);
	await c.load();
	const evil = '{"app":"lucent-glass-studio","schema":1,"common":{"__proto__":{"lessMotion":"yes"}},"dark":{"view":"v1-dark","values":{"__proto__":{"glass":9999}}},"light":{"view":"v1-light","values":{}}}';
	assert.equal(await c.importJson(evil), "ok");
	assert.equal(Object.getPrototypeOf(c.shared.common), Object.prototype);
	assert.equal(Object.getPrototypeOf(c.shared.dark.values), Object.prototype);
	assert.equal(c.stored("lessMotion", "dark"), undefined);
	assert.equal(c.stored("glass", "dark"), undefined);
});

test("theme marker and contract", () => {
	assert.deepEqual(L.parseMarker(" 1", ' "2.0"'), { active: true, major: 2, minor: 0 });
	assert.equal(L.parseMarker("", '"2.0"').active, false);
	assert.equal(L.parseMarker("1", "two").active, false);
	assert.equal(L.compat(L.parseMarker("1", '"2.3"')), "ok");
	assert.equal(L.compat(L.parseMarker("1", '"3.0"')), "major");
	assert.equal(L.compat(L.NO_THEME), "none");
});

test("writer text holds both sides", () => {
	assert.equal(L.cssText({ dark: {}, light: {} }), "");
	assert.equal(L.cssText({ dark: { "--a": "1px" }, light: { "--a": "2px" } }), "body.theme-dark{--a:1px !important}\nbody.theme-light{--a:2px !important}");
});

test("paint: view of the side, accent, toggles only where they live", () => {
	const plat = { isDesktop: true, isMobile: false, isMacOS: false };
	const base = { side: "dark", view: () => "v2-dark", platform: plat, minor: 0, stored: () => undefined };
	const off = L.computePaint({ ...base, value: (id) => (id === "glassKind" ? "smoke" : false) });
	assert.ok(off.classes.includes("lg-v2") && off.classes.includes("lg-sel-bar"));
	assert.ok(off.classes.includes("lg-ac-a"));
	assert.ok(!off.classes.includes("lg-less-motion"));
	const on = L.computePaint({ ...base, value: () => true });
	assert.ok(on.classes.includes("lg-less-motion"));
	assert.ok(!on.classes.includes("lg-economy"), "economy needs theme contract 2.5");
	const eco = L.computePaint({ ...base, minor: 5, value: (id) => id === "economy" });
	assert.ok(eco.classes.includes("lg-economy"), "with theme 2.5 economy paints its class");
	assert.ok(eco.owned.includes("lg-economy"));
	for (const c of on.classes) assert.ok(on.owned.includes(c), `${c} is owned, so it is taken off on unload`);
	const light = L.computePaint({ ...base, side: "light", view: (s) => (s === "light" ? "v1-white" : "v2-dark"), value: () => false });
	assert.ok(light.classes.includes("lg-g-white") && light.classes.includes("lg-f-light"));
});

test("every look's classes are owned", () => {
	for (const v of L.VIEWS) for (const c of v.classes) assert.ok(L.VIEW_CLASSES.includes(c), `${v.id}: ${c}`);
});

test("texts: every language has every key, no Ukrainian", () => {
	const en = Object.keys(L.ALL_LOCALES.en).sort();
	for (const [code, strings] of Object.entries(L.ALL_LOCALES)) {
		assert.deepEqual(Object.keys(strings).sort(), en, code);
		for (const [k, v] of Object.entries(strings)) assert.ok(v.trim().length > 0, `${code}: ${k} is empty`);
	}
	assert.equal(L.ALL_LOCALES.uk, undefined);
	for (const def of L.SETTINGS) for (const part of ["name", "desc", "hint"]) assert.ok(`${def.text}.${part}` in L.ALL_LOCALES.en, `${def.id}: ${part}`);
	globalThis.__lang = "ru";
	L.initTexts();
	assert.equal(L.t("group.general"), "Общие");
	assert.equal(L.t("tab.advice", { value: "x" }), "Наш совет: x");
	globalThis.__lang = "uk";
	L.initTexts();
	assert.equal(L.t("group.general"), "General", "Ukrainian falls back to English");
});

function fakeWin() {
	const calls = [];
	const proto = {
		animate(k, o) {
			calls.push(o);
			return { o };
		},
	};
	const nav = {
		vibrate(p) {
			calls.push(["v", p]);
			return true;
		},
	};
	return { calls, win: { Element: { prototype: proto }, navigator: nav }, proto, nav };
}

test("hooks: order, wrap only when asked, take off cleanly", () => {
	const w = fakeWin();
	const origAnimate = w.proto.animate;
	const origVibrate = w.nav.vibrate;
	const h = new L.Hooks();
	h.addWindow(w.win);
	assert.equal(w.proto.animate, origAnimate, "nothing wrapped while no part asks");
	const seen = [];
	const offB = h.onAnimate(20, (a) => {
		seen.push("b");
		return { ...a.options, duration: 250 };
	});
	h.onAnimate(10, (a) => {
		seen.push("a");
		return { ...a.options, duration: 350 };
	});
	w.proto.animate.call({}, [], { duration: 440 });
	assert.deepEqual(seen, ["a", "b"]);
	assert.equal(w.calls.at(-1).duration, 250, "later order has the last word");
	offB();
	h.onVibrate(0, () => false);
	assert.equal(w.nav.vibrate.call(w.nav, 10), true);
	assert.equal(w.calls.filter((c) => Array.isArray(c)).length, 0, "swallowed vibration never reaches the device");
	h.clear();
	assert.equal(w.proto.animate, origAnimate);
	assert.equal(w.nav.vibrate, origVibrate);
});

test("hooks: a part changes keyframes, runs after the start, and raw() passes by every part", () => {
	const w = fakeWin();
	const calls = [];
	w.proto.animate = function (k, o) {
		calls.push({ k, o });
		return { anim: true, o };
	};
	const h = new L.Hooks();
	h.addWindow(w.win);
	const seen = [];
	h.onAnimate(10, (a) => {
		a.keyframes = [{ x: 1 }];
		a.then((anim) => seen.push(anim.anim));
		return { duration: 350 };
	});
	const el = { ownerDocument: { defaultView: w.win } };
	w.proto.animate.call(el, [{ x: 0 }], { duration: 100 });
	assert.deepEqual(calls.at(-1), { k: [{ x: 1 }], o: { duration: 350 } });
	assert.deepEqual(seen, [true], "then() sees the started animation");
	h.raw(el, [{ y: 2 }], { duration: 1e7 });
	assert.deepEqual(calls.at(-1), { k: [{ y: 2 }], o: { duration: 1e7 } }, "raw: no part touched it");
	h.clear();
});

test("motion parts: pure rules carried over from the inserts", () => {
	assert.equal(L.parseMs("350ms", 1), 350);
	assert.equal(L.parseMs("0.35s", 1), 350);
	assert.equal(L.parseMs("", 250), 250);
	const open = L.foldFrames([{ height: "0px" }, { height: "120px" }]);
	assert.equal(open.opening, true);
	assert.deepEqual(open.frames, [{ height: "0px", opacity: 0 }, { height: "120px", opacity: 1 }]);
	const close = L.foldFrames([{ height: "120px" }, { height: "0px" }]);
	assert.equal(close.opening, false);
	assert.equal(close.frames[1].opacity, 0);
	assert.equal(L.foldFrames([{ height: 0 }]), null, "only two-frame animations");
	assert.equal(L.isNoticeLeaving([{ opacity: 1 }, { opacity: 0 }]), true);
	assert.equal(L.isNoticeLeaving([{ opacity: 0 }, { opacity: 1 }]), false);
	assert.equal(L.sheetOpening([{ transform: "translateY(300px)" }, { transform: "translateY(0px)" }]), true);
	assert.equal(L.sheetOpening([{ transform: "translateY(0)" }, { transform: "translateY(300px)" }]), false);
	assert.equal(L.sheetOpening([{ opacity: 0 }, { opacity: 1 }]), true);
	assert.equal(L.sheetOpening([{ opacity: 1 }, { opacity: 0 }]), false);
	assert.equal(L.paintWait(100, 1), 50, "two rows at least");
	assert.equal(L.paintWait(5000, 3), 90, "never more than 90 ms");
	assert.equal(L.originAt(null, null, { left: 0, top: 0, width: 10, height: 10 }), "top left");
	assert.equal(L.originAt(500, -5, { left: 100, top: 100, width: 200, height: 80 }), "200px 0px");
	assert.equal(L.PARTS.length, 33, "0.9.3: Esc closes the open list (select-esc)");
});

test("select sheet: options become menu rows, groups split by a line", () => {
	const g1 = {}, g2 = {};
	const rows = L.rowsOf([
		{ text: "A", value: "a", selected: false, disabled: false, group: null },
		{ text: "B", value: "b", selected: true, disabled: false, group: g1 },
		{ text: "C", value: "c", selected: false, disabled: true, group: g1 },
		{ text: "D", value: "d", selected: false, disabled: false, group: g2 },
	]);
	assert.deepEqual(rows.map((r) => (r.separator ? "|" : r.title)), ["A", "|", "B", "C", "|", "D"]);
	assert.equal(rows[2].checked, true);
	assert.equal(rows[3].disabled, true);
});

test("sliders: typed number, field width, grip value, defaults, as in the inserts", () => {
	const r = { min: "0", max: "1", step: "0.01", value: "0.5" };
	// A comma counts as a point; held to min…max; rounded to the step; text that is no number gives null.
	assert.equal(L.typedValue("0,256", r), 0.26);
	assert.equal(L.typedValue("7", r), 1);
	assert.equal(L.typedValue("-3", r), 0);
	assert.equal(L.typedValue("abc", r), null);
	assert.equal(L.typedValue("  ", r), null);
	assert.equal(L.typedValue("1 000", { min: "0", max: "5000", step: "1" }), 1000);
	assert.equal(L.typedValue("0.3", { min: "0", max: "1", step: "any" }), 0.3);
	// The field shows the step's digits; no step: two digits.
	assert.equal(L.formatValue("0.01", 0.5), "0.50");
	assert.equal(L.formatValue("1", 250), "250");
	assert.equal(L.formatValue("any", 0.28671), "0.28671");
	// Width: the longest of min, max, shown, value, at least 2, plus half a ch.
	assert.equal(L.fieldWidthCh({ min: "0", max: "1000", step: "1", value: "250" }, ""), 4.5);
	assert.equal(L.fieldWidthCh({ min: "0", max: "5", step: "1", value: "1" }, "1"), 2.5);
	// Grip: the value under the finger by the step, held to the ends.
	assert.equal(L.gripValue(9, 0, 118, 18, 0, 100, "1"), "0");
	assert.equal(L.gripValue(59, 0, 118, 18, 0, 100, "1"), "50");
	assert.equal(L.gripValue(500, 0, 118, 18, 0, 100, "1"), "100");
	assert.equal(L.gripValue(34, 0, 118, 18, 0, 1, "0.1"), "0.3");
	// The reset ride: starts fast, ends soft, 0 → 1.
	assert.equal(L.rideEase(0), 0);
	assert.equal(L.rideEase(1), 1);
	assert.ok(L.rideEase(0.5) > 0.8);
	// Graph: by place when the value agrees, else by value; Legend: by value, else by the row's name.
	const vals = { repel: 10, link: 1, dist: 250 };
	const now = (k) => vals[k];
	assert.equal(L.graphKey(["repel", "link", "dist"], now, 1, 1), "link");
	assert.equal(L.graphKey(["repel", "link", "dist"], now, 250, 0), "dist");
	assert.equal(L.graphKey(["repel", "link", "dist"], now, 7, 0), undefined);
	const T = L.PLUGIN_DEFAULTS["graph-color-legend"];
	assert.equal(L.pluginKey(T, { fontSize: 15, opacity: 60 }, 60, ""), "opacity");
	assert.equal(L.pluginKey(T, { fontSize: 20, opacity: 20 }, 20, "Размер шрифта"), "fontSize");
	assert.equal(L.pluginKey(T, { fontSize: 20, opacity: 20 }, 20, "Что-то"), undefined);
});

test("hit area: 44 px zone, half the gap to a small neighbour, the rest on the free side", () => {
	const box = (left, top, w, h) => ({ left, top, width: w, height: h, right: left + w, bottom: top + h });
	// Alone: 24 × 24 grows 10 px each way.
	assert.deepEqual(L.zoneOf(box(100, 100, 24, 24), []), { t: 10, b: 10, l: 10, r: 10 });
	// A small button 8 px to the right: 4 px there, 16 px on the left (п. 102).
	assert.deepEqual(L.zoneOf(box(100, 100, 24, 24), [{ q: box(132, 100, 24, 24), small: true }]), { t: 10, b: 10, l: 16, r: 4 });
	// A big neighbour 6 px below: the whole gap, the rest above.
	assert.deepEqual(L.zoneOf(box(100, 100, 24, 24), [{ q: box(90, 130, 200, 40), small: false }]), { t: 14, b: 6, l: 10, r: 10 });
	// Already 44 px: nothing.
	assert.deepEqual(L.zoneOf(box(0, 0, 44, 50), []), { t: 0, b: 0, l: 0, r: 0 });
	assert.deepEqual(L.share(20, 3, 20), [3, 17]);
});

test("glass floor: contrast over any background, least density, recount key", () => {
	const W = [1, 1, 1], K = [0, 0, 0];
	assert.equal(Math.round(L.contrast(W, K)), 21);
	// White text over fully dense black glass: 21:1; over clear glass anything can be under it (white): 1.
	assert.equal(Math.round(L.worstContrast(W, K, 1)), 21);
	assert.equal(L.worstContrast(W, K, 0), 1);
	// The least density is found by halving; null when even 100 does not hold.
	assert.equal(L.leastDensity((a) => a >= 37), 37);
	assert.equal(L.leastDensity(() => true), 0);
	assert.equal(L.leastDensity(() => false), null);
	const need = L.leastDensity((a) => L.worstContrast(W, K, a / 100) >= 4.5);
	assert.ok(need > 50 && need < 90, String(need));
	// Step 6: the same answer in two rounds (every tenth, then inside the tenth), at most 20 densities asked.
	for (let th = 0; th <= 101; th++) {
		let asked = 0;
		const r = L.leastDensityBatched((as) => ((asked += as.length), as.map((a) => a >= th)));
		assert.equal(r, L.leastDensity((a) => a >= th), `threshold ${th}`);
		assert.ok(asked <= 20, `asked ${asked}`);
	}
	assert.equal(L.leastDensityBatched((as) => as.map((a) => L.worstContrast(W, K, a / 100) >= 4.5)), need);
	// A tap (mobile-tap) or the keyboard (keyboard-animating) is not a reason to count again; the limit itself is not either.
	const k1 = L.floorKey(["theme-dark", "lg-v1", "is-phone"], "--lg-glass: 58%; --lg-glass-floor: 70%; color: red");
	const k2 = L.floorKey(["theme-dark", "lg-v1", "is-phone", "mobile-tap", "keyboard-animating"], "--lg-glass: 58%; --lg-glass-floor: 71%");
	assert.equal(k1, k2);
	assert.notEqual(k1, L.floorKey(["theme-dark", "lg-v1"], "--lg-glass: 60%"));
});

test("marquee: pause 1.5 s, 40 px/s there and back", () => {
	const f = L.runFrames(80);
	assert.equal(f.name, "lg-ph-80");
	assert.equal(f.total, 7000);
	assert.match(f.css, /^@keyframes lg-ph-80\{0%\{transform:translateX\(0\)/);
	assert.match(f.css, /21\.43%\{transform:translateX\(0\)/);
	assert.match(f.css, /50\.00%\{transform:translateX\(-80px\)/);
});

test("field above keyboard: line, rise and missing padding, as in the insert", () => {
	assert.equal(L.keyboardLine(800, 300, 12), 488);
	assert.deepEqual(L.riseBy(480, 488, 100, 400), { over: 0, need: 100, lack: 0 });
	assert.deepEqual(L.riseBy(488.4, 488, 100, 400), { over: 0, need: 100, lack: 0 });
	assert.deepEqual(L.riseBy(588, 488, 100, 400), { over: 100, need: 200, lack: 0 });
	assert.deepEqual(L.riseBy(588, 488, 350, 400), { over: 100, need: 450, lack: 50 });
});

test("notice place: above the GistWise button only when it lies in the band over the menu", () => {
	assert.equal(L.noticeLift(null, 700, 12, 780), "");
	assert.equal(L.noticeLift({ top: 640, bottom: 684 }, 700, 12, 780), "152px");
	assert.equal(L.noticeLift({ top: 500, bottom: 544 }, 700, 12, 780), "");
	assert.equal(L.noticeLift({ top: 710, bottom: 760 }, 700, 12, 780), "");
});

test("notice place 0.9.3: the band is as tall as the notices; the button of GistWise 1.6.0 first, the old panel second", () => {
	// A notice 100 px tall, the button 80 px above the menu: the old 60 px band missed it (plan 0.9.3, T2.4).
	assert.equal(L.noticeLift({ top: 576, bottom: 620 }, 700, 12, 780, 60), "", "60 px band: the button is above it");
	assert.equal(L.noticeLift({ top: 576, bottom: 620 }, 700, 12, 780, 100), "216px", "100 px of notices: lifted over the button");
	assert.equal(L.noticeLift({ top: 640, bottom: 684 }, 700, 12, 780, 0), "152px", "no height yet: the 60 px band as before");
	assert.equal(L.noticeLift({ top: 640, bottom: 684 }, 700, 12, 780, 30), "152px", "one short notice still meets a low button");
	assert.equal(L.noticeLift({ top: 600, bottom: 644 }, 700, 12, 780, 30), "", "one short notice, a higher button: no lift");
	// 0.9.3 И1 (Codex 1, DeepSeek): a stack that would rise past the top of the screen is not lifted
	assert.equal(L.noticeLift({ top: 400, bottom: 444 }, 800, 12, 900, 450), "", "the stack would start at -62 px: theme's place");
	assert.equal(L.noticeLift({ top: 400, bottom: 444 }, 800, 12, 900, 388), "512px", "the stack starts exactly at 0: still lifted");
	assert.equal(L.noticeLift({ top: 100, bottom: 144 }, 400, 12, 500, 300), "", "a high button and a tall stack: theme's place");
	const el = (w, h) => ({ getBoundingClientRect: () => ({ width: w, height: h }) });
	const doc = (map) => ({ querySelector: (sel) => map[sel] ?? null });
	const FAB = ".gistwise-fab.is-phone:not(.is-gone)", PANEL = ".gistwise-panel.is-phone.is-collapsed";
	const fab = el(44, 44), panel = el(44, 44), empty = el(0, 0);
	assert.equal(L.gistwiseButton(doc({ [FAB]: fab, [PANEL]: empty })), fab, "1.6.0: the button, not the 0 × 0 panel");
	assert.equal(L.gistwiseButton(doc({ [PANEL]: panel })), panel, "before 1.6.0: the collapsed panel");
	assert.equal(L.gistwiseButton(doc({ [FAB]: empty, [PANEL]: panel })), panel, "a button with no box is passed by");
	assert.equal(L.gistwiseButton(doc({ [PANEL]: empty })), null, "nothing drawn: no button");
	assert.equal(L.gistwiseButton(doc({})), null);
});

test("accent fill 0.9.3: «Readable text on accent» is on by default; off puts lg-accent-exact; only with theme contract 2.9", () => {
	const def = L.settingById("accentReadable");
	assert.equal(def.kind, "toggle");
	assert.equal(def.group, "text");
	assert.equal(def.sub, "main");
	assert.equal(def.scope, "common", "one value for both sides");
	assert.equal(def.advice, true, "on by default: the theme's darker fills, as in 0.9.2");
	assert.equal(def.offClass, "lg-accent-exact");
	assert.ok(L.OWNED_CLASSES.includes("lg-accent-exact"), "taken off when the plugin stops");
	const desk = { isDesktop: true, isMobile: false, isMacOS: false }, phone = { isDesktop: false, isMobile: true, isMacOS: false };
	assert.equal(L.settingLive(def, desk, 9), true, "theme 2.9: the row is there");
	assert.equal(L.settingLive(def, phone, 9), true, "on phones too");
	assert.equal(L.settingLive(def, desk, 8), false, "theme 2.8 (Lucent Glass 0.9.2) has no class: no row");
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		value: (id, s) => (store[id] === undefined ? L.adviceOf(L.settingById(id), { side: s, view: "v1-dark", get: () => undefined, theme: () => undefined }) : store[id]),
		stored: (id) => store[id],
		platform: desk,
		minor: 9,
	};
	assert.ok(!L.computePaint(base).classes.includes("lg-accent-exact"), "on: no class");
	store.accentReadable = false;
	assert.ok(L.computePaint(base).classes.includes("lg-accent-exact"), "off: the class");
	assert.ok(L.computePaint({ ...base, side: "light", view: () => "v1-light" }).classes.includes("lg-accent-exact"), "and on the light side");
	assert.ok(!L.computePaint({ ...base, minor: 8 }).classes.includes("lg-accent-exact"), "older theme: never the class");
	store.accentReadable = true;
	assert.ok(!L.computePaint(base).classes.includes("lg-accent-exact"), "on again: the class goes");
	assert.ok("accentReadable" in L.MARKS && L.MARKS.accentReadable.at.includes(".lgs-text-button") && L.MARKS.accentReadable.label === "mark.accentFill", "the place mark shows the sample button");
	for (const code of ["en", "ru"]) for (const k of ["set.accentReadable.name", "set.accentReadable.desc", "set.accentReadable.hint", "mark.accentFill"]) assert.ok(L.ALL_LOCALES[code][k]?.trim(), `${code}: ${k}`);
});

test("accent fill 0.9.3: ↺ brings «on» back; export and import carry «off»", async () => {
	const a = new L.Store(fakeHost(null), 0);
	await a.load();
	a.set("accentReadable", "dark", false);
	assert.equal(a.stored("accentReadable", "dark"), false);
	assert.equal(a.stored("accentReadable", "light"), false, "common: the same on the light side");
	const text = a.exportJson();
	const b = new L.Store(fakeHost(null), 0);
	await b.load();
	assert.equal(await b.importJson(text), "ok");
	assert.equal(b.stored("accentReadable", "dark"), false, "the file brings «off»");
	b.reset("accentReadable", "dark");
	assert.equal(b.stored("accentReadable", "dark"), undefined, "↺: nothing kept, so our advice — on");
	assert.equal(L.validValue(L.settingById("accentReadable"), "no"), undefined, "a wrong value in a file is not taken");
});

test("canvas menu: above, under, to the side, round what is in the way, last resort on the phone", () => {
	const bx = (l, t, w, h) => ({ l, t, r: l + w, b: t + h, w, h });
	const view = { l: 0, t: 0, r: 800, b: 800 };
	const card = { l: 300, t: 300, r: 500, b: 400 };
	const base = bx(350, 250, 100, 40); // Obsidian: over the card, 10 px above it
	// 1) free above: no shift
	assert.deepEqual(L.menuShift({ base, card, obs: [], view, nav: null, gap: 12 }), { dx: 0, dy: 0 });
	// 2) a label above: under the card, 12 px apart
	assert.deepEqual(L.menuShift({ base, card, obs: [bx(340, 240, 120, 20)], view, nav: null, gap: 12 }), { dx: 0, dy: 162 });
	// 3) above and under taken in the middle: to the side, the nearest free place
	const r3 = L.menuShift({ base, card, obs: [bx(380, 240, 40, 20), bx(380, 410, 40, 20)], view, nav: null, gap: 12 });
	assert.equal(r3.dy, 0);
	assert.ok(Math.abs(r3.dx) > 0 && (350 + r3.dx + 100 <= 380 - 12 || 350 + r3.dx >= 420 + 12));
	// no card selected and nothing in the way: as Obsidian
	assert.deepEqual(L.menuShift({ base, card: null, obs: [], view, nav: null, gap: 12 }), { dx: 0, dy: 0 });
	// 6) no place at all on the phone: not over the bottom menu
	const tight = { l: 0, t: 0, r: 200, b: 300 };
	const full = L.menuShift({ base: bx(50, 240, 100, 40), card: { l: 0, t: 0, r: 200, b: 300 }, obs: [], view: tight, nav: [bx(0, 260, 200, 40)], gap: 12 });
	assert.deepEqual(full, { dx: 0, dy: -32 });
	// on the computer the same scene stays where Obsidian put it
	assert.deepEqual(L.menuShift({ base: bx(50, 240, 100, 40), card: { l: 0, t: 0, r: 200, b: 300 }, obs: [], view: tight, nav: null, gap: 12 }), { dx: 0, dy: 0 });
	assert.equal(L.translateOf(0, 0), "");
	assert.equal(L.translateOf(-12.4, 162.6), "-12px 163px");
});

test("bases: table slider geometry and toolbar tips, as in the inserts", () => {
	// a 300 px well over a table 900 wide seen 300: thumb 100, scroll range 600, room 200
	assert.deepEqual(L.sliderGeo(300, 300, 900), { w: 100, max: 600, room: 200 });
	// a very wide table: the thumb is never shorter than 36 px
	assert.equal(L.sliderGeo(300, 300, 9000).w, 36);
	assert.equal(L.thumbX(300, 600, 200), 100);
	assert.equal(L.thumbX(0, 0, 200), 0);
	assert.equal(L.thumbX(123, 600, 201), 41.2);
	// a touch at 250 px: the thumb's middle under the finger
	assert.equal(L.scrollAt(250, 100, 200, 600), 600);
	assert.equal(L.tipOf("  Сортировка "), "Сортировка");
	assert.equal(L.tipOf(null), "");
});

test("graph: panels side by side or in turn, room at the bottom, labels, as in the inserts", () => {
	assert.equal(L.tooNarrow(300, 260, 12, 600), false); // 596 fits in 600
	assert.equal(L.tooNarrow(300, 270, 12, 600), true);
	assert.equal(L.roomBelow(900, [], 12), "");
	assert.equal(L.roomBelow(900, [850, 870], 12), "62px");
	assert.equal(L.roomBelow(900, [900], 12), ""); // not more than the theme's own 12 px
	assert.equal(L.rowShift(100, 12, 59), "53px"); // the old constant 8 + 1 + 44 on the phone
	assert.equal(L.rowShift(40, 12, 80), "0px");
	assert.equal(L.labelFont(17), 30);
	assert.equal(L.labelY(10, 8, 1), 30.5);
	assert.equal(L.labelDim(0.3), 0.55);
	assert.equal(L.labelDim(1.4), 1);
	assert.equal(Math.round(L.labelDim(0.8) * 1000) / 1000, 0.775);
});

test("status bar: not wider than its column, GistWise 12 px above it, as in the insert", () => {
	assert.equal(L.maxBarWidth(1500, 1100), 392);
	assert.equal(L.maxBarWidth(100, 400), 0);
	const bar = { left: 1100, right: 1490, top: 860, bottom: 890 };
	assert.equal(L.liftTop({ left: 1400, right: 1444, top: 850, bottom: 894, height: 44 }, bar, 12), 804);
	assert.equal(L.liftTop({ left: 1400, right: 1444, top: 700, bottom: 744, height: 44 }, bar, 12), null); // already above with room
	assert.equal(L.liftTop({ left: 900, right: 944, top: 850, bottom: 894, height: 44 }, bar, 12), null); // beside it
});

test("tab switcher: the shot is taken beforehand, at rest, cut above the bottom menu", () => {
	assert.equal(L.shotDue(true, false, 20000, 18000, 10000), true);
	assert.equal(L.shotDue(true, false, 20000, 19000, 10000), false); // the finger moved 1 s ago
	assert.equal(L.shotDue(true, false, 20000, 10000, 15000), false); // the last shot 5 s ago
	assert.equal(L.shotDue(false, false, 20000, 10000, 10000), false); // nothing changed
	assert.equal(L.shotDue(true, true, 20000, 10000, 10000), false); // a shot is being taken
	assert.deepEqual(L.shotRect({ left: 0, top: 80, width: 392.4, bottom: 850 }, { top: 790, height: 60 }), { x: 0, y: 80, width: 392, height: 706 });
	assert.deepEqual(L.shotRect({ left: 0, top: 80, width: 392, bottom: 850 }, null), { x: 0, y: 80, width: 392, height: 770 });
});

test("accent colour popup: colour helpers as in the insert, seven ready colours", () => {
	assert.deepEqual(L.hex2rgb("#38f"), [51, 136, 255]);
	assert.deepEqual(L.hex2rgb(" #a78bfa "), [167, 139, 250]);
	assert.equal(L.hex2rgb("#12345"), null);
	assert.equal(L.rgb2hex(L.hsl2rgb(212, 96, 57)), "#288AFB");
	assert.deepEqual(L.rgb2hsl([61, 140, 245]), [214.2, 90.2, 60]);
	assert.deepEqual(L.rgb2hsv([61, 140, 245]).map((x) => Math.round(x * 1000) / 1000), [214.239, 0.751, 0.961]);
	assert.equal(L.rgb2hex(L.hsv2rgb(120, 0.5, 0.8)), "#66CC66");
	assert.equal(L.rgb2hex([300, -4, 12.6]), "#FF000D");
	assert.equal(L.ACCENT_PRESETS.length, 7);
	assert.equal(L.ACCENT_PRESETS.filter((p) => !p[1]).length, 1); // Obsidian violet, no class
});

test("deleting actions: marked by the first word, as in the insert", () => {
	assert.equal(L.isDanger("Очистить историю"), true);
	assert.equal(L.isDanger("  Удалить модель "), true);
	assert.equal(L.isDanger("Delete"), true);
	assert.equal(L.isDanger("Remove all"), true);
	assert.equal(L.isDanger("Удалённые"), false);
	assert.equal(L.isDanger("Вернуть веса"), false);
	assert.equal(L.isDanger("Clearance"), false);
	assert.equal(L.isDanger(null), false);
});

test("vibration, panel buttons, drawers: as in the inserts", () => {
	assert.equal(L.strengthMs("light"), 0);
	assert.equal(L.strengthMs("medium"), 100);
	assert.equal(L.strengthMs("strong"), 200);
	assert.equal(L.HAPTICS_DEFAULTS.minGap, 35);
	assert.equal(L.HAPTICS_DEFAULTS.dangerGap, 160);
	assert.equal(L.isMoreLabel("Ещё"), true);
	assert.equal(L.isMoreLabel("More options\nCtrl+M"), true);
	assert.equal(L.isMoreLabel("Ещё раз"), false);
	assert.equal(L.isMoreLabel(null), false);
	assert.equal(L.shiftX("translateX(312px)"), "312px");
	assert.equal(L.shiftX("translate(-80.5px, 0px)"), "-80.5px");
	assert.equal(L.shiftX("matrix(1, 0, 0, 1, 297.3, 0)"), "297.3px");
	assert.equal(L.shiftX("none"), "");
	assert.equal(L.shiftX(undefined), "");
	assert.deepEqual(L.rideFrames([{ transform: "translateX(0px)" }, { transform: "translateX(300px)", offset: 1 }]), [
		{ translate: "0px 0px" },
		{ translate: "300px 0px", offset: 1 },
	]);
});

test("paint: theme numbers only when the person changed them, written !important; kind replaces the look's glass", () => {
	const plat = { isDesktop: true, isMobile: false, isMacOS: false };
	const stored = { dark: { glass: 64, tint: "#112233", popGlass: -4, winGlass: 5 }, light: {} };
	const p = L.computePaint({
		side: "dark",
		view: () => "v1-dark",
		platform: plat,
		minor: 0,
		value: (id) => (id === "glassKind" ? "crystal" : false),
		stored: (id, side) => stored[side][id],
	});
	assert.deepEqual(p.vars.light, {}, "nothing changed on the light side: nothing written");
	assert.equal(p.vars.dark["--lg-glass"], "64%");
	assert.equal(p.vars.dark["--lg-tint"], "#112233");
	assert.equal(p.vars.dark["--lg-pop-add"], "-4%", "menus keep their distance from the panels");
	assert.equal(p.vars.dark["--lg-glass-win"], "clamp(0%, calc(var(--lg-glass-pop) + 5%), 100%)");
	assert.equal(p.vars.dark["--lg-blur"], undefined, "an untouched number stays the theme's");
	assert.ok(p.classes.includes("lg-g-crystal") && !p.classes.includes("lg-g-smoke"));
	assert.match(L.cssText(p.vars), /--lg-glass:64% !important/);
});

test("glass values: stored values are checked, distances may be negative, advice from the theme", () => {
	const glass = L.settingById("glass");
	const pop = L.settingById("popGlass");
	assert.equal(L.validValue(glass, 140), 100);
	assert.equal(L.validValue(pop, -30), -30);
	assert.equal(L.validValue(L.settingById("tint"), "#AABBCC"), "#aabbcc");
	assert.equal(L.validValue(L.settingById("tint"), "red"), undefined);
	assert.equal(L.validValue(L.settingById("glassKind"), "crystal"), "crystal");
	assert.equal(L.validValue(L.settingById("glassKind"), "glass"), undefined);
	const ctx = (theme) => ({ side: "dark", view: "v1-dark", get: () => undefined, theme: (n) => theme[n] });
	assert.equal(L.adviceOf(glass, ctx({ "--lg-glass": "24%" })), 24);
	assert.equal(L.adviceOf(glass, ctx({})), 58, "no theme number: the table's");
	assert.equal(L.adviceOf(L.settingById("saturate"), ctx({ "--lg-saturate": ".45" })), 0.45);
	assert.equal(L.adviceOf(L.settingById("tint"), ctx({ "--lg-tint": " #C4C4C8" })), "#c4c4c8");
	assert.equal(L.adviceOf(pop, ctx({ "--lg-pop-add": "-10%" })), -10);
	assert.equal(L.adviceOf(L.settingById("glassKind"), { ...ctx({}), view: "v1-light" }), "grey");
	assert.equal(L.adviceOf(L.settingById("glassKind"), { ...ctx({}), view: "v2-light" }), "white");
});

test("shown value: a private setting shows the sum with the general one, held to its range", () => {
	const vals = { glass: 90, popGlass: 16, winGlass: -20 };
	const shown = (id) => L.shownValue(L.settingById(id), (k) => vals[k], L.settingById);
	assert.equal(shown("popGlass"), 100);
	assert.equal(shown("winGlass"), 80);
	assert.equal(shown("glass"), 90);
});

test("number field rules", () => {
	const d = { min: 0, max: 2, step: 0.05 };
	assert.equal(L.parseTyped("1,37", d), 1.35);
	assert.equal(L.parseTyped("7", d), 2);
	assert.equal(L.parseTyped("abc", d), null);
	assert.equal(L.parseTyped("", d), null);
	assert.equal(L.outOfRange("2,5", d), true);
	assert.equal(L.outOfRange("1", d), false);
	assert.equal(L.cleanTyped("1a,2.3", 2), "1,2");
	assert.equal(L.cleanTyped("58%", 0), "58");
	assert.equal(L.formatNumber(1.35, 0.05, ","), "1,35");
	assert.equal(L.formatNumber(58, 1, ","), "58");
	assert.equal(L.parseHex("4cf"), "#44ccff");
	assert.equal(L.parseHex("#26272B"), "#26272b");
	assert.equal(L.parseHex("#2627"), null);
});

test("theme settings button: only in the list of themes, only while ours is picked", () => {
	assert.equal(L.themeListState(["", "Minimal"], "Minimal"), "none");
	assert.equal(L.themeListState(["", "Lucent Glass", "Minimal"], "Minimal"), "other");
	assert.equal(L.themeListState(["", "Lucent Glass"], "Lucent Glass"), "ours");
});

// ── «Фон» (step 3) ──
const V1_DARK = "radial-gradient(90% 60% at 104% -6%,rgba(190,190,198,.5),transparent 60%),radial-gradient(60% 46% at -8% 62%,rgba(150,150,158,.3),transparent 72%),\n    repeating-conic-gradient(from 196deg at 112% 64%,#0b0b0d 0 5deg,#2c2c30 8deg,#909097 10.6deg,#1b1b1e 11deg,#0b0b0d 14deg),#101012";
const V2_DARK = "radial-gradient(46% 60% at 8% 12%,#7a4a3c,transparent 70%),radial-gradient(50% 64% at 96% 4%,#31458f,transparent 70%),radial-gradient(60% 60% at 70% 104%,#5a3a8c,transparent 70%),radial-gradient(44% 50% at 18% 96%,#1f6a60,transparent 70%),#17161f";

test("field: the theme's own colours are read from its string, of the right kind only", () => {
	assert.deepEqual(L.parseThemeField(V1_DARK, "folds"), ["#0b0b0d", "#2c2c30", "#909097"]);
	assert.equal(L.parseThemeField(V1_DARK, "spots"), null);
	assert.deepEqual(L.parseThemeField(V2_DARK, "spots"), ["#7a4a3c", "#31458f", "#5a3a8c", "#1f6a60", "#17161f"]);
	assert.equal(L.parseThemeField(V2_DARK, "folds"), null);
	assert.deepEqual(L.fieldAdvice({ kind: "folds", side: "dark", view: "v1-dark", themeField: V1_DARK }), ["#0b0b0d", "#2c2c30", "#909097"]);
	// Another kind than the look's own: our table.
	assert.equal(L.fieldAdvice({ kind: "grad", side: "light", view: "v1-light" }).length, 3);
	assert.deepEqual(L.fieldAdvice({ kind: "solid", side: "dark", view: "v1-dark", themeAvg: "#2a2a2e" }), ["#2a2a2e"]);
});

test("field: the built string of the theme's colours is the theme's own, near enough", () => {
	const f = L.composeField("folds", "dark", ["#0b0b0d", "#2c2c30", "#909097"]);
	assert.match(f.field, /#0b0b0d 0 5deg,#2c2c30 8deg,#909097 10\.6deg,#1c1c1f 11deg,#0b0b0d 14deg\),#101012$/);
	assert.match(f.field, /rgba\(190,190,19\d,0\.5\)/);
	const s = L.composeField("spots", "dark", ["#7a4a3c", "#31458f", "#5a3a8c", "#1f6a60", "#17161f"]);
	assert.equal(s.field, V2_DARK);
	// Mean colour within a few steps of the theme's (#2b2740).
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(s.avg.slice(i, i + 2), 16));
	assert.ok(Math.abs(r - 0x2b) < 6 && Math.abs(g - 0x27) < 6 && Math.abs(b - 0x40) < 12, s.avg);
	assert.equal(L.composeField("solid", "light", ["#abcdef"]).field, "#abcdef");
	assert.equal(L.composeField("image", "dark", [], { url: 'app://x/a "b".png', avg: "#123456" }).field, 'url("app://x/a \\"b\\".png") center/cover no-repeat,#123456');
});

test("field: nothing is written until the person changes the background; dimming puts the class on", () => {
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		platform: { isDesktop: true, isMobile: false, isMacOS: false },
		minor: 1,
		stored: (id, s) => store[`${s}:${id}`],
		value: (id, s) => store[`${s}:${id}`] ?? ({ fieldKind: "folds", glassKind: "smoke", fieldDim: 0, fieldBlur: 0, fieldImageAvg: "#808080" }[id] ?? (id.startsWith("fieldC") ? "#111111" : false)),
		resource: (p) => (p === "a.png" ? "app://r/a.png" : null),
	};
	let paint = L.computePaint(base);
	assert.equal(paint.vars.dark["--lg-field"], undefined);
	assert.ok(!paint.classes.includes(L.FIELD_FX_CLASS));
	store["dark:fieldKind"] = "grad";
	paint = L.computePaint(base);
	assert.equal(paint.vars.dark["--lg-field"], "linear-gradient(160deg,#111111,#111111,#111111)");
	assert.equal(paint.vars.light["--lg-field"], undefined);
	store["dark:fieldKind"] = "image";
	assert.equal(L.computePaint(base).vars.dark["--lg-field"], undefined, "no picture yet: the theme's background stays");
	store["dark:fieldImage"] = "a.png";
	assert.match(L.computePaint(base).vars.dark["--lg-field"], /^url\("app:\/\/r\/a\.png"\)/);
	store["dark:fieldImage"] = "gone.png";
	assert.equal(L.computePaint(base).vars.dark["--lg-field"], undefined, "file gone: the theme's background");
	store["dark:fieldDim"] = 30;
	paint = L.computePaint(base);
	assert.ok(paint.classes.includes(L.FIELD_FX_CLASS));
	assert.equal(paint.vars.dark["--lg-field-dim"], "30%");
	// Older theme (contract 2.0): no dimming, no class.
	assert.ok(!L.computePaint({ ...base, minor: 0 }).classes.includes(L.FIELD_FX_CLASS));
	// A path must be a picture.
	const img = L.settingById("fieldImage");
	assert.equal(L.validValue(img, "notes/a.md"), undefined);
	assert.equal(L.validValue(img, "pics/Фон.JPG"), "pics/Фон.JPG");
});

// ── «Выделенный пункт» (step 3) ──
test("pick: untouched keeps the look's own classes; choices replace them; places off put their class", () => {
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		platform: { isDesktop: true, isMobile: false, isMacOS: false },
		minor: 2,
		stored: (id, s) => store[`${s}:${id}`],
		value: (id, s) => {
			const v = store[`${s}:${id}`];
			if (v !== undefined) return v;
			return { pickKind: "tile", hlKind: "flash", slide: true, hlColors: "rainbow", glassKind: "smoke", fieldDim: 0, fieldBlur: 0 }[id] ?? (id.startsWith("place-") ? true : false);
		},
	};
	let paint = L.computePaint(base);
	for (const c of ["lg-hl-flash", "lg-slide"]) assert.ok(paint.classes.includes(c), c);
	assert.ok(!paint.classes.includes("lg-sel-bar"));
	assert.ok(!paint.classes.some((c) => c.startsWith("lg-notile-")));
	store["dark:pickKind"] = "bar";
	store["dark:hlKind"] = "run";
	store["dark:slide"] = false;
	store["dark:place-menu"] = false;
	paint = L.computePaint(base);
	assert.ok(paint.classes.includes("lg-sel-bar"));
	assert.ok(paint.classes.includes("lg-hl-flash") && !paint.classes.includes("lg-hl-run"), "the bar has no running highlight");
	assert.ok(!paint.classes.includes("lg-slide"));
	assert.ok(paint.classes.includes("lg-notile-menu"));
	for (const c of paint.classes) assert.ok(paint.owned.includes(c), `${c} owned`);
	// Pressed in: the theme draws it from 2.3; an older theme keeps the tile.
	store["dark:pickKind"] = "well";
	assert.ok(!paint.classes.includes("lg-sel-well"));
	paint = L.computePaint({ ...base, minor: 3 });
	assert.ok(paint.classes.includes("lg-sel-well") && !paint.classes.includes("lg-sel-bar"), "pressed in on 2.3");
	paint = L.computePaint(base);
	assert.ok(!paint.classes.includes("lg-sel-well") && !paint.classes.includes("lg-sel-bar"), "2.2: the tile");
	assert.ok(paint.owned.includes("lg-sel-well"), "the pressed-in class is taken off on reset");
	store["dark:pickKind"] = "bar";
	// Theme older than 2.2: no places.
	assert.ok(!L.computePaint({ ...base, minor: 1 }).classes.includes("lg-notile-menu"));
});

test("pick: per cent rows write the theme's plain numbers; overshoot writes the curve; own highlight colours", () => {
	const a = L.settingById("hlA");
	assert.equal(L.cssValue(a, 80), "0.8");
	assert.equal(L.adviceOf(a, { side: "dark", view: "v1-dark", get: () => undefined, theme: () => ".8" }), 80);
	assert.equal(L.cssValue(L.settingById("travelOver"), 18), "cubic-bezier(.22,.8,.24,calc(1 + 0.18 * 2.9))");
	assert.equal(L.cssValue(L.settingById("flashT"), 1.15), "1.15s");
	const store = { "dark:hlColors": "two", "dark:hlC1": "#112233" };
	const p = { platform: { isDesktop: true, isMobile: false, isMacOS: false }, minor: 2, stored: (id, s) => store[`${s}:${id}`] };
	assert.deepEqual(L.highlightColors(p, "dark"), { "--lg-hl-c1": "#112233", "--lg-hl-c2": "#a66bff", "--lg-hl-c3": "#112233", "--lg-hl-c4": "#a66bff", "--lg-hl-c5": "#112233" });
	assert.deepEqual(L.highlightColors(p, "light"), {});
	store["dark:hlKind"] = "none";
	assert.deepEqual(L.highlightColors(p, "dark"), {}, "no highlight, no colours");
	store["dark:sepColor"] = "hl";
	assert.equal(L.highlightColors(p, "dark")["--lg-hl-c1"], "#112233", "the dividers take the highlight colours");
});

test("dividers: the switch and note lines replace the look's classes; own line colour only while chosen", () => {
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		platform: { isDesktop: true, isMobile: false, isMacOS: false },
		minor: 3,
		stored: (id, s) => store[`${s}:${id}`],
		value: (id, s) => {
			const v = store[`${s}:${id}`];
			if (v !== undefined) return v;
			return { divOn: true, sepColor: "text", noteLines: "props", pickKind: "tile", hlKind: "flash", slide: true, hlColors: "rainbow", glassKind: "smoke", fieldDim: 0, fieldBlur: 0 }[id] ?? (id.startsWith("place-") ? true : false);
		},
	};
	let paint = L.computePaint(base);
	assert.ok(paint.classes.includes("lg-dividers") && paint.classes.includes("lg-ns1") && !paint.classes.includes("lg-div-hl"));
	store["dark:divOn"] = false;
	store["dark:noteLines"] = "heads";
	store["dark:sepInk"] = "#ff0000";
	paint = L.computePaint(base);
	assert.ok(!paint.classes.includes("lg-dividers"), "off");
	assert.ok(paint.classes.includes("lg-ns2") && !paint.classes.includes("lg-ns1"), "note lines are their own");
	assert.equal(paint.vars.dark["--lg-sep-ink"], undefined, "own colour not chosen: not written");
	store["dark:sepColor"] = "own";
	assert.equal(L.computePaint(base).vars.dark["--lg-sep-ink"], "#ff0000");
	store["dark:sepColor"] = "hl";
	assert.ok(L.computePaint(base).classes.includes("lg-div-hl"));
	store["dark:noteLines"] = "none";
	paint = L.computePaint(base);
	assert.ok(!paint.classes.some((c) => c.startsWith("lg-ns")), "no lines");
	for (const c of ["lg-dividers", "lg-ns1", "lg-ns2", "lg-div-hl"]) assert.ok(paint.owned.includes(c), c);
});

test("settings tab title: section name squeezed and cut", () => {
	assert.equal(L.sectionName("  Lucent Glass\n Studio "), "Lucent Glass Studio");
	assert.equal(L.sectionName(""), "");
	assert.equal(L.sectionName(null), "");
	assert.equal(L.sectionName("x".repeat(70)).length, 60);
});

test("settings window clear: frameless wish added once to window.open features", () => {
	assert.equal(L.withFrameless("width=900,height=700"), "width=900,height=700,transparent=yes");
	assert.equal(L.withFrameless(undefined), "transparent=yes");
	// Plan v4, 3.1: a transparent=no of the features becomes yes (the window is made without a frame either way).
	assert.equal(L.withFrameless("a=1, transparent=no"), "a=1, transparent=yes");
});

test("settings window clear: see-through first fill, full screen", () => {
	assert.equal(L.withFrameless("width=9,backgroundColor=#101012,x=1"), "width=9,backgroundColor=#00000000,x=1,transparent=yes");
	const wa = { x: 0, y: 0, width: 1920, height: 1032 };
	assert.equal(L.snapAt(0, 500, wa), "left");
	assert.equal(L.snapAt(1919, 500, wa), "right");
	assert.equal(L.snapAt(900, 0, wa), "max");
	assert.equal(L.snapAt(900, 500, wa), null);
	assert.deepEqual(L.snapBounds("left", wa), { x: 0, y: 0, width: 960, height: 1032 });
	assert.deepEqual(L.snapBounds("right", { x: 1920, y: 0, width: 1281, height: 700 }), { x: 2560, y: 0, width: 641, height: 700 });
	assert.equal(L.fillsScreen(1920, 1032, 1920, 1032), true);
	assert.equal(L.fillsScreen(906, 704, 1920, 1032), false);
});

test("settings window: own drag strip and move", () => {
	assert.equal(L.inStrip(100, 30, 16, 16, 900), true);
	assert.equal(L.inStrip(100, 80, 16, 16, 900), false);
	assert.equal(L.inStrip(800, 30, 16, 16, 900), false);
	assert.deepEqual(L.dragTo(200, 100, 500, 400, 537.4, 389.6), [237, 90]);
});

test("settings window: sizes Windows draws exactly", () => {
	assert.equal(L.exactDip(907, 1.25), 908);
	assert.equal(L.exactDip(905, 1.25), 904);
	assert.equal(L.exactDip(904.4, 1.25), 904);
	assert.equal(L.exactDip(513, 1), 513);
	assert.equal(L.exactDip(301, 1.5), 302);
});

test("text: font advice by system (Inter and system only), theme numbers for dimmed text and steepness", () => {
	const font = L.settingById("font");
	const ctx = (apple) => ({ side: "dark", view: "v1-dark", get: () => undefined, theme: () => undefined, apple });
	assert.equal(L.adviceOf(font, ctx(false)), "inter", "Windows, Android, Linux: Inter");
	assert.equal(L.adviceOf(font, ctx(true)), "system", "Mac and iPhone: the system font");
	assert.equal(font.scope, "common", "one font for both sides");
	assert.deepEqual([...font.options], ["inter", "system"], "fonts of the theme's folder are out (0.4.0)");
	assert.equal(L.settingById("codeFont"), undefined, "no code font row (0.4.0)");
	const muted = L.settingById("muted");
	assert.equal(muted.max, 100, "the theme itself puts up to 96 %");
	assert.equal(L.adviceOf(muted, { ...ctx(false), theme: () => "94%" }), 94);
	assert.equal(L.cssValue(muted, 70), "70%");
	const k = L.settingById("inkK");
	assert.equal(L.adviceOf(k, { ...ctx(false), theme: () => "4" }), 4);
	assert.equal(L.cssValue(k, 6.5), "6.5");
	assert.ok(L.OWNED_CLASSES.includes("lg-ft-s") && !L.OWNED_CLASSES.includes("lg-ft-m"));
	assert.equal(L.settingById("inkMode"), undefined, "no setting for the colour of letters (owner 13.12 05:56)");
});

test("accent: the kept ready colour puts its class; Obsidian violet none; one class at a time", () => {
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		value: (id, s) => {
			const d = L.settingById(id);
			const v = store[id];
			return v === undefined ? L.adviceOf(d, { side: s, view: "v1-dark", get: () => undefined, theme: () => undefined }) : v;
		},
		stored: (id) => store[id],
		platform: { isDesktop: true, isMobile: false, isMacOS: false },
		minor: 3,
	};
	const ac = (c) => c.filter((x) => x.startsWith("lg-ac-"));
	assert.deepEqual(ac(L.computePaint(base).classes), ["lg-ac-a"], "nothing kept: the theme's blue");
	store.accent = "r";
	assert.deepEqual(ac(L.computePaint(base).classes), ["lg-ac-r"], "red kept: only red");
	store.accent = "obsidian";
	assert.deepEqual(ac(L.computePaint(base).classes), [], "Obsidian violet: no class");
	assert.ok(L.OWNED_CLASSES.includes("lg-ac-r"), "taken off when the plugin stops");
});

test("note: glass by default puts no class; plain puts lg-note-plain; each place off puts its own; older theme none of them", () => {
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		value: (id, s) => {
			const d = L.settingById(id);
			const v = store[id];
			return v === undefined ? L.adviceOf(d, { side: s, view: "v1-dark", get: () => undefined, theme: () => undefined }) : v;
		},
		stored: (id) => store[id],
		platform: { isDesktop: true, isMobile: false, isMacOS: false },
		minor: 4,
	};
	const np = (c) => c.filter((x) => x === "lg-note-plain" || x.startsWith("lg-np-")).sort();
	assert.deepEqual(np(L.computePaint(base).classes), [], "all glass: nothing");
	store.noteCode = false;
	assert.deepEqual(np(L.computePaint(base).classes), ["lg-np-code"], "only code as in Obsidian");
	assert.deepEqual(np(L.computePaint({ ...base, minor: 3 }).classes), [], "theme 2.3 has no lg-np-*: the rows are not live");
	store.noteLook = "plain";
	assert.ok(L.computePaint(base).classes.includes("lg-note-plain"));
	assert.equal(L.settingById("noteCallouts").showIf((id) => store[id] ?? (id === "noteLook" ? "glass" : true)), false, "plain hides the places");
	store.noteTint = 25;
	store.noteLook = "glass";
	assert.equal(L.computePaint(base).vars.dark["--lg-co-tint"], "25%");
	assert.equal(L.cssValue(L.settingById("noteRadius"), 10), "10px");
	assert.equal(L.adviceOf(L.settingById("noteCodeDepth"), { side: "light", view: "v1-light", get: () => undefined, theme: () => "7%" }), 7);
	assert.ok(["lg-np-co", "lg-np-code", "lg-np-tb", "lg-note-plain"].every((c) => L.OWNED_CLASSES.includes(c)), "taken off when the plugin stops");
});

test("win: computer only; colour off puts lg-win-plain, motion off lg-win-still; own «закрыть» also gives its Oklab to the theme", () => {
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		value: (id, s) => {
			const d = L.settingById(id);
			const v = store[id];
			return v === undefined ? L.adviceOf(d, { side: s, view: "v1-dark", get: () => undefined, theme: () => undefined }) : v;
		},
		stored: (id) => store[id],
		platform: { isDesktop: true, isMobile: false, isMacOS: false },
		minor: 4,
	};
	const w = (c) => c.filter((x) => x.startsWith("lg-win-") || x === "lg-pill-color").sort();
	assert.deepEqual(w(L.computePaint(base).classes), [], "all as advised: no class");
	store.winColor = false;
	store.winMotion = false;
	store.pillColor = true;
	assert.deepEqual(w(L.computePaint(base).classes), ["lg-pill-color", "lg-win-plain", "lg-win-still"]);
	assert.deepEqual(w(L.computePaint({ ...base, platform: { isDesktop: false, isMobile: true, isMacOS: false } }).classes), [], "phone: none of it");
	assert.deepEqual(L.oklabOf("#ff3b4e"), [0.6577, 0.213, 0.0844], "the theme's own numbers for the dark red");
	assert.deepEqual(L.oklabOf("#ff1f3d"), [0.6394, 0.227, 0.0958], "and for the light red");
	store.winClose = "#00a0ff";
	const v = L.computePaint(base).vars.dark;
	assert.equal(v["--lg-win-close"], "#00a0ff");
	assert.deepEqual([v["--lg-x-l"], v["--lg-x-a"], v["--lg-x-b"]], L.oklabOf("#00a0ff").map(String));
	assert.equal(L.settingById("winMin").device, "notMac", "on a Mac the window buttons are the system's");
	assert.equal(L.settingById("winMin").showIf((id) => store[id]), false, "colour off: only «закрыть» is left");
	assert.ok(["lg-win-plain", "lg-win-still", "lg-pill-color"].every((c) => L.OWNED_CLASSES.includes(c)));
});

test("switches and vibration: calm puts lg-sw-calm; vibration is phone only, kept on the device, read by the part", () => {
	const sw = L.settingById("swMotion");
	assert.equal(sw.classes.calm, "lg-sw-calm");
	assert.equal(sw.advice, "spring");
	assert.ok(L.OWNED_CLASSES.includes("lg-sw-calm"));
	for (const id of ["hapOn", "hapStrength", "hapButtons", "hapDanger", "hapSliders"]) {
		const d = L.settingById(id);
		assert.equal(d.device, "mobile", id);
		assert.equal(d.scope, "local", `${id}: a phone's own thing`);
	}
	assert.equal(L.settingById("hapStrength").advice, "strong", "owner 09.12 12:03");
	assert.equal(L.settingById("hapDanger").showIf(() => false), false, "general switch off: the rest hidden");
	const vals = { hapOn: true, hapStrength: "light", hapButtons: false, hapDanger: true, hapSliders: true };
	const h = L.hapticsFrom((id) => vals[id]);
	assert.deepEqual([h.on, h.strength, h.buttons, h.danger, h.sliders, h.minGap, h.dangerGap], [true, "light", false, true, true, 35, 160]);
	assert.equal(L.hapticsFrom(() => undefined).strength, "strong", "nothing stored: the defaults");
	assert.equal(L.hapticsFrom((id) => (id === "hapStrength" ? "loud" : undefined)).strength, "strong", "odd value: the default");
});

test("ready sets: six per layout, valid values, only of their groups, and «Своё» after a change", () => {
	for (const lay of ["v1", "v2"]) assert.equal(L.presetsOf(lay).length, 6, `six sets in ${lay}`);
	assert.equal(L.presetAdvice("v1").id, "folds");
	assert.equal(L.presetAdvice("v2").id, "milky");
	for (const p of L.SETS) {
		assert.ok(L.viewById(p.view), `${p.id}: a look`);
		assert.ok(L.settingById("accent").options.includes(p.accent), `${p.id}: a ready accent`);
		for (const [id, v] of Object.entries(p.values)) {
			const def = L.settingById(id);
			assert.ok(def && L.PRESET_IDS.includes(id), `${p.id}: ${id} belongs to the set's groups`);
			assert.deepEqual(L.validValue(def, v), v, `${p.id}: ${id} fits its setting`);
		}
		// The bar has only «без бликов» and «вспышка».
		const bar = (p.values.pickKind ?? (p.view.startsWith("v2") ? "bar" : "tile")) === "bar";
		if (bar && p.values.hlKind) assert.ok(["none", "flash"].includes(p.values.hlKind), `${p.id}: the bar's highlight`);
		const stored = (id) => p.values[id];
		assert.equal(L.matchPreset(p.view, stored, p.accent)?.id, p.id, `${p.id} is found again`);
	}
	const caps = L.presetById("capsules");
	const moved = (id) => (id === "gap" ? 13 : caps.values[id]);
	assert.equal(L.matchPreset(caps.view, moved, caps.accent), null, "one moved number is «Своё»");
	assert.equal(L.matchPreset("v1-dark", () => undefined, "r"), null, "another accent is «Своё»");
	assert.equal(L.matchPreset("v1-dark", () => undefined, "a")?.id, "folds", "nothing kept is the default set");
	assert.equal(L.matchPreset("v2-light", () => undefined, "a")?.id, "milkyLight");
});

test("Store: data.json read again only when it is not our own write and nothing of ours waits", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 10);
	await s.load();
	s.setView("light", "v1-light");
	await s.flush();
	// Obsidian calls back after our own write while the next change waits: nothing is read, the change stays.
	s.setView("light", "v1-white");
	assert.equal(await s.loadExternal(), false, "a change of ours waits");
	assert.equal(s.view("light"), "v1-white");
	await s.flush();
	assert.equal(await s.loadExternal(), false, "the file is our own write");
	assert.equal(s.view("light"), "v1-white");
	// Another device wrote the file (Sync): taken.
	h.file = { ...JSON.parse(JSON.stringify(h.file)), light: { view: "v2-light", values: {} } };
	assert.equal(await s.loadExternal(), true, "a file from elsewhere is taken");
	assert.equal(s.view("light"), "v2-light");
	// A broken file from elsewhere: kept as we have it.
	h.file = "THROW";
	assert.equal(await s.loadExternal(), false);
	assert.equal(s.view("light"), "v2-light");
	s.stop();
});

test("Store: a file from another device is taken, and this device's unwritten changes go on top (Codex 14.12, п. 6)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.set("lessMotion", "dark", true);
	s.setView("light", "v1-light");
	await s.flush();
	// Here: a change that is not written yet.
	s.setView("light", "v1-white");
	s.reset("lessMotion", "dark");
	// Meanwhile another device wrote its own changes.
	const other = JSON.parse(JSON.stringify(h.file));
	other.dark.view = "v2-dark";
	other.common.showHints = false;
	other.dark.values.lessMotion = true;
	h.file = other;
	assert.equal(await s.loadExternal(), true);
	assert.equal(s.view("dark"), "v2-dark", "theirs is taken");
	assert.equal(s.stored("showHints", "dark"), false, "theirs is taken");
	assert.equal(s.view("light"), "v1-white", "ours stays on top");
	assert.equal(s.stored("lessMotion", "dark"), undefined, "our «back to advice» stays too");
	await s.flush();
	assert.equal(h.file.dark.view, "v2-dark");
	assert.equal(h.file.light.view, "v1-white");
	// Pure merge: a whole loaded file keeps ours.
	const mine = { schema: 1, common: { a: 1 }, dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} } };
	assert.deepEqual(L.mergeTouched({ ...mine, common: { b: 2 } }, mine, new Set(["*"])), mine);
});

test("Store: a change of data.json during our write is read again when the write is done", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 0);
	await s.load();
	let again = 0;
	s.onMissed = () => again++;
	s.setView("light", "v1-light");
	const w = s.flush();
	assert.equal(await s.loadExternal(), false, "not read during the write");
	await w;
	assert.equal(again, 1, "asked to read again after it");
});

test("Store: the echo of an older write of ours is not taken for a change from outside (stand 14.12, sets reverted)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v2-dark");
	await s.flush();
	const first = JSON.parse(JSON.stringify(h.file));
	s.set("lessMotion", "dark", true);
	await s.flush();
	// Obsidian reports the first write back after the second one was made (the file is still the second one).
	h.quiet(first);
	assert.equal(await s.loadExternal(), false);
	assert.equal(s.stored("lessMotion", "dark"), true, "the second change stays");
});

test("Store: a file that keeps changing under the write is never written over; the change waits (Codex 15.12 повторно, п. 6; plan v4, 2.1)", async () => {
	const h = fakeHost({ schema: 1, common: {}, dark: { view: "v1-dark" }, light: { view: "v1-light" } });
	const s = new L.Store(h, 100000);
	await s.load();
	// Sync writes the file every time right before our write.
	let n = 0;
	const over = h.writeOver;
	h.writeOver = async (base, t) => {
		const f = JSON.parse(h.text);
		f.common.showHints = n++ % 2 === 0;
		h.file = f;
		return over(base, t);
	};
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.writes.length, 0, "no write over a text that was not read");
	assert.equal(s.unsaved, true, "the change waits");
	s.stop();
});

test("Store: the file cannot be read while the plugin runs: the line shows, and the change is written when it reads again (DeepSeek 15.12 повторно, п. 9)", async () => {
	const h = fakeHost({ schema: 1, common: {}, dark: { view: "v1-dark" }, light: { view: "v1-light" } });
	const s = new L.Store(h, 100000);
	await s.load();
	let shown = 0;
	s.onStatus = () => shown++;
	s.onMissed = () => {};
	h.file = "FAIL";
	assert.equal(await s.loadExternal(), false);
	assert.equal(s.status, "ok", "one failed read is not shown yet");
	assert.equal(await s.loadExternal(), false);
	assert.equal(s.status, "unreadable", "the second one is");
	assert.equal(shown, 1);
	s.set("lessMotion", "dark", true);
	// Круг 2, П5: the first change not saved shows its line at once (one call).
	assert.equal(shown, 2, "the line «not saved» comes");
	await s.flush();
	assert.equal(h.writes.length, 0, "nothing is written while the file cannot be read");
	h.quiet({ schema: 1, common: {}, dark: { view: "v1-dark" }, light: { view: "v1-light" } });
	await s.loadExternal();
	assert.equal(s.status, "ok");
	assert.equal(shown, 3, "the line goes away");
	await s.flush();
	assert.equal(h.writes.length, 1, "the change that waited is written");
	assert.equal(h.writes[0].common.lessMotion, true);
	s.stop();
});

const OKFILE = () => ({ schema: 1, common: {}, dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} } });
const tick = () => new Promise((r) => setImmediate(r));

test("Store: a newer file stays newer after it could not be read for a while: nothing is written over it (Codex 0.9.1, п. 1)", async () => {
	const newer = { schema: 99, common: {}, dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} } };
	const h = fakeHost(newer);
	const s = new L.Store(h, 100000);
	await s.load();
	assert.equal(s.status, "newer");
	s.onMissed = () => {};
	h.file = "FAIL";
	await s.loadExternal();
	await s.loadExternal();
	assert.equal(s.status, "unreadable");
	s.set("lessMotion", "dark", true);
	h.quiet(newer);
	await s.loadExternal();
	assert.equal(s.status, "newer", "the file reads again and is what it was: newer");
	await s.flush();
	assert.equal(h.writes.length, 0, "never written over");
	s.stop();
});

test("Store: a file loaded here goes over a file Sync changed after the copy: that file is copied too (Codex 0.9.1, п. 3)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	const mine = OKFILE();
	mine.app = "lucent-glass-studio";
	mine.common = { lessMotion: true };
	assert.equal(await s.importJson(JSON.stringify(mine)), "ok");
	assert.equal(h.beforeLoad, 1);
	// Sync brings another device's file before the load is written.
	const theirs = OKFILE();
	theirs.dark.view = "v2-dark";
	h.file = theirs;
	assert.equal(await s.loadExternal(), false, "not taken while the whole loaded file waits");
	await s.flush();
	assert.equal(h.beforeLoad, 2, "the other device's file was copied before it was written over");
	assert.equal(h.writes.length, 1);
	assert.equal(h.writes[0].common.lessMotion, true);
	s.stop();
});

test("Store: one failed read during a write, then the file reads again: the change is written by itself (Codex 0.9.1, п. 4)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 5);
	await s.load();
	s.onMissed = () => {};
	s.set("lessMotion", "dark", true);
	h.quiet("FAIL");
	await s.flush();
	assert.equal(h.writes.length, 0);
	assert.equal(s.status, "ok", "one failure is not shown");
	h.quiet(OKFILE());
	// The read again (the store's own timer calls it in 1,5 s): the waiting change is queued, no flush by hand.
	await s.loadExternal();
	await new Promise((r) => setTimeout(r, 60));
	assert.equal(h.writes.length, 1, "written by the store's own timer");
	assert.equal(h.writes[0].common.lessMotion, true);
	s.stop();
});

test("Store: a file that stays unreadable is read again less and less often (Codex 0.9.1, п. 12)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		let calls = 0;
		s.onMissed = () => {
			calls++;
			void s.loadExternal();
		};
		h.file = "FAIL";
		await s.loadExternal();
		mock.timers.tick(1500);
		await tick();
		assert.equal(calls, 1, "first again in 1,5 s");
		mock.timers.tick(1500);
		await tick();
		assert.equal(calls, 1, "the next one waits longer");
		mock.timers.tick(1500);
		await tick();
		assert.equal(calls, 2, "in 3 s");
		h.file = OKFILE();
		mock.timers.tick(6000);
		await tick();
		assert.equal(calls, 3);
		assert.equal(s.status, "ok", "read well: back to ok");
	} finally {
		s.stop();
		mock.timers.reset();
	}
});

test("Store: a saved file with a damaged value of a known setting is refused whole (DeepSeek 0.9.1, п. 10)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	const bad = OKFILE();
	bad.app = "lucent-glass-studio";
	bad.common = { lessMotion: "maybe" };
	assert.equal(await s.importJson(JSON.stringify(bad)), "bad");
	s.stop();
});

test("Store: Sync brings a file while the copy for a load is made: that file is copied, not lost (Codex 0.9.1 повторно, п. 1)", async () => {
	const h = fakeHost(OKFILE());
	const theirs = OKFILE();
	theirs.dark.view = "v2-dark";
	const keep = h.keep;
	h.keep = async (p, t) => {
		const name = await keep(p, t);
		if (h.beforeLoad === 1) h.file = theirs;
		return name;
	};
	h.backupBeforeLoad = async () => {
		h.beforeLoad++;
		if (h.beforeLoad === 1) h.file = theirs;
	};
	const s = new L.Store(h, 100000);
	await s.load();
	const mine = OKFILE();
	mine.app = "lucent-glass-studio";
	mine.common = { lessMotion: true };
	assert.equal(await s.importJson(JSON.stringify(mine)), "ok");
	assert.equal(h.beforeLoad, 2, "the file changed while it was copied: copied again");
	await s.flush();
	assert.equal(h.beforeLoad, 2, "the copied file is the one written over: no third copy");
	assert.equal(h.writes.length, 1);
	s.stop();
});

test("Store: a broken file found by a write is not written over when it merely reads again (Codex 0.9.1 повторно, п. 9)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	h.file = [1, 2];
	await s.flush();
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(h.backups, 1);
	await s.loadExternal();
	await s.flush();
	assert.equal(h.writes.length, 0, "no write without the button");
	s.stop();
});

test("Store: a load waiting while the file was newer goes on once the file is one this plugin can write (Codex 0.9.1 повторно, п. 8)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	const mine = OKFILE();
	mine.app = "lucent-glass-studio";
	mine.common = { lessMotion: true };
	assert.equal(await s.importJson(JSON.stringify(mine)), "ok");
	h.file = { schema: 99, common: {}, dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} } };
	await s.flush();
	assert.equal(s.status, "newer");
	assert.equal(h.writes.length, 0);
	const theirs = OKFILE();
	theirs.dark.view = "v2-dark";
	h.file = theirs;
	await s.loadExternal();
	assert.equal(s.status, "ok");
	await s.flush();
	assert.equal(h.writes.length, 1, "the load is written");
	assert.equal(h.writes[0].common.lessMotion, true);
	assert.equal(h.beforeLoad, 2, "over a copy of the file it replaces");
	s.stop();
});

test("Store: a saved file with a number far outside its range is refused (Codex 0.9.1 повторно, п. 14)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	const bad = OKFILE();
	bad.app = "lucent-glass-studio";
	bad.dark.values = { glass: 999999 };
	assert.equal(await s.importJson(JSON.stringify(bad)), "bad");
	const fine = OKFILE();
	fine.app = "lucent-glass-studio";
	fine.dark.values = { glass: 40 };
	assert.equal(await s.importJson(JSON.stringify(fine)), "ok");
	await s.flush();
	s.stop();
});

test("Store: a change made while the file was newer is not wiped when a file this plugin can write comes (DeepSeek 0.9.1 повторно, п. 1)", async () => {
	const h = fakeHost({ schema: 99, common: {}, dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} } });
	const s = new L.Store(h, 100000);
	await s.load();
	assert.equal(s.status, "newer");
	s.set("lessMotion", "dark", true);
	const theirs = OKFILE();
	theirs.dark.view = "v2-dark";
	h.file = theirs;
	assert.equal(await s.loadExternal(), true);
	assert.equal(s.stored("lessMotion", "dark"), true, "the change made here stays on top");
	assert.equal(s.shared.dark.view, "v2-dark", "the other device's file is taken under it");
	await s.flush();
	assert.equal(h.writes.length, 1);
	assert.equal(h.writes[0].common.lessMotion, true);
	s.stop();
});

test("Store: a file from outside, then the older one again: the older one is taken (Codex 0.4.0, п. 3)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v1-dark");
	await s.flush();
	const a = JSON.parse(JSON.stringify(h.file));
	const b = JSON.parse(JSON.stringify(a));
	b.dark.view = "v2-dark";
	h.file = b;
	assert.equal(await s.loadExternal(), true);
	assert.equal(s.view("dark"), "v2-dark");
	h.file = JSON.parse(JSON.stringify(a));
	assert.equal(await s.loadExternal(), true);
	assert.equal(s.view("dark"), "v1-dark");
});

test("Store: a write finds a newer file and keeps it, only our change goes on top (Codex 0.4.0, п. 2)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v1-dark");
	await s.flush();
	let taken = 0;
	s.onTaken = () => taken++;
	const other = JSON.parse(JSON.stringify(h.file));
	other.common.showHints = false;
	h.file = other; // came by Sync, Obsidian has not told the plugin yet
	s.setView("light", "v1-white");
	await s.flush();
	assert.equal(h.file.common.showHints, false, "theirs kept in the file");
	assert.equal(h.file.light.view, "v1-white", "ours on top");
	assert.equal(s.stored("showHints", "dark"), false, "and in memory");
	assert.equal(taken, 1);
});

test("Store: a write that starts and ends while the file is read makes it read again (Codex 0.4.0, п. 1)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v1-dark");
	await s.flush();
	const old = JSON.parse(JSON.stringify(h.file));
	old.common.showHints = false;
	let n = 0;
	const read = h.read;
	const load = h.loadData;
	const stale = async (give) => {
		n++;
		if (n === 1) {
			// While this read waits, the person changes something and it is written.
			s.setView("dark", "v2-dark");
			await s.flush();
			return give();
		}
		return null;
	};
	h.read = async () => (await stale(() => JSON.stringify(old, null, 2))) ?? read();
	h.loadData = async () => (await stale(() => JSON.parse(JSON.stringify(old)))) ?? load();
	await s.loadExternal();
	h.read = read;
	h.loadData = load;
	assert.equal(s.view("dark"), "v2-dark", "the stale read did not put the old look back");
});

test("Store: two writes in a row keep what the first one took in from a newer file (Codex 0.4.0, second look, п. 1)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v1-dark");
	await s.flush();
	const other = JSON.parse(JSON.stringify(h.file));
	other.common.showHints = false;
	h.file = other;
	s.setView("light", "v1-white");
	const w1 = s.flush();
	s.set("lessMotion", "dark", true);
	const w2 = s.flush();
	await Promise.all([w1, w2]);
	assert.equal(h.file.common.showHints, false, "theirs stays in the file");
	assert.equal(h.file.light.view, "v1-white");
	assert.equal(h.file.common.lessMotion, true, "the second change is written");
	assert.equal(s.stored("lessMotion", "dark"), true, "and stays in memory");
});

test("Store: a write never goes over a file of a newer version that came meanwhile (Codex 0.4.0, second look, п. 2)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v1-dark");
	await s.flush();
	const newer = { ...JSON.parse(JSON.stringify(h.file)), schema: 99 };
	h.file = newer;
	const before = h.writes.length;
	s.setView("dark", "v2-dark");
	await s.flush();
	assert.equal(h.writes.length, before, "nothing written");
	assert.equal(h.file.schema, 99);
	assert.equal(s.unsaved, true, "the change is kept as not saved");
});

test("Store: of two reads from outside only the newer one counts (Codex 0.4.0, second look, п. 3)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v1-dark");
	await s.flush();
	const base = JSON.parse(JSON.stringify(h.file));
	const older = JSON.parse(JSON.stringify(base));
	older.dark.view = "v2-dark";
	const newer = JSON.parse(JSON.stringify(base));
	newer.dark.view = "v1-dark";
	newer.common.showHints = false;
	let release;
	const gate = new Promise((r) => (release = r));
	const read = h.read;
	const load = h.loadData;
	let n = 0;
	const pick = async () => {
		n++;
		if (n === 1) {
			await gate;
			return older;
		}
		return newer;
	};
	h.read = async () => JSON.stringify(await pick(), null, 2);
	h.loadData = pick;
	const first = s.loadExternal();
	const second = s.loadExternal();
	assert.equal(await second, true);
	release();
	assert.equal(await first, false, "the older read is dropped");
	h.read = read;
	h.loadData = load;
	assert.equal(s.view("dark"), "v1-dark");
	assert.equal(s.stored("showHints", "dark"), false);
});

test("Store: a broken file that Sync replaced with a good one is not written over (Codex 0.4.0, third look, п. 1)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	assert.equal(s.status, "checking");
	const good = { schema: 1, common: { showHints: false }, dark: { view: "v2-dark", values: {} }, light: { view: "v1-light", values: {} } };
	h.file = good;
	s.setView("light", "v1-white");
	await wait(40);
	await s.flush();
	assert.equal(h.file.common.showHints, false, "the good file's settings are kept");
	assert.equal(h.file.dark.view, "v2-dark");
	assert.equal(h.file.light.view, "v1-white", "our change on top");
	// Broken again later: nothing is written over it, and it gets its own copy.
	const copies = h.backups;
	h.file = "THROW";
	s.setView("light", "v1-light");
	await s.flush();
	await wait(150);
	assert.equal(h.file, "THROW", "not written over");
	assert.equal(h.backups, copies + 1, "a new copy was made");
	s.stop();
});

test("window bounds: Windows' rounding is taken off once, a big miss is left alone", () => {
	const want = { x: 318, y: 106, width: 907, height: 707 };
	assert.deepEqual(L.corrected(want, want, { x: 318, y: 106, width: 909, height: 709 }), { x: 318, y: 106, width: 905, height: 705 });
	assert.deepEqual(L.corrected(want, want, { x: 320, y: 108, width: 908, height: 708 }), { x: 316, y: 104, width: 906, height: 706 });
	assert.equal(L.corrected(want, want, want), null, "already there");
	assert.equal(L.corrected(want, want, { ...want, width: 1200 }), null, "a resize of one's own");
});

test("place marks (step 4): every row that changes the look of a part with a sample marks its place", () => {
	const visual = new Set(["field", "glass", "pick", "sep", "text", "note", "win"]);
	const missing = L.SETTINGS.filter((d) => visual.has(d.group) && !d.own && !L.MARKS[d.id] && !L.NO_MARK.includes(d.id)).map((d) => d.id);
	assert.deepEqual(missing, []);
	for (const [id, m] of Object.entries(L.MARKS)) {
		assert.ok(m.at.length > 0, id);
		for (const loc of Object.values(L.ALL_LOCALES)) assert.ok(typeof loc[m.label] === "string" && loc[m.label].length > 0, `${id}: ${m.label}`);
	}
});

test("place marks: the gap between two sheets, a box held in the sample", () => {
	const a = { x: 14, y: 14, w: 100, h: 140, r: 12 };
	const b = { x: 122, y: 14, w: 300, h: 140, r: 12 };
	assert.deepEqual(L.gapBetween(a, b), { x: 114, y: 14, w: 8, h: 140, r: 0 });
	assert.deepEqual(L.gapBetween(b, a), { x: 114, y: 14, w: 8, h: 140, r: 0 }, "order does not matter");
	assert.equal(L.gapBetween(a, { ...b, x: 114 }), null, "sheets touch: no gap");
	assert.deepEqual(L.clampBox({ x: -20, y: -20, w: 600, h: 300, r: 0 }, 520, 176), { x: 0, y: 0, w: 520, h: 176, r: 0 });
});

test("own picture (step 5): the size is the person's choice, the picture itself is shown as it is", () => {
	const img = (size) => L.composeField("image", "dark", [], { url: "app://x/a.png", avg: "#123456", size }).field;
	assert.equal(img(undefined), 'url("app://x/a.png") center/cover no-repeat,#123456', "as before step 5");
	assert.equal(img("contain"), 'url("app://x/a.png") center/contain no-repeat,#123456');
	assert.equal(img("stretch"), 'url("app://x/a.png") center/100% 100% no-repeat,#123456');
	assert.equal(img("center"), 'url("app://x/a.png") center/auto no-repeat,#123456');
	assert.equal(img("tile"), 'url("app://x/a.png") 0 0/auto repeat,#123456');
	assert.equal(img("odd"), img("cover"), "an unknown size is «fill»");
	const veil = L.SETTINGS.find((d) => d.id === "fieldVeil");
	assert.equal(veil.contract, 8, "the white veil needs theme lg-339");
	assert.ok(L.OWNED_CLASSES.includes("lg-veil-white"));
});

test("readability (step 5, variant 3): a bright half of the picture under white letters is caught, and dimming cures it", () => {
	// The theme's letters: white over dark, black over light.
	assert.ok(L.wcag(L.inkOver([20, 20, 24], 4), [255, 255, 255]) < 1.05);
	assert.ok(L.wcag(L.inkOver([240, 240, 240], 4), [0, 0, 0]) < 1.05);
	// Half dark blue, half near white: the mean is mid-dark, the letters white, the bright half reads badly.
	const cells = [...Array(512).fill("#18203a"), ...Array(512).fill("#fff4dc")];
	const r = { cells, avg: "#8b8a8b", tint: "#26272b", glass: 30, k: 4, link: "#4dc3ff", dim: 0, veil: "black" };
	const x = L.readability(r);
	assert.ok(x.lightInk);
	assert.ok(L.isPoor(x), `poor: ${x.text.toFixed(2)} / ${x.link.toFixed(2)}`);
	const need = L.neededVeil(r, ["black", "white"]);
	assert.ok(need.reached);
	const after = L.readability({ ...r, veil: need.veil, dim: need.dim });
	assert.ok(after.text >= L.TARGET_TEXT && after.link >= L.TARGET_LINK);
	assert.ok(!L.isPoor(after));
	// One step less does not reach it: the least dimming is given.
	if (need.dim > 0 && need.veil === "black") {
		const less = L.readability({ ...r, dim: need.dim - 1 });
		assert.ok(less.text < L.TARGET_TEXT || less.link < L.TARGET_LINK);
	}
	// An even picture reads well: no line.
	assert.ok(!L.isPoor(L.readability({ ...r, cells: Array(64).fill("#1a1a20"), avg: "#1a1a20" })));
	// A speck (under 5 % of the picture) does not count.
	const speck = [...Array(1000).fill("#1a1a20"), ...Array(24).fill("#ffffff")];
	assert.ok(!L.isPoor(L.readability({ ...r, cells: speck, avg: "#1f1f25" })));
	assert.equal(L.readability({ ...r, cells: [] }), null);
});

test("marks: list windows by placeholder, our classes told apart", () => {
	assert.equal(L.promptKind("Select a command...", true), "cmd");
	assert.equal(L.promptKind("Выберите команду...", true), "cmd");
	assert.equal(L.promptKind("Find or create a note...", true), "file");
	assert.equal(L.promptKind("Type a folder", false), "folder");
	assert.equal(L.promptKind("Change vault...", false), "vault");
	assert.equal(L.promptKind("Jump to group", false), "group");
	assert.equal(L.promptKind("Type name of a template...", false), "tpl");
	assert.equal(L.promptKind(null, false), "noph");
	assert.equal(L.promptKind(null, true), "");
	assert.equal(L.promptKind("Something else", false), "");
	assert.equal(L.withoutMarks("modal lg-m-nav-modal mod-x"), "modal mod-x");
	assert.equal(L.withoutMarks("lg-m-a lg-m-b"), "");
	assert.equal(L.withoutMarks(null), "");
});

test("strong: the theme's last !important live in the plugin, eight of them", () => {
	assert.equal((L.STRONG_CSS.match(/!important/g) || []).length, 8);
	assert.ok(L.STRONG_CSS.includes("contain:none!important"));
	assert.ok(L.STRONG_CSS.includes(".lg-less-motion *::after"));
});

// ---- 1.0 (Codex and DeepSeek 15.12) ----

test("import: only a whole saved file; nothing changes when it cannot be written; a copy first (Codex 15.12, п. 2, 5)", async () => {
	const a = new L.Store(fakeHost(null), 0);
	await a.load();
	a.set("lessMotion", "dark", true);
	const whole = a.exportJson();
	const h = fakeHost(null);
	const b = new L.Store(h, 0);
	await b.load();
	b.setView("dark", "v2-dark");
	await b.flush();
	assert.equal(await b.importJson(JSON.stringify({ app: "lucent-glass-studio", schema: 1 })), "bad", "parts missing: refused");
	assert.equal(await b.importJson(JSON.stringify({ app: "lucent-glass-studio", schema: 1, common: [], dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} } })), "bad", "a part of the wrong kind");
	assert.equal(await b.importJson(JSON.stringify({ app: "lucent-glass-studio", schema: 1, common: {}, dark: { view: "v1-dark" }, light: { view: "v1-light", values: {} } })), "bad", "values missing");
	assert.equal(b.view("dark"), "v2-dark", "nothing changed by the refused files");
	assert.equal(h.beforeLoad, 0);
	assert.equal(await b.importJson(whole), "ok");
	assert.equal(h.beforeLoad, 1, "a copy of the settings as they were is made first");
	// A newer file on this device: a load changes nothing, not even in memory.
	const hn = fakeHost({ schema: 5, common: {}, dark: { view: "v2-dark" }, light: { view: "v2-light" } });
	const n = new L.Store(hn, 0);
	await n.load();
	assert.equal(await n.importJson(whole), "locked");
	assert.equal(n.view("dark"), "v2-dark");
	assert.equal(n.stored("lessMotion", "dark"), undefined);
	// The copy cannot be made: nothing changes.
	const hc = fakeHost(null);
	const c = new L.Store(hc, 0);
	await c.load();
	c.setView("dark", "v2-dark");
	await c.flush();
	hc.backupBeforeLoad = async () => {
		throw new Error("no room");
	};
	hc.keep = async () => {
		throw new Error("no room");
	};
	assert.equal(await c.importJson(whole), "nocopy");
	assert.equal(c.view("dark"), "v2-dark");
});

test("export keeps settings of newer versions (DeepSeek 15.12, п. 15)", async () => {
	const h = fakeHost({ schema: 1, common: { futureThing: 7 }, dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} }, later: { a: 1 } });
	const s = new L.Store(h, 0);
	await s.load();
	const out = JSON.parse(s.exportJson());
	assert.equal(out.app, "lucent-glass-studio");
	assert.equal(out.common.futureThing, 7);
	assert.deepEqual(out.later, { a: 1 });
});

test("Store: a file that cannot be read is never written over (Codex 15.12, п. 3)", async () => {
	const h = fakeHost("FAIL");
	const s = new L.Store(h, 0);
	await s.load();
	assert.equal(s.status, "unreadable");
	assert.equal(h.backups, 0, "not a broken file: no copy");
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.writes.length, 0, "nothing written over a file that could not be read");
	s.stop();
	// A file that cannot be read at the time of a write: the change waits.
	const hw = fakeHost(null);
	const w = new L.Store(hw, 0);
	await w.load();
	hw.file = "FAIL";
	w.set("lessMotion", "dark", true);
	await w.flush();
	assert.equal(hw.writes.length, 0);
	assert.equal(w.unsaved, true);
	w.stop();
});

test("Store: a file changed between the read and the write is read again before writing (Codex and DeepSeek 15.12, п. 1)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v1-dark");
	await s.flush();
	let n = 0;
	const after = () => {
		n++;
		if (n === 1) {
			// Right after this read another device writes the file.
			const other = JSON.parse(h.text);
			other.common.showHints = false;
			h.file = other;
		}
	};
	const read = h.read;
	const load = h.loadData;
	h.read = async () => {
		const got = await read();
		after();
		return got;
	};
	h.loadData = async () => {
		const got = await load();
		after();
		return got;
	};
	s.setView("light", "v1-white");
	await s.flush();
	h.read = read;
	h.loadData = load;
	assert.ok(n >= 2, "read again");
	assert.equal(h.file.common.showHints, false, "the other device's change is kept");
	assert.equal(h.file.light.view, "v1-white", "ours on top");
});

test("only Obsidian's own window.open is made see-through (Codex and DeepSeek 15.12, п. 9)", () => {
	assert.equal(L.isObsidianOpen("about:blank", "token=abc,width=900,height=700,x=-450,y=-350,background=#101012"), true);
	assert.equal(L.isObsidianOpen("about:blank", "token=abc,background=#101012"), true);
	assert.equal(L.isObsidianOpen("https://example.com", "token=abc"), false, "a link");
	assert.equal(L.isObsidianOpen("about:blank", "width=400,height=300"), false, "another plugin's window");
	assert.equal(L.isObsidianOpen("about:blank", undefined), false);
});

test("import: a file with a look this version does not know is refused (Codex 15.12 повторно, п. 8)", async () => {
	const h = fakeHost();
	const s = new L.Store(h);
	await s.load();
	const bad = JSON.stringify({ app: "lucent-glass-studio", schema: 1, common: {}, dark: { view: "wrong", values: {} }, light: { view: "wrong", values: {} } });
	assert.equal(await s.importJson(bad), "bad");
});

// ---- 0.9.1, случай 2: испорченный data.json и Sync (план v4, 2.1–2.8; v5, 2.A–2.D). — Claude, 15.12.2026 ----

/** Sync writes the file once, right before the given host call. */
function syncBefore(h, names, change) {
	let once = true;
	for (const name of names) {
		const orig = h[name];
		h[name] = async (...a) => {
			if (once) {
				once = false;
				change();
			}
			return orig(...a);
		};
	}
}

test("Store 0.9.1 (2.1): Sync writes between our read and our write: its change is kept, ours goes on top", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	syncBefore(h, ["writeOver", "saveData"], () => {
		const f = JSON.parse(h.text);
		f.common.showHints = false;
		h.file = f;
	});
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.file.common.showHints, false, "the other device's change is not written over");
	assert.equal(h.file.common.lessMotion, true, "ours on top");
	assert.equal(s.stored("showHints", "dark"), false, "and taken here");
	assert.equal(s.unsaved, false);
	s.stop();
});

test("Store 0.9.1 (2.2): no file, but one comes right before ours is made: it is not written over", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	const theirs = OKFILE();
	theirs.common.showHints = false;
	theirs.dark.view = "v2-dark";
	syncBefore(h, ["create", "saveData"], () => (h.file = theirs));
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.file.common.showHints, false);
	assert.equal(h.file.dark.view, "v2-dark");
	assert.equal(h.file.common.lessMotion, true);
	s.stop();
});

test("Store 0.9.1 (2.2): a whole file removed while running is taken as no file; the next change makes it again", async () => {
	const f = OKFILE();
	f.dark.view = "v2-dark";
	const h = fakeHost(f);
	const s = new L.Store(h, 100000);
	await s.load();
	h.file = null;
	assert.equal(await s.loadExternal(), true);
	assert.equal(s.status, "empty");
	assert.equal(s.view("dark"), "v1-dark", "our advice, as before 0.9.1");
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(s.status, "ok");
	s.stop();
});

test("Store 0.9.1 (2.3): a damaged text from outside is checked first: no copy, settings stay; a whole file within the time is taken", async () => {
	const f = OKFILE();
	f.dark.view = "v2-dark";
	const h = fakeHost(f);
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	h.file = "THROW";
	await s.loadExternal();
	assert.equal(s.status, "checking");
	assert.equal(s.view("dark"), "v2-dark", "the settings in memory stay as they were");
	assert.equal(h.backups, 0, "no copy while it is checked");
	assert.equal(s.canWrite, false);
	const theirs = OKFILE();
	theirs.common.showHints = false;
	h.file = theirs;
	await wait(40);
	assert.equal(s.status, "ok", "read again by its own timer and taken");
	assert.equal(s.view("dark"), "v1-dark");
	assert.equal(s.stored("showHints", "dark"), false);
	assert.equal(h.backups, 0, "never counted as damaged");
	s.stop();
});

test("Store 0.9.1 (2.D): a damaged text that keeps changing is never declared damaged; the time starts again each time", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	for (let i = 0; i < 8; i++) {
		h.text = `{"cut ${i}`;
		await wait(20);
	}
	assert.equal(s.status, "checking", "160 ms of changes, 60 ms needed with one text");
	assert.equal(h.backups, 0);
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(h.copies.length, 1);
	assert.equal(h.copies[0].text, '{"cut 7', "the copy is of the very text that stayed");
	s.stop();
});

test("Store 0.9.1 (2.D): a change made while the file is checked goes on top of the whole file that comes", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.writes.length, 0);
	assert.equal(s.unsaved, true);
	const theirs = OKFILE();
	theirs.common.showHints = false;
	h.file = theirs;
	await wait(40);
	await s.flush();
	assert.equal(h.file.common.showHints, false);
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(s.unsaved, false);
	s.stop();
});

test("Store 0.9.1 (2.4): the copy counts only when the file did not change while it was made", async () => {
	const h = fakeHost("THROW");
	const keep = h.keep;
	h.keep = async (p, t) => {
		const name = await keep(p, t);
		if (h.copies.length === 1) h.text = '{"other cut';
		return name;
	};
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(100);
	assert.ok(h.copies.length >= 1);
	assert.notEqual(s.copyName, "data.broken-2026-12-15-000000-1.json", "the first copy does not count");
	await wait(200);
	assert.equal(s.status, "broken");
	assert.equal(h.copies.at(-1).text, '{"other cut');
	assert.equal(s.copyName, `data.broken-2026-12-15-000000-${h.copies.length}.json`);
	assert.equal(s.canRewrite, true);
	s.stop();
});

test("Store 0.9.1 (2.4): a copy that cannot be read back the same: no copy, no button, the file is left alone", async () => {
	const h = fakeHost("THROW");
	h.keep = async () => {
		throw new Error("read back differs");
	};
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(s.copyFailed, true);
	assert.equal(s.copyName, null);
	assert.equal(s.canRewrite, false);
	assert.equal(await s.rewriteBroken(), "locked");
	assert.equal(h.text, '{"schema": 1, "com');
	s.stop();
});

test("Store 0.9.1 (2.5): the button writes the settings over the damaged file it copied; the copy stays", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(h.writes.length, 0, "the change alone never writes over it");
	assert.equal(await s.rewriteBroken(), "ok");
	assert.equal(s.status, "ok");
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(h.copies.length, 1);
	assert.equal(h.copies[0].text, '{"schema": 1, "com');
	assert.equal(s.canRewrite, false);
	assert.equal(s.unsaved, false);
	s.stop();
});

test("Store 0.9.1 (2.A): the button goes with any change of the file after its copy", async () => {
	const ready = async () => {
		const h = fakeHost("THROW");
		const s = new L.Store(h, 0, QUICK);
		await s.load();
		await wait(150);
		assert.equal(s.canRewrite, true);
		return { h, s };
	};
	// Removed: nothing is made in its place.
	{
		const { h, s } = await ready();
		h.file = null;
		assert.equal(await s.rewriteBroken(), "changed");
		assert.equal(h.text, null, "no file made by the button");
		assert.equal(s.canRewrite, false);
		assert.equal(s.status, "checking");
		s.stop();
	}
	// A whole file came: taken, not written over.
	{
		const { h, s } = await ready();
		const theirs = OKFILE();
		theirs.dark.view = "v2-dark";
		h.file = theirs;
		assert.equal(await s.rewriteBroken(), "changed");
		assert.equal(h.writes.length, 0);
		assert.equal(s.status, "ok");
		assert.equal(s.view("dark"), "v2-dark");
		s.stop();
	}
	// Another damaged text (empty too): checked again and copied again; the button only after the new copy.
	{
		const { h, s } = await ready();
		h.text = "";
		assert.equal(await s.rewriteBroken(), "changed");
		assert.equal(s.status, "checking");
		assert.equal(s.canRewrite, false);
		await wait(150);
		assert.equal(s.status, "broken");
		assert.equal(h.copies.length, 2);
		assert.equal(h.copies[1].text, "");
		assert.equal(s.canRewrite, true);
		s.stop();
	}
	// Changed inside Obsidian's own check of the write: not tried again on its own.
	{
		const { h, s } = await ready();
		syncBefore(h, ["writeOver"], () => (h.text = '{"third cut'));
		assert.equal(await s.rewriteBroken(), "changed");
		assert.equal(h.writes.length, 0);
		assert.equal(h.text, '{"third cut');
		assert.equal(s.status, "checking");
		s.stop();
	}
});

test("Store 0.9.1 (2.B): Sync putting our older text back after its own is taken; Obsidian reporting our two quick writes is not", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	// Two quick writes of ours: A then B; Obsidian reports A late — not a change from outside.
	s.setView("dark", "v1-dark");
	await s.flush();
	h.text = A;
	assert.equal(await s.loadExternal(), false, "our own write");
	// Sync: B' from another device, then our A again.
	const other = JSON.parse(A);
	other.common.showHints = false;
	h.file = other;
	assert.equal(await s.loadExternal(), true);
	h.text = A;
	assert.equal(await s.loadExternal(), true, "A after a file from outside is a change");
	assert.equal(s.view("dark"), "v2-dark");
	assert.equal(s.stored("showHints", "dark"), undefined);
	s.stop();
});

test("Store 0.9.1 (2.C): Sync changes the file after a load was copied: the new file is copied too, the load goes over it", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	const mine = OKFILE();
	mine.app = "lucent-glass-studio";
	mine.common = { lessMotion: true };
	assert.equal(await s.importJson(JSON.stringify(mine)), "ok");
	const theirs = OKFILE();
	theirs.dark.view = "v2-dark";
	h.file = theirs;
	const theirsText = h.text;
	await s.flush();
	assert.equal(h.beforeLoad, 2);
	assert.equal(h.copies.at(-1).text, theirsText, "the very file written over was copied");
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(h.file.dark.view, "v1-dark", "the loaded settings");
	s.stop();
});

test("Store 0.9.1 (2.C): the new file cannot be copied: the load is dropped, the new file is taken, the line says so", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	const mine = OKFILE();
	mine.app = "lucent-glass-studio";
	mine.common = { lessMotion: true };
	assert.equal(await s.importJson(JSON.stringify(mine)), "ok");
	h.keep = async () => {
		throw new Error("no room");
	};
	h.backupBeforeLoad = h.keep;
	const theirs = OKFILE();
	theirs.dark.view = "v2-dark";
	h.file = theirs;
	await s.flush();
	assert.equal(h.writes.length, 0);
	assert.equal(h.file.dark.view, "v2-dark");
	assert.equal(s.view("dark"), "v2-dark");
	assert.equal(s.stored("lessMotion", "dark"), undefined);
	assert.equal(s.importLost, true);
	s.stop();
});

test("Store 0.9.1 (2.7): a load is refused while the file is checked or damaged, even with its copy", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	const mine = OKFILE();
	mine.app = "lucent-glass-studio";
	mine.common = { lessMotion: true };
	assert.equal(await s.importJson(JSON.stringify(mine)), "locked", "checked");
	await wait(150);
	assert.equal(s.status, "broken");
	assert.ok(s.copyName);
	assert.equal(await s.importJson(JSON.stringify(mine)), "locked", "damaged");
	await s.flush();
	assert.equal(h.writes.length, 0);
	assert.equal(s.stored("lessMotion", "dark"), undefined, "nothing changed even in memory");
	s.stop();
});

test("Store 0.9.1 (2.8): JSON null and an empty file are damaged, not «no settings»", async () => {
	for (const text of ["null", "", "  \n"]) {
		const h = fakeHost(text);
		const s = new L.Store(h, 0, QUICK);
		await s.load();
		assert.equal(s.status, "checking", JSON.stringify(text));
		s.set("lessMotion", "dark", true);
		await s.flush();
		assert.equal(h.writes.length, 0, JSON.stringify(text));
		s.stop();
	}
});

test("Store 0.9.1 (2.8): the settings hear of each change of the file's state", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	const seen = [];
	s.onStatus = () => seen.push(s.status);
	h.file = "THROW";
	await s.loadExternal();
	await wait(150);
	const states = seen.filter((x, i) => x !== seen[i - 1]);
	assert.deepEqual(states.slice(0, 2), ["checking", "broken"]);
	assert.equal(await s.rewriteBroken(), "ok");
	assert.equal(seen.at(-1), "ok");
	s.stop();
});

test("Store 0.9.1 (2.8): the new lines of the settings are there in English and Russian", () => {
	const keys = ["tab.checking", "tab.broken", "tab.brokenNoCopy", "tab.rewrite.name", "tab.rewrite.desc", "tab.rewrite.button", "tab.rewrite.done", "tab.rewrite.changed", "tab.unsaved", "tab.importLost"];
	for (const code of ["en", "ru"]) for (const k of keys) assert.ok(L.ALL_LOCALES[code][k]?.trim(), `${code}: ${k}`);
	assert.ok(L.ALL_LOCALES.en["tab.broken"].includes("{name}"));
	assert.ok(L.ALL_LOCALES.ru["tab.broken"].includes("{name}"));
});

// ---- 0.9.1: замечания Codex к коду (ревью кода 0.9.1, п. 1, 2, 3, 6, 8, 9). — Claude, 15.12.2026 ----

test("Store 0.9.1 (Codex п. 1): a change made while the button writes is not lost; it is written after", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	assert.equal(s.canRewrite, true);
	const over = h.writeOver;
	h.writeOver = async (b, t) => {
		// The person moves a slider while the write is on its way.
		s.set("lessMotion", "dark", true);
		return over(b, t);
	};
	assert.equal(await s.rewriteBroken(), "ok");
	h.writeOver = over;
	await s.flush();
	assert.equal(h.file.common.lessMotion, true, "written after the button's write");
	assert.equal(s.unsaved, false);
	s.stop();
});

test("Store 0.9.1 (Codex п. 2): a load dropped for want of a copy keeps what the person changed after it", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000);
	await s.load();
	const mine = OKFILE();
	mine.app = "lucent-glass-studio";
	mine.dark.view = "v2-dark";
	assert.equal(await s.importJson(JSON.stringify(mine)), "ok");
	// Sync brings a file; its copy cannot be made, and while it is tried the person changes a setting.
	const theirs = OKFILE();
	theirs.common.showHints = false;
	h.file = theirs;
	h.keep = async () => {
		s.set("lessMotion", "dark", true);
		throw new Error("no room");
	};
	await s.flush();
	assert.equal(s.importLost, true);
	assert.equal(h.file.common.showHints, false, "the file from Sync is kept");
	assert.equal(h.file.dark.view, "v1-dark", "the load is dropped");
	assert.equal(h.file.common.lessMotion, true, "the person's own change is written over it");
	assert.equal(s.stored("lessMotion", "dark"), true);
	await s.flush();
	s.stop();
});

test("Store 0.9.1 (Codex п. 3): our writes seen back, then Sync puts the older one back: taken, and a change goes on top of it", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000);
	await s.load();
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	assert.equal(await s.loadExternal(), false, "Obsidian reports A");
	s.set("showHints", "dark", false);
	await s.flush();
	assert.equal(await s.loadExternal(), false, "Obsidian reports B");
	h.text = A;
	assert.equal(await s.loadExternal(), true, "Sync's A is a change from outside");
	assert.equal(s.stored("showHints", "dark"), undefined);
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.file.common.showHints, undefined, "A is kept, not B");
	assert.equal(h.file.common.lessMotion, true);
	s.stop();
});

test("Store 0.9.1 (Codex п. 6): the button goes once the write found the file changed, even when it cannot be read then", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	assert.equal(s.canRewrite, true);
	const read = h.read;
	h.writeOver = async () => {
		h.read = async () => {
			throw new Error("disk busy");
		};
		throw new L.FileChanged();
	};
	assert.equal(await s.rewriteBroken(), "changed");
	assert.equal(s.canRewrite, false, "no button after a change was found");
	assert.equal(s.status, "checking");
	h.read = read;
	s.stop();
});

test("Store 0.9.1 (Codex п. 6): the button goes even when the file came back to the copied text meanwhile", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	const base = h.text;
	h.writeOver = async () => {
		throw new L.FileChanged();
	};
	assert.equal(await s.rewriteBroken(), "changed");
	assert.equal(h.text, base);
	assert.equal(s.canRewrite, false);
	assert.equal(s.status, "checking", "checked and copied again");
	s.stop();
});

test("Store 0.9.1 (Codex п. 8): a whole file found by the check is applied (the plugin repaints)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	let taken = 0;
	s.onTaken = () => taken++;
	const theirs = OKFILE();
	theirs.dark.view = "v2-dark";
	h.file = theirs;
	await wait(40);
	assert.equal(s.view("dark"), "v2-dark");
	assert.equal(taken, 1);
	s.stop();
});

test("Store 0.9.1 (Codex п. 9): a read of the check that ends after a newer read from outside does not count", async () => {
	const f = OKFILE();
	const h = fakeHost(f);
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	h.file = "THROW";
	await s.loadExternal();
	assert.equal(s.status, "checking");
	// The check's next read sees a whole file but ends late; meanwhile Sync writes another damaged text and Obsidian reports it.
	const read = h.read;
	let release;
	const whole = JSON.stringify(OKFILE(), null, 2);
	h.read = () => {
		h.read = read;
		return new Promise((r) => (release = () => r(whole)));
	};
	await wait(15);
	assert.ok(release, "the check is reading");
	h.text = '{"second cut';
	await s.loadExternal();
	release();
	await wait(5);
	assert.equal(s.status, "checking", "the late whole read is dropped: the newer damaged text is checked");
	s.stop();
});

test("«Где светится» (0.9.4): six rows, their classes, devices, the bar, the page and the theme's contract", () => {
	const places = ["hover", "tree", "settings", "menu", "prompt", "legend"];
	assert.deepEqual([...L.GLOW_AT], places);
	const desk = { isDesktop: true, isMobile: false, isMacOS: false }, phone = { isDesktop: false, isMobile: true, isMacOS: false };
	for (const place of places) {
		const d = L.settingById(`glow-${place}`);
		assert.ok(d && d.kind === "toggle" && d.sub === "glowAt" && d.group === "pick", place);
		assert.equal(d.offClass, `lg-nohl-${place}`, place);
		assert.equal(d.contract, 10, place);
		assert.equal(d.advice, true, place);
		assert.ok(L.OWNED_CLASSES.includes(`lg-nohl-${place}`), `${place}: taken off when the plugin stops`);
		assert.equal(L.settingLive(d, desk, 10), true, `${place}: computer, theme 2.10`);
		assert.equal(L.settingLive(d, desk, 9), false, `${place}: theme 2.9 has no lg-nohl-*`);
		assert.equal(L.settingLive(d, phone, 10), place === "tree", `${place}: on a phone only the tree`);
		const bar = d.showIf ? d.showIf((id) => (id === "pickKind" ? "bar" : "flash"), "v2-dark", () => true) : true;
		const tile = d.showIf ? d.showIf((id) => (id === "pickKind" ? "tile" : "flash"), "v1-dark", () => true) : true;
		assert.equal(bar, !["menu", "prompt", "legend"].includes(place), `${place}: in the bar`);
		assert.equal(tile, true, `${place}: in the tile`);
		for (const code of ["en", "ru"]) for (const k of ["name", "desc", "hint"]) assert.ok(L.ALL_LOCALES[code][`set.glow.${place}.${k}`]?.trim(), `${code}: set.glow.${place}.${k}`);
		assert.ok(L.MARKS[`glow-${place}`], `${place}: place mark`);
	}
	for (const code of ["en", "ru"]) for (const k of ["page.pick.glowAt", "page.pick.glowAt.desc", "places.tree.hover", "places.legend.a", "places.legend.sel", "places.legend.b"]) assert.ok(L.ALL_LOCALES[code][k]?.trim(), `${code}: ${k}`);
	// The page: shown with an edge at all and a theme that knows the classes.
	const get = (kind) => (id) => (id === "hlKind" ? kind : "tile");
	assert.equal(L.glowAtVisible(get("flash"), desk, 10), true);
	assert.equal(L.glowAtVisible(get("none"), desk, 10), false, "no highlight: no page");
	assert.equal(L.glowAtVisible(get("flash"), desk, 9), false, "theme 2.9: no page");
	assert.equal(L.glowAtVisible(get("flash"), phone, 10), true, "a phone: the page with the tree");
	// The contract is read as two numbers: 2.10 is newer than 2.9.
	assert.equal(L.parseMarker("1", '"2.9"').minor, 9);
	assert.equal(L.parseMarker("1", '"2.10"').minor, 10);
	assert.equal(L.parseMarker("1", '"2.11"').minor, 11);
	// The classes on <body>.
	const store = {};
	const base = {
		side: "dark",
		view: () => "v1-dark",
		value: (id, s) => (store[`${s}:${id}`] === undefined ? L.adviceOf(L.settingById(id), { side: s, view: "v1-dark", get: () => undefined, theme: () => undefined }) : store[`${s}:${id}`]),
		stored: (id, s) => store[`${s}:${id}`],
		platform: desk,
		minor: 10,
	};
	const nohl = (p) => p.classes.filter((c) => c.startsWith("lg-nohl-")).sort();
	assert.deepEqual(nohl(L.computePaint(base)), [], "advice: glows everywhere");
	for (const place of places) {
		store[`dark:glow-${place}`] = false;
		assert.deepEqual(nohl(L.computePaint(base)), [`lg-nohl-${place}`], `${place} off: its class only`);
		assert.deepEqual(nohl(L.computePaint({ ...base, side: "light", view: () => "v1-light" })), [], `${place}: the light side keeps its own value`);
		assert.deepEqual(nohl(L.computePaint({ ...base, minor: 9 })), [], `${place}: theme 2.9 — no class`);
		store[`dark:glow-${place}`] = true;
		assert.deepEqual(nohl(L.computePaint(base)), [], `${place} on again: the class goes`);
	}
	store["dark:glow-prompt"] = false;
	assert.deepEqual(nohl(L.computePaint(base)), ["lg-nohl-prompt"], "lists off: the legend still glows");
	store["dark:glow-prompt"] = true;
	store["dark:glow-legend"] = false;
	assert.deepEqual(nohl(L.computePaint(base)), ["lg-nohl-legend"], "legend off: the lists still glow");
	for (const place of places) store[`dark:glow-${place}`] = false;
	assert.deepEqual(nohl(L.computePaint({ ...base, platform: phone })), ["lg-nohl-tree"], "a phone: only the tree's class");
});

test("«Где светится» после итоговой (0.9.4): чужие плагины, слова строк по обстановке, страница при вспышке без движения", () => {
	const desk = { isDesktop: true, isMobile: false, isMacOS: false }, phone = { isDesktop: false, isMobile: true, isMacOS: false };
	// Obsidian's list of plugins: only a real set counts.
	const loaded = { "graph-color-legend": {}, gistwise: {} };
	assert.equal(L.pluginOnIn({ enabledPlugins: new Set(["graph-color-legend"]), plugins: loaded }, "graph-color-legend"), true);
	assert.equal(L.pluginOnIn({ enabledPlugins: new Set(["gistwise"]), plugins: loaded }, "graph-color-legend"), false);
	assert.equal(L.pluginOnIn({ enabledPlugins: new Set(["graph-color-legend"]), plugins: {} }, "graph-color-legend"), false, "enabled but not loaded (unloaded or failed): off");
	assert.equal(L.pluginOnIn({ enabledPlugins: new Set(["graph-color-legend"]) }, "graph-color-legend"), false, "no loaded list: off");
	assert.equal(L.pluginOnIn({ enabledPlugins: ["graph-color-legend"], plugins: loaded }, "graph-color-legend"), false, "not a Set: off");
	assert.equal(L.pluginOnIn({}, "gistwise"), false, "no list: off");
	assert.equal(L.pluginOnIn(undefined, "gistwise"), false, "no app.plugins: off");
	assert.equal(L.PLUGIN_LEGEND, "graph-color-legend");
	assert.equal(L.PLUGIN_GISTWISE, "gistwise");
	// The row of the legend: only with Graph Color Legend on, and not in the bar.
	const leg = L.settingById("glow-legend");
	const g = (pick) => (id) => (id === "pickKind" ? pick : "flash");
	assert.equal(leg.showIf(g("tile"), "v1-dark", () => true), true);
	assert.equal(leg.showIf(g("well"), "v1-dark", (id) => id === "graph-color-legend"), true);
	assert.equal(leg.showIf(g("tile"), "v1-dark", () => false), false, "no legend plugin: no row");
	assert.equal(leg.showIf(g("tile"), "v1-dark", (id) => id === "gistwise"), false, "GistWise alone does not bring the legend row");
	assert.equal(leg.showIf(g("bar"), "v2-dark", () => true), false, "the bar: no row");
	// Every word that can be shown exists in both languages; a plugin is named only while it is on, and only where it belongs.
	const names = { gistwise: ["gistwise"], legend: ["graph color legend", "легенд", "legend"] };
	const says = (text, who) => names[who].some((n) => text.toLowerCase().includes(n));
	const textOf = (key) => {
		for (const code of ["en", "ru"]) assert.ok(L.ALL_LOCALES[code][key]?.trim(), `${code}: ${key}`);
		return ["en", "ru"].map((c) => L.ALL_LOCALES[c][key]);
	};
	const shapes = { tile: ["none", "flash", "run", "glow"], well: ["none", "flash", "run", "glow"], bar: ["none", "flash"] };
	const combos = [[false, false], [true, false], [false, true], [true, true]];
	const seen = new Set();
	for (const [pick, kinds] of Object.entries(shapes))
		for (const kind of kinds)
			for (const less of [false, true])
				for (const hover of [true, false])
					for (const plat of [desk, phone])
						for (const [gw, lg] of combos) {
							const get = (id) => ({ pickKind: pick, hlKind: kind, lessMotion: less, "glow-hover": hover })[id];
							const has = (id) => (id === "gistwise" ? gw : id === "graph-color-legend" ? lg : false);
							const at = `${pick} ${kind} less=${less} hover=${hover} ${plat.isMobile ? "phone" : "desk"} gw=${gw} lg=${lg}`;
							// The page: none, or «Вспышка» without motion — nothing glows, no page.
							assert.equal(L.glowAtVisible(get, plat, 10), kind !== "none" && !(kind === "flash" && less), `page: ${at}`);
							for (const id of [...L.GLOW_AT.map((x) => `glow-${x}`), "place-prompt"]) {
								const d = L.settingById(id);
								if (!d.descKey) continue;
								const key = d.descKey(get, plat, has);
								seen.add(key);
								for (const text of textOf(key)) {
									const gwOk = gw && (id === "glow-prompt" || id === "place-prompt");
									const lgOk = lg && id === "place-prompt";
									assert.equal(says(text, "gistwise"), gwOk, `${id} GistWise: ${at}: ${text}`);
									assert.equal(says(text, "legend"), lgOk, `${id} legend: ${at}: ${text}`);
								}
							}
							// The words of each row: what the theme draws in that state.
							const k = (id) => L.settingById(id).descKey(get, plat, has);
							assert.equal(k("glow-hover"), pick === "bar" ? "set.glow.hover.descBar" : "set.glow.hover.desc", at);
							assert.equal(k("glow-settings"), pick === "bar" ? "set.glow.settings.descBar" : "set.glow.settings.desc", at);
							assert.equal(k("glow-tree"), plat.isMobile ? (pick !== "bar" && kind === "flash" && !less ? "set.glow.tree.descTap" : "set.glow.tree.descNote") : hover ? "set.glow.tree.desc" : "set.glow.tree.descNote", at);
							assert.equal(k("glow-prompt"), gw ? "set.glow.prompt.desc" : "set.glow.prompt.descBare", at);
							assert.equal(k("place-prompt"), gw ? (lg ? "set.place.prompt.desc" : "set.place.prompt.descGw") : lg ? "set.place.prompt.descLegend" : "set.place.prompt.descBare", at);
						}
	// A kind the bar cannot have, kept after the bar came back by «↺»: drawn as the flash, so with less motion there is no page.
	const kept = (less) => (id) => ({ pickKind: "bar", hlKind: "run", lessMotion: less })[id];
	assert.equal(L.glowAtVisible(kept(true), desk, 10), false, "bar + kept run + less motion: flash without motion, no page");
	assert.equal(L.glowAtVisible(kept(false), desk, 10), true, "bar + kept run: the flash, the page is there");
	assert.equal(seen.size, 13, `all the words are used: ${[...seen].join(", ")}`);
	// No hint promises a tile: the highlight may be the bar or the pressed-in item.
	for (const place of L.GLOW_AT) for (const code of ["en", "ru"]) assert.ok(!/плитк|tile/i.test(L.ALL_LOCALES[code][`set.glow.${place}.hint`]), `${code}: set.glow.${place}.hint`);
	for (const code of ["en", "ru"]) assert.ok(!/легенд|legend|gistwise/i.test(L.ALL_LOCALES[code]["page.pick.glowAt.desc"]), `${code}: the page names no plugin`);
});
