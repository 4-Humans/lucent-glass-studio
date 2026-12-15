/**
 * Part «Ползунки: число, сброс, захват бегунка» (were the trial inserts phone/pc-slider-number.js, 07.12 п. 41;
 * phone/pc-slider-reset.js, 07.12 п. 48; phone-slider-grip.js, 07.12 п. 47). Every Obsidian slider (input type=range):
 * the graph's «Силы» and «Отображение», the local graph, the settings of Obsidian and of plugins, other windows.
 *
 * 1. Number (all devices). The number next to the slider becomes a field. Obsidian shows the number itself
 *    (span.slider-value): the field takes its place, the number hides and stays the source (Obsidian updates it while
 *    the thumb moves, the field repeats it). No such number: the field goes before the slider. A tap gives the number
 *    keyboard, the text is selected whole. «Готово», Enter or leaving the field: the value is held to min…max, rounded to
 *    the step, the slider goes there and gets input and change, so Obsidian applies it as after a drag. A comma counts as
 *    a point; text that is no number brings the old value back; Esc cancels; text left as it was changes nothing.
 *    The field is as wide as the longest value of this slider. With the keyboard up, the panel or window around the
 *    field scrolls inside itself so the field stands above the keyboard (gap --size-4-3); the window itself does not move.
 *    Leaving the field drops the selection, so the next tap does not land on selected text (Android's «Вырезать» bar).
 * 2. Reset ↺ (all devices). On the right of the row; seen only while the value differs from the default; shows and fades
 *    by opacity (350 / 250), presses to 92 %. A tap brings the default back: the thumb rides there in 250 ms, the slider
 *    gets input on the way and change at the end. Defaults: the graph's own (each panel section's «restore defaults»
 *    is called idle and only read); in Obsidian's settings Obsidian's own ↺ button is moved to the right and shown by its
 *    own state; Graph Color Legend from its code (no button of its own). A slider with no known default gets none.
 * 3. Grip (phone and tablet). The slider itself takes no touches: a tap on the line beside the thumb moves nothing and a
 *    finger on the line scrolls the menu. An invisible 44 × 44 handle lies over the thumb and follows the value (drag,
 *    typed number, reset, any value set by code, size changes), never over the field or the button. Vertical movement is
 *    the menu's scroll (the value comes back if it moved); the thumb is taken after 150 ms or when the finger clearly goes
 *    sideways (8 px, more than up or down), and moves by as much as the finger, without jumping under it. While taken
 *    the thumb is a little bigger and accent-coloured. A touch on the handle does not bubble on (0.9.2): Obsidian's swipe of
 *    the settings page would otherwise carry the slider away under the finger.
 *
 * Rows of our own settings tab (.lgs-tab, and .lgs-row on its inner pages) build their own number and «вернуть совет»: only the grip is added there.
 * Sliders are looked for where they live (windows on <body>, the graph panels), not in the whole page, so the editor's
 * typing is never watched. Class names stay those of the inserts: phone-hit-area.js (still an insert) relies on them.
 */
import { setIcon } from "obsidian";
import { Part, asElement, asHTMLElement, elIn, foldTimes, lessMotion, type Where } from "../core/part";
import { t } from "../i18n";

const RANGE = "input[type=range]";
/**
 * Where sliders live: every window on <body> (in .modal-container; the computer's own
 * settings window of Obsidian 1.15 puts .modal.mod-settings straight on <body>)
 * and every graph panel (the main graph, the local graph).
 */
const ROOTS = ".modal-container, body > .modal, .graph-controls";
const GRIP = 44;
/** Touches that never leave the grip (0.9.2). */
const TOUCH_TYPES = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;
/**
 * How many grips hold lgs-pos-rel on a cell (0.9.2). The tab may put a new slider into the same cell: the new grip comes
 * before the old one leaves, so the class stays until the last grip of the cell is gone (Xiaomi 15.12: with a class of
 * its own per grip, the old one took it away and the new handle stood 78 px above its slider).
 */
const relOwners = new WeakMap<HTMLElement, number>();
const HOLD = 150;
const SLOP = 8;
const REVEAL_AT = [0, 150, 350, 600];


// ── Pure rules (tests) ────────────────────────────────────────────────────────

/**
 * Digits after the point in a number as written, trailing zeros not counted: "0.01" → 2, "1e-3" → 3, "2.5e-2" → 3, "1e+3" → 0,
 * "0.10000000000000" → 1 (Codex 0.9.2, круг 11), "1.0" → 0.
 */
export function decimals(s: string): number {
	const m = /^\s*[+-]?\d*(?:\.(\d*))?(?:e([+-]?\d+))?\s*$/i.exec(s);
	if (!m) return 0;
	const frac = (m[1] ?? "").replace(/0+$/, "");
	return Math.max(0, frac.length - Number(m[2] ?? 0));
}

/**
 * The step as the browser has it (0.9.2, Codex круг 8): "any" is no step; no step, a step that is no number, zero or less
 * is the default step 1.
 */
function stepText(step: string): string {
	if (step.trim().toLowerCase() === "any") return "any";
	const s = parseFloat(step);
	return Number.isFinite(s) && s > 0 ? step.trim() : "1";
}

/** A range's bounds as the browser has them: no min is 0, no max is 100, a max below min is min. */
function bounds(r: { min: string; max: string }): { mn: number; mx: number } {
	const a = parseFloat(r.min);
	const b = parseFloat(r.max);
	const mn = Number.isFinite(a) ? a : 0;
	const mx = Number.isFinite(b) ? b : 100;
	return { mn, mx: Math.max(mn, mx) };
}

/** The base of the step, as text: min, else the value attribute, else 0 (as the browser has it). */
export function baseOf(r: { min: string; defaultValue?: string }): string {
	if (Number.isFinite(parseFloat(r.min))) return r.min.trim();
	const d = r.defaultValue ?? "";
	return Number.isFinite(parseFloat(d)) ? d.trim() : "0";
}

/**
 * x put on the step from its base and kept between mn and mx, as the browser does it: the nearest one, the greater of two
 * (0.15 by 0.1 → 0.2); past max after the rounding, one step down; past min, one step up. "any": x as it is.
 */
