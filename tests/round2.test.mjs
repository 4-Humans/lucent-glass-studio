// 0.9.1, круг 2 ревью кода: тесты плана «план исправлений круга 2 v4.md» (хранилище). — Claude, 15.12.2026
// «(fails on the old code)» — the test reproduces the bug and was run on the code before the fix; «(regression)» — a check
// of a new API, an ordinary path or compatibility.
import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

globalThis.window = globalThis;
const L = await import("./core.bundle.mjs");

const tick = () => new Promise((r) => setImmediate(r));
/** The promises of the store and of the fake host run to their end (real setImmediate, not mocked). */
async function flush() {
	for (let i = 0; i < 6; i++) await tick();
}
/**
 * Time goes on by `ms` under Node's mock timers (итоговая проверка, И15: no real time in these tests): in steps of 1 ms,
 * the promises run after each step, so a timer set during a step fires in its own time.
 */
async function wait(ms) {
	await flush();
	for (let t = 0; t < ms; t++) {
		mock.timers.tick(1);
		await flush();
	}
}
// Every test here runs on mock timers (setTimeout and Date); at its end no timer of the code is left (И15).
let liveAtEnd = null;
beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"] });
	liveAtEnd = trackTimers();
});
afterEach(() => {
	const n = liveAtEnd.live;
	liveAtEnd.restore();
	mock.timers.reset();
	assert.equal(n, 0, "no live timer left at the end of the test");
});
const QUICK = { checkFor: 60, checkEvery: 10, confirmAfter: 30 };
const OKFILE = () => ({ schema: 1, common: {}, dark: { view: "v1-dark", values: {} }, light: { view: "v1-light", values: {} } });
const EXPORT = (f = OKFILE()) => JSON.stringify({ app: "lucent-glass-studio", ...f });

function deferred() {
	let resolve;
	const promise = new Promise((r) => (resolve = r));
	return { promise, resolve };
}

function toText(v) {
	if (v === null || v === undefined) return null;
	if (v === "THROW") return '{"schema": 1, "com';
	if (typeof v === "string") return v;
	return JSON.stringify(v, null, 2);
}

/** data.json as one raw text, with the host API of 0.9.1. */
function fakeHost(initial) {
	let text = toText(initial);
	const h = {
		get text() {
			return text;
		},
		set text(v) {
			text = v;
		},
		get file() {
			if (text === null) return null;
			try {
				return JSON.parse(text);
			} catch {
				return "THROW";
			}
		},
		set file(v) {
			text = toText(v);
		},
		writes: [],
		creates: 0,
		copies: [],
		local: {},
		fail: false,
		readFail: 0,
		async read() {
			if (h.readFail > 0) {
				h.readFail--;
				throw new Error("disk busy");
			}
			return text;
		},
		async writeOver(base, t) {
			if (h.fail) throw new Error("disk");
			if (text === null) throw new L.NoFile();
			if (text !== base) throw new L.FileChanged();
			h.writes.push(JSON.parse(t));
			text = t;
		},
		async create(t) {
			h.creates++;
			if (h.fail) throw new Error("disk");
			if (text !== null) return false;
			h.writes.push(JSON.parse(t));
			text = t;
			return true;
		},
		async keep(prefix, t) {
			h.copies.push({ prefix, text: t });
			return `${prefix}-${h.copies.length}.json`;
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

/** Live timers made by the code under test (setTimeout not yet fired or cleared). */
function trackTimers() {
	const st = globalThis.setTimeout;
	const ct = globalThis.clearTimeout;
	const live = new Set();
	globalThis.setTimeout = (fn, ms, ...a) => {
		const id = st(() => {
			live.delete(id);
			fn(...a);
		}, ms);
		live.add(id);
		return id;
	};
	globalThis.clearTimeout = (id) => {
		live.delete(id);
		ct(id);
	};
	return {
		get live() {
			return live.size;
		},
		restore() {
			globalThis.setTimeout = st;
			globalThis.clearTimeout = ct;
		},
	};
}

/** «Загрузить из файла» as one step: the load and its write (Б4 п. 1а); the code before it did the two from io.ts. */
async function loadFile(s, text) {
	if (s.loadFile) return s.loadFile(text);
	const r = await s.importJson(text);
	if (r === "ok") await s.flush();
	return r;
}

/** The line «не сохранено» the settings show; the code before it had one line only (waiting and cannot write). */
function lineOf(s) {
	if ("unsavedLine" in s) return s.unsavedLine;
	return s.waiting && !s.canWrite ? "unsaved" : null;
}

/** The n-th read of data.json from now on (1-based) finds `v` there (Sync wrote it right before). */
function onRead(h, n, v) {
	const read = h.read;
	let i = 0;
	h.read = async () => {
		i++;
		if (i === n) h.file = v;
		return read();
	};
}

// ---- Б1 ----

test("Б1: the plugin is turned off while «Записать заново» writes: a change made meanwhile is written after it (fails on the old code)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	assert.equal(s.canRewrite, true);
	const over = h.writeOver;
	const gate = deferred();
	h.writeOver = async (b, t) => {
		h.writeOver = over;
		await gate.promise;
		return over(b, t);
	};
	const T = trackTimers();
	try {
		const r = s.rewriteBroken();
		await tick();
		await tick();
		s.set("lessMotion", "dark", true);
		void s.flush();
		s.stop();
		gate.resolve();
		assert.equal(await r, "ok");
		await wait(10);
		assert.equal(h.file.common.lessMotion, true, "the change is in the file");
		assert.equal(T.live, 0, "no timers left");
	} finally {
		T.restore();
	}
});

test("Б1: turned off while the button finds the file changed by Sync: the change goes on top of Sync's file (fails on the old code)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	const sync = OKFILE();
	sync.dark.view = "v2-dark";
	const gate = deferred();
	h.writeOver = async () => {
		await gate.promise;
		h.file = sync;
		throw new L.FileChanged();
	};
	const r = s.rewriteBroken();
	await tick();
	await tick();
	s.set("lessMotion", "dark", true);
	void s.flush();
	s.stop();
	h.writeOver = async (b, t) => {
		if (h.text !== b) throw new L.FileChanged();
		h.writes.push(JSON.parse(t));
		h.text = t;
	};
	gate.resolve();
	assert.equal(await r, "changed");
	await wait(10);
	assert.equal(h.file.dark.view, "v2-dark", "Sync's file is kept");
	assert.equal(h.file.common.lessMotion, true, "the change is on top");
});

test("Б1: turned off while the file is damaged and the button was not pressed: nothing is written (regression)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	s.set("lessMotion", "dark", true);
	await s.flush();
	s.stop();
	await wait(20);
	assert.equal(h.writes.length, 0);
	assert.equal(h.creates, 0);
});

// ---- Б2 ----

test("Б2: a file of the wrong build is damaged, not «whole» (fails on the old code)", () => {
	const bad = [
		{ schema: "2", common: {} },
		{ schema: null },
		{ schema: 1.5 },
		{ schema: -1 },
		{ schema: 1, common: [] },
		{ schema: 1, dark: "damaged" },
		{ schema: 1, light: false },
		{ schema: 1, dark: { view: "v1-dark", values: [] } },
		{ schema: 1, light: { view: 5, values: {} } },
	];
	for (const f of bad) assert.equal(L.parseShared(f).status, "broken", JSON.stringify(f));
});

