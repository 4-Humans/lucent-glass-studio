/**
 * «Картинка места» (step 4, owner 14.12.2026 01:18–01:43): the live sample on top of a page shows, point by point,
 * which place of it the row under the pointer changes. One way only: row → place (owner 01:41, «делаем так»).
 *
 * - Computer: pointing at a row (or holding its slider, or the keyboard focus in it) marks its place at once; leaving it
 *   takes the mark away after the flash time of the theme («Длительность вспышки», 1,15 s by default).
 * - Phone and tablet: a finger on the row's control marks the place; it goes the same time after the finger is lifted
 *   (a touch on the row itself does not, so scrolling the list shows nothing).
 * - A whole place (panel, note, menu, window, background) gets a frame of the accent; a detail (edge, corners, gap,
 *   light on top, shade below, shadow under, line) is marked by its own shape. What is not marked is dimmed.
 *   No tag with the place's name: the place is marked already (owner 14.12 02:09, «плашка с текстом лишняя»).
 * - The mark is a layer over the sample: it changes nothing of the sample itself and lets every click through.
 *   While a slider moves it is measured again, so a growing gap or rounding is followed.
 */
import type { TextKey } from "../i18n";

export type MarkKind = "area" | "rim" | "corners" | "gap" | "top" | "bottom" | "drop" | "line";

export interface PlaceMark {
	/** Selectors inside the sample: the places the row changes. */
	at: readonly string[];
	kind: MarkKind;
	/** Name of the place (no tag on the sample: the frame says enough, owner 14.12 02:09). */
	label: TextKey;
	/** Only these are dimmed (when the place is under everything else, as the background is). */
	dim?: readonly string[];
}

const m = (at: readonly string[], label: TextKey, kind: MarkKind = "area", dim?: readonly string[]): PlaceMark => ({ at, kind, label, dim });

// Places of the samples (rows.ts).
const FIELD = [".lgs-sample-bg"];
const FIELD_DIM = [".lgs-sample-card"];
const SIDE = [".lgs-gs-side"];
const NOTE = [".lgs-gs-note"];
const SHEETS = [".lgs-gs-side", ".lgs-gs-note"];
const MENU = [".lgs-gs-menu"];
const WIN = [".lgs-gs-win"];
const SEL = [".lgs-pick-sample:not(.lgs-places-sample) .lgs-it.lgs-sel, .lgs-pick-sample:not(.lgs-places-sample) .lgs-it.lg-hl-here"];
const HOV = [".lgs-it.lgs-hov"];
const SEP = [".lgs-sep-line"];
const TEXT = [".lgs-text-title", ".lgs-text-body"];
const WINBTN = [".lgs-win-btns"];

