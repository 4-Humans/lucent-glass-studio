/**
 * Part «Шторки и окна 350/250, ожидание построения страницы» (was the trial insert phone-sheet-timing.js, 07–08.12).
 * Phone and tablet. Obsidian moves its sheets and windows there with Element.animate; the theme's CSS cannot reach
 * them, so this part changes their time and path in the shared animate hook.
 *
 * - Bottom sheets (.menu.mod-sheet, the list sheet .suggestion-container) and windows (.modal: settings, plugin
 *   windows): opening 350 ms cubic-bezier(.33,1,.68,1), closing 250 ms ease-in (.42,0,1,1); the dimming behind
 *   (.modal-bg, .suggestion-bg) linear in the same time. Times are the theme's --lg-fold-in / --lg-fold-out.
 *   «Меньше движения» or the system's reduced motion: sheets at once. (Owner 07.12, screen 5; 08.12 п. 44.)
 * - Every sheet comes in and leaves whole: from and to translateY(100%) of its own height (п. 70: the list sheet used
 *   to start at 2/3 of its height, and on closing it first shrank to the search field).
 * - A new sheet first stands invisible (opacity 0.001) at its final place for two frames so the GPU paints all its tiles,
 *   then leaves for the edge and comes in ready; its dimming waits with it. Wait by the clock: 26 ms + 12 ms per row of
 *   tiles, at least two rows, at most 90 ms (п. 133 «70б»: the sheet used to jump 50–75 px at the start).
 * - A window starts moving from its second frame, when it is already drawn (п. 74).
 * - While a window is only opening, Obsidian's own «list → page» move inside it goes without time (п. 74). In a window
 *   already open that move is held until the page is drawn and then runs 350 forward / 250 back (п. 135 Ш2, п. 136 «А»),
 *   waiting at most 0.3 s from the tap (п. 136 «Б»).
 * - When Obsidian empties the list sheet just before taking it away, its last list comes back for the leave (a copy
 *   nobody can touch); if no leave starts in 150 ms (simply no matches), the copy goes (п. 70).
 */
import { EASE_IN_MOTION, EASE_OUT_MOTION, Part, asElement, asHTMLElement, foldTimes, lessMotion, str, type Where } from "../core/part";
import type { AnimateArgs } from "../core/hooks";

/** Far-away delay that keeps a prepared animation waiting until we start it by moving its clock. */
const HOLD = 1e6;

type Frame = Record<string, unknown>;

interface SheetState {
	hid: boolean;
	hold: Animation | null;
	insT: number;
	go: (() => void) | null;
	end: (() => void) | null;
	closing: boolean;
	arm: number;
	drop: (() => void) | null;
	mo: MutationObserver | null;
	last: Node[] | null;
	/** For windows: when the opening began (0 = closing or closed). */
	openT: number;
}

interface Pending {
	t: number;
	also: Animation[];
}

interface TabGroup {
	list: Animation[];
	page: HTMLElement | null;
	dir?: "in" | "out";
}

interface DocState {
	pend: Pending | null;
	tg: TabGroup | null;
	tapT: number;
	held: Set<Element>;
	mos: Set<MutationObserver>;
	/** Paused moves waiting for their frame: on unload each is let go at once (Codex 15.12 повторно, п. 4). */
	rel: Set<() => void>;
}

