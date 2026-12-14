/**
 * Part «Граф: место панелей» (was the trial insert lg-graph-room.js, 09.12, size breaks 01, 06, 11 of «Размеры
 * 2026-12-08.md»). Everywhere; everything is measured on screen, no numbers per device.
 *  1) The Legend and the graph's gear panel do not lie on each other. When the open panels do not fit side by side
 *     (the graph sheet narrower than both widths and three gaps of 12 px), the one opened last stays and the other
 *     folds: the gear opened, the Legend folds; the gear closed, a Legend folded by us opens again. The Legend opened,
 *     the gear closes.
 *  2) Computer: the open Legend and gear end above what floats at the sheet's bottom (GistWise's row and button, the
 *     status bar), 12 px apart (rule 17). Variable --lg-room-b on the panel; the rule is lg-283 in the theme.
 *  3) Phone and tablet: the shift of the Legend and the gear under GistWise's row is counted from the row's real bottom
 *     (--lg-gw-row-real on body; rule lg-283). Without it the theme keeps its 8 + 1 + 44 px.
 * Recount: the panels' classes change, the window's size changes, and every 400 ms (a cheap measure).
 */
import { Part, asElement, type Where } from "../core/part";

const VIEWS = '.workspace-leaf-content[data-type="graph"] .view-content,.workspace-leaf-content[data-type="localgraph"] .view-content';
const ROW = ".gistwise-panel.is-phone:not(.is-active):not(.is-collapsed):not(.lg-gw-ghost)";

/** Pure: both panels do not fit side by side with three gaps. */
export function tooNarrow(gearWidth: number, legendWidth: number, gap: number, have: number): boolean {
	return gearWidth + legendWidth + 3 * gap > have + 0.5;
}

/** Pure: the room a panel keeps at the bottom over what floats under it ("" for none, the theme's 12 px). */
export function roomBelow(viewBottom: number, tops: number[], gap: number): string {
	const room = tops.length ? Math.round(viewBottom - Math.min(...tops) + gap) : 0;
	return room > gap ? `${room}px` : "";
}

/** Pure: the shift of the panels under GistWise's row, from the row's bottom and the panel's own top. */
export function rowShift(rowBottom: number, gap: number, naturalTop: number): string {
	return `${Math.max(0, Math.round(rowBottom + gap - naturalTop))}px`;
}

interface Open {
	gear: boolean;
	leg: boolean;
}

export class GraphRoom extends Part {
	readonly id = "graph-room";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const mob = () => B.classList.contains("is-mobile");
		const gap = () => parseFloat(win.getComputedStyle(B).getPropertyValue("--size-4-3")) || 12;
		const shown = (e: Element | null): e is HTMLElement => {
			if (!e || !e.isConnected || e.getClientRects().length === 0) return false;
			const cs = win.getComputedStyle(e);
			return cs.visibility !== "hidden" && cs.display !== "none";
		};
		const views = () => Array.from(doc.querySelectorAll<HTMLElement>(VIEWS)).filter(shown);
		const last = new WeakMap<Element, Open>();
		const foldedByUs = new WeakSet<Element>();