test("Б2: whole files stay whole (regression)", () => {
	for (const f of [{}, { common: { lessMotion: true } }, { schema: 0 }, { schema: 1 }, { schema: 1, future: { a: 1 } }, OKFILE(), L.emptyShared()]) {
		assert.equal(L.parseShared(f).status, "ok", JSON.stringify(f));
	}
	assert.equal(L.parseText(JSON.stringify(L.emptyShared())).status, "ok");
});

test("Б2: such a file is checked, found damaged, copied, and never written over (fails on the old code)", async () => {
	const h = fakeHost('{"schema":"2","common":[],"dark":"damaged","light":false}');
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	assert.equal(s.status, "checking");
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(h.copies.length, 1);
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.writes.length, 0);
	assert.equal(h.creates, 0);
	s.stop();
});

test("Б2: values this version does not understand stay in data.json; the settings show advice or the nearest value (fails on the old code)", async () => {
	const f = OKFILE();
	f.common.lessMotion = "yes";
	f.common.fieldDim = 40; // a setting of the sides, in common
	f.common.future = { a: 1 };
	f.dark.view = "v9-dark";
	f.dark.values.fieldDim = 500;
	const h = fakeHost(f);
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	assert.equal(s.status, "ok");
	assert.equal(s.stored("lessMotion", "dark"), undefined, "advice in the settings");
	assert.equal(s.stored("fieldDim", "dark"), 90, "the nearest value in the settings");
	assert.equal(s.view("dark"), "v1-dark", "advice for the look");
	s.set("showHints", "dark", false);
	await s.flush();
	assert.equal(h.file.common.showHints, false);
	assert.equal(h.file.common.lessMotion, "yes");
	assert.equal(h.file.common.fieldDim, 40);
	assert.deepEqual(h.file.common.future, { a: 1 });
	assert.equal(h.file.dark.view, "v9-dark");
	assert.equal(h.file.dark.values.fieldDim, 500);
	s.stop();
});

test("Б2: a newer file of any build is read safely and never written (regression; passes on the old code)", async () => {
	const h = fakeHost({ schema: 2, common: [], dark: "new-format" });
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	assert.equal(s.status, "newer");
	assert.equal(s.view("dark"), "v1-dark");
	assert.equal(s.stored("fieldDim", "dark"), undefined);
	assert.equal(s.stored("lessMotion", "dark"), undefined);
	assert.equal(s.canWrite, false);
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.writes.length, 0);
	s.stop();
});

test("Б2: the saved file leaves out what this version does not understand, says so, and loads back (regression)", async () => {
	const f = OKFILE();
	f.common.lessMotion = "yes";
	f.common.showHints = false;
	f.common.future = 7;
	f.dark.view = "v9-dark";
	f.dark.values.fieldDim = 500;
	f.light.values.fieldDim = 30;
	delete f.light.view;
	const h = fakeHost(f);
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	const out = s.exportData();
	assert.equal(out.partial, true);
	const e = JSON.parse(out.text);
	assert.equal(e.common.lessMotion, undefined);
	assert.equal(e.common.showHints, false);
	assert.equal(e.common.future, 7);
	assert.equal(e.dark.view, "v1-dark");
	assert.equal(e.dark.values.fieldDim, undefined);
	assert.equal(e.light.view, "v1-light");
	assert.equal(e.light.values.fieldDim, 30);
	assert.equal(L.isWholeExport(e), true);
	assert.equal(h.file.common.lessMotion, "yes", "data.json itself is not changed");
	const t = fakeHost(OKFILE());
	const s2 = new L.Store(t, 0, QUICK);
	await s2.load();
	assert.equal(await loadFile(s2, out.text), "ok");
	assert.equal(s2.stored("showHints", "dark"), false);
	// Everything understood: nothing left out.
	const s3 = new L.Store(fakeHost(OKFILE()), 0, QUICK);
	await s3.load();
	assert.equal(s3.exportData().partial, false);
	s.stop();
	s2.stop();
	s3.stop();
});

// ---- Б3 ----

test("Б3: Sync puts back our earlier text before Obsidian reported our writes: the next write keeps it (fails on the old code)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	h.text = A; // Sync: the real A again, no reports yet
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.file.common.showHints, undefined, "A's value is kept");
	assert.equal(h.file.common.lessMotion, true);
	s.stop();
});

test("Б3: a late report of our write while the file is the last one: nothing is taken, then or later (regression)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let taken = 0;
	s.onTaken = () => taken++;
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	const B = h.text;
	h.text = A;
	assert.equal(await s.loadExternal(), false);
	h.text = B;
	await wait(80);
	assert.equal(taken, 0);
	assert.equal(s.stored("showHints", "dark"), false);
	s.stop();
});

test("Б3: our earlier text stays on disk after the wait: it is taken, once (fails on the old code)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let taken = 0;
	s.onTaken = () => taken++;
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	h.text = A;
	assert.equal(await s.loadExternal(), false, "not at once");
	await wait(80);
	assert.equal(taken, 1);
	assert.equal(s.stored("showHints", "dark"), undefined);
	s.stop();
});

test("Б3: after the wait the file is another one: that one is taken the usual way (fails on the old code)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	h.text = A;
	assert.equal(await s.loadExternal(), false);
	const C = OKFILE();
	C.light.view = "v2-light";
	h.file = C;
	await wait(80);
	assert.equal(s.view("light"), "v2-light");
	assert.equal(s.view("dark"), "v1-dark");
	s.stop();
});

test("Б3: a write of ours after the late report: the old wait takes nothing (regression)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let taken = 0;
	s.onTaken = () => taken++;
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	h.text = A;
	await s.loadExternal();
	s.set("lessMotion", "dark", true);
	await s.flush();
	const after = h.text;
	await wait(80);
	assert.equal(h.text, after);
	assert.equal(taken, 1, "only the write took A in");
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(h.file.common.showHints, undefined);
	s.stop();
});

test("Б3: the wait ends while our write is on its way: the file is read after it (fails on the old code)", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.onMissed = () => void s.loadExternal();
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	h.text = A;
	await s.loadExternal();
	// Our write goes and stays on its way past the end of the wait; Sync writes C right after it, unreported.
	const over = h.writeOver;
	const gate = deferred();
	h.writeOver = async (b, t) => {
		h.writeOver = over;
		await over(b, t);
		await gate.promise;
	};
	s.set("lessMotion", "dark", true);
	const w = s.flush();
	await wait(60);
	const C = OKFILE();
	C.light.view = "v2-light";
	h.file = C;
	gate.resolve();
	await w;
	await wait(10);
	assert.equal(s.view("light"), "v2-light", "C is read and taken");
	s.stop();
});

test("Б3: turned off during the wait or during its read: nothing is taken, no timers (regression)", async () => {
	const T = trackTimers();
	try {
		for (const during of ["wait", "read"]) {
			const h = fakeHost(null);
			const s = new L.Store(h, 100000, QUICK);
			await s.load();
			let taken = 0;
			s.onTaken = () => taken++;
			s.setView("dark", "v2-dark");
			await s.flush();
			const A = h.text;
			s.set("showHints", "dark", false);
			await s.flush();
			h.text = A;
			await s.loadExternal();
			if (during === "read") {
				const read = h.read;
				const gate = deferred();
				h.read = async () => {
					await gate.promise;
					return read();
				};
				await wait(50);
				s.stop();
				gate.resolve();
			} else s.stop();
			await wait(60);
			assert.equal(taken, 0, during);
			assert.equal(T.live, 0, during);
		}
	} finally {
		T.restore();
	}
});

