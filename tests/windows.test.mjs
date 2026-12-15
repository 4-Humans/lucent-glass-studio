// Windows of Obsidian and the part «Сквозное окно настроек» with a stand-in for Obsidian and Electron (0.9.1, plan v4/v5:
// cases 3 and 1). Every page window, its document and its native window are small fakes; the timers are Node's mock ones.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

globalThis.window = globalThis;
const L = await import("./core.bundle.mjs");
L.Platform.isDesktopApp = true;

const errors = [];
console.error = (...a) => errors.push(a.map(String).join(" "));

class ClassList {
	constructor(init = []) {
		this.s = new Set(init);
	}
	add(...c) {
		for (const x of c) this.s.add(x);
	}
	remove(...c) {
		for (const x of c) this.s.delete(x);
	}
	contains(c) {
		return this.s.has(c);
	}
	toggle(c, f) {
		if (f === undefined) f = !this.s.has(c);
		if (f) this.s.add(c);
		else this.s.delete(c);
		return f;
	}
}

class Target {
	constructor() {
		this.l = new Map();
	}
	addEventListener(t, f) {
		if (!this.l.has(t)) this.l.set(t, new Set());
		this.l.get(t).add(f);
	}
	removeEventListener(t, f) {
		this.l.get(t)?.delete(f);
	}
	fire(t, e = {}) {
		for (const f of [...(this.l.get(t) ?? [])]) f(e);
	}
}

let nid = 1;
function makeNative(fill) {
	const n = {
		id: ++nid,
		bg: fill,
		mat: "auto",
		log: [],
		destroyed: false,
		/** How many of the next see-through fills fail (a taking that breaks half way). */
		failSee: 0,
		getBackgroundColor() {
			// Electron gives no alpha (stand 15.12, С2).
			return n.bg.length === 9 ? n.bg.slice(0, 7) : n.bg;
		},
		setBackgroundColor(c) {
			if (c === "#00000000" && n.failSee > 0) {
				n.failSee--;
				throw new Error("fail");
			}
			n.log.push(`bg ${c}`);
			n.bg = c;
		},
		setBackgroundMaterial(m) {
			n.log.push(`mat ${m}`);
			n.mat = m;
		},
		isDestroyed: () => n.destroyed,
		getPosition: () => [100, 100],
		getSize: () => [900, 700],
		setBounds: (b) => {
			n.log.push("bounds");
			n.bounds = b;
		},
		isMaximized: () => false,
		maximize: () => n.log.push("max"),
		unmaximize: () => n.log.push("unmax"),
	};
	return n;
}

/** A page window of Obsidian (the settings window by default) with its document and its native window. */
function makeWin({ body = ["is-popout-modal", "theme-dark"], fill = "#101012", require = true } = {}) {
	const w = new Target();
	w.closed = false;
	w.native = makeNative(fill);
	w.requireCalls = 0;
	if (require) {
		w.require = (m) => {
			w.requireCalls++;
			return m === "@electron/remote" ? { getCurrentWindow: () => w.native } : undefined;
		};
	}
	w.outerWidth = 900;
	w.outerHeight = 700;
	w.screen = { availWidth: 1920, availHeight: 1040 };
	w.devicePixelRatio = 1;
	w.getComputedStyle = () => ({ getPropertyValue: () => "" });
	w.matchMedia = () => ({ matches: false });
	w.setTimeout = (f, ms) => setTimeout(f, ms);
	w.clearTimeout = (id) => clearTimeout(id);
	w.requestAnimationFrame = (f) => setTimeout(() => f(0), 16);
	w.cancelAnimationFrame = (id) => clearTimeout(id);
	const doc = new Target();
	doc.documentElement = Object.assign(new Target(), { dataset: {}, classList: new ClassList() });
	doc.body = { classList: new ClassList(body), win: w };
	doc.defaultView = w;
	doc.title = "";
	doc.querySelector = () => null;
	doc.querySelectorAll = () => [];
	w.document = doc;
	w.closeWin = () => {
		w.closed = true;
		doc.defaultView = null;
	};
	return w;
}

const FEATURES = "token=abc,width=900,height=700,x=318,y=106,background=#101012";