/** Every row that changes one place of its page's sample. */
export const MARKS: Readonly<Record<string, PlaceMark>> = {
	// «Фон»
	fieldKind: m(FIELD, "mark.field", "area", FIELD_DIM),
	fieldColors: m(FIELD, "mark.field", "area", FIELD_DIM),
	fieldImage: m(FIELD, "mark.field", "area", FIELD_DIM),
	fieldDim: m(FIELD, "mark.field", "area", FIELD_DIM),
	fieldBlur: m(FIELD, "mark.field", "area", FIELD_DIM),
	fieldImageSize: m(FIELD, "mark.field", "area", FIELD_DIM),
	fieldVeil: m(FIELD, "mark.field", "area", FIELD_DIM),
	// «Стекло»
	glass: m(SIDE, "mark.panel"),
	glassNote: m(NOTE, "mark.note"),
	blur: m(SHEETS, "mark.sheets"),
	tint: m(SHEETS, "mark.sheets"),
	saturate: m(SHEETS, "mark.sheets"),
	rim: m(SHEETS, "mark.edge", "rim"),
	edge: m(SHEETS, "mark.edge", "rim"),
	drop: m(SHEETS, "mark.drop", "drop"),
	radius: m(SHEETS, "mark.corners", "corners"),
	gap: m(SHEETS, "mark.gap", "gap"),
	depth: m(SHEETS, "mark.light", "top"),
	sheen: m(SHEETS, "mark.top", "top"),
	sink: m(SHEETS, "mark.bottom", "bottom"),
	popGlass: m(MENU, "mark.menu"),
	popBlur: m(MENU, "mark.menu"),
	winGlass: m(WIN, "mark.win"),
	winBlur: m(WIN, "mark.win"),
	// «Выделенный пункт»
	pickKind: m(SEL, "mark.sel"),
	tileColor: m(SEL, "mark.sel"),
	tileFill: m(SEL, "mark.sel"),
	hoverK: m(HOV, "mark.hover"),
	hlKind: m(SEL, "mark.hl", "rim"),
	flashT: m(SEL, "mark.hl", "rim"),
	hlColors: m(SEL, "mark.hl", "rim"),
	tileRim: m(SEL, "mark.edge", "rim"),
	tileGlow: m(SEL, "mark.glow"),
	tileGlowR: m(SEL, "mark.glow"),
	tileRadius: m(SEL, "mark.corners", "corners"),
	slide: m(SEL, "mark.sel"),
	slideT: m(SEL, "mark.sel"),
	travelOver: m(SEL, "mark.sel"),
	hlA: m(SEL, "mark.hl", "rim"),
	hlW: m(SEL, "mark.hl", "rim"),
	hlR: m(SEL, "mark.hl", "rim"),
	hlSoft: m(SEL, "mark.hl", "rim"),
	hlT: m(SEL, "mark.hl", "rim"),
	hlAlways: m(SEL, "mark.hl", "rim"),
	rowSoft: m(SEL, "mark.edgesSoft", "rim"),
	rowDrop: m(SEL, "mark.drop", "drop"),
	rowTop: m(SEL, "mark.top", "top"),
	rowBottom: m(SEL, "mark.bottom", "bottom"),
	rowIcon: m(SEL, "mark.sel"),
	"place-tree": m([".lgs-pl-tree"], "set.place.tree.name"),
	"place-tab": m([".lgs-pl-tab"], "set.place.tab.name"),
	"place-settings": m([".lgs-pl-settings"], "set.place.settings.name"),
	"place-menu": m([".lgs-pl-menu"], "set.place.menu.name"),
	"place-prompt": m([".lgs-pl-prompt"], "set.place.prompt.name"),
	// «Где светится» (0.9.4): each place its fragment; under the mouse — the tree's line and the menu's item (in the bar there is no menu).
	"glow-hover": m([".lgs-pl-tree .lgs-hover", ".lgs-pl-menu .lgs-hover"], "set.glow.hover.name"),
	"glow-tree": m([".lgs-pl-tree"], "set.glow.tree.name"),
	"glow-settings": m([".lgs-pl-settings"], "set.glow.settings.name"),
	"glow-menu": m([".lgs-pl-menu"], "set.glow.menu.name"),
	"glow-prompt": m([".lgs-pl-prompt"], "set.glow.prompt.name"),
	"glow-legend": m([".lgs-pl-legend"], "set.glow.legend.name"),
	// «Разделители»
	divOn: m(SEP, "mark.lines", "line"),
	sepLine: m(SEP, "mark.lines", "line"),
	sepGlow: m(SEP, "mark.lines", "line"),
	sepX: m(SEP, "mark.lines", "line"),
	sepColor: m(SEP, "mark.lines", "line"),
	sepInk: m(SEP, "mark.lines", "line"),
	"sep-hlColors": m(SEP, "mark.lines", "line"),
	sepUnder: m(SEP, "mark.lines", "line"),
	// «Текст и цвет»
	accent: m([".lgs-text-link", ".lgs-text-button"], "mark.accent"),
	font: m(TEXT, "mark.text"),
	muted: m([".lgs-text-muted"], "mark.muted"),
	inkK: m(TEXT, "mark.text"),
	accentReadable: m([".lgs-text-button"], "mark.accentFill"),
	// «Внутри заметки»
	noteLook: m([".lgs-note-sheet .callout", ".lgs-note-pair pre", ".lgs-note-pair table", ".lgs-note-line code"], "mark.inNote"),
	noteCallouts: m([".lgs-note-sheet .callout"], "mark.callout"),
	noteTint: m([".lgs-note-sheet .callout"], "mark.callout", "top"),
	noteCode: m([".lgs-note-pair pre", ".lgs-note-line code"], "mark.code"),
	noteCodeDepth: m([".lgs-note-pair pre"], "mark.code"),
	noteTables: m([".lgs-note-pair table"], "mark.table"),
	noteRadius: m([".lgs-note-sheet .callout", ".lgs-note-pair pre", ".lgs-note-pair table"], "mark.corners", "corners"),
	// «Кнопки окна и крестики»
	winColor: m(WINBTN, "mark.winButtons"),
	winColors: m(WINBTN, "mark.winButtons"),
	winMotion: m([".lgs-win-btns", ".lgs-win-x"], "mark.winButtonsX"),
	pillColor: m([".lgs-win-pill .lgs-win-x"], "mark.pillX"),
};

