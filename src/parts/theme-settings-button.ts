/**
 * Part «Кнопка „Настроить“ темы» (step 3; owner 10.12 23:02–23:23). Every device.
 *
 * Obsidian's button beside the theme list always opens the theme catalogue, yet it says «Настроить», so people do
 * not find our settings. While Lucent Glass is the theme chosen in that list, the part renames Obsidian's button to
 * «Обзор» (what it really does) and puts our button «Настроить» under the list and «Обзор», on the right, in the same
 * row «Темы» of «Оформление»: it opens the plugin's own settings tab (owner 10.12 23:30: under them, not beside).
 * The button sits in its own small «.setting-item-control», so the theme draws it as every button of a row (rounding,
 * colour); that box takes no width when the row is measured (styles.css), so the description keeps its two lines.
 * Another theme picked, or the plugin off: our button goes away and Obsidian's gets its own text back.
 *
 * How: the «Оформление» tab (internal, checked before use; without it there is simply no button — the command in the
 * palette stays) is watched three ways, because Obsidian 1.15 draws it in its own settings window and does not always
 * call display() (stand 10.12 23:15): display() is wrapped, openTab is wrapped, and the tab's element is watched for
 * new rows. The row is found by its list: the one select element of the tab that has the option «Lucent Glass».
 */
import { around } from "monkey-around";
import { Part, asElement, asHTMLElement, type Where } from "../core/part";
import { t } from "../i18n";

export const THEME_NAME = "Lucent Glass";
export const PLUGIN_ID = "lucent-glass-studio";
const CLS = "lgs-theme-open";
/** On the control that holds our button: lets it wrap (instead of :has, which the catalog's CSS check warns about). */
const HOST = "lgs-theme-open-host";
/** Obsidian's own text of its button, kept on the button while we show ours. */
const KEPT = "data-lgs-text";

type Fn = (...a: unknown[]) => unknown;

interface SettingTabInner {
	id?: string;
	containerEl?: HTMLElement;
	display?: Fn;
}

interface SettingInner {
	settingTabs?: SettingTabInner[];
	openTabById?: (id: string) => unknown;
	openTab?: Fn;
}

/** Pure: is this list the list of themes, and is our theme picked in it? */
export function themeListState(values: readonly string[], value: string): "none" | "other" | "ours" {
	if (!values.includes(THEME_NAME)) return "none";
	return value === THEME_NAME ? "ours" : "other";
}

export class ThemeSettingsButton extends Part {
	readonly id = "theme-settings-button";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		// The settings object is one for the whole app: wrapped once, from the main window.
		if (doc !== (this.ctx.app.workspace.containerEl?.ownerDocument ?? activeDocument)) return;
		const setting = (this.ctx.app as unknown as { setting?: SettingInner }).setting;
		const tab = setting?.settingTabs?.find((x) => x.id === "appearance");
		if (!setting || !tab || typeof tab.display !== "function") return;

		const giveBack = (b: Element) => {
			const text = b.getAttribute(KEPT);
			if (text === null) return;
			b.removeAttribute(KEPT);
			b.textContent = text;
		};
		// Frames and timers asked for before the part stopped must not draw again (stand 10.12: a hidden settings window
		// runs them only at its next paint, after the plugin is off).
		let stopped = false;
		const place = () => {
			if (stopped) return;
			const root = tab.containerEl;
			if (!root || !root.isConnected) return;
			for (const sel of Array.from(root.querySelectorAll("select"))) {
				const s = sel;
				const state = themeListState(
					Array.from(s.options).map((o) => o.value),
					s.value,
				);
				if (state === "none") continue;
				const control = asHTMLElement(s.closest(".setting-item-control"));
				if (!control) return;
				const old = asElement(control.querySelector(`:scope > .${CLS}`));
				const theirs = asHTMLElement(
					control.querySelector(`:scope > button:not(.${CLS}):not(.clickable-icon)`),
				);
				if (state !== "ours") {
					old?.remove();
					control.removeClass(HOST);
					if (theirs) giveBack(theirs);
					return;
				}
				if (theirs && !theirs.hasAttribute(KEPT)) {
					theirs.setAttribute(KEPT, theirs.textContent ?? "");
					theirs.setText(t("theme.browse"));
				}
				if (old) return;
				control.addClass(HOST);
				const box = control.createDiv({ cls: ["setting-item-control", CLS] });
				const btn = box.createEl("button", { cls: "mod-cta", text: t("theme.openSettings") });
				btn.addEventListener("click", () => setting.openTabById?.(PLUGIN_ID));
				return;
			}
		};
		// The later looks: taken away with the part (Codex 15.12 повторно, п. 15).
		const soon = new Set<{ win: Window; raf: number; t: number }>();
		const later = () => {
			const win = tab.containerEl?.win ?? window;
			place();
			const e = { win, raf: 0, t: 0 };
			e.raf = win.requestAnimationFrame(place);
			e.t = win.setTimeout(() => {
				soon.delete(e);
				place();
			}, 120);
			soon.add(e);
		};
		const unpatch = around(tab as unknown as { [k: string]: Fn }, {
			display(next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					const r = next.apply(this, a);
					later();
					return r;
				};
			},
		});
		const unpatchOpen =
			typeof setting.openTab === "function"
				? around(setting as unknown as { [k: string]: Fn }, {
						openTab(next: Fn) {
							return function (this: unknown, ...a: unknown[]) {
								const r = next.apply(this, a);
								later();
								return r;
							};
						},
					})
				: () => {};
		// New rows in the tab (it is drawn in the settings window, sometimes without display()): one look per
		// batch. A timer, not a frame: a settings window that is not painting runs no frames (stand 10.12: after the theme
		// catalogue closed, the row came back without our button until the next paint).
		let observer: MutationObserver | null = null;
		let frame = 0;
		const tabEl = tab.containerEl;
		if (tabEl) {
			const win = (tabEl.win ?? window) as typeof window;
			const mo = new win.MutationObserver(() => {
				if (frame) return;
				frame = win.setTimeout(() => {
					frame = 0;
					place();
				});
			});
			mo.observe(tabEl, { childList: true, subtree: true });
			observer = mo;
		}
		// The tab may be open right now (the plugin turned on with the settings window open).
		later();
		undo(() => {
			stopped = true;
			for (const e of soon) {
				e.win.cancelAnimationFrame(e.raf);
				e.win.clearTimeout(e.t);
			}
			soon.clear();
			observer?.disconnect();
			if (frame && tabEl) (tabEl.win ?? window).clearTimeout(frame);
			unpatchOpen();
			unpatch();
			const root = tab.containerEl;
			if (!root) return;
			for (const b of Array.from(root.querySelectorAll(`.${CLS}`))) b.remove();
			for (const c of Array.from(root.querySelectorAll(`.${HOST}`))) c.removeClass(HOST);
			for (const b of Array.from(root.querySelectorAll(`[${KEPT}]`))) giveBack(b);
		});
	}
}
