/**
 * Part «Зоны касания 44 px» (was the trial insert phone-hit-area.js, 07.12 19:20, «Стандарты темы» rule 14; п. 102, 106,
 * 120, 123). Phone and tablet.
 *
 * Small buttons and icons (under 44 px across or down: the Legend's icons, the graph panel's header, GistWise, «глаз» and
 * «сброс» in settings, the base sheets' icons, the tab switcher, the code copy button…) get an invisible touch zone: a
 * transparent ::after over the button, up to 44 px each way. The look does not change.
 *  - The zone never goes over a neighbour that takes touches: when the neighbour is closer, the zone grows to half the
 *    gap (a small neighbour takes the other half). What a near neighbour leaves short is added on the free side (п. 102).
 *  - A button whose ::after is taken (own drawing or a theme zone, like the base sheet's bin, lg-212) is left alone. The
 *    search field's clear cross draws its icon with ::after, so its zone is a transparent ::before (п. 120).
 *  - A switch (.checkbox-container: both pseudo-elements are the thumb and the colour) and the slider's number field
 *    (input.lg-slider-num: a field has none) get a 44 px zone with no markup: a tap next to them, within 44 px each way
 *    and not on another thing that takes touches, goes to them (a click to the switch, focus to the field), the nearest
 *    one only (п. 123).
 *  - Counted again after changes on the page (once a frame, then 400 ms later, so the Legend's opening is not stopped,
 *    п. 106), on resize and when the theme's styles change. Neighbours are read once per pass, styles written after all
 *    reads. Changes inside the editor's text are not counted: no zone is made there.
 */
import { Part, asElement, asHTMLElement, type Where } from "../core/part";

const T = 44;
const SEL =
	".clickable-icon,button,[role=button],.collapse-icon,.modal-close-button,.multi-select-pill-remove-button,.setting-hotkey-icon,.search-input-clear-button";
const NB =
	SEL +
	",input,textarea,select,a,.tree-item-self,.menu-item,.suggestion-item,.checkbox-container,.multi-select-pill,.nav-file-title,.nav-folder-title,.bases-td,.mobile-navbar-action,.slider,.lg-sg-grip,.metadata-property-key,.metadata-property-value,.gcl-row,.graph-color-group";
/** Draws its icon with ::after: the zone goes to ::before. */
const BF = ".search-input-clear-button";
/** Things that get a zone with no markup (п. 123). */
const VZ = ".checkbox-container,input.lg-slider-num";
/** Places whose own changes are not a reason to count again (the plugin's and inserts' moving pieces). */
const QUIET = ".lg-sg-grip,.lg-tscroll,.lg-ph-box,.lg-fold-shadow";
const ROOT = ".modal,.menu,.workspace-leaf,.workspace-drawer,.gistwise-panel,.mobile-tab-switcher,body";
const VZ_ROOT = ".modal,.menu,.workspace-leaf,.workspace-drawer,.gistwise-panel";
const PROPS = ["--lg-hit-t", "--lg-hit-b", "--lg-hit-l", "--lg-hit-r"] as const;

export interface Box {
	left: number;
	right: number;
	top: number;
	bottom: number;
	width: number;
	height: number;
}

/**
 * How far a button's zone goes each way (top, bottom, left, right), pure, for tests. `near` are the boxes of the
 * neighbours that take touches and lie in the zone; `small` says the neighbour gets a zone of its own (half the gap).
 */