/** Obsidian and Electron as far as the part and windows.ts touch them. */
function env({ settingsFill = "#101012", foreignFirst = false, noModal = false, lateModal = false } = {}) {
	const main = new Target();
	main.documentElement = Object.assign(new Target(), { dataset: {}, classList: new ClassList() });
	main.body = {
		classList: new ClassList(["theme-dark"]),
		win: { getComputedStyle: () => ({ getPropertyValue: (n) => (n === "--lg-theme" ? "1" : n === "--lg-contract" ? '"2.6"' : "") }) },
	};
	main.defaultView = globalThis;
	globalThis.document = main;
	globalThis.requestAnimationFrame = (f) => setTimeout(() => f(0), 16);
	globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
	globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
	const mainNative = makeNative("#101012");
	globalThis.require = (m) =>
		m === "electron"
			? {}
			: m === "@electron/remote"
				? {
						BrowserWindow: { getAllWindows: () => [] },
						getCurrentWindow: () => mainNative,
						screen: { getDisplayNearestPoint: () => ({ scaleFactor: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) },
					}
				: undefined;
	// opts.sheetAfter: the sheet stays where it was (the previous settings window or the main window) and comes into the new
	// window only that many ms later, with no second onOpen (круг 2, Б6); Infinity — never.
	const E = { plan: [], opened: [], opts: { sheetAfter: null } };
	// Electron's window.open: the window made with the fill its features ask for.
	globalThis.open = function (url, target, features) {
		const w = E.plan.shift() ?? makeWin();
		const m = /(?:^|,)\s*background=([^,]*)/i.exec(features ?? "");
		if (m) w.native.bg = m[1];
		E.opened.push({ url, target, features, win: w });
		return w;
	};
	const listeners = { "window-open": new Set(), "window-close": new Set() };
	const setting = {
		modalEl: { ownerDocument: main, isConnected: false },
		open() {
			if (foreignFirst) E.foreign = globalThis.open("about:blank", "_blank", "token=other,background=#223344");
			const w = globalThis.open("about:blank", "_blank", FEATURES.replace("#101012", settingsFill));
			if (E.opts.sheetAfter !== null) {
				if (!this.modalEl) this.modalEl = { ownerDocument: main, isConnected: true };
				this.onOpen();
				if (Number.isFinite(E.opts.sheetAfter))
					setTimeout(() => {
						this.modalEl = { ownerDocument: w.document, isConnected: true };
					}, E.opts.sheetAfter);
				return;
			}
			if (lateModal) {
				// An Obsidian that moves the sheet into the new window only a moment later: right after open() it is still in the main window.
				this.onOpen();
				setTimeout(() => {
					this.modalEl = { ownerDocument: w.document, isConnected: true };
					this.onOpen();
				}, 50);
				return;
			}
			this.modalEl = noModal ? undefined : { ownerDocument: w.document, isConnected: true };
			this.onOpen();
		},
		close() {
			this.onClose();
			if (this.modalEl) this.modalEl.isConnected = false;
		},
		onOpen() {},
		onClose() {},
	};
	const workspace = {
		on(n, fn) {
			listeners[n].add(fn);
			return { n, fn };
		},
		offref(r) {
			listeners[r.n].delete(r.fn);
		},
		iterateAllLeaves() {},
		openPopout() {
			const w = globalThis.open("about:blank", "_blank", "token=abc,background=#101012");
			w.document.body.classList.remove("is-popout-modal");
			w.document.body.classList.add("is-popout-window");
			const ww = { win: w, doc: w.document };
			for (const f of listeners["window-open"]) f(ww, w);
			return ww;
		},
		openPopoutLeaf() {
			const ww = this.openPopout();
			return { getContainer: () => ww };
		},
	};
	E.app = { setting, workspace };
	return E;
}

/** The plugin turned on: the part in every window windows.ts finds; off() takes both away. */
function plugin(app) {
	const regs = [];
	const owner = {
		register: (fn) => regs.push(fn),
		registerEvent: (ref) => regs.push(() => app.workspace.offref(ref)),
	};
	const windows = new L.Windows(app, owner);
	const part = new L.SettingsWindowClear({ app, hooks: {}, observer: {}, settingsBefore: () => windows.settingsBefore });
	const added = [];
	windows.listen({ add: (d) => added.push(d), remove: (d) => added.splice(added.indexOf(d) >>> 0, 1) });
	windows.listen({ add: (d) => part.attach(d), remove: (d) => part.detach(d) });
	windows.start();
	return {
		part,
		added,
		off() {
			part.onunload();
			for (const r of regs.reverse()) r();
		},
	};
}

const marks = (w) => Object.keys(w.document.documentElement.dataset).filter((k) => k.startsWith("lgs"));
const clear = (w) => w.document.body.classList.contains("lg-pop-clear") || w.document.documentElement.classList.contains("lg-pop-clear");

test("window.open features: no frame and a see-through first fill whatever Obsidian asks; Obsidian's own fill is read (plan v4, 3.1)", () => {
	assert.equal(L.withFrameless(FEATURES), "token=abc,width=900,height=700,x=318,y=106,background=#00000000,transparent=yes");
	assert.equal(L.withFrameless("token=a,background=#101012"), "token=a,background=#00000000,transparent=yes");
	assert.equal(L.withFrameless("token=a,BACKGROUND=#101012,background=#fff,Transparent=0"), "token=a,BACKGROUND=#00000000,background=#00000000,Transparent=yes");
	assert.equal(L.withFrameless("token=a, background = #101012 ,transparent=false"), "token=a, background=#00000000,transparent=yes");
	assert.equal(L.withFrameless("token=a,backgroundColor=#101012"), "token=a,backgroundColor=#00000000,transparent=yes");
	assert.equal(L.fillOf(FEATURES), "#101012");
	assert.equal(L.fillOf("token=a,background=#111,BackGround=#222"), "#222", "the last one, as Electron reads it");
	assert.equal(L.fillOf("token=a"), null);
	assert.equal(L.fillOf(undefined), null);
});

test("window 3: Obsidian's settings window is made frameless and see-through through its own page; off gives its fill back, no marks left", () => {
	errors.length = 0;
	const E = env();
	const P = plugin(E.app);
	E.app.setting.open();
	const o = E.opened[0];
	assert.equal(o.features, "token=abc,width=900,height=700,x=318,y=106,background=#00000000,transparent=yes");
	const w = o.win;
	const el = w.document.documentElement;
	assert.equal(el.dataset.lgsFill, "#101012", "Obsidian's own fill, from memory onto the window's document");
	assert.ok(el.dataset.lgsOwner, "the window is this run's");
	assert.equal(w.native.bg, "#00000000");
	assert.equal(w.native.mat, "none");
	assert.ok(w.document.body.classList.contains("lg-pop-clear"));
	P.off();
	assert.equal(w.native.bg, "#101012");
	assert.equal(w.native.mat, "auto");
	assert.deepEqual(marks(w), []);
	assert.equal(clear(w), false);
	assert.equal(w.document.body.classList.contains("lg-own-drag"), false);
	assert.deepEqual(errors, []);
});

test("window 3: another plugin's window opened inside Obsidian's own call is not Obsidian's: its fill goes back at once (plan v5, 3.B/3.C)", () => {
	errors.length = 0;
	const E = env({ foreignFirst: true });
	const P = plugin(E.app);
	E.app.setting.open();
	const f = E.foreign;
	assert.equal(E.opened[0].features, "token=other,background=#00000000,transparent=yes", "taken for Obsidian's at first (one window per call)");
	assert.equal(f.native.bg, "#223344", "its own fill back as soon as Obsidian's call returned");
	assert.equal(clear(f), false);
	assert.deepEqual(marks(f), []);
	assert.equal(E.opened[1].features, FEATURES, "Obsidian's own window was not claimed in that call");
	// A window.open outside any call of Obsidian is not touched at all.
	const own = makeWin();
	E.plan.push(own);
	globalThis.open("about:blank", "_blank", "token=x,background=#101012");
	assert.equal(E.opened[2].features, "token=x,background=#101012");
	assert.equal(own.requireCalls, 0);
	P.off();
	assert.equal(f.native.bg, "#223344");
	assert.deepEqual(errors, []);
});

test("window 3: a window Obsidian has not taken within 2 s gets its fill back (plan v5, 3.B)", () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		errors.length = 0;
		const E = env({ noModal: true });
		const P = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		assert.equal(w.native.bg, "#00000000");
		mock.timers.tick(L.CLAIM_MS - 10);
		assert.equal(w.native.bg, "#00000000", "still waiting");
		mock.timers.tick(20);
		assert.equal(w.native.bg, "#101012");
		assert.equal(clear(w), false);
		P.off();
		assert.deepEqual(errors, []);
	} finally {
		mock.timers.reset();
	}
});

