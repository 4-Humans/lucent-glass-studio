/**
 * Part «Холст: место меню карточки» (were the trial inserts phone-canvas-menu-place.js, 07.12 15:35–16:15, п. 55
 * and п. 57, with the fix of 09.12 for a phone on its side; and pc-canvas-menu-place.js, 08.12). Everywhere.
 *
 * Obsidian always puts the menu of the selected canvas card (.canvas-menu-container) in the middle above the card
 * (owner 07.12 15:28 «сдвигать меню левее, чтобы оно не заходило на столбик», 15:31–15:36 the menu of «Idea» covered
 * the label of the group «Look», 15:32 «меню адаптивное: если сверху загородит, встаёт снизу»). Now the place is:
 *  1) above the card, as Obsidian has it; 2) if it covers something there, under the card (12 px apart, --size-4-3);
 *  3) if that is taken too, to the side, to the nearest free place, first above the card, then under it;
 *  4) if there is none at the side, up above what is in the way on top (a group label and the like), 12 px apart;
 *  5) or down below what is in the way underneath; 6) if there is no place at all, as Obsidian has it; on phone and
 *     tablet it at least keeps 12 px off the bottom menu and inside the canvas (09.12, a phone on its side).
 * It measures what is on screen at each showing, without coordinates or names of cards. The bottom edge is the
 * canvas's edge or the keyboard's. Never covered: the canvas's column of buttons (.canvas-control-group), group labels
 * (.canvas-group-label), file card labels (.canvas-node-label), other cards (not groups), the phone's bottom menu, the
 * canvas's edges (10 px). Between the menu and anything in its way: 12 px.
 * The menu stays by its card: across, at least partly over or under it (for several selected cards, their common
 * frame); down, no further from it than the menu's height and two gaps (plus what it goes round, steps 4–5).
 * The shift is the wrapper's `translate`; Obsidian's place (left/top) is not touched. Recount: when Obsidian places the
 * menu again (selecting, moving and zooming the canvas), when the row of colours (.canvas-submenu) opens or closes
 * (it counts together with the menu, п. 57), and when the window changes size.
 *
 * The inserts watched every change of style and class in the whole body; the part watches the canvas views alone.
 */
import { Part, type Where } from "../core/part";

const EDGE = 10;
const OBSTACLES = ".canvas-control-group,.canvas-group-label,.canvas-node-label";

export interface Box {
	l: number;
	t: number;
	r: number;
	b: number;
	w: number;
	h: number;
}

export interface MenuScene {
	/** The menu (with the open row of colours) where Obsidian put it, without our shift. */
	base: Box;
	/** The selected cards' common frame, or null when none is selected. */
	card: { l: number; t: number; r: number; b: number } | null;
	/** What the menu must not cover. */
	obs: Box[];
	/** The canvas, its bottom at the keyboard's top when the keyboard is open. */
	view: { l: number; t: number; r: number; b: number };
	/** The bottom menu of the phone, for the last resort on phone and tablet; null on the computer. */
	nav: Box[] | null;
	gap: number;
}