/** Pure: is this the opening of a sheet (last frame on place or visible), or its leave? */
export function sheetOpening(kf: unknown): boolean {
	const last = Array.isArray(kf) ? (kf[kf.length - 1] as Frame | undefined) : undefined;
	let opening = true;
	if (last) {
		if (last.transform !== undefined) {
			const t = str(last.transform);
			opening = /translateY\(0(px)?\)|none/.test(t) && !/translateY\([1-9]/.test(t);
		}
		if (last.opacity !== undefined) opening = Number(last.opacity) > 0;
	}
	return opening;
}

/** Pure: how long a new layer waits to be painted, by its height in device pixels (rows of 608 px tiles). */
export function paintWait(heightCss: number, dpr: number): number {
	return Math.min(90, 26 + 12 * Math.max(2, Math.ceil((heightCss * dpr + 450) / 608)));
}

const phoneOrTablet = (doc: Document) => doc.body.classList.contains("is-phone") || doc.body.classList.contains("is-tablet");

const MOVES_RIGHT = /translateX\(\s*[1-9]/;

export class SheetMotion extends Part {
	readonly id = "sheet-motion";
	readonly where: Where = "mobile";
	private states = new WeakMap<Element, SheetState>();
	private timed = new WeakSet<Animation>();
	private docState = new Map<Document, DocState>();
	/** The list sheet each watcher of watchSug() belongs to. */
	private sugOf = new Map<MutationObserver, Element>();

	onload(): void {
		this.register(this.ctx.hooks.onAnimate(20, (a) => this.onAnimate(a)));
	}

	private st(el: Element): SheetState {
		let s = this.states.get(el);
		if (!s) {
			s = { hid: false, hold: null, insT: 0, go: null, end: null, closing: false, arm: 0, drop: null, mo: null, last: null, openT: 0 };
			this.states.set(el, s);
		}
		return s;
	}

	private ds(doc: Document): DocState {
		let d = this.docState.get(doc);
		if (!d) {
			d = { pend: null, tg: null, tapT: 0, held: new Set(), mos: new Set(), rel: new Set() };
			this.docState.set(doc, d);
		}
		return d;
	}

	private show(el: Element): void {
		const s = this.st(el);
		if (s.hold) {
			try {
				s.hold.cancel();
			} catch {
				/* already gone */
			}
			s.hold = null;
		}
		s.hid = false;
		this.docState.get(el.ownerDocument)?.held.delete(el);
	}

	private onAnimate(a: AnimateArgs): KeyframeAnimationOptions | number | undefined {
		const el = a.el;
		const doc = el.ownerDocument;
		const win = doc.defaultView;
		if (!win) return undefined;
		let kf = a.keyframes;
		let opt = a.options;
		let late = false, modalOut = false, pre = false, bgPre = false, tabHold = false;
		const ph = phoneOrTablet(doc);
		const cl = el.classList;
		const less = lessMotion(doc);
		const d = this.ds(doc);
		const frames = Array.isArray(kf) ? (kf as Frame[]) : null;
		const modal = ph && cl.contains("modal") && !!frames && frames.length > 1 && frames[0]?.transform !== undefined;
		const mbg = ph && cl.contains("modal-bg");
		const sheet = modal || (cl.contains("menu") && cl.contains("mod-sheet"));
		const bg = mbg || cl.contains("suggestion-bg");
		if ((sheet || bg) && opt && typeof opt === "object") {
			const opening = sheetOpening(kf);
			const t = foldTimes(doc);
			opt = { ...opt, duration: opening ? t.in : t.out, easing: bg ? "linear" : opening ? EASE_IN_MOTION : EASE_OUT_MOTION };
			if (sheet && frames && frames.length > 1 && frames[0]?.transform !== undefined) {
				const k = frames.map((x) => ({ ...x }));
				const s = this.st(el);
				if (opening) {
					k[0].transform = "translateY(100%)";
					s.closing = false;
					s.arm = 0;
					s.drop?.();
					if (cl.contains("suggestion-container")) this.watchSug(el, d);
				} else {
					k[k.length - 1].transform = "translateY(100%)";
					s.closing = true;
				}
				kf = k as Keyframe[];
				if (s.hid) {
					if (opening && !less && !modal) {
						pre = true;
						opt.delay = HOLD;
						opt.fill = opt.fill === "both" || opt.fill === "forwards" ? "forwards" : "none";
					} else {
						s.end?.();
						this.show(el);
					}
				}
			}
			if (bg && !mbg && opening && !less && d.pend && win.performance.now() - d.pend.t < 400) {
				bgPre = true;
				opt.delay = HOLD;
				opt.fill = opt.fill === "both" || opt.fill === "forwards" ? "both" : "backwards";
			}
			if (less && sheet) opt.duration = 0;
			if ((modal || mbg) && opening && !less) {
				late = true;
				opt.fill = "backwards";
			}
			if (modal && !opening) modalOut = true;
		}
		// Obsidian's «list → page» move inside a window (п. 74, п. 135–136).
		if (ph && (cl.contains("vertical-tab-content-container") || cl.contains("vertical-tab-header"))) {
			const m = el.closest(".modal");
			const openT = m ? this.st(m).openT : 0;
			if ((!m || !m.isConnected || !openT || win.performance.now() - openT < 500) && opt && typeof opt === "object") opt = { ...opt, duration: 0 };
			else if (m && !less) tabHold = true;
		}
		a.keyframes = kf;
		const origKf = a.keyframes;
		a.then((anim) => {
			if (modalOut) this.st(el).openT = 0;
			if (tabHold) this.tabGroup(el, origKf, anim, d);
			if (bgPre && d.pend) d.pend.also.push(anim);
			if (pre) this.startWhenPainted(el, anim, d);
			if (late) {
				if (cl.contains("modal")) this.st(el).openT = win.performance.now();
				anim.pause();
				const go = () => {
					d.rel.delete(go);
					try {
						anim.play();
					} catch {
						/* gone */
					}
				};
				d.rel.add(go);
				this.frame(win, () => this.frame(win, go));
			}
		});
		return opt;
	}

	/** A sheet waits invisible at its place until painted, then starts from the edge with its dimming (п. 133). */
	private startWhenPainted(el: Element, anim: Animation, d: DocState): void {
		const win = el.ownerDocument.defaultView;
		if (!win) return;
		const s = this.st(el);
		const me: Pending = (d.pend = { t: win.performance.now(), also: [] });
		const t0 = s.insT || me.t;
		const PRE = paintWait(el.getBoundingClientRect().height, win.devicePixelRatio || 1);
		let n = 0;
		const done = () => {
			s.go = s.end = null;
			if (d.pend === me) d.pend = null;
		};
		const go = () => {
			if (!s.hid) return;
			this.show(el);
			for (const x of [anim, ...me.also]) {
				try {
					x.currentTime = HOLD;
				} catch {
					/* finished */
				}
			}
			done();
		};
		// Closed before the start: count the opening as finished so the held animation does not stay waiting.
		s.end = () => {
			for (const x of [anim, ...me.also]) {
				try {
					x.finish();
				} catch {
					/* finished */
				}
			}
			done();
		};
		s.go = go;
		const step = () => {
			if (!s.hid) return;
			n++;
			if (!el.isConnected || (n >= 2 && win.performance.now() - t0 >= PRE)) {
				go();
				return;
			}
			this.frame(win, step);
		};
		this.frame(win, step);
	}

	/** п. 135–136: hold the page move inside an open window until the page is drawn; one time for all its layers. */
	private tabGroup(el: Element, kf: AnimateArgs["keyframes"], anim: Animation, d: DocState): void {
		const win = el.ownerDocument.defaultView;
		if (!win) return;
		const frames = Array.isArray(kf) ? (kf as Frame[]) : [];
		const k0 = str(frames[0]?.transform);
		if (!d.tg) {
			const g: TabGroup = (d.tg = { list: [], page: null });
			this.frame(win, () => {
				if (d.tg === g) d.tg = null;
				this.startTab(g, d);
			});
		}
		const tg = d.tg;
		tg.list.push(anim);
		if (el.classList.contains("vertical-tab-content-container") && MOVES_RIGHT.test(k0)) tg.page = asHTMLElement(el);
		const kl = frames.length ? str(frames[frames.length - 1]?.transform) : "";
		if (!tg.dir) {
			if (MOVES_RIGHT.test(k0)) tg.dir = "in";
			else if (MOVES_RIGHT.test(kl)) tg.dir = "out";
		}
		if (tg.dir) {
			const t = foldTimes(el.ownerDocument);
			const T = tg.dir === "in" ? { duration: t.in, easing: EASE_IN_MOTION } : { duration: t.out, easing: EASE_OUT_MOTION };
			for (const x of tg.list) {
				if (this.timed.has(x)) continue;
				try {
					x.effect?.updateTiming(T);
					this.timed.add(x);
				} catch {
					/* gone */
				}
			}
		}
	}

	private startTab(g: TabGroup, d: DocState): void {
		const el = g.page;
		if (!el || !el.isConnected) return;
		const win = el.ownerDocument.defaultView;
		if (!win) return;
		for (const x of g.list) {
			try {
				x.pause();
				x.currentTime = 0;
			} catch {
				/* gone */
			}
		}
		// Every layer of the move keeps its own layer meanwhile, or it is drawn again in the first frame (up to 99 ms).
		const targets: HTMLElement[] = [];
		for (const x of g.list) {
			const t = asHTMLElement((x.effect as KeyframeEffect | null)?.target);
			if (t && !targets.includes(t)) targets.push(t);
		}
		targets.forEach((t) => t.addClass("lgs-keep-layer"));
		let restored = false;
		const back = () => {
			if (restored) return;
			restored = true;
			targets.forEach((t) => t.removeClass("lgs-keep-layer"));
		};
		Promise.all(g.list.map((x) => x.finished.catch(() => undefined))).then(back, back);
		this.later(win, back, 2000);
		let hold: Animation | null = null;
		try {
			hold = this.ctx.hooks.raw(el, [{ transform: "none", opacity: 0.001 }, { transform: "none", opacity: 0.001 }], { duration: 1e7 });
		} catch {
			/* no hold */
		}
		const PRE = paintWait(el.getBoundingClientRect().height, win.devicePixelRatio || 1);
		const t0 = win.performance.now();
		let n = 0;
		let lt = t0;
		const release = () => {
			d.rel.delete(release);
			try {
				hold?.cancel();
			} catch {
				/* gone */
			}
			for (const x of g.list) {
				try {
					x.currentTime = 0;
					x.play();
				} catch {
					/* gone */
				}
			}
		};
		d.rel.add(release);
		const step = () => {
			n++;
			const now = win.performance.now();
			const dt = now - lt;
			lt = now;
			// Also wait while Obsidian still works on the page (a frame longer than 34 ms), but not past 0.3 s from the tap.
			if (!el.isConnected || (n >= 2 && now - t0 >= PRE && (dt < 34 || now >= Math.max(t0 + PRE, (d.tapT || t0) + 300)))) {
				release();
				return;
			}
			this.frame(win, step);
		};
		this.frame(win, step);
	}

	/** п. 70: keep the last list of the list sheet, and put it back for the leave when Obsidian empties it first. */
	private watchSug(el: Element, d: DocState): void {
		// Lists that left the page take their watcher with them (Codex 14.12, п. 8: each opened list kept one till the
		// window closed).
		for (const [mo, box] of this.sugOf) {
			if (box.isConnected) continue;
			mo.disconnect();
			d.mos.delete(mo);
			this.sugOf.delete(mo);
		}
		const sug = el.querySelector(".suggestion");
		const win = el.ownerDocument.defaultView;
		const s = this.st(el);
		if (!sug || !win || s.mo) return;
		let mine: Node[] = [];
		s.last = null;
		const keep = () => {
			if (!mine.length && sug.children.length) s.last = Array.from(sug.children, (n) => n.cloneNode(true));
		};
		const mo = new win.MutationObserver((ms) => {
			if (mine.length && ms.some((m) => Array.from(m.addedNodes).some((n) => !mine.includes(n)))) drop();
			if (!sug.children.length && s.last && el.isConnected && Date.now() - s.arm < 1000) {
				mine = s.last.map((n) => n.cloneNode(true));
				sug.append(...mine);
				sug.addClass("lgs-no-touch");
				mo.takeRecords();
				this.later(win, () => {
					if (!s.closing) drop();
				}, 600);
			} else keep();
		});
		const drop = () => {
			if (!mine.length) return;
			mine.forEach((n) => n.parentNode?.removeChild(n));
			mine = [];
			sug.removeClass("lgs-no-touch");
			mo.takeRecords();
		};
		s.mo = mo;
		s.drop = drop;
		d.mos.add(mo);
		this.sugOf.set(mo, el);
		mo.observe(sug, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
		keep();
	}

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const d = this.ds(doc);
		// The tap a page move started from (п. 136 «Б»).
		this.listen(doc, undo, "pointerdown", () => {
			d.tapT = win.performance.now();
		});
		// Closing the list sheet begins with a tap on the dimming or an item, Escape or Enter: arm the list copy.
		const arm = (e: Event) => {
			const c = doc.querySelector(".suggestion-container.mod-sheet");
			if (!c) return;
			const el = asElement(e.target);
			const k = e as KeyboardEvent;
			const hit = e.type === "keydown" ? k.key === "Escape" || k.key === "Enter" : !!el && (!!el.closest(".suggestion-bg") || !!el.closest(".suggestion-container.mod-sheet .suggestion-item"));
			if (hit) this.st(c).arm = Date.now();
		};
		this.listen(doc, undo, "pointerdown", arm);
		this.listen(doc, undo, "keydown", arm);
		// A new sheet is invisible at its place until its own animation (п. 133).
		undo(
			this.ctx.observer.onBodyChildren(doc, (records) => {
				for (const m of records)
					for (const added of Array.from(m.addedNodes)) {
						const n = asHTMLElement(added);
						if (!n || !n.classList.contains("mod-sheet")) continue;
						if (!phoneOrTablet(doc)) continue;
						const s = this.st(n);
						s.hid = true;
						s.insT = win.performance.now();
						try {
							s.hold = this.ctx.hooks.raw(n, [{ transform: "none", opacity: 0.001 }, { transform: "none", opacity: 0.001 }], { duration: 1e7 });
							d.held.add(n);
						} catch {
							/* no hold */
						}
						this.later(win, () => {
							if (s.hid && !s.go) this.show(n);
						}, 120);
						this.later(win, () => {
							if (!s.hid) return;
							if (s.go) s.go();
							else this.show(n);
						}, 300);
						if (n.classList.contains("suggestion-container")) this.watchSug(n, d);
					}
			}),
		);
		undo(() => {
			for (const go of [...d.rel]) go();
			for (const el of [...d.held]) this.show(el);
			for (const mo of d.mos) {
				mo.disconnect();
				this.sugOf.delete(mo);
			}
			d.mos.clear();
			this.docState.delete(doc);
		});
	}
}
