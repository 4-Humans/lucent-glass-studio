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
 * How the window is found: its document title is set to a one-off mark for a moment and the window whose title is that
 * mark is taken (Electron follows the page title), then the title goes back.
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

type Fn = (...a: unknown[]) => unknown;

interface SettingInner {
	open?: Fn;
	close?: Fn;
	modalEl?: HTMLElement;
}

/** Pure: the features string of window.open with our wish added (once). */
export function withFrameless(features: unknown): string {
	let f = typeof features === "string" ? features.trim() : "";
	// The window's own first fill: see-through too, or it shows as a dark box until the plugin reaches it (stand 13.12: 190 ms).
	f = f.replace(/(^|,)(\s*)backgroundColor\s*=[^,]*/i, "$1$2backgroundColor=#00000000");
	if (/(^|,)\s*transparent\s*=/.test(f)) return f;
	return f ? `${f},${FRAMELESS}` : FRAMELESS;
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
const SEE_THROUGH = "#00000000";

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

/** A frame of a page, as Electron names it: the same two numbers mean the same frame. */
interface FrameLike {
	processId?: number;
	routingId?: number;
}

interface NativeWindow {
	/** opener: the frame that opened this window (Electron 22+), mainFrame: the window's own page. */
	webContents?: { opener?: FrameLike | null; mainFrame?: FrameLike };
	id?: number;
	getTitle(): string;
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

type Created = (e: unknown, w: NativeWindow) => void;

interface RemoteLike {
	getCurrentWindow?: () => NativeWindow;
	BrowserWindow?: { getAllWindows?: () => NativeWindow[] };
	screen?: { getDisplayNearestPoint?(p: { x: number; y: number }): { scaleFactor?: number; workArea?: Area } };
	app?: { on?(name: string, fn: Created): unknown; removeListener?(name: string, fn: Created): unknown };
}

/** Electron's remote module of the main window, if this build has one. */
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

/** Pure: the window whose title is the mark, among the windows' titles (index, or -1). */
export function markedWindow(titles: readonly string[], mark: string): number {
	return titles.indexOf(mark);
}

export class SettingsWindowClear extends Part {
	readonly id = "settings-window-clear";
	readonly where: Where = "desktop";

	/** Set when a window was just asked to open without a frame: it is see-through from its first frame. */
	/** Windows this part opened without a frame (only Obsidian's own settings or notes window, see onMain). */
	private frameless = new WeakSet<Window>();
	/** The fill a new window had before it was made see-through as soon as it was made (by window id): given back on
	 *  unload (Codex 0.4.0, п. 6). */
	private firstFill = new Map<number, string>();
	/** Settings windows being closed by the settings themselves: their fill is not given back (stand 13.12: the window's
	 *  last frame went solid dark, 7 times of 7, because the dark fill came back a moment before the window went). */
	private closing = new WeakSet<Document>();
	/** The native window each window this part opened got (Electron's window id), told by Electron as it was made: the
	 *  window is found by it, not by its title or its place on the screen (Codex 15.12, п. 7). */
	private nativeOf = new WeakMap<Window, number>();

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		if (doc === mainDoc()) {
			this.onMain(undo);
			return;
		}
		const modal = doc.body.classList.contains("is-popout-modal");
		if (!modal && !(doc.body.classList.contains(NOTES_WINDOW) && notesOn())) return;
		// Opened without a frame by us a moment ago: the window has no fill of its own, so the theme's picture must go at once.
		if ((doc.defaultView && this.frameless.has(doc.defaultView)) || doc.documentElement.classList.contains(CLEAR_CLASS)) {
			doc.body.classList.add(CLEAR_CLASS);
		}
		// Taken away again whatever happens below (Codex and DeepSeek 15.12, п. 8: the class stayed when the window was
		// not reached); a window that is closing keeps it to its last frame.
		undo(() => {
			if (this.closing.has(doc)) return;
			doc.body.classList.remove(CLEAR_CLASS);
			doc.documentElement.classList.remove(CLEAR_CLASS);
		});
		// A window that is closing keeps its see-through fill to the end (its last frame must not go dark).
		const marks = doc.defaultView;
		if (marks) {
			const onLeave = () => this.closing.add(doc);
			marks.addEventListener("beforeunload", onLeave);
			undo(() => marks.removeEventListener("beforeunload", onLeave));
		}
		const pw = doc.defaultView;
		if (pw) {
			// Maximised: the theme drops the room for the shadow (stand 13.12: the 16 px strip looked dirty on a full screen).
			const fit = () => doc.body.classList.toggle(MAX_CLASS, fillsScreen(pw.outerWidth, pw.outerHeight, pw.screen.availWidth, pw.screen.availHeight));
			fit();
			pw.addEventListener("resize", fit);
			undo(() => {
				pw.removeEventListener("resize", fit);
				doc.body.classList.remove(MAX_CLASS);
			});
		}
		// The window's own cross closes it at once; with no Windows frame there is no Windows move either, so it goes
		// through the settings' close, which plays the theme's closing move first (see onMain).
		const setting = (this.ctx.app as unknown as { setting?: SettingInner }).setting;
		// A window of notes: the cross waits for the theme's closing move, then is pressed again and let through.
		let passing = false;
		this.listen(doc, undo, "click", (e) => {
			const t = e.target as Element | null;
			const cross = t && typeof t.closest === "function" ? t.closest(".titlebar .mod-close") : null;
			if (!cross || passing) return;
			if (!doc.body.classList.contains(CLEAR_CLASS) || lessMotion(doc)) return;
			if (modal) {
				if (typeof setting?.close !== "function") return;
				e.preventDefault();
				e.stopPropagation();
				setting.close();
				return;
			}
			if (doc.body.classList.contains(LEAVING_CLASS)) return;
			e.preventDefault();
			e.stopPropagation();
			this.closing.add(doc);
			doc.body.classList.add(LEAVING_CLASS);
			// The main window's timer: a closing window may never run its own. Taken away with the part: the plugin turned
			// off meanwhile presses nothing (Codex 15.12, п. 9); the window then closes by its cross as Obsidian has it.
			const press = window.setTimeout(() => {
				pressTimers.delete(press);
				passing = true;
				try {
					(cross as HTMLElement).click();
				} finally {
					passing = false;
				}
			}, foldTimes(doc).out);
			pressTimers.add(press);
		});
		const pressTimers = new Set<number>();
		undo(() => {
			for (const id of pressTimers) window.clearTimeout(id);
			pressTimers.clear();
			doc.body.classList.remove(LEAVING_CLASS);
		});
		const remote = remoteModule();
		const all = remote?.BrowserWindow?.getAllWindows;
		if (!all) return;
		const win = doc.defaultView;
		if (!win) return;
		let stopped = false;
		let found: NativeWindow | null = null;
		let oldFill = "";
		let oldMaterial = false;
		let oldTitle = doc.title;
		const mark = `lgs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
		const giveTitle = () => {
			if (doc.title === mark) doc.title = oldTitle;
		};
		let stopDrag: (() => void) | null = null;
		const startDrag = (w: NativeWindow) => {
			stopDrag = this.ownDrag(doc, win, w, remote, modal ? settingsStrip(doc) : tabStrip(doc));
		};
		let tries = 0;
		let timer = 0;
		const look = () => {
			timer = 0;
			if (stopped) return;
			let list: NativeWindow[] = [];
			try {
				list = all();
			} catch {
				list = [];
			}
			const i = markedWindow(
				list.map((w) => {
					try {
						return w.getTitle();
					} catch {
						return "";
					}
				}),
				mark,
			);
			// Obsidian names a window after its view as soon as the view is there (a graph: «Граф») and the mark is gone (stand
			// 13.12: the graph's window was not found 3 times of 3): the window is also found by its place and size on the screen.
			// The window Electron told of when this part opened it: found by its id first.
			const id = this.nativeOf.get(win);
			const byId = id === undefined ? -1 : list.findIndex((w) => w.id === id);
			const at = byId >= 0 ? byId : i < 0 ? sameBounds(list, win) : i;
			if (at < 0) {
				if (doc.title !== mark) {
					oldTitle = doc.title;
					doc.title = mark;
				}
				if (++tries < 20) timer = win.setTimeout(look, 50);
				else giveTitle();
				return;
			}
			giveTitle();
			const w = list[at];
			if (!w) return;
			try {
				const was = w.id !== undefined ? this.firstFill.get(w.id) : undefined;
				if (w.id !== undefined) this.firstFill.delete(w.id);
				oldFill = was ?? w.getBackgroundColor();
				if (oldFill === SEE_THROUGH) oldFill = "";
				// Windows 11 puts its own dark backdrop (#202020 on the stand) under a see-through fill of a fresh window;
				// material "none" takes it away (stand 13.12: without it the gap between the sheets stays dark grey).
				if (w.setBackgroundMaterial) {
					w.setBackgroundMaterial("none");
					oldMaterial = true;
				}
				w.setBackgroundColor(SEE_THROUGH);
				found = w;
				doc.body.classList.add(CLEAR_CLASS);
				startDrag(w);
			} catch {
				found = null;
			}
		};
		doc.title = mark;
		timer = win.setTimeout(look, 0);
		undo(() => {
			stopped = true;
			if (timer) win.clearTimeout(timer);
			stopDrag?.();
			stopDrag = null;
			giveTitle();
			const w = found;
			found = null;
			if (this.closing.has(doc)) return;
			doc.body.classList.remove(CLEAR_CLASS);
			// The mark window.open puts on <html> for the first frame goes too (Codex 14.12, п. 13).
			doc.documentElement.classList.remove(CLEAR_CLASS);
			if (!w) return;
			try {
				if (w.isDestroyed()) return;
				// Obsidian's own fill of a new window when the one from before is not known (dark #101012, light #E2E3E8).
				w.setBackgroundColor(oldFill || (doc.body.classList.contains("theme-light") ? "#E2E3E8" : "#101012"));
				// Electron's own backdrop of a window, the one it had before (Codex 15.12, п. 8).
				if (oldMaterial) w.setBackgroundMaterial?.("auto");
			} catch {
				// the window is already gone
			}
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
		let drag: { wx: number; wy: number; sx: number; sy: number; id: number; k: number } | null = null;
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
		let mx = 0;
		let my = 0;
		const place = () => {
			frame = 0;
			if (!drag || w.isDestroyed()) return;
			// A press without a move (the first press of a double one) leaves the window where it is: before, it was put
			// on the 4 px grid here, and the double press then brought it back there (stand 13.12: 318,106 → 320,108).
			if (mx === drag.sx && my === drag.sy) return;
			const [tx, ty] = dragTo(drag.wx, drag.wy, drag.sx, drag.sy, mx, my);
			const k = drag.k;
			const x = exactDip(tx, k);
			const y = exactDip(ty, k);
			const [width, height] = size;
			try {
				if (width && height) {
					placedAt = Date.now();
					w.setBounds({ x, y, width, height });
				}
			} catch {
				drag = null;
			}
		};
		const onMove = (e: PointerEvent) => {
			if (drag) {
				mx = e.screenX;
				my = e.screenY;
				if (!frame) frame = win.requestAnimationFrame(place);
				return;
			}
			body.classList.toggle(DRAG_HOT_CLASS, free(e));
		};
		const onDown = (e: PointerEvent) => {
			if (e.button !== 0 || !free(e)) return;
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
			drag = { wx: sx0, wy, sx: e.screenX, sy: e.screenY, id: e.pointerId, k };
			mx = e.screenX;
			my = e.screenY;
			const t = e.target as Element | null;
			try {
				t?.setPointerCapture?.(e.pointerId);
			} catch {
				// no capture: moving still follows while the mouse is over the window
			}
			e.preventDefault();
		};
		const onUp = (e: PointerEvent) => {
			if (!drag || e.pointerId !== drag.id) return;
			if (frame) {
				win.cancelAnimationFrame(frame);
				frame = 0;
			}
			mx = e.screenX;
			my = e.screenY;
			place();
			const k = drag.k;
			drag = null;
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
				w.setBounds({ x: exactDip(b.x, k), y: exactDip(b.y, k), width: exactDip(b.width, k), height: exactDip(b.height, k) });
				halved = true;
			} catch {
				// the window is gone
			}
		};
		const onDouble = (e: MouseEvent) => {
			if (!strip(e)) return;
			try {
				if (w.isMaximized()) {
					w.unmaximize();
					const b = before;
					before = null;
					if (b) {
						placedAt = Date.now();
						placeExact(w, b);
						// Windows ends its restore after us (stand 13.12: 910×710 instead of 907×707, or 2 px aside): once it
						// is done, the place and size from before are put again.
						if (again) win.clearTimeout(again);
						again = win.setTimeout(() => {
							again = 0;
							if (w.isDestroyed() || w.isMaximized()) return;
							placedAt = Date.now();
							placeExact(w, b);
						}, 350);
					}
				} else {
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
		doc.addEventListener("pointermove", onMove, opts);
		doc.addEventListener("pointerdown", onDown, opts);
		doc.addEventListener("pointerup", onUp, opts);
		doc.addEventListener("pointercancel", onUp, opts);
		doc.addEventListener("dblclick", onDouble, opts);
		doc.documentElement.addEventListener("mouseleave", onLeave);
		win.addEventListener("resize", onResize);
		body.classList.add(OWN_DRAG_CLASS);
		return () => {
			doc.removeEventListener("pointermove", onMove, opts);
			doc.removeEventListener("pointerdown", onDown, opts);
			doc.removeEventListener("pointerup", onUp, opts);
			doc.removeEventListener("pointercancel", onUp, opts);
			doc.removeEventListener("dblclick", onDouble, opts);
			doc.documentElement.removeEventListener("mouseleave", onLeave);
			win.removeEventListener("resize", onResize);
			if (frame) win.cancelAnimationFrame(frame);
			if (again) win.clearTimeout(again);
			drag = null;
			body.classList.remove(OWN_DRAG_CLASS, DRAG_HOT_CLASS);
		};
	}

	/**
	 * In the main window: when Obsidian opens its settings window (Modal.open of app.setting, internal, checked before use),
	 * the window.open Obsidian calls inside that very call gets "transparent=yes": Windows then draws no frame — no grey line across the
	 * gap between the sheets, no corners of its own, no shadow (the theme draws its own under the sheets). Closing
	 * (Modal.close: the cross, Esc) waits for the theme's closing move (--lg-fold-out) first. If Obsidian ever opens the
	 * window another way, it simply keeps its frame.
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
		const during = (fn: () => unknown): unknown => {
			if (opening++ === 0) claimed = false;
			try {
				return fn();
			} finally {
				opening--;
			}
		};
		let leaving = false;
		// A close of the settings that waits for the theme's closing move: done at once when the part is taken away.
		let pendingClose: { timer: number; run: () => void } | null = null;
		// Obsidian gives the new window its own fill (#101012 dark, #E2E3E8 light) whatever the features say: stand 13.12,
		// one frame (50–150 ms) of a solid box before the part reached the window. Electron tells of the window as soon as it
		// is made: its fill goes see-through there, long before the window's page is loaded.
		const app = remote.app;
		let created: Created | null = null;
		let createdTimer = 0;
		// The page window the last claimed window.open gave, and the native window Electron told of for it: matched up
		// whichever comes first.
		let child: Window | null = null;
		let nativeId: number | null = null;
		const pair = () => {
			if (child && nativeId !== null) part.nativeOf.set(child, nativeId);
		};
		const unCreated = () => {
			if (createdTimer) window.clearTimeout(createdTimer);
			createdTimer = 0;
			if (created) {
				try {
					app?.removeListener?.("browser-window-created", created);
				} catch {
					// main process gone
				}
			}
			created = null;
		};
		const watchCreated = () => {
			if (typeof app?.on !== "function" || typeof app.removeListener !== "function") return;
			unCreated();
			// Only the window this very window.open made: its opener is the main window's page (Electron says so); one window.
			const mine = remote.getCurrentWindow?.()?.webContents?.mainFrame;
			const fn: Created = (_e, w) => {
				// A listener of an earlier call that was not taken away in time does nothing (Codex 0.4.0, п. 4).
				if (created !== fn) return;
				try {
					const by = w.webContents?.opener;
					if (!mine || !by || by.processId !== mine.processId || by.routingId !== mine.routingId) return;
				} catch {
					return;
				}
				unCreated();
				if (w.id !== undefined) {
					nativeId = w.id;
					pair();
				}
				try {
					if (w.id !== undefined) part.firstFill.set(w.id, w.getBackgroundColor());
					w.setBackgroundMaterial?.("none");
					w.setBackgroundColor(SEE_THROUGH);
				} catch {
					// the part sets it again when it reaches the window
				}
			};
			created = fn;
			try {
				app.on("browser-window-created", fn);
			} catch {
				created = null;
				return;
			}
			/* The window is made in the main process and told of a moment later (stand: within 0,1 s). When it is never told
			   of (the window was refused), the listener goes by itself: it never waits for the next window (Codex 0.4.0, п. 4). */
			createdTimer = window.setTimeout(() => {
				createdTimer = 0;
				if (created === fn) unCreated();
			}, 2000);
		};
		// eslint-disable-next-line @typescript-eslint/no-this-alias -- the wrappers below run with Obsidian's own this
		const part = this;
		const noop = () => undefined;
		const unOpen = !hasSetting ? noop : around(setting as unknown as { [k: string]: Fn }, {
			open(next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					return during(() => next.apply(this, a));
				};
			},
			close(next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					const doc = setting?.modalEl?.ownerDocument;
					const win = doc?.defaultView;
					if (leaving) return undefined;
					if (doc && doc !== mainDoc()) part.closing.add(doc);
					if (!doc || !win || win.closed || doc === mainDoc() || !doc.body.classList.contains(CLEAR_CLASS) || lessMotion(doc)) {
						return next.apply(this, a);
					}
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
		const ws = this.ctx.app.workspace as unknown as { [k: string]: unknown };
		const openers: { [k: string]: (next: Fn) => Fn } = {};
		for (const name of ["openPopout", "openPopoutLeaf", "moveLeafToPopout"]) {
			if (typeof ws[name] !== "function") continue;
			openers[name] = (next: Fn) =>
				function (this: unknown, ...a: unknown[]) {
					return notesOn() ? during(() => next.apply(this, a)) : next.apply(this, a);
				};
		}
		const unWs = Object.keys(openers).length ? around(ws as { [k: string]: Fn }, openers) : noop;
		const unWin = around(window as unknown as { [k: string]: Fn }, {
			open(next: Fn) {
				return function (this: unknown, ...a: unknown[]) {
					if (opening > 0 && !claimed && isObsidianOpen(a[0], a[1] === "_blank" ? a[2] : undefined)) {
						claimed = true;
						child = null;
						nativeId = null;
						watchCreated();
						const b = [...a];
						b[2] = withFrameless(b[2]);
						let got: Window | null;
						try {
							got = next.apply(this, b) as Window | null;
						} catch (e) {
							unCreated();
							throw e;
						}
						if (!got) unCreated();
						else {
							part.frameless.add(got);
							child = got;
							pair();
						}
						// The theme's picture must not show for a moment before the plugin reaches the new window.
						try {
							got?.document?.documentElement?.classList.add(CLEAR_CLASS);
						} catch {
							// not reachable: the window simply shows its first frame as before
						}
						return got;
					}
					return next.apply(this, a);
				};
			},
		});
		undo(() => {
			unCreated();
			unWin();
			unWs();
			unOpen();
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

/** The one native window at the place and of the size of this page's window (-1 when none or more than one). */
function sameBounds(list: readonly NativeWindow[], win: Window): number {
	const hits: number[] = [];
	list.forEach((w, k) => {
		try {
			const [x, y] = w.getPosition();
			const [cw, ch] = w.getSize();
			if (x === win.screenX && y === win.screenY && cw === win.outerWidth && ch === win.outerHeight) hits.push(k);
		} catch {
			// a window that is going
		}
	});
	return hits.length === 1 ? hits[0] : -1;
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
