/**
 * Part «Предел стекла под текстом» (were the trial inserts phone-glass-floor.js, 07.12 18:46 п. 79, and pc-glass-floor.js,
 * 08.12). Everywhere. Owner 07.12 18:37: a lower limit of glass density for layers with text — windows, sheets, menus,
 * panels over the window (the graph's gear panel, the Legend, GistWise, notices).
 *  - The limit is by readability: the layer's normal text (--text-normal) keeps a contrast of at least 4.5:1 over any
 *    background under the glass (black to white; blur does not count: at blur 0 anything can be under the glass). Muted
 *    and accent text do not raise it (else every theme's default menus would get denser, on accepted screens).
 *  - Not a number: it is counted from the theme's real colours — the glass colour (--lg-pop-c), the text colour the theme
 *    sets at that density (--lg-ink-pop through --lg-under-pop) and the accent. The text colour formulas are not repeated
 *    here: they are taken from the theme's rules as written and worked out on a hidden sample, the page is not touched.
 *  - Counted again when the theme, look, glass, accent or settings change (theme-* and lg-* classes, --lg-* and --accent-*
 *    on <body>, css-change). Not on every tap: Obsidian puts mobile-tap on <body> per touch and keyboard-animating per
 *    keyboard move (п. 116, 70 ms of main thread on Xiaomi each time).
 *  - The density slider moves as before; the limit goes to --lg-glass-floor and only the density over the window
 *    (--lg-glass-pop: menus, sheets, windows, second-layer panels, notices) takes it. Panels and the note (--lg-glass) do not.
 *  - The sample is put back if something removed it (08.12 К8: a stand script removed every .hover-popover; with no
 *    sample the limit came out 100 % and all menus turned solid).
 * `info()` gives the numbers and the hint text for the settings screen (later in step 3).
 */
import { Part, elIn, type Where } from "../core/part";

/** The density over the window, held at the limit. In the part's own sheet: after the theme, like the inserts' <style>. */
const POP = "clamp(var(--lg-glass-floor,0%),calc(var(--lg-glass) + var(--lg-pop-add)),100%)";
/** The sample's own rules live here too, not in styles.css: on «plugin off → on» the part starts before Obsidian has
 *  attached styles.css, and a sample without them reads the text colour as the glass colour → limit 100 %, solid menus. */
const PROBE = [
	".lg-floor-probe{display:none!important}",
	'.lg-floor-probe [data-k="tn"]{color:var(--text-normal)}',
	'.lg-floor-probe [data-k="ta"]{color:var(--text-accent)}',
	'.lg-floor-probe [data-k="tm"]{color:var(--text-muted)}',
	'.lg-floor-probe [data-k="c"]{color:var(--lg-pop-c)}',
	'.lg-floor-probe [data-k="a"]{opacity:var(--lg-glass-pop)}',
].join("");
const RULE = `body:is(.is-phone,.is-tablet,:not(.is-mobile)){--lg-glass-pop:${POP}}${PROBE}`;
/** The theme's chain «density → colour under the glass → text colour». */
const CHAIN = ["--lg-under-pop", "--lg-ink-pop", "--text-normal", "--text-muted", "--text-accent"] as const;
const SAMPLE_KEYS = ["tn", "ta", "tm", "c", "a"] as const;

// ── Pure colour rules (tests) ─────────────────────────────────────────────────

export type RGB = [number, number, number];

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
/** Relative luminance (WCAG). */
export function luminance(c: RGB): number {
	return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}