// ---- Б4 ----

/** A load whose own write finds Sync's new file, whose copy cannot be made: the load is called off. */
function syncFile(mark = "showHints") {
	const f = OKFILE();
	f.common[mark] = false;
	return f;
}

function noCopyOf(h, mark = '"showHints": false') {
	const keep = h.keep;
	h.keep = async (p, t) => {
		if (t.includes(mark)) throw new Error("no room");
		return keep(p, t);
	};
}

test("Б4: a load called off: the change made before it goes on top of Sync's file, nothing of the load (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	const imp = OKFILE();
	imp.common.lessMotion = false;
	imp.dark.view = "v2-dark";
	noCopyOf(h);
	onRead(h, 3, syncFile());
	assert.equal(await loadFile(s, EXPORT(imp)), "ok");
	await s.flush();
	assert.equal(s.importLost, true);
	assert.equal(h.file.common.showHints, false, "Sync's file");
	assert.equal(h.file.common.lessMotion, true, "the change before the load");
	assert.equal(h.file.dark.view, "v1-dark", "nothing of the load");
	s.stop();
});

test("Б4: changes before and after the load both go on top; the same setting gets the later value (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	s.set("fieldDim", "dark", 10);
	const imp = OKFILE();
	imp.dark.view = "v2-dark";
	imp.dark.values.fieldDim = 50;
	const keep = h.keep;
	h.keep = async (p, t) => {
		if (t.includes('"showHints": false')) {
			s.set("fieldDim", "dark", 20);
			s.setView("light", "v1-white");
			throw new Error("no room");
		}
		return keep(p, t);
	};
	onRead(h, 3, syncFile());
	assert.equal(await loadFile(s, EXPORT(imp)), "ok");
	await s.flush();
	assert.equal(h.file.common.showHints, false);
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(h.file.dark.values.fieldDim, 20, "the later value");
	assert.equal(h.file.light.view, "v1-white");
	assert.equal(h.file.dark.view, "v1-dark");
	s.stop();
});

test("Б4: Sync changes the file again between the call-off and the next write: the change before the load is not lost (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	const imp = OKFILE();
	imp.common.lessMotion = false;
	noCopyOf(h);
	onRead(h, 3, syncFile());
	const read = h.read;
	let n = 0;
	h.read = async () => {
		n++;
		// After the call-off the write reads again: Sync wrote once more.
		if (n === 5) {
			const f = syncFile();
			f.light.view = "v2-light";
			h.file = f;
		}
		return read();
	};
	assert.equal(await loadFile(s, EXPORT(imp)), "ok");
	await s.flush();
	assert.equal(h.file.light.view, "v2-light");
	assert.equal(h.file.common.lessMotion, true);
	s.stop();
});

test("Б4: a load during a write of an earlier change waits for it; nothing of a load is mixed in (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	const over = h.writeOver;
	const gate = deferred();
	h.writeOver = async () => {
		h.writeOver = over;
		await gate.promise;
		h.file = syncFile();
		throw new L.FileChanged();
	};
	const w = s.flush();
	await tick();
	await tick();
	const imp = OKFILE();
	imp.common.lessMotion = false;
	imp.dark.view = "v2-dark";
	noCopyOf(h);
	const l = loadFile(s, EXPORT(imp));
	// The load is asked for while the earlier write is on its way.
	await wait(5);
	gate.resolve();
	await w;
	await l;
	await s.flush();
	assert.equal(h.file.common.lessMotion, true, "the earlier change is written");
	assert.equal(h.file.dark.view, "v1-dark", "nothing of the load");
	s.stop();
});

test("Б4: two loads, the first one's write held, both called off one after the other: Sync's last file with the change before them (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	const one = OKFILE();
	one.light.view = "v2-light";
	one.common.lessMotion = false;
	const two = OKFILE();
	two.light.view = "v2-light";
	two.common.lessMotion = false;
	// Sync writes f1 right before the first load's write, and right before the second one's a file made over what is on disk
	// then (the change before them is already written there); neither can be copied.
	const f1 = syncFile();
	const no = new Set([JSON.stringify(f1, null, 2)]);
	const keep = h.keep;
	let refused = 0;
	h.keep = async (p, t) => {
		if (no.has(t)) {
			refused++;
			throw new Error("no room");
		}
		return keep(p, t);
	};
	const over = h.writeOver;
	const gate = deferred();
	let loads = 0;
	h.writeOver = async (b, t) => {
		if (t.includes("v2-light") && loads < 2) {
			loads++;
			if (loads === 1) {
				await gate.promise;
				h.file = f1;
			} else {
				const f2 = h.file;
				f2.dark.view = "v2-dark";
				h.file = f2;
				no.add(h.text);
			}
			throw new L.FileChanged();
		}
		return over(b, t);
	};
	const l1 = loadFile(s, EXPORT(one));
	await wait(5);
	const l2 = loadFile(s, EXPORT(two));
	gate.resolve();
	assert.equal(await l1, "ok");
	assert.equal(await l2, "ok");
	await s.flush();
	assert.equal(loads, 2, "both loads reached their write");
	assert.equal(refused, 2, "both were called off: the new file could not be copied");
	assert.equal(s.importLost, true);
	assert.equal(h.file.common.showHints, false, "Sync's file");
	assert.equal(h.file.dark.view, "v2-dark", "Sync's last file");
	assert.equal(h.file.common.lessMotion, true, "the change before them");
	assert.equal(h.file.light.view, "v1-light", "nothing of the loads");
	s.stop();
});

/** The write of a load keeps finding the file changed: it is put off (three tries, then a timer). */
function keepsChanging(h, times = 3) {
	const over = h.writeOver;
	let n = 0;
	h.writeOver = async (b, t) => {
		if (n++ < times) throw new L.FileChanged();
		h.writeOver = over;
		return over(b, t);
	};
}

test("Б4: the first load's write put off, a second load called off: the change before both is written (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	const one = OKFILE();
	one.dark.view = "v2-dark";
	one.common.lessMotion = false;
	keepsChanging(h);
	assert.equal(await loadFile(s, EXPORT(one)), "ok");
	assert.equal(h.writes.length, 0, "put off");
	const two = OKFILE();
	two.light.view = "v2-light";
	two.common.lessMotion = false;
	noCopyOf(h);
	onRead(h, 3, syncFile());
	assert.equal(await loadFile(s, EXPORT(two)), "ok");
	await s.flush();
	assert.equal(h.file.common.showHints, false);
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(h.file.dark.view, "v1-dark");
	assert.equal(h.file.light.view, "v1-light");
	s.stop();
});

test("Б4: a change between two loads is kept too when the second load is called off; the same setting gets the later value (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	s.set("fieldDim", "dark", 10);
	const one = OKFILE();
	one.dark.view = "v2-dark";
	keepsChanging(h);
	assert.equal(await loadFile(s, EXPORT(one)), "ok");
	s.set("fieldDim", "dark", 20);
	s.setView("light", "v1-white");
	const two = OKFILE();
	two.common.lessMotion = false;
	noCopyOf(h);
	onRead(h, 3, syncFile());
	assert.equal(await loadFile(s, EXPORT(two)), "ok");
	await s.flush();
	assert.equal(h.file.common.showHints, false);
	assert.equal(h.file.common.lessMotion, true, "X");
	assert.equal(h.file.light.view, "v1-white", "Y");
	assert.equal(h.file.dark.values.fieldDim, 20, "the value between the loads");
	assert.equal(h.file.dark.view, "v1-dark");
	s.stop();
});

