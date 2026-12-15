/**
 * Part «Бегущая подсказка в поле» (were the trial inserts phone-placeholder-marquee.js, 07.12 08:05 screen 6, and
 * pc-placeholder-marquee.js, 08.12). Everywhere. Owner: «текст „Введите имя файла для создания или…“ не влазит — пусть
 * идёт бегущей строкой».
 *  - A text field whose hint (placeholder) does not fit: the hint itself turns invisible (its place and colour stay) and a
 *    layer with the same text, font and colour lies over the field, cut at the field's inner edges with a soft 10 px fade.
 *    On the right the text ends 8 px before a button inside the field (the cross); on the left the fade never goes
 *    within 4 px of an icon (GistWise's magnifier). Motion: pause 1.5 s → slowly to the end (40 px/s) → pause 1.5 s →
 *    back, round and round; only transform moves. Typing hides the layer, clearing brings it back (:placeholder-shown).
 *    «Меньше движения»: the text stands, with an ellipsis. A hint that fits changes nothing.
 *  - Any field (windows, search, the graph's group fields, the Legend's search, plugins' search in settings, GistWise);
 *    new windows at once, fields inside panels 250 ms after the change, and on focus, resize and theme change.
 *  - Computer (08.12 К9): a field can change width (GistWise widens when opened) or hint text with no new nodes, so each
 *    field is watched (size: 150 ms after it settles; hint: at once) and the layer is tied to both edges, not a width.
 *  - The sort list of search (09.12, owner 03:56: «текст в кнопке сортировки — бегущей строкой»): the closed list's own
 *    text hides (-webkit-text-fill-color), a layer with the chosen option runs the same way up to the arrow; the list
 *    opens as before. Only the list in .search-results-info; Obsidian's measuring copy (.is-measuring) is left alone.
 * Changes inside the editor's text are not watched.
 */
import { Part, asElement, asHTMLElement, elIn, type Where } from "../core/part";

const SPEED = 40;
const PAUSE = 1500;
const FADE = 10;
const SEL =
	".prompt-input-container>input, .search-input-container>input, .gistwise-field>input.gistwise-input, .gcl-search-field>input, input[placeholder]:is([type=text],[type=search],:not([type])):not(.lg-slider-num):not(.cm-editor input):not(.metadata-property input):not(.bases-td input)";
const SSEL = ".search-results-info>select.dropdown:not(.is-measuring)";
const EASE = "animation-timing-function:cubic-bezier(.45,0,.55,1)";
/**
 * The part's styles live in its own sheet, after the theme, like the insert's style element at the end of head: the theme
 * shows the search field's hint (opacity 1) with the same weight, and Obsidian puts plugin styles before the theme.
 */
const MASK = "linear-gradient(90deg,transparent,#000 10px,#000 calc(100% - 10px),transparent)";
const BASE = [
	"body.is-mobile.is-mobile input.lg-ph-on.lg-ph-on::placeholder,body:not(.is-mobile):not(.is-mobile) input.lg-ph-on.lg-ph-on::placeholder{opacity:0}",
	`.lg-ph-box{position:absolute;box-sizing:border-box;overflow:hidden;white-space:nowrap;pointer-events:none;z-index:1;-webkit-mask-image:var(--lg-ph-mk,${MASK});mask-image:var(--lg-ph-mk,${MASK})}`,
	".lg-ph-text{display:inline-block;padding-inline:10px;will-change:transform}",
	"input:not(:placeholder-shown)~.lg-ph-box{visibility:hidden}",
	"body.lg-less-motion .lg-ph-box.lg-ph-box{-webkit-mask-image:none!important;mask-image:none!important;text-overflow:ellipsis;padding:0 10px 0 var(--lg-ph-pl,10px)!important}",
	"body.lg-less-motion .lg-ph-text.lg-ph-text{display:inline;padding:0!important;animation:none!important;will-change:auto}",
	"select.lg-ph-sel-on.lg-ph-sel-on{-webkit-text-fill-color:transparent}",
	"select.lg-ph-sel-on.lg-ph-sel-on :is(option,optgroup){-webkit-text-fill-color:currentColor}",
].join("\n");