/**
 * Rows that change the look but no one place of the sample: a set of numbers or a link between two numbers
 * («Вид стекла», «Держать разницу»), or a place the sample does not hold (lines in a note).
 */
export const NO_MARK: readonly string[] = ["glassKind", "keepNoteGap", "noteLines"];

/** Box in the sample's own pixels. */
export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
	r: number;
}

/** The gap between two boxes side by side (the first one left), or null when they touch or overlap. */
export function gapBetween(a: Box, b: Box): Box | null {
	const [l, r] = a.x <= b.x ? [a, b] : [b, a];
	const x = l.x + l.w;
	const w = r.x - x;
	if (w < 0.5) return null;
	const y = Math.max(l.y, r.y);
	const h = Math.min(l.y + l.h, r.y + r.h) - y;
	return h > 0 ? { x, y, w, h, r: 0 } : null;
}

/** A box held inside the sample (the background reaches beyond it for its blur). */
export function clampBox(b: Box, w: number, h: number): Box {
	const x = Math.max(0, b.x);
	const y = Math.max(0, b.y);
	return { x, y, w: Math.min(w, b.x + b.w) - x, h: Math.min(h, b.y + b.h) - y, r: b.r };
}

const SAMPLE = ".lgs-sample";

/** The sample of the page a row is on: the nearest one above it in the page (not inside another row). */
export function sampleFor(row: HTMLElement): HTMLElement | null {
	let el: HTMLElement | null = row.parentElement;
	for (let i = 0; el && i < 8; i++, el = el.parentElement) {
		const s = el.querySelector<HTMLElement>(SAMPLE);
		if (s) return s;
	}
	return null;
}

/**
 * One per settings tab. Rows are taken by `attach` when they are drawn; `redrawn` is called after the tab drew its
 * rows again (the sample is a new element then, the mark is put on it again).
 */
export class PlaceMarks {
	private row: HTMLElement | null = null;
	private id: string | null = null;
	private timer = 0;
	private frame = 0;
	private taken = new WeakSet<HTMLElement>();
	/** The frame after a redraw of the rows and the timers that take a fading mark away: stopped when the settings close
	 *  (DeepSeek 15.12 повторно, п. 12). */
	private redrawFrame: { win: Window; id: number } | null = null;
	private fading = new Set<{ win: Window; id: number; el: HTMLElement }>();
	/** Listeners of a press that is still held: taken away by stop(). */
	private ups = new Set<() => void>();

	constructor(private holdMs: () => number) {}

	/** The settings close (or the plugin goes): no mark, no timer, no frame is left. */
	stop(): void {
		// A press still held when the settings closed: its listeners on the page go too (DeepSeek 0.9.1, п. 13).
		for (const off of [...this.ups]) off();
		if (this.redrawFrame) this.redrawFrame.win.cancelAnimationFrame(this.redrawFrame.id);
		this.redrawFrame = null;
		for (const f of this.fading) {
			f.win.clearTimeout(f.id);
			f.el.remove();
		}
		this.fading.clear();
		const win = this.row?.win;
		if (win) {
			win.clearTimeout(this.timer);
			win.cancelAnimationFrame(this.frame);
		}
		this.timer = 0;
		this.frame = 0;
		this.row?.doc.querySelectorAll(".lgs-mark-layer").forEach((el) => el.remove());
		this.row = null;
		this.id = null;
	}

