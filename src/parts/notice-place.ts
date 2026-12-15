/**
 * Part «Уведомления над нижним меню» (was the trial insert phone-notice-place.js, 07.12 15:05, п. 52; owner 14:58
 * «давай», 15:02 «норм»). Phone and tablet.
 *
 * The place and look of a notice are the theme's (lg-200): at the bottom, above the bottom menu. This part only decides
 * whether the GistWise button is in the way:
 *  - when a notice appears, it looks whether the collapsed GistWise button is seen (not hidden, and no sheet or panel
 *    over its middle; notices themselves do not count) and lies in the band above the bottom menu where the notices
 *    would stand; the band is as tall as the notices are (0.9.3; it was 60 px, so a tall notice could cover a button
 *    that stood higher). The button of GistWise 1.6.0 is its own element (.gistwise-fab), the older one the panel;
 *  - if so, it puts --lg-ntry-bottom on body: the notice stands above the button, 12 px apart (--size-4-3); if not, the
 *    variable goes and the notice stands above the menu.
 * GistWise's code is not touched.
 *
 * The insert watched the whole body for added notices; Obsidian adds them inside one body child, .notice-container,
 * so the part watches body's children for that container and then the container alone.
 */
import { Part, type Where } from "../core/part";

/**
 * GistWise 1.6.0 and later: the floating button is its own element in .workspace (the collapsed panel is 0 × 0 then);
 * before 1.6.0 the button was the collapsed panel itself. The new one is looked for first.
 */
const BUTTONS = [".gistwise-fab.is-phone:not(.is-gone)", ".gistwise-panel.is-phone.is-collapsed"] as const;
/** Used only while the notices have no height yet (not laid out): a notice of up to two lines above the menu. */
const BAND = 60;

/**
 * Pure: the notice's bottom above a seen button that lies in the band over the menu where the notices stand, or ""
 * for the theme's place. The band is as tall as the notices really are (all of them together, plan 0.9.3 п. 2).
 */
export function noticeLift(button: { top: number; bottom: number } | null, navTop: number, gap: number, innerHeight: number, height: number = BAND): string {
	if (!button) return "";
	const h = height > 0 ? height : BAND;
	const zoneTop = navTop - gap - h;
	if (!(button.bottom > zoneTop && button.top < navTop)) return "";
	// 0.9.3 И1 (Codex 1): a stack that would rise past the top of the screen keeps the theme's place (all its lines read).
	return button.top - gap - h < 0 ? "" : `${innerHeight - button.top + gap}px`;
}

/** The GistWise button that is drawn: the first of BUTTONS with a box that is not empty. */
export function gistwiseButton(doc: Document): HTMLElement | null {
	for (const sel of BUTTONS) {
		const e = doc.querySelector<HTMLElement>(sel);
		if (!e) continue;
		const r = e.getBoundingClientRect();
		if (r.width > 0 && r.height > 0) return e;
	}
	return null;
}

export class NoticePlace extends Part {
	readonly id = "notice-place";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const mobile = () => B.classList.contains("is-phone") || B.classList.contains("is-tablet");

		const fit = () => {
			let lift = "";
			const f = mobile() ? gistwiseButton(doc) : null;
			if (f) {
				const r = f.getBoundingClientRect();
				const cs = win.getComputedStyle(f);
				const nav = doc.querySelector(".mobile-navbar");
				const navTop = nav ? nav.getBoundingClientRect().top : win.innerHeight;
				const gap = parseFloat(win.getComputedStyle(B).getPropertyValue("--size-4-3")) || 12;
				const top = doc.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).filter((e) => !e.closest(".notice-container"))[0];
				const seen = r.width > 0 && cs.visibility !== "hidden" && Number(cs.opacity) > 0.05 && !!top && f.contains(top);
				// The notices' own height, all of them at once (Obsidian stacks them in one container above the menu).
				const notices = doc.body.querySelector(":scope > .notice-container");
				lift = noticeLift(seen ? r : null, navTop, gap, win.innerHeight, notices ? notices.getBoundingClientRect().height : 0);
			}
			B.setCssProps({ "--lg-ntry-bottom": lift });
		};

		let box: Element | null = null;
		let boxObs: MutationObserver | null = null;
		const follow = () => {
			const c = doc.body.querySelector(":scope > .notice-container");
			if (c === box) return;
			boxObs?.disconnect();
			boxObs = null;
			box = c;
			if (!c) return;
			boxObs = new win.MutationObserver((list) => {
				// 0.9.3 И2 (Codex 2): a notice that goes changes the stack's height too, so the lift is counted again.
				for (const m of list)
					for (const n of [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)])
						if (n.nodeType === 1 && (n as Element).classList.contains("notice")) {
							fit();
							return;
						}
			});
			boxObs.observe(c, { childList: true });
		};
		undo(
			this.ctx.observer.onBodyChildren(doc, (list) => {
				for (const m of list)
					for (const n of Array.from(m.addedNodes))
						if (n.nodeType === 1 && (n as Element).classList.contains("notice-container")) {
							follow();
							fit();
							return;
						}
				for (const m of list)
					if (Array.from(m.removedNodes).includes(box as Node)) {
						follow();
						fit();
						return;
					}
			}),
		);
		follow();
		fit();
		undo(() => {
			boxObs?.disconnect();
			B.setCssProps({ "--lg-ntry-bottom": "" });
		});
	}
}
