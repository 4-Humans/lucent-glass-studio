/**
 * Part «Окна, палитра, меню на компьютере 350/250» (was the trial insert pc-pop-motion.js, 08.12 п. 31).
 * Owner 08.12 22:13: «Да, 350 / 250 как на телефоне». On a computer Obsidian does not move windows and menus at all,
 * so this part moves them itself (on the phone the sheet part changes Obsidian's own moves).
 *
 * - A window (.modal, also «Изменить цвет» and plugin windows) and the command palette (.prompt): fade in and rise 16 px;
 *   the dimming (.modal-bg) linear in the same time.
 * - A menu and a submenu (.menu): fade in and grow from 96 % at the point of the click (a submenu: from its row).
 * - The graph settings panel (.graph-controls): fade in and grow from 96 % from its top right corner (the ⚙ button);
 *   leaving by «×»: fades out in 250 ms, then Obsidian closes it.
 * - Leaving: Obsidian takes windows and menus out of the page at once; a copy nobody can touch takes their place and
 *   leaves in 250 ms.
 * - п. 31а: a window opened from a menu item appears only after the menu has left: «menu 250 → window 350».
 * Opening 350 ms cubic-bezier(.33,1,.68,1), leaving 250 ms ease-in; the theme's --lg-fold-in / --lg-fold-out;
 * «Меньше движения» — at once. Only moves, scale and opacity (rule 22); nothing inside moves (rule 21).
 * Computer only (body without is-mobile); it runs in every window, the separate settings window included.
 */
import { EASE_IN_MOTION, EASE_OUT_MOTION, Part, asElement, asHTMLElement, foldTimes, isMobileBody, lessMotion, type Where } from "../core/part";

const LEAVING = "lg-pop-leaving";

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

/** Pure: transform-origin at the pointer, kept inside the element's box. */
export function originAt(px: number | null, py: number | null, r: { left: number; top: number; width: number; height: number }): string {
	if (px === null || py === null || !r.width) return "top left";
	return `${clamp(px - r.left, 0, r.width).toFixed(0)}px ${clamp(py - r.top, 0, r.height).toFixed(0)}px`;
}