	/** Called from a row's render: listens on the row once (Obsidian draws a row again in the same element). */
	attach(rowEl: HTMLElement, id: string): void {
		rowEl.dataset.lgsMark = id;
		if (this.taken.has(rowEl)) return;
		this.taken.add(rowEl);
		const idOf = () => rowEl.dataset.lgsMark ?? "";
		rowEl.addEventListener("pointerenter", (e) => {
			if (e.pointerType === "mouse" || e.pointerType === "pen") this.show(rowEl, idOf());
		});
		rowEl.addEventListener("pointerleave", (e) => {
			if ((e.pointerType === "mouse" || e.pointerType === "pen") && !rowEl.matches(":focus-within")) this.later(rowEl);
		});
		rowEl.addEventListener("pointerdown", (e) => {
			if (e.pointerType === "touch" && !rowEl.querySelector(".setting-item-control")?.contains(e.target as Node | null)) return;
			this.show(rowEl, idOf());
			const doc = rowEl.doc;
			const off = () => {
				doc.removeEventListener("pointerup", up, true);
				doc.removeEventListener("pointercancel", up, true);
				this.ups.delete(off);
			};
			const up = () => {
				off();
				if (e.pointerType === "touch" || !rowEl.matches(":hover")) this.later(rowEl);
			};
			doc.addEventListener("pointerup", up, true);
			doc.addEventListener("pointercancel", up, true);
			this.ups.add(off);
		});
		rowEl.addEventListener("focusin", () => this.show(rowEl, idOf()));
		rowEl.addEventListener("focusout", () => {
			if (!rowEl.matches(":hover")) this.later(rowEl);
		});
		// A slider or a typed number changes the sample's shape (gap, rounding): measure again.
		rowEl.addEventListener("input", () => {
			if (this.row === rowEl) this.redraw();
		});
	}

	/** After a sample was drawn again (the tab redraws its rows after a change): the mark goes on the new sample. */
	redrawn(): void {
		const row = this.row;
		if (!row) return;
		if (this.redrawFrame) this.redrawFrame.win.cancelAnimationFrame(this.redrawFrame.id);
		this.redrawFrame = { win: row.win, id: 0 };
		this.redrawFrame.id = row.win.requestAnimationFrame(() => {
			this.redrawFrame = null;
			if (this.row !== row) return;
			if (!row.isConnected) {
				// The row is a new element now: find it by its id.
				const again = this.id ? row.doc.querySelector<HTMLElement>(`[data-lgs-mark="${CSS.escape(this.id)}"]`) : null;
				if (!again) return this.clear();
				this.row = again;
			}
			this.redraw();
		});
	}

	private show(row: HTMLElement, id: string): void {
		if (!MARKS[id]) return;
		const win = row.win;
		win.clearTimeout(this.timer);
		this.timer = 0;
		if (this.row && this.row !== row) this.clear();
		this.row = row;
		this.id = id;
		this.redraw();
	}

	private later(row: HTMLElement): void {
		if (this.row !== row) return;
		const win = row.win;
		win.clearTimeout(this.timer);
		this.timer = win.setTimeout(() => {
			if (this.row === row) this.clear();
		}, Math.max(0, this.holdMs()));
	}

	private clear(): void {
		const doc = this.row?.doc;
		this.row?.win.cancelAnimationFrame(this.frame);
		doc?.querySelectorAll<HTMLElement>(".lgs-mark-layer").forEach((el) => {
			el.addClass("lgs-mark-out");
			const f = { win: el.win, id: 0, el };
			f.id = el.win.setTimeout(() => {
				this.fading.delete(f);
				el.remove();
			}, 160);
			this.fading.add(f);
		});
		this.row = null;
		this.id = null;
	}

	private redraw(): void {
		const row = this.row;
		if (!row) return;
		row.win.cancelAnimationFrame(this.frame);
		this.frame = row.win.requestAnimationFrame(() => this.paint());
	}

