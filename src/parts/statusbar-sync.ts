/**
 * Part «Значки строки состояния телефона» (was the trial insert phone-statusbar-sync.js, 09.12 09:30; owner 09:22
 * «строка состояния должна быть видна всегда»). Phone and tablet.
 *
 * Obsidian colours the Android status bar's icons (time, network, battery) by app.updateMobileFrameTheme(dark), and
 * calls it only when its own «Основная тема» setting changes. A Lucent Glass view switches by body classes
 * (theme-dark / theme-light), so Obsidian did not know: in a light view the icons stayed white on a light background.
 * Here: at each change of theme-dark / theme-light on body (by any means), the same call of Obsidian.
 */
import { Part, isMobileBody, type Where } from "../core/part";

export class StatusbarSync extends Part {
	readonly id = "statusbar-sync";
	readonly where: Where = "mobile";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		const app = this.ctx.app as unknown as { updateMobileFrameTheme?: (dark: boolean) => void };
		if (!win || typeof app.updateMobileFrameTheme !== "function") return; // not a phone or tablet
		const B = doc.body;
		let last: boolean | null = null;
		const sync = () => {
			if (!isMobileBody(B)) return; // the computer: Obsidian's call does nothing there
			const dark = B.classList.contains("theme-dark");
			if (dark === last) return;
			last = dark;
			try {
				app.updateMobileFrameTheme?.(dark);
			} catch (e) {
				console.error("Lucent Glass Studio: part statusbar-sync", e);
			}
		};
		const mo = new win.MutationObserver(sync);
		mo.observe(B, { attributes: true, attributeFilter: ["class"] });
		sync();
		undo(() => mo.disconnect());
	}
}
