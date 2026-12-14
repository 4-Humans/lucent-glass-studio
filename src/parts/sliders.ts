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
 *    the thumb is a little bigger and accent-coloured.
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
const HOLD = 150;
const SLOP = 8;
const REVEAL_AT = [0, 150, 350, 600];

// ── Pure rules (tests) ────────────────────────────────────────────────────────

/** Digits after the point in a step ("0.01" → 2). */
export function decimals(s: string): number {
	const i = s.indexOf(".");
	return i < 0 ? 0 : s.length - i - 1;
}

/** A slider value as the field shows it: by the step's digits; with no step, to two digits. */
export function formatValue(step: string, v: number): string {
	const st = parseFloat(step);
	if (!Number.isFinite(st) || step === "any") return String(Math.round(v * 100) / 100);
	return v.toFixed(Math.min(6, decimals(step)));
}

export interface RangeLike {
	min: string;
	max: string;
	step: string;
	value: string;
}

/** Field width in ch: the longest of min, max, the shown number and the value; at least 2, plus half a ch. */
export function fieldWidthCh(r: RangeLike, shown: string): number {
	const c = [formatValue(r.step, parseFloat(r.min)), formatValue(r.step, parseFloat(r.max)), shown, formatValue(r.step, parseFloat(r.value))].map(
		(s) => s.trim().length,
	);
	return Math.max(2, ...c) + 0.5;
}

/** What typed text puts on the slider: held to min…max and rounded to the step; null when it is no number. */
export function typedValue(text: string, r: Omit<RangeLike, "value">): number | null {
	const raw = text.trim().replace(",", ".").replace(/\s/g, "");
	const v = Number(raw);
	if (raw === "" || !Number.isFinite(v)) return null;
	const mn = parseFloat(r.min);
	const mx = parseFloat(r.max);
	const st = parseFloat(r.step);
	let x = v;
	if (Number.isFinite(mn)) x = Math.max(mn, x);
	if (Number.isFinite(mx)) x = Math.min(mx, x);
	if (Number.isFinite(st) && st > 0 && r.step !== "any") {
		const b = Number.isFinite(mn) ? mn : 0;
		x = b + Math.round((x - b) / st) * st;
		x = Number(x.toFixed(Math.min(10, decimals(r.step) + 1)));
	}
	return x;
}

/** The value under a finger at x on a slider (left, width, thumb width), by the step; as the slider's text. */
export function gripValue(x: number, left: number, width: number, thumb: number, min: number, max: number, step: string): string {
	let f = (x - (left + thumb / 2)) / Math.max(1, width - thumb);
	f = Math.min(1, Math.max(0, f));
	let v = min + f * (max - min);
	const st = parseFloat(step);
	if (step !== "any" && Number.isFinite(st) && st > 0) {
		v = min + Math.round((v - min) / st) * st;
		v = Math.min(max, Math.max(min, v));
	}
	return String(Number(v.toFixed(10)));
}

/** The reset ride: the theme's opening curve, cubic-bezier(.33,1,.68,1) ≈ ease-out cubic. */
export function rideEase(x: number): number {
	return 1 - Math.pow(1 - x, 3);
}

/**
 * Which graph setting a slider shows: by its place among the section's sliders when the value agrees, else by the
 * value alone. `keys` are the section's number settings in Obsidian's order.
 */