function snap(x: number, mn: number, mx: number, step: string, base: string): number {
	const s = stepText(step);
	let v = Math.min(mx, Math.max(mn, x));
	if (s === "any") return v;
	const st = parseFloat(s);
	const bv = parseFloat(base);
	const b = Number.isFinite(bv) ? bv : 0;
	const dec = Math.min(15, Math.max(decimals(s), decimals(base)) + 1);
	v = Number((b + Math.round(Number(((v - b) / st).toFixed(9))) * st).toFixed(dec));
	// Strictly, after the decimal rounding: no tolerance lets a number past the bounds (Codex 0.9.2, круг 9, п. 1; план 14).
	if (v > mx) v = Number((v - st).toFixed(dec));
	if (v < mn) v = Number((v + st).toFixed(dec));
	return v;
}

/**
 * A slider value as the field shows it: by the digits of the step and of the step's base (0.25 + 1 → 1.25); "any": up to six
 * digits after the point, without trailing zeros.
 */
export function formatValue(step: string, v: number, base = ""): string {
	if (!Number.isFinite(v)) return "";
	const s = stepText(step);
	if (s === "any") return String(Number(v.toFixed(6)));
	return v.toFixed(Math.min(20, Math.max(decimals(s), decimals(base))));
}

export interface RangeLike {
	min: string;
	max: string;
	step: string;
	value: string;
	/** The value attribute: the step's base when there is no min, as the browser has it. */
	defaultValue?: string;
}

/** Field width in ch: the longest of min, max, the shown number and the value; at least 2, plus half a ch. */
export function fieldWidthCh(r: RangeLike, shown: string): number {
	const { mn, mx } = bounds(r);
	const base = baseOf(r);
	const f = (v: number) => formatValue(r.step, v, base);
	const c = [f(mn), f(mx), shown, f(parseFloat(r.value))].map((s) => s.trim().length);
	return Math.max(2, ...c) + 0.5;
}

/**
 * The number in typed text: a comma counts as a point; spaces only between thousands («1 000», «12 345,5»; «1 2» is no
 * number). null when it is no number.
 */
function parseTyped(text: string): number | null {
	let raw = text.trim().replace(",", ".");
	if (/\s/.test(raw)) {
		if (!/^[+-]?\d{1,3}(?:\s\d{3})+(?:\.\d*)?$/.test(raw)) return null;
		raw = raw.replace(/\s/g, "");
	}
	const v = Number(raw);
	return raw === "" || !Number.isFinite(v) ? null : v;
}

/**
 * What typed text puts on the slider: held to min…max (no min: 0, no max: 100) and rounded to the step from its base (min,
 * else the value attribute, else 0), never past min or max after the rounding (min 0, max 10, step 4: 10 → 8); null when it
 * is no number.
 */
export function typedValue(text: string, r: Omit<RangeLike, "value">): number | null {
	const v = parseTyped(text);
	if (v === null) return null;
	const { mn, mx } = bounds(r);
	return snap(v, mn, mx, r.step, baseOf(r));
}

/**
 * The value under a finger at x on a slider (left, width, thumb width), by the step from its base (as typedValue); as the
 * slider's text. RTL: the scale is mirrored.
 */
export function gripValue(x: number, left: number, width: number, thumb: number, min: number, max: number, step: string, rtl = false, base = ""): string {
	let f = (x - (left + thumb / 2)) / Math.max(1, width - thumb);
	f = Math.min(1, Math.max(0, f));
	if (rtl) f = 1 - f;
	const v = snap(min + f * (max - min), min, max, step, base === "" ? String(min) : base);
	return String(v);
}

/** The reset ride: the theme's opening curve, cubic-bezier(.33,1,.68,1) ≈ ease-out cubic. */
export function rideEase(x: number): number {
	return 1 - Math.pow(1 - x, 3);
}

/**
 * Which graph setting a slider shows: by its place among the section's sliders when the value agrees, else by the
 * value alone — only when one setting has it (two with the same number: none, so ↺ never brings another one's default).
 * `keys` are the section's number settings in Obsidian's order.
 */
export function graphKey(keys: readonly string[], now: (k: string) => number, value: number, index: number): string | undefined {
	const k = keys[index];
	if (k !== undefined && Math.abs(now(k) - value) < 1e-9) return k;
	const all = keys.filter((x) => Math.abs(now(x) - value) < 1e-9);
	return all.length === 1 ? all[0] : undefined;
}

/** Defaults of our plugins that have no reset button of their own: value and a pattern of the row's name. */
export const PLUGIN_DEFAULTS: Record<string, Record<string, [number, RegExp]>> = {
	"graph-color-legend": { fontSize: [13, /шрифт|font/i], opacity: [85, /фон|opacity|background/i] },
};

/** A plugin slider's setting: by the plugin's current value, or, when that is not one, by the row's name. */
export function pluginKey(table: Record<string, [number, RegExp]>, settings: Record<string, unknown>, value: number, name: string): string | undefined {
	let ks = Object.keys(table).filter((k) => typeof settings[k] === "number" && Math.abs(Number(settings[k]) - value) < 1e-9);
	if (ks.length !== 1) ks = Object.keys(table).filter((k) => table[k]?.[1].test(name));
	return ks.length === 1 ? ks[0] : undefined;
}

// ── Obsidian's own pieces (not in its typings) ────────────────────────────────

interface GraphSection {
	el?: HTMLElement;
	optionListeners?: Record<string, () => unknown>;
	setDefaultOptions?: () => void;
	setOptions?: (x: unknown) => void;
}
type GraphEngine = Record<string, GraphSection | undefined>;
interface GraphViewLike {
	containerEl?: HTMLElement;
	dataEngine?: GraphEngine;
	engine?: GraphEngine;
}
interface AppInside {
	setting?: { activeTab?: { id?: string } };
	plugins?: { plugins?: Record<string, { settings?: Record<string, unknown> } | undefined> };
}

const phoneOrTablet = (doc: Document) => doc.body.classList.contains("is-phone") || doc.body.classList.contains("is-tablet");

function asRange(n: unknown): HTMLInputElement | null {
	const el = asHTMLElement(n);
	return el && el.tagName === "INPUT" && (el as HTMLInputElement).type === "range" ? (el as HTMLInputElement) : null;
}

/** Disabled by itself or by a disabled fieldset around it (0.9.2). */
function disabled(r: HTMLInputElement): boolean {
	return r.disabled || (typeof r.matches === "function" && r.matches(":disabled"));
}

const bubble = (r: HTMLInputElement, type: string) => r.dispatchEvent(new Event(type, { bubbles: true }));

/**
 * One watch of `value` per slider (0.9.2, was the grip's own): a value set by code (reset, typed number, another plugin)
 * gives the event lg-value, so the number, ↺ and the handle follow it on every device. `last` is the value as the slider
 * holds it right after our write, before lg-value goes out: a change made by a listener of lg-value is then seen.
 */