		// 1) Side by side, or one after the other.
		const sideBySide = (vc: HTMLElement) => {
			const g = vc.querySelector(":scope > .graph-controls, .graph-controls");
			const l = vc.querySelector(".gcl-legend");
			if (!g || !l) return;
			const st: Open = { gear: !g.classList.contains("is-close"), leg: !l.classList.contains("is-collapsed") };
			const was = last.get(vc) ?? { gear: false, leg: false };
			last.set(vc, st);
			if (st.gear && st.leg && tooNarrow(g.getBoundingClientRect().width, l.getBoundingClientRect().width, gap(), vc.getBoundingClientRect().width)) {
				if (!was.gear) {
					// the gear opened: fold the Legend
					const t = l.querySelector<HTMLElement>(".gcl-toggle");
					if (t) {
						foldedByUs.add(l);
						t.click();
					}
				} else if (!was.leg) {
					// the Legend opened: close the gear
					g.querySelector<HTMLElement>(".graph-controls-button.mod-close")?.click();
				}
			}
			if (was.gear && !st.gear && !st.leg && foldedByUs.has(l)) {
				// the gear closed: give the Legend back
				foldedByUs.delete(l);
				l.querySelector<HTMLElement>(".gcl-toggle")?.click();
			}
			if (st.leg) foldedByUs.delete(l);
		};
		// 2) Computer: the panels end above what floats at the sheet's bottom.
		const roomPC = (vc: HTMLElement) => {
			const G = gap();
			const v = vc.getBoundingClientRect();
			const obs = Array.from(doc.querySelectorAll(".gistwise-panel,.status-bar"))
				.filter(shown)
				.map((e) => e.getBoundingClientRect())
				.filter((r) => r.width && r.height && r.top < v.bottom && r.bottom > v.top && r.left < v.right && r.right > v.left);
			for (const p of Array.from(vc.querySelectorAll<HTMLElement>(".graph-controls,.gcl-legend"))) {
				const r = p.getBoundingClientRect();
				// lies lower than the panel's top and under it across
				const tops = obs.filter((o) => o.left < r.right && o.right > r.left && o.top > r.top + 40).map((o) => o.top);
				const want = roomBelow(v.bottom, tops, G);
				if (p.style.getPropertyValue("--lg-room-b") !== want) p.setCssProps({ "--lg-room-b": want });
			}
		};
		// 3) Phone and tablet: the shift under GistWise's row, from its real bottom.
		const shiftUnderRow = () => {
			const row = doc.querySelector(ROW);
			const vc = views().find((v) => v.closest(".workspace-leaf.mod-active"));
			let want = "";
			if (row && vc && shown(row)) {
				const r = (row.querySelector(".gistwise-bar") ?? row).getBoundingClientRect(); // the row's visible capsule, not the panel's box
				const G = gap();
				const p = vc.querySelector(".gcl-legend") ?? vc.querySelector(".graph-controls");
				// the panel's top without the shift = its top minus the shift it has now
				let nat = vc.getBoundingClientRect().top + G;
				if (p) {
					const tr = (win.getComputedStyle(p).translate || "").split(/\s+/);
					nat = p.getBoundingClientRect().top - (parseFloat(tr[1] ?? "") || 0);
				}
				want = rowShift(r.bottom, G, nat);
			}
			if (B.style.getPropertyValue("--lg-gw-row-real") !== want) B.setCssProps({ "--lg-gw-row-real": want });
		};

		let raf = 0;
		let told = false; // the measure runs every 400 ms: a failure is told once, not every time
		const run = () => {
			raf = 0;
			try {
				shiftUnderRow();
				for (const vc of views()) {
					sideBySide(vc);
					if (!mob()) roomPC(vc);
				}
			} catch (e) {
				if (!told) console.error("Lucent Glass Studio: part graph-room", e);
				told = true;
			}
		};
		const later = () => {
			if (!raf) raf = win.requestAnimationFrame(run);
		};
		const PANELS = ["graph-controls", "gcl-legend", "gistwise-panel"];
		const mo = new win.MutationObserver((list) => {
			for (const m of list) {
				const t = asElement(m.target);
				if (t && PANELS.some((c) => t.classList.contains(c))) {
					later();
					return;
				}
			}
		});
		mo.observe(B, { subtree: true, attributes: true, attributeFilter: ["class", "style"] });
		const iv = win.setInterval(later, 400);
		win.addEventListener("resize", later);
		later();
		undo(() => {
			mo.disconnect();
			win.clearInterval(iv);
			win.removeEventListener("resize", later);
			if (raf) win.cancelAnimationFrame(raf);
			B.setCssProps({ "--lg-gw-row-real": "" });
			for (const p of Array.from(doc.querySelectorAll<HTMLElement>(".graph-controls,.gcl-legend"))) p.setCssProps({ "--lg-room-b": "" });
		});
	}
}