export function graphKey(keys: readonly string[], now: (k: string) => number, value: number, index: number): string | undefined {
	const k = keys[index];
	if (k !== undefined && Math.abs(now(k) - value) < 1e-9) return k;
	return keys.find((x) => Math.abs(now(x) - value) < 1e-9);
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

/** Per window: the field that has the keyboard, and what watches its panel. */
interface DocState {
	doc: Document;
	win: typeof window;
	focused: HTMLInputElement | null;
	ro: ResizeObserver;
}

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

		const done = new Map<HTMLInputElement, () => void>();
		const roots = new Map<Element, MutationObserver>();
		let pend: Element[] = [];
		let raf = 0;
		let rootsRaf = 0;
		const scan = (root: Element) => {
			const list = root.matches(RANGE) ? [root] : Array.from(root.querySelectorAll(RANGE));
			for (const el of list) {
				const r = asRange(el);
				if (r && !done.has(r) && r.isConnected && r.parentElement) done.set(r, this.attachRange(r, st));
			}
		};
		const sweep = () => {
			for (const [r, off] of done)
				if (!r.isConnected) {
					off();
					done.delete(r);
				}
			for (const [el, mo] of roots)
				if (!el.isConnected) {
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
					for (const n of Array.from(m.addedNodes)) {
						const e = asElement(n);
						if (e) {
							pend.push(e);
							any = true;
						}
					}
					if (m.removedNodes.length) any = true;
				}
				if (any && !raf) raf = win.requestAnimationFrame(flush);
			});
			mo.observe(el, { childList: true, subtree: true });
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
		undo(() => {
			if (raf) win.cancelAnimationFrame(raf);
			if (rootsRaf) win.cancelAnimationFrame(rootsRaf);
			for (const mo of roots.values()) mo.disconnect();
			roots.clear();
			for (const off of done.values()) off();
			done.clear();
		});
	}

	/** One slider: number, reset, grip, in the inserts' order of places. Returns the way to take them off. */
	private attachRange(r: HTMLInputElement, st: DocState): () => void {
		const offs: Array<() => void> = [];
		const own = !!r.closest(".lgs-tab, .lgs-row");
		try {
			if (!own) offs.push(this.number(r, st));
			if (!own) offs.push(this.reset(r, st));
			if (phoneOrTablet(st.doc)) offs.push(this.grip(r, st));
		} catch (e) {
			console.error("Lucent Glass Studio: part sliders", e);
		}
		return () => {
			for (const off of offs.reverse()) {
				try {
					off();
				} catch (e) {
					console.error("Lucent Glass Studio: part sliders", e);
				}
			}
		};
	}

	// ── 1. Number ───────────────────────────────────────────────────────────

	private number(r: HTMLInputElement, st: DocState): () => void {
		const { doc } = st;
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
		src?.classList.add("lg-sn-hidden");
		const shown = () => src?.textContent?.trim() || formatValue(r.step, parseFloat(r.value));
		const fit = () => inp.setCssStyles({ width: `${fieldWidthCh(r, src?.textContent ?? "")}ch` });
		const show = () => {
			if (doc.activeElement !== inp) inp.value = shown();
		};
		fit();
		show();
		let before = "";
		const commit = () => {
			// Text left as it was changes nothing (leaving the field once wrote the rounded number: 0.2867 → 0.29).
			if (inp.value.trim() === before.trim()) {
				inp.value = before;
				return;
			}
			const x = typedValue(inp.value, r);
			if (x === null) {
				inp.value = before;
				return;
			}
			if (String(x) !== r.value) {
				r.value = String(x);
				r.dispatchEvent(new Event("input", { bubbles: true }));
				r.dispatchEvent(new Event("change", { bubbles: true }));
			}
			inp.value = shown();
			fit();
		};
		const onFocus = () => {
			before = inp.value;
			st.focused = inp;
			this.frame(st.win, () => {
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
				inp.value = before;
				inp.blur();
			}
		};
		const onBlur = () => {
			if (st.focused === inp) st.focused = null;
			st.ro.disconnect();
			commit();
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
		r.addEventListener("input", show);
		r.addEventListener("change", show);
		const mo = src
			? new st.win.MutationObserver(() => {
					show();
					fit();
				})
			: null;
		if (src && mo) mo.observe(src, { childList: true, characterData: true, subtree: true });
		return () => {
			mo?.disconnect();
			r.removeEventListener("input", show);
			r.removeEventListener("change", show);
			if (st.focused === inp) st.focused = null;
			inp.remove();
			src?.classList.remove("lg-sn-hidden");
		};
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

	private reset(r: HTMLInputElement, st: DocState): () => void {
		const ctl = r.parentElement;
		if (!ctl) return () => {};
		const native = Array.from(ctl.children).find(
			(b) => b.classList.contains("extra-setting-button") && b.querySelector(".lucide-rotate-ccw"),
		);
		if (native) {
			// Obsidian's own button: moved right by the theme's order, shown by its own «on the default» state.
			native.classList.add("lg-sr-btn", "lg-sr-now");
			const vis = () => native.classList.toggle("lg-sr-off", native.getAttribute("aria-disabled") === "true");
			vis();
			this.frame(st.win, () => native.classList.remove("lg-sr-now"));
			const mo = new st.win.MutationObserver(vis);
			mo.observe(native, { attributes: true, attributeFilter: ["aria-disabled"] });
			return () => {
				mo.disconnect();
				native.classList.remove("lg-sr-btn", "lg-sr-off", "lg-sr-now");
			};
		}
		const def = this.graphDefault(r) ?? this.pluginDefault(r);
		if (def === undefined) return () => {};
		const mn = parseFloat(r.min);
		const mx = parseFloat(r.max);
		const tol = Math.max(1e-9, (Number.isFinite(mx - mn) ? mx - mn : 1) * 1e-6);
		const btn = elIn(st.doc, "div");
		btn.className = "clickable-icon lg-sr-btn lg-sr-now";
		btn.setAttribute("role", "button");
		btn.setAttribute("tabindex", "0");
		btn.setAttribute("aria-label", t("slider.reset"));
		setIcon(btn, "rotate-ccw");
		ctl.appendChild(btn);
		const off = () => Math.abs(Number(r.value) - def) <= tol;
		const vis = () => btn.classList.toggle("lg-sr-off", off());
		vis();
		this.frame(st.win, () => this.frame(st.win, () => btn.classList.remove("lg-sr-now")));
		let anim = 0;
		const fire = (type: string) => r.dispatchEvent(new Event(type, { bubbles: true }));
		const go = (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			if (off()) return;
			st.win.cancelAnimationFrame(anim);
			const from = Number(r.value);
			const dur = lessMotion(st.doc) ? 0 : foldTimes(st.doc).out;
			const t0 = st.win.performance.now();
			const step = (now: number) => {
				const x = dur ? Math.min(1, (now - t0) / dur) : 1;
				if (x < 1) {
					r.value = String(from + (def - from) * rideEase(x));
					fire("input");
					anim = st.win.requestAnimationFrame(step);
				} else {
					r.value = String(def);
					fire("input");
					fire("change");
					anim = 0;
				}
			};
			anim = st.win.requestAnimationFrame(step);
		};
		const key = (e: KeyboardEvent) => {
			if (e.key === "Enter" || e.key === " ") go(e);
		};
		btn.addEventListener("click", go);
		btn.addEventListener("keydown", key);
		for (const type of ["input", "change", "lg-value"]) r.addEventListener(type, vis);
		return () => {
			st.win.cancelAnimationFrame(anim);
			for (const type of ["input", "change", "lg-value"]) r.removeEventListener(type, vis);
			btn.remove();
		};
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

	private grip(r: HTMLInputElement, st: DocState): () => void {
		const { doc, win } = st;
		const par = r.parentElement;
		const proto = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, "value");
		if (!par || !proto?.get || !proto.set) return () => {};
		const d = proto;
		const raw = () => String(d.get?.call(r));
		const num = (x: string, d: number) => {
			const v = parseFloat(x);
			return Number.isFinite(v) ? v : d;
		};
		const madeRel = win.getComputedStyle(par).position === "static";
		if (madeRel) par.classList.add("lgs-pos-rel");
		const g = elIn(doc, "div");
		g.className = "lg-sg-grip";
		g.setAttribute("aria-hidden", "true");
		r.after(g);
		r.classList.add("lg-sg-on");
		const geo = () => {
			const rr = r.getBoundingClientRect();
			const mn = num(r.min, 0);
			const mx = num(r.max, 100);
			const tw = num(win.getComputedStyle(r).getPropertyValue("--slider-thumb-width"), 18);
			const f = mx > mn ? Math.min(1, Math.max(0, (num(raw(), mn) - mn) / (mx - mn))) : 0;
			return { rr, mn, mx, tw, cx: rr.left + tw / 2 + (rr.width - tw) * f };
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
		// A value set by code (reset, typed number) moves the handle too; the reset button listens to lg-value.
		Object.defineProperty(r, "value", {
			configurable: true,
			get(this: HTMLInputElement) {
				return String(d.get?.call(this));
			},
			set(this: HTMLInputElement, v: string) {
				d.set?.call(this, v);
				place();
				this.dispatchEvent(new Event("lg-value"));
			},
		});
		const ro = new win.ResizeObserver(place);
		ro.observe(r);
		ro.observe(par);
		for (const c of Array.from(par.children)) if (c !== g) ro.observe(c);
		r.addEventListener("input", place);
		r.addEventListener("change", place);

		let hold: { id: number; x0: number; y0: number; off: number; v0: string; held: boolean; timer: number } | null = null;
		const setV = (x: number) => {
			const { rr, mn, mx, tw } = geo();
			const s = gripValue(x, rr.left, rr.width, tw, mn, mx, r.step);
			if (s !== raw()) {
				r.value = s;
				r.dispatchEvent(new Event("input", { bubbles: true }));
			}
		};
		const take = () => {
			if (!hold || hold.held) return;
			hold.held = true;
			r.classList.add("lg-sg-held");
		};
		const end = (cancel: boolean) => {
			if (!hold) return;
			win.clearTimeout(hold.timer);
			r.classList.remove("lg-sg-held");
			const changed = raw() !== hold.v0;
			if (cancel && changed) {
				r.value = hold.v0;
				r.dispatchEvent(new Event("input", { bubbles: true }));
				r.dispatchEvent(new Event("change", { bubbles: true }));
			} else if (changed) r.dispatchEvent(new Event("change", { bubbles: true }));
			hold = null;
		};
		const down = (e: PointerEvent) => {
			if (e.button > 0 || hold) return;
			const { cx } = geo();
			hold = { id: e.pointerId, x0: e.clientX, y0: e.clientY, off: e.clientX - cx, v0: raw(), held: false, timer: win.setTimeout(take, HOLD) };
			try {
				g.setPointerCapture(e.pointerId);
			} catch {
				// The pointer is gone already.
			}
		};
		const move = (e: PointerEvent) => {
			if (!hold || e.pointerId !== hold.id) return;
			const dx = e.clientX - hold.x0;
			const dy = e.clientY - hold.y0;
			if (!hold.held && Math.abs(dx) >= SLOP && Math.abs(dx) > Math.abs(dy)) take();
			if (hold.held) {
				e.preventDefault();
				setV(e.clientX - hold.off);
			}
		};
		const up = (e: PointerEvent) => {
			if (hold && e.pointerId === hold.id) end(false);
		};
		// The phone took the touch for a scroll: the value goes back.
		const cancel = (e: PointerEvent) => {
			if (hold && e.pointerId === hold.id) end(true);
		};
		const noMenu = (e: Event) => e.preventDefault();
		g.addEventListener("pointerdown", down);
		g.addEventListener("pointermove", move);
		g.addEventListener("pointerup", up);
		g.addEventListener("pointercancel", cancel);
		g.addEventListener("lostpointercapture", up);
		g.addEventListener("contextmenu", noMenu);
		place();
		return () => {
			end(true);
			ro.disconnect();
			r.removeEventListener("input", place);
			r.removeEventListener("change", place);
			Reflect.deleteProperty(r, "value");
			g.remove();
			r.classList.remove("lg-sg-on", "lg-sg-held");
			if (madeRel) par.classList.remove("lgs-pos-rel");
		};
	}
}
