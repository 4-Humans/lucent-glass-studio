/**
 * Part «Уведомления над нижним меню» (was the trial insert phone-notice-place.js, 07.12 15:05, п. 52; owner 14:58
 * «давай», 15:02 «норм»). Phone and tablet.
 *
 * The place and look of a notice are the theme's (lg-200): at the bottom, above the bottom menu. This part only decides
 * whether the GistWise button is in the way:
 *  - when a notice appears, it looks whether the collapsed GistWise button is seen (not hidden, and no sheet or panel
 *    over its middle; notices themselves do not count) and lies in the band above the bottom menu where the notice
 *    would stand;
 *  - if so, it puts --lg-ntry-bottom on body: the notice stands above the button, 12 px apart (--size-4-3); if not, the
 *    variable goes and the notice stands above the menu.
 * GistWise's code is not touched.
 *
 * The insert watched the whole body for added notices; Obsidian adds them inside one body child, .notice-container,
 * so the part watches body's children for that container and then the container alone.
 */
import { Part, type Where } from "../core/part";

const BUTTON = ".gistwise-panel.is-phone.is-collapsed";
const BAND = 60; // a notice of up to two lines above the menu

/** Pure: the notice's bottom above a seen button that lies in the band over the menu, or "" for the theme's place. */
export function noticeLift(button: { top: number; bottom: number } | null, navTop: number, gap: number, innerHeight: number): string {
	if (!button) return "";
	const zoneTop = navTop - gap - BAND;
	return button.bottom > zoneTop && button.top < navTop ? `${innerHeight - button.top + gap}px` : "";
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
			const f = mobile() ? doc.querySelector<HTMLElement>(BUTTON) : null;
			if (f) {
				const r = f.getBoundingClientRect();
				const cs = win.getComputedStyle(f);
				const nav = doc.querySelector(".mobile-navbar");
				const navTop = nav ? nav.getBoundingClientRect().top : win.innerHeight;
				const gap = parseFloat(win.getComputedStyle(B).getPropertyValue("--size-4-3")) || 12;
				const top = doc.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).filter((e) => !e.closest(".notice-container"))[0];
				const seen = r.width > 0 && cs.visibility !== "hidden" && Number(cs.opacity) > 0.05 && !!top && f.contains(top);
				lift = noticeLift(seen ? r : null, navTop, gap, win.innerHeight);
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
				for (const m of list)
					for (const n of Array.from(m.addedNodes))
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
				for (const m of list) if (Array.from(m.removedNodes).includes(box as Node)) follow();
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
