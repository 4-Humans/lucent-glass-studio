/**
 * Part «Поле над клавиатурой» (was the trial insert phone-field-above-keyboard.js, 08.12 02:12–02:41, п. 126;
 * «Стандарты темы», rule 17). Phone and tablet.
 *
 * In a window (settings and others) the keyboard lies over the window and the window does not know it: a field at the
 * bottom of the page stayed under the keyboard, the page already scrolled to its end.
 *  - The focused field (text, number, search, multi-line) rises with its setting row above the keyboard, 12 px apart
 *    (--size-4-3). The list inside the window scrolls, the window itself stays. When the list cannot scroll that far,
 *    it gets a temporary bottom padding of exactly what is missing. The keyboard's top: the window height minus
 *    --keyboard-height (Obsidian puts it on <html>). A field already in sight is left alone.
 *  - Motion by the table: rising --lg-fold-in (350 ms) cubic-bezier(.33,1,.68,1); back --lg-fold-out (250 ms) ease-in.
 *    «Меньше движения»: at once. The scroll position is set at once and the visible rows ride in by transform (scrollTop
 *    frame by frame gave frames up to 58 ms on Xiaomi, 08.12 02:22).
 *  - Keyboard closed or focus gone: the temporary padding goes. A list that stood inside that padding rides back to its
 *    end; otherwise the padding just goes and nothing on screen moves.
 *  - Obsidian's own scroll on keyboardWillShow is switched off meanwhile (two scrolls together threw the field to the
 *    top of the window, 08.12 02:36): its threshold --autoscroll-padding, read only there, is moved away.
 *  - Windows (.modal) only. The graph panel, GistWise, sheets and the palette keep their own rules.
 */
import { Part, EASE_IN_MOTION, asHTMLElement, foldTimes, lessMotion, type Where } from "../core/part";

/** Our own sheet, after the theme: Obsidian's scroll on the keyboard stays off while we lead (body.lg-kb-own). */
const RULE = "body.lg-kb-own{--autoscroll-padding:-9999px}";
const FIELD =
	"textarea,input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]):not([type=button]):not([type=file])";
const EASE_OUT = "ease-in";

/** Pure: the line a field must stay above, from the window height, the keyboard height and the gap. */
export function keyboardLine(innerHeight: number, keyboard: number, gap: number): number {
	return innerHeight - keyboard - gap;
}

/** Pure: how far the list must scroll (≤ 0.5 px is nothing), and what padding it lacks to get there. */
export function riseBy(bottom: number, line: number, scrollTop: number, maxScroll: number): { over: number; need: number; lack: number } {
	const over = bottom - line;
	if (over <= 0.5) return { over: 0, need: scrollTop, lack: 0 };
	const need = scrollTop + over;
	return { over, need, lack: Math.max(0, Math.ceil(need - maxScroll)) };
}

interface Cur {
	el: HTMLElement;
	sc: HTMLElement;
	pad: number;
	st: number;
	base: number;
	inline: string;
	leaving: boolean;
	on: (() => void) | null;
}

interface Ride {
	els: HTMLElement[];
	anims: Animation[];
}

export class FieldAboveKeyboard extends Part {
	readonly id = "field-above-keyboard";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const H = doc.documentElement;
		const mobile = () => B.classList.contains("is-phone") || B.classList.contains("is-tablet");

		const sheet = new win.CSSStyleSheet();
		sheet.replaceSync(RULE);
		doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
		undo(() => (doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((x) => x !== sheet)));

		const num = (el: Element, name: string, d: number) => {
			const v = parseFloat(win.getComputedStyle(el).getPropertyValue(name));
			return Number.isFinite(v) ? v : d;
		};
		const kb = () => num(H, "--keyboard-height", 0);
		const gap = () => num(B, "--size-4-3", 12);
		const isField = (e: unknown): HTMLElement | null => {
			const el = asHTMLElement(e);
			return el && (el.matches(FIELD) || el.isContentEditable) ? el : null;
		};
		const scrollerOf = (el: HTMLElement): HTMLElement | null => {
			for (let p = el.parentElement; p && p !== B; p = p.parentElement) {
				if (/(auto|scroll)/.test(win.getComputedStyle(p).overflowY)) return p;
				if (p.classList.contains("modal")) return null;
			}
			return null;
		};

