/**
 * Part «Быстрый переключатель вкладок» (was the trial insert phone-tabswitch-fast.js, 07.12 06:59, screen 5; owner:
 * «пауза при открытии переключателя вкладок — давай попробуем убрать»). Phone and tablet (the mobile app).
 *
 * How Obsidian does it (1.15.1, mobileTabSwitcher.show): on the tap body gets is-screenshotting, 16 ms later the app
 * takes a screenshot of the current tab (Capacitor App.takeScreenshot → <appId>/tab-preview/leaf-<id>.png) and only
 * then shows the switcher. With our theme the shot takes ≈ 470 ms (stock ≈ 80): the phone redraws all the glass and the
 * app freezes meanwhile.
 *  - The switcher opens at once, without the shot. The tab's shot is taken beforehand: when something changed (tab,
 *    scroll, edit, theme) and the finger has touched nothing for 1.5 s, not more often than every 8 s, only when nothing
 *    lies over the tab. The preview in an open switcher is replaced by the fresh one. The same app call, the same file.
 *    The bottom menu is not in the frame.
 *  - Graph previews (owner 07:08): the graph's canvas is drawn by the GPU (WebGL) and is not in the phone's screenshot,
 *    so the preview was empty. Before shooting a graph tab the part takes the canvas's picture in the same frame and
 *    lays it over the shot in the canvas's place (glass, Legend and buttons stay as on screen), and keeps it for that
 *    tab. Inactive graph tabs keep the picture from last time. Pictures live in memory until Obsidian restarts.
 */
import { around } from "monkey-around";
import { Part, elIn, type Where } from "../core/part";

const IDLE = 1500;
const GAP = 8000;
const K = 2; // the graph picture's scale

/** Pure: the shot is due — something changed, nothing is being shot, the finger rested 1.5 s, the last shot 8 s ago. */
export function shotDue(dirty: boolean, busy: boolean, now: number, lastInput: number, lastShot: number): boolean {
	return dirty && !busy && now - lastInput > IDLE && now - lastShot > GAP;
}

/** Pure: the shot's rectangle, cut above the bottom menu (4 px over it) when the menu lies inside the view. */
export function shotRect(
	r: { left: number; top: number; width: number; bottom: number },
	nav: { top: number; height: number } | null,
): { x: number; y: number; width: number; height: number } {
	let bottom = r.bottom;
	if (nav && nav.height > 0 && nav.top < bottom && nav.top > r.top + 40) bottom = nav.top - 4;
	return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(bottom - r.top) };
}

interface Preview {
	previewImgEl?: HTMLImageElement;
}
interface Switcher {
	show: (...a: unknown[]) => unknown;
	render: (...a: unknown[]) => unknown;
	isVisible?: boolean;
	tabPreviews?: Map<string, Preview>;
	cacheDir?: string;
}
interface Pixi {
	view?: HTMLCanvasElement;
	canvas?: HTMLCanvasElement;
	stage?: unknown;
	render(stage: unknown): void;
}
interface LeafLike {
	id: string;
	view?: {
		containerEl: HTMLElement;
		contentEl?: HTMLElement;
		getViewType?: () => string;
		renderer?: { px?: Pixi };
	};
}
interface Ws {
	getMostRecentLeaf: (...a: unknown[]) => LeafLike | null;
}
interface Shooter {
	takeScreenshot?: (o: { path: string; rect: { x: number; y: number; width: number; height: number } }) => Promise<unknown>;
}

export class TabSwitch extends Part {
	readonly id = "tab-switch";
	readonly where: Where = "mobile";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const app = this.ctx.app as unknown as { mobileTabSwitcher?: Switcher; appId?: string };
		const ts = app.mobileTabSwitcher;
		const cap = (win as unknown as { Capacitor?: { Plugins?: { App?: Shooter } } }).Capacitor?.Plugins?.App;
		if (!ts || !cap?.takeScreenshot) return; // not the mobile app
		const take = cap.takeScreenshot.bind(cap);
		const ws = this.ctx.app.workspace as unknown as Ws;
		const B = doc.body;
		const now = () => win.performance.now();
		const st = { dirty: true, lastInput: 0, lastShot: 0, busy: false };
		const graphs = new Map<string, string>();

