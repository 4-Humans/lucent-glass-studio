/**
 * Part «Ящики» (was the trial insert phone-drawer-timing.js, 09.12 16:50, 17:45, 18:00). Phone and tablet.
 *
 * Owner 09.12 16:38–16:45 (both drawers), 17:18–17:23 («the central panel is the main one»), 17:41 (GistWise is not seen
 * on the drawers). Obsidian moves the phone's drawers by code (WAAPI): the note sheet, the bottom menu, the backdrops and
 * the drawer's content with a 413 ms spring with a long tail. Now:
 *  • opening --lg-fold-in (350 ms) cubic-bezier(.33,1,.68,1), closing --lg-fold-out (250 ms) ease-in; the backdrops and
 *    the drawer's content in the same time (linear for the backdrops); a finger drives the drawer itself, after it lets go
 *    the rest goes by these times; «Меньше движения» — at once;
 *  • the note sheet lies above the drawers (the drawer z-index 0 instead of Obsidian's 30): the sheet slides off the drawer
 *    and back onto it with nothing over it; the drawer's glass does not fade, the sheet covers it, then Obsidian hides it;
 *  • what lies in .workspace beside the drawers and must ride with the sheet — GistWise (gistwise-*, lg-gw-*) and anything
 *    with the class lg-rides-sheet (Р4, for «Легенда» and others) — goes with it by the property translate (their own
 *    transform is not touched): during the move (the same animation), under the finger (a copy of the sheet's transform)
 *    and at rest. A closed drawer — no shift.
 *
 * Differences from the insert: it ran on the phone only; the part runs on the tablet too, but the sheet goes above the
 * drawers there only once Obsidian is seen moving the sheet aside (if a tablet's drawer lies over a standing sheet, it stays
 * as Obsidian has it). There Obsidian slides the drawer itself (a 413 ms spring): it goes by the same 350/250 as its
 * backdrop (10.12, the tablet check: the backdrop was gone while the drawer still had 21 % of its way).
 * The z-index rule is the part's own sheet (the plugin may not add a style element).
 */
import type { AnimateArgs } from "../core/hooks";
import { Part, asHTMLElement, EASE_IN_MOTION, EASE_OUT_MOTION, foldTimes, lessMotion, type Where } from "../core/part";

const MOVE = ["mod-root", "mobile-navbar"];
const FADE = ["workspace-drawer-backdrop", "workspace-drawer-navbar-backdrop"];
const INNER = "workspace-drawer-inner";
const UNDER = "lg-drawer-under";
const RULE = `body.${UNDER} .workspace-drawer{z-index:0}`;
const RIDES = /(^|\s)(gistwise-|lg-gw-|lg-rides-sheet(\s|$))/;

/** Pure: the sheet's shift along x from a transform written as translateX(…), translate(…, …) or matrix(…) ("" if none). */
export function shiftX(t: unknown): string {
	const s = typeof t === "string" ? t : "";
	let m = /translateX\(([^)]+)\)/.exec(s) || /translate\(([^,)]+)/.exec(s);
	if (m && m[1]) return m[1].trim();
	m = /matrix\(([^)]+)\)/.exec(s);
	if (m && m[1]) return (parseFloat(m[1].split(",")[4] ?? "") || 0) + "px";
	return "";
}

/** Pure: the riders' keyframes from the sheet's ones (translate along x, offsets kept). */
export function rideFrames(kf: ReadonlyArray<{ transform?: unknown; offset?: number | null }>): Keyframe[] {
	return kf.map((f) => {
		const x = shiftX(f.transform);
		const tr = (x || "0px") + " 0px";
		return f.offset == null ? { translate: tr } : { translate: tr, offset: f.offset };
	});
}

interface Split {
	collapsed?: boolean;
}

export class DrawerTiming extends Part {
	readonly id = "drawer-timing";
	readonly where: Where = "mobile";
	private rides = new Map();

	onload(): void {
		this.register(this.ctx.hooks.onAnimate(30, (a) => this.onAnimate(a), (a, anim) => this.after(a, anim)));
	}

	private mobile(doc: Document): boolean {
		const B = doc.body;
		return B.classList.contains("is-phone") || B.classList.contains("is-tablet");
	}

