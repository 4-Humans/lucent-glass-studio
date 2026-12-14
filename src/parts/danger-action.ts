/**
 * Part «Красные удаляющие действия» (was the trial insert phone-danger-action.js, 08.12 05:31, п. 139). Phone, tablet, computer.
 *
 * Owner 08.12 («Да, красными»): deleting actions in plugins' settings (GistWise → «Очистить историю», «Удалить модель»)
 * are red like «Удалить», one red in the theme. They are Obsidian 1.15 action rows (.setting-item.mod-action) with no
 * class of their own, so one CSS rule cannot tell them from «Вернуть веса» or «Перестроить». The part marks an action
 * row lg-danger when its name starts with «Удалить», «Очистить», «Стереть» (Delete, Clear, Remove, Erase); the theme
 * paints by the mark (lg-263).
 *
 * 14.12.2026 (owner 04:36 «делай»): a row whose plugin already marks its button red (setDestructive / setWarning, as GistWise
 * does from 1.6.0) is left to the plugin.
 *
 * The insert watched every change of the whole window; the part watches only the open dialogs (body > .modal-container,
 * and body > .modal, as the settings window on a computer has it).
 */
import { Part, asElement, type Where } from "../core/part";

const RX = /^(удалить|очистить|стереть|delete|clear|remove|erase)(\s|$)/i;
const ROOTS = "body > .modal-container, body > .modal";
const ROWS = ".modal .setting-item.mod-action";

/** Pure: is an action row with this name a deleting one. */
export function isDanger(name: string | null | undefined): boolean {
	return !!name && RX.test(name.trim());
}

export class DangerAction extends Part {
	readonly id = "danger-action";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const mark = () => {
			for (const it of Array.from(doc.querySelectorAll(ROWS))) {
				// A plugin that marks its deleting action itself (a red button: GistWise 1.6.0 and later) needs no mark of ours.
				const own = it.querySelector("button.mod-destructive, button.mod-warning") !== null;
				const on = !own && isDanger(it.querySelector(".setting-item-name")?.textContent);
				if (on !== it.classList.contains("lg-danger")) it.classList.toggle("lg-danger", on);
			}
		};
		let q = 0;
		const later = () => {
			if (q) return;
			q = win.requestAnimationFrame(() => {
				q = 0;
				if (doc.querySelector(ROWS)) mark();
			});
		};

		let roots: { el: Element; mo: MutationObserver }[] = [];
		const follow = () => {
			const now = Array.from(doc.querySelectorAll(ROOTS));
			for (const r of roots) if (!now.includes(r.el)) r.mo.disconnect();
			roots = roots.filter((r) => now.includes(r.el));
			for (const el of now) {
				if (roots.some((r) => r.el === el)) continue;
				const mo = new win.MutationObserver(later);
				mo.observe(el, { childList: true, subtree: true, characterData: true });
				roots.push({ el, mo });
			}
			later();
		};
		undo(this.ctx.observer.onBodyChildren(doc, follow));
		follow();
		mark();
		undo(() => {
			for (const r of roots) r.mo.disconnect();
			roots = [];
			if (q) win.cancelAnimationFrame(q);
			for (const e of Array.from(doc.querySelectorAll(".lg-danger"))) asElement(e)?.classList.remove("lg-danger");
		});
	}
}
