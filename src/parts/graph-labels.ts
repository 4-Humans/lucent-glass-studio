/**
 * Part «Граф: подписи точек» (was the trial insert phone-graph-labels.js, 07.12 06:35–06:43). Phone and tablet.
 *
 * Owner 07.12: «шрифт у точек сделать больше, надпись чуть пониже от точки». CSS cannot reach it: the label's size is in
 * the graph's code (getTextStyle: 14 + the point's size / 4); the theme gives only the colour.
 *  - Labels: font ×30/17 (17 → 30 px at an ordinary point, owner 06:40); 7.5 graph units further from the point
 *    (≈ +6 css px at the usual zoom; owner: «опусти ещё на 2»).
 *  - Dimming by zoom (owner 06:43): a graph zoomed out (scale ≤ 0.6) shows labels at 55 %, they grow smoothly when
 *    zooming in, from scale 1.0 at 100 % as stock. The theme's colour stays, only the alpha changes; the stock fading
 *    (its threshold) works as before, ours on top.
 *
 * The insert patched the nodes of the first graph tab open at its start. The part patches the graph's node type the
 * first time any graph (global or local) has nodes, so graphs opened later get it too; the wrappers come off with the
 * part (monkey-around), and every graph draws its labels again.
 */
import { Platform } from "obsidian";
import { around } from "monkey-around";
import { Part, type Where } from "../core/part";

const FONT = 30 / 17;
const GAP = 7.5;
const S0 = 0.6;
const S1 = 1.0;
const A0 = 0.55;

/** Pure: the labels' strength for a zoom scale (55 % at ≤ 0.6, smooth step, 100 % from 1.0). */
export function labelDim(scale: number): number {
	const x = Math.min(1, Math.max(0, (scale - S0) / (S1 - S0)));
	return A0 + (1 - A0) * x * x * (3 - 2 * x);
}

/** Pure: the label's font size (rounded to 0.1 px). */
export function labelFont(size: number): number {
	return Math.round(size * FONT * 10) / 10;
}

/** Pure: the label's y under its point. */
export function labelY(circleY: number, nodeSize: number, nodeScale: number): number {
	return circleY + (nodeSize + 5 + GAP) * nodeScale;
}

interface GText {
	y: number;
	alpha: number;
}
interface GRenderer {
	nodes: GNode[];
	scale: number;
	nodeScale: number;
	changed(): void;
	containerEl?: HTMLElement;
}
interface GNode {
	text?: GText | null;
	circle?: { y: number } | null;
	renderer: GRenderer;
	fontDirty?: boolean;
	getSize(): number;
}
type Fn = (...a: unknown[]) => unknown;

export class GraphLabels extends Part {
	readonly id = "graph-labels";
	readonly where: Where = "all";
	private unpatch: (() => void) | null = null;
	/** The alpha the graph gave and the one we set, per label (the graph keeps its own between frames). */
	private alphas = new WeakMap<GText, { base: number; set: number }>();

	private renderers(): GRenderer[] {
		const ws = this.ctx.app.workspace;
		return [...ws.getLeavesOfType("graph"), ...ws.getLeavesOfType("localgraph")]
			.map((l) => (l.view as unknown as { renderer?: GRenderer }).renderer)
			.filter((r): r is GRenderer => !!r && Array.isArray(r.nodes));
	}

	private redraw(): void {
		for (const r of this.renderers()) {
			for (const n of r.nodes) n.fontDirty = true;
			r.changed();
		}
	}

	/** Phone or tablet, by the window the graph is drawn in. */
	private static on(node: GNode): boolean {
		const body = node.renderer?.containerEl?.ownerDocument?.body ?? activeDocument.body;
		return body.classList.contains("is-phone") || body.classList.contains("is-tablet");
	}

	private static wanted(): boolean {
		const B = activeDocument.body;
		return Platform.isMobile || B.classList.contains("is-phone") || B.classList.contains("is-tablet");
	}

	private patch(): boolean {
		if (this.unpatch) return true;
		/* Only where the labels are changed at all: a phone or a tablet (Codex 14.12, п. 17). On a computer Obsidian's graph
		   is not touched. The stand's phone mode puts is-phone on a computer: looked at again on each layout change. */
		if (!GraphLabels.wanted()) return false;
		const n0 = this.renderers()
			.flatMap((r) => r.nodes)
			.find((n) => !!n);
		if (!n0) return false;
		const proto = Object.getPrototypeOf(n0) as Record<string, Fn>;
		// Only the graph this was made for: both functions there (a newer Obsidian may build its nodes otherwise).
		if (typeof proto.getTextStyle !== "function" || typeof proto.render !== "function") return false;
		const alphas = this.alphas;
		this.unpatch = around(proto, {
			getTextStyle(next) {
				return function (this: GNode, ...a: unknown[]) {
					const s = next.apply(this, a) as { fontSize: number };
					if (GraphLabels.on(this)) s.fontSize = labelFont(s.fontSize);
					return s;
				};
			},
			render(next) {
				return function (this: GNode, ...a: unknown[]) {
					const res = next.apply(this, a);
					try {
						const tx = this.text;
						if (tx && this.circle && GraphLabels.on(this)) {
							tx.y = labelY(this.circle.y, this.getSize(), this.renderer.nodeScale);
							const had = alphas.get(tx);
							const base = had && tx.alpha === had.set ? had.base : tx.alpha;
							tx.alpha = base * labelDim(this.renderer.scale);
							alphas.set(tx, { base, set: tx.alpha });
						}
					} catch {
						// a node without its parts this frame: drawn as stock
					}
					return res;
				};
			},
		});
		this.redraw();
		return true;
	}

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		// The graph builds its nodes a moment after it opens: try on each layout change, then a few times more.
		let tries = 0;
		let timer = 0;
		const attempt = () => {
			win.clearTimeout(timer);
			if (!GraphLabels.wanted() || this.patch()) return;
			if (tries++ < 10) timer = win.setTimeout(attempt, 500);
		};
		this.onWorkspace(undo, "layout-change", () => {
			tries = 0;
			attempt();
		});
		attempt();
		undo(() => win.clearTimeout(timer));
	}

	onunload(): void {
		super.onunload();
		if (this.unpatch) {
			this.unpatch();
			this.unpatch = null;
			this.redraw();
		}
	}
}