/** Keyframes of one run over `dist` px, pure, for tests: name, total ms and the rule's text. */
export function runFrames(dist: number): { name: string; total: number; css: string } {
	const key = Math.round(dist);
	const move = (key / SPEED) * 1000;
	const total = 2 * PAUSE + 2 * move;
	const a = (PAUSE / total) * 100;
	const b = ((PAUSE + move) / total) * 100;
	const c = ((2 * PAUSE + move) / total) * 100;
	const name = `lg-ph-${key}`;
	const css = `@keyframes ${name}{0%{transform:translateX(0);${EASE}}${a.toFixed(2)}%{transform:translateX(0);${EASE}}${b.toFixed(2)}%{transform:translateX(-${key}px);${EASE}}${c.toFixed(2)}%{transform:translateX(-${key}px);${EASE}}100%{transform:translateX(0)}}`;
	return { name, total: Math.round(total), css };
}

const fadeMask = (padL: number) => `linear-gradient(90deg,transparent,#000 ${padL}px,#000 calc(100% - ${FADE}px),transparent)`;
const noPseudo = (v: string) => v === "none";

export class Marquee extends Part {
	readonly id = "marquee";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const desktop = !doc.body.classList.contains("is-mobile");
		const sheet = new win.CSSStyleSheet();
		sheet.replaceSync(BASE);
		doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
		const frames = new Map<number, [string, number]>();
		const kf = (dist: number): [string, number] => {
			const key = Math.round(dist);
			const had = frames.get(key);
			if (had) return had;
			const f = runFrames(key);
			sheet.insertRule(f.css, sheet.cssRules.length);
			const r: [string, number] = [f.name, f.total];
			frames.set(key, r);
			return r;
		};
		const ctx = elIn(doc, "canvas").getContext("2d");
		const madeRel = new Set<HTMLElement>();
		/* Set to false by the undo below: a timer or a frame asked before it does nothing after (Codex 14.12, п. 9). */
		let live = true;
		const rel = (c: HTMLElement) => {
			for (const x of madeRel) if (!x.isConnected) madeRel.delete(x);
			if (win.getComputedStyle(c).position === "static") {
				c.classList.add("lgs-pos-rel");
				madeRel.add(c);
			}
		};
		const newBox = (c: HTMLElement, cls: string) => {
			const box = c.createSpan({ cls });
			box.createSpan({ cls: "lg-ph-text" });
			return box;
		};

