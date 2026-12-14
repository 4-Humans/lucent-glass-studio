/**
 * Part «Закрытие касанием или щелчком вне» (were the trial inserts phone-outside-close.js, 07.12 13:55 п. 46, and
 * pc-outside-close.js, 08.12). Everywhere.
 *
 * An open panel of the second layer without its own dimming closes on a tap (or click) outside it (owner 07.12: «панель
 * шестерёнки закрывается только крестиком, а надо — тап вне области меню»).
 *  - Panels: the graph's settings panel (.graph-controls without .is-close) everywhere; the open Legend (.gcl-legend
 *    without .is-collapsed) only on phone and tablet (owner 07.12 13:54 and 08.12 06:21: on the computer the Legend
 *    does not close this way). Sheets and windows are not here: they close by their own dimming.
 *  - The tap outside only closes and goes no further: the graph does not move, no node opens, no button under the
 *    finger fires (the tap's pointerdown and the pointerup, click, touchend and contextmenu after it are swallowed).
 *    A tap inside the panel, on its cross, on its scroll is as before; a window or menu on top is its own business.
 *  - Closing in our time: the graph panel fades in --lg-fold-out (250 ms, ease-in), then Obsidian closes it by its own
 *    cross; the Legend closes by its own button. «Меньше движения»: at once.
 */
import { Part, EASE_IN_MOTION, asElement, foldTimes, lessMotion, type Where } from "../core/part";

const ABOVE = ".modal-container,.menu,.prompt,.suggestion-container";
const AFTER = ["pointerup", "pointermove", "mousedown", "mouseup", "click", "touchend", "touchmove", "contextmenu"] as const;

interface Panel {
	open: string;
	close: (p: HTMLElement) => void;
}

const phoneOrTablet = (doc: Document) => doc.body.classList.contains("is-phone") || doc.body.classList.contains("is-tablet");

export class OutsideClose extends Part {
	readonly id = "outside-close";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const mobile = phoneOrTablet(doc);
		const desktop = !doc.body.classList.contains("is-mobile");
		if (!mobile && !desktop) return;

		const closing = new WeakSet<HTMLElement>();
		// Our own presses (the cross, the Legend's button) pass the swallowing.
		let mine = false;
		const own = (f: () => void) => {
			mine = true;
			try {
				f();
			} finally {
				mine = false;
			}
		};
		const closeGraph = (p: HTMLElement) => {
			const btn = p.querySelector<HTMLElement>(".graph-controls-button.mod-close");
			if (!btn) return;
			if (lessMotion(doc)) {
				own(() => btn.click());
				return;
			}
			if (closing.has(p)) return;
			closing.add(p);
			const times = foldTimes(doc);
			const a = p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: times.out, easing: "ease-in", fill: "forwards" });
			// Kept even when the part goes meanwhile: the close the person asked for ends, and the panel does not stay
			// see-through (the move holds its last frame until it is cancelled here).
			a.addEventListener("finish", () => {
				own(() => btn.click());
				a.cancel();
				closing.delete(p);
				p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: times.in, easing: EASE_IN_MOTION });
			});
		};
		const panels: Panel[] = [{ open: ".workspace-leaf.mod-active .graph-controls:not(.is-close)", close: closeGraph }];
		if (mobile)
			panels.push({
				open: ".workspace-leaf.mod-active .gcl-legend:not(.is-collapsed)",
				close: (p) => {
					const b = p.querySelector<HTMLElement>(".gcl-toggle");
					if (b) own(() => b.click());
				},
			});
		const openPanels = () =>
			panels.flatMap((d) => Array.from(doc.querySelectorAll<HTMLElement>(d.open)).map((p) => ({ p, d })));

		let swallow = 0;
		const eat = (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			e.stopImmediatePropagation();
		};
		const o: AddEventListenerOptions = { capture: true, passive: false };
		this.listen(doc, undo, "pointerdown", (e) => {
			const t = asElement(e.target);
			if (!t) return;
			const list = openPanels();
			if (!list.length) return;
			if (list.some(({ p }) => p.contains(t))) return;
			if (t.closest(ABOVE)) return;
			eat(e);
			swallow = win.performance.now();
			for (const { p, d } of list) d.close(p);
		}, o);
		this.listen(doc, undo, "touchstart", (e) => {
			if (swallow && win.performance.now() - swallow < 50) eat(e);
		}, o);
		const after = (e: Event) => {
			if (mine) return;
			if (swallow && win.performance.now() - swallow < 800) {
				eat(e);
				if (e.type === "click" || e.type === "touchend") win.setTimeout(() => (swallow = 0), 0);
			}
		};
		for (const type of AFTER) this.listen(doc, undo, type, after, o);
	}
}