test("Б4: two loads never overlap: the second starts after the first one's write (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const order = [];
	const keep = h.keep;
	h.keep = async (p, t) => {
		order.push("copy");
		return keep(p, t);
	};
	const over = h.writeOver;
	h.writeOver = async (b, t) => {
		order.push("write");
		await wait(5);
		return over(b, t);
	};
	const one = OKFILE();
	one.dark.view = "v2-dark";
	const two = OKFILE();
	two.light.view = "v2-light";
	await Promise.all([loadFile(s, EXPORT(one)), loadFile(s, EXPORT(two))]);
	assert.deepEqual(order, ["copy", "write", "copy", "write"]);
	assert.equal(h.file.light.view, "v2-light");
	assert.equal(h.file.dark.view, "v1-dark");
	s.stop();
});

// ---- Б5 ----

test("Б5: a write waiting in the chain does not make a file while the file is checked (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const read = h.read;
	const gate = deferred();
	h.read = async () => {
		h.read = read;
		await gate.promise;
		return '{"cut';
	};
	s.set("lessMotion", "dark", true);
	const w1 = s.flush();
	s.set("showHints", "dark", false);
	const w2 = s.flush();
	h.text = null;
	gate.resolve();
	await w1;
	await w2;
	assert.equal(h.creates, 0, "no file is made while it is checked");
	assert.equal(s.status, "checking");
	h.file = OKFILE();
	await wait(60);
	await s.flush();
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(h.file.common.showHints, false);
	s.stop();
});

// ---- П5 ----

test("П5: a failed write shows its line; the settings hear once (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let calls = 0;
	s.onStatus = () => calls++;
	s.onWriteError = () => {};
	h.fail = true;
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(lineOf(s), "writeFailed");
	assert.equal(calls, 1);
	s.stop();
});

test("П5: the line stays while the write is tried again; one call when it goes (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let calls = 0;
	s.onStatus = () => calls++;
	s.onWriteError = () => {};
	h.fail = true;
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(calls, 1);
	await s.loadExternal(); // the same file: nothing new
	assert.equal(lineOf(s), "writeFailed");
	const over = h.writeOver;
	const gate = deferred();
	h.writeOver = async (b, t) => {
		await gate.promise;
		return over(b, t);
	};
	const w = s.flush();
	await tick();
	assert.equal(lineOf(s), "writeFailed", "held while the write is on its way");
	gate.resolve();
	await w;
	assert.equal(calls, 1, "a second failure: no new call");
	h.fail = false;
	h.writeOver = over;
	await s.flush();
	assert.equal(lineOf(s), null);
	assert.equal(calls, 2);
	s.stop();
});

test("П5: a failed read before a write shows the line at once; the second makes the file unreadable (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	h.readFail = 1;
	await s.flush();
	assert.equal(lineOf(s), "writeFailed");
	h.readFail = 1;
	await s.loadExternal();
	assert.equal(s.status, "unreadable");
	assert.equal(lineOf(s), "unsaved");
	await s.loadExternal();
	await s.flush();
	assert.equal(h.file.common.lessMotion, true);
	assert.equal(lineOf(s), null);
	s.stop();
});

test("П5: a change over a damaged file shows the damaged line (fails on the old code)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	s.set("lessMotion", "dark", true);
	assert.equal(lineOf(s), "broken");
	s.stop();
});

test("П5: the first change while the file cannot be read tells the settings (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	h.readFail = 1;
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	assert.equal(s.status, "unreadable");
	let calls = 0;
	s.onStatus = () => calls++;
	s.set("lessMotion", "dark", true);
	assert.equal(calls, 1);
	assert.equal(lineOf(s), "unsaved");
	s.stop();
});

test("П5: the button's own failed write is one result, not a second notice (fails on the old code)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	let errors = 0;
	s.onWriteError = () => errors++;
	const err = console.error;
	console.error = () => {};
	try {
		h.writeOver = async () => {
			throw new Error("disk");
		};
		assert.equal(await s.rewriteBroken(), "failed");
		assert.equal(errors, 0);
	} finally {
		console.error = err;
	}
	s.stop();
});

test("П5: the button cannot read the file: failed (regression)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	h.readFail = 1;
	assert.equal(await s.rewriteBroken(), "failed");
	s.stop();
});

test("П5: a load that cannot read the settings file is «locked», not «no copy» (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	h.readFail = 1;
	assert.equal(await s.importJson(EXPORT()), "locked");
	s.stop();
});

test("П5: notices of the button and of a load (regression)", async () => {
	assert.equal(L.rewriteNotice("ok"), "tab.rewrite.done");
	assert.equal(L.rewriteNotice("changed"), "tab.rewrite.changed");
	assert.equal(L.rewriteNotice("failed"), "tab.rewrite.failed");
	assert.equal(L.rewriteNotice("locked"), null);
	const at = (o) => L.importNotice({ importLost: false, pending: false, canWrite: true, writeFailed: false, ...o });
	assert.equal(at({ importLost: true }), "tab.importLost");
	assert.equal(at({}), "io.loaded");
	assert.equal(at({ pending: true, canWrite: false }), "io.loadedUnsaved");
	assert.equal(at({ pending: true, writeFailed: true }), null);
	assert.equal(at({ pending: true }), "io.loadedNotWritten");
	const keys = ["tab.writeFailed", "tab.unsavedBroken", "tab.rewrite.failed", "tab.rewrite.desc", "io.loadedUnsaved", "io.loadedNotWritten", "io.exportPartial", "io.exportNewer"];
	for (const code of ["en", "ru"]) for (const k of keys) assert.ok(L.ALL_LOCALES[code][k]?.trim(), `${code}: ${k}`);
});

// ---- П10 ----

test("П10: stop() takes the write timer away (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 20, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	s.stop();
	await wait(60);
	assert.equal(h.writes.length, 0);
});

test("П10: stop() takes the timer of a put-off write away (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	keepsChanging(h);
	const T = trackTimers();
	try {
		s.set("lessMotion", "dark", true);
		await s.flush();
		assert.equal(h.writes.length, 0);
		s.stop();
		assert.equal(T.live, 0);
	} finally {
		T.restore();
	}
});

test("П10: set, flush, stop: written (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	void s.flush();
	s.stop();
	await wait(10);
	assert.equal(h.file.common.lessMotion, true);
});

// ---- желательные ----

test("DeepSeek 5: a change already written by the write's next try leaves nothing waiting (fails on the old code)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const mine = OKFILE();
	mine.dark.view = "v2-dark";
	const keep = h.keep;
	h.keep = async (p, t) => {
		if (!t.includes('"showHints": false')) return keep(p, t);
		// The copy of Sync's file cannot be made; meanwhile the person changes a setting.
		s.set("lessMotion", "dark", true);
		throw new Error("no room");
	};
	onRead(h, 3, syncFile());
	assert.equal(await loadFile(s, EXPORT(mine)), "ok");
	assert.equal(h.file.common.lessMotion, true, "written by the next try");
	const n = h.writes.length;
	assert.equal(s.unsaved, false, "nothing waits");
	await s.flush();
	assert.equal(h.writes.length, n, "no second write");
	s.stop();
});