		// Showing without the shot: show() takes the tab to shoot by its first call of getMostRecentLeaf; that one call gets «no tab».
		const unpatch = around(ts as unknown as Record<string, (...a: unknown[]) => unknown>, {
			show(next) {
				return function (this: Switcher, ...a: unknown[]) {
					const orig = ws.getMostRecentLeaf;
					let first = true;
					ws.getMostRecentLeaf = function (this: unknown, ...b: unknown[]) {
						if (first) {
							first = false;
							return null;
						}
						return orig.apply(this, b);
					};
					try {
						return next.apply(this, a);
					} finally {
						ws.getMostRecentLeaf = orig;
					}
				};
			},
			render(next) {
				return function (this: Switcher, ...a: unknown[]) {
					const r = next.apply(this, a);
					try {
						for (const [id, pv] of this.tabPreviews ?? []) {
							const u = graphs.get(id);
							if (u && pv.previewImgEl && pv.previewImgEl.src !== u) pv.previewImgEl.src = u;
						}
					} catch {
						// a preview without its picture yet
					}
					return r;
				};
			},
		});
		undo(unpatch);

		const visible = (d: Element) => {
			const r = d.getBoundingClientRect();
			const cs = win.getComputedStyle(d);
			return r.width > 0 && r.right > 0 && r.left < win.innerWidth && cs.display !== "none" && cs.visibility !== "hidden";
		};
		const safe = () =>
			doc.visibilityState === "visible" &&
			!ts.isVisible &&
			!doc.querySelector("body>.mobile-tab-switcher,.menu,.modal-container,.suggestion-container,.prompt") &&
			!B.classList.contains("is-screenshotting") &&
			!doc.querySelector(".workspace-drawer.is-pinned:not(.is-hidden)") &&
			!Array.from(doc.querySelectorAll(".workspace-drawer")).some(visible);
		/* The app's own shot file, read as a picture (no fetch: nothing here goes to the network, and the catalog's check
		   should not read it so). Its mark: the size and an 8×8 copy of the picture, to see that the app wrote a new one. */
		const fingerprint = async (url: string) => {
			const img = elIn(doc, "img");
			img.src = url;
			await img.decode();
			const c = elIn(doc, "canvas");
			c.width = c.height = 8;
			const x = c.getContext("2d", { willReadFrequently: true });
			x?.drawImage(img, 0, 0, 8, 8);
			const px = x ? Array.from(x.getImageData(0, 0, 8, 8).data).join(".") : "";
			return { img, fp: `${img.naturalWidth}x${img.naturalHeight}:${px}` };
		};

