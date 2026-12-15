/**
 * Part «Esc закрывает раскрытый список» (0.9.3, п. 5 плана; owner 16.12 06:26 «делай основную работу»). Everywhere.
 *
 * The theme draws the open list of a dropdown itself (appearance: base-select). Obsidian cancels Escape for the whole
 * window before the list sees it (the keydown is already defaultPrevented at the window's capture), so the open list
 * stayed open on Esc; with Obsidian's own theme the list is the system one and Esc closes it.
 * Here: on Escape, an open list drawn by the theme is closed by taking its <select> out and putting it back in the same
 * place (blur, disabled and display:none do not close it), and the focus goes back to the <select>. The value does not
 * change, nothing else happens to the Escape (a window or panel under the list stays open, as with the system list).
 */
import { Part, type Where } from "../core/part";

/** The open dropdown the theme draws, or null (also where the browser does not know `:open`). */
export function openThemeSelect(doc: Document): HTMLSelectElement | null {
	let open: HTMLSelectElement | null = null;
	try {
		open = doc.querySelector<HTMLSelectElement>("select:open");
	} catch {
		return null;
	}
	if (!open) return null;
	const win = doc.defaultView;
	return win && win.getComputedStyle(open).appearance === "base-select" ? open : null;
}

export class SelectEsc extends Part {
	readonly id = "select-esc";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		this.listen(doc, undo, "keydown", (e) => {
			if (e.key !== "Escape" || e.isComposing) return;
			const sel = openThemeSelect(doc);
			if (!sel || !sel.parentNode) return;
			sel.parentNode.insertBefore(sel, sel.nextSibling);
			sel.focus({ preventScroll: true });
		});
	}
}