test("Codex 6: a copy made for an earlier round of the check decides nothing (fails on the old code)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	const keep = h.keep;
	const gate = deferred();
	let n = 0;
	h.keep = async (p, t) => {
		const name = await keep(p, t);
		if (++n === 1) await gate.promise;
		return name;
	};
	await s.load();
	await wait(150);
	assert.equal(n, 1, "the first copy is being made");
	const A = h.text;
	h.text = '{"other cut';
	await s.loadExternal();
	assert.equal(s.status, "checking");
	h.text = A;
	await s.loadExternal();
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(s.copyName, "data.broken-2.json");
	gate.resolve();
	await wait(10);
	assert.equal(s.copyName, "data.broken-2.json", "the late first copy does not replace it");
	s.stop();
});

// ---- Б7 ----

/** Obsidian's file adapter, faked: files by path; `err` makes read/process throw it; `existsThrows` makes exists() throw. */
function fakeAdapter(files = {}) {
	const a = {
		files: { ...files },
		err: null,
		existsAnswer: null,
		existsThrows: false,
		async exists(p) {
			if (a.existsThrows && p.endsWith("data.json")) throw new Error("exists failed");
			if (a.existsAnswer !== null && p.endsWith("data.json")) return a.existsAnswer;
			return p in a.files;
		},
		async read(p) {
			if (a.err && p.endsWith("data.json")) throw a.err;
			if (!(p in a.files)) throw Object.assign(new Error(`ENOENT: no such file, open '${p}'`), { code: "ENOENT" });
			return a.files[p];
		},
		async write(p, d) {
			a.files[p] = d;
		},
		async process(p, fn) {
			if (a.err) throw a.err;
			if (!(p in a.files)) throw Object.assign(new Error(`ENOENT: no such file, open '${p}'`), { code: "ENOENT" });
			a.files[p] = fn(a.files[p]);
			return a.files[p];
		},
	};
	return a;
}
const hostOn = (a) => L.makeStoreHost({ adapter: a, dir: "plug", normalizePath: (p) => p, loadLocal: () => null, saveLocal: () => {} });

test("Б7: a read error that is not «no file» stays an error (the old host took «not found» for no file)", async () => {
	const a = fakeAdapter({ "plug/data.json": "{}" });
	const h = hostOn(a);
	a.err = Object.assign(new Error("EIO: not found on the device"), { code: "EIO" });
	await assert.rejects(h.read());
	a.err = Object.assign(new Error("ENOENT"), { code: "ENOENT" });
	a.existsAnswer = null; // the file is still there
	let calls = 0;
	const exists = a.exists;
	a.exists = async (p) => (++calls === 1 ? true : exists(p));
	await assert.rejects(h.read(), "ENOENT, but the file is there");
	a.exists = exists;
	let n = 0;
	a.exists = async (p) => {
		if (++n === 1) return true;
		throw new Error("exists failed");
	};
	await assert.rejects(h.read(), "ENOENT, and exists() fails");
});

test("Б7: the host's ordinary paths (regression)", async () => {
	const a = fakeAdapter({ "plug/data.json": "A" });
	const h = hostOn(a);
	assert.equal(await h.read(), "A");
	// Removed between exists() and read(): no file.
	let n = 0;
	const exists = a.exists;
	a.exists = async (p) => (++n === 1 ? true : exists(p));
	delete a.files["plug/data.json"];
	assert.equal(await h.read(), null);
	a.exists = exists;
	a.files["plug/data.json"] = "A";
	await h.writeOver("A", "B");
	assert.equal(a.files["plug/data.json"], "B");
	await assert.rejects(h.writeOver("A", "C"), (e) => e.name === "FileChanged");
	assert.equal(a.files["plug/data.json"], "B");
	delete a.files["plug/data.json"];
	await assert.rejects(h.writeOver("B", "C"), (e) => e.name === "NoFile");
	// process says ENOENT while exists() said yes a moment before: no file.
	let m = 0;
	a.exists = async (p) => (++m === 1 ? true : exists(p));
	await assert.rejects(h.writeOver("B", "C"), (e) => e.name === "NoFile");
	a.exists = exists;
	assert.equal(await h.create("N"), true);
	assert.equal(await h.create("M"), false);
	assert.equal(a.files["plug/data.json"], "N");
	const name = await h.keep("data.broken", "X");
	assert.equal(a.files[`plug/${name}`], "X");
	const write = a.write;
	a.write = async (p, d) => write(p, p.includes("data.broken") ? `${d}!` : d);
	await assert.rejects(h.keep("data.broken", "Y"), /not the same text/);
});

// ---- П11: tests that said more than they checked ----

test("П11: no read of data.json while our write is on its way; one read after it", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let reads = 0;
	const read = h.read;
	h.read = async () => {
		reads++;
		return read();
	};
	s.onMissed = () => void s.loadExternal();
	const over = h.writeOver;
	const gate = deferred();
	h.writeOver = async (b, t) => {
		await gate.promise;
		return over(b, t);
	};
	s.set("lessMotion", "dark", true);
	const w = s.flush();
	await tick();
	const before = reads;
	assert.equal(await s.loadExternal(), false);
	assert.equal(reads, before, "no read while the write is on its way");
	gate.resolve();
	await w;
	await tick();
	assert.equal(reads, before + 1, "read once after it");
	s.stop();
});

test("П11: a read that once gives an older text of ours is not taken; the disk stays the last write", async () => {
	const h = fakeHost(null);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let taken = 0;
	s.onTaken = () => taken++;
	s.setView("dark", "v2-dark");
	await s.flush();
	const A = h.text;
	s.set("lessMotion", "dark", true);
	await s.flush();
	const read = h.read;
	h.read = async () => {
		h.read = read;
		return A; // a stale answer, once; the disk is B
	};
	assert.equal(await s.loadExternal(), false);
	await wait(80);
	assert.equal(taken, 0);
	assert.equal(s.stored("lessMotion", "dark"), true);
	s.stop();
});

test("П11: one failed read before a write: the store's own timer reads again and writes, nothing by hand", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 5, QUICK);
	await s.load();
	s.onMissed = () => void s.loadExternal();
	s.set("lessMotion", "dark", true);
	h.readFail = 1;
	await s.flush();
	assert.equal(h.writes.length, 0);
	await wait(1700);
	assert.equal(h.writes.length, 1, "written after the timer of 1,5 s");
	assert.equal(h.writes[0].common.lessMotion, true);
	s.stop();
});

test("П11: a change made while the button writes is written by the queue itself", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	const over = h.writeOver;
	h.writeOver = async (b, t) => {
		h.writeOver = over;
		s.set("lessMotion", "dark", true);
		return over(b, t);
	};
	assert.equal(await s.rewriteBroken(), "ok");
	await wait(20);
	assert.equal(h.file.common.lessMotion, true, "no flush by hand");
	assert.equal(s.pending, false);
	s.stop();
});

test("П11: Sync changes the file again while its copy for a load is made: the newest file is copied, the load goes over it", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const mine = OKFILE();
	mine.common.lessMotion = true;
	const keep = h.keep;
	let n = 0;
	h.keep = async (p, t) => {
		const name = await keep(p, t);
		// The copy of Sync's first file is being made: Sync writes once more.
		if (++n === 2) {
			const f = OKFILE();
			f.light.view = "v2-light";
			h.file = f;
		}
		return name;
	};
	onRead(h, 3, syncFile());
	assert.equal(await loadFile(s, EXPORT(mine)), "ok");
	const last = h.copies.at(-1).text;
	assert.equal(JSON.parse(last).light.view, "v2-light", "the newest file is copied");
	assert.equal(h.file.common.lessMotion, true, "the load goes over it");
	assert.equal(h.file.light.view, "v1-light");
	assert.equal(s.importLost, false);
	s.stop();
});