const hooks = new WeakMap<HTMLInputElement, { last: string | null; depth: number; cap: { v: string | null } | null }>();

function hookValue(r: HTMLInputElement, win: typeof window): (() => void) | null {
	const own = Object.getOwnPropertyDescriptor(r, "value");
	// Another plugin's value of its own: only a full accessor that can be replaced is wrapped; anything else stays as it is.
	if (own && (!own.configurable || !own.get || !own.set)) return null;
	const base = own ?? Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value");
	if (!base?.get || !base.set) return null;
	const d = base;
	const hook = { last: null as string | null, depth: 0, cap: null as { v: string | null } | null };
	const mine: PropertyDescriptor = {
		configurable: true,
		get(this: HTMLInputElement) {
			return d.get?.call(this) as string;
		},
		set(this: HTMLInputElement, v: string) {
			// A write from a listener of lg-value (nested) does not pass for the outer one: last is the outer write's (Codex 0.9.2, круг 8, п. 8).
			hook.depth++;
			try {
				d.set?.call(this, v);
				const after = String(d.get?.call(this));
				if (hook.depth === 1) hook.last = after;
				// The write() that set the trap gets the number right after its own write, before lg-value (Codex 0.9.2, круг 10, п. 2, 3).
				if (hook.cap) {
					hook.cap.v = after;
					hook.cap = null;
				}
				this.dispatchEvent(new Event("lg-value"));
			} finally {
				hook.depth--;
			}
		},
	};
	Object.defineProperty(r, "value", mine);
	hooks.set(r, hook);
	return () => {
		hooks.delete(r);
		// Ours is still there: the value before us comes back. Someone put another one on after us: theirs stays.
		const now = Object.getOwnPropertyDescriptor(r, "value");
		if (now && now.get === mine.get && now.set === mine.set) {
			if (own) Object.defineProperty(r, "value", own);
			else Reflect.deleteProperty(r, "value");
		}
	};
}

/** Puts a value on the slider; returns it as the slider holds it right after the write (rounded by the browser). */
function write(r: HTMLInputElement, s: string): string {
	const h = hooks.get(r);
	if (!h) {
		r.value = s;
		return r.value;
	}
	// At any depth (a write from a listener of another write's lg-value too): the number right after this write.
	const cap = { v: null as string | null };
	const prev = h.cap;
	h.cap = cap;
	try {
		r.value = s;
	} finally {
		h.cap = prev;
	}
	return cap.v ?? r.value;
}

/** A slider as attached: the way to take its parts off, and whether they still stand as set. */
interface Attached {
	off: () => void;
	/** ok; moved (another cell, window or root, no longer a range); lost (a piece of the cell taken away or moved). */
	state: () => "ok" | "moved" | "lost";
}

/** Per window: the field that has the keyboard, and what watches its panel. */
interface DocState {
	doc: Document;
	win: typeof window;
	focused: HTMLInputElement | null;
	ro: ResizeObserver;
}

/** Steps done, each with its undo: a failure halfway takes back what was done, and so does off() (0.9.2). */
function undoList() {
	const undo: Array<() => void> = [];
	const rollback = () => {
		for (const step of undo.splice(0).reverse()) {
			try {
				step();
			} catch (e) {
				console.error("Lucent Glass Studio: part sliders", e);
			}
		}
	};
	return { undo, rollback };
}

/**
 * A slider whose pieces were taken away (ours, Obsidian's number or ↺) is attached again at most this many times: no endless
 * loop with someone who takes them away each time. Moved or retyped sliders do not count (Codex 0.9.2, круг 8, п. 9, 10).
 */
const AGAIN = 3;

export class Sliders extends Part {
	readonly id = "sliders";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const st: DocState = { doc, win, focused: null, ro: new win.ResizeObserver(() => this.reveal(st)) };
		const onVV = () => this.reveal(st);
		win.addEventListener("resize", onVV);
		win.visualViewport?.addEventListener("resize", onVV);
		undo(() => {
			win.removeEventListener("resize", onVV);
			win.visualViewport?.removeEventListener("resize", onVV);
			st.ro.disconnect();
		});