		// ── Fields ──
		const off = (i: HTMLInputElement) => {
			i.classList.remove("lg-ph-on");
			i.parentElement?.querySelector(":scope>.lg-ph-box")?.remove();
		};
		// Computer (К9): each field is watched for size and hint changes.
		const seen = new WeakSet<HTMLInputElement>();
		const wait = new WeakMap<HTMLInputElement, number>();
		const again = (i: HTMLInputElement) => {
			this.cancelLater(win, wait.get(i));
			wait.set(
				i,
				// The part's own timer: never runs after the part left the window (DeepSeek 15.12 повторно, п. 12).
				this.later(win, () => {
					wait.delete(i);
					if (i.isConnected) setup(i);
				}, 150),
			);
		};
		const ro = desktop
			? new win.ResizeObserver((es) => {
					for (const e of es) {
						const i = asInput(e.target);
						if (i) again(i);
					}
				})
			: null;
		const moPh = desktop
			? new win.MutationObserver((ms) => {
					for (const m of ms) {
						const i = asInput(m.target);
						if (i) this.frame(win, () => setup(i));
					}
				})
			: null;
		const watch = (i: HTMLInputElement) => {
			if (!desktop || seen.has(i)) return;
			seen.add(i);
			ro?.observe(i);
			moPh?.observe(i, { attributes: true, attributeFilter: ["placeholder"] });
		};
		const setup = (i: HTMLInputElement) => {
			if (!live) return;
			watch(i);
			const c = i.parentElement;
			const ph = i.placeholder;
			if (!c || !ph || !i.isConnected) return off(i);
			const ir = i.getBoundingClientRect();
			if (ir.width <= 0 || !ctx) return;
			const cs = win.getComputedStyle(i);
			ctx.font = cs.font;
			const tw = ctx.measureText(ph).width;
			const pl = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
			const pr = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
			// The right edge of the text: not within 8 px of a button inside the field (the cross, «создать»).
			let right = ir.right - pr;
			let btn = Infinity;
			for (const b of Array.from(c.children)) {
				if (b === i || b.classList.contains("lg-ph-box")) continue;
				if (!b.childElementCount && noPseudo(win.getComputedStyle(b, "::after").content)) continue;
				const r = b.getBoundingClientRect();
				if (r.width > 0 && r.left > ir.left + pl + 40) {
					right = Math.min(right, r.left - 8);
					btn = Math.min(btn, r.left);
				}
			}
			// The left edge: the fade never within 4 px of an icon on the left (GistWise's magnifier).
			const cl = ir.left + pl;
			let left = cl - FADE;
			for (const b of Array.from(c.children)) {
				if (b === i || b.classList.contains("lg-ph-box")) continue;
				const r = b.getBoundingClientRect();
				if (r.width > 0 && r.right <= cl + 2) left = Math.max(left, r.right + 4);
			}
			const padL = Math.max(2, cl - left);
			left = cl - padL;
			// Computer (К9): the layer's right edge never past the field nor within 2 px of a button; the fade inside that.
			let boxR = 0;
			if (desktop) {
				boxR = Math.min(right + FADE, ir.right, btn - 2);
				right = boxR - FADE;
			}
			const avail = right - cl;
			if (tw <= avail + 0.5) return off(i);
			const box = asHTMLElement(c.querySelector(":scope>.lg-ph-box")) ?? newBox(c, "lg-ph-box");
			rel(c);
			const cr = c.getBoundingClientRect();
			const t = asHTMLElement(box.firstElementChild);
			if (!t) return;
			if (t.textContent !== ph) t.textContent = ph;
			const mk = fadeMask(padL);
			box.setCssStyles({
				left: `${left - cr.left}px`,
				right: desktop ? `${cr.right - boxR}px` : "",
				width: desktop ? "" : `${avail + padL + FADE}px`,
				top: `${ir.top - cr.top}px`,
				height: `${ir.height}px`,
				font: cs.font,
				lineHeight: `${ir.height}px`,
				color: win.getComputedStyle(i, "::placeholder").color,
			});
			// The fade goes in by a custom property: the sheet gives it to the prefixed and the plain mask (older WebView).
			box.setCssProps({ "--lg-ph-mk": mk, "--lg-ph-pl": `${padL}px` });
			const [n, dur] = kf(tw - avail + 2);
			t.setCssStyles({ paddingLeft: `${padL}px`, animation: `${n} ${dur}ms infinite` });
			i.classList.add("lg-ph-on");
		};
		const scan = (root: Element) => {
			const list = root.matches(SEL) ? [root] : Array.from(root.querySelectorAll(SEL));
			for (const el of list) {
				const i = asInput(el);
				if (i) this.frame(win, () => setup(i));
			}
		};

