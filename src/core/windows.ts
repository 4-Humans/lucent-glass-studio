/**
 * Every window Lucent Glass Studio paints (9.3 п. 6): the main one, pop-out windows (window-open / window-close,
 * plus those already open when the session starts) and the separate settings window of Obsidian 1.15 on a computer
 * (`.is-popout-modal`, not a workspace window: found through app.setting, an internal object, checked before use).
 */
import { mainDoc } from "./mode";
import { around } from "monkey-around";
import type { App, Component } from "obsidian";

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

	/** The settings window opens as its own window on a computer; each opening is a new one. */
	private watchSettingsWindow(): void {
		const setting = (this.app as unknown as { setting?: SettingLike }).setting;
		if (!setting || typeof setting.onOpen !== "function" || typeof setting.onClose !== "function") return;
		let current: Document | null = null;
		/* Open between onOpen and onClose, and only while the session lives: the looks again on the next frame and after
		   120 ms must not take a window that was closed meanwhile (Codex 14.12, п. 7). */
		let open = false;
		let alive = true;
		this.owner.register(() => (alive = false));
		const add = (doc: Document) => this.add(doc);
		const remove = (doc: Document) => this.remove(doc);
		const pick = () => {
			if (!alive || !open) return;
			const doc = setting.modalEl?.ownerDocument;
			const win = doc?.defaultView;
			if (doc && doc !== mainDoc() && win && !win.closed) {
				current = doc;
				add(doc);
			}
		};
		const unpatch = around(setting as Required<SettingLike>, {
			onOpen(next) {
				return function (this: unknown, ...a: unknown[]) {
					const r = next.apply(this, a);
					open = true;
					pick();
					// The window may get its document a moment later: look again on the next frames.
					window.requestAnimationFrame(pick);
					window.setTimeout(pick, 120);
					return r;
				};
			},
			onClose(next) {
				return function (this: unknown, ...a: unknown[]) {
					open = false;
					if (current) remove(current);
					current = null;
					return next.apply(this, a);
				};
			},
		});
		this.owner.register(unpatch);
		// Already open when the session starts (the theme is often switched on from this very window): take it now.
		if (setting.modalEl?.isConnected) {
			open = true;
			pick();
		}
	}
}