		const done = new Map<HTMLInputElement, Attached>();
		// Pieces taken away: how many times, and in which cell (the limit holds only there — Codex 0.9.2, круг 9, п. 2).
		const again = new WeakMap<HTMLInputElement, { n: number; parent: Element | null }>();
		const blocked = (r: HTMLInputElement) => {
			const a = again.get(r);
			return !!a && a.n >= AGAIN && a.parent === r.parentElement;
		};
		const roots = new Map<Element, MutationObserver>();
		let pend: Element[] = [];
		let raf = 0;
		let rootsRaf = 0;
		// Cleanup first: a failure in the first look for roots leaves nothing behind (0.9.2).
		undo(() => {
			if (raf) win.cancelAnimationFrame(raf);
			if (rootsRaf) win.cancelAnimationFrame(rootsRaf);
			for (const mo of roots.values()) mo.disconnect();
			roots.clear();
			for (const a of done.values()) a.off();
			done.clear();
		});
		const later = () => {
			if (!raf) raf = win.requestAnimationFrame(flush);
		};
		const scan = (root: Element) => {
			const list = root.matches(RANGE) ? [root] : Array.from(root.querySelectorAll(RANGE));
			for (const el of list) {
				const r = asRange(el);
				// Only a slider of this window inside a root (Codex 0.9.2, круг 8, п. 11).
				if (r && !done.has(r) && r.isConnected && r.parentElement && r.ownerDocument === doc && r.closest(ROOTS) && !blocked(r))
					done.set(r, this.attachRange(r, st));
			}
		};
		const sweep = () => {
			for (const [r, a] of done) {
				const now = a.state();
				if (now === "ok") continue;
				a.off();
				done.delete(r);
				// Still on the page: attached anew next frame (a part that failed is not tried again — it is not looked at).
				if (r.isConnected) {
					if (now === "lost") {
						const a = again.get(r);
						again.set(r, { n: a && a.parent === r.parentElement ? a.n + 1 : 1, parent: r.parentElement });
					}
					pend.push(r);
					later();
				}
			}
			// A root gone, or no longer a root (Codex 0.9.2, круг 8, п. 13).
			for (const [el, mo] of roots)
				if (!el.isConnected || !el.matches(ROOTS)) {
					mo.disconnect();
					roots.delete(el);
				}
		};
		const flush = () => {
			raf = 0;
			const p = pend;
			pend = [];
			for (const n of p) if (n.isConnected) scan(n);
			sweep();
		};
		const watchRoot = (el: Element) => {
			if (roots.has(el)) return;
			const mo = new win.MutationObserver((list) => {
				let any = false;
				for (const m of list) {
					// Disabled or enabled (the slider or a fieldset around it): the field and ↺ follow (Codex 0.9.2, круг 8, п. 69).
					if (m.type === "attributes" && m.attributeName === "disabled") {
						const e = asElement(m.target);
						const list2 = e ? (e.matches(RANGE) ? [e] : Array.from(e.querySelectorAll(RANGE))) : [];
						for (const x of list2) x.dispatchEvent(new Event("lg-value"));
						continue;
					}
					// An input that became a range (or stopped being one): a new start, the count of pieces taken away too.
					if (m.type === "attributes") {
						const e = asElement(m.target);
						if (e) {
							const x = e as HTMLInputElement;
							again.delete(x);
							pend.push(e);
						}
						any = true;
						continue;
					}
					for (const n of Array.from(m.addedNodes)) {
						const e = asElement(n);
						if (e) {
							pend.push(e);
							any = true;
						}
					}
					if (m.removedNodes.length) any = true;
				}
				if (any) later();
			});
			mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["type", "disabled"] });
			roots.set(el, mo);
			scan(el);
		};
		const findRoots = () => {
			rootsRaf = 0;
			for (const el of Array.from(doc.querySelectorAll(ROOTS))) watchRoot(el);
			sweep();
		};
		const soon = () => {
			if (!rootsRaf) rootsRaf = win.requestAnimationFrame(findRoots);
		};
		undo(this.ctx.observer.onBodyChildren(doc, soon));
		// Only class changes that can bring graph controls (a leaf made active, the controls opened or closed): a class of
		// anything else in the workspace, a line of a note too, no longer looks for roots (Codex 15.12, п. 12).
		undo(
			this.ctx.observer.onWorkspaceClass(doc, (el) => {
				if (el.classList.contains("workspace-leaf") || el.closest(".graph-controls")) soon();
			}),
		);
		this.onWorkspace(undo, "layout-change", soon);
		findRoots();
	}

	/**
	 * One slider: the watch of its value, then number, reset, grip, in the inserts' order of places, each on its own (one
	 * that fails does not keep the others away). Returns the way to take them off and whether they still stand as set.
	 */
	private attachRange(r: HTMLInputElement, st: DocState): Attached {
		const offs: Array<() => void> = [];
		// Pieces in the slider's cell that must stay there: ours (field, ↺, handle) and Obsidian's (its number, its ↺).
		const els: Element[] = [];
		const parent = r.parentElement;
		const own = !!r.closest(".lgs-tab, .lgs-row");
		// A part that fails stays off; the others work (Codex 0.9.2, круг 8, п. 12).
		const put = (f: () => (() => void) | null) => {
			const had = els.length;
			try {
				const off = f();
				if (off) offs.push(off);
			} catch (e) {
				// Its own rollback took its pieces away: they are not looked for (Codex 0.9.2, круг 9, п. 3).
				els.length = had;
				console.error("Lucent Glass Studio: part sliders", e);
			}
		};
		put(() => hookValue(r, st.win));
		// min, max, step or the value attribute changed by code: the parts follow as after a value set by code.
		put(() => {
			const mo = new st.win.MutationObserver(() => r.dispatchEvent(new Event("lg-value")));
			mo.observe(r, { attributes: true, attributeFilter: ["min", "max", "step", "value"] });
			return () => mo.disconnect();
		});
		if (!own) put(() => this.number(r, st, els));
		if (!own) put(() => this.reset(r, st, els));
		if (phoneOrTablet(st.doc)) put(() => this.grip(r, st, els));
		return {
			off: () => {
				for (const off of offs.reverse()) {
					try {
						off();
					} catch (e) {
						console.error("Lucent Glass Studio: part sliders", e);
					}
				}
				offs.length = 0;
			},
			state: () => {
				if (!r.isConnected || r.parentElement !== parent || r.ownerDocument !== st.doc || !r.matches(RANGE) || !r.closest(ROOTS)) return "moved";
				// A piece taken away or moved to another cell (Codex 0.9.2, круг 8, п. 15, 16, 20).
				return els.every((e) => e.isConnected && e.parentElement === parent) ? "ok" : "lost";
			},
		};
	}

	// ── 1. Number ───────────────────────────────────────────────────────────

	private number(r: HTMLInputElement, st: DocState, els?: Element[]): () => void {
		const { doc } = st;
		const { undo, rollback } = undoList();
		try {
			const prev = r.previousElementSibling;
			const src = prev && prev.classList.contains("slider-value") ? asHTMLElement(prev) : null;
			const inp = elIn(doc, "input");
			inp.type = "text";
			inp.className = "lg-slider-num";
			inp.setAttribute("inputmode", "decimal");
			inp.setAttribute("enterkeyhint", "done");
			inp.setAttribute("autocomplete", "off");
			inp.spellcheck = false;
			inp.setAttribute("aria-label", t("slider.value"));
			r.before(inp);
			undo.push(() => inp.remove());
			els?.push(inp);
			// Obsidian's number is a piece of the cell: taken away or replaced, the slider is attached anew (Codex 0.9.2, круг 8, п. 16).
			if (src) els?.push(src);
			src?.classList.add("lg-sn-hidden");
			undo.push(() => {
				src?.classList.remove("lg-sn-hidden");
				inp.disabled = false;
			});
			// Obsidian's number when it agrees with the slider (less than half a step off); else the slider's own, by its step
			// (a value set by code before Obsidian wrote its number — Codex 0.9.2, круг 8, п. 17).
			const shown = () => {
				const v = parseFloat(r.value);
				const own = formatValue(r.step, v, baseOf(r));
				const txt = src?.textContent?.trim() ?? "";
				// Read as typed text is read: «1 000» is a thousand, never the 1 in front (Codex 0.9.2, круг 9, п. 4).
				const tv = parseTyped(txt);
				if (tv === null || !Number.isFinite(v)) return own;
				const sp = parseFloat(r.step);
				const any = r.step.trim().toLowerCase() === "any";
				const half = any ? 1e-9 * Math.max(1, Math.abs(v)) : (Number.isFinite(sp) && sp > 0 ? sp : 1) / 2;
				return Math.abs(tv - v) < half ? txt : own;
			};
			const fit = () => inp.setCssStyles({ width: `${fieldWidthCh(r, src?.textContent ?? "")}ch` });
			const show = () => {
				// A disabled slider's field takes no focus either, so no keyboard comes up (Codex 0.9.2, круг 8, п. 69).
				const off = disabled(r);
				if (inp.disabled !== off) inp.disabled = off;
				if (off && doc.activeElement === inp) inp.blur();
				if (doc.activeElement !== inp) inp.value = shown();
				fit();
			};
			fit();
			show();
			let before = "";
			let cancelled = false;
			// False once the part leaves the slider: a commit already going sends nothing more (Codex 0.9.2, круг 8, п. 18).
			let live = true;
			undo.push(() => {
				live = false;
			});
			const commit = () => {
				// Left as it was, disabled (0.9.2: it takes no finger either) or no number: the field shows the slider's number
				// as it is now — the slider may have moved meanwhile (Codex 0.9.2, круг 7, п. 4).
				if (disabled(r) || inp.value.trim() === before.trim()) {
					inp.value = shown();
					return;
				}
				const x = typedValue(inp.value, r);
				if (x === null) {
					inp.value = shown();
					return;
				}
				const was = r.value;
				// Events only when the slider's number really changed (the browser rounds what it is given).
				if (write(r, String(x)) !== was) {
					bubble(r, "input");
					if (!live) return;
					bubble(r, "change");
				}
				if (!live) return;
				inp.value = shown();
				fit();
			};
			const onFocus = () => {
				if (disabled(r)) {
					inp.blur();
					return;
				}
				before = inp.value;
				st.focused = inp;
				this.frame(st.win, () => {
					// Still this field's focus: a quick move to another field keeps its focus (Codex 0.9.2, круг 8, п. 19).
					if (doc.activeElement !== inp) return;
					try {
						inp.select();
					} catch {
						// The field left already.
					}
				});
				const sc = this.scroller(inp, st) ?? inp.closest(".graph-controls, .modal");
				if (sc) st.ro.observe(sc);
				for (const ms of REVEAL_AT) this.later(st.win, () => this.reveal(st), ms);
			};
			const onKey = (e: KeyboardEvent) => {
				if (e.key === "Enter") {
					e.preventDefault();
					inp.blur();
				} else if (e.key === "Escape") {
					// Esc applies nothing, not even a rounding of the old text.
					cancelled = true;
					inp.blur();
				}
			};
			const onBlur = () => {
				if (st.focused === inp) st.focused = null;
				st.ro.disconnect();
				if (cancelled) {
					cancelled = false;
					inp.value = shown();
				} else commit();
				// Leaving drops the selection: else the next tap lands on selected text and Android shows «Вырезать / Копировать».
				try {
					const n = inp.value.length;
					inp.setSelectionRange(n, n);
					const a = asHTMLElement(doc.activeElement);
					if (!a || !(a.matches("input, textarea") || a.isContentEditable)) doc.getSelection()?.removeAllRanges();
				} catch {
					// Nothing selected.
				}
			};
			inp.addEventListener("focus", onFocus);
			inp.addEventListener("keydown", onKey);
			inp.addEventListener("blur", onBlur);
			undo.push(() => {
				inp.removeEventListener("focus", onFocus);
				inp.removeEventListener("keydown", onKey);
				inp.removeEventListener("blur", onBlur);
				// Taken off with the keyboard on it: the panel is no longer watched for it.
				if (st.focused === inp) {
					st.focused = null;
					st.ro.disconnect();
				}
			});
			for (const type of ["input", "change", "lg-value"]) r.addEventListener(type, show);
			undo.push(() => {
				for (const type of ["input", "change", "lg-value"]) r.removeEventListener(type, show);
			});
			if (src) {
				const mo = new st.win.MutationObserver(show);
				mo.observe(src, { childList: true, characterData: true, subtree: true });
				undo.push(() => mo.disconnect());
			}
		} catch (e) {
			rollback();
			throw e;
		}
		return rollback;
	}

	/** The nearest box around the field that scrolls inside itself. */
	private scroller(el: Element, st: DocState): HTMLElement | null {
		for (let p = el.parentElement; p && p !== st.doc.body; p = p.parentElement) {
			const cs = st.win.getComputedStyle(p);
			if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
		}
		return null;
	}

	/** Keep the field with the keyboard above the keyboard, by scrolling its own panel (gap --size-4-3). */
	private reveal(st: DocState): void {
		const inp = st.focused;
		if (!inp || st.doc.activeElement !== inp) return;
		const sc = this.scroller(inp, st);
		if (!sc) return;
		const g = parseFloat(st.win.getComputedStyle(st.doc.body).getPropertyValue("--size-4-3"));
		const gap = Number.isFinite(g) ? g : 12;
		const a = inp.getBoundingClientRect();
		const b = sc.getBoundingClientRect();
		const vv = st.win.visualViewport;
		const bottom = Math.min(b.bottom, vv ? vv.offsetTop + vv.height : st.win.innerHeight) - gap;
		const top = b.top + gap;
		if (a.bottom > bottom) sc.scrollTop += a.bottom - bottom;
		else if (a.top < top) sc.scrollTop -= top - a.top;
	}

	// ── 2. Reset ────────────────────────────────────────────────────────────

	private reset(r: HTMLInputElement, st: DocState, els?: Element[]): () => void {
		const ctl = r.parentElement;
		if (!ctl) return () => {};
		const { undo, rollback } = undoList();
		try {
			const native = Array.from(ctl.children).find(
				(b) => b.classList.contains("extra-setting-button") && b.querySelector(".lucide-rotate-ccw"),
			);
			if (native) {
				// A piece of the cell: replaced by Obsidian, the slider is attached anew (Codex 0.9.2, круг 8, п. 20).
				els?.push(native);
				// Obsidian's own button: moved right by the theme's order, shown by its own «on the default» state.
				native.classList.add("lg-sr-btn", "lg-sr-now");
				undo.push(() => native.classList.remove("lg-sr-btn", "lg-sr-off", "lg-sr-now"));
				const vis = () => native.classList.toggle("lg-sr-off", native.getAttribute("aria-disabled") === "true");
				vis();
				this.frame(st.win, () => native.classList.remove("lg-sr-now"));
				const mo = new st.win.MutationObserver(vis);
				mo.observe(native, { attributes: true, attributeFilter: ["aria-disabled"] });
				undo.push(() => mo.disconnect());
				return rollback;
			}
			const def = this.graphDefault(r) ?? this.pluginDefault(r);
			if (def === undefined) return rollback;
			const btn = elIn(st.doc, "div");
			btn.className = "clickable-icon lg-sr-btn lg-sr-now";
			btn.setAttribute("role", "button");
			btn.setAttribute("tabindex", "0");
			btn.setAttribute("aria-label", t("slider.reset"));
			setIcon(btn, "rotate-ccw");
			ctl.appendChild(btn);
			undo.push(() => btn.remove());
			els?.push(btn);
			// The default as the slider can hold it now (min, max and step may change), within less than half a step
			// (Codex 0.9.2, круг 8, п. 21).
			const target = () => typedValue(String(def), r) ?? def;
			const atDefault = () => {
				// The range as the browser has it (no min 0, no max 100 — DeepSeek 0.9.2, круг 9, п. 2).
				const { mn, mx } = bounds(r);
				let tol = Math.max(1e-9, (mx - mn || 1) * 1e-6);
				// Half a step, also of a slider with no step (1); "any": by the range alone (Codex 0.9.2, круг 9, п. 5).
				const s = stepText(r.step);
				if (s !== "any") tol = Math.min(tol, parseFloat(s) / 2);
				return Math.abs(Number(r.value) - target()) <= tol;
			};
			const vis = () => {
				const hide = atDefault();
				btn.classList.toggle("lg-sr-off", hide);
				// Hidden is out of reach of the keyboard too; a hidden button keeps no focus.
				btn.setAttribute("tabindex", hide ? "-1" : "0");
				if (hide) {
					btn.setAttribute("aria-hidden", "true");
					if (st.doc.activeElement === btn) btn.blur();
				} else btn.removeAttribute("aria-hidden");
			};
			vis();
			this.frame(st.win, () => this.frame(st.win, () => btn.classList.remove("lg-sr-now")));
			let anim = 0;
			// The ride is on, from the tap to its last frame: a second tap, even from a listener of our own events, starts
			// nothing (Codex 0.9.2, круг 8, п. 22).
			let riding = false;
			// False once the part leaves the slider: a frame already running asks for no next one and sends nothing more.
			let live = true;
			// While our own input / change go out: an off() from their listener sends nothing of its own.
			let firing = false;
			// The value as the slider held it after our last write: anything else means someone else moved it.
			let wrote = "";
			const fire = (type: string) => {
				firing = true;
				try {
					bubble(r, type);
				} finally {
					firing = false;
				}
			};
			// Our frame's write is going on (its lg-value is out): the number it gave is the one the watch of value holds.
			let writing = false;
			// The number before that frame's write: taken off during it, input goes out when the number moved from there.
			let frameFrom = "";
			const mine = () => r.value === (writing ? (hooks.get(r)?.last ?? r.value) : wrote);
			const ride = (v: string) => {
				frameFrom = r.value;
				writing = true;
				try {
					wrote = write(r, v);
				} finally {
					writing = false;
				}
			};
			const go = (e: Event) => {
				e.preventDefault();
				e.stopPropagation();
				// A disabled slider is not reset either (0.9.2), as it takes no finger and no typed number; a tap during the
				// ride changes nothing.
				if (riding || atDefault() || disabled(r)) return;
				const fromText = r.value;
				const from = Number(fromText);
				const to = target();
				const dur = lessMotion(st.doc) ? 0 : foldTimes(st.doc).out;
				const t0 = st.win.performance.now();
				const stop = () => {
					anim = 0;
					riding = false;
				};
				const step = (now: number) => {
					anim = 0;
					// Someone else moved the slider (the finger, a typed number, a listener): theirs is the last word.
					if (!live || !mine()) return stop();
					// Disabled on the way: the value goes back to where it was before the tap; not moved yet, nothing at all
					// (DeepSeek 0.9.2, круг 8, п. 3).
					if (disabled(r)) {
						if (r.value === fromText) return stop();
						ride(fromText);
						if (!live || !mine()) return stop();
						fire("input");
						if (!live || !mine()) return stop();
						fire("change");
						return stop();
					}
					// A frame's time may be a little before the tap's: never a step the wrong way.
					const x = dur ? Math.min(1, Math.max(0, (now - t0) / dur)) : 1;
					const was = r.value;
					ride(String(x < 1 ? from + (to - from) * rideEase(x) : to));
					if (!live || !mine()) return stop();
					// input only when the number moved: a frame that rounds to the same number sends nothing (Codex 0.9.2, круг 8, п. 23).
					if (wrote !== was) fire("input");
					if (!live || !mine()) return stop();
					if (x < 1) anim = st.win.requestAnimationFrame(step);
					else {
						fire("change");
						stop();
					}
				};
				wrote = r.value;
				riding = true;
				anim = st.win.requestAnimationFrame(step);
			};
			const key = (e: KeyboardEvent) => {
				if (e.key === "Enter" || e.key === " ") go(e);
			};
			btn.addEventListener("click", go);
			btn.addEventListener("keydown", key);
			undo.push(() => {
				btn.removeEventListener("click", go);
				btn.removeEventListener("keydown", key);
			});
			for (const type of ["input", "change", "lg-value"]) r.addEventListener(type, vis);
			undo.push(() => {
				for (const type of ["input", "change", "lg-value"]) r.removeEventListener(type, vis);
			});
			undo.push(() => {
				live = false;
				// The ride is on, also while a frame of it is writing (taken off from a listener of lg-value — DeepSeek 0.9.2, круг 9, п. 1).
				const wasRiding = riding;
				st.win.cancelAnimationFrame(anim);
				anim = 0;
				riding = false;
				// Taken off from outside during the ride: the reset the person asked for is finished — only if nobody else moved
				// the slider meanwhile and it is not disabled; from a listener of our own events, nothing more goes out. After
				// each event: still ours, else nothing more (Codex 0.9.2, круг 8, п. 24).
				if (wasRiding && !firing && mine() && !disabled(r)) {
					// Inside a frame's write: from the number before that frame (Codex 0.9.2, план 13б).
					const was = writing ? frameFrom : r.value;
					const w = write(r, String(target()));
					if (r.value !== w) return;
					if (w !== was) bubble(r, "input");
					if (r.value !== w) return;
					bubble(r, "change");
				}
			});
		} catch (e) {
			rollback();
			throw e;
		}
		return rollback;
	}

	/** The graph's own default for this slider: the section's «restore defaults» is called idle and only read. */
	private graphDefault(r: HTMLInputElement): number | undefined {
		let view: GraphViewLike | null = null;
		this.ctx.app.workspace.iterateAllLeaves((l) => {
			const v = l.view as unknown as GraphViewLike;
			if (!view && v.containerEl?.contains(r)) view = v;
		});
		const found = view as GraphViewLike | null;
		const eng = found?.dataEngine ?? found?.engine;
		if (!eng) return undefined;
		for (const name of ["forceOptions", "displayOptions", "filterOptions"]) {
			const sec = eng[name];
			if (!sec?.el || !sec.el.contains(r) || !sec.optionListeners || !sec.setDefaultOptions) continue;
			const D = this.capture(sec) ?? {};
			const L = sec.optionListeners;
			const now = (k: string) => Number(L[k]?.());
			const keys = Object.keys(L).filter((k) => typeof D[k] === "number" && typeof L[k]?.() === "number");
			const k = graphKey(keys, now, Number(r.value), Array.from(sec.el.querySelectorAll(RANGE)).indexOf(r));
			return k === undefined ? undefined : (D[k] as number);
		}
		return undefined;
	}

	private capture(sec: GraphSection): Record<string, unknown> | null {
		let got: Record<string, unknown> | null = null;
		const own = Object.prototype.hasOwnProperty.call(sec, "setOptions");
		const prev = sec.setOptions;
		sec.setOptions = (x: unknown) => {
			got = x && typeof x === "object" ? (x as Record<string, unknown>) : null;
		};
		try {
			sec.setDefaultOptions?.();
		} catch {
			// Read only: a failure just means no default.
		} finally {
			if (own) sec.setOptions = prev;
			else delete sec.setOptions;
		}
		return got;
	}

	/** Defaults of our plugins without a reset button of their own (Graph Color Legend), in Obsidian's settings. */
	private pluginDefault(r: HTMLInputElement): number | undefined {
		const app = this.ctx.app as unknown as AppInside;
		const id = app.setting?.activeTab?.id;
		const table = id ? PLUGIN_DEFAULTS[id] : undefined;
		if (!id || !table || !r.closest(".modal.mod-settings")) return undefined;
		const settings = app.plugins?.plugins?.[id]?.settings ?? {};
		const name = r.closest(".setting-item")?.querySelector(".setting-item-name")?.textContent ?? "";
		const k = pluginKey(table, settings, Number(r.value), name);
		return k === undefined ? undefined : table[k]?.[0];
	}

	// ── 3. Grip ─────────────────────────────────────────────────────────────

	private grip(r: HTMLInputElement, st: DocState, els?: Element[]): () => void {
		const { doc, win } = st;
		const par = r.parentElement;
		if (!par) return () => {};
		const num = (x: string, d: number) => {
			const v = parseFloat(x);
			return Number.isFinite(v) ? v : d;
		};
		const { undo, rollback } = undoList();
		try {
			const g = elIn(doc, "div");
			g.className = "lg-sg-grip";
			g.setAttribute("aria-hidden", "true");
			r.after(g);
			undo.push(() => g.remove());
			els?.push(g);
			r.classList.add("lg-sg-on");
			undo.push(() => r.classList.remove("lg-sg-on", "lg-sg-held"));
			const geo = () => {
				const rr = r.getBoundingClientRect();
				const mn = num(r.min, 0);
				const mx = num(r.max, 100);
				const cs = win.getComputedStyle(r);
				const tw = num(cs.getPropertyValue("--slider-thumb-width"), 18);
				// Right to left: the slider's scale runs from the right (0.9.2).
				const rtl = cs.direction === "rtl";
				const f = mx > mn ? Math.min(1, Math.max(0, (num(r.value, mn) - mn) / (mx - mn))) : 0;
				const cx = rtl ? rr.right - tw / 2 - (rr.width - tw) * f : rr.left + tw / 2 + (rr.width - tw) * f;
				return { rr, mn, mx, tw, rtl, cx };
			};
			const place = () => {
				if (!r.isConnected) return;
				const pr = par.getBoundingClientRect();
				const hide = !pr.width || !r.offsetWidth;
				g.classList.toggle("lgs-gone", hide);
				if (hide) return;
				const { rr, cx } = geo();
				// The handle never covers the neighbours (the number field, the reset button).
				let lo = -Infinity;
				let hi = Infinity;
				for (const c of Array.from(par.children)) {
					const h = asHTMLElement(c);
					if (!h || h === r || h === g || !h.offsetWidth) continue;
					const q = h.getBoundingClientRect();
					if (q.right <= rr.left + 1) lo = Math.max(lo, q.right);
					else if (q.left >= rr.right - 1) hi = Math.min(hi, q.left);
				}
				const L = Math.max(cx - GRIP / 2, lo);
				const R = Math.min(cx + GRIP / 2, hi);
				g.setCssStyles({
					left: `${L - pr.left - par.clientLeft + par.scrollLeft}px`,
					width: `${Math.max(0, R - L)}px`,
					top: `${rr.top + rr.height / 2 - GRIP / 2 - pr.top - par.clientTop + par.scrollTop}px`,
				});
			};
			const ro = new win.ResizeObserver(place);
			undo.push(() => ro.disconnect());
			ro.observe(r);
			ro.observe(par);
			for (const c of Array.from(par.children)) if (c !== g) ro.observe(c);
			// A value set by code (reset, typed number, min/max/step changed) moves the handle too: lg-value (attachRange).
			for (const type of ["input", "change", "lg-value"]) r.addEventListener(type, place);
			undo.push(() => {
				for (const type of ["input", "change", "lg-value"]) r.removeEventListener(type, place);
			});

			let hold: {
				id: number;
				x0: number;
				y0: number;
				off: number;
				v0: string;
				held: boolean;
				moved: boolean;
				timer: number;
				/** The number as our last write left it: a different one means someone else moved the slider since. */
				last: string | null;
				/** Our write is going on (its lg-value is out). */
				writing: boolean;
			} | null = null;
			// True once the grip is taken off: a write that took it off from a listener of lg-value sends nothing more.
			let gone = false;
			const setV = (x: number) => {
				const { rr, mn, mx, tw, rtl } = geo();
				const s = gripValue(x, rr.left, rr.width, tw, mn, mx, r.step, rtl, baseOf(r));
				const was = r.value;
				if (s === was) return;
				const h = hold;
				if (h) h.writing = true;
				let got: string;
				try {
					got = write(r, s);
				} finally {
					if (h) h.writing = false;
				}
				// Taken off from a listener of lg-value: the hold was ended there (Codex 0.9.2, круг 8, п. 26).
				if (gone) return;
				// Moved only when the slider's number really changed (the browser rounds what it is given).
				if (got !== was) {
					if (hold) {
						hold.moved = true;
						hold.last = got;
					}
					bubble(r, "input");
				}
			};
			const end = (cancel: boolean) => {
				if (!hold) return;
				// The hold is over before the events: an off() from a change handler finds no hold to take back (0.9.2).
				const h = hold;
				hold = null;
				win.clearTimeout(h.timer);
				r.classList.remove("lg-sg-held");
				// Ended in the middle of our write (taken off from a listener of lg-value): the number our write gave is ours.
				const ours = h.writing ? (hooks.get(r)?.last ?? null) : h.last;
				const back = cancel && ours !== null && r.value === ours && r.value !== h.v0;
				// Not moved by the finger: no events and no going back (a change made by someone else stays).
				if (!h.moved && !(h.writing && back)) return;
				// Cancelled: the value goes back first, only if it is still the one our write left (a later one of someone
				// else stays — Codex 0.9.2, круг 8, п. 27). Moved and back where it was: change alone — the settings row ends its
				// preview on it (rows.ts endPreview).
				if (back) {
					// input only when the going back really changed the number (Codex 0.9.2, круг 9, п. 6).
					const before = r.value;
					const w = write(r, h.v0);
					// Someone wrote from a listener of lg-value during our going back: theirs stays, nothing goes out (DeepSeek 0.9.2, круг 9, п. 3).
					if (r.value !== w) return;
					if (w !== before) bubble(r, "input");
				}
				bubble(r, "change");
			};
			const take = () => {
				if (!hold || hold.held) return;
				if (disabled(r)) {
					end(true);
					return;
				}
				hold.held = true;
				r.classList.add("lg-sg-held");
			};
			const down = (e: PointerEvent) => {
				// A disabled slider stays where it is, as without the handle.
				if (e.button > 0 || hold || disabled(r)) return;
				const { cx } = geo();
				hold = {
					id: e.pointerId,
					x0: e.clientX,
					y0: e.clientY,
					off: e.clientX - cx,
					v0: r.value,
					held: false,
					moved: false,
					timer: win.setTimeout(take, HOLD),
					last: null,
					writing: false,
				};
				let got = false;
				try {
					g.setPointerCapture(e.pointerId);
					// No error is not yet a capture (Codex 0.9.2, круг 8, п. 28).
					got = typeof g.hasPointerCapture !== "function" || g.hasPointerCapture(e.pointerId);
				} catch {
					got = false;
				}
				if (!got) {
					// The pointer is gone already: no hold, or a release elsewhere would keep the next touch away.
					win.clearTimeout(hold.timer);
					hold = null;
				}
			};
			const move = (e: PointerEvent) => {
				if (!hold || e.pointerId !== hold.id) return;
				if (disabled(r)) {
					end(true);
					return;
				}
				const dx = e.clientX - hold.x0;
				const dy = e.clientY - hold.y0;
				if (!hold.held && Math.abs(dx) >= SLOP && Math.abs(dx) > Math.abs(dy)) take();
				if (hold && hold.held) {
					e.preventDefault();
					setV(e.clientX - hold.off);
				}
			};
			const up = (e: PointerEvent) => {
				// Disabled while held: the value goes back.
				if (hold && e.pointerId === hold.id) end(disabled(r));
			};
			// The phone took the touch for a scroll, or the capture was lost with the finger still down: the value goes back.
			const cancel = (e: PointerEvent) => {
				if (hold && e.pointerId === hold.id) end(true);
			};
			// A hold that is on when the grip goes ends as cancelled: the value goes back.
			undo.push(() => {
				gone = true;
				end(true);
			});
			const noMenu = (e: Event) => e.preventDefault();
			const on = (type: string, f: (e: PointerEvent) => void) => {
				const l = f as EventListener;
				g.addEventListener(type, l);
				undo.push(() => g.removeEventListener(type, l));
			};
			on("pointerdown", down);
			on("pointermove", move);
			on("pointerup", up);
			on("pointercancel", cancel);
			// After a pointerup the hold is over already; lost without one is a cancel (Codex 0.9.2, круг 7, п. 24).
			on("lostpointercapture", cancel);
			on("contextmenu", noMenu);
			// A touch on the handle stays the handle's: Obsidian's swipe of the settings page (a touchstart on the window,
			// bubbling) would move the page under the finger. Listeners on the way down (capture) still see it; the page's
			// vertical scroll is the phone's own (touch-action: pan-y). Stand Xiaomi 15.12: the page moved 36 → 95 px.
			// A disabled slider's handle lets the swipe through, as the page has it without the handle.
			// Decided once per touch, on its start (Codex 0.9.2, круг 8, п. 29): disabled or enabled halfway, the page gets the
			// whole touch or none of it.
			let touching = false;
			let swallow = false;
			const own = (e: TouchEvent) => {
				if (e.type === "touchstart" && !touching) {
					touching = true;
					swallow = !disabled(r);
				}
				if (touching ? swallow : !disabled(r)) e.stopPropagation();
				// Fingers on the handle only: a finger left on the page does not keep the touch on (Codex 0.9.2, круг 9, п. 7).
				if ((e.type === "touchend" || e.type === "touchcancel") && !(e.targetTouches && e.targetTouches.length)) touching = false;
			};
			for (const type of TOUCH_TYPES) g.addEventListener(type, own, { passive: true });
			undo.push(() => {
				for (const type of TOUCH_TYPES) g.removeEventListener(type, own);
			});
			// Last: the cell is made relative for the handle (place() does not need it — it counts by the rects).
			const held = relOwners.get(par) ?? 0;
			if (held > 0 || win.getComputedStyle(par).position === "static") {
				if (held === 0) par.classList.add("lgs-pos-rel");
				relOwners.set(par, held + 1);
				undo.push(() => {
					const left = (relOwners.get(par) ?? 1) - 1;
					if (left > 0) relOwners.set(par, left);
					else {
						relOwners.delete(par);
						par.classList.remove("lgs-pos-rel");
					}
				});
			}
			place();
		} catch (e) {
			rollback();
			throw e;
		}
		// Once (the list empties): a second call would take the class from a new grip of the same cell.
		return rollback;
	}
}
