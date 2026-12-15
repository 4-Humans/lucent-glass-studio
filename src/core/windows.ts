/**
 * Every window Lucent Glass Studio paints (9.3 п. 6): the main one, pop-out windows (window-open / window-close,
 * plus those already open when the session starts) and the separate settings window of Obsidian 1.15 on a computer
 * (`.is-popout-modal`, not a workspace window: found through app.setting, an internal object, checked before use).
 */
import { mainDoc } from "./mode";
import { around } from "monkey-around";
import type { App, Component } from "obsidian";

/** How long and how often the settings window is looked for after it opens (круг 2, Б6; the same 2 s as CLAIM_MS). */
const LOOK_MS = 2000;
const LOOK_EVERY = 100;

export interface WindowListener {
	add(doc: Document): void;
	remove(doc: Document): void;
}

interface SettingLike {
	onOpen?: (...a: unknown[]) => unknown;
	onClose?: (...a: unknown[]) => unknown;
	modalEl?: HTMLElement;
}

export class Windows {
	private docs = new Set<Document>();
	private listeners: WindowListener[] = [];

	constructor(private app: App, private owner: Component) {}

	get all(): Document[] {
		return [...this.docs];
	}

	listen(l: WindowListener): void {
		this.listeners.push(l);
		for (const d of this.docs) l.add(d);
	}

	start(): void {
		this.add(mainDoc());
		// Pop-outs that were open before this session started.
		this.app.workspace.iterateAllLeaves((leaf) => {
			const doc = leaf.view.containerEl.doc;
				if (doc && doc !== mainDoc()) this.add(doc);
		});
		this.owner.registerEvent(this.app.workspace.on("window-open", (w) => this.add(w.doc)));
		this.owner.registerEvent(this.app.workspace.on("window-close", (w) => this.remove(w.doc)));
		this.watchSettingsWindow();
	}

	stop(): void {
		for (const d of [...this.docs]) this.remove(d);
	}

	private add(doc: Document): void {
		if (this.docs.has(doc)) return;
		this.docs.add(doc);
		for (const l of this.listeners) l.add(doc);
	}

	private remove(doc: Document): void {
		if (!this.docs.delete(doc)) return;
		for (const l of this.listeners) l.remove(doc);
	}

	/**
	 * The document of the previous opening of the settings (круг 2, Б6): set at each onOpen and onClose, gone once its window
	 * is closed. Obsidian may still use it right after a new opening; it is no answer then (settings-window-clear, settle).
	 */
	get settingsBefore(): Document | null {
		const d = this.before;
		if (d && (!d.defaultView || d.defaultView.closed)) this.before = null;
		return this.before;
	}

	private before: Document | null = null;

	/** The settings window opens as its own window on a computer; each opening is a new one. */
	private watchSettingsWindow(): void {
		const setting = (this.app as unknown as { setting?: SettingLike }).setting;
		if (!setting || typeof setting.onOpen !== "function" || typeof setting.onClose !== "function") return;
		let current: Document | null = null;
		/* Open between onOpen and onClose, and only while the session lives: a look after the close must not take a window
		   that was closed meanwhile (Codex 14.12, п. 7). */
		let open = false;
		let alive = true;
		let timer = 0;
		const stopLooking = () => {
			if (timer) window.clearTimeout(timer);
			timer = 0;
		};
		this.owner.register(() => {
			alive = false;
			stopLooking();
			this.before = null;
		});
		const add = (doc: Document) => this.add(doc);
		const remove = (doc: Document) => this.remove(doc);
		/* The sheet's window, once it is a settings window of its own (the class is there: before it, the parts would pass the
		   document by for good) and not the window of the previous opening (told by the document itself: the new window has
		   the class too). A new one lets the one before go (круг 2, Б6). */
		const pick = (): boolean => {
			if (!alive || !open) return true;
			const doc = setting.modalEl?.ownerDocument;
			const win = doc?.defaultView;
			if (!doc || doc === mainDoc() || !win || win.closed || doc === this.settingsBefore) return false;
			if (!doc.body?.classList.contains("is-popout-modal")) return false;
			if (current && current !== doc) remove(current);
			current = doc;
			add(doc);
			return true;
		};
		/* Looked for at once and every 100 ms for 2 s (the window may get its sheet or its class later: stand, Codex and
		   DeepSeek, круг 2, Б6); the looking stops once found, at onClose and when the session goes. */
		const look = () => {
			stopLooking();
			let tries = LOOK_MS / LOOK_EVERY;
			const step = () => {
				timer = 0;
				if (pick() || tries-- <= 0) return;
				timer = window.setTimeout(step, LOOK_EVERY);
			};
			step();
		};
		const setBefore = (d: Document) => {
			this.before = d;
		};
		const unpatch = around(setting as Required<SettingLike>, {
			onOpen(next) {
				return function (this: unknown, ...a: unknown[]) {
					if (current) setBefore(current);
					const r = next.apply(this, a);
					open = true;
					look();
					return r;
				};
			},
			onClose(next) {
				return function (this: unknown, ...a: unknown[]) {
					open = false;
					stopLooking();
					if (current) {
						setBefore(current);
						remove(current);
					}
					current = null;
					return next.apply(this, a);
				};
			},
		});
		this.owner.register(unpatch);
		// Already open when the session starts (the theme is often switched on from this very window): looked for now. Also a
		// settings window whose sheet Obsidian already took out (a close called off, then the plugin turned off and on): its
		// document is still the sheet's, and the window is still there (plan v4, 1.5; v5, 1.C).
		const d = setting.modalEl?.ownerDocument;
		const left = !!d && d !== mainDoc() && !!d.defaultView && !d.defaultView.closed && !!d.body?.classList.contains("is-popout-modal");
		if (setting.modalEl?.isConnected || left) {
			open = true;
			look();
		}
	}
}
