// 0.9.2: a touch on the slider's grip does not bubble past it (Xiaomi 15.12: Obsidian's swipe of the settings page,
// a bubbling touchstart on the window, carried the page and the slider away under the finger). The real grip() of the part
// «Ползунки» runs on a small DOM with capture and bubble phases.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.window = globalThis;
const L = await import("./core.bundle.mjs");

const TOUCH = ["touchstart", "touchmove", "touchend", "touchcancel"];

class ClassList {
	constructor() {
		this.s = new Set();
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

/** A node with listeners of both phases; dispatch goes capture root → target, then bubble back, until stopped. */
class Node {
	constructor(name) {
		this.name = name;
		this.nodeType = 1;
		this.parentElement = null;
		this.kids = [];
		this.l = [];
		this.classList = new ClassList();
		this.style = {};
		this.attrs = {};
		this.className = "";
	}
	get children() {
		return this.kids;
	}
	get isConnected() {
		let n = this;
		while (n.parentElement) n = n.parentElement;
		return n.name === "doc";
	}
	get offsetWidth() {
		return this.isConnected ? 100 : 0;
	}
	append(c) {
		c.parentElement = this;
		this.kids.push(c);
	}
	before(c) {
		const p = this.parentElement;
		c.parentElement = p;
		p.kids.splice(p.kids.indexOf(this), 0, c);
	}
	get previousElementSibling() {
		const p = this.parentElement;
		return p ? p.kids[p.kids.indexOf(this) - 1] ?? null : null;
	}
	appendChild(c) {
		this.append(c);
		return c;
	}
	after(c) {
		const p = this.parentElement;
		c.parentElement = p;
		p.kids.splice(p.kids.indexOf(this) + 1, 0, c);
	}
	remove() {
		const p = this.parentElement;
		if (!p) return;
		p.kids.splice(p.kids.indexOf(this), 1);
		this.parentElement = null;
	}
	addEventListener(type, f, o) {
		const capture = typeof o === "boolean" ? o : !!o?.capture;
		if (!this.l.some((x) => x.type === type && x.f === f && x.capture === capture)) this.l.push({ type, f, capture });
	}
	removeEventListener(type, f, o) {
		const capture = typeof o === "boolean" ? o : !!o?.capture;
		this.l = this.l.filter((x) => !(x.type === type && x.f === f && x.capture === capture));
	}
	setAttribute(k, v) {
		this.attrs[k] = String(v);
	}
	removeAttribute(k) {
		delete this.attrs[k];
	}
	getAttribute(k) {
		return k in this.attrs ? this.attrs[k] : null;
	}
	blur() {
		const d = this.ownerDocument;
		if (d && d.activeElement === this) d.activeElement = null;
		this.blurred = (this.blurred ?? 0) + 1;
	}
	get ownerDocument() {
		let n = this;
		while (n.parentElement) n = n.parentElement;
		return n.name === "doc" ? n : null;
	}
	/** Only the windows of the stand count as ROOTS; nothing is one of our own rows. */
	closest(sel) {
		for (let n = this; n; n = n.parentElement) if (n.isRoot && sel.includes(".modal-container")) return n;
		return null;
	}
	matches(sel) {
		return false;
	}
	querySelectorAll() {
		return [];
	}
	setCssStyles(s) {
		Object.assign(this.style, s);
	}
	setCssProps(s) {
		Object.assign(this.style, s);
	}
	setPointerCapture() {}
	getBoundingClientRect() {
		return { left: 36, top: 100, right: 252, bottom: 124, width: 216, height: 24 };
	}
	clientLeft = 0;
	clientTop = 0;
	scrollLeft = 0;
	scrollTop = 0;
}

function dispatch(target, type, extra = {}) {
	const path = [];
	for (let n = target; n; n = n.parentElement) path.push(n);
	let stopped = false;
	const e = { type, target, clientX: 40, clientY: 110, button: 0, pointerId: 1, stopPropagation: () => (stopped = true), preventDefault() {}, ...extra };
	const call = (n, capture) => {
		for (const x of [...n.l]) if (x.type === type && x.capture === capture) x.f(e);
	};
	for (const n of [...path].reverse().slice(0, -1)) {
		call(n, true);
		if (stopped) return;
	}
	call(target, true);
	call(target, false);
	if (stopped) return;
	for (const n of path.slice(1)) {
		call(n, false);
		if (stopped) return;
	}
}

/**
 * A range as the browser has it (plan 12, А28): no min is 0, no max 100; a value that is no number is the middle; held to
 * min…max and rounded to the step (no step or a bad one: 1; "any": none) from its base (min, else the value attribute, else
 * 0), the greater of two; a disabled fieldset around it (fsDisabled) makes it :disabled.
 */
class FakeInput extends Node {
	constructor() {
		super("input");
		this.tagName = "INPUT";
		this.type = "range";
		this._v = "0";
		this.min = "0";
		this.max = "40";
		this.step = "1";
		this.defaultValue = "";
	}
	get value() {
		return this._v;
	}
	set value(v) {
		const a = parseFloat(this.min);
		const b = parseFloat(this.max);
		const mn = Number.isFinite(a) ? a : 0;
		const mx = Math.max(mn, Number.isFinite(b) ? b : 100);
		const t = String(v).trim();
		let x = t === "" ? NaN : Number(t);
		if (!Number.isFinite(x)) x = mn + (mx - mn) / 2;
		x = Math.min(mx, Math.max(mn, x));
		const s = String(this.step).trim().toLowerCase();
		const sp = parseFloat(s);
		const st = s === "any" ? 0 : Number.isFinite(sp) && sp > 0 ? sp : 1;
		if (st > 0) {
			const d = parseFloat(this.defaultValue);
			const base = Number.isFinite(a) ? a : Number.isFinite(d) ? d : 0;
			x = base + Math.round(Number(((x - base) / st).toFixed(9))) * st;
			if (x > mx + 1e-12) x -= st;
			if (x < mn - 1e-12) x += st;
		}
		this._v = String(Number(x.toFixed(12)));
	}
	matches(sel) {
		if (sel === ":disabled") return !!this.disabled || !!this.fsDisabled;
		if (sel === "input[type=range]") return this.type === "range";
		return false;
	}
	dispatchEvent() {
		return true;
	}
}

/** The settings window: doc > page (Obsidian's swipe listens here, bubble) > control > input + grip. */
function stand() {
	const doc = new Node("doc");
	const page = new Node("page");
	const control = new Node("control");
	const r = new FakeInput();
	doc.append(page);
	page.append(control);
	control.append(r);
	const win = {
		HTMLInputElement: FakeInput,
		getComputedStyle: () => ({ position: "relative", getPropertyValue: () => "24px" }),
		ResizeObserver: class {
			observe() {}
			disconnect() {}
		},
		createEl: (tag) => new Node(tag),
		setTimeout: () => 1,
		clearTimeout() {},
	};
	doc.defaultView = win;
	const seen = { pageBubble: [], pageCapture: [] };
	for (const type of TOUCH) {
		page.addEventListener(type, () => seen.pageBubble.push(type));
		page.addEventListener(type, () => seen.pageCapture.push(type), true);
	}
	const part = new L.Sliders({});
	const off = part.grip(r, { doc, win, focused: null, ro: null });
	const g = control.kids.find((k) => k.className === "lg-sg-grip");
	return { doc, page, control, r, g, off, seen };
}

test("0.9.2: касание ручки бегунка не всплывает к странице, capture видит, после снятия всплывает", () => {
	const S = stand();
	assert.ok(S.g, "ручка есть");
	for (const type of TOUCH) dispatch(S.g, type);
	assert.deepEqual(S.seen.pageBubble, [], "до страницы (всплытие) касания не дошли");
	assert.deepEqual(S.seen.pageCapture, TOUCH, "по пути вниз (capture) страница их видела");
	for (const type of TOUCH) assert.ok(S.g.l.some((x) => x.type === type && !x.capture), `слушатель ${type} на ручке`);

	S.off();
	assert.equal(S.g.parentElement, null, "ручка снята");
	for (const type of TOUCH) assert.ok(!S.g.l.some((x) => x.type === type), `слушатель ${type} снят`);
	assert.deepEqual(S.g.l, [], "у снятой ручки не осталось слушателей");
	// Not empty by itself: the handle is put back and touched again — now the page gets them.
	S.control.append(S.g);
	S.seen.pageBubble.length = 0;
	for (const type of TOUCH) dispatch(S.g, type);
	assert.deepEqual(S.seen.pageBubble, TOUCH, "после снятия касания снова всплывают");
});

test("0.9.2: касание мимо ручки (по странице) всплывает, как раньше", () => {
	const S = stand();
	for (const type of TOUCH) dispatch(S.control, type);
	assert.deepEqual(S.seen.pageBubble, TOUCH);
	S.off();
});

/** The cell's own position (Obsidian or the theme may make it relative): ownPos on the node. */
function cellStand(ownPos) {
	const doc = new Node("doc");
	const control = new Node("control");
	if (ownPos) control.ownPos = ownPos;
	doc.append(control);
	const win = {
		HTMLInputElement: FakeInput,
		getComputedStyle: (el) => ({
			position: el.classList.contains("lgs-pos-rel") || el.ownPos === "relative" ? "relative" : "static",
			getPropertyValue: () => "24px",
		}),
		ResizeObserver: class {
			observe() {}
			disconnect() {}
		},
		createEl: (tag) => new Node(tag),
		setTimeout: () => 1,
		clearTimeout() {},
	};
	win.MutationObserver = class {
		observe() {}
		disconnect() {}
	};
	doc.defaultView = win;
	const part = new L.Sliders({});
	const add = () => {
		const r = new FakeInput();
		control.append(r);
		return { r, off: part.grip(r, { doc, win, focused: null, ro: null }) };
	};
	return { control, add, rel: () => control.classList.contains("lgs-pos-rel") };
}

test("0.9.2: бегунок заменён в той же ячейке, новая ручка поставлена раньше снятия старой — ячейка остаётся relative", () => {
	// Xiaomi 15.12, «Разделители»: the tab replaces the input in the same cell; scan() attaches the new grip, then sweep()
	// takes the old one off. The old one took the class away, the new handle stood 78 px above its slider.
	const C = cellStand();
	const a = C.add();
	assert.ok(C.rel(), "первая ручка сделала ячейку relative");
	a.r.remove();
	const b = C.add();
	a.off();
	assert.ok(C.rel(), "снятие старой ручки не забрало класс у новой");
	b.off();
	assert.ok(!C.rel(), "последняя ручка снята — класс снят");
});

test("0.9.2: старая ручка снята раньше, чем поставлена новая — класс есть, потом снят", () => {
	const C = cellStand();
	const a = C.add();
	a.r.remove();
	a.off();
	assert.ok(!C.rel());
	const b = C.add();
	assert.ok(C.rel());
	b.off();
	assert.ok(!C.rel());
});

test("0.9.2: ячейка relative сама по себе — класс не ставится и не снимается", () => {
	const C = cellStand("relative");
	const a = C.add();
	assert.ok(!C.rel());
	a.r.remove();
	const b = C.add();
	a.off();
	b.off();
	assert.ok(!C.rel());
	assert.equal(C.control.ownPos, "relative");
});

test("0.9.2: повторный off() старой ручки не снимает класс у новой ручки той же ячейки", () => {
	const C = cellStand();
	const a = C.add();
	a.r.remove();
	const b = C.add();
	a.off();
	a.off();
	assert.ok(C.rel(), "второй off() старой ручки ничего не сделал");
	b.off();
	assert.ok(!C.rel());
});

test("0.9.2: сбой посреди установки ручки не оставляет следов в ячейке", () => {
	const C = cellStand();
	const r = new FakeInput();
	C.control.append(r);
	const part = new L.Sliders({});
	const doc = C.control.parentElement;
	// The handle is in the cell already when the size watch cannot be made: grip() fails halfway.
	const win = { ...doc.defaultView, ResizeObserver: class {
		constructor() {
			throw new Error("нет ResizeObserver");
		}
	} };
	assert.throws(() => part.grip(r, { doc, win, focused: null, ro: null }));
	assert.ok(!C.rel(), "класс ячейки не поставлен");
	assert.ok(!C.control.kids.some((k) => k.className === "lg-sg-grip"), "ручки в ячейке нет");
	assert.ok(!r.classList.contains("lg-sg-on"), "у бегунка нет lg-sg-on");
	const b = C.add();
	assert.ok(C.rel(), "следующая ручка ставит класс");
	b.off();
	assert.ok(!C.rel(), "и снимает его: счётчик не испорчен");
});

test("0.9.2: off() из обработчика change после законченного жеста не откатывает число", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	r.dispatchEvent = (e) => {
		if (e.type === "change") off();
		return true;
	};
	const fire = (type, x) => {
		const e = { type, target: g, clientX: x, clientY: 112, button: 0, pointerId: 7, preventDefault() {}, stopPropagation() {} };
		for (const l of [...g.l]) if (l.type === type) l.f(e);
	};
	fire("pointerdown", 48);
	fire("pointermove", 120);
	const moved = r.value;
	assert.notEqual(moved, "0", "жест сдвинул число");
	fire("pointerup", 120);
	assert.equal(r.value, moved, "после off() из change число осталось, отката нет");
	assert.ok(!C.rel(), "ручка снята");
});

/** Pointer events straight to the grip's listeners. */
function fireOn(g, type, x, pointerId = 7) {
	const e = { type, target: g, clientX: x, clientY: 112, button: 0, pointerId, preventDefault() {}, stopPropagation() {} };
	for (const l of [...g.l]) if (l.type === type) l.f(e);
}

test("0.9.2: отключённый бегунок ручка не двигает", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	r.disabled = true;
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.equal(r.value, "0", "и во время жеста число не двигается");
	fireOn(g, "pointerup", 120);
	assert.equal(r.value, "0");
	off();
});