		const shoot = async () => {
			const leaf = ws.getMostRecentLeaf();
			const v = leaf?.view;
			if (!leaf || !v) return;
			const el = v.contentEl && v.contentEl.isShown() ? v.contentEl : v.containerEl;
			const nb = doc.querySelector(".mobile-navbar");
			const rect = shotRect(el.getBoundingClientRect(), nb ? nb.getBoundingClientRect() : null);
			if (rect.width <= 0 || rect.height <= 0) return;
			st.busy = true;
			const file = () => `${ts.cacheDir ?? ""}leaf-${leaf.id}.png?${Date.now()}`;
			try {
				// A graph: its canvas's picture in this same frame.
				let g: { gc: HTMLCanvasElement; x: number; y: number; w: number; h: number; pre: string } | null = null;
				const vt = v.getViewType?.();
				const px = v.renderer?.px;
				if ((vt === "graph" || vt === "localgraph") && px) {
					try {
						const c = px.view ?? px.canvas;
						if (c) {
							px.render(px.stage);
							const cr = c.getBoundingClientRect();
							const gc = elIn(doc, "canvas");
							gc.width = Math.round(cr.width * K);
							gc.height = Math.round(cr.height * K);
							gc.getContext("2d")?.drawImage(c, 0, 0, gc.width, gc.height);
							g = { gc, x: cr.left - rect.x, y: cr.top - rect.y, w: cr.width, h: cr.height, pre: "" };
						}
					} catch {
						g = null;
					}
					if (g) {
						try {
							g.pre = (await fingerprint(file())).fp;
						} catch {
							g.pre = "";
						}
					}
				}
				/* The graph's fingerprint was awaited: the person may have moved to another tab or opened something over it
				   meanwhile. Then no picture is taken: a picture of other content would go to this tab (Codex 0.4.0, п. 7). */
				if (!live || !safe() || ws.getMostRecentLeaf() !== leaf) {
					st.dirty = true;
					return;
				}
				await take({ path: `${app.appId ?? ""}/tab-preview/leaf-${leaf.id}.png`, rect });
				let src = file();
				if (g) {
					// The app writes the file after it answers: wait until the picture changes, then use it.
					let im: HTMLImageElement | null = null;
					for (let i = 0; i < 12 && !im; i++) {
						await sleep(i ? 150 : 120);
						// The part went off while waiting: no more reading or drawing (DeepSeek 15.12, п. 12).
						if (!live) return;
						try {
							const { img, fp } = await fingerprint(file());
							if (g.pre && fp === g.pre && i < 11) continue;
							im = img;
						} catch {
							// not written yet
						}
					}
					if (!im) throw new Error("the shot cannot be read");
					const cc = elIn(doc, "canvas");
					cc.width = Math.round(rect.width * K);
					cc.height = Math.round(rect.height * K);
					const x = cc.getContext("2d");
					x?.drawImage(im, 0, 0, cc.width, cc.height);
					im.src = "";
					x?.drawImage(g.gc, g.x * K, g.y * K, g.w * K, g.h * K);
					src = cc.toDataURL("image/jpeg", 0.88);
					graphs.set(leaf.id, src);
				} else graphs.delete(leaf.id);
				// Pictures of graph tabs that were closed go (Codex 14.12, п. 14); nothing more after the part went off.
				for (const id of [...graphs.keys()]) if (!this.ctx.app.workspace.getLeafById(id)) graphs.delete(id);
				if (!live) return;
				const pv = ts.tabPreviews?.get(leaf.id);
				if (pv?.previewImgEl) pv.previewImgEl.src = src;
			} catch (e) {
				console.error("Lucent Glass Studio: part tab-switch", e);
			} finally {
				st.busy = false;
				st.lastShot = now();
			}
		};

		const tick = () => {
			if (shotDue(st.dirty, st.busy, now(), st.lastInput, st.lastShot) && safe()) {
				st.dirty = false;
				void shoot();
			}
		};
		const touch = () => {
			st.lastInput = now();
		};
		const lift = () => {
			st.dirty = true;
			touch();
		};
		const mark = () => {
			st.dirty = true;
			st.lastInput = Math.max(st.lastInput, now() - IDLE + 400);
		};
		const quiet = { capture: true, passive: true };
		for (const n of ["pointerdown", "pointermove", "touchstart", "keydown"] as const) this.listen(doc, undo, n, touch, quiet);
		this.listen(doc, undo, "scroll", lift, quiet);
		this.listen(doc, undo, "pointerup", lift, quiet);
		let live = true;
		const h = () => {
			if (live) mark();
		};
		const w = this.ctx.app.workspace;
		const refs = [
			w.on("layout-change", h),
			w.on("active-leaf-change", h),
			w.on("file-open", h),
			w.on("editor-change", h),
			w.on("css-change", h),
			w.on("resize", h),
		];
		const iv = win.setInterval(tick, 400);
		undo(() => {
			live = false;
			// The pictures of graph tabs kept for the switcher go with the part (DeepSeek 15.12, п. 12).
			graphs.clear();
			win.clearInterval(iv);
			for (const r of refs) w.offref(r);
		});
	}
}
