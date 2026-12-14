/**
 * Light or dark mode of Obsidian (Р3, variant A): choosing a look of the other side switches Obsidian's own mode,
 * and «Настройки → Оформление» shows it in Obsidian's own list. We never replace that list.
 * app.changeTheme and vault.getConfig('theme') are internal: checked before use, with a plain fallback.
 */
import type { App } from "obsidian";
import type { Side } from "./views";

interface InternalApp {
	changeTheme?: (mode: string) => void;
	vault: { getConfig?: (key: string) => unknown; saveConfig?: () => Promise<void> };
}

/** The main window's document: the main window is meant, not the focused pop-out. */
export function mainDoc(): Document {
	return window.document;
}

const MODE: Record<Side, string> = { dark: "obsidian", light: "moonstone" };

export function currentSide(doc: Document = mainDoc()): Side {
	return doc.body.classList.contains("theme-dark") ? "dark" : "light";
}

export type SwitchResult = "same" | "ok" | "fromSystem" | "failed";

export function switchMode(app: App, side: Side): SwitchResult {
	if (currentSide() === side) return "same";
	const a = app as unknown as InternalApp;
	if (typeof a.changeTheme !== "function") return "failed";
	let before: unknown;
	try {
		before = a.vault.getConfig?.("theme");
		a.changeTheme(MODE[side]);
		/* Obsidian writes appearance.json about 1.1 s later and re-reads it when the file changes: a re-read of the
		   previous write that comes after a newer change put the older mode back (stand 14.12, two changes 1.5–3 s apart).
		   Written now, the file always holds the mode just set; the late write of Obsidian puts the same. */
		if (typeof a.vault.saveConfig === "function") {
			a.vault.saveConfig().catch((e) => console.error("Lucent Glass Studio: saveConfig", e));
		}
	} catch (e) {
		console.error("Lucent Glass Studio: changeTheme", e);
		return "failed";
	}
	return before === "system" ? "fromSystem" : "ok";
}

/**
 * Obsidian does not like two changes of mode close together: it keeps the setting for about 1.5–1.6 s and then
 * may put the earlier value back (seen on the PC stand 09.12: light → dark → light again → our fix → dark, a visible
 * blink). So changes are spaced: the first goes at once; a request that comes sooner than QUIET after the last change
 * waits until the quiet time is over and then goes with the side the person asked for LAST. After each change the
 * keeper checks that Obsidian stayed there and, if not, sets it once more; if it still is wrong, onFail says so.
 */
const QUIET = 1700;
const CHECKS = [1800, 3600];
const LAST_CHECK = 4200;

export class ModeKeeper {
	private want: Side | null = null;
	private timers: number[] = [];
	private last = 0;
	/** Watches the mode while a change settles: Obsidian's late re-read of appearance.json is answered at once. */
	private mo: MutationObserver | null = null;

	constructor(private app: App, private onFail: (side: Side) => void) {}

	set(side: Side): SwitchResult {
		this.stop();
		this.want = side;
		const wait = this.last + QUIET - Date.now();
		if (wait > 0) {
			// Already there: nothing to wait for, and a change made by hand meanwhile is not undone (Codex 0.4.0, п. 7).
			if (currentSide() === side) {
				this.want = null;
				return "same";
			}
			// Too soon after the last change: go when the quiet time is over, with the newest wish.
			this.later(wait, () => this.apply());
			return "ok";
		}
		return this.apply();
	}

	stop(): void {
		for (const t of this.timers) window.clearTimeout(t);
		this.timers = [];
		this.mo?.disconnect();
		this.mo = null;
	}

	private apply(): SwitchResult {
		const side = this.want;
		if (!side) return "same";
		const r = this.change(side);
		if (r === "failed") {
			this.want = null;
			return r;
		}
		// Already in that mode: nothing was changed, so nothing is watched; a change the person makes by hand stays (Codex 0.4.0, п. 9).
		if (r === "same") {
			this.stop();
			this.want = null;
			return r;
		}
		for (const ms of CHECKS) {
			this.later(ms, () => {
				if (this.want && currentSide() !== this.want) this.change(this.want);
			});
		}
		/* Step 6 (stand 14.12): Obsidian re-reads appearance.json about 1.5 s after a change and may take the previous mode
		   from it for 0.3–0.9 s, until the check above. Seen here at once, it is set back on the same frame; twice at most,
		   the checks above do the rest. */
		let back = 2;
		// Only a step back after the mode was reached counts: before that the class is still on its way.
		let reached = currentSide() === side;
		this.mo?.disconnect();
		this.mo = new MutationObserver(() => {
			if (!this.want) return;
			if (currentSide() === this.want) {
				reached = true;
				return;
			}
			if (!reached || back <= 0) return;
			back--;
			reached = false;
			this.change(this.want);
		});
		this.mo.observe(mainDoc().body, { attributes: true, attributeFilter: ["class"] });
		this.later(LAST_CHECK, () => {
			this.mo?.disconnect();
			this.mo = null;
			const lost = this.want;
			this.want = null;
			if (lost && currentSide() !== lost) this.onFail(lost);
		});
		return r;
	}

	private change(side: Side): SwitchResult {
		const r = switchMode(this.app, side);
		if (r === "ok" || r === "fromSystem") this.last = Date.now();
		return r;
	}

	private later(ms: number, fn: () => void): void {
		this.timers.push(window.setTimeout(fn, ms));
	}
}