test("0.9.2: бегунок отключён во время удержания — при отпускании число возвращается", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.notEqual(r.value, "0", "жест сдвинул число");
	r.disabled = true;
	fireOn(g, "pointerup", 120);
	assert.equal(r.value, "0", "число вернулось");
	off();
});

test("0.9.2: в поле числа у отключённого бегунка набранное число не применяется", () => {
	for (const disabled of [false, true]) {
		const C = cellStand();
		const r = new FakeInput();
		r.disabled = disabled;
		C.control.append(r);
		const doc = C.control.parentElement;
		const part = new L.Sliders({});
		const off = part.number(r, { doc, win: doc.defaultView, focused: null, ro: { observe() {}, disconnect() {} } });
		const inp = C.control.kids.find((k) => k.className === "lg-slider-num");
		assert.ok(inp, "поле числа есть");
		inp.value = "20";
		for (const l of [...inp.l]) if (l.type === "blur") l.f({ type: "blur" });
		assert.equal(r.value, disabled ? "0" : "20", disabled ? "отключённый бегунок не изменился" : "включённый бегунок принял число (стенд верен)");
		off();
	}
});

/** The part's own ↺ on a slider whose default is 10; frames are run by hand. */
function resetStand(disabled, { step = "1", value = "30", hooked = false, max = "40" } = {}) {
	const C = cellStand();
	const doc = C.control.parentElement;
	const win = doc.defaultView;
	doc.body = new Node("body");
	// Frames with ids of their own, never used again (plan 12, А30).
	const frames = new Map();
	let nextId = 0;
	let now = 0;
	win.requestAnimationFrame = (f) => {
		frames.set(++nextId, f);
		return nextId;
	};
	const queued = () => frames.size;
	win.cancelAnimationFrame = (id) => frames.delete(id);
	win.performance = { now: () => now };
	win.matchMedia = () => ({ matches: false });
	const r = new FakeInput();
	r.max = max;
	r.step = step;
	r.value = value;
	r.disabled = disabled;
	C.control.append(r);
	const log = [];
	// Hooked (plan 12, А29): the slider's events reach its listeners, and the watch of value is on (attachRange).
	if (hooked)
		r.dispatchEvent = (e) => {
			log.push(e.type);
			for (const x of [...r.l]) if (x.type === e.type) x.f(e);
			return true;
		};
	const part = new L.Sliders({});
	part.pluginDefault = () => 10;
	part.graphDefault = () => undefined;
	const st = { doc, win, focused: null, ro: { observe() {}, disconnect() {} } };
	const off = hooked ? part.attachRange(r, st).off : part.reset(r, st);
	const btn = C.control.kids.find((k) => k.className && k.className.includes("lg-sr-btn"));
	// Time only forward; a frame called off is not run.
	const tick = (t) => {
		assert.ok(t >= now, "время в стенде только вперёд");
		now = t;
		frameAt(now);
	};
	// The frames run with a time of their own, the clock of the stand stays (plan 12, А34).
	const frameAt = (t) => {
		const run = [...frames.values()];
		frames.clear();
		for (const f of run) f(t);
	};
	const setNow = (t) => (now = t);
	const tap = () => {
		for (const l of [...btn.l]) if (l.type === "click") l.f({ type: "click", preventDefault() {}, stopPropagation() {} });
	};
	return { r, off, btn, tick, frameAt, tap, frames, queued, setNow, win, doc, log };
}

test("0.9.2: ↺ не сбрасывает отключённый бегунок; включённый — сбрасывает", () => {
	for (const disabled of [true, false]) {
		const S = resetStand(disabled);
		assert.ok(S.btn, "кнопка ↺ есть");
		S.tap();
		for (let t = 0; t <= 2000; t += 100) S.tick(t);
		assert.equal(S.r.value, disabled ? "30" : "10", disabled ? "отключённый не изменился" : "включённый сброшен (стенд верен)");
		S.off();
	}
});

test("0.9.2: бегунок отключён посреди возврата ↺ — число возвращается к исходному", () => {
	const S = resetStand(false);
	S.tap();
	// Frames until the value is a whole step away from the start (a real range rounds to its step).
	let t = 0;
	while (Math.abs(Number(S.r.value) - 30) < 1 && t < 2000) S.tick((t += 5));
	assert.ok(Math.abs(Number(S.r.value) - 30) >= 1 && Number(S.r.value) > 10, "возврат начался и не кончился");
	S.r.disabled = true;
	S.tick(t + 5);
	assert.equal(S.r.value, "30");
	S.off();
});

test("0.9.2: жест туда и обратно к исходному числу кончается событием change (предпросмотр настроек закрывается)", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	let changes = 0;
	r.dispatchEvent = (e) => {
		if (e.type === "change") changes++;
		return true;
	};
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.notEqual(r.value, "0", "число ушло");
	fireOn(g, "pointermove", 48);
	assert.equal(r.value, "0", "и вернулось к исходному");
	fireOn(g, "pointerup", 48);
	assert.equal(changes, 1, "change отправлен один раз");
	off();
});

test("0.9.2: обработчик input снимает часть посреди возврата ↺ — следующих кадров нет", () => {
	const S = resetStand(false);
	let first = true;
	S.r.dispatchEvent = (e) => {
		if (e.type === "input" && first) {
			first = false;
			S.off();
		}
		return true;
	};
	S.tap();
	S.tick(5);
	const v = S.r.value;
	assert.equal(S.queued(), 0, "новый кадр не запрошен");
	S.tick(2000);
	assert.equal(S.r.value, v, "число дальше не меняется");
});