test("П11: the file is removed right before our write: it is made again (NoFile)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const over = h.writeOver;
	h.writeOver = async (b, t) => {
		h.writeOver = over;
		h.text = null;
		return over(b, t);
	};
	s.set("lessMotion", "dark", true);
	await s.flush();
	assert.equal(h.creates, 1);
	assert.equal(h.file.common.lessMotion, true);
	s.stop();
});

test("П11: the plugin repaints when the check's copy finds a whole file, and when the button finds one", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	let taken = 0;
	s.onTaken = () => taken++;
	const keep = h.keep;
	h.keep = async (p, t) => {
		h.keep = keep;
		const name = await keep(p, t);
		h.file = OKFILE(); // whole while it was copied
		return name;
	};
	await s.load();
	await wait(150);
	assert.equal(s.status, "ok");
	assert.equal(taken, 1, "declareBroken");
	h.file = "THROW";
	await s.loadExternal();
	await wait(150);
	assert.equal(s.canRewrite, true);
	h.writeOver = async () => {
		const f = OKFILE();
		f.dark.view = "v2-dark";
		h.file = f;
		throw new L.FileChanged();
	};
	assert.equal(await s.rewriteBroken(), "changed");
	assert.equal(taken, 2, "rewriteBroken");
	assert.equal(s.view("dark"), "v2-dark");
	s.stop();
});

test("П11: the copy counts only for an unchanged file: no name midway, the second copy's name and text at the end", async () => {
	const h = fakeHost("THROW");
	const keep = h.keep;
	h.keep = async (p, t) => {
		const name = await keep(p, t);
		if (h.copies.length === 1) h.text = '{"other cut';
		return name;
	};
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(70);
	assert.equal(h.copies.length, 1);
	assert.equal(s.copyName, null, "the first copy does not count");
	await wait(200);
	assert.equal(h.copies.length, 2);
	assert.equal(s.copyName, "data.broken-2.json");
	assert.equal(h.copies[1].text, '{"other cut');
	s.stop();
});

test("П11: the settings hear once for each change of what they show", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	const seen = [];
	s.onStatus = () => seen.push(`${s.status}/${s.copyName ? "copy" : "-"}/${s.unsavedLine}`);
	h.file = "THROW";
	await s.loadExternal();
	await wait(150);
	s.set("lessMotion", "dark", true);
	assert.equal(await s.rewriteBroken(), "ok");
	await wait(10);
	assert.deepEqual(seen, ["checking/-/null", "broken/copy/null", "broken/copy/broken", "ok/-/null"]);
	s.stop();
});

// ---- Итоговая проверка кода, круг 1 («план исправлений итоговой проверки 1 v3.md»). «(fails before the fix)» — run on the
// code of круг 2 before these fixes first.

test("И2: a newer file that then gets damaged: the button does not write the newer data (fails before the fix)", async () => {
	const f = OKFILE();
	f.schema = 2;
	const h = fakeHost(f);
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	assert.equal(s.status, "newer");
	h.file = "THROW";
	await s.loadExternal();
	await wait(150);
	assert.equal(s.status, "broken");
	assert.equal(s.canRewrite, false, "no button");
	assert.equal(await s.rewriteBroken(), "locked");
	assert.equal(h.text, '{"schema": 1, "com', "the damaged file is left alone");
	s.stop();
});

test("И3: two writes in a row, the first takes every change, the file is removed between them: no second write (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const over = h.writeOver;
	h.writeOver = async (b, t) => {
		await over(b, t);
		h.text = null; // Sync removes it right after
	};
	s.set("lessMotion", "dark", true);
	const p1 = s.flush();
	s.set("showHints", "dark", false);
	const p2 = s.flush();
	await p1;
	assert.equal(s.pending, false, "the second write carries nothing");
	await p2;
	assert.equal(h.writes.length, 1);
	assert.equal(h.creates, 0, "no file made with nothing to save");
	s.stop();
});

test("И3: a change already written, then the file cannot be written: no line «не сохранено» (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	const p1 = s.flush();
	s.set("showHints", "dark", false);
	const p2 = s.flush();
	await p1;
	h.readFail = 2;
	await s.loadExternal();
	await s.loadExternal();
	await p2;
	assert.equal(s.waiting, false);
	assert.equal(s.unsavedLine, null);
	s.stop();
});

test("И4: an unknown root «app» in data.json does not spoil the saved file: it loads back (fails before the fix)", async () => {
	const f = OKFILE();
	f.app = "other";
	f.common.lessMotion = true;
	const s = new L.Store(fakeHost(f), 100000, QUICK);
	await s.load();
	const out = s.exportData().text;
	assert.equal(JSON.parse(out).app, "lucent-glass-studio");
	const t = new L.Store(fakeHost(OKFILE()), 100000, QUICK);
	await t.load();
	assert.equal(await t.importJson(out), "ok");
	s.stop();
	t.stop();
});

test("И5: a newer file stays not exportable when its status turns «unreadable» (fails before the fix)", async () => {
	const f = OKFILE();
	f.schema = 2;
	const h = fakeHost(f);
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	assert.equal(s.canExport, false);
	h.readFail = 2;
	await s.loadExternal();
	await s.loadExternal();
	assert.equal(s.status, "unreadable");
	assert.equal(s.canExport, false);
	const ok = new L.Store(fakeHost(OKFILE()), 100000, QUICK);
	await ok.load();
	assert.equal(ok.canExport, true);
	s.stop();
	ok.stop();
});

test("И6: a late report of write A, and the read after the wait gives another write of ours B: B is not taken at once (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let taken = 0;
	s.onTaken = () => taken++;
	s.set("lessMotion", "dark", true);
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	const B = h.text;
	s.setView("dark", "v2-dark");
	await s.flush();
	const read = h.read;
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) return A;
		if (n === 2) return B;
		return read();
	};
	await s.loadExternal();
	await wait(150);
	assert.equal(taken, 0, "neither A nor B taken: the disk is C");
	assert.equal(s.view("dark"), "v2-dark");
	assert.equal(s.stored("showHints", "dark"), false);
	s.stop();
});

test("И7: the read of the wait fails after the plugin is off: nothing counted, no timer (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	const read = h.read;
	const gate = deferred();
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) return A;
		if (n === 2) {
			await gate.promise;
			throw new Error("disk busy");
		}
		return read();
	};
	await s.loadExternal();
	await wait(60);
	assert.equal(n, 2, "the read of the wait is on its way");
	s.stop();
	const T = trackTimers();
	try {
		gate.resolve();
		await tick();
		await tick();
		assert.equal(s.readFails, 0);
		assert.equal(T.live, 0);
	} finally {
		T.restore();
	}
});

test("И7: a read that fails while our write is on its way counts as missed, not as a failure (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let missed = 0;
	s.onMissed = () => missed++;
	const read = h.read;
	const gate = deferred();
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) {
			await gate.promise;
			throw new Error("disk busy");
		}
		return read();
	};
	const r = s.loadExternal();
	await tick();
	s.set("lessMotion", "dark", true);
	const over = h.writeOver;
	const w = deferred();
	h.writeOver = async (b, t) => {
		await w.promise;
		return over(b, t);
	};
	const f = s.flush();
	await tick();
	gate.resolve();
	await r;
	assert.equal(s.readFails, 0, "not a failure of a read that counts");
	w.resolve();
	await f;
	assert.equal(missed, 1, "read again after the write");
	assert.equal(s.retry, null, "no retry timer");
	s.stop();
});

