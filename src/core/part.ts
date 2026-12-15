/**
 * A part of the plugin (9.3 п. 5): one former trial insert of the theme. Each part is a child Component of the
 * theme session, so leaving the theme or turning the plugin off takes it away whole. Per-window work goes through
 * `onDoc`: everything it sets up registers a way to undo it, and that runs when the window closes or the part goes.
 * A part that fails while starting is taken off alone; the others keep working.
 */
import { Component, type App } from "obsidian";
import type { Hooks } from "./hooks";
import type { SharedObserver } from "./observer";
import type { Value } from "./registry";

/** Where a part runs. Phone and tablet are one: "a tablet is the same phone, the screen is just bigger". */
export type Where = "all" | "desktop" | "mobile";

export interface PartContext {
	hooks: Hooks;
	observer: SharedObserver;
	/** For parts that read Obsidian itself (the graph's own defaults, the open settings tab). */
	app: App;
	/**
	 * The theme's ready accent colour, kept by the plugin (setting «accent», synced with the vault): the colour popup
	 * puts the class on at once and tells the plugin, so the choice lives through a restart (owner 13.12 06:51).
	 */
	accent?: { set(preset: string): void };
	/** The plugin's current value of a setting (the part «Вибрация» reads its switches here, step 3). */
	value?: (id: string) => Value;
	/** The document of the previous opening of Obsidian's settings, while its window is open (windows.ts; круг 2, Б6). */
	settingsBefore?: () => Document | null;
}

export const EASE_IN_MOTION = "cubic-bezier(.33,1,.68,1)"; // opening: fast start, soft stop
export const EASE_OUT_MOTION = "cubic-bezier(.42,0,1,1)"; // closing: speeds up as it leaves (ease-in)

/** An element of any window (`instanceof` alone fails across windows before Obsidian 1.16). */
export function asElement(n: unknown): Element | null {
	return n !== null && typeof n === "object" && (n as Node).nodeType === 1 ? (n as Element) : null;
}

/** An HTML element of any window (has inline style). */
/**
 * A new element of that window's document, not yet placed: Obsidian's createEl of the window the document belongs to
 * (each window has its own; the settings window is a separate one). Instead of doc.createElement (catalog rule
 * prefer-create-el).
 */
export function elIn<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, o?: DomElementInfo | string): HTMLElementTagNameMap[K] {
	const w = doc.defaultView as unknown as { createEl?: typeof createEl } | null;
	return (w?.createEl ?? createEl)(tag, o);
}

export function asHTMLElement(n: unknown): HTMLElement | null {
	const el = asElement(n);
	return el && (el as HTMLElement).style !== undefined && typeof (el as HTMLElement).setCssProps === "function" ? (el as HTMLElement) : null;
}