// ── План 11 (итог круг 7) ─────────────────────────────────────────────────────

/** A window of the stand with a slider, ready for attachRange (phone or computer), and a log of the slider's events. */
function attachStand({ phone = false, own, Input = FakeInput, src = null } = {}) {
	const doc = new Node("doc");
	const root = new Node("modal");
	root.isRoot = true;
	const control = new Node("control");
	doc.append(root);
	root.append(control);
	doc.body = new Node("body");
	if (phone) doc.body.classList.add("is-phone");
	doc.activeElement = null;
	const mos = [];
	const win = {
		// The class that holds value itself (a subclass that only sets bounds has it from FakeInput).
		HTMLInputElement: Object.getOwnPropertyDescriptor(Input.prototype, "value") ? Input : FakeInput,
		getComputedStyle: () => ({ position: "relative", getPropertyValue: () => "24px" }),
		ResizeObserver: class {
			observe() {}
			disconnect() {}
		},
		MutationObserver: class {
			constructor(f) {
				this.f = f;
				this.on = false;
				mos.push(this);
			}
			observe(t, o) {
				this.t = t;
				this.o = o;
				this.on = true;
			}
			disconnect() {
				this.on = false;
			}
		},
		createEl: (tag) => new Node(tag),
		setTimeout: () => 1,
		clearTimeout() {},
		requestAnimationFrame: () => 1,
		cancelAnimationFrame() {},
		performance: { now: () => 0 },
		matchMedia: () => ({ matches: false }),
	};
	const frames = [];
	win.requestAnimationFrame = (f) => frames.push(f);
	doc.defaultView = win;
	const r = new Input();
	if (own) Object.defineProperty(r, "value", own);
	// Obsidian's own number before the slider (src: its text).
	let srcEl = null;
	if (src !== null) {
		srcEl = new Node("span");
		srcEl.classList.add("slider-value");
		srcEl.textContent = src;
		control.append(srcEl);
	}
	control.append(r);
	const log = [];
	const orig = r.dispatchEvent;
	r.l2 = [];
	r.dispatchEvent = (e) => {
		log.push(e.type);
		for (const x of [...r.l]) if (x.type === e.type) x.f(e);
		return orig.call(r, e);
	};
	const part = new L.Sliders({});
	part.pluginDefault = () => undefined;
	part.graphDefault = () => undefined;
	const st = { doc, win, focused: null, ro: { observe() {}, disconnect() {} } };
	const a = part.attachRange(r, st);
	const field = () => control.kids.find((k) => k.className === "lg-slider-num");
	const runFrames = () => {
		for (const f of frames.splice(0)) f(0);
	};
	return { doc, root, control, r, a, log, mos, part, st, field, win, srcEl, runFrames };
}

test("0.9.2: число, выставленное кодом, видно в поле и на компьютере (lg-value на каждом устройстве)", () => {
	const S = attachStand();
	assert.equal(S.field().value, "0");
	S.r.value = "25";
	assert.ok(S.log.includes("lg-value"), "запись кодом дала lg-value");
	assert.equal(S.field().value, "25", "поле показывает число бегунка");
	S.a.off();
	assert.equal(Object.getOwnPropertyDescriptor(S.r, "value"), undefined, "после снятия перехвата нет");
});

test("0.9.2: чужой полный перехват value не обходится и после снятия возвращается", () => {
	const sets = [];
	let held = "0";
	const own = {
		configurable: true,
		get: () => held,
		set: (v) => {
			sets.push(String(v));
			held = String(v);
		},
	};
	const S = attachStand({ phone: true, own });
	S.r.value = "7";
	assert.deepEqual(sets, ["7"], "запись дошла до чужого перехвата");
	assert.equal(S.r.value, "7");
	S.a.off();
	assert.equal(Object.getOwnPropertyDescriptor(S.r, "value").set, own.set, "чужой перехват вернулся");
});

test("0.9.2: чужое value-данные не перехватывается, части всё равно ставятся", () => {
	const S = attachStand({ phone: true, own: { configurable: true, writable: true, value: "3" } });
	assert.ok(S.field(), "поле числа есть");
	assert.ok(S.control.kids.some((k) => k.className === "lg-sg-grip"), "ручка есть");
	S.r.value = "9";
	assert.equal(Object.getOwnPropertyDescriptor(S.r, "value").value, "9", "запись пошла в чужое свойство, как без плагина");
	assert.equal(S.r._v, "0", "прототип не тронут");
	S.a.off();
	assert.equal(Object.getOwnPropertyDescriptor(S.r, "value").value, "9");
});

test("0.9.2: снятие не затирает перехват, поставленный позже другим кодом", () => {
	const S = attachStand();
	const later = { configurable: true, get: () => "1", set() {} };
	Object.defineProperty(S.r, "value", later);
	S.a.off();
	assert.equal(Object.getOwnPropertyDescriptor(S.r, "value").get, later.get);
});

test("0.9.2: min/max/step, изменённые кодом, дают lg-value (поле, ↺ и ручка следуют)", () => {
	const S = attachStand({ phone: true });
	S.part.pluginDefault = () => undefined;
	const mo = S.mos.find((m) => m.t === S.r);
	assert.ok(mo && mo.on, "атрибуты бегунка под наблюдением");
	assert.deepEqual(mo.o.attributeFilter, ["min", "max", "step", "value"]);
	S.r.value = "20";
	const g = S.control.kids.find((k) => k.className === "lg-sg-grip");
	const left0 = g.style.left;
	const w0 = S.field().style.width;
	S.log.length = 0;
	// max 40 → 1000: the number stays, the field gets wider, the handle moves left (20 of 1000).
	S.r.max = "1000";
	mo.f([]);
	assert.deepEqual(S.log, ["lg-value"]);
	assert.equal(S.field().value, "20", "число в поле");
	assert.notEqual(S.field().style.width, w0, "ширина поля по новому max");
	assert.notEqual(g.style.left, left0, "ручка на новом месте");
	S.a.off();
	assert.ok(!mo.on, "наблюдение снято");
	// ↺ after max changed (plan 13, В14): default 50 past max 40 — the nearest, 40, counts as the default; max 1000 — it no longer does.
	const T = attachStand();
	T.a.off();
	T.part.pluginDefault = () => 50;
	T.r.value = "40";
	const a2 = T.part.attachRange(T.r, T.st);
	const btn = T.control.kids.find((k) => k.className && k.className.includes("lg-sr-btn"));
	assert.ok(btn, "↺ есть");
	assert.ok(btn.classList.contains("lg-sr-off"), "при max 40 ↺ скрыта");
	const mo2 = T.mos.filter((m) => m.t === T.r && m.on).at(-1);
	T.r.max = "1000";
	mo2.f([]);
	assert.ok(!btn.classList.contains("lg-sr-off"), "после max 1000 ↺ видна");
	a2.off();
});

test("0.9.2: state() — бегунок на месте; перенос и смена type — moved; пропажа или перенос своего поля — lost", () => {
	const S = attachStand({ phone: true });
	assert.equal(S.a.state(), "ok");
	S.field().remove();
	assert.equal(S.a.state(), "lost", "поле числа пропало");
	S.a.off();
	const T = attachStand();
	const other = new Node("control2");
	T.root.append(other);
	T.r.remove();
	other.append(T.r);
	assert.equal(T.a.state(), "moved", "бегунок в другой ячейке");
	T.a.off();
	const U = attachStand();
	U.r.type = "text";
	assert.equal(U.a.state(), "moved", "больше не range");
	U.a.off();
	// Our field moved into another cell, still on the page (plan 12, А10).
	const V = attachStand();
	const cell2 = new Node("control2");
	V.root.append(cell2);
	const f = V.field();
	f.remove();
	cell2.append(f);
	assert.equal(V.a.state(), "lost", "поле в чужой ячейке");
	V.a.off();
});

test("0.9.2: упавшая часть не мешает остальным и не снимает их (state() = ok)", () => {
	const doc = new Node("doc");
	const S = attachStand({ phone: true });
	S.a.off();
	S.part.number = () => {
		throw new Error("число упало");
	};
	const err = console.error;
	console.error = () => {};
	try {
		const a = S.part.attachRange(S.r, S.st);
		assert.ok(S.control.kids.some((k) => k.className === "lg-sg-grip"), "ручка поставлена, хотя число упало");
		assert.equal(a.state(), "ok", "остальные части стоят: бегунок не снимается ради упавшей (план 12, А7)");
		a.off();
	} finally {
		console.error = err;
	}
	void doc;
});

test("0.9.2: число шага в записи 1e-3, точность по min, округление не за max, основа шага без min", () => {
	assert.equal(L.decimals("1e-3"), 3);
	assert.equal(L.decimals("2.5e-2"), 3);
	assert.equal(L.decimals("1e+3"), 0);
	assert.equal(L.formatValue("1", 1.25, "0.25"), "1.25");
	assert.equal(L.typedValue("10", { min: "0", max: "10", step: "4" }), 8);
	assert.equal(L.typedValue("4", { min: "", max: "10", step: "2", defaultValue: "1" }), 5);
	assert.equal(L.typedValue("0.0014", { min: "0", max: "1", step: "1e-3" }), 0.001);
});