test("window 3: a settings sheet still in the main window right after open() is no answer: the window is taken when the sheet comes (DeepSeek, ревью кода 0.9.1, п. 2)", () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		errors.length = 0;
		const E = env({ lateModal: true });
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		assert.equal(w.native.bg, "#00000000", "not given back at once");
		mock.timers.tick(100);
		assert.equal(w.native.bg, "#00000000");
		assert.equal(w.document.documentElement.dataset.lgsFill, "#101012", "the fill Obsidian asked for is kept");
		mock.timers.tick(3000);
		assert.equal(w.native.bg, "#00000000", "the 2 s do not give back a window that was taken");
		A.off();
		assert.equal(w.native.bg, "#101012");
		assert.deepEqual(marks(w), []);
		assert.deepEqual(errors, []);
	} finally {
		mock.timers.reset();
	}
});

test("window 3: a window whose page has no require is not touched; the theme keeps its picture there (plan v4, 3.3; Р2)", () => {
	errors.length = 0;
	const E = env();
	const w = makeWin({ require: false });
	E.plan.push(w);
	const P = plugin(E.app);
	E.app.setting.open();
	assert.deepEqual(w.native.log, [], "no change of the native window");
	assert.equal(clear(w), false);
	assert.deepEqual(marks(w), []);
	P.off();
	assert.deepEqual(w.native.log, []);
	assert.deepEqual(errors, []);
});

test("window 1: a taking that fails half way puts the fill back and leaves no marks (plan v5, 1.B)", () => {
	errors.length = 0;
	const E = env();
	const w = makeWin();
	w.native.failSee = 1;
	E.plan.push(w);
	const P = plugin(E.app);
	E.app.setting.open();
	assert.equal(w.native.bg, "#101012");
	assert.equal(w.native.mat, "auto");
	assert.deepEqual(marks(w), []);
	assert.equal(clear(w), false);
	P.off();
	assert.deepEqual(errors, []);
});

for (const [label, fill] of [
	["dark", "#101012"],
	["light", "#E2E3E8"],
	["own", "#334455"],
]) {
	for (const gap of [0, 500, 1499]) {
		test(`window 1: close called off, the plugin off and on after ${gap} ms, off again: exactly the window's own fill (${label})`, () => {
			mock.timers.enable({ apis: ["setTimeout"] });
			try {
				errors.length = 0;
				const E = env({ settingsFill: fill });
				const A = plugin(E.app);
				E.app.setting.open();
				const w = E.opened[0].win;
				w.fire("beforeunload");
				A.off();
				assert.equal(w.native.bg, "#00000000", "a closing window keeps its see-through fill for now");
				mock.timers.tick(gap);
				const B = plugin(E.app);
				assert.equal(w.native.bg, "#00000000", "the new run has the window");
				assert.equal(w.document.documentElement.dataset.lgsFill, fill);
				mock.timers.tick(3000);
				assert.equal(w.native.bg, "#00000000", "the old run's late give-back left the new run's window alone");
				assert.equal(w.document.documentElement.dataset.lgsClosing, undefined, "the close did not happen: its mark went");
				B.off();
				mock.timers.tick(3000);
				assert.equal(w.native.bg, fill);
				assert.equal(w.native.mat, "auto");
				assert.deepEqual(marks(w), []);
				assert.equal(clear(w), false);
				assert.deepEqual(errors, []);
			} finally {
				mock.timers.reset();
			}
		});
	}
}

test("window 1: the new run cannot take the window: the old run gives the fill back, once (plan v4, 1.3; v5, 1.B)", () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		errors.length = 0;
		const E = env();
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		w.fire("beforeunload");
		A.off();
		mock.timers.tick(300);
		w.native.failSee = 1;
		const at = w.native.log.length;
		const B = plugin(E.app);
		assert.ok(w.document.documentElement.dataset.lgsOwner, "the old run still has the window");
		mock.timers.tick(1500);
		assert.equal(w.native.bg, "#101012");
		assert.deepEqual(marks(w), [], "the old run's give-back took every mark");
		const gave = w.native.log.slice(at).filter((x) => x === "bg #101012").length;
		B.off();
		mock.timers.tick(3000);
		assert.equal(w.native.log.slice(at).filter((x) => x === "bg #101012").length, gave, "nothing given back twice later");
		assert.equal(gave, 1, "only the old run's give-back: the new run's failed try leaves the window as it found it (Codex, ревью кода 0.9.1, п. 5)");
		assert.equal(w.native.log.slice(at).filter((x) => x === "mat auto").length, 1, "the backdrop back once too");
		assert.equal(w.native.bg, "#101012");
		assert.deepEqual(errors, []);
	} finally {
		mock.timers.reset();
	}
});

