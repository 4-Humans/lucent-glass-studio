/**
 * Part «Кнопки панелей» (was the trial insert phone-panel-buttons.js, 09.12 16:30). Phone and tablet.
 *
 * Owner 09.12 16:20 («Вот так тогда делаем»: the graph «in a column», the note «plates in equal halves»). Buttons in a tab's header:
 *  • a graph tab: on the left the round button of the left sidebar (as it was); on the right, where «⋮» was, a button of
 *    the right sidebar (the left sidebar's icon, mirrored); Obsidian's own «⋮» (moved, not copied) becomes the first cell
 *    of the column over the gear and the wand (.graph-controls);
 *  • a note tab: on the left a plate «left sidebar | book» (Obsidian's own buttons moved into one plate
 *    .view-actions.mod-raised.lg-pb-left), on the right a plate «⋮ | right sidebar».
 * The look is the theme's lg-314; the part only lays the buttons out and marks the tab lg-pb-graph / lg-pb-note.
 * The right sidebar button calls app.workspace.rightSplit.toggle(); all other buttons are Obsidian's own and work as in
 * Obsidian. They are moved, not hidden (with display:none the «⋮» menu closes at once). Other tab kinds are not touched.
 * Taking the part off puts every button back where it was.
 *
 * Differences from the insert: phone or tablet is checked on each pass (the PC stand switches the tablet on and off),
 * the label of the new button comes from the plugin's texts.
 */
import type { WorkspaceLeaf, EventRef } from "obsidian";
import { Part, elIn, type Where } from "../core/part";
import { t } from "../i18n";

const MORE = ["Ещё", "More options"];
const BOOK = /^(Текущий режим|Current view)/;

/** Pure: is this aria-label the one of Obsidian's «⋮» (the label may have a second line with the hotkey). */
export function isMoreLabel(label: string | null): boolean {
	return MORE.includes((label ?? "").split("\n")[0] ?? "");
}

interface Ws {
	rightSplit?: { toggle(): void };
	iterateRootLeaves(fn: (leaf: WorkspaceLeaf) => void): void;
	on(name: string, fn: () => void): EventRef;
	offref(ref: EventRef): void;
}

export class PanelButtons extends Part {
	readonly id = "panel-buttons";
	readonly where: Where = "mobile";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		// Tabs of the main window only, as the insert did (the phone has one window).
		if (doc !== (this.ctx.app.workspace.containerEl?.ownerDocument ?? activeDocument)) return;
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const ws = this.ctx.app.workspace as unknown as Ws;
		const done = new Map();
		const mobile = () => B.classList.contains("is-phone") || B.classList.contains("is-tablet");

		const isMore = (b: Element | undefined): b is HTMLElement =>
			!!b && b.classList.contains("view-action") && !b.classList.contains("lg-pb-right") && isMoreLabel(b.getAttribute("aria-label"));
		const rightBtn = (lb: Element) => {
			const b = elIn(doc, "button");
			b.className = "clickable-icon view-action lg-pb-right";
			b.setAttribute("aria-label", t("panel.right"));
			const ic = lb.querySelector("svg")?.cloneNode(true) as Element | undefined;
			if (ic) {
				ic.classList.add("lg-pb-mirror");
				b.appendChild(ic);
			}
			b.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				ws.rightSplit?.toggle();
			});
			return b;
		};
		// «⋮» in the graph's column: the tap goes no further into the column (it would take it as its own).
		const stopUp = (e: Event) => e.stopPropagation();
		const undoOne = (c: HTMLElement) => {
			const st = done.get(c) as Array<() => void> | undefined;
			if (!st) return;
			done.delete(c);
			for (const f of st)
				try {
					f();
				} catch {
					/* the element is gone */
				}
		};
		const setup = (leaf: WorkspaceLeaf) => {
			const v = leaf.view;
			const c = v?.containerEl;
			if (!c) return;
			const type = v.getViewType();
			const kind = type === "graph" ? "graph" : type === "markdown" ? "note" : null;
			if (done.has(c)) {
				if (c.dataset.lgPb === kind && c.querySelector(":scope>.view-header .lg-pb-right")) return;
				undoOne(c);
			}
			if (!kind) return;
			const h = c.querySelector(":scope>.view-header");
			const lb = h?.querySelector(".mod-left-split-toggle");
			const va = h?.querySelector(":scope>.view-actions");
			if (!h || !lb || !va) return;
			const st: Array<() => void> = [];
			const more = Array.from(va.children).find(isMore);
			if (kind === "graph") {
				const gc = c.querySelector(".graph-controls");
				if (!gc || !more) return;
				const rb = rightBtn(lb);
				va.appendChild(rb);
				st.push(() => rb.remove());
				gc.prepend(more);
				more.classList.add("lg-pb-more");
				more.addEventListener("click", stopUp);
				st.push(() => {
					more.removeEventListener("click", stopUp);
					more.classList.remove("lg-pb-more");
					va.prepend(more);
				});
			} else {
				const book = Array.from(va.children).find((b) => b.classList.contains("view-action") && b !== more && BOOK.test(b.getAttribute("aria-label") ?? ""));
				const hl = lb.parentElement;
				if (!hl) return;
				const lbNext = lb.nextSibling;
				// Obsidian's button loses its own «raised» look (mod-raised): the plate gives the material; it comes back on undo.
				const wr = elIn(doc, "div");
				wr.className = "view-actions mod-raised lg-pb-left";
				hl.prepend(wr);
				wr.appendChild(lb);
				const raised = lb.classList.contains("mod-raised");
				lb.classList.remove("mod-raised");
				st.push(() => {
					if (raised) lb.classList.add("mod-raised");
					hl.insertBefore(lb, lbNext && lbNext.parentElement === hl ? lbNext : hl.firstChild);
					wr.remove();
				});
				if (book) {
					const bNext = book.nextSibling;
					wr.appendChild(book);
					book.classList.add("lg-pb-book");
					st.push(() => {
						book.classList.remove("lg-pb-book");
						va.insertBefore(book, bNext && bNext.parentElement === va ? bNext : va.firstChild);
					});
				}
				const rb = rightBtn(lb);
				va.appendChild(rb);
				st.push(() => rb.remove());
			}
			c.classList.add("lg-pb-" + kind);
			c.dataset.lgPb = kind;
			st.push(() => {
				c.classList.remove("lg-pb-" + kind);
				delete c.dataset.lgPb;
			});
			done.set(c, st.reverse());
		};
		let live = true;
		const run = () => {
			if (!live) return;
			// A panel gone from the page: its own changes are taken back too, not only forgotten (DeepSeek 15.12, п. 11).
			for (const c of Array.from(done.keys()) as HTMLElement[]) if (!c.isConnected) undoOne(c);
			if (!mobile()) {
				for (const c of Array.from(done.keys()) as HTMLElement[]) undoOne(c);
				return;
			}
			ws.iterateRootLeaves(setup);
		};
		// A tab's view (graph ↔ note) changes without a change of leaf: again on the next frame and later.
		const later = () => {
			run();
			// Taken away with the part (Part.frame / later): none is lost from a list any more (DeepSeek 15.12, п. 11).
			this.frame(win, run);
			this.later(win, run, 300);
		};
		const refs = ["active-leaf-change", "layout-change", "file-open"].map((n) => ws.on(n, later));
		run();
		undo(() => {
			live = false;
			for (const r of refs) ws.offref(r);
			for (const c of Array.from(done.keys()) as HTMLElement[]) undoOne(c);
		});
	}
}