test("0.9.2: бегунок изменили во время ввода — Esc и неверный текст показывают его новое число", () => {
	for (const how of ["esc", "bad"]) {
		const S = attachStand();
		const inp = S.field();
		S.doc.activeElement = inp;
		for (const l of [...inp.l]) if (l.type === "focus") l.f({ type: "focus" });
		S.r.value = "15";
		S.log.length = 0;
		inp.value = how === "esc" ? "20" : "abc";
		if (how === "esc") for (const l of [...inp.l]) if (l.type === "keydown") l.f({ key: "Escape", preventDefault() {} });
		S.doc.activeElement = null;
		for (const l of [...inp.l]) if (l.type === "blur") l.f({ type: "blur" });
		assert.equal(S.r.value, "15", how);
		assert.equal(inp.value, "15", `${how}: поле показывает число бегунка`);
		assert.ok(!S.log.includes("change"), `${how}: событий нет`);
		S.a.off();
	}
});

test("0.9.2: набранное число, которое браузер округлит к прежнему, событий не даёт", () => {
	// A range that rounds down to even numbers on write (its own normalisation): typedValue gives 21 from «20,6», the slider takes 20.
	class FloorInput extends FakeInput {
		set value(v) {
			super.value = String(Math.floor(Number(v) / 2) * 2);
		}
		get value() {
			return super.value;
		}
	}
	const S = attachStand({ Input: FloorInput });
	S.r.value = "20";
	const inp = S.field();
	for (const l of [...inp.l]) if (l.type === "focus") l.f({ type: "focus" });
	inp.value = "20,6";
	S.log.length = 0;
	for (const l of [...inp.l]) if (l.type === "blur") l.f({ type: "blur" });
	assert.equal(S.r.value, "20");
	assert.ok(!S.log.includes("input") && !S.log.includes("change"), `событий нет: ${S.log}`);
	S.a.off();
});

test("0.9.2: поле снято с клавиатурой на нём — панель больше не наблюдается, обработчики сняты", () => {
	const S = attachStand();
	let disc = 0;
	S.st.ro = { observe() {}, disconnect: () => disc++ };
	S.a.off();
	const T = attachStand();
	T.st.ro = { observe() {}, disconnect: () => disc++ };
	const inp = T.field();
	for (const l of [...inp.l]) if (l.type === "focus") l.f({ type: "focus" });
	assert.equal(T.st.focused, inp);
	disc = 0;
	T.a.off();
	assert.equal(T.st.focused, null);
	assert.ok(disc >= 1, "наблюдение панели снято");
	assert.deepEqual(inp.l, [], "у поля не осталось обработчиков");
});

test("0.9.2: скрытая ↺ вне досягаемости клавиатуры и без фокуса", () => {
	const S = resetStand(false);
	assert.equal(S.btn.getAttribute("tabindex"), "0");
	S.doc.activeElement = S.btn;
	S.r.value = "10";
	for (const l of [...S.r.l]) if (l.type === "lg-value" || l.type === "input") l.f({});
	assert.equal(S.btn.getAttribute("tabindex"), "-1");
	assert.equal(S.btn.getAttribute("aria-hidden"), "true");
	assert.ok(S.btn.blurred >= 1, "фокус снят");
	S.r.value = "30";
	for (const l of [...S.r.l]) if (l.type === "input") l.f({});
	assert.equal(S.btn.getAttribute("tabindex"), "0");
	assert.equal(S.btn.getAttribute("aria-hidden"), null);
	S.off();
});

test("0.9.2: возврат ↺ останавливается, если число изменил кто-то другой", () => {
	const S = resetStand(false);
	S.tap();
	S.tick(20);
	assert.ok(Number(S.r.value) < 30);
	S.r.value = "25";
	for (let t = 40; t <= 2000; t += 20) S.tick(t);
	assert.equal(S.r.value, "25");
	S.off();
});

test("0.9.2: нажатие ↺ во время возврата ничего не делает (отключение вернёт исходное, а не промежуточное)", () => {
	const S = resetStand(false);
	S.tap();
	let t = 0;
	while (Math.abs(Number(S.r.value) - 30) < 1 && t < 2000) S.tick((t += 1));
	assert.ok(Number(S.r.value) > 10, "возврат идёт");
	S.tap();
	S.tick(t + 1);
	S.r.disabled = true;
	S.tick(t + 2);
	assert.equal(S.r.value, "30");
	S.off();
});

test("0.9.2: снятие из обработчика input в конце возврата и при отключении — change не отправляется", () => {
	for (const branch of ["end", "disabled"]) {
		const S = resetStand(false);
		const seen = [];
		S.r.dispatchEvent = (e) => {
			seen.push(e.type);
			if (e.type === "input" && (branch === "disabled" ? S.r.disabled : Number(S.r.value) === 10)) S.off();
			return true;
		};
		S.tap();
		if (branch === "disabled") {
			// The ride moves first (a slider not moved yet sends nothing at all when disabled — plan 12, А59).
			S.tick(5);
			assert.notEqual(S.r.value, "30", "возврат начался");
			S.r.disabled = true;
			S.tick(10);
		} else S.tick(5000);
		assert.ok(seen.includes("input"), branch);
		assert.ok(!seen.includes("change"), `${branch}: change после снятия не ушёл (${seen})`);
	}
});

test("0.9.2: кадр со временем раньше нажатия не двигает число в обратную сторону", () => {
	const S = resetStand(false);
	S.setNow(100);
	S.tap();
	S.frameAt(90);
	assert.ok(Number(S.r.value) <= 30, `число ${S.r.value} не ушло выше исходного`);
	S.off();
});

test("0.9.2: снятие ↺ извне посреди возврата доводит сброс до конца", () => {
	const S = resetStand(false);
	const seen = [];
	S.r.dispatchEvent = (e) => {
		seen.push(e.type);
		return true;
	};
	S.tap();
	S.tick(5);
	assert.notEqual(S.r.value, "10", "возврат не кончился");
	seen.length = 0;
	S.off();
	assert.equal(S.r.value, "10");
	assert.deepEqual(seen, ["input", "change"]);
});

test("0.9.2: два параметра графа с одним числом, место не совпало — своей ↺ нет", () => {
	const now = (k) => ({ a: 5, b: 5, c: 1 })[k];
	assert.equal(L.graphKey(["a", "b", "c"], now, 5, 2), undefined);
	assert.equal(L.graphKey(["a", "b", "c"], now, 5, 1), "b");
});

test("0.9.2: справа налево шкала зеркальна", () => {
	assert.equal(L.gripValue(9, 0, 118, 18, 0, 100, "1", true), "100");
	assert.equal(L.gripValue(109, 0, 118, 18, 0, 100, "1", true), "0");
});

test("0.9.2: бегунок без шага — движение пальца внутри одного целого не даёт ложных событий", () => {
	const C = cellStand();
	const { r, off } = C.add();
	r.step = "";
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	const seen = [];
	r.dispatchEvent = (e) => {
		seen.push(e.type);
		return true;
	};
	fireOn(g, "pointerdown", 48);
	// The number after each move, read apart from the events (plan 13, В15).
	const after = [];
	for (const x of [58, 58.5, 59, 59.5, 70, 70.2, 90]) {
		fireOn(g, "pointermove", x);
		after.push(r.value);
	}
	fireOn(g, "pointerup", 90);
	assert.ok(Number(r.value) >= 1 && Number.isInteger(Number(r.value)), `бегунок сдвинулся на целое: ${r.value}`);
	const changes = after.filter((v, i) => v !== (i ? after[i - 1] : "0")).length;
	assert.ok(changes >= 1, "число менялось");
	// One input for each change of the number.
	assert.equal(seen.filter((x) => x === "input").length, changes, `input на каждое изменение: ${after}`);
	off();
});

test("0.9.2: бегунок отключён, пока ждали захвата, — он не захватывается", () => {
	const C = cellStand();
	const timers = [];
	C.control.parentElement.defaultView.setTimeout = (f) => timers.push(f);
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	fireOn(g, "pointerdown", 48);
	r.disabled = true;
	for (const f of timers) f();
	assert.ok(!r.classList.contains("lg-sg-held"));
	off();
});

test("0.9.2: число изменили со стороны во время касания без сдвига — ни событий, ни отката", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	const seen = [];
	r.dispatchEvent = (e) => {
		seen.push(e.type);
		return true;
	};
	fireOn(g, "pointerdown", 48);
	r.value = "12";
	fireOn(g, "pointercancel", 48);
	assert.equal(r.value, "12");
	assert.deepEqual(seen, []);
	off();
});

test("0.9.2: захват указателя не удался — следующее касание работает", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	let once = true;
	g.setPointerCapture = () => {
		if (once) {
			once = false;
			throw new Error("нет указателя");
		}
	};
	fireOn(g, "pointerdown", 48, 1);
	// The first finger is gone; the next one (another pointer) takes the handle.
	fireOn(g, "pointerdown", 48, 2);
	fireOn(g, "pointermove", 120, 2);
	assert.notEqual(r.value, "0", "второй жест двигает число");
	fireOn(g, "pointerup", 120, 2);
	off();
});

test("0.9.2: захват потерян посреди движения без отпускания — число возвращается", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.notEqual(r.value, "0");
	fireOn(g, "lostpointercapture", 120);
	assert.equal(r.value, "0");
	off();
});

test("0.9.2: у отключённого бегунка касание ручки всплывает (свайп страницы как без ручки)", () => {
	const S = stand();
	S.r.disabled = true;
	for (const type of TOUCH) dispatch(S.g, type);
	assert.deepEqual(S.seen.pageBubble, TOUCH);
	S.off();
});