export class PopMotion extends Part {
	readonly id = "pop-motion";
	readonly where: Where = "desktop";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win || isMobileBody(doc.body)) return;
		const times = () => foldTimes(doc);
		const less = () => lessMotion(doc);
		let px: number | null = null;
		let py: number | null = null;
		const ptr = (e: MouseEvent) => {
			px = e.clientX;
			py = e.clientY;
		};
		this.listen(doc, undo, "pointerdown", ptr);
		this.listen(doc, undo, "contextmenu", ptr);
		this.listen(doc, undo, "pointermove", ptr, { capture: true, passive: true });

		const showMenu = (el: HTMLElement) => {
			if (less()) return;
			const to = originAt(px, py, el.getBoundingClientRect());
			el.animate([{ opacity: 0, transform: "scale(.96)", transformOrigin: to }, { opacity: 1, transform: "none", transformOrigin: to }], {
				duration: times().in,
				easing: EASE_IN_MOTION,
			});
		};
		// п. 31а: how long the leaving copy of a menu or window still runs — a new window waits for it.
		const leftMs = () => {
			let r = 0;
			doc.querySelectorAll("." + LEAVING).forEach((c) => {
				for (const a of c.getAnimations({ subtree: true })) {
					if (a.playState !== "running") continue;
					const t = a.effect?.getComputedTiming();
					if (t && typeof t.endTime === "number" && isFinite(t.endTime)) r = Math.max(r, t.endTime - Number(a.currentTime ?? 0));
				}
			});
			return Math.max(0, Math.round(r));
		};
		// The last window opened: when a menu leaves right after it (Obsidian opens the window first, then hides the menu), open it again later.
		let last: { c: Element; t: number; an: Animation[] } | null = null;
		const showModal = (c: Element, wait?: number) => {
			if (less()) return;
			const d = times().in;
			const w = wait ?? leftMs();
			const bg = c.querySelector(":scope > .modal-bg");
			const m = c.querySelector(":scope > .modal, :scope > .prompt");
			const an: Animation[] = [];
			if (bg) an.push(bg.animate([{ opacity: 0 }, {}], { duration: d, delay: w, easing: "linear", fill: "backwards" }));
			if (m) an.push(m.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], { duration: d, delay: w, easing: EASE_IN_MOTION, fill: "backwards" }));
			last = { c, t: win.performance.now(), an };
		};
		const copies = new Set<Element>();
		// Leaving: a copy in place of what Obsidian took away.
		const leave = (n: Element, parent: Node, next: Node | null) => {
			if (less() || !parent.isConnected) return;
			const c = n.cloneNode(true) as HTMLElement;
			const src = n.querySelectorAll("input,textarea");
			const dst = c.querySelectorAll("input,textarea");
			src.forEach((s, i) => {
				const to = dst[i];
				if (to && "value" in to && "value" in s) (to as HTMLInputElement).value = (s as HTMLInputElement).value;
			});
			c.classList.add(LEAVING);
			// .lg-pop-leaving takes no touches (styles.css).
			c.inert = true;
			c.setAttribute("aria-hidden", "true");
			parent.insertBefore(c, next && next.parentNode === parent ? next : null);
			copies.add(c);
			const d = times().out;
			let a: Animation;
			if (c.classList.contains("menu")) {
				const to = originAt(px, py, c.getBoundingClientRect());
				a = c.animate([{ opacity: 1, transform: "none", transformOrigin: to }, { opacity: 0, transform: "scale(.96)", transformOrigin: to }], { duration: d, easing: EASE_OUT_MOTION, fill: "forwards" });
			} else {
				const bg = c.querySelector(":scope > .modal-bg");
				const m = c.querySelector(":scope > .modal, :scope > .prompt");
				if (bg) bg.animate([{}, { opacity: 0 }], { duration: d, easing: "linear", fill: "forwards" });
				a = (m ?? c).animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(16px)" }], { duration: d, easing: EASE_OUT_MOTION, fill: "forwards" });
			}
			const gone = () => {
				c.remove();
				copies.delete(c);
			};
			a.onfinish = a.oncancel = gone;
			// Without the part the copy goes at once (Part.later never runs then): see the part's undo.
			if (!this.later(win, gone, d + 400)) gone();
			if (last && last.c !== n && last.c.isConnected && win.performance.now() - last.t < 150) {
				last.an.forEach((x) => x.cancel());
				showModal(last.c, d);
			}
		};
		const isMenu = (n: Node): n is HTMLElement => !!asHTMLElement(n) && (n as HTMLElement).classList.contains("menu") && !(n as HTMLElement).classList.contains(LEAVING);
		const isModal = (n: Node): n is HTMLElement => !!asHTMLElement(n) && (n as HTMLElement).classList.contains("modal-container") && !(n as HTMLElement).classList.contains(LEAVING);
		undo(
			this.ctx.observer.onBodyChildren(doc, (list) => {
				if (isMobileBody(doc.body)) return;
				// Leaves first, then arrivals: a new window sees the leaving copy and waits for it (п. 31а).
				for (const m of list) for (const n of Array.from(m.removedNodes)) if (isMenu(n) || isModal(n)) leave(n, m.target, m.nextSibling);
				for (const m of list)
					for (const n of Array.from(m.addedNodes)) {
						if (isMenu(n)) showMenu(n);
						else if (isModal(n)) showModal(n);
					}
			}),
		);
		undo(
			this.ctx.observer.onWorkspaceClass(doc, (target, oldClass) => {
				if (!target.classList.contains("graph-controls") || isMobileBody(doc.body)) return;
				const was = oldClass.split(/\s+/).includes("is-close");
				if (was && !target.classList.contains("is-close") && !less()) {
					target.animate([{ opacity: 0, transform: "scale(.96)", transformOrigin: "top right" }, { opacity: 1, transform: "none", transformOrigin: "top right" }], {
						duration: times().in,
						easing: EASE_IN_MOTION,
					});
				}
			}),
		);
		// The graph settings panel leaving by «×».
		let own = false;
		const closing = new WeakSet<Element>();
		this.listen(doc, undo, "click", (e) => {
			if (own || less() || isMobileBody(doc.body)) return;
			const btn = asHTMLElement(asElement(e.target)?.closest(".graph-controls-button.mod-close"));
			if (!btn) return;
			const p = btn.closest(".graph-controls");
			if (!p || p.classList.contains("is-close") || +win.getComputedStyle(p).opacity < 0.05) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			if (closing.has(p)) return;
			closing.add(p);
			const a = p.animate([{ opacity: 1, transform: "none", transformOrigin: "top right" }, { opacity: 0, transform: "scale(.96)", transformOrigin: "top right" }], {
				duration: times().out,
				easing: EASE_OUT_MOTION,
				fill: "forwards",
			});
			a.onfinish = () => {
				own = true;
				try {
					btn.click();
				} finally {
					own = false;
				}
				a.cancel();
				closing.delete(p);
				p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: times().in, easing: EASE_IN_MOTION });
			};
		});
		undo(() => {
			for (const c of copies) c.remove();
			copies.clear();
		});
	}
}
