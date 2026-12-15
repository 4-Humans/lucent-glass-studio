/**
 * Part «Сквозное окно настроек» (step 3; owner 13.12 01:42: «конец плитки — это конец окна», между плитками —
 * прозрачно, видно то, что за окном). Computer only.
 *
 * In Obsidian 1.15 the settings are their own window, and Windows fills it with a solid colour (#101012 on the stand);
 * a theme cannot take that colour away. The part makes the window's own fill see-through (Electron
 * setBackgroundMaterial("none") + setBackgroundColor("#00000000"), stand 13.12: the gap shows the window behind, sharp, no blur; the window still moves,
 * resizes and maximises) and puts the class lg-pop-clear on the window's body, so the theme drops its background
 * picture there: the window ends at the edges of its sheets. The fill goes back when the window closes or the plugin
 * goes. No Electron (phone, tablet, a web build): nothing happens, the theme keeps its background under the sheets.
 *
 * Owner 13.12 03:18 (card «Без рамки, своя тень»): Windows' frame of that window (grey 1 px line across the gap, its own
 * 8 px corners, its shadow) cannot be hidden in part, so the window opens without it (see onMain) and the theme draws the
 * shadow under the sheets and the opening and closing move. Minimising and maximising go without Windows' animation.
 *
 * How the window is found (0.9.1, plan v4/v5, owner 15.12 «чужое окно никогда не должно стать прозрачным»): only through
 * the window's own page — doc.defaultView.require('@electron/remote').getCurrentWindow() (stand 15.12, С1а: it gives that
 * very window). No other window is ever looked at or changed. A window the part's window.open made frameless is Obsidian's
 * own only when Obsidian takes it as its settings or notes window; one that Obsidian did not take gets its fill back.
 *
 * What the part keeps on the window's <html> (plan v4, case 1): the window's own fill (data-lgs-fill), the run that has
 * the window now (data-lgs-owner) and the number of the close asked for last (data-lgs-closing). They outlive a run of the
 * plugin, so the plugin turned off and on quickly gives the window its own fill back, once, and never a later run's.
 *
 * Owner 13.12 17:49–17:54: every window Obsidian opens besides the main one (a note, a canvas, a graph «в новом окне»)
 * is the same: no Windows frame, no fill, the edge of the tile is the edge of the window; dragged by the free part of
 * its tab strip, a double press maximises, snapping to the edges, the theme's closing move. The main window keeps its
 * frame and the theme's background («на ней будет заливка»).
 */
import { Platform } from "obsidian";
import { around } from "monkey-around";
import { Part, foldTimes, lessMotion, type Where } from "../core/part";
import { mainDoc } from "../core/mode";
import { readMarker } from "../core/contract";

export const CLEAR_CLASS = "lg-pop-clear";
/** On the window's body while it plays its closing move. */
export const LEAVING_CLASS = "lg-pop-leaving";
/** Asked of Electron when Obsidian opens the settings window: no Windows frame (owner 13.12 03:18, card «Без рамки, своя тень»). */
export const FRAMELESS = "transparent=yes";
const SEE_THROUGH = "#00000000";
/** How long after a close was asked for a window still open means the close did not happen (plan v4, 1.4). */
export const CLOSE_CHECK_MS = 1500;
/** How long a window our window.open made see-through waits to be taken by Obsidian before its fill goes back (plan v5, 3.B). */
export const CLAIM_MS = 2000;

type Fn = (...a: unknown[]) => unknown;

interface SettingInner {
	open?: Fn;
	close?: Fn;
	modalEl?: HTMLElement;
}

/**
 * Pure: the features string of window.open with our wish: no Windows frame (transparent=yes) and a see-through first fill.
 * Every background= and backgroundColor= becomes #00000000, any transparent= becomes yes, case aside, repeats too (stand
 * 15.12, С3: with background=#00000000 and transparent=yes the window shows no dark first frame; Obsidian's own
 * background= wins over a backgroundColor= of ours).
 */
export function withFrameless(features: unknown): string {
	const f = typeof features === "string" ? features.trim() : "";
	let transparent = false;
	const out = (f ? f.split(",") : []).map((p) => {
		const m = /^(\s*)([^=\s]+)\s*=/.exec(p);
		if (!m) return p;
		const key = m[2].toLowerCase();
		if (key === "background" || key === "backgroundcolor") return `${m[1]}${m[2]}=${SEE_THROUGH}`;
		if (key === "transparent") {
			transparent = true;
			return `${m[1]}${m[2]}=yes`;
		}
		return p;
	});
	if (!transparent) out.push(FRAMELESS);
	return out.join(",");
}

/** Pure: the fill Obsidian asks for in the features of its window.open (background=…, the last one; null when there is none). */
export function fillOf(features: unknown): string | null {
	if (typeof features !== "string") return null;
	let fill: string | null = null;
	for (const p of features.split(",")) {
		const m = /^\s*background\s*=\s*(.*?)\s*$/i.exec(p);
		if (m && m[1]) fill = m[1];
	}
	return fill;
}

/**
 * Pure: the window.open of Obsidian itself (its settings window, a window of notes): a blank page and Obsidian's own
 * token among the features (stand 15.12: «about:blank», «token=…,width=900,…»). A link or another plugin's window is
 * not taken for it (Codex and DeepSeek 15.12, п. 9).
 */
export function isObsidianOpen(url: unknown, features: unknown): boolean {
	return url === "about:blank" && typeof features === "string" && /(^|,)\s*token=/.test(features);
}

export interface Area {
	x: number;
	y: number;
	width: number;
	height: number;
}
export type Snap = "left" | "right" | "max" | null;
/** How close to a screen edge the mouse must be let go for the window to snap, in screen units (Windows: the very edge). */
export const SNAP_EDGE = 4;

/**
 * Pure: where a window let go with the mouse at (mx, my) snaps, on a screen with this work area: the left or right edge — that
 * half of the screen; the top edge — the whole screen. As Windows does for a framed window (owner 13.12: «привязка к краю»).
 */
export function snapAt(mx: number, my: number, a: Area): Snap {
	if (my <= a.y + SNAP_EDGE) return "max";
	if (mx <= a.x + SNAP_EDGE) return "left";
	if (mx >= a.x + a.width - 1 - SNAP_EDGE) return "right";
	return null;
}