test("0.9.2: целое поле — вставка «1,5» даёт 1, минус сохраняется", () => {
	assert.equal(L.cleanTyped("1,5", 0), "1");
	assert.equal(L.cleanTyped("-5", 0), "-5");
	assert.equal(L.cleanTyped("5-", 0), "5");
	assert.equal(L.cleanTyped("1a,2.3", 2), "1,2", "второй разделитель обрывает число (план 12, А23)");
});

// ── Строка бегунка нашей вкладки (rows.ts) ───────────────────────────────────

/** An element of the row with Obsidian's helpers. */
class El extends Node {
	constructor(name, doc) {
		super(name);
		this._doc = doc;
	}
	get doc() {
		return this._doc;
	}
	get win() {
		return this._doc.defaultView;
	}
	createDiv(o) {
		return this.createEl("div", o);
	}
	createSpan(o) {
		return this.createEl("span", o);
	}
	createEl(tag, o = {}) {
		const e = new El(tag, this._doc);
		if (o.cls) e.className = o.cls;
		if (o.text) e.textContent = o.text;
		this.append(e);
		return e;
	}
	addClass(...c) {
		this.classList.add(...c);
	}
	removeClass(...c) {
		this.classList.remove(...c);
	}
	toggleClass(c, f) {
		this.classList.toggle(c, f);
	}
	hasClass(c) {
		return this.classList.contains(c);
	}
	focus() {
		this._doc.activeElement = this;
	}
	select() {}
}

/** One slider row of our tab on a small page, with a plugin that logs previews. */
function rowStand(id, vals = {}) {
	L.initTexts();
	const frames = [];
	const doc = new Node("doc");
	doc.body = new Node("body");
	doc.activeElement = null;
	doc.defaultView = { requestAnimationFrame: (f) => frames.push(f), matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => "" }) };
	globalThis.document = doc;
	globalThis.createFragment = (cb) => {
		const f = new El("frag", doc);
		cb(f);
		return f;
	};
	const page = new El("page", doc);
	doc.append(page);
	const settingEl = page.createDiv();
	const r = new FakeInput();
	r.max = "100";
	r.dispatchEvent = (e) => {
		for (const x of [...r.l]) if (x.type === e.type) x.f(e);
		return true;
	};
	let btn = null;
	const s = {
		settingEl,
		nameEl: settingEl.createDiv(),
		controlEl: settingEl.createDiv(),
		setDesc() {},
		addSlider(cb) {
			const sl = {
				setLimits(mn, mx, st) {
					r.min = String(mn);
					r.max = String(mx);
					r.step = String(st);
					return sl;
				},
				setValue(v) {
					r.value = String(v);
					return sl;
				},
				sliderEl: r,
			};
			s.controlEl.append(r);
			cb(sl);
		},
		addExtraButton(cb) {
			btn = s.controlEl.createDiv();
			const b = {
			setIcon: () => b,
			setTooltip: () => b,
			onClick: (f) => {
				btn.click = f;
				return b;
			},
			extraSettingsEl: btn,
		};
			cb(b);
		},
	};
	const log = vals.log ?? [];
	// The preview's owner as the plugin keeps it (main.ts): a row ends only a preview it began itself. Asked by the
	// setting's id (as before plan 12), the plugin ends whatever preview of that setting is on.
	const live = vals.live ?? { owner: null, id: null };
	const p = {
		value: (k) => vals[k] ?? 8,
		shown: (k) => (vals.shown ? vals.shown(k) : (vals[k] ?? 8)),
		advice: (k) => (vals.advice ? vals.advice(k) : 8),
		setLive: (k, v, o) => {
			live.owner = o;
			live.id = k;
			log.push(["live", k, v]);
		},
		endLiveOf: (o) => {
			if (typeof o === "string" ? live.id !== o : live.owner !== o) return;
			live.owner = null;
			live.id = null;
			log.push(["end", "own"]);
		},
		endLive: () => log.push(["endAll"]),
		setValue: (k, v) => log.push(["set", k, v]),
		resetValue: (k) => log.push(["reset", k]),
		noteGap: () => 0,
	};
	const h = { plugin: p, update() {}, hint() {} };
	L.rowFor(h, L.settingById(id)).render(s);
	const field = s.controlEl.kids.find((k) => k.kids?.some((x) => x.className === "lgs-num"))?.kids.find((x) => x.className === "lgs-num");
	const run = () => {
		for (const f of frames.splice(0)) f(0);
	};
	const fire = (type) => r.dispatchEvent({ type });
	const key = (k) => {
		for (const l of [...field.l]) if (l.type === "keydown") l.f({ key: k, preventDefault() {}, stopPropagation() {} });
	};
	return { s, r, field, btn: () => btn, log, run, fire, key, settingEl, live, page };
}

test("0.9.2: строка вкладки — число, выставленное кодом, видно в её поле", () => {
	const R = rowStand("gap");
	R.r.value = "12";
	R.fire("lg-value");
	assert.equal(R.field.value, "12");
});

test("0.9.2: строка вкладки — бегунок отключён посреди предпросмотра: предпросмотр заканчивается", () => {
	const R = rowStand("gap");
	R.r.value = "12";
	R.fire("input");
	assert.deepEqual(R.log.at(-1), ["live", "gap", 12]);
	R.r.disabled = true;
	// No event after it: the row's frame sees it (plan 12, А25, А38).
	R.run();
	assert.deepEqual(R.log.at(-1), ["end", "own"]);
	assert.equal(R.r.value, "8", "число вернулось к сохранённому");
	R.r.value = "13";
	R.fire("input");
	assert.ok(!R.log.some((x) => x[0] === "live" && x[2] === 13), "отключённый не просматривается");
});

test("0.9.2: строка ушла посреди предпросмотра (перерисовка, другая страница) — заканчивается её предпросмотр", () => {
	const R = rowStand("gap");
	R.r.value = "12";
	R.fire("input");
	R.run();
	assert.ok(!R.log.some((x) => x[0] === "end"), "строка на месте — предпросмотр идёт");
	R.settingEl.remove();
	R.run();
	assert.deepEqual(R.log.at(-1), ["end", "own"], "только свой");
});

test("0.9.2: строка вкладки — стрелки убирают красную рамку числа вне диапазона", () => {
	const R = rowStand("gap");
	R.field.value = "999";
	for (const l of [...R.field.l]) if (l.type === "input") l.f({});
	assert.ok(R.field.hasClass("lgs-num-bad"));
	R.key("ArrowDown");
	assert.ok(!R.field.hasClass("lgs-num-bad"));
});

test("0.9.2: строка «после другой» — ↺ по сохранённому смещению, даже если суммы упёрлись в край", () => {
	const R = rowStand("popGlass", { popGlass: 20, shown: (k) => (k === "glass" ? 90 : 100), advice: (k) => (k === "popGlass" ? 16 : 8) });
	assert.ok(!R.btn().hasClass("lgs-hidden"), "↺ видна: смещение 20 ≠ совету 16");
});

test("0.9.2: состояние ↺ — своё у каждого окна и настройки, а не общее по названию", () => {
	const mk = (doc) => {
		const b = new El("btn", doc);
		doc.append(b);
		return b;
	};
	const docOf = () => {
		const d = new Node("doc");
		d.body = new Node("body");
		const fr = [];
		d.defaultView = { requestAnimationFrame: (f) => fr.push(f), matchMedia: () => ({ matches: false }) };
		d.fr = fr;
		return d;
	};
	const A = docOf();
	const B = docOf();
	globalThis.document = A;
	L.showBack(mk(A), true, "k");
	L.showBack(mk(B), false, "k");
	assert.equal(B.fr.length, 0, "другое окно начинает без движения");
	L.showBack(mk(A), false, "k2");
	assert.equal(A.fr.length, 0, "другая настройка того же окна — тоже");
	L.showBack(mk(A), false, "k");
	assert.equal(A.fr.length, 1, "та же настройка того же окна — движение");
});

test("0.9.2: сбой при первом поиске окон с бегунками — уже созданные наблюдатели снимаются", () => {
	const doc = new Node("doc");
	const mos = [];
	doc.defaultView = {
		addEventListener() {},
		removeEventListener() {},
		ResizeObserver: class {
			observe() {}
			disconnect() {}
		},
		MutationObserver: class {
			constructor() {
				this.on = false;
				mos.push(this);
			}
			observe() {
				this.on = true;
			}
			disconnect() {
				this.on = false;
			}
		},
		requestAnimationFrame: () => 1,
		cancelAnimationFrame() {},
	};
	const good = new Node("modal");
	const bad = new Node("modal");
	bad.matches = () => {
		throw new Error("сбой");
	};
	doc.querySelectorAll = () => [good, bad];
	const part = new L.Sliders({
		observer: { onBodyChildren: () => () => {}, onWorkspaceClass: () => () => {} },
		app: { workspace: { on: () => ({}), offref() {} } },
	});
	const undos = [];
	assert.throws(() => part.onDoc(doc, (f) => undos.push(f)));
	assert.ok(mos.some((m) => m.on), "наблюдатель первого окна успел встать");
	for (const f of undos.reverse()) f();
	assert.ok(mos.every((m) => !m.on), "после отмен все наблюдатели сняты");
});

// ── План 12 (итог круг 8) ─────────────────────────────────────────────────────