test("window 1: two closes in a row: the check of the first leaves the second alone (plan v4, 1.4)", () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		errors.length = 0;
		const E = env();
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		const el = w.document.documentElement;
		w.fire("beforeunload");
		const first = el.dataset.lgsClosing;
		assert.ok(first);
		mock.timers.tick(1000);
		w.fire("beforeunload");
		assert.notEqual(el.dataset.lgsClosing, first);
		mock.timers.tick(600);
		assert.ok(el.dataset.lgsClosing, "the first check did not take the second close's mark");
		mock.timers.tick(1000);
		assert.equal(el.dataset.lgsClosing, undefined);
		A.off();
		assert.equal(w.native.bg, "#101012");
		assert.deepEqual(errors, []);
	} finally {
		mock.timers.reset();
	}
});

test("window 1: setting.close() without beforeunload marks the close; the window still open after it gets its fill back (plan v4, 1.4)", () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		errors.length = 0;
		const E = env();
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		E.app.setting.close();
		assert.ok(w.document.documentElement.dataset.lgsClosing, "a close of its own number");
		mock.timers.tick(300);
		assert.equal(w.native.bg, "#00000000", "a closing window keeps its see-through fill for now");
		mock.timers.tick(2000);
		assert.equal(w.native.bg, "#101012", "the close did not happen: the fill is back");
		assert.deepEqual(marks(w), []);
		A.off();
		assert.deepEqual(errors, []);
	} finally {
		mock.timers.reset();
	}
});

test("window 1: a window open before the plugin is taken through its own page and gets the fill it had back (plan v5, 3.D, 1.A)", () => {
	errors.length = 0;
	const E = env();
	const w = makeWin();
	E.app.setting.modalEl = { ownerDocument: w.document, isConnected: true };
	const A = plugin(E.app);
	assert.equal(w.document.documentElement.dataset.lgsFill, "#101012");
	assert.equal(w.native.bg, "#00000000");
	A.off();
	assert.equal(w.native.bg, "#101012");
	assert.deepEqual(marks(w), []);
	assert.deepEqual(errors, []);
});

test("window 1: a window open before the plugin whose fill cannot be read is not taken (Codex, ревью кода 0.9.1, п. 11)", () => {
	errors.length = 0;
	const E = env();
	const w = makeWin();
	w.native.bg = "#334455";
	w.native.getBackgroundColor = () => {
		throw new Error("gone");
	};
	E.app.setting.modalEl = { ownerDocument: w.document, isConnected: true };
	const A = plugin(E.app);
	assert.equal(w.native.bg, "#334455", "not made see-through");
	assert.deepEqual(w.native.log, []);
	assert.deepEqual(marks(w), []);
	A.off();
	assert.equal(w.native.bg, "#334455");
	assert.deepEqual(w.native.log, []);
	assert.deepEqual(errors, []);
});

test("window 1: a settings window whose sheet was taken out (close called off) is taken again when the plugin comes back later than 1,5 s (plan v5, 1.C)", () => {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		errors.length = 0;
		const E = env();
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		E.app.setting.close();
		A.off();
		mock.timers.tick(2000);
		assert.equal(w.native.bg, "#101012");
		assert.equal(E.app.setting.modalEl.isConnected, false);
		const B = plugin(E.app);
		assert.equal(w.native.bg, "#00000000", "taken again without the old run's mark");
		B.off();
		assert.equal(w.native.bg, "#101012");
		assert.deepEqual(marks(w), []);
		assert.deepEqual(errors, []);
	} finally {
		mock.timers.reset();
	}
});

test("window 3: a window of notes opened by openPopoutLeaf (openPopout inside) is Obsidian's: taken once (stand 15.12, С5)", () => {
	errors.length = 0;
	const E = env();
	const P = plugin(E.app);
	E.app.workspace.openPopoutLeaf();
	assert.equal(E.opened.length, 1);
	const w = E.opened[0].win;
	assert.equal(E.opened[0].features, "token=abc,background=#00000000,transparent=yes");
	assert.equal(w.native.bg, "#00000000");
	assert.equal(w.document.documentElement.dataset.lgsFill, "#101012");
	P.off();
	assert.equal(w.native.bg, "#101012");
	assert.deepEqual(marks(w), []);
	assert.deepEqual(errors, []);
});

// ---- круг 2, Б6: the settings window whose sheet comes later ----

/** Node's mock timers run in one tick only the timers that were set before it: time goes on in steps of 10 ms here. */
function run(ms) {
	for (let t = 0; t < ms; t += 10) mock.timers.tick(10);
}

/** Node's mock timers around a test; no console errors. */
function withMock(fn) {
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		errors.length = 0;
		fn();
		assert.deepEqual(errors, []);
	} finally {
		mock.timers.reset();
	}
}

test("Б6: the previous settings window is alive and keeps its class; the sheet comes into the new one in 300 ms with no second onOpen: the new one is taken, the previous one let go (fails on the old code)", () =>
	withMock(() => {
		const E = env();
		const P = plugin(E.app);
		E.app.setting.open();
		const A = E.opened[0].win;
		assert.equal(A.native.bg, "#00000000");
		E.opts.sheetAfter = 300;
		E.app.setting.open();
		const B = E.opened[1].win;
		assert.equal(B.native.bg, "#00000000", "the previous settings window is no answer: the new one keeps its fill for now");
		run(400);
		assert.ok(P.added.includes(B.document), "the new window is served");
		assert.equal(P.added.includes(A.document), false, "the previous one is let go");
		assert.ok(B.document.documentElement.dataset.lgsOwner, "the new window is taken");
		assert.equal(A.native.bg, "#101012", "the previous one has its fill back");
		assert.deepEqual(marks(A), []);
		run(3000);
		assert.equal(B.native.bg, "#00000000");
		assert.equal(B.native.log.includes("bg #101012"), false, "its fill never went back");
		P.off();
		assert.equal(B.native.bg, "#101012");
	}));