		let cur: Cur | null = null;
		let ride: Ride | null = null;
		const offset = () => {
			if (!ride) return 0;
			try {
				return new win.DOMMatrixReadOnly(win.getComputedStyle(ride.els[0]).transform).m42 || 0;
			} catch {
				return 0;
			}
		};
		const stop = () => {
			if (!ride) return;
			const r = ride;
			ride = null;
			for (const a of r.anims) a.cancel();
		};
		const slide = (sc: HTMLElement, from: number, dur: number, ease: string) => {
			stop();
			if (Math.abs(from) < 1 || lessMotion(doc) || dur <= 0) return;
			const R = sc.getBoundingClientRect();
			const m = Math.abs(from) + 48;
			const els = Array.from(sc.children)
				.map((e) => asHTMLElement(e))
				.filter((e): e is HTMLElement => {
					if (!e) return false;
					const r = e.getBoundingClientRect();
					return r.height > 0 && r.bottom > R.top - m && r.top < R.bottom + m;
				});
			if (!els.length) return;
			const me: Ride = {
				els,
				anims: els.map((e) =>
					this.ctx.hooks.raw(e, [{ transform: `translateY(${from}px)` }, { transform: "translateY(0)" }], { duration: dur, easing: ease }),
				),
			};
			ride = me;
			me.anims[0]?.finished.then(
				() => {
					if (ride === me) ride = null;
				},
				() => undefined,
			);
		};
		const watch = (c: Cur) => {
			c.on = () => {
				c.st = c.sc.scrollTop;
			};
			c.sc.addEventListener("scroll", c.on, { passive: true });
		};
		const unwatch = (c: Cur) => {
			if (c.on) c.sc.removeEventListener("scroll", c.on);
			c.on = null;
		};
		const setPad = (c: Cur) => c.sc.setCssStyles({ paddingBottom: c.pad > 0 ? `${c.base + c.pad}px` : c.inline });

		const place = () => {
			const c = cur;
			if (!c || doc.activeElement !== c.el || !c.sc.isConnected) return;
			const k = kb();
			if (k <= 0) return;
			const line = keyboardLine(win.innerHeight, k, gap());
			const scR = c.sc.getBoundingClientRect();
			const row = c.el.closest<HTMLElement>(".setting-item") ?? c.el;
			let r = row.getBoundingClientRect();
			if (r.height > line - scR.top - 64) r = c.el.getBoundingClientRect(); // a row taller than the free room: keep the field itself
			const o = offset();
			const st = c.sc.scrollTop;
			const { over, need } = riseBy(r.bottom - o, line, st, c.sc.scrollHeight - c.sc.clientHeight);
			if (over <= 0) return;
			// Up to 3 times: a short page first fills its own empty room.
			for (let i = 0; i < 3; i++) {
				const lack = riseBy(r.bottom - o, line, st, c.sc.scrollHeight - c.sc.clientHeight).lack;
				if (lack <= 0) break;
				c.pad += lack;
				setPad(c);
			}
			c.sc.scrollTop = need;
			c.st = c.sc.scrollTop;
			slide(c.sc, o + (c.st - st), foldTimes(doc).in, EASE_IN_MOTION);
		};
		const drop = (c: Cur) => {
			unwatch(c);
			if (cur === c) {
				cur = null;
				B.classList.remove("lg-kb-own");
			}
		};
		// Keyboard closed: Obsidian takes away its bottom padding of the list, we take ours. A list standing inside that
		// padding jumps back to its end at once (63 px in one frame, 02:31); the rows ride that jump out in 250 ms.
		const relax = () => {
			const c = cur;
			if (!c) return;
			if (!c.sc.isConnected) {
				drop(c);
				return;
			}
			const o = offset();
			const st = c.st;
			if (c.pad) {
				c.pad = 0;
				setPad(c);
			}
			const now = c.sc.scrollTop;
			c.st = now;
			if (c.leaving) drop(c);
			slide(c.sc, o + (now - st), foldTimes(doc).out, EASE_OUT);
		};
		const release = () => {
			const c = cur;
			if (!c) return;
			c.leaving = true;
			if (kb() <= 0 || !c.sc.isConnected) relax(); // the keyboard still open: wait for it to close
		};

		const timers = new Set<number>();
		const later = () => {
			for (const t of [0, 120, 300, 500, 800]) {
				const id = win.setTimeout(() => {
					timers.delete(id);
					place();
				}, t);
				timers.add(id);
			}
		};
		this.listen(doc, undo, "focusin", (e) => {
			if (!mobile()) return;
			const el = isField(e.target);
			if (!el || !el.closest(".modal")) return;
			const sc = scrollerOf(el);
			if (!sc) return;
			if (cur && cur.sc === sc) {
				cur.el = el;
				cur.leaving = false;
			} else {
				if (cur) {
					const o = cur;
					stop();
					o.pad = 0;
					setPad(o);
					drop(o);
				}
				cur = {
					el,
					sc,
					pad: 0,
					st: sc.scrollTop,
					base: parseFloat(win.getComputedStyle(sc).paddingBottom) || 0,
					inline: sc.style.paddingBottom,
					leaving: false,
					on: null,
				};
				watch(cur);
			}
			B.classList.add("lg-kb-own");
			later();
		});
		this.listen(doc, undo, "focusout", (e) => {
			const c = cur;
			if (!c || e.target !== c.el) return;
			const id = win.setTimeout(() => {
				timers.delete(id);
				if (cur !== c) return;
				const a = doc.activeElement;
				if (a !== c.el && !(isField(a) && c.sc.contains(a))) release();
			}, 120);
			timers.add(id);
		});

		const mo = new win.MutationObserver(() => {
			if (!cur) return;
			if (kb() > 0) {
				if (!cur.leaving) place();
			} else relax();
		});
		mo.observe(H, { attributes: true, attributeFilter: ["style"] });
		undo(() => {
			mo.disconnect();
			for (const id of timers) win.clearTimeout(id);
			timers.clear();
			stop();
			if (cur) {
				cur.pad = 0;
				setPad(cur);
				drop(cur);
			}
			B.classList.remove("lg-kb-own");
		});
	}
}