test("0.9.2: основа шага без min, шаг any, пробелы, границы по умолчанию, округление половины (план 12, А1–А5, А60)", () => {
	// А1: the field and the grip go by the step's base from the value attribute.
	assert.equal(L.formatValue("1", 1.25, "0.25"), "1.25");
	assert.equal(L.gripValue(9, 0, 118, 18, 0, 10, "1", false, "0.25"), "0.25", "ручка у левого края — по основе 0,25");
	assert.equal(L.gripValue(9, 0, 118, 18, 0, 10, "1", false, "2.75"), "0.75", "ниже min на шаг — вверх до достижимого");
	// А2: "any" keeps up to six digits.
	assert.equal(L.formatValue("any", 0.123456), "0.123456");
	// А3: spaces only between thousands.
	assert.equal(L.typedValue("1 2", { min: "0", max: "100", step: "1" }), null);
	assert.equal(L.typedValue("12 345,5", { min: "0", max: "99999", step: "0.5" }), 12345.5);
	// А4: no min, no max — 0 and 100.
	assert.equal(L.typedValue("150", { min: "", max: "", step: "1" }), 100);
	assert.equal(L.typedValue("-5", { min: "", max: "", step: "1" }), 0);
	// А5: half a step goes up, as the browser has it; small steps keep their digits.
	assert.equal(L.typedValue("0.15", { min: "0", max: "1", step: "0.1" }), 0.2);
	assert.equal(L.gripValue(59, 0, 118, 18, 0, 1e-11, "1e-13"), "5e-12");
	assert.equal(L.gripValue(59, 0, 118, 18, 0, 1e-11, "any"), String((50 / 100) * 1e-11));
	// А60: no min/max — the width counts 0 and 100, never «NaN».
	assert.equal(L.fieldWidthCh({ min: "", max: "", step: "0.01", value: "50" }, ""), 6.5);
});

test("0.9.2: поле по основе шага из value без min (план 12, А1)", () => {
	class BaseInput extends FakeInput {
		constructor() {
			super();
			this.min = "";
			this.max = "10";
			this.defaultValue = "0.25";
		}
	}
	const S = attachStand({ Input: BaseInput });
	S.r.value = "1.25";
	assert.equal(S.r.value, "1.25", "стенд держит основу 0,25");
	assert.equal(S.field().value, "1.25");
	S.a.off();
});

test("0.9.2: запись из обработчика lg-value во время жеста — чужое число, ручка его не откатывает (план 12, А6, А19–А20)", () => {
	const S = attachStand({ phone: true });
	const g = S.control.kids.find((k) => k.className === "lg-sg-grip");
	let once = true;
	S.r.addEventListener("lg-value", () => {
		if (once && S.r.value !== "0") {
			once = false;
			S.r.value = "33";
		}
	});
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.equal(S.r.value, "33", "запись из обработчика осталась");
	fireOn(g, "pointercancel", 120);
	assert.equal(S.r.value, "33", "отмена не затёрла чужое число");
	S.a.off();
});

test("0.9.2: часть снята из обработчика lg-value посреди записи ручки — откат к исходному, input после снятия не уходит (план 12, А19)", () => {
	const S = attachStand({ phone: true });
	const g = S.control.kids.find((k) => k.className === "lg-sg-grip");
	let done = false;
	S.r.addEventListener("lg-value", () => {
		if (!done && S.r.value !== "0") {
			done = true;
			S.a.off();
		}
	});
	fireOn(g, "pointerdown", 48);
	S.log.length = 0;
	fireOn(g, "pointermove", 120);
	assert.equal(S.r.value, "0", "число вернулось к исходному");
	assert.deepEqual(S.log.filter((x) => x !== "lg-value"), ["input", "change"], `события: ${S.log}`);
});

test("0.9.2: отмена после сдвига, когда число потом изменил кто-то другой, — без отката и без input (план 12, А20)", () => {
	const S = attachStand({ phone: true });
	const g = S.control.kids.find((k) => k.className === "lg-sg-grip");
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.notEqual(S.r.value, "0");
	S.r.value = "33";
	S.log.length = 0;
	fireOn(g, "pointercancel", 120);
	assert.equal(S.r.value, "33");
	assert.ok(!S.log.includes("input"), `input не ушёл: ${S.log}`);
	S.a.off();
});

test("0.9.2: захват без ошибки, но не состоялся (hasPointerCapture) — удержания нет (план 12, А21)", () => {
	const C = cellStand();
	const { r, off } = C.add();
	const g = C.control.kids.find((k) => k.className === "lg-sg-grip");
	g.hasPointerCapture = () => false;
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.equal(r.value, "0");
	off();
});

test("0.9.2: решение о касании принимается на его начале и держится до конца (план 12, А22)", () => {
	const S = stand();
	dispatch(S.g, "touchstart");
	S.r.disabled = true;
	dispatch(S.g, "touchmove");
	dispatch(S.g, "touchend");
	assert.deepEqual(S.seen.pageBubble, [], "включённое на старте касание целиком у ручки");
	dispatch(S.g, "touchstart");
	S.r.disabled = false;
	dispatch(S.g, "touchmove");
	dispatch(S.g, "touchend");
	assert.deepEqual(S.seen.pageBubble, ["touchstart", "touchmove", "touchend"], "отключённое на старте касание целиком у страницы");
	S.off();
});

test("0.9.2: число Obsidian отстало от бегунка — поле показывает число бегунка (план 12, А11)", () => {
	const S = attachStand({ src: "0" });
	S.r.value = "25";
	assert.equal(S.field().value, "25");
	S.srcEl.textContent = "25";
	S.r.value = "25";
	assert.equal(S.field().value, "25");
	S.a.off();
});

test("0.9.2: снятие поля из обработчика input при вводе числа — change не уходит (план 12, А12)", () => {
	const S = attachStand();
	S.r.addEventListener("input", () => S.a.off());
	const inp = S.field();
	for (const l of [...inp.l]) if (l.type === "focus") l.f({ type: "focus" });
	inp.value = "20";
	S.log.length = 0;
	for (const l of [...inp.l]) if (l.type === "blur") l.f({ type: "blur" });
	assert.ok(S.log.includes("input"));
	assert.ok(!S.log.includes("change"), `события: ${S.log}`);
});

test("0.9.2: отложенное выделение поля — только если фокус ещё на нём (план 12, А13)", () => {
	const S = attachStand();
	S.win.document = S.doc;
	S.part.docs.set(S.doc, []);
	const inp = S.field();
	let sel = 0;
	inp.select = () => sel++;
	S.doc.activeElement = inp;
	for (const l of [...inp.l]) if (l.type === "focus") l.f({ type: "focus" });
	S.doc.activeElement = new Node("other");
	S.runFrames();
	assert.equal(sel, 0, "фокус ушёл — выделения нет");
	S.doc.activeElement = inp;
	for (const l of [...inp.l]) if (l.type === "focus") l.f({ type: "focus" });
	S.runFrames();
	assert.equal(sel, 1, "фокус на месте — выделено (стенд верен)");
	S.a.off();
});

test("0.9.2: поле отключённого бегунка отключено и фокуса не берёт (план 12, А14)", () => {
	const S = attachStand();
	assert.equal(!!S.field().disabled, false);
	S.r.fsDisabled = true;
	S.r.dispatchEvent(new Event("lg-value"));
	assert.equal(S.field().disabled, true, "fieldset отключил — поле отключено");
	S.doc.activeElement = S.field();
	for (const l of [...S.field().l]) if (l.type === "focus") l.f({ type: "focus" });
	assert.notEqual(S.doc.activeElement, S.field(), "фокус снят");
	assert.equal(S.st.focused, null);
	S.r.fsDisabled = false;
	S.r.dispatchEvent(new Event("lg-value"));
	assert.equal(S.field().disabled, false, "включили — поле включено");
	S.a.off();
});

test("0.9.2: значение сброса, недостижимое по шагу, — ↺ после возврата скрыта (план 12, А15)", () => {
	const S = resetStand(false, { step: "4", value: "28", hooked: true });
	S.tap();
	for (let t = 0; t <= 2000; t += 50) S.tick(t);
	assert.equal(S.r.value, "12", "бегунок встал на ближайшее достижимое (10 по шагу 4 — 12, большее из двух)");
	assert.ok(S.btn.classList.contains("lg-sr-off"), "↺ скрыта");
	S.off();
});

test("0.9.2: нажатие ↺ из обработчика события возврата второй возврат не начинает (план 12, А16)", () => {
	const S = resetStand(false);
	let taps = 0;
	S.r.dispatchEvent = (e) => {
		if (e.type === "input" && taps < 3) {
			taps++;
			S.tap();
		}
		return true;
	};
	S.tap();
	S.tick(1);
	assert.ok(taps >= 1, "нажатие из обработчика было");
	assert.equal(S.queued(), 1, "кадр один");
	S.off();
});

test("0.9.2: кадр возврата, не изменивший число, input не шлёт (план 12, А17)", () => {
	const S = resetStand(false);
	const vals = [];
	S.r.dispatchEvent = (e) => {
		if (e.type === "input") vals.push(S.r.value);
		return true;
	};
	S.tap();
	for (let t = 1; t <= 60; t++) S.tick(t);
	assert.equal(S.r.value, "10");
	assert.ok(vals.length > 0);
	assert.equal(new Set(vals).size, vals.length, `каждый input — новое число: ${vals}`);
	S.off();
});

test("0.9.2: доводка сброса при снятии — чужая запись после input, change не уходит (план 12, А18)", () => {
	const S = resetStand(false);
	S.tap();
	S.tick(5);
	const seen = [];
	S.r.dispatchEvent = (e) => {
		seen.push(e.type);
		if (e.type === "input") S.r.value = "25";
		return true;
	};
	S.off();
	assert.equal(S.r.value, "25");
	assert.deepEqual(seen, ["input"]);
});

test("0.9.2: отключён до первого шага возврата — ни записи, ни событий (план 12, А59)", () => {
	const S = resetStand(false);
	const seen = [];
	S.r.dispatchEvent = (e) => {
		seen.push(e.type);
		return true;
	};
	S.tap();
	S.r.disabled = true;
	S.tick(10);
	assert.equal(S.r.value, "30");
	assert.deepEqual(seen, []);
	S.off();
});