export function zoneOf(r: Box, near: ReadonlyArray<{ q: Box; small: boolean }>): { t: number; b: number; l: number; r: number } {
	const dy = Math.max(0, T - r.height);
	const dx = Math.max(0, T - r.width);
	let t = dy;
	let b = dy;
	let l = dx;
	let rr = dx;
	const zone = { l: r.left - l, r: r.right + rr, t: r.top - t, b: r.bottom + b };
	for (const { q, small } of near) {
		if (q.right <= zone.l || q.left >= zone.r || q.bottom <= zone.t || q.top >= zone.b) continue;
		const half = small ? 0.5 : 1;
		const ovY = q.top < r.bottom && q.bottom > r.top;
		const ovX = q.left < r.right && q.right > r.left;
		if (ovY || !ovX) {
			if (q.left >= r.right) rr = Math.min(rr, Math.max(0, (q.left - r.right) * half));
			else if (q.right <= r.left) l = Math.min(l, Math.max(0, (r.left - q.right) * half));
		}
		if (ovX || !ovY) {
			if (q.top >= r.bottom) b = Math.min(b, Math.max(0, (q.top - r.bottom) * half));
			else if (q.bottom <= r.top) t = Math.min(t, Math.max(0, (r.top - q.bottom) * half));
		}
	}
	[t, b] = share(dy, t, b);
	[l, rr] = share(dx, l, rr);
	return { t, b, l, r: rr };
}

/** Half each side; what one side cannot take (a neighbour) goes to the other. */
export function share(d: number, a: number, c: number): [number, number] {
	let x = Math.min(d / 2, a);
	const y = Math.min(d - x, c);
	x = Math.min(d - y, a);
	return [x, y];
}

const phoneOrTablet = (doc: Document) => doc.body.classList.contains("is-phone") || doc.body.classList.contains("is-tablet");
const has = (e: Element) => e.classList.contains("lg-hit") || e.classList.contains("lg-hit-bf");
const taken = (v: string) => !!v && v !== "none" && v !== "normal";