test("Б6: the class is-popout-modal comes on the 2nd frame: the document is given to the parts only then, and the window is taken (fails on the old code)", () =>
	withMock(() => {
		const E = env();
		const B = makeWin({ body: ["theme-dark"] });
		E.plan.push(B);
		setTimeout(() => B.document.body.classList.add("is-popout-modal"), 32);
		const P = plugin(E.app);
		E.app.setting.open();
		assert.equal(P.added.includes(B.document), false, "not given before the class");
		run(150);
		assert.ok(P.added.includes(B.document), "given once the class is there");
		assert.ok(B.document.documentElement.dataset.lgsOwner, "and taken");
		run(3000);
		assert.equal(B.native.bg, "#00000000");
		P.off();
		assert.equal(B.native.bg, "#101012");
	}));

test("Б6: settings open before the plugin, the sheet comes into its window 300 ms after the start: the window is taken (fails on the old code)", () =>
	withMock(() => {
		const E = env();
		const B = makeWin();
		E.app.setting.modalEl = { ownerDocument: globalThis.document, isConnected: true };
		setTimeout(() => {
			E.app.setting.modalEl = { ownerDocument: B.document, isConnected: true };
		}, 300);
		const P = plugin(E.app);
		assert.equal(B.native.bg, "#101012");
		run(400);
		assert.equal(B.native.bg, "#00000000", "taken");
		assert.equal(B.document.documentElement.dataset.lgsFill, "#101012");
		P.off();
		assert.equal(B.native.bg, "#101012");
		assert.deepEqual(marks(B), []);
	}));

test("Б6: onClose or the plugin off while the settings window is looked for: the looking stops", () => {
	for (const how of ["close", "off"]) {
		withMock(() => {
			const E = env();
			let reads = 0;
			let sheet = { ownerDocument: globalThis.document, isConnected: true };
			Object.defineProperty(E.app.setting, "modalEl", {
				configurable: true,
				get: () => {
					reads++;
					return sheet;
				},
				set: (v) => {
					sheet = v;
				},
			});
			E.opts.sheetAfter = Infinity;
			const P = plugin(E.app);
			E.app.setting.open();
			const at = reads;
			run(300);
			assert.ok(reads > at, "looked for while open");
			if (how === "close") E.app.setting.close();
			else P.off();
			const after = reads;
			run(3000);
			assert.equal(reads, after, `${how}: no more looking`);
			if (how === "close") P.off();
		});
	}
});

test("Б6: the previous settings window closed through onClose, then a new opening while Obsidian still uses the previous document: no answer, the new window keeps its fill (fails on the old code)", () =>
	withMock(() => {
		const E = env();
		const P = plugin(E.app);
		E.app.setting.open();
		const A = E.opened[0].win;
		E.app.setting.close();
		run(1000);
		assert.equal(P.added.includes(A.document), false, "the previous window let go at its close");
		E.opts.sheetAfter = 300;
		E.app.setting.open();
		const B = E.opened[1].win;
		assert.equal(B.native.bg, "#00000000", "the previous document is no answer");
		run(400);
		assert.ok(B.document.documentElement.dataset.lgsOwner, "taken when the sheet came");
		run(3000);
		assert.equal(B.native.log.includes("bg #101012"), false);
		P.off();
		assert.equal(B.native.bg, "#101012");
	}));

test("Б6 (regression): a window of another plugin with is-popout-modal gets its fill back at once; a window not taken within 2 s gets it back once", () =>
	withMock(() => {
		const E = env({ foreignFirst: true });
		const P = plugin(E.app);
		E.plan.push(makeWin());
		E.app.setting.open();
		assert.ok(E.foreign.document.body.classList.contains("is-popout-modal"));
		assert.equal(E.foreign.native.bg, "#223344", "at once");
		P.off();
		const E2 = env();
		E2.opts.sheetAfter = Infinity;
		const Q = plugin(E2.app);
		E2.app.setting.open();
		const w = E2.opened[0].win;
		run(L.CLAIM_MS + 3000);
		assert.equal(w.native.bg, "#101012");
		assert.equal(w.native.log.filter((x) => x === "bg #101012").length, 1, "once");
		Q.off();
	}));

// ---- круг 2, П4: our dragging of the window (ownDrag) ----

const count = (t, type) => t.l.get(type)?.size ?? 0;
const DRAG_TYPES = ["pointermove", "pointerdown", "pointerup", "pointercancel", "lostpointercapture", "dblclick"];

/** The settings window with its sheet's box, so a press at y < 56 is in the top strip. */
function dragEnv({ before } = {}) {
	const E = env();
	const w = makeWin();
	if (before) before(w);
	w.document.querySelector = (sel) => (sel.includes("modal-content") ? { getBoundingClientRect: () => ({ left: 0, top: 0, right: 900, bottom: 700, width: 900, height: 700 }) } : null);
	E.plan.push(w);
	const caps = [];
	const target = {
		closest: () => null,
		setPointerCapture: (id) => caps.push(`set ${id}`),
		releasePointerCapture: (id) => caps.push(`release ${id}`),
	};
	const ev = (o) => ({ button: 0, buttons: 1, clientX: 100, clientY: 10, screenX: 200, screenY: 120, pointerId: 1, target, preventDefault() {}, ...o });
	// An exception out of a listener is what the old code let through: the test goes on and looks at what is left.
	const fire = (on, type, o) => {
		try {
			on.fire(type, ev(o));
		} catch {
			// counted by what follows
		}
	};
	return { E, w, caps, target, ev, fire };
}
const boundsCount = (w) => w.native.log.filter((x) => x === "bounds").length;