test("И7: a read that fails after a write began and ended while it was on its way: nothing counted, no retry (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const read = h.read;
	const gate = deferred();
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) {
			await gate.promise;
			throw new Error("disk busy");
		}
		return read();
	};
	const r = s.loadExternal();
	await tick();
	s.set("lessMotion", "dark", true);
	await s.flush();
	gate.resolve();
	await r;
	assert.equal(s.readFails, 0);
	assert.equal(s.retry, null);
	s.stop();
});

test("И12: a new load clears the line of the dropped one and the settings hear it (fails before the fix)", async () => {
	const s = new L.Store(fakeHost(OKFILE()), 100000, QUICK);
	await s.load();
	s.importLost = true;
	s.notify();
	let heard = 0;
	s.onStatus = () => heard++;
	assert.equal(await s.loadFile("not json"), "bad");
	assert.equal(s.importLost, false);
	assert.equal(heard, 1);
	s.stop();
});

test("И13: «Записать заново» with no change of the person: no line «не сохранено» while it writes (fails before the fix)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	assert.equal(s.canRewrite, true);
	const over = h.writeOver;
	const gate = deferred();
	let mid = "not seen";
	h.writeOver = async (b, t) => {
		mid = s.unsavedLine;
		await gate.promise;
		return over(b, t);
	};
	const r = s.rewriteBroken();
	await wait(5);
	gate.resolve();
	assert.equal(await r, "ok");
	assert.equal(mid, null);
	s.stop();
});

test("И13: «Записать заново» carrying a change: the line stays till the write ends; a flush with no change leaves no line (regression)", async () => {
	const h = fakeHost("THROW");
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	s.set("lessMotion", "dark", true);
	const over = h.writeOver;
	let mid = "not seen";
	h.writeOver = async (b, t) => {
		mid = s.unsavedLine;
		return over(b, t);
	};
	assert.equal(await s.rewriteBroken(), "ok");
	assert.equal(mid, "broken");
	assert.equal(s.unsavedLine, null);
	await s.flush();
	assert.equal(s.pending, false);
	s.stop();
});

test("И14: data.json with no view: the export is whole; with a view not understood: partial (regression)", async () => {
	const f = OKFILE();
	delete f.dark.view;
	const s = new L.Store(fakeHost(f), 100000, QUICK);
	await s.load();
	assert.equal(s.exportData().partial, false);
	const g = OKFILE();
	g.dark.view = "v9-dark";
	const t = new L.Store(fakeHost(g), 100000, QUICK);
	await t.load();
	assert.equal(t.exportData().partial, true);
	s.stop();
	t.stop();
});

test("DeepSeek 2: after the plugin is off, the last write whose read fails: one try, no write, no timer (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let reads = 0;
	const read = h.read;
	h.read = async () => {
		reads++;
		return read();
	};
	s.set("lessMotion", "dark", true);
	h.readFail = 1;
	const T = trackTimers();
	try {
		s.stop();
		await s.flush();
		await tick();
		assert.equal(reads, 1);
		assert.equal(h.writes.length, 0);
		assert.equal(T.live, 0);
	} finally {
		T.restore();
	}
});

test("DeepSeek 2: after the plugin is off, the file changed at every try: three tries, no write, no timer (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let tries = 0;
	h.writeOver = async () => {
		tries++;
		throw new L.FileChanged();
	};
	s.set("lessMotion", "dark", true);
	const T = trackTimers();
	try {
		s.stop();
		await s.flush();
		await tick();
		assert.equal(tries, 3);
		assert.equal(h.writes.length, 0);
		assert.equal(T.live, 0);
	} finally {
		T.restore();
	}
});

test("И17: an error with a code other than ENOENT stays an error even when its message says ENOENT (regression)", async () => {
	const a = fakeAdapter({ "plug/data.json": "{}" });
	const h = hostOn(a);
	a.err = Object.assign(new Error("ENOENT: no such file"), { code: "EIO" });
	let n = 0;
	const exists = a.exists;
	a.exists = async (p) => (++n === 1 ? true : p.endsWith("data.json") ? false : exists(p));
	await assert.rejects(h.read(), /ENOENT: no such file/);
});

test("И1: known risk Р4 — a file that appears between exists() and write() is written over (describes the risk, no fix in Obsidian's API)", async () => {
	const a = fakeAdapter({});
	const h = hostOn(a);
	const exists = a.exists;
	a.exists = async (p) => {
		const r = await exists(p);
		if (p.endsWith("data.json")) a.files["plug/data.json"] = "SYNC";
		return r;
	};
	assert.equal(await h.create("MINE"), true);
	assert.equal(a.files["plug/data.json"], "MINE", "Р4: Sync's file is lost; on the owner's list");
});

test("И15: a change is written at its delay, not 1 ms before; nothing more is written later (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 50, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await wait(49);
	assert.equal(h.writes.length, 0, "1 ms before its time");
	await wait(1);
	assert.equal(h.writes.length, 1, "at its time");
	await wait(2000);
	assert.equal(h.writes.length, 1, "no more writes");
	s.stop();
});

test("И15: a failed read is tried again in 1,5 s, not 1 ms before (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let reads = 0;
	const read = h.read;
	h.read = async () => {
		reads++;
		return read();
	};
	// The plugin's own answer to «read again» (main.ts): the file is read.
	s.onMissed = () => void s.loadExternal();
	h.readFail = 1;
	await s.loadExternal();
	assert.equal(reads, 1);
	await wait(1499);
	assert.equal(reads, 1, "1 ms before its time");
	await wait(1);
	assert.equal(reads, 2, "at its time");
	await wait(5000);
	assert.equal(reads, 2, "no more reads");
	s.stop();
});

// ---- Итоговая проверка кода 2 («план исправлений итоговой проверки 2.md»; оба проверяющих: «делать»). ----

test("К1: a read that ends after our write began and ended is old: it does not reset the failed reads or their retry (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	h.readFail = 1;
	await s.loadExternal();
	assert.equal(s.readFails, 1);
	assert.notEqual(s.retry, null);
	const read = h.read;
	const gate = deferred();
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) {
			const t = await read();
			await gate.promise;
			return t;
		}
		// The write's own read fails: no read of it counts as a good one.
		if (n === 2) throw new Error("disk busy");
		// The read again after the old one is still on its way when the test looks (Codex, план итоговой 2, К1).
		await again.promise;
		return read();
	};
	const again = deferred();
	const r = s.loadExternal();
	await tick();
	s.set("lessMotion", "dark", true);
	await s.flush();
	const fails = s.readFails;
	assert.ok(fails >= 1);
	gate.resolve();
	await flush();
	assert.equal(s.readFails, fails, "the old read does not count as a good one");
	assert.notEqual(s.retry, null, "its retry stays");
	s.stop();
	again.resolve();
	await r;
});