		// ── The sort list ──
		const sOff = (s: HTMLSelectElement) => {
			s.classList.remove("lg-ph-sel-on");
			s.parentElement?.querySelector(":scope>.lg-ph-box.lg-ph-sel")?.remove();
		};
		const sSetup = (s: HTMLSelectElement) => {
			if (!live) return;
			const c = s.parentElement;
			if (!c || !s.isConnected || !ctx) return;
			const sr = s.getBoundingClientRect();
			if (sr.width <= 0) return;
			const txt = (s.selectedOptions[0]?.textContent ?? "").trim();
			if (!txt) return sOff(s);
			const cs = win.getComputedStyle(s);
			ctx.font = cs.font;
			const tw = ctx.measureText(txt).width;
			const cl = sr.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
			const right = sr.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
			const avail = right - cl;
			if (tw <= avail + 0.5) return sOff(s);
			const box = asHTMLElement(c.querySelector(":scope>.lg-ph-box.lg-ph-sel")) ?? newBox(c, "lg-ph-box lg-ph-sel");
			rel(c);
			const cr = c.getBoundingClientRect();
			const t = asHTMLElement(box.firstElementChild);
			if (!t) return;
			if (t.textContent !== txt) t.textContent = txt;
			const padL = Math.min(FADE, Math.max(2, cl - sr.left));
			box.setCssStyles({
				left: `${cl - padL - cr.left}px`,
				top: `${sr.top - cr.top}px`,
				width: `${avail + padL + FADE}px`,
				height: `${sr.height}px`,
				font: cs.font,
				lineHeight: `${sr.height}px`,
				color: cs.color,
			});
			box.setCssProps({ "--lg-ph-pl": `${padL}px` });
			const [n, dur] = kf(tw - avail + 2);
			t.setCssStyles({ paddingLeft: `${padL}px` });
			if (t.dataset.lgKf !== n) {
				t.dataset.lgKf = n;
				t.setCssStyles({ animation: `${n} ${dur}ms infinite` });
			}
			s.classList.add("lg-ph-sel-on");
		};
		const sSeen = new WeakSet<Element>();
		const sRo = new win.ResizeObserver((es) => {
			for (const e of es) {
				const s = asSelect(e.target);
				if (s) this.frame(win, () => sSetup(s));
			}
		});
		const sScan = () => {
			for (const el of Array.from(doc.querySelectorAll(SSEL))) {
				const s = asSelect(el);
				if (!s) continue;
				if (!sSeen.has(s)) {
					sSeen.add(s);
					sRo.observe(s);
				}
				this.frame(win, () => sSetup(s));
			}
		};

		// ── When to look again ──
		let tm = 0;
		let sTm = 0;
		const later = () => {
			win.clearTimeout(tm);
			tm = win.setTimeout(() => scan(doc.body), 250);
		};
		const sLater = () => {
			win.clearTimeout(sTm);
			sTm = win.setTimeout(sScan, 250);
		};
		const both = () => {
			later();
			sLater();
		};
		// New windows on <body>: at once.
		undo(
			this.ctx.observer.onBodyChildren(doc, (records) => {
				for (const m of records) for (const n of Array.from(m.addedNodes)) {
					const e = asElement(n);
					if (e) scan(e);
				}
			}),
		);
		// Fields inside panels: 250 ms after the change. Our own layers and the editor's text are not a change.
		const deep = new win.MutationObserver((ms) => {
			for (const m of ms) {
				if (asElement(m.target)?.closest(".cm-content")) continue;
				for (const n of Array.from(m.addedNodes)) {
					const e = asElement(n);
					if (e && !e.classList.contains("lg-ph-box") && !e.closest(".lg-ph-box")) {
						both();
						return;
					}
				}
			}
		});
		deep.observe(doc.body, { childList: true, subtree: true });
		const onFocus = (e: FocusEvent) => {
			const i = asInput(e.target);
			if (i && i.matches(SEL)) setup(i);
		};
		const onChange = (e: Event) => {
			const s = asSelect(e.target);
			if (s && s.matches(SSEL)) this.frame(win, () => sSetup(s));
		};
		this.listen(doc, undo, "focusin", onFocus);
		this.listen(doc, undo, "change", onChange);
		win.addEventListener("resize", both);
		this.onWorkspace(undo, "css-change", both);
		scan(doc.body);
		sScan();

		undo(() => {
			live = false;
			deep.disconnect();
			ro?.disconnect();
			moPh?.disconnect();
			sRo.disconnect();
			win.clearTimeout(tm);
			win.clearTimeout(sTm);
			win.removeEventListener("resize", both);
			doc.querySelectorAll(".lg-ph-box").forEach((b) => b.remove());
			doc.querySelectorAll("input.lg-ph-on").forEach((i) => i.classList.remove("lg-ph-on"));
			doc.querySelectorAll("select.lg-ph-sel-on").forEach((s) => s.classList.remove("lg-ph-sel-on"));
			for (const c of madeRel) c.classList.remove("lgs-pos-rel");
			doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((x) => x !== sheet);
		});
	}
}

function asInput(n: unknown): HTMLInputElement | null {
	const el = asHTMLElement(n);
	return el && el.tagName === "INPUT" ? (el as HTMLInputElement) : null;
}

function asSelect(n: unknown): HTMLSelectElement | null {
	const el = asHTMLElement(n);
	return el && el.tagName === "SELECT" ? (el as HTMLSelectElement) : null;
}