test("П4, И11: a failure while our dragging is set up: the window is not taken, its fill is back, no listener of the part or class of the dragging is left; the plugin off then changes nothing (fails before the fix)", () =>
	withMock(() => {
		const { E, w } = dragEnv({
			before: (win) => {
				let n = 0;
				const add = win.addEventListener.bind(win);
				win.addEventListener = (t, f) => {
					if (t === "resize" && ++n === 2) throw new Error("fail");
					add(t, f);
				};
			},
		});
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		for (const t of DRAG_TYPES) assert.equal(count(doc, t), 0, `no ${t} listener`);
		assert.equal(count(doc.documentElement, "mouseleave"), 0);
		assert.equal(count(w, "blur"), 0);
		assert.equal(count(w, "resize"), 0, "not the part's own either (итоговая проверка, И11)");
		assert.equal(count(w, "beforeunload"), 0);
		assert.equal(count(doc, "click"), 0);
		assert.equal(doc.body.classList.contains("lg-own-drag"), false);
		assert.equal(w.native.bg, "#101012");
		assert.equal(doc.documentElement.dataset.lgsOwner, undefined);
		const log = w.native.log.length;
		const look = [...doc.body.classList.s].join(" ");
		P.off();
		assert.equal(w.native.log.length, log, "the plugin off: the window is not touched again");
		assert.equal([...doc.body.classList.s].join(" "), look);
	}));

test("П4: isDestroyed throws while the last move is placed at pointerup: the dragging ends, later moves place nothing (fails on the old code)", () =>
	withMock(() => {
		const { E, w, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "pointerdown", {});
		fire(doc, "pointermove", { screenX: 260 });
		run(20);
		const destroyed = w.native.isDestroyed;
		w.native.isDestroyed = () => {
			throw new Error("gone");
		};
		fire(doc, "pointerup", { screenX: 300 });
		w.native.isDestroyed = destroyed;
		const at = boundsCount(w);
		fire(doc, "pointermove", { screenX: 400 });
		run(50);
		assert.equal(boundsCount(w), at, "no placing after the dragging ended");
		P.off();
	}));

test("П4: pointercancel at the screen's edge: the window is not snapped or maximised (fails on the old code)", () =>
	withMock(() => {
		const { E, w, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "pointerdown", {});
		fire(doc, "pointermove", { screenX: 150 });
		run(20);
		const at = boundsCount(w);
		fire(doc, "pointercancel", { screenX: 0, screenY: 500 });
		run(50);
		assert.equal(boundsCount(w), at, "not snapped");
		assert.equal(w.native.log.includes("max"), false);
		P.off();
	}));

test("П4: a move with the main button up ends the dragging; with buttons 1 or 3 it goes on (fails on the old code)", () =>
	withMock(() => {
		const { E, w, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "pointerdown", {});
		fire(doc, "pointermove", { screenX: 250, buttons: 1 });
		run(20);
		let at = boundsCount(w);
		assert.ok(at > 0, "buttons 1: moved");
		fire(doc, "pointermove", { screenX: 280, buttons: 3 });
		run(20);
		assert.ok(boundsCount(w) > at, "buttons 3: moved");
		fire(doc, "pointermove", { screenX: 300, buttons: 0 });
		run(20);
		at = boundsCount(w);
		fire(doc, "pointermove", { screenX: 350, buttons: 1 });
		run(20);
		assert.equal(boundsCount(w), at, "ended: the button was let go outside the window");
		P.off();
	}));

test("П4: the end of the dragging lets the pointer capture go; when that throws, the hot look still goes (fails on the old code)", () =>
	withMock(() => {
		const { E, w, caps, target, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "pointerdown", {});
		fire(doc, "pointermove", { screenX: 250 });
		run(20);
		fire(doc, "pointerup", { screenX: 250 });
		assert.deepEqual(caps, ["set 1", "release 1"]);
		fire(doc, "pointermove", { buttons: 0 });
		assert.ok(doc.body.classList.contains("lgs-drag-hot"), "over the free strip");
		target.releasePointerCapture = () => {
			throw new Error("no capture");
		};
		fire(doc, "pointerdown", {});
		fire(doc, "pointerup", {});
		assert.equal(doc.body.classList.contains("lgs-drag-hot"), false);
		P.off();
	}));

test("П4: a second press with another pointer while dragging does not take the capture (fails on the old code)", () =>
	withMock(() => {
		const { E, w, caps, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "pointerdown", {});
		fire(doc, "pointerdown", { pointerId: 2, screenX: 500 });
		assert.deepEqual(caps, ["set 1"]);
		fire(doc, "pointerup", { pointerId: 2, screenX: 0, screenY: 500 });
		assert.equal(w.native.bounds, undefined, "another pointer's let-go does not end or snap the dragging");
		fire(doc, "pointermove", { screenX: 260 });
		run(20);
		assert.equal(w.native.bounds.x, 160, "the first pointer still drags");
		P.off();
	}));

test("П4: the plugin off while dragging: no listener of the dragging, no frame, no timer of the restore left", () =>
	withMock(() => {
		const { E, w, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "dblclick", {});
		assert.ok(w.native.log.includes("max"));
		w.native.isMaximized = () => true;
		fire(doc, "dblclick", {});
		w.native.isMaximized = () => false;
		fire(doc, "pointerdown", {});
		fire(doc, "pointermove", { screenX: 260 });
		P.off();
		const at = boundsCount(w);
		run(1000);
		assert.equal(boundsCount(w), at, "no frame and no restore timer");
		for (const t of DRAG_TYPES) assert.equal(count(doc, t), 0, `no ${t} listener`);
		assert.equal(count(doc.documentElement, "mouseleave"), 0);
		assert.equal(count(w, "blur") + count(w, "resize"), 0);
	}));

