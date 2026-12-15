/**
 * Part «Вибрация» (was the trial insert phone-haptics.js, 09.12 08:35 and 12:05). Phone and tablet (Android; iPhone and
 * iPad have no navigator.vibrate, Obsidian answers there itself).
 *
 * Owner 09.12 08:26–08:28: buttons and sliders answer with a tap of vibration, like Obsidian's own sliders; 12:00–12:03:
 * stronger, and the double tap must feel double. Obsidian turns navigator.vibrate(n) into Capacitor Haptics.impact:
 * n = 0 → Light, 1…100 → Medium, more → Heavy; its toggles and sliders call vibrate(100). The part uses the same way:
 *  • action buttons: one tap when the finger goes down (closed dropdowns and «Добавить свойство» too);
 *  • red ones (mod-warning, mod-destructive, «Включить» of safe mode, lg-301): a double tap, the second 160 ms later;
 *  • none for icons, ← and × of windows, list rows, menu items, tabs, the bar over the keyboard, the bottom menu, GistWise's button;
 *  • value sliders: a tap on each step, not more often than once in 35 ms. Any vibration more often than that (Obsidian's
 *    own included) is skipped, so there is no double or steady buzz.
 * If touch feedback is off in Android itself, the phone keeps silent on its own.
 *
 * The switches and the strength come from the settings screen (group «Вибрация», step 3, «Настройки.md» section 12);
 * the two gaps are service numbers and stay as they are.
 */
import { Part, asElement, type Where } from "../core/part";

export interface HapticsSettings {
	on: boolean;
	strength: "light" | "medium" | "strong";
	buttons: boolean;
	danger: boolean;
	sliders: boolean;
	minGap: number;
	dangerGap: number;
}

export const HAPTICS_DEFAULTS: HapticsSettings = { on: true, strength: "strong", buttons: true, danger: true, sliders: true, minGap: 35, dangerGap: 160 };

const NO =
	".clickable-icon,.modal-close-button,.modal-setting-back-button,.mobile-toolbar,.mobile-navbar,.menu,.suggestion-container,.workspace-tab-header,.vertical-tab-nav-item,.tree-item-self,.nav-file-title,.nav-folder-title,.gistwise-fab,.gistwise-panel.is-collapsed,.view-header,.titlebar";
const DANGER =
	"button.mod-warning,button.mod-destructive,.vertical-tab-content:has(>.setting-group.mod-list.mod-no-icon)>.setting-group:first-child .setting-item:first-child .setting-item-control>button";
const ACT = "button,select.dropdown,.dropdown,.metadata-add-button";

/** Pure: Obsidian's vibrate length for a strength (0 → Light, 100 → Medium, 200 → Heavy). */
export function strengthMs(s: HapticsSettings["strength"]): number {
	return s === "light" ? 0 : s === "strong" ? 200 : 100;
}

/** Pure: the part's settings from the plugin's values; anything missing or odd keeps the default. */
export function hapticsFrom(v: (id: string) => unknown, base: HapticsSettings = HAPTICS_DEFAULTS): HapticsSettings {
	const b = (id: string, d: boolean) => (typeof v(id) === "boolean" ? (v(id) as boolean) : d);
	const s = v("hapStrength");
	return {
		...base,
		on: b("hapOn", base.on),
		strength: s === "light" || s === "medium" || s === "strong" ? s : base.strength,
		buttons: b("hapButtons", base.buttons),
		danger: b("hapDanger", base.danger),
		sliders: b("hapSliders", base.sliders),
	};
}

/** Pure: what a tap on this element gives — "danger", "button" or nothing. */
export function tapKind(el: Element | null): "danger" | "button" | null {
	const a = el?.closest(ACT);
	if (!a || a.closest(NO) || (a as HTMLButtonElement).disabled) return null;
	return a.matches(DANGER) ? "danger" : "button";
}

export class Haptics extends Part {
	readonly id = "haptics";
	readonly where: Where = "mobile";
	cfg: HapticsSettings = { ...HAPTICS_DEFAULTS };

	/** The plugin's settings when there are any (read at every tap: a change works at once), else the defaults. */
	settings(): HapticsSettings {
		const v = this.ctx.value;
		if (!v) return this.cfg;
		return hapticsFrom(v, this.cfg);
	}

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const nav = win.navigator as Navigator & { vibrate?: (p: VibratePattern) => boolean };
		if (typeof nav.vibrate !== "function") return; // iPhone, iPad, computer
		const B = doc.body;
		const mobile = () => B.classList.contains("is-phone") || B.classList.contains("is-tablet");
		const c = () => this.settings();
		let last = 0;

		// One filter of frequency for every vibration of this window, Obsidian's own included.
		undo(
			this.ctx.hooks.onVibrate(10, () => {
				if (!mobile()) return;
				const t = win.performance.now();
				if (t - last < c().minGap) return false;
				last = t;
			}),
		);
		const tick = () => {
			if (c().on) nav.vibrate?.(strengthMs(c().strength));
		};
		const timers: number[] = [];

		this.listen(doc, undo, "pointerdown", (e) => {
			if (!mobile() || !c().on || e.isPrimary === false) return;
			const k = tapKind(asElement(e.target));
			if (k === "danger") {
				if (!c().danger) return;
				tick();
				timers.push(
					win.setTimeout(() => {
						last = 0;
						tick();
					}, c().dangerGap),
				);
			} else if (k === "button" && c().buttons) tick();
		});
		const prev = new WeakMap();
		// A value set by code (lg-value of the part «Ползунки») is taken into the history without a tick, so a finger that
		// goes back to the old number ticks (Codex 0.9.2, круг 8, п. 71). Taken a moment later, and only when no input of
		// the same slider came meanwhile: the grip's write sends lg-value and then input, and that step ticks.
		const code = new Map<HTMLInputElement, string>();
		const onCode = (e: Event) => {
			const el = asElement(e.target) as HTMLInputElement | null;
			if (el?.type !== "range") return;
			code.set(el, el.value);
			queueMicrotask(() => {
				const v = code.get(el);
				if (v === undefined) return;
				code.delete(el);
				prev.set(el, v);
			});
		};
		doc.addEventListener("lg-value", onCode, { capture: true });
		undo(() => doc.removeEventListener("lg-value", onCode, { capture: true }));
		this.listen(doc, undo, "input", (e) => {
			const el = asElement(e.target) as HTMLInputElement | null;
			if (el) code.delete(el);
			if (!mobile() || !c().on || !c().sliders || el?.type !== "range") return;
			if (prev.get(el) === el.value) return;
			prev.set(el, el.value);
			tick();
		});
		undo(() => {
			for (const t of timers) win.clearTimeout(t);
		});
	}
}