	private kind(a: AnimateArgs): "move" | "drawer" | "fade" | "inner" | null {
		const el = a.el;
		const cl = el.classList;
		const kf = a.keyframes;
		if (!cl || !this.mobile(el.ownerDocument) || !Array.isArray(kf) || kf.length < 2 || !a.options || typeof a.options !== "object") return null;
		const f0 = kf[0];
		const fl = kf[kf.length - 1];
		if (MOVE.some((c) => cl.contains(c)) && f0.transform !== undefined) {
			return /translateX/.test(String(f0.transform) + String(fl.transform)) ? "move" : null;
		}
		// The tablet: Obsidian slides the drawer itself over a standing sheet — the same times as its backdrop.
		if (cl.contains("workspace-drawer") && f0.transform !== undefined) {
			return /translateX/.test(String(f0.transform) + String(fl.transform)) ? "drawer" : null;
		}
		if (FADE.some((c) => cl.contains(c)) && f0.opacity !== undefined) return "fade";
		if (cl.contains(INNER) && f0.opacity !== undefined) return "inner";
		return null;
	}

	private onAnimate(a: AnimateArgs): KeyframeAnimationOptions | undefined {
		const k = this.kind(a);
		if (!k) return undefined;
		const doc = a.el.ownerDocument;
		const ws = this.ctx.app.workspace as unknown as { leftSplit?: Split; rightSplit?: Split };
		const opening = !(ws.leftSplit?.collapsed && ws.rightSplit?.collapsed);
		// The tablet: the sheet goes above the drawers once Obsidian moves it aside.
		if (k === "move" && opening && a.el.classList.contains("mod-root")) doc.body.classList.add(UNDER);
		const t = foldTimes(doc);
		return {
			...(a.options as KeyframeAnimationOptions),
			duration: lessMotion(doc) ? 0 : opening ? t.in : t.out,
			easing: k === "fade" ? "linear" : opening ? EASE_IN_MOTION : EASE_OUT_MOTION,
		};
	}

	/** GistWise and lg-rides-sheet ride with the sheet during its move. */
	private after(a: AnimateArgs, anim: Animation): void {
		const el = a.el;
		if (this.kind(a) !== "move" || !el.classList.contains("mod-root")) return;
		const doc = el.ownerDocument;
		for (const r of (this.rides.get(doc) as Animation[] | undefined) ?? []) r.cancel();
		const kf = a.keyframes as Array<{ transform?: unknown; offset?: number | null }>;
		const frames = rideFrames(kf);
		const o = a.options as KeyframeAnimationOptions;
		const mine = riders(doc).map((e) => this.ctx.hooks.raw(e, frames, o));
		this.rides.set(doc, mine);
		anim.addEventListener("cancel", () => {
			for (const r of mine) r.cancel();
		});
		anim.addEventListener("finish", () => {
			syncRiders(doc);
			if (!o.fill || o.fill === "none" || o.fill === "auto") for (const r of mine) r.cancel();
		});
	}

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const sheet = new win.CSSStyleSheet();
		sheet.replaceSync(RULE);
		doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
		const phoneMark = () => {
			if (B.classList.contains("is-phone")) B.classList.add(UNDER);
			else if (!B.classList.contains("is-tablet")) B.classList.remove(UNDER);
		};
		phoneMark();
		undo(this.ctx.observer.onWorkspaceClass(doc, phoneMark));

		const root = doc.querySelector(".workspace-split.mod-root");
		const wse = doc.querySelector(".workspace");
		const mo = new win.MutationObserver(() => syncRiders(doc));
		if (root) mo.observe(root, { attributes: true, attributeFilter: ["style"] });
		if (wse) mo.observe(wse, { childList: true });
		syncRiders(doc);
		undo(() => {
			mo.disconnect();
			for (const r of (this.rides.get(doc) as Animation[] | undefined) ?? []) r.cancel();
			this.rides.delete(doc);
			for (const e of riders(doc)) e.setCssProps({ translate: "" });
			B.classList.remove(UNDER);
			doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((x) => x !== sheet);
		});
	}
}

/** What rides with the sheet: GistWise's and lg-rides-sheet children of .workspace. */
function riders(doc: Document): HTMLElement[] {
	const wse = doc.querySelector(".workspace");
	if (!wse) return [];
	return Array.from(wse.children).filter((e) => RIDES.test(typeof e.className === "string" ? e.className : "")) as HTMLElement[];
}

/** At rest and under the finger: the sheet's shift copied to the riders. */
function syncRiders(doc: Document): void {
	const root = asHTMLElement(doc.querySelector(".workspace-split.mod-root"));
	const x = root ? shiftX(root.style.transform) : "";
	const v = x && parseFloat(x) !== 0 ? x + " 0px" : "";
	for (const e of riders(doc)) if (e.style.translate !== v) e.setCssProps({ translate: v });
}