const hit = (a: { l: number; t: number; r: number; b: number }, b: { l: number; t: number; r: number; b: number }) =>
	a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** Pure: the menu's shift from Obsidian's place, by the steps above (the inserts' algorithm, unchanged). */
export function menuShift(s: MenuScene): { dx: number; dy: number } {
	const { base, obs, view: vr, gap } = s;
	const sel = s.card !== null;
	const card = s.card ?? { l: base.l, r: base.r, t: base.b, b: base.b };
	const pad = (o: Box) => ({ l: o.l - gap, r: o.r + gap, t: o.t - gap, b: o.b + gap });
	const ok = (dx: number, dy: number, far = 0) => {
		const m = { l: base.l + dx, r: base.r + dx, t: base.t + dy, b: base.b + dy };
		if (m.l < vr.l + EDGE - 0.5 || m.r > vr.r - EDGE + 0.5 || m.t < vr.t + EDGE - 0.5 || m.b > vr.b - EDGE + 0.5) return false;
		if (!(m.l < card.r && m.r > card.l)) return false;
		// By its card: no further than the menu's height and two gaps (plus the height of what it goes round, steps 4–5).
		if (sel && Math.max(card.t - m.b, m.t - card.b, 0) > base.h + 2 * gap + far) return false;
		if (sel && m.t < card.b && m.b > card.t) return false;
		return !obs.some((o) => hit(m, pad(o)));
	};
	const side = (dy: number, far = 0): number | null => {
		const c = [0];
		for (const o of obs) c.push(o.r + gap - base.l, o.l - gap - base.r);
		c.push(card.l - base.l, card.r - base.r);
		c.sort((a, b) => Math.abs(a) - Math.abs(b));
		for (const dx of c) if (ok(dx, dy, far)) return dx;
		return null;
	};
	const near = (m: { l: number; t: number; r: number; b: number }) =>
		obs.filter((o) => o.l < m.r + gap && o.r > m.l - gap && o.t < m.b + gap && o.b > m.t - gap);

	const below = card.b + gap - base.t;
	if (ok(0, 0)) return { dx: 0, dy: 0 };
	if (ok(0, below)) return { dx: 0, dy: below };
	let dx = side(0);
	let dy = 0;
	if (dx === null) {
		dx = side(below);
		dy = below;
	}
	// 4) Up above what is in the way on top, up to 4 steps; on each, first straight, then to the side.
	if (dx === null) {
		let up = 0;
		let far = 0;
		for (let k = 0; k < 4 && dx === null; k++) {
			const h = near({ l: base.l, r: base.r, t: base.t + up, b: base.b + up });
			if (!h.length) break;
			far += Math.max(...h.map((o) => o.b - o.t)) + gap;
			up = Math.min(...h.map((o) => o.t)) - gap - base.b;
			if (ok(0, up, far)) {
				dx = 0;
				dy = up;
			} else {
				const sx = side(up, far);
				if (sx !== null) {
					dx = sx;
					dy = up;
				}
			}
		}
	}
	// 5) Down below what is in the way under the card (a neighbour card, a label), up to 4 steps.
	if (dx === null) {
		let dn = below;
		let far = 0;
		for (let k = 0; k < 4 && dx === null; k++) {
			const h = near({ l: base.l, r: base.r, t: base.t + dn, b: base.b + dn });
			if (!h.length) break;
			far += Math.max(...h.map((o) => o.b - o.t)) + gap;
			dn = Math.max(...h.map((o) => o.b)) + gap - base.t;
			if (ok(0, dn, far)) {
				dx = 0;
				dy = dn;
			} else {
				const sx = side(dn, far);
				if (sx !== null) {
					dx = sx;
					dy = dn;
				}
			}
		}
	}
	if (dx !== null) return { dx, dy };
	// 6) No place anywhere: Obsidian's place; on phone and tablet not over the bottom menu and not past the canvas.
	dy = 0;
	if (s.nav) {
		const lim = Math.min(vr.b - EDGE, ...s.nav.map((o) => o.t - gap));
		if (base.b > lim) dy = Math.max(vr.t + EDGE - base.t, lim - base.b);
	}
	return { dx: 0, dy };
}

/** Pure: the wrapper's translate for a shift ("" for none). */
export function translateOf(dx: number, dy: number): string {
	return dx || dy ? `${Math.round(dx)}px ${Math.round(dy)}px` : "";
}

export class CanvasMenu extends Part {
	readonly id = "canvas-menu";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const mobile = () => B.classList.contains("is-phone") || B.classList.contains("is-tablet");
		// Phone and tablet, or the computer; a window marked is-mobile and neither is left alone, as by the inserts.
		const runs = () => mobile() || !B.classList.contains("is-mobile");

		const box = (e: Element): Box => {
			const r = e.getBoundingClientRect();
			return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
		};
		const parseT = (s: string) => {
			const p = s.trim().split(/\s+/);
			return [parseFloat(p[0] ?? "") || 0, parseFloat(p[1] ?? "") || 0];
		};
		const setShift = (mc: HTMLElement, want: string) => {
			if (mc.style.translate !== want) mc.setCssProps({ translate: want });
		};

		const place = (mc: HTMLElement) => {
			if (!runs()) return;
			const view = mc.closest(".view-content");
			const menu = mc.querySelector(".canvas-menu");
			if (!view || !menu) return;
			const [cx, cy] = parseT(mc.style.translate);
			const m0 = box(menu);
			const sub = menu.querySelector(".canvas-submenu");
			if (sub) {
				// The open row of colours counts together with the menu.
				const u = box(sub);
				if (u.w) {
					m0.l = Math.min(m0.l, u.l);
					m0.r = Math.max(m0.r, u.r);
					m0.t = Math.min(m0.t, u.t);
					m0.b = Math.max(m0.b, u.b);
					m0.w = m0.r - m0.l;
					m0.h = m0.b - m0.t;
				}
			}
			// A hidden menu keeps no shift (the inserts meant this, but a comment swallowed the check).
			if (!m0.w) {
				setShift(mc, "");
				return;
			}
			const base: Box = { l: m0.l - cx, r: m0.r - cx, t: m0.t - cy, b: m0.b - cy, w: m0.w, h: m0.h };
			const gap = parseFloat(win.getComputedStyle(B).getPropertyValue("--size-4-3")) || 12;
			const vr = box(view);
			const vv = win.visualViewport;
			if (vv) vr.b = Math.min(vr.b, vv.offsetTop + vv.height); // the keyboard
			const selEls = Array.from(view.querySelectorAll(".canvas-node.is-selected,.canvas-node.is-focused"));
			const sel = selEls.map(box);
			const card = sel.length
				? {
						l: Math.min(...sel.map((s) => s.l)),
						r: Math.max(...sel.map((s) => s.r)),
						t: Math.min(...sel.map((s) => s.t)),
						b: Math.max(...sel.map((s) => s.b)),
					}
				: null;
			const navs = Array.from(doc.querySelectorAll(".mobile-navbar")).map(box);
			const obs = Array.from(view.querySelectorAll(OBSTACLES))
				.concat(Array.from(view.querySelectorAll(".canvas-node:not(.canvas-node-group)")).filter((e) => !selEls.includes(e)))
				.map(box)
				.concat(navs)
				.filter((o) => o.w && o.h);
			const { dx, dy } = menuShift({
				base,
				card,
				obs,
				view: vr,
				nav: mobile() ? navs.filter((o) => o.w && o.h) : null,
				gap,
			});
			setShift(mc, translateOf(dx, dy));
		};
		const all = () => {
			for (const mc of Array.from(doc.querySelectorAll<HTMLElement>(".canvas-menu-container"))) place(mc);
		};
		// The menu is drawn after its style changes: measure again two frames later.
		let raf = 0;
		const later = () => {
			win.cancelAnimationFrame(raf);
			raf = win.requestAnimationFrame(() => {
				raf = win.requestAnimationFrame(all);
			});
		};
		const isEl = (n: Node): n is Element => n.nodeType === 1;
		const onChange = (list: MutationRecord[]) => {
			for (const m of list) {
				const e = m.target;
				if (isEl(e) && e.classList.contains("canvas-menu-container")) {
					place(e as HTMLElement);
					later();
				} else if (m.type === "childList") {
					for (const n of Array.from(m.addedNodes))
						if (
							isEl(n) &&
							(n.classList.contains("canvas-menu-container") ||
								n.classList.contains("canvas-submenu") ||
								n.querySelector(".canvas-menu-container"))
						) {
							all();
							later();
						}
				}
				if (m.type === "childList" && Array.from(m.removedNodes).some((n) => isEl(n) && n.classList.contains("canvas-submenu"))) {
					all();
					later();
				}
			}
		};

		// One observer per canvas view, found again when the layout or the leaves change.
		const views = new Map<Element, MutationObserver>();
		const scan = () => {
			for (const [v, mo] of views)
				if (!v.isConnected) {
					mo.disconnect();
					views.delete(v);
				}
			for (const v of Array.from(doc.querySelectorAll('.workspace-leaf-content[data-type="canvas"] > .view-content'))) {
				if (views.has(v)) continue;
				const mo = new win.MutationObserver(onChange);
				mo.observe(v, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
				views.set(v, mo);
			}
		};
		// Class changes inside the workspace come by the hundred while typing (the editor's own classes): look once a frame
		// (Codex 14.12, п. 12).
		let scanRaf = 0;
		undo(
			this.ctx.observer.onWorkspaceClass(doc, () => {
				if (!scanRaf)
					scanRaf = win.requestAnimationFrame(() => {
						scanRaf = 0;
						scan();
					});
			}),
		);
		undo(() => win.cancelAnimationFrame(scanRaf));
		this.onWorkspace(undo, "layout-change", () => {
			scan();
			all();
		});
		win.addEventListener("resize", all);
		undo(() => win.removeEventListener("resize", all));
		scan();
		all();
		undo(() => {
			win.cancelAnimationFrame(raf);
			for (const mo of views.values()) mo.disconnect();
			views.clear();
			for (const mc of Array.from(doc.querySelectorAll<HTMLElement>(".canvas-menu-container"))) mc.setCssProps({ translate: "" });
		});
	}
}
