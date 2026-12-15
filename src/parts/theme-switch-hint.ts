/**
 * Part «Подсказка в „Сменить тему…“» (was the trial insert phone-theme-switch-hint.js, 09.12 13:00). Phone and tablet.
 *
 * Owner 09.12 12:58–12:59: the field of Obsidian's «Сменить тему…» (command theme:switch) has no hint; it gets
 * «Введите название темы…» (en «Type a theme name…»), and the sheet is as tall as its list. The part wraps the command:
 * after Obsidian's own call it finds the opened chooser (.prompt), gives it the class lg-theme-switch (the theme's
 * lg-309з makes the sheet as tall as the list and the field on top) and writes the hint. The command works as it was.
 *
 * Differences from the insert: the insert checked phone or tablet once, when installed; the part checks the window the
 * chooser opens in, at each call (the PC stand switches the tablet on and off). The hint text comes from the plugin's
 * texts by Obsidian's language.
 */
import { around } from "monkey-around";
import { Part, asElement, type Where } from "../core/part";
import { t } from "../i18n";

const CMD = "theme:switch";

type Fn = (...a: unknown[]) => unknown;

interface Command {
	callback?: (...a: unknown[]) => unknown;
	checkCallback?: (checking: boolean) => unknown;
}

export class ThemeSwitchHint extends Part {
	readonly id = "theme-switch-hint";
	readonly where: Where = "mobile";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		// The command is one for the whole app: wrapped once, from the main window.
		if (doc !== (this.ctx.app.workspace.containerEl?.ownerDocument ?? activeDocument)) return;
		const commands = (this.ctx.app as unknown as { commands?: { commands?: { [id: string]: Command } } }).commands?.commands;
		const cmd = commands?.[CMD];
		if (!cmd) return;
		const key = cmd.callback ? "callback" : cmd.checkCallback ? "checkCallback" : null;
		if (!key) return;

		// The later marks of a call made just before the part went do nothing (DeepSeek 15.12, п. 11).
		let live = true;
		// The frame and the timer of each later look, and the fields this part gave its hint: all taken away with the part
		// (Codex 15.12 повторно, п. 15; DeepSeek 15.12 повторно, п. 12).
		const soon = new Set<{ win: Window; raf: number; t: number }>();
		const hinted = new Set<Element>();
		const tag = () => {
			if (!live) return;
			const d = activeDocument;
			const B = d.body;
			if (!B.classList.contains("is-phone") && !B.classList.contains("is-tablet")) return;
			const pr = Array.from(d.querySelectorAll(".modal-container .prompt")).pop();
			if (!pr || pr.classList.contains("lg-theme-switch")) return;
			pr.classList.add("lg-theme-switch");
			const i = asElement(pr.querySelector("input.prompt-input"));
			if (i && !i.getAttribute("placeholder")) {
				i.setAttribute("placeholder", t("theme.switch.hint"));
				// Fields of choosers already closed are let go (Codex 0.9.1, п. 14).
				for (const old of hinted) if (!old.isConnected) hinted.delete(old);
				hinted.add(i);
			}
		};
		const unpatch = around(cmd as unknown as { [k: string]: Fn }, {
			[key](next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					const r = next.apply(this, a);
					if (key === "checkCallback" && a[0] === true) return r;
					// The chooser appears in this call or right after: mark now, on the next frame and once more.
					const win = activeWindow;
					tag();
					const e = { win, raf: 0, t: 0 };
					e.raf = win.requestAnimationFrame(tag);
					e.t = win.setTimeout(() => {
						soon.delete(e);
						tag();
					}, 120);
					soon.add(e);
					return r;
				};
			},
		});
		undo(() => {
			live = false;
			for (const e of soon) {
				e.win.cancelAnimationFrame(e.raf);
				e.win.clearTimeout(e.t);
			}
			soon.clear();
			for (const i of hinted) if (i.getAttribute("placeholder") === t("theme.switch.hint")) i.removeAttribute("placeholder");
			hinted.clear();
			unpatch();
			for (const d of new Set([doc, activeDocument]))
				for (const p of Array.from(d.querySelectorAll(".prompt.lg-theme-switch"))) p.classList.remove("lg-theme-switch");
		});
	}
}