test("0.9.2: возврат ↺ с перехватом value — запись из обработчика lg-value останавливает возврат (план 12, А6, А29)", () => {
	const S = resetStand(false, { hooked: true });
	let once = true;
	S.r.addEventListener("lg-value", () => {
		if (once && S.r.value !== "30") {
			once = false;
			S.r.value = "25";
		}
	});
	S.tap();
	for (let t = 1; t <= 200; t += 5) S.tick(t);
	assert.equal(S.r.value, "25", "чужое число осталось");
	S.off();
});

test("0.9.2: скрытая ↺ не держит зону касания (план 12, А57)", async () => {
	const fs = await import("node:fs");
	const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf8");
	assert.match(css, /\.lg-sr-btn\.lg-sr-off\.lg-hit::after\s*\{\s*pointer-events:\s*none;/);
});

test("0.9.2: вибрация — число, выставленное кодом, попадает в историю; шаг ручки вибрирует (план 12, А58)", async () => {
	const doc = new Node("doc");
	doc.body = new Node("body");
	doc.body.classList.add("is-phone");
	let buzz = 0;
	doc.defaultView = { navigator: { vibrate: () => buzz++ }, performance: { now: () => 0 }, setTimeout: () => 1, clearTimeout() {} };
	const part = new L.Haptics({ hooks: { onVibrate: () => () => {} } });
	const undos = [];
	part.onDoc(doc, (f) => undos.push(f));
	const r = new FakeInput();
	doc.append(r);
	const send = (type) => {
		for (const x of [...doc.l]) if (x.type === type) x.f({ type, target: r });
	};
	r.value = "10";
	send("input");
	assert.equal(buzz, 1, "шаг пальцем");
	r.value = "20";
	send("lg-value");
	await Promise.resolve();
	r.value = "10";
	send("input");
	assert.equal(buzz, 2, "после «10 → 20» кодом шаг обратно к 10 вибрирует");
	// The grip's write: lg-value, then input in the same task — that step vibrates.
	r.value = "30";
	send("lg-value");
	send("input");
	await Promise.resolve();
	assert.equal(buzz, 3);
	for (const f of undos) f();
});

test("0.9.2: ↺ строки у отключённого бегунка ничего не сбрасывает (план 12, А24, А37)", () => {
	const R = rowStand("gap", { gap: 12 });
	R.r.disabled = true;
	R.btn().click();
	assert.ok(!R.log.some((x) => x[0] === "reset"), "сброса нет");
	R.r.disabled = false;
	R.btn().click();
	assert.ok(R.log.some((x) => x[0] === "reset"), "включённый сбрасывается (стенд верен)");
});

test("0.9.2: строка — бегунок заменён внутри строки посреди предпросмотра: предпросмотр заканчивается (план 12, А25, А39)", () => {
	const R = rowStand("gap");
	R.r.value = "12";
	R.fire("input");
	R.run();
	assert.ok(!R.log.some((x) => x[0] === "end"));
	R.r.remove();
	R.run();
	assert.deepEqual(R.log.at(-1), ["end", "own"]);
});

test("0.9.2: старая строка не заканчивает предпросмотр новой строки той же настройки (план 12, А27, А39)", () => {
	const log = [];
	const live = { owner: null, id: null };
	const A = rowStand("gap", { log, live });
	A.r.value = "12";
	A.fire("input");
	const B = rowStand("gap", { log, live });
	B.r.value = "14";
	B.fire("input");
	A.settingEl.remove();
	A.run();
	assert.ok(!log.some((x) => x[0] === "end"), "предпросмотр новой строки идёт");
	assert.equal(live.id, "gap", "предпросмотр новой строки на месте");
});

test("0.9.2: строка сохраняет число, которое принял бегунок (план 12, А26)", () => {
	const R = rowStand("gap");
	R.r.max = "10";
	R.field.value = "12";
	R.key("Enter");
	assert.deepEqual(R.log.at(-1), ["set", "gap", 10]);
});

// ── onDoc целиком (план 12, А7–А10, А13, А32) ─────────────────────────────────

function docStand({ throwNumber = false, src = false } = {}) {
	const doc = new Node("doc");
	doc.body = new Node("body");
	doc.body.classList.add("is-phone");
	doc.activeElement = null;
	const root = new Node("modal");
	root.isRoot = true;
	const walk = (n, out) => {
		for (const k of n.kids) {
			if (k.type === "range") out.push(k);
			walk(k, out);
		}
		return out;
	};
	const qsa = (n) => (sel) => (sel.includes("range") ? walk(n, []) : []);
	root.querySelectorAll = qsa(root);
	root.matches = (sel) => sel.includes(".modal-container") && root.isRoot;
	const control = new Node("control");
	doc.append(root);
	root.append(control);
	doc.querySelectorAll = (sel) => (sel.includes(".modal-container") && root.isRoot ? [root] : []);
	const mos = [];
	const frames = new Map();
	let id = 0;
	const win = {
		HTMLInputElement: FakeInput,
		addEventListener() {},
		removeEventListener() {},
		getComputedStyle: () => ({ position: "relative", getPropertyValue: () => "24px" }),
		ResizeObserver: class {
			observe() {}
			disconnect() {}
		},
		MutationObserver: class {
			constructor(f) {
				this.f = f;
				this.on = false;
				mos.push(this);
			}
			observe(t, o) {
				this.t = t;
				this.o = o;
				this.on = true;
			}
			disconnect() {
				this.on = false;
			}
		},
		createEl: (tag) => new Node(tag),
		setTimeout: () => 1,
		clearTimeout() {},
		requestAnimationFrame: (f) => {
			frames.set(++id, f);
			return id;
		},
		cancelAnimationFrame: (i) => frames.delete(i),
		performance: { now: () => 0 },
		matchMedia: () => ({ matches: false }),
	};
	doc.defaultView = win;
	const r = new FakeInput();
	let srcEl = null;
	if (src) {
		srcEl = new Node("span");
		srcEl.classList.add("slider-value");
		srcEl.textContent = "0";
		control.append(srcEl);
	}
	control.append(r);
	const part = new L.Sliders({
		observer: { onBodyChildren: () => () => {}, onWorkspaceClass: () => () => {} },
		app: { workspace: { on: () => ({}), offref() {} } },
	});
	part.pluginDefault = () => undefined;
	part.graphDefault = () => undefined;
	if (throwNumber)
		part.number = () => {
			throw new Error("число упало");
		};
	let calls = 0;
	const orig = part.attachRange;
	part.attachRange = function (...a) {
		calls++;
		return orig.apply(this, a);
	};
	const undos = [];
	part.onDoc(doc, (f) => undos.push(f));
	const rootMo = () => mos.find((m) => m.t === root);
	const settle = () => {
		for (let i = 0; i < 20 && frames.size; i++) {
			const run = [...frames.values()];
			frames.clear();
			for (const f of run) f(0);
		}
	};
	const added = (n) => {
		rootMo().f([{ type: "childList", addedNodes: [n], removedNodes: [] }]);
		settle();
	};
	const removed = () => {
		rootMo().f([{ type: "childList", addedNodes: [], removedNodes: [new Node("x")] }]);
		settle();
	};
	const fieldIn = (c) => c.kids.find((k) => k.className === "lg-slider-num");
	const gripIn = (c) => c.kids.find((k) => k.className === "lg-sg-grip");
	const close = () => {
		for (const f of undos.reverse()) f();
	};
	return { doc, root, control, r, mos, rootMo, added, removed, settle, fieldIn, gripIn, calls: () => calls, close, src: srcEl };
}

test("0.9.2: onDoc — перенос бегунка не тратит лимит повторов, смена type туда и обратно ставит части снова (план 12, А7, А32)", () => {
	const D = docStand();
	assert.ok(D.fieldIn(D.control), "поставлен");
	let cell = D.control;
	for (let i = 0; i < 5; i++) {
		const next = new Node("control" + i);
		D.root.append(next);
		D.r.remove();
		next.append(D.r);
		D.added(D.r);
		assert.ok(D.fieldIn(next), `перенос ${i + 1}: поле в новой ячейке`);
		assert.ok(!D.fieldIn(cell), "из старой ячейки снято");
		cell = next;
	}
	D.r.type = "text";
	D.rootMo().f([{ type: "attributes", attributeName: "type", target: D.r, addedNodes: [], removedNodes: [] }]);
	D.settle();
	assert.ok(!D.fieldIn(cell), "не range — частей нет");
	D.r.type = "range";
	D.rootMo().f([{ type: "attributes", attributeName: "type", target: D.r, addedNodes: [], removedNodes: [] }]);
	D.settle();
	assert.ok(D.fieldIn(cell), "снова range — части снова");
	D.close();
});

test("0.9.2: onDoc — пропажа своих частей: не больше трёх установок, перенос поля в другую ячейку замечается (план 12, А7, А10, А32)", () => {
	const D = docStand();
	const other = new Node("control2");
	D.root.append(other);
	// Our field moved to another cell, still on the page: noticed, attached anew.
	const f0 = D.fieldIn(D.control);
	f0.remove();
	other.append(f0);
	D.removed();
	assert.ok(D.fieldIn(D.control), "после переноса поля — новое поле в своей ячейке");
	assert.equal(D.calls(), 2);
	// Taken away each time: attached at most three times in all.
	for (let i = 0; i < 4; i++) {
		D.fieldIn(D.control)?.remove();
		D.removed();
	}
	assert.equal(D.calls(), 3, "всего три установки");
	D.close();
});

test("0.9.2: onDoc — упавшая часть не повторяется, остальные работают (план 12, А7, А32)", () => {
	const err = console.error;
	console.error = () => {};
	try {
		const D = docStand({ throwNumber: true });
		for (let i = 0; i < 3; i++) D.removed();
		assert.equal(D.calls(), 1, "одна установка");
		assert.ok(D.gripIn(D.control), "ручка на месте");
		D.close();
	} finally {
		console.error = err;
	}
});

test("0.9.2: onDoc — бегунок вне корней не ставится; корень, переставший быть корнем, не наблюдается (план 12, А8, А13)", () => {
	const D = docStand();
	const out = new Node("outside");
	D.doc.append(out);
	D.r.remove();
	out.append(D.r);
	D.added(D.r);
	assert.equal(D.calls(), 1, "снаружи не поставлен");
	assert.ok(!D.fieldIn(out));
	D.root.isRoot = false;
	D.removed();
	assert.equal(D.rootMo().on, false, "наблюдение корня снято");
	D.close();
});

test("0.9.2: onDoc — исходное число Obsidian заменено: бегунок ставится заново (план 12, А10)", () => {
	const D = docStand({ src: true });
	assert.equal(D.calls(), 1);
	D.src.remove();
	D.removed();
	assert.equal(D.calls(), 2, "число Obsidian пропало — поставлен заново");
	D.close();
});

// ── План 13 (итог круг 9) ─────────────────────────────────────────────────────

test("0.9.2: крошечный шаг у границы не выходит за max (план 13, В1)", () => {
	assert.equal(L.typedValue("1", { min: "0", max: "9.6e-13", step: "1e-13" }), 9e-13);
});

test("0.9.2: часть упала после того, как положила свой элемент, — state() не видит пропажи (план 13, В3)", () => {
	const S = attachStand({ phone: true });
	S.a.off();
	const orig = S.part.number;
	S.part.number = function (r, st, els) {
		const off = orig.call(this, r, st, els);
		off();
		throw new Error("число упало после установки");
	};
	const err = console.error;
	console.error = () => {};
	try {
		const a = S.part.attachRange(S.r, S.st);
		assert.equal(a.state(), "ok");
		a.off();
	} finally {
		console.error = err;
	}
});

test("0.9.2: текст Obsidian «1 000» — тысяча, а не 1 (план 13, В4)", () => {
	class BigInput extends FakeInput {
		constructor() {
			super();
			this.max = "5000";
		}
	}
	const S = attachStand({ Input: BigInput, src: "1 000" });
	S.r.value = "1";
	assert.equal(S.field().value, "1");
	S.a.off();
});

test("0.9.2: ↺ бегунка без шага на большой шкале видна при отклонении на единицу (план 13, В5)", () => {
	const S = resetStand(false, { step: "", value: "11", max: "1000000", hooked: true });
	assert.ok(!S.btn.classList.contains("lg-sr-off"), "11 ≠ 10 — ↺ видна");
	S.off();
});

test("0.9.2: отмена, при которой обратная запись не изменила число, input не шлёт (план 13, В6)", () => {
	const S = attachStand({ phone: true });
	const g = S.control.kids.find((k) => k.className === "lg-sg-grip");
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	const v = S.r.value;
	assert.notEqual(v, "0");
	// The bounds changed during the hold: the old number is no longer reachable, going back keeps this one.
	S.r.min = v;
	S.log.length = 0;
	fireOn(g, "pointercancel", 120);
	assert.equal(S.r.value, v);
	assert.ok(!S.log.includes("input"), `input не ушёл: ${S.log}`);
	S.a.off();
});

test("0.9.2: палец остался на странице — следующее касание ручки решается заново (план 13, В7)", () => {
	const S = stand();
	dispatch(S.g, "touchstart", { touches: [1], targetTouches: [1] });
	dispatch(S.g, "touchend", { touches: [2], targetTouches: [] });
	S.r.disabled = true;
	S.seen.pageBubble.length = 0;
	dispatch(S.g, "touchstart", { touches: [2, 3], targetTouches: [3] });
	assert.deepEqual(S.seen.pageBubble, ["touchstart"], "отключённый на новом старте — касание у страницы");
	S.off();
});

test("0.9.2: onDoc — после лимита пропаж бегунок, перенесённый в другую ячейку, ставится (план 13, В2)", () => {
	const D = docStand();
	for (let i = 0; i < 4; i++) {
		D.fieldIn(D.control)?.remove();
		D.removed();
	}
	assert.equal(D.calls(), 3, "лимит в этой ячейке");
	const cell = new Node("control9");
	D.root.append(cell);
	D.r.remove();
	cell.append(D.r);
	D.added(D.r);
	assert.ok(D.fieldIn(cell), "в новой ячейке части стоят");
	D.close();
});

test("0.9.2: ↺ снята из обработчика lg-value во время записи кадра — сброс доводится до конца (план 13, В16)", () => {
	const S = resetStand(false, { hooked: true });
	let done = false;
	S.r.addEventListener("lg-value", () => {
		if (!done && S.r.value !== "30") {
			done = true;
			S.off();
		}
	});
	S.tap();
	S.tick(5);
	assert.ok(done, "снятие было");
	assert.equal(S.r.value, "10", "сброс доведён");
	assert.ok(S.log.includes("change"), `change ушёл: ${S.log}`);
});

test("0.9.2: во время отката ручки обработчик lg-value записал своё — ни input, ни change (план 13, В17)", () => {
	const S = attachStand({ phone: true });
	const g = S.control.kids.find((k) => k.className === "lg-sg-grip");
	fireOn(g, "pointerdown", 48);
	fireOn(g, "pointermove", 120);
	assert.notEqual(S.r.value, "0");
	let once = true;
	S.r.addEventListener("lg-value", () => {
		if (once && S.r.value === "0") {
			once = false;
			S.r.value = "33";
		}
	});
	S.log.length = 0;
	fireOn(g, "pointercancel", 120);
	assert.equal(S.r.value, "33");
	assert.ok(!S.log.includes("input") && !S.log.includes("change"), `событий нет: ${S.log}`);
	S.a.off();
});

test("0.9.2: ↺ снята из обработчика lg-value на последнем кадре — input и change уходят (план 13, В16, Codex 13б)", () => {
	const S = resetStand(false, { hooked: true });
	let done = false;
	S.r.addEventListener("lg-value", () => {
		if (!done && S.r.value === "10") {
			done = true;
			S.off();
		}
	});
	S.tap();
	S.log.length = 0;
	S.tick(5000);
	assert.ok(done, "снятие на кадре, записавшем значение сброса");
	assert.equal(S.r.value, "10");
	assert.ok(S.log.includes("input") && S.log.includes("change"), `события: ${S.log}`);
});

// ── План 14 (итог круг 10) ────────────────────────────────────────────────────

test("0.9.2: max чуть меньше целого при шаге 1 — число не за max (план 14, Г1)", () => {
	assert.equal(L.typedValue("1", { min: "0", max: "0.99999995", step: "1" }), 0);
	assert.equal(L.typedValue("1", { min: "0", max: "0.9999999999995", step: "1" }), 0);
	assert.equal(L.typedValue("0.3", { min: "0", max: "0.3", step: "0.1" }), 0.3);
	assert.equal(L.typedValue("0.4", { min: "0", max: "0.35", step: "0.1" }), 0.3);
	assert.equal(L.typedValue("1", { min: "0", max: "9.6e-13", step: "1e-13" }), 9e-13);
});

test("0.9.2: доводка сброса внутри чужой записи — обработчик её lg-value записал своё: событий нет (план 14, Г2)", () => {
	const S = resetStand(false, { hooked: true });
	let off = false;
	S.r.addEventListener("lg-value", () => {
		// The frame's write: the part is taken off; the finishing write of the default is answered with someone's number.
		if (!off && S.r.value !== "30") {
			off = true;
			S.off();
			return;
		}
		if (off && S.r.value === "10") S.r.value = "33";
	});
	S.tap();
	S.log.length = 0;
	S.tick(5);
	assert.equal(S.r.value, "33");
	assert.ok(!S.log.includes("input") && !S.log.includes("change"), `событий нет: ${S.log}`);
});

test("0.9.2: откат ручки внутри чужой записи — обработчик его lg-value записал своё: событий нет (план 14, Г2)", () => {
	const S = attachStand({ phone: true });
	const g = S.control.kids.find((k) => k.className === "lg-sg-grip");
	let off = false;
	S.r.addEventListener("lg-value", () => {
		if (!off && S.r.value !== "0") {
			off = true;
			S.a.off();
			return;
		}
		if (off && S.r.value === "0") S.r.value = "33";
	});
	fireOn(g, "pointerdown", 48);
	S.log.length = 0;
	fireOn(g, "pointermove", 120);
	assert.equal(S.r.value, "33");
	assert.ok(!S.log.includes("input") && !S.log.includes("change"), `событий нет: ${S.log}`);
});

// ── План 15 (итог круг 11) ────────────────────────────────────────────────────

test("0.9.2: шаг с хвостовыми нулями — допустимый максимум достижим; строгие границы (план 15, Д1)", () => {
	assert.equal(L.decimals("0.10000000000000"), 1);
	assert.equal(L.decimals("1.0"), 0);
	assert.equal(L.decimals("1.50e-2"), 3);
	assert.equal(L.typedValue("4.1", { min: "0", max: "4.1", step: "0.10000000000000" }), 4.1);
	assert.equal(L.typedValue("1", { min: "0", max: "0.9999999999999999", step: "1" }), 0);
});
