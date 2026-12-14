/**
 * Part «Ползунок таблицы базы» (were the trial inserts phone-table-slider.js, 07.12 18:20, п. 75, and pc-table-slider.js,
 * 08.12). Everywhere, the «Таблица» view only.
 *
 * Owner 07.12 17:45: «сверху таблицы… сделать ползунок… между наименованиями… и Projects… саму таблицу опустить чуть
 * пониже… ближе к наименованиям сделать ползунок».
 *  - Above a base table, between the toolbar («Projects ⇕ | gear, search, +») and the column names: a sideways scroll
 *    bar. A well across the table's width (the pressed-in recipe, 6 px high) with a thumb in the accent. The thumb's
 *    length is the part of the table in sight, its place is where the view is now.
 *  - The thumb goes with the table (swiping the table) and moves the table: drag it; a touch on the well beside the
 *    thumb takes the view there. The touch zone is 28 px high (the bar at its bottom, 8 px above the column names).
 *  - The table moves down by the bar's height (28 px). The fading of the table's edges (lg-218) stays.
 *  - Times of the thumb's thickening: --lg-fold-in/--lg-fold-out; «Меньше движения»: none (styles.css).
 *  - A table that fits whole gets no bar and stays where it was.
 * Obsidian's code is not changed: the bar is our own element before the scrolling area of the table.
 *
 * The inserts recounted on any change anywhere in the window; the part skips changes that touch no base.
 */
import { Part, asElement, elIn, type Where } from "../core/part";

const MIN = 36; // the shortest thumb

/** Pure: the thumb's length, the table's scroll range and the thumb's room in the well. */
export function sliderGeo(track: number, client: number, scroll: number): { w: number; max: number; room: number } {
	const w = Math.max(MIN, Math.round((track * client) / scroll));
	return { w, max: scroll - client, room: track - w };
}

/** Pure: the thumb's place for a scroll position (rounded to 0.1 px, as in the inserts). */
export function thumbX(scrollLeft: number, max: number, room: number): number {
	const x = max > 0 ? (scrollLeft / max) * room : 0;
	return Math.round(x * 10) / 10;
}

/** Pure: the scroll position for a touch on the well at `px`, the thumb's middle under the finger. */
export function scrollAt(px: number, w: number, room: number, max: number): number {
	return ((px - w / 2) / Math.max(1, room)) * max;
}

const BASES = ".bases-view,.bases-table,.bases-table-container";

interface Bar {
	sync: () => void;
	off: () => void;
}

export class TableSlider extends Part {
	readonly id = "table-slider";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const runs = () => B.classList.contains("is-phone") || B.classList.contains("is-tablet") || !B.classList.contains("is-mobile");

		const make = (view: HTMLElement): Bar => {
			const bar = elIn(doc, "div");
			bar.className = "lg-tscroll";
			bar.setAttribute("aria-hidden", "true");
			bar.createDiv({ cls: "lg-tscroll-track" });
			const thumb = bar.createDiv({ cls: "lg-tscroll-thumb" });
			view.before(bar);
			const geo = () => {
				const tw = bar.clientWidth;
				const cw = view.clientWidth;
				const sw = view.scrollWidth;
				return { tw, cw, sw, ...sliderGeo(tw, cw, sw) };
			};
			const sync = () => {
				const g = geo();
				const need = g.sw > g.cw + 1;
				if (bar.hidden === need) bar.hidden = !need;
				if (!need) return;
				thumb.setCssProps({ width: `${g.w}px`, transform: `translateX(${thumbX(view.scrollLeft, g.max, g.room)}px)` });
			};
			let drag: { x: number; s: number } | null = null;
			const down = (e: PointerEvent) => {
				const g = geo();
				const r = bar.getBoundingClientRect();
				const tx = (view.scrollLeft / Math.max(1, g.max)) * g.room;
				const px = e.clientX - r.left;
				if (px < tx || px > tx + g.w) view.scrollLeft = scrollAt(px, g.w, g.room, g.max); // beside the thumb: the view goes there, then drag on
				drag = { x: e.clientX, s: view.scrollLeft };
				bar.setPointerCapture(e.pointerId);
				bar.classList.add("is-drag");
				e.preventDefault();
			};
			const move = (e: PointerEvent) => {
				if (!drag) return;
				const g = geo();
				view.scrollLeft = drag.s + ((e.clientX - drag.x) / Math.max(1, g.room)) * g.max;
				e.preventDefault();
			};
			const up = () => {
				drag = null;
				bar.classList.remove("is-drag");
			};
			bar.addEventListener("pointerdown", down);
			bar.addEventListener("pointermove", move);
			bar.addEventListener("pointerup", up);
			bar.addEventListener("pointercancel", up);
			view.addEventListener("scroll", sync, { passive: true });
			const ro = new win.ResizeObserver(sync);
			ro.observe(view);
			ro.observe(bar);
			const t = view.querySelector(".bases-table");
			if (t) ro.observe(t);
			sync();
			return {
				sync,
				off: () => {
					view.removeEventListener("scroll", sync);
					ro.disconnect();
					bar.remove();
				},
			};
		};

		const bars = new Map<HTMLElement, Bar>();
		const clear = () => {
			for (const b of bars.values()) b.off();
			bars.clear();
		};
		const scan = () => {
			if (!runs()) {
				clear();
				return;
			}
			for (const v of Array.from(doc.querySelectorAll<HTMLElement>(".bases-view"))) {
				const table = v.querySelector(":scope > .bases-table-container, :scope .bases-table");
				const had = bars.get(v);
				if (table && !had) bars.set(v, make(v));
				else if (!table && had) {
					had.off();
					bars.delete(v);
				}
			}
			for (const [v, b] of bars)
				if (!v.isConnected) {
					b.off();
					bars.delete(v);
				} else if (v.querySelector(".bases-table")) b.sync();
		};

		// A change counts when it is inside a base or adds or takes away one; typing in a note does not.
		const touchesBase = (n: Node) => {
			const el = asElement(n);
			return !!el && (el.matches(BASES) || !!el.querySelector(BASES));
		};
		const counts = (m: MutationRecord) => {
			const t = asElement(m.target) ?? m.target.parentElement;
			if (t?.closest(".bases-view")) return true;
			return Array.from(m.addedNodes).some(touchesBase) || Array.from(m.removedNodes).some(touchesBase);
		};
		let q = 0;
		const mo = new win.MutationObserver((list) => {
			if (q || !list.some(counts)) return;
			q = win.requestAnimationFrame(() => {
				q = 0;
				scan();
			});
		});
		mo.observe(B, { childList: true, subtree: true });
		scan();
		undo(() => {
			mo.disconnect();
			if (q) win.cancelAnimationFrame(q);
			clear();
		});
	}
}
