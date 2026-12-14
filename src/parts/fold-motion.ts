/**
 * Part «Движение групп и папок 350/250, вспышка на касание» (was the trial insert lg-phone-helper.js, 07–08.12).
 *
 * 1. Every group Obsidian opens and closes with its own height animation (Element.animate on the children of a tree
 *    item) takes one time and one curve, on every page: file explorer folders, outline, tags, bookmarks, search and its
 *    matches, backlinks, the local graph panel, the sections of the graph settings, the sections of a base's toolbar
 *    sheet. Opening 350 ms cubic-bezier(.33,1,.68,1), the rows fading in; closing 250 ms ease-in, the rows fading out.
 *    Times are the theme's --lg-fold-in / --lg-fold-out; «Меньше движения» — at once. (Owner 07.12 04:47, 08.12 08:50.)
 * 2. Fast taps: when "open" comes while the longer close is still running, Obsidian removes the rows at the end of the
 *    close although the group is open again. After an opening, if the group is open but its rows are gone, they go back.
 * 3. A notice leaves in 150 ms (Obsidian: 150 on the phone, 120 on the computer); Obsidian's own curve and path.
 * 4. Phone and tablet only: the flash on a tree row restarts on every tap, also on a second tap of the same folder.
 *
 * Not carried over: hiding the drawer's bottom block while the list scrolls — it was switched off in the insert
 * until the owner's word, so it is not in the plugin either.
 */
import { EASE_IN_MOTION, Part, asElement, asHTMLElement, foldTimes, isMobileBody, lessMotion, str, type Where } from "../core/part";
import type { AnimateArgs } from "../core/hooks";

export const FOLD_SELECTOR =
	".nav-folder-children, .tree-item > .tree-item-children, .search-result-file-matches, .bases-toolbar-section > .bases-toolbar-section-content";

const TREE_ROW = ".nav-files-container .tree-item-self";
const ACTIVE_FILE = ".nav-files-container .nav-file-title.is-active";

type Frame = Record<string, unknown>;

/** Pure: a two-frame height animation of Obsidian → ours. null when it is not one we change. */
export function foldFrames(kf: unknown): { frames: Frame[]; opening: boolean } | null {
	if (!Array.isArray(kf) || kf.length !== 2) return null;
	const [a, b] = kf as Frame[];
	if (!a || !b) return null;
	const opening = parseFloat(str(a.height)) === 0;
	return { frames: [{ ...a, opacity: opening ? 0 : 1 }, { ...b, opacity: opening ? 1 : 0 }], opening };
}

/** Pure: Obsidian's two-frame fade-out of a notice. */
export function isNoticeLeaving(kf: unknown): boolean {
	return Array.isArray(kf) && kf.length === 2 && String((kf[1] as Frame | undefined)?.opacity) === "0";
}

export class FoldMotion extends Part {
	readonly id = "fold-motion";
	readonly where: Where = "all";

	onload(): void {
		this.register(this.ctx.hooks.onAnimate(10, (a) => this.onAnimate(a)));
	}

	private onAnimate(a: AnimateArgs): KeyframeAnimationOptions | undefined {
		const el = a.el;
		const opts = a.options;
		if (!opts || typeof opts !== "object") return undefined;
		const doc = el.ownerDocument;
		if (el.matches?.(FOLD_SELECTOR)) {
			const f = foldFrames(a.keyframes);
			if (!f) return undefined;
			a.keyframes = f.frames as Keyframe[];
			const t = foldTimes(doc);
			const duration = lessMotion(doc) ? 0 : f.opening ? t.in : t.out;
			if (f.opening) {
				const item = el.parentElement;
				a.then(() => {
					// Fast taps (п. 2 above): put the rows back if the group is open and Obsidian took them away.
					const w = doc.defaultView;
					if (w)
						this.later(w, () => {
							if (item && item.isConnected && !item.classList.contains("is-collapsed") && !el.isConnected) item.appendChild(el);
						}, duration + 80);
				});
			}
			return { ...opts, duration, easing: f.opening ? EASE_IN_MOTION : "ease-in" };
		}
		if (el.classList?.contains("notice") && isNoticeLeaving(a.keyframes)) {
			return { ...opts, duration: lessMotion(doc) ? 0 : 150 };
		}
		return undefined;
	}

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		this.listen(doc, undo, "click", (e) => {
			if (!isMobileBody(doc.body)) return;
			const row = asElement(e.target)?.closest(TREE_ROW) ?? null;
			if (!row) return;
			this.frame(win, () => {
				for (const x of [row, doc.querySelector(ACTIVE_FILE)]) {
					const el = asHTMLElement(x);
					if (!el) continue;
					// Restart the theme's flash: take the animation off, let the browser see it, give it back.
					el.addClass("lgs-anim-off");
					void el.offsetWidth;
					el.removeClass("lgs-anim-off");
				}
			});
		});
	}
}
