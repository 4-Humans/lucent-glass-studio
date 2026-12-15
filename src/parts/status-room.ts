/**
 * Part «Строка состояния: место» (was the trial insert pc-status-room.js, 09.12, size breaks 02, 05 and the GistWise
 * button by the status bar, 03). Computer only; everything from the real sizes on screen.
 *  1) The status bar (the floating capsule at the bottom right) is not wider than the column it lies over: the right
 *     panel when it is open, else the sheet. When it does not fit, the leftmost items (counters) hide one by one until
 *     it fits; the sync icon on the right stays (class lg-sb-hide, the theme hides it). Before: at 760 px the capsule
 *     lay over the sheet's left part and the right panel (break 02).
 *  2) The column under the status bar gets room at the bottom: class lg-sb-over and --lg-sb-room (the capsule's height
 *     and two gaps); rule lg-283 of the theme scrolls the right panel's content above the capsule (break 05).
 *  3) GistWise's floating button or row does not lie on the status bar: when they cross, GistWise's own --gistwise-top
 *     is set 12 px above the capsule. While the panel is dragged (is-holding, is-lifted) it is left alone.
 *     (This one belongs in GistWise itself, later.)
 */
import { Part, asElement, type Where } from "../core/part";

/** Pure: the widest the capsule may be, from its right edge to the column's left edge plus 8 px. */
export function maxBarWidth(barRight: number, columnLeft: number): number {
	return Math.max(0, barRight - (columnLeft + 8));
}

/** Pure: GistWise's top 12 px above the capsule when the two cross, or null when they do not. */
export function liftTop(
	a: { left: number; right: number; top: number; bottom: number; height: number },
	s: { left: number; right: number; top: number; bottom: number },
	gap: number,
): number | null {
	if (!(a.left < s.right && a.right > s.left && a.bottom > s.top - gap + 0.5 && a.top < s.bottom)) return null;
	const top = Math.round(s.top - gap - a.height);
	return top >= 0 ? top : null;
}

interface Split {
	collapsed?: boolean;
	containerEl?: HTMLElement;
}

