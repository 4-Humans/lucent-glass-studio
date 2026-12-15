/**
 * One session of the theme (9.3 п. 4): exists only while Lucent Glass is the active theme and its contract fits.
 * Everything the plugin puts into Obsidian hangs on this Component, so taking the theme away (or a major
 * mismatch, or unloading the plugin) takes it all away in one go: classes, the style element, hooks, observers.
 * The parts (former trial inserts) are child Components of the session. Every part starts on every device and
 * checks the window itself (is-mobile, is-phone, is-tablet), as the inserts did: the PC stand switches the phone
 * mode by marking the window, so Platform alone would not tell.
 */
import { Component } from "obsidian";
import { Hooks } from "./hooks";
import { SharedObserver } from "./observer";
import { PARTS } from "../parts";
import type { Part } from "./part";
import { Windows } from "./windows";
import { Writer } from "./writer";
import { currentSide, mainDoc } from "./mode";
import type { Side } from "./views";
import type { Value } from "./registry";
import type { Paint } from "./writer";
import type { App } from "obsidian";

export interface SessionHost {
	app: App;
	/** What to paint for a side. */
	paintFor(side: Side): Paint;
	/** Obsidian switched light/dark (by us or by the person in «Оформление»). */
	onSideChange(side: Side): void;
	/** Keep the ready accent colour the colour popup chose ("a" = the theme's blue, "obsidian" = Obsidian's violet). */
	setAccentPreset(preset: string): void;
	/** The current value of a setting, for parts that follow the plugin's settings. */
	value(id: string): Value;
}

export class ThemeSession extends Component {
	readonly hooks = new Hooks();
	readonly observer = new SharedObserver();
	private parts: Part[] = [];
	private writer = new Writer();
	private windows: Windows;
	private side: Side = currentSide();
	private modeObserver: MutationObserver | null = null;

	constructor(private host: SessionHost, public minor: number) {
		super();
		this.windows = new Windows(host.app, this);
	}

	onload(): void {
		this.side = currentSide();
		this.writer.paintNow(this.host.paintFor(this.side));
		for (const P of PARTS) {
			const part = new P({ hooks: this.hooks, observer: this.observer, app: this.host.app, accent: { set: (p) => this.host.setAccentPreset(p) }, value: (id) => this.host.value(id), settingsBefore: () => this.windows.settingsBefore });
			try {
				this.addChild(part);
				this.parts.push(part);
			} catch (e) {
				// A part that fails to start is taken off alone; the others keep working (9.3 п. 5).
				console.error(`Lucent Glass Studio: part ${part.id}`, e);
				this.removeChild(part);
			}
		}
		this.windows.listen({
			add: (doc) => {
				this.writer.attach(doc);
				if (doc.defaultView) this.hooks.addWindow(doc.defaultView);
				for (const p of this.parts) p.attach(doc);
			},
			remove: (doc) => {
				for (const p of this.parts) p.detach(doc);
				this.observer.removeDoc(doc);
				this.writer.detach(doc, true);
				if (doc.defaultView) this.hooks.removeWindow(doc.defaultView);
			},
		});
		this.windows.start();
		// One observer on the main <body>: Obsidian puts theme-dark / theme-light on every window at once.
		this.modeObserver = new MutationObserver(() => {
			const s = currentSide();
			if (s === this.side) return;
			this.side = s;
			this.writer.paintNow(this.host.paintFor(s));
			this.host.onSideChange(s);
		});
		this.modeObserver.observe(mainDoc().body, { attributes: true, attributeFilter: ["class"] });
	}

	onunload(): void {
		this.modeObserver?.disconnect();
		this.modeObserver = null;
		// Parts are children: Obsidian has unloaded them already; each took its windows' pieces away.
		this.parts = [];
		this.observer.clear();
		this.hooks.clear();
		this.writer.clear();
		this.windows.stop();
	}

	get currentSide(): Side {
		return this.side;
	}

	/** Settings changed: paint on the next frame (many changes in one frame paint once). */
	repaint(): void {
		this.writer.request(this.host.paintFor(this.side));
	}

	repaintNow(): void {
		this.writer.paintNow(this.host.paintFor(this.side));
	}

	setLive(name: string, value: string, cls?: string): void {
		this.writer.setLive(name, value, cls);
	}

	readTheme(names: readonly string[]): Record<string, string> {
		return this.writer.readTheme(mainDoc(), names);
	}
}
