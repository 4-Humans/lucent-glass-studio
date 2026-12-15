/**
 * Part «Подсказки кнопок базы» (was the trial insert pc-bases-tips.js, 08.12 21:45, computer edits п. 24). Computer.
 *
 * Owner 08.12 21:37: the buttons of a base's toolbar only as icons in one well, as on the phone; their names in tooltips.
 * The theme hides the names (lg-206, Obsidian's --bases-toolbar-label-display). This part gives each toolbar button
 * (sort, group, filter, properties, search, new) an aria-label with the text of its name; by it Obsidian shows its own
 * tooltip on hover (under the button). The view picker («Projects ⇕») and the result count keep their names and are
 * not touched. Obsidian draws the toolbar again (another base, another view, the count in a name): the label is put
 * again. Computer only: there is no hover on the phone.
 *
 * The insert watched every change of the window (and every typed letter); the part only changes that touch a toolbar.
 */
import { Part, asElement, type Where } from "../core/part";

const BUTTONS = ".bases-toolbar>.bases-toolbar-item:not(.bases-toolbar-views-menu):not(.bases-toolbar-result-count)>.text-icon-button";
const MARK = "data-lg-tip";

/** Pure: the label for a button from the text of its name ("" when it has none). */
export function tipOf(name: string | null | undefined): string {
	return (name ?? "").trim();
}

export class BasesTips extends Part {
	readonly id = "bases-tips";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		/* What a button had before we gave it a hint: given back as it was, not just taken away (DeepSeek 15.12, п. 13).
		   Only while the attribute still holds what we put there: a later change of Obsidian's own stays. */
		const before = new WeakMap<Element, { label: string | null; ours: string; posOurs: boolean }>();
		const put = (b: Element, name: string, v: string | null) => {
			if (v === null) b.removeAttribute(name);
			else b.setAttribute(name, v);
		};
		const unmark = () => {
			for (const b of Array.from(doc.querySelectorAll(`[${MARK}]`))) {
				const was = before.get(b);
				if (was) {
					if (b.getAttribute("aria-label") === was.ours) put(b, "aria-label", was.label);
					// Only the position this part put there goes; one Obsidian gave the button itself stays.
					if (was.posOurs && b.getAttribute("data-tooltip-position") === "bottom") b.removeAttribute("data-tooltip-position");
					before.delete(b);
				}
				b.removeAttribute(MARK);
			}
		};
		const mark = () => {
			if (B.classList.contains("is-mobile")) {
				unmark();
				return;
			}
			for (const b of Array.from(doc.querySelectorAll(BUTTONS))) {
				const t = tipOf(b.querySelector(".text-button-label")?.textContent);
				if (!t) continue;
				let was = before.get(b);
				if (!was) before.set(b, (was = { label: b.getAttribute("aria-label"), ours: t, posOurs: false }));
				else {
					// Obsidian gave the button a label of its own since: that one is given back later (DeepSeek 15.12 повторно, п. 11).
					if (b.getAttribute("aria-label") !== was.ours) was.label = b.getAttribute("aria-label");
					was.ours = t;
				}
				if (b.getAttribute("aria-label") !== t) b.setAttribute("aria-label", t);
				if (!b.hasAttribute("data-tooltip-position")) {
					b.setAttribute("data-tooltip-position", "bottom");
					was.posOurs = true;
				}
				b.setAttribute(MARK, "1");
			}
		};
		const touches = (n: Node) => {
			const el = asElement(n);
			return !!el && (el.matches(".bases-toolbar,.bases-toolbar *") || !!el.querySelector(".bases-toolbar"));
		};
		const counts = (m: MutationRecord) => {
			const t = asElement(m.target) ?? m.target.parentElement;
			if (t?.closest(".bases-toolbar")) return true;
			return Array.from(m.addedNodes).some(touches);
		};
		let raf = 0;
		const mo = new win.MutationObserver((list) => {
			if (raf || !list.some(counts)) return;
			raf = win.requestAnimationFrame(() => {
				raf = 0;
				mark();
			});
		});
		mo.observe(B, { childList: true, subtree: true, characterData: true });
		mark();
		undo(() => {
			mo.disconnect();
			if (raf) win.cancelAnimationFrame(raf);
			unmark();
		});
	}
}
