/**
 * Part «Акцент без сброса» (was the trial insert phone-accent-noreset.js, 08.12 02:02, п. 124). Phone, tablet, computer.
 *
 * Owner 08.12 02:01: the setting «Акцентный цвет» (Settings → «Оформление») needs no reset button ↺, the colour is easy
 * to change by hand; Obsidian's stock blue is among the palette's ready colours.
 * The accent row cannot be picked by CSS alone: it has no class of its own, and «a row with a colour picker and a reset
 * button» would catch plugins' colours too (they keep their reset). So on the open «Оформление» page
 * (app.setting.activeTab.id === "appearance") the row with the colour picker gets the class lg-accent-row; the theme
 * hides the button by it (lg-251), not by the order of rows.
 *
 * The insert watched every change of the window; the part watches the settings window alone while it is open.
 */
import { Part, type Where } from "../core/part";

const SETTINGS = ".modal.mod-settings";
const PICKER = ".vertical-tab-content .setting-item-control>input[type=color]";

export class AccentNoReset extends Part {
	readonly id = "accent-noreset";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const setting = (this.ctx.app as unknown as { setting?: { activeTab?: { id?: string } | null } }).setting;

		const mark = () => {
			const m = doc.querySelector(SETTINGS);
			if (!m) return;
			const ok = setting?.activeTab?.id === "appearance";
			for (const it of Array.from(m.querySelectorAll(".setting-item.lg-accent-row")))
				if (!ok || !it.querySelector("input[type=color]")) it.classList.remove("lg-accent-row");
			if (!ok) return;
			for (const c of Array.from(m.querySelectorAll(PICKER))) {
				const it = c.closest(".setting-item");
				if (it && c.parentElement?.querySelector(":scope>.extra-setting-button") && !it.classList.contains("lg-accent-row")) it.classList.add("lg-accent-row");
			}
		};
		let q = 0;
		const later = () => {
			if (q) return;
			q = win.requestAnimationFrame(() => {
				q = 0;
				mark();
			});
		};

		// The settings window: found among body's children, then watched alone until it closes.
		let modal: Element | null = null;
		let mo: MutationObserver | null = null;
		const follow = () => {
			const m = doc.querySelector(SETTINGS);
			if (m === modal) return;
			mo?.disconnect();
			mo = null;
			modal = m;
			if (!m) return;
			mo = new win.MutationObserver(later);
			mo.observe(m, { childList: true, subtree: true });
			later();
		};
		undo(this.ctx.observer.onBodyChildren(doc, follow));
		follow();
		mark();
		undo(() => {
			mo?.disconnect();
			if (q) win.cancelAnimationFrame(q);
			for (const e of Array.from(doc.querySelectorAll(".lg-accent-row"))) e.classList.remove("lg-accent-row");
		});
	}
}