/** A keyframe value as text (transform, height, opacity); anything else is "". */
export function str(v: unknown): string {
	return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

/** Phone or tablet, as Obsidian marks the window right now (the PC stand switches this on and off). */
export function isMobileBody(body: HTMLElement): boolean {
	return body.classList.contains("is-mobile");
}

/** «Меньше движения» of the plugin or of the system: moves happen at once. */
export function lessMotion(doc: Document): boolean {
	if (doc.body.classList.contains("lg-less-motion")) return true;
	return doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false;
}

/** A time variable of the theme in ms ("350ms" or "0.35s"); the fallback when the theme has none. */
export function themeMs(doc: Document, name: string, fallback: number): number {
	const win = doc.defaultView;
	if (!win) return fallback;
	const raw = win.getComputedStyle(doc.body).getPropertyValue(name).trim();
	return parseMs(raw, fallback);
}

/** Pure: "350ms" → 350, "0.35s" → 350, "350" → 350, anything else → fallback. */
export function parseMs(raw: string, fallback: number): number {
	const x = parseFloat(raw);
	if (!Number.isFinite(x)) return fallback;
	return /[^m]s$/.test(raw) ? x * 1000 : x;
}

/** The theme's opening and closing times (--lg-fold-in / --lg-fold-out, 350 / 250 by the motion table). */
export function foldTimes(doc: Document): { in: number; out: number } {
	return { in: themeMs(doc, "--lg-fold-in", 350), out: themeMs(doc, "--lg-fold-out", 250) };
}

export abstract class Part extends Component {
	abstract readonly id: string;
	abstract readonly where: Where;
	private docs = new Map<Document, Array<() => void>>();
	/** Timers and frames of each window's work, taken away with the window or the part (Codex and DeepSeek 15.12, п. 12). */
	private sched = new Map<Document, { win: Window; t: Set<number>; f: Set<number> }>();

	constructor(protected ctx: PartContext) {
		super();
	}

	/** Called for every window of the session (the main one, pop-outs, the settings window). */
	attach(doc: Document): void {
		if (this.docs.has(doc)) return;
		const undo: Array<() => void> = [];
		this.docs.set(doc, undo);
		try {
			this.onDoc(doc, (fn) => undo.push(fn));
		} catch (e) {
			console.error(`Lucent Glass Studio: part ${this.id}`, e);
			this.detach(doc);
		}
	}

	detach(doc: Document): void {
		const undo = this.docs.get(doc);
		if (!undo) return;
		this.docs.delete(doc);
		for (const fn of undo.reverse()) {
			try {
				fn();
			} catch (e) {
				console.error(`Lucent Glass Studio: part ${this.id}`, e);
			}
		}
		const s = this.sched.get(doc);
		this.sched.delete(doc);
		if (s) {
			for (const id of s.t) s.win.clearTimeout(id);
			for (const id of s.f) s.win.cancelAnimationFrame(id);
		}
	}

	private schedOf(win: Window): { win: Window; t: Set<number>; f: Set<number> } | null {
		const doc = win.document;
		if (!this.docs.has(doc)) return null;
		let s = this.sched.get(doc);
		if (!s) this.sched.set(doc, (s = { win, t: new Set(), f: new Set() }));
		return s;
	}

	/** A timer of the work in this window: never runs after the part left the window (0 when it already has). */
	protected later(win: Window, fn: () => void, ms: number): number {
		const s = this.schedOf(win);
		if (!s) return 0;
		const id = win.setTimeout(() => {
			s.t.delete(id);
			if (this.sched.get(win.document) === s) fn();
		}, ms);
		s.t.add(id);
		return id;
	}

	/** A timer of later() called off before it ran: it leaves the part's list too (Codex 0.9.1, п. 14). */
	protected cancelLater(win: Window, id: number | undefined): void {
		if (!id) return;
		win.clearTimeout(id);
		this.sched.get(win.document)?.t.delete(id);
	}

	/** The next frame of this window, for the work in it: never runs after the part left the window (0 when it already has). */
	protected frame(win: Window, fn: (time: number) => void): number {
		const s = this.schedOf(win);
		if (!s) return 0;
		const id = win.requestAnimationFrame((time) => {
			s.f.delete(id);
			if (this.sched.get(win.document) === s) fn(time);
		});
		s.f.add(id);
		return id;
	}

	onunload(): void {
		for (const d of [...this.docs.keys()]) this.detach(d);
	}

	/** Set the part up in one window; `undo` takes each piece away again. */
	protected abstract onDoc(doc: Document, undo: (fn: () => void) => void): void;

	/**
	 * A workspace event for one window's work. Obsidian calls the listeners of an event from a copy of the list, so a
	 * listener taken off during the same event (the theme switched off by css-change) is still called once: `live`
	 * keeps it from putting back what was just taken away (09.12: a second sample of the glass floor per theme switch).
	 */
	protected onWorkspace(undo: (fn: () => void) => void, name: "css-change" | "layout-change" | "resize", fn: () => void): void {
		let live = true;
		const ws = this.ctx.app.workspace;
		const h = () => {
			if (live) fn();
		};
		const ref = name === "css-change" ? ws.on("css-change", h) : name === "resize" ? ws.on("resize", h) : ws.on("layout-change", h);
		undo(() => {
			live = false;
			ws.offref(ref);
		});
	}

	/** A listener on a window's document that comes off with the window or the part. */
	protected listen<K extends keyof DocumentEventMap>(
		doc: Document,
		undo: (fn: () => void) => void,
		type: K,
		fn: (e: DocumentEventMap[K]) => void,
		opts: AddEventListenerOptions = { capture: true },
	): void {
		doc.addEventListener(type, fn, opts);
		undo(() => doc.removeEventListener(type, fn, opts));
	}
}