test("П4 (regression): a plain drag, a snap to the left edge, a double press, and a screen that cannot be asked", () =>
	withMock(() => {
		const { E, w, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "pointerdown", {});
		fire(doc, "pointermove", { screenX: 260, screenY: 150 });
		run(20);
		assert.deepEqual(w.native.bounds, { x: 160, y: 130, width: 900, height: 700 });
		fire(doc, "pointerup", { screenX: 0, screenY: 500 });
		assert.deepEqual(w.native.bounds, { x: 0, y: 0, width: 960, height: 1040 }, "the left half");
		fire(doc, "dblclick", {});
		assert.ok(w.native.log.includes("max"));
		const screen = globalThis.require("@electron/remote").screen;
		const remote = globalThis.require;
		globalThis.require = (m) =>
			m === "@electron/remote"
				? {
						...remote(m),
						screen: {
							getDisplayNearestPoint: () => {
								throw new Error("no screen");
							},
						},
					}
				: remote(m);
		void screen;
		P.off();
		const Q = plugin(E.app);
		const d2 = makeWin();
		d2.document.querySelector = doc.querySelector;
		E.plan.push(d2);
		E.app.setting.open();
		fire(d2.document, "pointerdown", {});
		fire(d2.document, "pointermove", { screenX: 230 });
		run(20);
		assert.equal(d2.native.bounds.x, 130, "moved with the page's own scale");
		fire(d2.document, "pointerup", { screenX: 0, screenY: 500 });
		assert.deepEqual(d2.native.bounds, { x: -100, y: 480, width: 900, height: 700 }, "placed under the mouse, no snap without the screen");
		Q.off();
		globalThis.require = remote;
	}));

// ---- круг 2, DeepSeek 3 ----

test("DeepSeek 3: the new run cannot take a window the old run still has: the window keeps its see-through look until the old run gives it back (fails on the old code)", () =>
	withMock(() => {
		const E = env();
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		w.fire("beforeunload");
		A.off();
		run(300);
		w.native.failSee = 1;
		const at = w.native.log.length;
		const B = plugin(E.app);
		assert.ok(clear(w), "the look stays: the window is still see-through");
		// The failed try itself set the backdrop it already had ("none"); after the failure nothing is put back over the old run.
		assert.deepEqual(w.native.log.slice(at).filter((x) => x !== "mat none"), [], "the native window is not given back by the new run");
		assert.equal(w.native.mat, "none");
		assert.equal(w.native.bg, "#00000000");
		run(1500);
		assert.equal(clear(w), false, "gone with the old run's give-back");
		assert.equal(w.native.bg, "#101012");
		B.off();
	}));

// ---- Итоговая проверка кода, круг 1 («план исправлений итоговой проверки 1 v3.md»): окно настроек ----

test("И8: the window is gone at pointerup: the dragging ends, the capture is let go, a new press starts a dragging (fails before the fix)", () =>
	withMock(() => {
		const { E, w, caps, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "pointerdown", {});
		fire(doc, "pointermove", { screenX: 260 });
		run(20);
		w.native.destroyed = true;
		fire(doc, "pointerup", { screenX: 300 });
		assert.deepEqual(caps, ["set 1", "release 1"]);
		w.native.destroyed = false;
		fire(doc, "pointerdown", {});
		assert.deepEqual(caps, ["set 1", "release 1", "set 1"], "a new dragging");
		P.off();
	}));

test("И9: a restore, then a dragging at once: the second placing of the restore does not put the window back (fails before the fix)", () =>
	withMock(() => {
		const { E, w, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "dblclick", {});
		w.native.isMaximized = () => true;
		fire(doc, "dblclick", {});
		w.native.isMaximized = () => false;
		assert.equal(w.native.bounds.x, 100, "restored");
		fire(doc, "pointerdown", { screenY: 150 });
		fire(doc, "pointermove", { screenX: 260, screenY: 150 });
		run(20);
		fire(doc, "pointerup", { screenX: 260, screenY: 150 });
		assert.equal(w.native.bounds.x, 160);
		run(400);
		assert.equal(w.native.bounds.x, 160, "stays where it was dragged");
		P.off();
	}));

/** setTimeout of the main window counted while live, by delay (under mock timers). */
function liveTimers() {
	const st = globalThis.setTimeout;
	const ct = globalThis.clearTimeout;
	const live = new Map();
	globalThis.setTimeout = (f, ms, ...a) => {
		const id = st(() => {
			live.delete(id);
			f(...a);
		}, ms);
		live.set(id, ms);
		return id;
	};
	globalThis.clearTimeout = (id) => {
		live.delete(id);
		ct(id);
	};
	return {
		of: (ms) => [...live.values()].filter((v) => v === ms).length,
		restore() {
			globalThis.setTimeout = st;
			globalThis.clearTimeout = ct;
		},
	};
}

/** An earlier run still has the closing window; a new run cannot take it (`breakIt`): what the earlier run had stays. */
function priorOwnerKept(breakIt) {
	withMock(() => {
		const E = env();
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		w.fire("beforeunload");
		A.off();
		run(300);
		const body = w.document.body.classList;
		// The maximised look as the window had it: the new run's own look check would take it off (900 px is not the screen).
		body.add("lg-pop-max");
		breakIt(w);
		const at = w.native.log.length;
		const T = liveTimers();
		let B;
		try {
			B = plugin(E.app);
			assert.equal(T.of(L.CLOSE_CHECK_MS), 0, "the new run's close check is taken off with it");
		} finally {
			T.restore();
		}
		assert.ok(body.contains("lg-pop-clear"), "the earlier run's look stays");
		assert.ok(body.contains("lg-pop-max"), "the maximised look as it was");
		assert.deepEqual(w.native.log.slice(at).filter((x) => x !== "mat none"), [], "the native window is not given back by the new run");
		B.off();
		assert.ok(body.contains("lg-pop-clear"), "the new run off: the look still stays");
		assert.ok(body.contains("lg-pop-max"));
		run(1500);
		assert.equal(clear(w), false, "gone with the earlier run's give-back");
		assert.equal(w.native.bg, "#101012");
	});
}

