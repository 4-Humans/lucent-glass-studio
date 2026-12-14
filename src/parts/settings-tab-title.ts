/**
 * Part «Вкладка окна настроек» (step 3; owner 13.12 00:41–01:18, sketch «Окно настроек в виде темы», круг 4).
 * Computer only.
 *
 * In Obsidian 1.15 the settings are their own window. The theme draws a tab over its right sheet, as the tab
 * «Новая вкладка» of the main window, and writes in it the name of the open section («Общие», «Оформление»,
 * «Lucent Glass Studio»). CSS cannot read that name, so the part puts it on the sheet as `data-lg-tab`; the theme shows
 * it with `content: attr(data-lg-tab)`. The same name goes on the title of an inner page, for its path
 * «Lucent Glass Studio > Разделители». Without the plugin there is no name, and the theme keeps Obsidian's title line.
 *
 * How: the name is the text of the section marked active in the list on the left (.vertical-tab-nav-item.is-active).
 * One observer on the settings window's modal (class changes and new nodes), one look per batch, by a timer: a
 * settings window that is not painting runs no frames.
 */
import { Part, asElement, type Where } from "../core/part";

export const TAB_ATTR = "data-lg-tab";
const MODAL = ".modal.mod-settings";
const SHEET = ".vertical-tab-content-container";

/** Pure: the section name from the text of the active item (spaces squeezed, at most 60 characters). */
export function sectionName(text: string | null | undefined): string {
	const s = (text ?? "").replace(/\s+/g, " ").trim();
	return s.length > 60 ? `${s.slice(0, 59)}…` : s;
}

export class SettingsTabTitle extends Part {
	readonly id = "settings-tab-title";
	readonly where: Where = "desktop";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		let stopped = false;
		const put = () => {
			if (stopped) return;
			const modal = asElement(doc.querySelector(MODAL));
			const sheet = asElement(modal?.querySelector(SHEET));
			if (!modal || !sheet) return;
			const item = asElement(modal.querySelector(".vertical-tab-nav-item.is-active"));
			const name = sectionName(item?.textContent);
			if (!name) {
				if (sheet.hasAttribute(TAB_ATTR)) sheet.removeAttribute(TAB_ATTR);
				return;
			}
			if (sheet.getAttribute(TAB_ATTR) !== name) sheet.setAttribute(TAB_ATTR, name);
			// The header of an inner page shows the path «Lucent Glass Studio > Разделители»: the section goes on its title.
			for (const title of Array.from(sheet.querySelectorAll(".setting-page-title"))) {
				if (title.getAttribute(TAB_ATTR) !== name) title.setAttribute(TAB_ATTR, name);
			}
		};
		let timer = 0;
		const later = () => {
			if (timer || stopped) return;
			timer = win.setTimeout(() => {
				timer = 0;
				put();
			});
		};
		// The modal may come a moment after the window: watch the body for it, then the modal itself.
		const mo = new win.MutationObserver(later);
		mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
		put();
		undo(() => {
			stopped = true;
			mo.disconnect();
			if (timer) win.clearTimeout(timer);
			for (const el of Array.from(doc.querySelectorAll(`[${TAB_ATTR}]`))) el.removeAttribute(TAB_ATTR);
		});
	}
}