export class HitArea extends Part {
	readonly id = "hit-area";
	readonly where: Where = "mobile";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win || !phoneOrTablet(doc)) return;
		const B = doc.body;

		const vis = (e: Element): DOMRect | null => {
			const r = e.getBoundingClientRect();
			if (r.width < 4 || r.height < 4) return null;
			const c = win.getComputedStyle(e);
			if (c.display === "none" || c.visibility === "hidden" || c.pointerEvents === "none") return null;
			return r;
		};
		const off1 = (e: HTMLElement) => {
			e.classList.remove("lg-hit", "lg-hit-bf", "lg-hit-pos");
			for (const p of PROPS) e.style.removeProperty(p);
		};

		const run = () => {
			const cand: Array<[HTMLElement, DOMRect, boolean]> = [];
			for (const n of Array.from(doc.querySelectorAll(SEL))) {
				const e = asHTMLElement(n);
				if (!e || e.closest(".lg-sg-grip,.cm-editor .cm-content,.markdown-source-view .cm-line")) continue;
				const r = vis(e);
				if (!r) continue;
				if (r.width >= T && r.height >= T) {
					if (has(e)) off1(e);
					continue;
				}
				if (r.width > 160 || r.height > 160) continue;
				let bf = e.classList.contains("lg-hit-bf");
				if (!has(e) && taken(win.getComputedStyle(e, "::after").content)) {
					if (!e.matches(BF) || taken(win.getComputedStyle(e, "::before").content)) continue;
					bf = true;
				}
				// A button inside a button: the zone is the outer one's.
				if (e.parentElement?.closest(".lg-hit,.lg-hit-bf")) continue;
				cand.push([e, r, bf]);
			}
			const set = new Set<Element>(cand.map((c) => c[0]));
			// Neighbours read once per root (boxes only); seen-ness only for those in a zone; styles written after all reads.
			const nbc = new Map<Element, Array<[Element, DOMRect]>>();
			const vc = new Map<Element, boolean>();
			const nbOf = (root: Element) => {
				let a = nbc.get(root);
				if (!a) {
					a = [];
					for (const n of Array.from(root.querySelectorAll(NB))) {
						const q = n.getBoundingClientRect();
						if (q.width >= 1 && q.height >= 1) a.push([n, q]);
					}
					nbc.set(root, a);
				}
				return a;
			};
			const shown = (n: Element) => {
				let v = vc.get(n);
				if (v === undefined) {
					const c = win.getComputedStyle(n);
					v = !(c.display === "none" || c.visibility === "hidden" || c.pointerEvents === "none");
					vc.set(n, v);
				}
				return v;
			};
			const writes: Array<() => void> = [];
			for (const [e, r, bf] of cand) {
				const root = e.closest(ROOT) ?? B;
				const near: Array<{ q: Box; small: boolean }> = [];
				for (const [n, q] of nbOf(root)) {
					if (n === e || n.contains(e) || e.contains(n)) continue;
					// A hidden neighbour (is-hidden, visibility) does not cut the zone.
					if (q.width < 4 || q.height < 4 || !shown(n)) continue;
					near.push({ q, small: set.has(n) });
				}
				const z = zoneOf(r, near);
				const pos = has(e) ? null : win.getComputedStyle(e).position;
				writes.push(() => {
					if (pos !== null) {
						if (pos !== "static") e.classList.add("lg-hit-pos");
						e.classList.add(bf ? "lg-hit-bf" : "lg-hit");
					}
					const f = (v: number) => `${-Math.floor(v)}px`;
					const want: Record<string, string> = {
						"--lg-hit-t": f(z.t),
						"--lg-hit-b": f(z.b),
						"--lg-hit-l": f(z.l),
						"--lg-hit-r": f(z.r),
					};
					// Written only when changed: every write is a change the watcher would see.
					if (PROPS.some((p) => e.style.getPropertyValue(p) !== want[p])) e.setCssProps(want);
				});
			}
			for (const w of writes) w();
		};

		let q = 0;
		let tm = 0;
		const later = () => {
			if (q) return;
			q = win.requestAnimationFrame(() => {
				q = 0;
				win.clearTimeout(tm);
				tm = win.setTimeout(run, 400);
			});
		};
		const mo = new win.MutationObserver((list) => {
			for (const m of list) {
				const tg = asElement(m.target);
				if (m.type === "attributes" && tg && has(tg)) continue;
				if (tg?.closest(QUIET)) continue;
				// The editor's own text: typing is never a reason to count again.
				if (tg?.closest(".cm-content")) continue;
				later();
				break;
			}
		});
		mo.observe(B, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
		win.addEventListener("resize", later);
		this.onWorkspace(undo, "css-change", later);
		run();

		// п. 123: a zone with no markup for the switch and the number field.
		const vz = (e: MouseEvent) => {
			const tg = asElement(e.target);
			if (!tg || tg.closest(NB + ",.mod-navigable")) return;
			const x = e.clientX;
			const y = e.clientY;
			let best: HTMLElement | null = null;
			let bd = 1e9;
			for (const n of Array.from(doc.querySelectorAll(VZ))) {
				const c = asHTMLElement(n);
				if (!c) continue;
				const r = vis(c);
				if (!r || (r.width >= T && r.height >= T) || c.closest(".is-disabled")) continue;
				const dx = Math.max(0, (T - r.width) / 2);
				const dy = Math.max(0, (T - r.height) / 2);
				if (x < r.left - dx || x > r.right + dx || y < r.top - dy || y > r.bottom + dy) continue;
				const root = c.closest(VZ_ROOT) ?? B;
				if (!root.contains(tg)) continue;
				const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
				if (d < bd) {
					bd = d;
					best = c;
				}
			}
			if (!best) return;
			e.preventDefault();
			e.stopPropagation();
			if (best.matches("input")) best.focus();
			else best.click();
		};
		this.listen(doc, undo, "click", vz);

		undo(() => {
			mo.disconnect();
			if (q) win.cancelAnimationFrame(q);
			win.clearTimeout(tm);
			win.removeEventListener("resize", later);
			for (const n of Array.from(doc.querySelectorAll(".lg-hit,.lg-hit-bf"))) {
				const e = asHTMLElement(n);
				if (e) off1(e);
			}
		});
	}
}