/** Pure: the bounds of a half snap (whole numbers; the right half takes the odd pixel). */
export function snapBounds(s: "left" | "right", a: Area): Area {
	const half = Math.floor(a.width / 2);
	return s === "left"
		? { x: a.x, y: a.y, width: half, height: a.height }
		: { x: a.x + half, y: a.y, width: a.width - half, height: a.height };
}

/** On the window's body while it fills the whole screen (maximised): no room around the sheets, no shadow. */
export const MAX_CLASS = "lg-pop-max";

/** Pure: is a window of this outer size filling a screen of this available size (1 px of rounding allowed)? */
export function fillsScreen(w: number, h: number, sw: number, sh: number): boolean {
	return w >= sw - 1 && h >= sh - 1;
}

/** On the window's body while our own dragging works there: the theme drops Windows' drag strip, the cursor is ours. */
export const OWN_DRAG_CLASS = "lg-own-drag";
/** On the window's body while the mouse is over the free part of the top strip: the move cursor (four arrows). */
export const DRAG_HOT_CLASS = "lgs-drag-hot";
/** The top strip the window is dragged by, as the theme had it (lg-333): its height, and the room kept for the window buttons. */
export const STRIP_HEIGHT = 56;
export const STRIP_BUTTONS = 160;
/** What is pressed, not dragged by, inside the strip. */
const PRESSABLE = "input,textarea,select,button,a,[contenteditable],[role='button'],.clickable-icon,.search-input-container,.setting-page-back,.titlebar-button-container";
/** In a window of notes: the tabs and the buttons of the tab strip are pressed, the rest of the strip drags the window. */
const TAB_PRESSABLE = `${PRESSABLE},.workspace-tab-header,.workspace-tab-header-new-tab,.workspace-tab-header-tab-list`;
/** The body of a window of notes (Obsidian's popout), not the settings window. */
export const NOTES_WINDOW = "is-popout-window";
/** The theme draws windows of notes without a background from contract 2.6 (lg-338); with an older theme they stay framed. */
export const NOTES_MINOR = 6;
const notesOn = (): boolean => {
	try {
		return readMarker(mainDoc().body).minor >= NOTES_MINOR;
	} catch {
		return false;
	}
};

/** Pure: is the point in the top strip of a sheet area with this box (left, top, right)? */
export function inStrip(x: number, y: number, left: number, top: number, right: number): boolean {
	return x >= left && x <= right - STRIP_BUTTONS && y >= top && y <= top + STRIP_HEIGHT;
}

/**
 * Pure: the whole number nearest to v that is also a whole number of screen pixels at this scale (at 125 %: a multiple
 * of 4). Windows rounds every other size and place to pixels on its own, a pixel more at a time (stand 13.12: 907×707
 * grew to 913×713 over a few drags and restores).
 */
export function exactDip(v: number, scale: number): number {
	const r = Math.round(v);
	if (!(scale > 0)) return r;
	for (const d of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
		const c = r + d;
		const px = c * scale;
		if (Math.abs(px - Math.round(px)) < 0.01) return c;
	}
	return r;
}

/** Pure: where the window goes for a mouse moved from (sx, sy) to (mx, my), the window having been at (wx, wy); whole numbers. */
export function dragTo(wx: number, wy: number, sx: number, sy: number, mx: number, my: number): [number, number] {
	return [Math.round(wx + mx - sx), Math.round(wy + my - sy)];
}

interface NativeWindow {
	id?: number;
	getBackgroundColor(): string;
	setBackgroundColor(c: string): void;
	setBackgroundMaterial?(m: string): void;
	isDestroyed(): boolean;
	getPosition(): number[];
	getSize(): number[];
	setBounds(b: { x: number; y: number; width: number; height: number }): void;
	isMaximized(): boolean;
	maximize(): void;
	unmaximize(): void;
}

interface RemoteLike {
	getCurrentWindow?: () => NativeWindow;
	BrowserWindow?: { getAllWindows?: () => unknown[] };
	screen?: { getDisplayNearestPoint?(p: { x: number; y: number }): { scaleFactor?: number; workArea?: Area } };
}

/** Electron's remote module of the main window, if this build has one (for the screen: its scale and work area). */
function remoteModule(): RemoteLike | null {
	if (!Platform.isDesktopApp) return null;
	try {
		const req = (window as unknown as { require?: (m: string) => unknown }).require;
		if (typeof req !== "function") return null;
		const electron = req("electron") as { remote?: RemoteLike } | undefined;
		let r: RemoteLike | undefined = electron?.remote;
		if (!r) r = req("@electron/remote") as RemoteLike | undefined;
		return r && typeof r.BrowserWindow?.getAllWindows === "function" ? r : null;
	} catch {
		return null;
	}
}

/**
 * The native window of this page window, asked of the page itself (plan v4, 3.3; v5, 3.D): its own require gives its own
 * window (stand 15.12, С1а). No require, or the call fails: null, and the window is not touched.
 */
function nativeOf(win: Window | null | undefined): NativeWindow | null {
	if (!win) return null;
	try {
		const req = (win as unknown as { require?: (m: string) => unknown }).require;
		if (typeof req !== "function") return null;
		const r = req("@electron/remote") as RemoteLike | undefined;
		const w = r?.getCurrentWindow?.();
		return w && typeof w.setBackgroundColor === "function" && typeof w.isDestroyed === "function" ? w : null;
	} catch {
		return null;
	}
}

/**
 * The window's fill and Electron's own backdrop back, each on its own: a fill that cannot be set does not keep the backdrop
 * (итоговая проверка 2, К4).
 */
function putBack(w: NativeWindow, fill: string, mat: boolean): void {
	try {
		if (w.isDestroyed()) return;
	} catch {
		return;
	}
	try {
		w.setBackgroundColor(fill);
	} catch {
		// the fill cannot be set
	}
	// Electron's own backdrop: the one a window gets when nobody sets it (its first one cannot be read: plan v4, Р3).
	if (!mat) return;
	try {
		w.setBackgroundMaterial?.("auto");
	} catch {
		// the window is already gone
	}
}

/** Obsidian's own fill of a window when the one it had is not known (dark #101012, light #E2E3E8): by the window's theme. */
function obsidianFill(doc: Document | null): string {
	const body = doc?.body ?? mainDoc().body;
	return body?.classList.contains("theme-light") ? "#E2E3E8" : "#101012";
}

/**
 * The native window as the part changes it: every change is made only while `ours` holds — the window is alive, the
 * document is still its own and the owner mark is this run's (plan v4, 3.5). Otherwise the change throws, and the callers
 * stop as they do for a window that is gone.
 */