test("Д1: a read asked for while our write was on its way, then the plugin off: no «read again» after the write, no read (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let missed = 0;
	s.onMissed = () => {
		missed++;
		void s.loadExternal();
	};
	const over = h.writeOver;
	const w = deferred();
	h.writeOver = async (b, t) => {
		await w.promise;
		return over(b, t);
	};
	s.set("lessMotion", "dark", true);
	const f = s.flush();
	await tick();
	await s.loadExternal();
	s.stop();
	let reads = 0;
	const read = h.read;
	h.read = async () => {
		reads++;
		return read();
	};
	w.resolve();
	await f;
	await wait(100);
	assert.equal(missed, 0);
	assert.equal(reads, 0, "nothing read after the plugin is off");
	assert.equal(h.writes.length, 1, "the write asked for before stop() is done");
});

test("Д1: a read begun before the plugin was turned off and ended after it takes nothing (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	let taken = 0;
	s.onTaken = () => taken++;
	const read = h.read;
	const gate = deferred();
	h.read = async () => {
		await gate.promise;
		return read();
	};
	const r = s.loadExternal();
	await tick();
	s.stop();
	h.file = syncFile();
	gate.resolve();
	assert.equal(await r, false);
	assert.equal(taken, 0);
	assert.equal(s.stored("showHints", "dark"), undefined, "Sync's change is not taken");
	assert.equal(h.writes.length, 0);
});

test("К5: the read of the wait fails after a new write of ours ended: nothing counted, no retry (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	const read = h.read;
	const gate = deferred();
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) return A;
		if (n === 2) {
			await gate.promise;
			throw new Error("disk busy");
		}
		return read();
	};
	await s.loadExternal();
	await wait(60);
	assert.equal(n, 2, "the read of the wait is on its way");
	s.setView("dark", "v2-dark");
	await s.flush();
	gate.resolve();
	await flush();
	assert.equal(s.readFails, 0);
	assert.equal(s.retry, null);
	s.stop();
});

test("К5: the read of the wait fails after a write of ours failed meanwhile (the same wait): nothing counted (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	const read = h.read;
	const gate = deferred();
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) return A;
		if (n === 2) {
			await gate.promise;
			throw new Error("disk busy");
		}
		return read();
	};
	await s.loadExternal();
	await wait(60);
	assert.equal(n, 2);
	const turn = s.confirmTurn;
	s.setView("dark", "v2-dark");
	h.fail = true;
	await s.flush();
	h.fail = false;
	assert.equal(s.confirmTurn, turn, "the same wait");
	gate.resolve();
	await flush();
	assert.equal(s.readFails, 0);
	s.stop();
});

test("К5: the read of the wait fails after a new report of ours (another wait): nothing counted, no retry (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await s.flush();
	const A = h.text;
	s.set("showHints", "dark", false);
	await s.flush();
	const B = h.text;
	const gate = deferred();
	let n = 0;
	h.read = async () => {
		n++;
		if (n === 1) return A;
		if (n === 2) {
			await gate.promise;
			throw new Error("disk busy");
		}
		return B;
	};
	await s.loadExternal();
	await wait(60);
	assert.equal(n, 2);
	const turn = s.confirmTurn;
	await s.loadExternal();
	assert.notEqual(s.confirmTurn, turn, "another wait");
	gate.resolve();
	await flush();
	assert.equal(s.readFails, 0);
	assert.equal(s.retry, null);
	await wait(100);
	s.stop();
});

test("К5: a read that fails after the plugin is off counts nothing and leaves no timer (regression)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const gate = deferred();
	h.read = async () => {
		await gate.promise;
		throw new Error("disk busy");
	};
	const r = s.loadExternal();
	await tick();
	s.stop();
	gate.resolve();
	await r;
	assert.equal(s.readFails, 0);
	assert.equal(s.retry, null);
});

test("К5, И3: a write waiting with no mark left (an earlier one took them all) while the file cannot be written: not dirty, no line «не сохранено» (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	s.set("lessMotion", "dark", true);
	await s.flush();
	// The state the reviewers describe, set by hand: every mark written, the file turned unreadable, a write still asked for.
	h.readFail = 2;
	await s.loadExternal();
	await s.loadExternal();
	assert.equal(s.canWrite, false);
	s.dirty = true;
	await s.flush();
	assert.equal(s.dirty, false);
	assert.equal(s.unsavedLine, null);
	assert.equal(h.writes.length, 1);
	s.stop();
});

// ---- Итоговая проверка кода 3 («план исправлений итоговой проверки 3.md»; оба проверяющих: «делать»). ----

test("Д1а: the plugin off while the damaged file is copied: nothing is read after it (fails before the fix)", async () => {
	const h = fakeHost("THROW");
	const gate = deferred();
	let copying = false;
	const keep = h.keep;
	h.keep = async (p, t) => {
		copying = true;
		await gate.promise;
		return keep(p, t);
	};
	const s = new L.Store(h, 0, QUICK);
	await s.load();
	await wait(150);
	assert.ok(copying, "the copy is on its way");
	s.stop();
	let reads = 0;
	const read = h.read;
	h.read = async () => {
		reads++;
		return read();
	};
	gate.resolve();
	await wait(100);
	assert.equal(reads, 0);
	assert.equal(h.writes.length, 0);
});

test("Д1а: the plugin off while the file is copied before a load: «locked», nothing read after it, nothing written (fails before the fix)", async () => {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const gate = deferred();
	let copying = false;
	const keep = h.keep;
	h.keep = async (p, t) => {
		copying = true;
		await gate.promise;
		return keep(p, t);
	};
	const imp = OKFILE();
	imp.common.lessMotion = true;
	const r = s.importJson(EXPORT(imp));
	await flush();
	assert.ok(copying);
	s.stop();
	let reads = 0;
	const read = h.read;
	h.read = async () => {
		reads++;
		return read();
	};
	gate.resolve();
	assert.equal(await r, "locked");
	await s.flush();
	assert.equal(reads, 0);
	assert.equal(h.writes.length, 0);
});

// ---- Итоговая проверка кода 4 («план исправлений итоговой проверки 4.md»). ----

/** A load whose n-th read of data.json waits: the plugin is turned off during it, the read then ends (with `then`). */
async function loadStoppedAtRead(n, then) {
	const h = fakeHost(OKFILE());
	const s = new L.Store(h, 100000, QUICK);
	await s.load();
	const gate = deferred();
	const read = h.read;
	let i = 0;
	let reads = 0;
	let stopped = false;
	h.read = async () => {
		i++;
		if (stopped) reads++;
		if (i === n) {
			await gate.promise;
			then?.(h);
		}
		return read();
	};
	const keep = h.keep;
	let copies = 0;
	h.keep = async (p, t) => {
		if (stopped) copies++;
		return keep(p, t);
	};
	const imp = OKFILE();
	imp.common.lessMotion = true;
	const r = s.importJson(EXPORT(imp));
	await flush();
	assert.equal(i, n, "the read is on its way");
	s.stop();
	stopped = true;
	gate.resolve();
	assert.equal(await r, "locked");
	await s.flush();
	assert.equal(copies, 0, "no copy after stop()");
	assert.equal(reads, 0, "no read after stop()");
	assert.equal(h.writes.length, 0);
}

test("Д1б: the plugin off during the first read of a load: «locked», no copy, no read after it (fails before the fix)", () => loadStoppedAtRead(1));

test("Д1б: the plugin off during the read after the copy, the file changed meanwhile: «locked», no new copy or read (fails before the fix)", () =>
	loadStoppedAtRead(2, (h) => {
		h.file = syncFile();
	}));