export class StatusRoom extends Part {
	readonly id = "status-room";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win || !doc.querySelector(".workspace")) return;
		const B = doc.body;
		const ws = this.ctx.app.workspace as unknown as { rightSplit?: Split; rootSplit?: Split };
		const gap = () => parseFloat(win.getComputedStyle(B).getPropertyValue("--size-4-3")) || 12;
		const shown = (e: Element | null | undefined): e is HTMLElement =>
			!!e && e.isConnected && e.getClientRects().length > 0 && win.getComputedStyle(e).display !== "none";

		const fitBar = (sb: HTMLElement) => {
			const items = Array.from(sb.children).filter((e) => e.classList.contains("status-bar-item"));
			for (const e of items) e.classList.remove("lg-sb-hide");
			const right = ws.rightSplit && !ws.rightSplit.collapsed ? ws.rightSplit.containerEl : null;
			const s = sb.getBoundingClientRect();
			const cx = s.right - 4;
			const cols = [right, ws.rootSplit?.containerEl].filter(shown).map((e) => ({ e, r: e.getBoundingClientRect() }));
			const col = cols.find((c) => c.r.left <= cx && c.r.right >= cx) ?? cols[cols.length - 1];
			if (!col) return null;
			const maxw = maxBarWidth(s.right, col.r.left);
			for (const it of items) {
				if (sb.getBoundingClientRect().width <= maxw + 0.5) break;
				if (it.querySelector(".sync-status-icon") || (it.classList.contains("mod-clickable") && it === items[items.length - 1])) continue;
				it.classList.add("lg-sb-hide");
			}
			return col;
		};
		const room = (sb: HTMLElement | null, col: { e: HTMLElement } | null) => {
			for (const e of Array.from(doc.querySelectorAll(".lg-sb-over"))) if (!col || e !== col.e) e.classList.remove("lg-sb-over");
			if (!sb || !col) return;
			col.e.classList.add("lg-sb-over");
			const h = `${Math.round(sb.getBoundingClientRect().height + 2 * 8)}px`;
			if (B.style.getPropertyValue("--lg-sb-room") !== h) B.setCssProps({ "--lg-sb-room": h });
		};
		const liftGW = (sb: HTMLElement) => {
			const p = doc.querySelector<HTMLElement>(".gistwise-panel");
			if (!shown(p) || p.classList.contains("is-holding") || p.classList.contains("is-lifted")) return;
			const top = liftTop(p.getBoundingClientRect(), sb.getBoundingClientRect(), gap());
			if (top === null) return;
			const cur = parseFloat(p.style.getPropertyValue("--gistwise-top"));
			if (Math.abs(cur - top) > 0.5) {
				// GistWise's own value from before is kept, to be given back (DeepSeek 15.12, п. 13); GistWise moved the panel
				// itself since our last lift: its new value is the one to give back (DeepSeek 15.12 повторно, п. 10).
				const now = p.style.getPropertyValue("--gistwise-top");
				// Panels GistWise has taken away since are let go (Codex 0.9.1, п. 14).
				for (const old of [...gwBefore.keys()]) if (!old.isConnected) {
					gwBefore.delete(old);
					gwOurs.delete(old);
				}
				// GistWise set the value again, or only its priority (DeepSeek 0.9.1, п. 12): that is the one to give back.
				const prio = p.style.getPropertyPriority("--gistwise-top");
				if (!gwBefore.has(p) || now !== gwOurs.get(p) || prio !== "") gwBefore.set(p, { v: now, prio: p.style.getPropertyPriority("--gistwise-top") });
				const v = `${top}px`;
				p.setCssProps({ "--gistwise-top": v });
				gwOurs.set(p, v);
			}
		};
		const gwBefore = new Map<HTMLElement, { v: string; prio: string }>();
		const gwOurs = new Map<HTMLElement, string>();
		/** GistWise's panel gets its own place back, unless GistWise moved it itself since. */
		const giveGW = () => {
			for (const [p, was] of gwBefore) {
				if (p.style.getPropertyValue("--gistwise-top") !== gwOurs.get(p) || p.style.getPropertyPriority("--gistwise-top") !== "") continue;
				if (was.prio) p.style.setProperty("--gistwise-top", was.v, was.prio);
				else p.setCssProps({ "--gistwise-top": was.v });
			}
			gwBefore.clear();
			gwOurs.clear();
		};
		const clear = () => {
			for (const e of Array.from(doc.querySelectorAll(".lg-sb-hide"))) e.classList.remove("lg-sb-hide");
			for (const e of Array.from(doc.querySelectorAll(".lg-sb-over"))) e.classList.remove("lg-sb-over");
			B.setCssProps({ "--lg-sb-room": "" });
			giveGW();
		};

		let raf = 0;
		let told = false; // runs every 500 ms: a failure is told once
		const run = () => {
			raf = 0;
			if (B.classList.contains("is-mobile")) {
				clear();
				return;
			}
			const sb = doc.querySelector<HTMLElement>(".status-bar");
			if (!shown(sb)) {
				room(null, null);
				return;
			}
			try {
				room(sb, fitBar(sb));
				liftGW(sb);
			} catch (e) {
				if (!told) console.error("Lucent Glass Studio: part status-room", e);
				told = true;
			}
		};
		const later = () => {
			if (!raf) raf = win.requestAnimationFrame(run);
		};
		/* Our own classes (lg-sb-hide on the items, lg-sb-over on the column) are not a reason to measure again: else every
		   run made the next one, each frame for as long as the window was open (step 6, Codex п. 11: 1267 changes in the
		   status bar in 3 s of rest on the stand PC). */
		const OWN = /(^|\s)lg-sb-(hide|over)(?=\s|$)/g;
		const ownOnly = (m: MutationRecord, t: Element) =>
			m.type === "attributes" &&
			m.attributeName === "class" &&
			(m.oldValue ?? "").replace(OWN, " ").trim().split(/\s+/).sort().join(" ") === (t.getAttribute("class") ?? "").replace(OWN, " ").trim().split(/\s+/).sort().join(" ");
		const mo = new win.MutationObserver((list) => {
			for (const m of list) {
				const t = asElement(m.target);
				if (t && (t.classList.contains("gistwise-panel") || t.closest(".status-bar") || t.classList.contains("workspace-split"))) {
					if (ownOnly(m, t)) continue;
					later();
					return;
				}
			}
		});
		mo.observe(B, { subtree: true, attributes: true, attributeFilter: ["class", "style"], attributeOldValue: true, childList: true });
		this.onWorkspace(undo, "layout-change", later);
		this.onWorkspace(undo, "resize", later);
		const iv = win.setInterval(later, 500);
		win.addEventListener("resize", later);
		later();
		undo(() => {
			mo.disconnect();
			win.clearInterval(iv);
			win.removeEventListener("resize", later);
			if (raf) win.cancelAnimationFrame(raf);
			clear();
		});
	}
}