function guarded(w: NativeWindow, ours: () => boolean): NativeWindow {
	const check = () => {
		if (!ours()) throw new Error("Lucent Glass Studio: not our window now");
	};
	return {
		id: w.id,
		getBackgroundColor: () => w.getBackgroundColor(),
		setBackgroundColor: (c) => {
			check();
			w.setBackgroundColor(c);
		},
		setBackgroundMaterial: w.setBackgroundMaterial
			? (m) => {
					check();
					w.setBackgroundMaterial?.(m);
				}
			: undefined,
		isDestroyed: () => w.isDestroyed(),
		getPosition: () => w.getPosition(),
		getSize: () => w.getSize(),
		setBounds: (b) => {
			check();
			w.setBounds(b);
		},
		isMaximized: () => w.isMaximized(),
		maximize: () => {
			check();
			w.maximize();
		},
		unmaximize: () => {
			check();
			w.unmaximize();
		},
	};
}

/** A window our window.open made frameless and see-through, kept by its page window until Obsidian takes it (plan v5, 3.A). */
interface Claim {
	/** Obsidian's own fill of it (background= of the features), null when the features had none. */
	fill: string | null;
	timer: number;
}

export class SettingsWindowClear extends Part {
	readonly id = "settings-window-clear";
	readonly where: Where = "desktop";

	/**
	 * Windows our window.open made frameless and see-through, not yet reached by the part as Obsidian's own: kept here, not
	 * on the window, from window.open on (plan v5, 3.A). Reached (onDoc), the claim goes and its fill goes onto the window's
	 * document; never reached in time, the window gets its fill back (giveBackClaim).
	 */
	private claims = new Map<Window, Claim>();
	/** This run of the part, and the turn of each window it reaches: «run:turn» is the owner mark of the window (plan v4, 1.3). */
	private run = Math.random().toString(36).slice(2, 10);
	private turn = 0;
	/** The checks «the close did not happen» of each window (plan v4, 1.4), taken away with the window or the part. */
	private checks = new Map<Document, Set<number>>();

	/** A close of the window was asked for (beforeunload, the cross, setting.close()): a new number on it, and its own check. */
	private markClosing(doc: Document, wait = CLOSE_CHECK_MS): void {
		const n = `${this.run}.${++this.turn}`;
		doc.documentElement.dataset.lgsClosing = n;
		this.watchClosing(doc, n, wait);
	}

	/**
	 * In `wait` ms: the window still open means the close with this number did not happen; its mark goes, and the window takes
	 * presses again (lg-pop-leaving lets none through: Codex 0.9.1, п. 7). A later close has its own number and its own check.
	 */
	private watchClosing(doc: Document, n: string, wait = CLOSE_CHECK_MS): void {
		let set = this.checks.get(doc);
		if (!set) this.checks.set(doc, (set = new Set()));
		const s = set;
		const id = window.setTimeout(() => {
			s.delete(id);
			const win = doc.defaultView;
			if (!win || win.closed || doc.documentElement.dataset.lgsClosing !== n) return;
			delete doc.documentElement.dataset.lgsClosing;
			doc.body.classList.remove(LEAVING_CLASS);
		}, wait);
		s.add(id);
	}

	private dropChecks(doc: Document): void {
		const s = this.checks.get(doc);
		this.checks.delete(doc);
		if (s) for (const id of s) window.clearTimeout(id);
	}

	/**
	 * Run now; for a window that is closing (data-lgs-closing), in 1,5 s and only if it is still open then: a close called
	 * off while the plugin went must not leave the window see-through (Codex and DeepSeek 0.9.1, п. 7/6). Either way only
	 * while no later run has the window (its owner mark is this run's or there is none).
	 */
	private unlessClosing(doc: Document, token: string, fn: () => void): void {
		const el = doc.documentElement;
		const free = () => {
			const o = el.dataset.lgsOwner;
			return o === undefined || o === token;
		};
		if (el.dataset.lgsClosing === undefined) {
			if (free()) fn();
			return;
		}
		const win = doc.defaultView;
		// The main window's timer: it outlives this run on purpose, it is the give-back itself.
		window.setTimeout(() => {
			if (!win || win.closed || !free()) return;
			fn();
		}, CLOSE_CHECK_MS);
	}

	/**
	 * The window's own fill and backdrop back, and the marks off — only by the run that has the window, once (the second call
	 * finds no owner mark of its own and does nothing: plan v4, 1.3).
	 */
	private giveBack(doc: Document, w: NativeWindow, token: string): void {
		const el = doc.documentElement;
		if (el.dataset.lgsOwner !== token) return;
		const fill = el.dataset.lgsFill;
		const mat = el.dataset.lgsMat === "none";
		delete el.dataset.lgsOwner;
		delete el.dataset.lgsFill;
		delete el.dataset.lgsMat;
		delete el.dataset.lgsClosing;
		putBack(w, fill || obsidianFill(doc), mat);
	}

	/**
	 * A window our window.open made see-through that Obsidian did not take as its own (another plugin's window opened in the
	 * very call of Obsidian, plan v5, 3.C): it gets its fill back through its own page — the one Obsidian asked for, or
	 * Obsidian's own by the theme — and the class goes. Without require, or when the call fails, nothing can be given back:
	 * the window keeps its see-through features until it closes (Р2). The window stays without a frame (Р1).
	 */
	private giveBackClaim(cw: Window): void {
		const c = this.claims.get(cw);
		if (!c) return;
		this.claims.delete(cw);
		window.clearTimeout(c.timer);
		try {
			if (cw.closed) return;
			cw.document?.documentElement?.classList.remove(CLEAR_CLASS);
		} catch {
			return;
		}
		const w = nativeOf(cw);
		if (!w) return;
		try {
			if (!w.isDestroyed()) w.setBackgroundColor(c.fill || obsidianFill(mainDoc()));
		} catch {
			// the window is already gone
		}
	}

