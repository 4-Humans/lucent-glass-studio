/**
 * Part «Строка текущего вида базы открывает его настройку» (was the trial insert phone-base-view-drill.js, 07.12 17:30,
 * п. 69). Phone and tablet.
 *
 * Owner 07.12 17:16: in the menu of a base's views («Projects ⇕» → «Виды») a tap on the row of the current view (the
 * blue plate) opened nothing, the menu just closed; its settings opened only by the small arrow on the right. «По нажатию
 * на всю кнопку должно меня проваливать дальше».
 *  - A tap anywhere on the current view's row opens its settings, as a tap on the arrow does.
 *  - A row of another view still switches to that view (its main action in Obsidian); the arrow opens its settings.
 * Obsidian's code is not changed.
 */
import { Part, asElement, type Where } from "../core/part";

// The phone shows the menu as a sheet, the tablet as a list (owner 10.12 13:58: on the tablet too).
const CURRENT = '.menu.bases-toolbar-views-menu .suggestion-group[data-group="views"] .suggestion-item.mod-active';
const ARROW = ".bases-toolbar-menu-item-icon";
const SWALLOW = ["pointerdown", "mousedown", "pointerup", "mouseup"] as const;

export class ViewDrill extends Part {
	readonly id = "view-drill";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const B = doc.body;
		const row = (e: Event): Element | null => {
			if (!B.classList.contains("is-phone") && !B.classList.contains("is-tablet")) return null;
			const t = asElement(e.target);
			if (!t || t.closest(ARROW)) return null;
			const r = t.closest(CURRENT);
			return r?.querySelector(ARROW) ? r : null;
		};
		const stop = (e: Event) => {
			if (!row(e)) return;
			e.preventDefault();
			e.stopPropagation();
			e.stopImmediatePropagation();
		};
		for (const n of SWALLOW) this.listen(doc, undo, n, stop);
		this.listen(doc, undo, "click", (e) => {
			const r = row(e);
			if (!r) return;
			stop(e);
			r.querySelector<HTMLElement>(ARROW)?.click();
		});
	}
}