test("И10: the window cannot be reached by the new run (no require): the earlier run keeps its look (fails before the fix)", () =>
	priorOwnerKept((w) => {
		w.require = undefined;
	}));

test("И10: the window's fill cannot be told (getBackgroundColor throws): the earlier run keeps its look (fails before the fix)", () =>
	priorOwnerKept((w) => {
		delete w.document.documentElement.dataset.lgsFill;
		w.native.getBackgroundColor = () => {
			throw new Error("no fill");
		};
	}));

test("И10: the taking fails half way: the earlier run keeps its look, the maximised one too (fails before the fix)", () =>
	priorOwnerKept((w) => {
		w.native.failSee = 1;
	}));

// ---- Итоговая проверка кода 2 («план исправлений итоговой проверки 2.md») ----

test("К2: a window nobody has, maximised, that cannot be reached: its maximised look stays, it is not see-through (fails before the fix)", () =>
	withMock(() => {
		const E = env();
		const w = makeWin({ require: false });
		w.document.body.classList.add("lg-pop-max");
		E.plan.push(w);
		const P = plugin(E.app);
		E.app.setting.open();
		assert.ok(w.document.body.classList.contains("lg-pop-max"));
		assert.equal(clear(w), false);
		P.off();
		run(2500);
	}));

test("К3: a failure early in the taking (the window's resize listener): the look as before (its maximised look too), no listener of the part, the plugin off changes nothing (fails before the fix)", () => {
	const { E, w } = dragEnv({
		before: (win) => {
			// Maximised before: the part's own look check takes it off (900 px is not the screen) right before the failure.
			win.document.body.classList.add("lg-pop-max");
			const add = win.addEventListener.bind(win);
			win.addEventListener = (t, f) => {
				if (t === "resize") throw new Error("fail");
				add(t, f);
			};
		},
	});
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		const P = plugin(E.app);
		try {
			E.app.setting.open();
		} catch {
			// the failure goes on up, as before
		}
		const doc = w.document;
		assert.equal(clear(w), false);
		assert.equal(doc.body.classList.contains("lg-pop-max"), true, "as it was before");
		assert.equal(count(w, "beforeunload"), 0);
		assert.equal(count(doc, "click"), 0);
		const look = [...doc.body.classList.s].join(" ");
		P.off();
		assert.equal([...doc.body.classList.s].join(" "), look);
		run(2500);
	} finally {
		mock.timers.reset();
	}
});

test("К4: the fill cannot be given back: the backdrop is given back all the same (fails before the fix)", () =>
	withMock(() => {
		const E = env();
		const P = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		assert.equal(w.native.mat, "none");
		w.native.setBackgroundColor = () => {
			throw new Error("no fill");
		};
		P.off();
		assert.equal(w.native.mat, "auto");
	}));

test("К4: the taking fails and the fill cannot be put back: the backdrop is put back all the same (fails before the fix)", () =>
	withMock(() => {
		const E = env();
		const w = makeWin();
		w.native.setBackgroundColor = () => {
			throw new Error("no fill");
		};
		E.plan.push(w);
		const P = plugin(E.app);
		E.app.setting.open();
		assert.equal(w.native.mat, "auto");
		assert.equal(clear(w), false);
		P.off();
		run(2500);
	}));

test("Д2: a new run that fails on a window an earlier run has leaves no fill mark of its own: the earlier run gives Obsidian's fill back (fails before the fix)", () =>
	withMock(() => {
		const E = env();
		const A = plugin(E.app);
		E.app.setting.open();
		const w = E.opened[0].win;
		w.fire("beforeunload");
		A.off();
		run(300);
		delete w.document.documentElement.dataset.lgsFill;
		w.native.failSee = 1;
		const B = plugin(E.app);
		assert.equal(w.document.documentElement.dataset.lgsFill, undefined);
		run(1500);
		assert.equal(w.native.bg, "#101012");
		B.off();
	}));

test("Д3: a restore, the window maximised from outside, a double press back: the restore's second placing does not move it (fails before the fix)", () =>
	withMock(() => {
		const { E, w, fire } = dragEnv();
		const P = plugin(E.app);
		E.app.setting.open();
		const doc = w.document;
		fire(doc, "dblclick", {});
		w.native.isMaximized = () => true;
		fire(doc, "dblclick", {});
		w.native.isMaximized = () => true;
		fire(doc, "dblclick", {});
		w.native.isMaximized = () => false;
		const at = boundsCount(w);
		run(400);
		assert.equal(boundsCount(w), at);
		P.off();
	}));

// ---- Итоговая проверка кода 3 («план исправлений итоговой проверки 3.md») ----

test("К3а: a failure early in the taking of a window our window.open made see-through: its fill is given back (fails before the fix)", () => {
	const E = env();
	const w = makeWin();
	const add = w.addEventListener.bind(w);
	w.addEventListener = (t, f) => {
		if (t === "resize") throw new Error("fail");
		add(t, f);
	};
	E.plan.push(w);
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		const P = plugin(E.app);
		try {
			E.app.setting.open();
		} catch {
			// the failure goes on up, as before
		}
		assert.equal(w.native.bg, "#101012", "the fill Obsidian asked for");
		assert.equal(clear(w), false);
		P.off();
		run(2500);
		assert.equal(w.native.bg, "#101012");
	} finally {
		mock.timers.reset();
	}
});