export function contrast(a: RGB, b: RGB): number {
	const x = luminance(a);
	const y = luminance(b);
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** The worst contrast of text t over glass of colour c and density a: anything from black to white under it (sRGB mix). */
export function worstContrast(t: RGB, c: RGB, a: number): number {
	const k0 = c.map((v) => v * a) as RGB;
	const k1 = c.map((v) => v * a + 1 - a) as RGB;
	const yt = luminance(t);
	const y0 = luminance(k0);
	const y1 = luminance(k1);
	if (yt > Math.min(y0, y1) && yt < Math.max(y0, y1)) return 1;
	return Math.min(contrast(t, k0), contrast(t, k1));
}
/** The least density 0…100 at which ok() holds (it never stops holding as density grows); null when not even at 100. */
export function leastDensity(ok: (a: number) => boolean): number | null {
	if (!ok(100)) return null;
	if (ok(0)) return 0;
	let lo = 0;
	let hi = 100;
	while (hi - lo > 1) {
		const m = (lo + hi) >> 1;
		if (ok(m)) hi = m;
		else lo = m;
	}
	return hi;
}
/**
 * The same least density, asked in two rounds instead of one value at a time: first every tenth (0, 10 … 100), then the
 * nine numbers inside the tenth where it starts to hold. Each round is one style count of the page instead of seven to
 * nine (step 6 trace: 160 ms per window per setting on the stand PC). Same answer as leastDensity while ok() never stops
 * holding as density grows (the rule both rely on).
 */
export function leastDensityBatched(okMany: (as: number[]) => boolean[]): number | null {
	const tens = Array.from({ length: 11 }, (_, i) => i * 10);
	const r1 = okMany(tens);
	if (!r1[10]) return null;
	if (r1[0]) return 0;
	const i = r1.findIndex(Boolean);
	const hi = tens[i] ?? 100;
	const inner = Array.from({ length: 9 }, (_, j) => hi - 9 + j);
	const r2 = okMany(inner);
	const j = r2.findIndex(Boolean);
	return j === -1 ? hi : (inner[j] ?? hi);
}

/** The recount key: only what colours depend on (theme-* and lg-* classes, --lg-* / --accent-* on <body>). */
export function floorKey(classes: readonly string[], style: string): string {
	const cls = classes.filter((c) => /^(theme-|lg-)/.test(c) && c !== "lg-gw-up").join(" ");
	const vars = style
		.split(";")
		.map((x) => x.trim())
		.filter((x) => /^--(lg-|accent-)/.test(x) && !/^--lg-(glass-floor|ntry-bottom)\s*:/.test(x))
		.join(";");
	return `${cls}|${vars}`;
}

export interface FloorInfo {
	floor: number;
	cr: number;
	raw: number;
	wn: number;
	wm: number;
	wa: number;
	ms: number;
	fm?: number | null;
	fa?: number | null;
}

interface DocFloor {
	doc: Document;
	win: Window & typeof globalThis;
	probe: HTMLElement;
	parts: Record<(typeof SAMPLE_KEYS)[number], HTMLElement>;
	cx: CanvasRenderingContext2D | null;
	/** The rules that set any property of the chain, in page order; null until read (again after css-change). */
	cand: Array<{ sel: string; vals: Partial<Record<(typeof CHAIN)[number], string>> }> | null;
	/** The sheets the list was read from: another <style> on the page (a snippet, a plugin) means read again. */
	sheets: StyleSheet[];
	/** More samples like the first, one per density asked in the same round (made when first needed). */
	pool: Array<{ el: HTMLElement; parts: DocFloor["parts"] }>;
}

type Sample = { tn: RGB; tm: RGB; ta: RGB; c: RGB };

export class GlassFloor extends Part {
	readonly id = "glass-floor";
	readonly where: Where = "all";
	private floors = new Map<Document, DocFloor>();

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const B = doc.body;
		const isPhone = B.classList.contains("is-phone") || B.classList.contains("is-tablet");
		if (!isPhone && B.classList.contains("is-mobile")) return;

		const sheet = new win.CSSStyleSheet();
		sheet.replaceSync(RULE);
		doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
		undo(() => (doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((x) => x !== sheet)));

		// The sample: a layer over the window (hover-popover is in the theme's list of such places), never shown.
		// Made inside <body> (createDiv on the document itself would try to add a second root).
		const probe = B.createDiv({ cls: "hover-popover lg-floor-probe lgs-gone", attr: { "aria-hidden": "true" } });
		const parts = {} as DocFloor["parts"];
		for (const k of SAMPLE_KEYS) parts[k] = probe.createEl("i", { attr: { "data-k": k } });
		const cv = elIn(doc, "canvas");
		cv.width = cv.height = 1;
		const st: DocFloor = { doc, win, probe, parts, cx: cv.getContext("2d", { willReadFrequently: true }), cand: null, sheets: [], pool: [] };
		this.floors.set(doc, st);
		undo(() => {
			this.floors.delete(doc);
			probe.remove();
			for (const x of st.pool) x.el.remove();
			st.pool = [];
			B.style.removeProperty("--lg-glass-floor");
		});

		let last = "";
		let busy = false;
		const apply = () => {
			if (busy) return;
			busy = true;
			try {
				const v = `${this.compute(st, false).floor}%`;
				if (B.style.getPropertyValue("--lg-glass-floor") !== v) B.setCssProps({ "--lg-glass-floor": v });
			} finally {
				busy = false;
			}
		};
		const keyOf = () => floorKey(Array.from(B.classList), B.getAttribute("style") ?? "");
		let q = 0;
		const later = () => {
			if (busy || q || keyOf() === last) return;
			q = win.requestAnimationFrame(() => {
				q = 0;
				const key = keyOf();
				if (key === last) return;
				last = key;
				apply();
			});
		};
		const mo = new win.MutationObserver(later);
		mo.observe(B, { attributes: true, attributeFilter: ["class", "style"] });
		this.onWorkspace(undo, "css-change", () => {
			st.cand = null;
			last = "";
			later();
		});
		undo(() => {
			mo.disconnect();
			if (q) win.cancelAnimationFrame(q);
		});
		apply();
		last = keyOf();
	}

	/** Numbers for the settings screen: the limit, contrasts, what muted and accent text would need, and the hint. */
	info(doc: Document): (FloorInfo & { hint: string }) | null {
		const st = this.floors.get(doc);
		if (!st) return null;
		const i = this.compute(st, true);
		return {
			...i,
			hint: `Меню, шторки, окна и панели с текстом не станут прозрачнее ${i.floor} %: иначе текст на них читался бы плохо (контраст ниже 4,5:1 над светлым или тёмным фоном). Ползунок двигается как раньше; предел считается от цветов стекла и текста темы и меняется вместе с ними.`,
		};
	}

	/**
	 * The theme's own declarations for the chain: the last matching rule of each property, as written.
	 * Reading every rule of the page (the theme is 600 KB) took 70 ms and more each time a class on <body> changed, in every
	 * window (step 6 trace: 240 ms per setting on the stand PC with the settings window open). So the rules that set the
	 * chain are listed once, until css-change or another sheet on the page, and each count only matches those few.
	 */
	private decls(st: DocFloor): Partial<Record<(typeof CHAIN)[number], string>> {
		const out: Partial<Record<(typeof CHAIN)[number], string>> = {};
		const B = st.doc.body;
		for (const c of this.candidates(st)) {
			let ok = false;
			try {
				ok = st.probe.matches(c.sel) || B.matches(c.sel);
			} catch {
				// A selector this browser does not know.
			}
			if (!ok) continue;
			Object.assign(out, c.vals);
		}
		return out;
	}

	private candidates(st: DocFloor): NonNullable<DocFloor["cand"]> {
		const sheets = Array.from(st.doc.styleSheets);
		if (st.cand && sheets.length === st.sheets.length && sheets.every((x, i) => x === st.sheets[i])) return st.cand;
		const list: NonNullable<DocFloor["cand"]> = [];
		const walk = (rules: CSSRuleList) => {
			for (const r of Array.from(rules)) {
				const style = (r as CSSStyleRule).style as CSSStyleDeclaration | undefined;
				const sel = (r as CSSStyleRule).selectorText;
				const inner = (r as CSSGroupingRule).cssRules;
				if (typeof sel !== "string" || !style) {
					if (inner) {
						try {
							walk(inner);
						} catch {
							// A sheet we may not read.
						}
					}
					continue;
				}
				let vals: Partial<Record<(typeof CHAIN)[number], string>> | null = null;
				for (const n of CHAIN) {
					const v = style.getPropertyValue(n);
					if (v) (vals ??= {})[n] = v.trim();
				}
				if (vals) list.push({ sel, vals });
			}
		};
		for (const s of sheets) {
			try {
				walk(s.cssRules);
			} catch {
				// A sheet from elsewhere: not readable.
			}
		}
		st.cand = list;
		st.sheets = sheets;
		return list;
	}

	/** Any CSS colour → sRGB 0…1, through a 1 px canvas (it knows oklch, color(srgb …), rgb). */
	private rgb(st: DocFloor, s: string): RGB {
		const cx = st.cx;
		if (!cx) return [0, 0, 0];
		cx.clearRect(0, 0, 1, 1);
		cx.fillStyle = "#000";
		cx.fillStyle = s;
		cx.fillRect(0, 0, 1, 1);
		const d = cx.getImageData(0, 0, 1, 1).data;
		return [(d[0] ?? 0) / 255, (d[1] ?? 0) / 255, (d[2] ?? 0) / 255];
	}

	private clearProbe(st: DocFloor): void {
		st.probe.removeAttribute("style");
	}

	/** n samples in all (the first and the pool), each in <body> right after the first. */
	private samples(st: DocFloor, n: number): Array<{ el: HTMLElement; parts: DocFloor["parts"] }> {
		while (st.pool.length < n) {
			const el = st.doc.body.createDiv({ cls: "hover-popover lg-floor-probe lgs-gone", attr: { "aria-hidden": "true" } });
			const parts = {} as DocFloor["parts"];
			for (const k of SAMPLE_KEYS) parts[k] = el.createEl("i", { attr: { "data-k": k } });
			st.pool.push({ el, parts });
		}
		for (const x of st.pool) if (!x.el.isConnected) st.doc.body.append(x.el);
		return st.pool.slice(0, n);
	}

	private compute(st: DocFloor, diag: boolean): FloorInfo {
		const { probe, win, doc } = st;
		const B = doc.body;
		if (!probe.isConnected && this.floors.get(doc) === st) B.append(probe);
		const t0 = win.performance.now();
		const need0 = parseFloat(win.getComputedStyle(B).getPropertyValue("--lg-glass-floor-cr")) || 4.5;
		const D = this.decls(st);
		const chain: Record<string, string> = {};
		for (const n of CHAIN) {
			const v = D[n];
			if (v) chain[n] = v;
		}
		this.clearProbe(st);
		// The density the settings give, without the limit: the same declaration as on <body>, on the sample with limit 0.
		// Read together with the first round below: one style count for both.
		probe.setCssProps({ "--lg-glass-floor": "0%", "--lg-glass-pop": POP });
		let raw0: number | null = null;
		const seen = new Map<number, Sample>();
		/* Colours at many densities with one style count: each density on its own sample, all set first, then all read. */
		const round = (as: number[]) => {
			const want = as.filter((a) => !seen.has(a));
			if (!want.length) return;
			const ss = this.samples(st, want.length);
			want.forEach((a, i) => {
				const x = ss[i];
				if (!x) return;
				x.el.removeAttribute("style");
				x.el.setCssProps({ "--lg-glass-pop": `${a}%`, ...chain });
			});
			if (raw0 === null) raw0 = Math.round(parseFloat(win.getComputedStyle(st.parts.a).opacity) * 1000) / 10;
			want.forEach((a, i) => {
				const x = ss[i];
				if (!x) return;
				const col = (k: (typeof SAMPLE_KEYS)[number]) => this.rgb(st, win.getComputedStyle(x.parts[k]).color);
				seen.set(a, { tn: col("tn"), tm: col("tm"), ta: col("ta"), c: col("c") });
			});
		};
		const at = (a: number): Sample => {
			round([a]);
			return seen.get(a) ?? { tn: [0, 0, 0], tm: [0, 0, 0], ta: [0, 0, 0], c: [0, 0, 0] };
		};
		const need = (k: "tn" | "tm" | "ta") =>
			leastDensityBatched((as) => {
				round(as);
				return as.map((a) => {
					const s = at(a);
					return worstContrast(s[k], s.c, a / 100) >= need0;
				});
			});
		const fn = need("tn");
		const floor = fn === null ? 100 : fn;
		const use = Math.max(floor, raw0 ?? 0);
		const s = at(use);
		const r2 = (x: number) => Math.round(x * 100) / 100;
		const out: FloorInfo = {
			floor,
			cr: need0,
			raw: raw0 ?? 0,
			wn: r2(worstContrast(s.tn, s.c, use / 100)),
			wm: r2(worstContrast(s.tm, s.c, use / 100)),
			wa: r2(worstContrast(s.ta, s.c, use / 100)),
			ms: 0,
		};
		if (diag) {
			out.fm = need("tm");
			out.fa = need("ta");
		}
		this.clearProbe(st);
		for (const x of st.pool) x.el.removeAttribute("style");
		out.ms = Math.round(win.performance.now() - t0);
		return out;
	}
}