	private paint(): void {
		const row = this.row;
		const mark = this.id ? MARKS[this.id] : undefined;
		if (!row || !mark) return;
		const sample = sampleFor(row);
		if (!sample) return;
		// Only one mark at a time, in this sample.
		row.doc.querySelectorAll(".lgs-mark-layer").forEach((el) => {
			if (el.parentElement !== sample) el.remove();
		});
		const base = sample.getBoundingClientRect();
		const W = base.width;
		const H = base.height;
		if (W < 1 || H < 1) return;
		const boxOf = (el: Element): Box => {
			const r = el.getBoundingClientRect();
			const cs = row.win.getComputedStyle(el);
			return clampBox({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, r: parseFloat(cs.borderTopLeftRadius) || 0 }, W, H);
		};
		const targets = mark.at.flatMap((sel) => Array.from(sample.querySelectorAll(sel))).filter((el) => el.getClientRects().length > 0);
		const boxes = targets.map(boxOf).filter((b) => b.w > 0 && b.h > 0);
		let layer = sample.querySelector<SVGSVGElement>(":scope > .lgs-mark-layer");
		if (!layer) {
			layer = sample.createSvg("svg", { cls: "lgs-mark-layer", attr: { "aria-hidden": "true" } });
		}
		layer.removeClass("lgs-mark-out");
		layer.setAttr("viewBox", `0 0 ${W} ${H}`);
		layer.setAttr("width", String(W));
		layer.setAttr("height", String(H));
		layer.empty();
		const el = (name: string, attrs: Record<string, string | number>, cls?: string): SVGElement => {
			const e = layer.createSvg(name as keyof SVGElementTagNameMap);
			for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
			if (cls) e.addClasses(cls.split(" "));
			return e;
		};
		const rr = (b: Box, grow = 0) => {
			const x = b.x - grow;
			const y = b.y - grow;
			const w = b.w + 2 * grow;
			const h = b.h + 2 * grow;
			const r = Math.max(0, Math.min(b.r + grow, w / 2, h / 2));
			return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1 -${r} -${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r} -${r}z`;
		};

		// Dim what is not marked: a veil with holes over the places, or over the named parts only.
		if (mark.dim) {
			const dimmed = mark.dim.flatMap((sel) => Array.from(sample.querySelectorAll(sel))).map(boxOf);
			if (dimmed.length) el("path", { d: dimmed.map((b) => rr(b)).join("") }, "lgs-mark-veil");
		} else if (boxes.length) {
			el("path", { d: `M0 0H${W}V${H}H0z` + boxes.map((b) => rr(b, 1)).join(""), "fill-rule": "evenodd" }, "lgs-mark-veil");
		}

		switch (mark.kind) {
			case "area":
				for (const b of mark.dim ? [{ x: 2, y: 2, w: W - 4, h: H - 4, r: Math.max(0, parseFloat(row.win.getComputedStyle(sample).borderTopLeftRadius) - 2) }] : boxes) {
					el("path", { d: rr(b, 2) }, "lgs-mark-glow");
					el("path", { d: rr(b, 2) }, "lgs-mark-line");
				}
				break;
			case "rim":
				for (const b of boxes) el("path", { d: rr(b, 1) }, "lgs-mark-dash");
				break;
			case "line":
				for (const b of boxes) {
					const g = { ...b, y: b.y - 3, h: b.h + 6, r: 4 };
					el("path", { d: rr(g) }, "lgs-mark-glow");
					el("path", { d: rr(g) }, "lgs-mark-line");
				}
				break;
			case "corners":
				for (const b of boxes) {
					const r = Math.max(4, Math.min(b.r, b.w / 2, b.h / 2));
					const k = r + 6;
					const { x, y, w, h } = { x: b.x - 1, y: b.y - 1, w: b.w + 2, h: b.h + 2 };
					const d =
						`M${x} ${y + k}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}H${x + k}` +
						`M${x + w - k} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + k}` +
						`M${x + w} ${y + h - k}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + w - k}` +
						`M${x + k} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + h - k}`;
					el("path", { d }, "lgs-mark-glow lgs-mark-open");
					el("path", { d }, "lgs-mark-line lgs-mark-open");
				}
				break;
			case "gap": {
				const g = boxes.length >= 2 ? gapBetween(boxes[0], boxes[1]) : null;
				if (g) {
					const w = Math.max(g.w, 3);
					el("rect", { x: g.x + g.w / 2 - w / 2, y: g.y, width: w, height: g.h, rx: Math.min(2, w / 2) }, "lgs-mark-fill");
				}
				break;
			}
			case "top":
			case "bottom":
				for (const b of boxes) {
					const band = Math.max(6, Math.round(b.h * 0.28));
					const top = this.id === "depth" ? [true, false] : [mark.kind === "top"];
					for (const isTop of top) {
						const clip = `lgs-mc-${Math.round(b.x)}-${Math.round(b.y)}-${isTop ? "t" : "b"}`;
						const cp = el("clipPath", { id: clip });
						cp.createSvg("path").setAttribute("d", rr(b));
						el("rect", { x: b.x, y: isTop ? b.y : b.y + b.h - band, width: b.w, height: band, "clip-path": `url(#${clip})` }, "lgs-mark-fill lgs-mark-band");
					}
					el("path", { d: rr(b, 1) }, "lgs-mark-dash lgs-mark-faint");
				}
				break;
			case "drop":
				for (const b of boxes) {
					const y = Math.min(H - 2, b.y + b.h + 2);
					el("rect", { x: b.x + 6, y, width: Math.max(0, b.w - 12), height: Math.max(2, Math.min(8, H - y)), rx: 3 }, "lgs-mark-fill lgs-mark-band");
					el("path", { d: rr(b, 1) }, "lgs-mark-dash lgs-mark-faint");
				}
				break;
		}
	}
}
