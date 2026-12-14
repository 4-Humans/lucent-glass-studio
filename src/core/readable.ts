/**
 * Step 5 «Своя картинка фона», variant 3 (owner 14.12 03:15): how well the letters and the links read over the person's
 * own picture, and how much «Затемнение» would make them read. The plugin changes nothing by itself (the theme has no
 * limits of readability, «Настройки.md», раздел 5): the settings page shows a line with a button only when it is poor.
 *
 * The model follows the theme (lg-step6.css): the colour under the glass is color-mix(in oklab, tint glass %, field),
 * where field is the mean colour of the picture with the veil mixed in (lg-325, lg-339); the letters are
 * oklch(clamp(0, (0.62 − L) × k + 0.5, 1) 0 0) of that colour. The theme picks the letters by the MEAN colour, while a
 * bright or a dark patch of the picture lies under some of them: each patch (a cell of a small grid of the picture) is
 * the glass over it, and the contrast is taken where it is low (a low percentile, so a speck does not count).
 * Pure: no Obsidian, no DOM, so it is tested on its own.
 */

export type Rgb = readonly [number, number, number];

export function rgbOf(hex: string): Rgb {
	let h = hex.trim().replace(/^#/, "");
	if (h.length === 3) h = h.replace(/./g, (c) => c + c);
	return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const toLin = (v: number) => {
	const c = v / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const fromLin = (v: number) => {
	const c = Math.min(1, Math.max(0, v));
	return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
};

/** sRGB (0–255) → Oklab. */
export function oklab(c: Rgb): [number, number, number] {
	const [r, g, b] = c.map(toLin);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** Oklab → sRGB (0–255). */
export function fromOklab([L, A, B]: readonly number[]): Rgb {
	const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
	const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
	const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
	return [
		fromLin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		fromLin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		fromLin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
	];
}

/** color-mix(in srgb, a w, b): w of a (0–1). */
export function mixSrgb(a: Rgb, b: Rgb, w: number): Rgb {
	return [a[0] * w + b[0] * (1 - w), a[1] * w + b[1] * (1 - w), a[2] * w + b[2] * (1 - w)];
}

/** color-mix(in oklab, a w, b): w of a (0–1). */
export function mixOklab(a: Rgb, b: Rgb, w: number): Rgb {
	const x = oklab(a);
	const y = oklab(b);
	return fromOklab([x[0] * w + y[0] * (1 - w), x[1] * w + y[1] * (1 - w), x[2] * w + y[2] * (1 - w)]);
}

/** The theme's letters over a colour: grey of lightness clamp(0, (0.62 − L) × k + 0.5, 1). */
export function inkOver(under: Rgb, k: number): Rgb {
	const L = Math.min(1, Math.max(0, (0.62 - oklab(under)[0]) * k + 0.5));
	return fromOklab([L, 0, 0]);
}

/** WCAG contrast of two colours (1–21). */
export function contrast(a: Rgb, b: Rgb): number {
	const y = (c: Rgb) => 0.2126 * toLin(c[0]) + 0.7152 * toLin(c[1]) + 0.0722 * toLin(c[2]);
	const [hi, lo] = [y(a), y(b)].sort((p, q) => q - p);
	return (hi + 0.05) / (lo + 0.05);
}

export interface ReadInput {
	/** Small grid of the picture, "#rrggbb" each. */
	cells: readonly string[];
	/** Its mean colour (what the theme gets as --lg-field-avg). */
	avg: string;
	/** --lg-tint and the density of the panels' glass, 0–100. */
	tint: string;
	glass: number;
	/** --lg-ink-k. */
	k: number;
	/** The colour of links (the accent) as the window draws it. */
	link: string;
	/** «Затемнение» 0–90 and its colour. */
	dim: number;
	veil: "black" | "white";
}

export interface ReadResult {
	/** Contrast of the letters and of the links where they read worst (low percentile over the cells). */
	text: number;
	link: number;
	/** The letters are light (white-ish): the problem is the bright places; else the dark ones. */
	lightInk: boolean;
}

/**
 * Below this the line shows; the button brings the letters to TARGET_TEXT and the links to TARGET_LINK (a little above POOR,
 * so the line does not come back on the next small change).
 */
export const POOR = 3;
export const TARGET_TEXT = 4.5;
export const TARGET_LINK = 3.5;
/** Which share of the cells may read worse than the number given (a speck of the picture does not count). */
const PERCENTILE = 0.05;

function low(values: number[]): number {
	values.sort((a, b) => a - b);
	return values[Math.min(values.length - 1, Math.floor(values.length * PERCENTILE))];
}

export function readability(r: ReadInput): ReadResult | null {
	if (r.cells.length === 0) return null;
	const veil: Rgb = r.veil === "white" ? [255, 255, 255] : [0, 0, 0];
	const d = Math.min(90, Math.max(0, r.dim)) / 100;
	const tint = rgbOf(r.tint);
	const g = Math.min(100, Math.max(0, r.glass)) / 100;
	// The theme: one colour under the glass from the mean of the picture, and the letters by it.
	const under = mixOklab(tint, mixSrgb(veil, rgbOf(r.avg), d), g);
	const ink = inkOver(under, r.k);
	const link = rgbOf(r.link);
	const text: number[] = [];
	const links: number[] = [];
	for (const cell of r.cells) {
		// The window: the glass (tint with alpha) over the veiled patch of the picture.
		const patch = mixSrgb(tint, mixSrgb(veil, rgbOf(cell), d), g);
		text.push(contrast(ink, patch));
		links.push(contrast(link, patch));
	}
	return { text: low(text), link: low(links), lightInk: oklab(ink)[0] > 0.6 };
}

export function isPoor(x: ReadResult): boolean {
	return x.text < POOR || x.link < POOR;
}

export const readsWell = (x: ReadResult): boolean => x.text >= TARGET_TEXT && x.link >= TARGET_LINK;
const meets = readsWell;
const worst = (x: ReadResult) => Math.min(x.text / TARGET_TEXT, x.link / TARGET_LINK);

/**
 * The least «Затемнение» (from the current one up, whole per cent) that makes it read, for each colour of the veil the
 * theme can draw; the one that changes less wins (the current colour on a tie). Never reached: the step that reads best.
 */
export function neededVeil(r: ReadInput, veils: readonly ("black" | "white")[]): { veil: "black" | "white"; dim: number; reached: boolean } | null {
	let best: { veil: "black" | "white"; dim: number; reached: boolean; score: number } | null = null;
	for (const veil of veils) {
		const from = veil === r.veil ? Math.round(r.dim) : 0;
		let pick: { dim: number; reached: boolean; score: number } | null = null;
		for (let dim = from; dim <= 90; dim++) {
			const x = readability({ ...r, veil, dim });
			if (!x) return null;
			if (meets(x)) {
				pick = { dim, reached: true, score: dim };
				break;
			}
			const sc = worst(x);
			if (!pick || sc > pick.score) pick = { dim, reached: false, score: sc };
		}
		if (!pick) continue;
		// Compare: reached beats not reached; among reached, the smaller change (from the current state) wins.
		const change = veil === r.veil ? pick.dim - r.dim : pick.dim + r.dim;
		const cand = { veil, dim: pick.dim, reached: pick.reached, score: pick.reached ? -change : pick.score - 1000 };
		if (!best || cand.score > best.score || (cand.score === best.score && veil === r.veil)) best = cand;
	}
	return best && { veil: best.veil, dim: best.dim, reached: best.reached };
}