	/**
	 * After Obsidian's own call that opened a window returned: the window our window.open made see-through in it must be the one
	 * Obsidian uses (its settings window, its window of notes). Another one is not Obsidian's and gets its fill back at once;
	 * when it cannot be told yet, the window has 2 s to be reached by the part (plan v5, 3.B; stand 15.12, С5: all four ways
	 * tell it at once).
	 */
	private settle(cw: Window | null, used: () => unknown): void {
		if (!cw) return;
		const c = this.claims.get(cw);
		if (!c) return;
		let u: unknown;
		try {
			u = used();
		} catch {
			u = undefined;
		}
		// Only another live window of Obsidian's tells: the main window, a closed one or the window of the previous opening of
		// the settings is a sheet not moved yet (an older Obsidian may move it later), so the window keeps its 2 s (plan v5,
		// 3.B; DeepSeek, ревью кода 0.9.1, п. 2; круг 2, Б6).
		if (u && u !== cw && !this.notAnswer(u)) {
			this.giveBackClaim(cw);
			return;
		}
		window.clearTimeout(c.timer);
		c.timer = window.setTimeout(() => this.giveBackClaim(cw), CLAIM_MS);
	}

	/**
	 * What Obsidian's call used is no answer yet: the main window, a closed window, the window of the previous opening of the
	 * settings (told by its document, not by its class: the new window has the class too; круг 2, Б6), or something that
	 * cannot be looked at.
	 */
	private notAnswer(u: unknown): boolean {
		try {
			const before = this.ctx.settingsBefore?.() ?? null;
			if (before && (u as Window).document === before) return true;
			return u === mainDoc().defaultView || (u as Window).closed === true;
		} catch {
			return true;
		}
	}

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		if (doc === mainDoc()) {
			this.onMain(undo);
			return;
		}
		const body = doc.body;
		const el = doc.documentElement;
		const modal = body.classList.contains("is-popout-modal");
		if (!modal && !(body.classList.contains(NOTES_WINDOW) && notesOn())) return;
		const win = doc.defaultView;
		if (!win) return;
		// Reached as Obsidian's own settings or notes window (windows.ts takes only those): a claim of our window.open is
		// confirmed here (plan v5, 3.B), and its fill goes from memory onto this, the window's final document (3.A).
		const claim = this.claims.get(win);
		if (claim) {
			this.claims.delete(win);
			window.clearTimeout(claim.timer);
		}
		const token = `${this.run}:${++this.turn}`;
		let native: NativeWindow | null = null;
		const alive = (): boolean => {
			try {
				return !!native && !native.isDestroyed() && doc.defaultView?.document === doc;
			} catch {
				return false;
			}
		};
		// Rule 3.5 of plan v4: a change only while the window is alive, its document is this one and the owner mark is ours.
		const ours = (): boolean => alive() && el.dataset.lgsOwner === token;
		let taken: NativeWindow | null = null;
		// The window before this run touched it (итоговая проверка, И10–И11): an earlier run that still has it, and its look.
		// When this run does not take the window, the look is put back as it was for that run; with nobody, all of ours goes.
		const before = el.dataset.lgsOwner;
		const had = { max: body.classList.contains(MAX_CLASS), body: body.classList.contains(CLEAR_CLASS), root: el.classList.contains(CLEAR_CLASS) };
		// What this run sets before the window is taken: taken off at once when it is not taken, and never again by `undo`
		// (the window may still be an earlier run's then).
		let failed = false;
		const early: Array<() => void> = [];
		const keep = (fn: () => void) => {
			early.push(fn);
			undo(() => {
				if (!failed) fn();
			});
		};
		const fail = () => {
			failed = true;
			for (const fn of early.splice(0).reverse()) {
				try {
					fn();
				} catch {
					// the window is already gone
				}
			}
			if (before === undefined) {
				// Not reachable or not taken: the window is not made see-through, so the page does not draw itself as if it were;
				// its maximised look is as it was (итоговая проверка 2, К2).
				body.classList.remove(CLEAR_CLASS);
				el.classList.remove(CLEAR_CLASS);
				body.classList.toggle(MAX_CLASS, had.max);
				return;
			}
			body.classList.toggle(MAX_CLASS, had.max);
			body.classList.toggle(CLEAR_CLASS, had.body);
			el.classList.toggle(CLEAR_CLASS, had.root);
		};
		// Taken away last (undo runs backwards): the window's look and its fill, at once or, for a closing window, in 1,5 s.
		undo(() => {
			if (failed) return;
			this.unlessClosing(doc, token, () => {
				body.classList.remove(CLEAR_CLASS);
				el.classList.remove(CLEAR_CLASS);
				if (taken) this.giveBack(doc, taken, token);
			});
		});
		// Anything failing before the window is taken puts the look back as it was, and goes on up (итоговая проверка 2, К3).
		try {
			// Opened without a frame by us a moment ago: the window has no fill of its own, so the theme's picture must go at once.
			if (claim || el.classList.contains(CLEAR_CLASS)) body.classList.add(CLEAR_CLASS);
			// A close asked for by an earlier run (the plugin turned off and on meanwhile): this run checks it too (plan v4, 1.4).
			const asked = el.dataset.lgsClosing;
			if (asked !== undefined) this.watchClosing(doc, asked);
			keep(() => this.dropChecks(doc));
			const onLeave = () => this.markClosing(doc);
			win.addEventListener("beforeunload", onLeave);
			keep(() => win.removeEventListener("beforeunload", onLeave));
			// Maximised: the theme drops the room for the shadow (stand 13.12: the 16 px strip looked dirty on a full screen).
			const fit = () => body.classList.toggle(MAX_CLASS, fillsScreen(win.outerWidth, win.outerHeight, win.screen.availWidth, win.screen.availHeight));
			fit();
			win.addEventListener("resize", fit);
			keep(() => {
				win.removeEventListener("resize", fit);
				body.classList.remove(MAX_CLASS);
			});
			// The window's own cross closes it at once; with no Windows frame there is no Windows move either, so it goes
			// through the settings' close, which plays the theme's closing move first (see onMain).
			const setting = (this.ctx.app as unknown as { setting?: SettingInner }).setting;
			// A window of notes: the cross waits for the theme's closing move, then is pressed again and let through.
			let passing = false;
			const pressTimers = new Set<number>();
			this.listen(doc, keep, "click", (e) => {
				const t = e.target as Element | null;
				const cross = t && typeof t.closest === "function" ? t.closest(".titlebar .mod-close") : null;
				if (!cross || passing) return;
				if (!body.classList.contains(CLEAR_CLASS) || lessMotion(doc)) return;
				if (modal) {
					if (typeof setting?.close !== "function") return;
					e.preventDefault();
					e.stopPropagation();
					setting.close();
					return;
				}
				if (body.classList.contains(LEAVING_CLASS)) return;
				e.preventDefault();
				e.stopPropagation();
				// The window counts as closing only when the cross is pressed again below: the plugin turned off during the closing
				// move leaves an open window, which gets its fill back (Codex 15.12 повторно, п. 5).
				body.classList.add(LEAVING_CLASS);
				// The main window's timer: a closing window may never run its own. Taken away with the part: the plugin turned
				// off meanwhile presses nothing (Codex 15.12, п. 9); the window then closes by its cross as Obsidian has it.
				const press = window.setTimeout(() => {
					pressTimers.delete(press);
					// A close of its own number, checked in 1,5 s: called off before the window was asked to close at all (no
					// beforeunload) is caught too.
					this.markClosing(doc);
					passing = true;
					try {
						(cross as HTMLElement).click();
					} finally {
						passing = false;
					}
				}, foldTimes(doc).out);
				pressTimers.add(press);
			});
			keep(() => {
				for (const id of pressTimers) window.clearTimeout(id);
				pressTimers.clear();
				body.classList.remove(LEAVING_CLASS);
			});
		} catch (e) {
			// Opened see-through by our window.open and no longer counted as a claim: its fill goes back here (итоговая
			// проверка 3, К3а).
			if (claim && before === undefined) {
				const n = nativeOf(win);
				if (n) putBack(n, claim.fill || obsidianFill(doc), false);
			}
			fail();
			throw e;
		}
		// The native window, from the window's own page only (plan v4, 3.3; v5, 3.D: a window open before the plugin too).
		native = nativeOf(win);
		if (!native || !alive()) {
			fail();
			return;
		}
		const w = native;
		// Plan v5, 1.B: the taking is one deal — the window's own fill kept, the native changes, our dragging, and only then
		// the window is this run's (owner mark). Anything failing on the way puts the fill kept back, and an earlier run that
		// still has the window keeps it, with its give-back.
		const known = el.dataset.lgsFill;
		let fill: string;
		if (claim) fill = claim.fill ?? "";
		else if (known !== undefined) fill = known;
		else {
			// Open before the plugin and never changed by it: what Electron tells is its fill. Its alpha cannot be told
			// (stand 15.12, С2): a window made see-through by someone else would come back solid (plan v5, 1.A, Р5).
			try {
				fill = w.getBackgroundColor();
			} catch {
				// Its fill cannot be told: the window is not taken, so it never gets a fill it did not have (Codex, ревью
				// кода 0.9.1, п. 11).
				fail();
				return;
			}
		}
		const wrote = known === undefined;
		if (wrote) el.dataset.lgsFill = fill;
		let matSet = false;
		let stopDrag: (() => void) | null = null;
		try {
			// Windows 11 puts its own dark backdrop (#202020 on the stand) under a see-through fill of a fresh window;
			// material "none" takes it away (stand 13.12: without it the gap between the sheets stays dark grey).
			if (w.setBackgroundMaterial) {
				w.setBackgroundMaterial("none");
				matSet = true;
			}
			w.setBackgroundColor(SEE_THROUGH);
			stopDrag = this.ownDrag(doc, win, guarded(w, ours), remoteModule(), modal ? settingsStrip(doc) : tabStrip(doc));
			body.classList.add(CLEAR_CLASS);
			if (matSet) el.dataset.lgsMat = "none";
			el.dataset.lgsOwner = token;
			taken = w;
		} catch {
			stopDrag?.();
			stopDrag = null;
			// An earlier run still has the window: it was see-through before this try and stays so, with its look, until that
			// run gives the fill back, once (plan v4, 1.3; Codex, ревью кода 0.9.1, п. 5; круг 2, DeepSeek 3). Nobody had it:
			// this run puts back what it changed, the look too.
			fail();
			if (before === undefined) putBack(w, fill || obsidianFill(doc), matSet);
			// The fill mark this run wrote goes, whoever has the window: there was none before (итоговая проверка 2, Д2).
			if (wrote) delete el.dataset.lgsFill;
			return;
		}
		undo(() => {
			stopDrag?.();
			stopDrag = null;
		});
	}

	/**
	 * Our own dragging of the window by its top strip (owner 13.12 03:32 «не могу перемещать окно», 03:53 the cursor must
	 * become Windows' move cursor, card «Своё, с четырьмя стрелками»). Windows shows only its arrow over a drag region
	 * (-webkit-app-region, stand 13.12), so the strip is ours: over its free part the cursor is the move cursor, a press
	 * moves the window with the mouse, a double press maximises or brings it back (frameless Windows lost that). The size
	 * is kept as it was before the drag: Windows' rounding at 125 % grew it by a pixel or more per drag (stand 13.12).
	 * Snapping to a screen edge is ours too (Windows does not snap a window without a frame; owner 13.12 «привязка к краю»):
	 * let go at the left or right edge — that half of the screen, at the top edge — the whole screen; dragged out of a half,
	 * the window gets its size from before back, under the mouse. Gives back a function that undoes it.
	 */
	private ownDrag(doc: Document, win: Window, w: NativeWindow, remote: RemoteLike | null, strip: (e: MouseEvent) => boolean): () => void {
		const body = doc.body;
		const scale = (x: number, y: number): number => {
			try {
				const f = remote?.screen?.getDisplayNearestPoint?.({ x, y })?.scaleFactor;
				if (typeof f === "number" && f > 0) return f;
			} catch {
				// fall back to the page's own
			}
			return win.devicePixelRatio || 1;
		};
		// Maximised: not dragged (Windows does not drag a maximised window either), only a double press brings it back.
		const free = (e: MouseEvent): boolean => !body.classList.contains(MAX_CLASS) && strip(e);
		let size: number[] = [];
		const keepSize = () => {
			try {
				size = w.getSize();
			} catch {
				size = [];
			}
		};
		keepSize();
		let wasMax = false;
		try {
			wasMax = w.isMaximized();
		} catch {
			wasMax = false;
		}
		let drag: { wx: number; wy: number; sx: number; sy: number; id: number; k: number; el: Element | null } | null = null;
		// Set while the window sits in a half of the screen: `size` still holds its size from before.
		let halved = false;
		// Where the window was before the drag that snapped it to the top: the double press brings it back there (stand
		// 13.12: it came back where the drag ended, half of the strip above the screen).
		let before: Area | null = null;
		let start: Area | null = null;
		const workArea = (x: number, y: number): Area | null => {
			try {
				const a = remote?.screen?.getDisplayNearestPoint?.({ x, y })?.workArea;
				return a && a.width > 0 && a.height > 0 ? a : null;
			} catch {
				return null;
			}
		};
		// When we last placed the window: Windows answers a move with a resize of a pixel or two (rounding at 125 %), which
		// must not become the kept size (stand 13.12: 907×707 grew to 909×709 after one drag).
		let placedAt = 0;
		let frame = 0;
		// The second placing after a restore (onDouble), taken away with the part (Codex 15.12, п. 9).
		let again = 0;
		const stopAgain = () => {
			try {
				if (again) win.clearTimeout(again);
			} catch {
				// the window is already gone
			}
			again = 0;
		};
		let mx = 0;
		let my = 0;
		/**
		 * The end of a dragging, once (круг 2, П4): each step on its own, so one failing does not keep the others: the
		 * dragging off, the frame, the pointer capture, the hot look; with `snap`, the snap or the maximising at the place
		 * where it ended (as before). Without `snap` (cancel, lost capture, the window left, a failure) nothing more moves.
		 */
		const endDrag = (snap: boolean) => {
			const d = drag;
			if (!d) return;
			drag = null;
			try {
				if (frame) win.cancelAnimationFrame(frame);
			} catch {
				// no frame to take
			}
			frame = 0;
			try {
				if (d.el?.hasPointerCapture?.(d.id) !== false) d.el?.releasePointerCapture?.(d.id);
			} catch {
				// the capture is already gone
			}
			body.classList.remove(DRAG_HOT_CLASS);
			if (!snap) return;
			const a = workArea(mx, my);
			const to = a ? snapAt(mx, my, a) : null;
			if (!a || !to) return;
			try {
				if (to === "max") {
					before = start;
					w.maximize();
					return;
				}
				const b = snapBounds(to, a);
				placedAt = Date.now();
				w.setBounds({ x: exactDip(b.x, d.k), y: exactDip(b.y, d.k), width: exactDip(b.width, d.k), height: exactDip(b.height, d.k) });
				halved = true;
			} catch {
				// the window is gone
			}
		};
		/** The window under the mouse; false when it could not be placed (the dragging is ended then, without a snap). */
		const place = (): boolean => {
			frame = 0;
			try {
				if (!drag) return false;
				// The window went away under the dragging: it ends here, its capture let go (итоговая проверка, И8).
				if (w.isDestroyed()) {
					endDrag(false);
					return false;
				}
				// A press without a move (the first press of a double one) leaves the window where it is: before, it was put
				// on the 4 px grid here, and the double press then brought it back there (stand 13.12: 318,106 → 320,108).
				if (mx === drag.sx && my === drag.sy) return true;
				const [tx, ty] = dragTo(drag.wx, drag.wy, drag.sx, drag.sy, mx, my);
				const k = drag.k;
				const x = exactDip(tx, k);
				const y = exactDip(ty, k);
				const [width, height] = size;
				if (width && height) {
					placedAt = Date.now();
					w.setBounds({ x, y, width, height });
				}
				return true;
			} catch {
				endDrag(false);
				return false;
			}
		};
		const onMove = (e: PointerEvent) => {
			if (drag) {
				if (e.pointerId !== drag.id) return;
				// The main button let go where no pointerup came (outside the window): the dragging is over (круг 2, П4).
				if ((e.buttons & 1) === 0) {
					endDrag(false);
					return;
				}
				mx = e.screenX;
				my = e.screenY;
				try {
					if (!frame) frame = win.requestAnimationFrame(place);
				} catch {
					endDrag(false);
				}
				return;
			}
			body.classList.toggle(DRAG_HOT_CLASS, free(e));
		};
		const onDown = (e: PointerEvent) => {
			// A second pointer while dragging takes nothing over (круг 2, П4).
			if (drag || e.button !== 0 || !free(e)) return;
			// A new dragging: the second placing of a restore no longer puts the window back (итоговая проверка, И9).
			stopAgain();
			let p: number[] = [];
			try {
				p = w.getPosition();
			} catch {
				return;
			}
			const [wx, wy] = p;
			if (wx === undefined || wy === undefined) return;
			if (!size.length) keepSize();
			const k = scale(wx, wy);
			// A size Windows can draw exactly: it no longer grows by a pixel with every move.
			size = size.map((v) => exactDip(v, k));
			let sx0 = wx;
			if (halved) {
				// Out of a half: the size from before comes back at the first move, the mouse keeps its share of the width.
				halved = false;
				try {
					const [cw] = w.getSize();
					const [pw] = size;
					if (cw && pw) sx0 = Math.round(e.screenX - (e.screenX - wx) * (pw / cw));
				} catch {
					// keep the place
				}
			}
			start = boundsOf(w);
			const t = e.target as Element | null;
			drag = { wx: sx0, wy, sx: e.screenX, sy: e.screenY, id: e.pointerId, k, el: t && typeof t.setPointerCapture === "function" ? t : null };
			mx = e.screenX;
			my = e.screenY;
			try {
				t?.setPointerCapture?.(e.pointerId);
			} catch {
				// no capture: moving still follows while the mouse is over the window
			}
			e.preventDefault();
		};
		// Let go: the last move placed, then the snap (Codex 0.9.1 повторно, п. 12: a failed last move ends without one).
		const onUp = (e: PointerEvent) => {
			if (!drag || e.pointerId !== drag.id) return;
			try {
				if (frame) win.cancelAnimationFrame(frame);
			} catch {
				// no frame to take
			}
			frame = 0;
			mx = e.screenX;
			my = e.screenY;
			if (place()) endDrag(true);
		};
		// Ended without a snap (круг 2, П4): a cancelled pointer, a capture lost, the window left.
		const onCancel = (e: PointerEvent) => {
			if (drag && e.pointerId === drag.id) endDrag(false);
		};
		const onBlur = () => endDrag(false);
		const onDouble = (e: MouseEvent) => {
			if (!strip(e)) return;
			try {
				if (w.isMaximized()) {
					// A restore's second placing still waiting is not for this one (итоговая проверка 2, Д3).
					stopAgain();
					w.unmaximize();
					const b = before;
					before = null;
					if (b) {
						placedAt = Date.now();
						placeExact(w, b);
						// Windows ends its restore after us (stand 13.12: 910×710 instead of 907×707, or 2 px aside): once it
						// is done, the place and size from before are put again.
						stopAgain();
						again = win.setTimeout(() => {
							again = 0;
							try {
								if (w.isDestroyed() || w.isMaximized()) return;
								placedAt = Date.now();
								placeExact(w, b);
							} catch {
								// the window is gone
							}
						}, 350);
					}
				} else {
					stopAgain();
					// Its place and size now: the double press back brings exactly these (Windows' own restore was 2 px off).
					before = boundsOf(w);
					w.maximize();
				}
			} catch {
				// the window is gone
			}
		};
		// Back from maximised or minimised, Windows gives the window a pixel or two more (stand 13.12: +1 px per restore):
		// a change of up to 3 px is that rounding and the kept size goes back; a bigger one is the user's own resize.
		const onResize = () => {
			let isMax = false;
			try {
				isMax = w.isMaximized();
			} catch {
				return;
			}
			const left = wasMax && !isMax;
			wasMax = isMax;
			if (drag || isMax || Date.now() - placedAt < 500) return;
			const [kw, kh] = size;
			let now: number[] = [];
			try {
				now = w.getSize();
			} catch {
				return;
			}
			const [nw, nh] = now;
			if (!kw || !kh || nw === undefined || nh === undefined) {
				keepSize();
				return;
			}
			if (Math.abs(nw - kw) <= 3 && Math.abs(nh - kh) <= 3) {
				if (nw === kw && nh === kh) return;
				try {
					const [px, py] = w.getPosition();
					if (px === undefined || py === undefined) return;
					placedAt = Date.now();
					// The place stays where it is (stand 13.12: moving it onto the 4 px grid here shifted 318,106 to 320,108).
					placeExact(w, { x: px, y: py, width: kw, height: kh });
				} catch {
					// the window is gone
				}
				return;
			}
			if (!left) keepSize();
		};
		const onLeave = () => body.classList.remove(DRAG_HOT_CLASS);
		const opts = { capture: true };
		// Each listener's taking-away is kept the moment it is set (круг 2, П4): a failure half way takes off what was set and
		// goes on up, so the window is not taken with half of our dragging.
		const offs: Array<() => void> = [];
		const stop = () => {
			for (const off of offs.splice(0).reverse()) {
				try {
					off();
				} catch {
					// the window is already gone
				}
			}
			endDrag(false);
			try {
				if (frame) win.cancelAnimationFrame(frame);
				if (again) win.clearTimeout(again);
			} catch {
				// the window is already gone
			}
			frame = 0;
			again = 0;
			drag = null;
			body.classList.remove(OWN_DRAG_CLASS, DRAG_HOT_CLASS);
		};
		const on = (t: EventTarget, type: string, fn: (e: PointerEvent & MouseEvent) => void, o?: AddEventListenerOptions) => {
			const f = fn as EventListener;
			t.addEventListener(type, f, o);
			offs.push(() => t.removeEventListener(type, f, o));
		};
		try {
			on(doc, "pointermove", onMove, opts);
			on(doc, "pointerdown", onDown, opts);
			on(doc, "pointerup", onUp, opts);
			on(doc, "pointercancel", onCancel, opts);
			on(doc, "lostpointercapture", onCancel, opts);
			on(doc, "dblclick", onDouble, opts);
			on(doc.documentElement, "mouseleave", onLeave);
			on(win, "blur", onBlur);
			on(win, "resize", onResize);
			body.classList.add(OWN_DRAG_CLASS);
		} catch (e) {
			stop();
			throw e;
		}
		return stop;
	}

	/**
	 * In the main window: when Obsidian opens its settings window (Modal.open of app.setting, internal, checked before use)
	 * or a window of notes, the window.open Obsidian calls inside that very call gets no Windows frame and a see-through
	 * first fill (withFrameless): no grey line across the gap between the sheets, no corners of its own, no shadow (the
	 * theme draws its own under the sheets), no dark first frame (stand 15.12, С3). The fill Obsidian asked for is kept in
	 * memory (plan v5, 3.A). When the call returns, the window must be the one Obsidian uses; another one gets its fill back
	 * (settle). Closing (Modal.close: the cross, Esc) waits for the theme's closing move (--lg-fold-out) first. If Obsidian
	 * ever opens the window another way, it simply keeps its frame.
	 */
	private onMain(undo: (fn: () => void) => void): void {
		const remote = remoteModule();
		if (!remote) return;
		const setting = (this.ctx.app as unknown as { setting?: SettingInner }).setting;
		const hasSetting = !!setting && typeof setting.open === "function" && typeof setting.close === "function";
		/* Above zero only while Obsidian's own call that opens its settings window or a window of notes is running: Obsidian
		   calls window.open inside it, at once (stand 14.12). Any other window.open (of another plugin, a link) is left as
		   it is (Codex 14.12, п. 2: it used to be any window within 1.5 s). */
		let opening = 0;
		// One window per call of Obsidian: a second window.open inside the same call is left as it is.
		let claimed = false;
		// The window our window.open made see-through in the call running now.
		let callWin: Window | null = null;
		// eslint-disable-next-line @typescript-eslint/no-this-alias -- the wrappers below run with Obsidian's own this
		const part = this;
		/* The outermost call settles its window when it returns (openPopoutLeaf and moveLeafToPopout call openPopout inside:
		   stand 15.12, С5); `used` tells which window Obsidian took. */
		const during = (fn: () => unknown, used: (ret: unknown) => unknown): unknown => {
			const outer = opening++ === 0;
			if (outer) {
				claimed = false;
				callWin = null;
			}
			let ret: unknown;
			try {
				ret = fn();
			} finally {
				opening--;
				if (outer) {
					const cw = callWin;
					callWin = null;
					part.settle(cw, () => used(ret));
				}
			}
			return ret;
		};
		let leaving = false;
		// A close of the settings that waits for the theme's closing move: done at once when the part is taken away.
		let pendingClose: { timer: number; run: () => void } | null = null;
		const noop = () => undefined;
		const unOpen = !hasSetting ? noop : around(setting as unknown as { [k: string]: Fn }, {
			open(next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					return during(
						() => next.apply(this, a),
						() => setting?.modalEl?.ownerDocument?.defaultView,
					);
				};
			},
			close(next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					const doc = setting?.modalEl?.ownerDocument;
					const win = doc?.defaultView;
					if (leaving) return undefined;
					const animate = !!doc && !!win && !win.closed && doc !== mainDoc() && doc.body.classList.contains(CLEAR_CLASS) && !lessMotion(doc);
					// A close of its own number (plan v4, 1.4), checked once the window should be gone.
					if (doc && win && !win.closed && doc !== mainDoc()) part.markClosing(doc, CLOSE_CHECK_MS + (animate ? foldTimes(doc).out : 0));
					if (!animate || !doc) return next.apply(this, a);
					leaving = true;
					doc.body.classList.add(LEAVING_CLASS);
					// The main window's timer: a closing window may never run its own (stand 13.12: after the cross, Esc no
					// longer moved until a restart — the flag stayed set).
					const run = () => {
						pendingClose = null;
						leaving = false;
						doc.body.classList.remove(LEAVING_CLASS);
						next.apply(this, a);
					};
					pendingClose = { timer: window.setTimeout(run, foldTimes(doc).out), run };
					return undefined;
				};
			},
		});
		// Windows of notes: Obsidian opens them by these (the first is internal; each one is checked before it is wrapped).
		// openPopoutLeaf gives the leaf, the other two the window of notes (stand 15.12, С5).
		const ws = this.ctx.app.workspace as unknown as { [k: string]: unknown };
		const usedBy = (ret: unknown): unknown => {
			const r = ret as { getContainer?: () => { win?: unknown } | undefined; win?: unknown } | null | undefined;
			if (r && typeof r.getContainer === "function") return r.getContainer()?.win;
			return r?.win;
		};
		const openers: { [k: string]: (next: Fn) => Fn } = {};
		for (const name of ["openPopout", "openPopoutLeaf", "moveLeafToPopout"]) {
			if (typeof ws[name] !== "function") continue;
			openers[name] = (next: Fn) =>
				function (this: unknown, ...a: unknown[]) {
					return notesOn() ? during(() => next.apply(this, a), usedBy) : next.apply(this, a);
				};
		}
		const unWs = Object.keys(openers).length ? around(ws as { [k: string]: Fn }, openers) : noop;
		const unWin = around(window as unknown as { [k: string]: Fn }, {
			open(next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					if (opening > 0 && !claimed && isObsidianOpen(a[0], a[1] === "_blank" ? a[2] : undefined)) {
						claimed = true;
						const b = [...a];
						b[2] = withFrameless(b[2]);
						const got = next.apply(this, b) as Window | null;
						if (got) {
							// Kept in memory until the part reaches the window as Obsidian's own (plan v5, 3.A).
							part.claims.set(got, { fill: fillOf(a[2]), timer: 0 });
							callWin = got;
							// The theme's picture must not show for a moment before the plugin reaches the new window.
							try {
								got.document?.documentElement?.classList.add(CLEAR_CLASS);
							} catch {
								// not reachable: the window simply shows its first frame as before
							}
						}
						return got;
					}
					return next.apply(this, a);
				};
			},
		});
		undo(() => {
			unWin();
			unWs();
			unOpen();
			// Windows made see-through and not reached yet get their fill back now.
			for (const cw of [...part.claims.keys()]) part.giveBackClaim(cw);
			for (const d of [...part.checks.keys()]) part.dropChecks(d);
			// A close that was waiting is done now, once, by Obsidian's own close.
			if (pendingClose) {
				window.clearTimeout(pendingClose.timer);
				pendingClose.run();
			}
		});
	}
}

/** The settings window is dragged by the top strip above its two sheets, the window buttons left out. */
function settingsStrip(doc: Document): (e: MouseEvent) => boolean {
	return (e) => {
		const c = doc.querySelector(".modal.mod-settings > .modal-content");
		const r = c ? c.getBoundingClientRect() : null;
		if (!r || !inStrip(e.clientX, e.clientY, r.left, r.top, r.right)) return false;
		const t = e.target as Element | null;
		return !(t && typeof t.closest === "function" && t.closest(PRESSABLE));
	};
}

/** A window of notes is dragged by the free part of its top tab strip (the strips of the top row of tiles). */
function tabStrip(doc: Document): (e: MouseEvent) => boolean {
	return (e) => {
		const t = e.target as Element | null;
		if (t && typeof t.closest === "function" && t.closest(TAB_PRESSABLE)) return false;
		const strips = Array.from(doc.querySelectorAll(".workspace-tab-header-container")).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
		if (!strips.length) return false;
		const top = Math.min(...strips.map((r) => r.top));
		return strips.some((r) => r.top <= top + 1 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
	};
}

/** A window's place and size now (null when it is gone). */
function boundsOf(w: NativeWindow): Area | null {
	try {
		const [x, y] = w.getPosition();
		const [width, height] = w.getSize();
		return x === undefined || y === undefined || !width || !height ? null : { x, y, width, height };
	} catch {
		return null;
	}
}

/**
 * Pure: what to ask next so the window gets `want`, when asking `sent` gave `got` (stand 13.12, 125 %: asked 907×707, got
 * 909×709; asked 906×706, got 907×707). Only small misses are Windows' rounding; a bigger one is left alone (null).
 */
export function corrected(want: Area, sent: Area, got: Area): Area | null {
	const d = [got.x - want.x, got.y - want.y, got.width - want.width, got.height - want.height];
	if (d.every((v) => v === 0) || d.some((v) => Math.abs(v) > 4)) return null;
	return { x: sent.x - d[0], y: sent.y - d[1], width: sent.width - d[2], height: sent.height - d[3] };
}

/** Pure: how far `got` is from `want`, all four numbers together. */
function missOf(want: Area, got: Area): number {
	return Math.abs(got.x - want.x) + Math.abs(got.y - want.y) + Math.abs(got.width - want.width) + Math.abs(got.height - want.height);
}

/**
 * Put the window at exactly these bounds. Windows rounds unevenly (stand 13.12, 125 %: asked 905 → 906, 906 → 907,
 * 907 → 909), so one correction is not enough: up to four tries, each from the last miss; the closest one stays.
 */
function placeExact(w: NativeWindow, b: Area): void {
	try {
		let sent: Area = b;
		let best: { sent: Area; miss: number } | null = null;
		for (let i = 0; i < 4; i++) {
			w.setBounds(sent);
			const got = boundsOf(w);
			if (!got) return;
			const miss = missOf(b, got);
			if (!best || miss < best.miss) best = { sent, miss };
			if (miss === 0) return;
			const next = corrected(b, sent, got);
			if (!next) break;
			sent = next;
		}
		if (best && best.miss > 0) w.setBounds(best.sent);
	} catch {
		// the window is gone
	}
}
