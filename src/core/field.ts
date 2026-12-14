/**
 * «Фон» (step 3, owner 12.12 19:32): the kinds of background and the one string the theme draws (--lg-field).
 * The theme has no numbers for the colours of its background: each look holds a ready string. So when the person
 * changes the kind or a colour, the plugin builds the whole string the same way the theme does, and writes it
 * together with --lg-field-avg (the mean colour under the glass). Dimming and blur are drawn by the theme (lg-325).
 * Pure: no Obsidian, no DOM, so it is tested on its own.
 */
import type { Side, ViewId } from "./views";

export const FIELD_KINDS = ["folds", "spots", "grad", "solid", "image"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** How many colours each kind has (the picture has none: its colours are its own). */
export const FIELD_COLORS: Record<FieldKind, number> = { folds: 3, spots: 5, grad: 3, solid: 1, image: 0 };
export const FIELD_COLOR_IDS = ["fieldC1", "fieldC2", "fieldC3", "fieldC4", "fieldC5"] as const;

/**
 * How the person's own picture lies on the window (step 5, owner 14.12 03:11): the picture is shown as it is, the plugin
 * neither shrinks nor blurs it; the person chooses the size here and the blur with its own slider.
 */
export const IMAGE_SIZES = ["cover", "contain", "stretch", "center", "tile"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];
const IMAGE_LAYER: Record<ImageSize, string> = {
	cover: "center/cover no-repeat",
	contain: "center/contain no-repeat",
	stretch: "center/100% 100% no-repeat",
	center: "center/auto no-repeat",
	tile: "0 0/auto repeat",
};

/** Pictures the person may pick from the vault. */
export const IMAGE_EXT: readonly string[] = ["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"];

/** The kind of background a look of the theme has: «Складки света» in variant 1, «Цветные пятна» in «Монолит». */
export function fieldOfView(view: ViewId): FieldKind {
	return view.startsWith("v2") ? "spots" : "folds";
}

/** Our colours for a kind that is not the look's own (taken from the theme's looks where it has one). */
const TABLE: Record<Exclude<FieldKind, "image">, Record<Side, readonly string[]>> = {
	folds: { dark: ["#0b0b0d", "#2c2c30", "#909097"], light: ["#77777c", "#b2b2b6", "#f8f8f9"] },
	spots: { dark: ["#7a4a3c", "#31458f", "#5a3a8c", "#1f6a60", "#17161f"], light: ["#ffd9c7", "#c9d8ff", "#e3c8ff", "#bfeee4", "#efeaf3"] },
	grad: { dark: ["#2b2740", "#1a1a24", "#0e0e12"], light: ["#f4eef8", "#e2e6f1", "#c8cfdd"] },
	solid: { dark: ["#2a2a2e"], light: ["#b7b7bb"] },
};

const HEX = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;

function long(hex: string): string {
	const s = hex.toLowerCase();
	return s.length === 4 ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}` : s;
}

/**
 * The colours of the theme's own background string, as the rows show them: «Складки света» are the three colours of
 * the folds, «Цветные пятна» the four spots and the base. Null when the string is of another kind.
 */
export function parseThemeField(text: string | undefined, kind: FieldKind): string[] | null {
	if (!text) return null;
	const hexes = (text.match(HEX) ?? []).map(long);
	if (kind === "folds") {
		if (!/repeating-conic-gradient/.test(text) || hexes.length < 3) return null;
		return hexes.slice(0, 3);
	}
	if (kind === "spots") {
		if (/repeating-conic-gradient/.test(text) || (text.match(/radial-gradient/g) ?? []).length !== 4 || hexes.length !== 5) return null;
		return hexes;
	}
	return null;
}

export interface FieldAdviceInput {
	kind: FieldKind;
	side: Side;
	view: ViewId;
	/** The theme's own --lg-field for the look that is on (undefined for the other side). */
	themeField?: string;
	/** The theme's own --lg-field-avg for the look that is on. */
	themeAvg?: string;
}

/** Our colours for a kind: the look's own colours when it is the look's own kind, else our table. */
export function fieldAdvice(a: FieldAdviceInput): string[] {
	if (a.kind === "image") return [];
	const own = a.kind === fieldOfView(a.view) ? parseThemeField(a.themeField, a.kind) : null;
	if (own) return own;
	if (a.kind === "solid" && a.themeAvg && /^#[0-9a-f]{6}$/i.test(a.themeAvg.trim())) return [a.themeAvg.trim().toLowerCase()];
	// White look: its folds are lighter than the grey look's (lg-step6.css, body.lg-v1.lg-f-light.lg-g-white).
	if (a.kind === "folds" && a.view === "v1-white") return ["#c9cbd3", "#e9eaee", "#fbfbfd"];
	return [...TABLE[a.kind][a.side]];
}

// ── colour arithmetic ────────────────────────────────────────────────────────

function rgb(hex: string): [number, number, number] {
	const h = long(hex).slice(1);
	return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function hexOf(c: readonly number[]): string {
	return `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** a × w + b × (1 − w), in sRGB. */
export function mixHex(a: string, b: string, w: number): string {
	const x = rgb(a);
	const y = rgb(b);
	return hexOf(x.map((v, i) => v * w + y[i] * (1 - w)));
}

function rgba(hex: string, alpha: number): string {
	const [r, g, b] = rgb(hex);
	return `rgba(${r},${g},${b},${alpha})`;
}

/** Mean of colours with weights (weights add up to 1). */
function weighted(colors: readonly string[], weights: readonly number[]): string {
	const sum = [0, 0, 0];
	colors.forEach((c, i) => rgb(c).forEach((v, k) => (sum[k] += v * weights[i])));
	return hexOf(sum);
}

// ── the string ───────────────────────────────────────────────────────────────

export interface FieldPaint {
	/** The whole --lg-field. */
	field: string;
	/** --lg-field-avg: the mean colour the glass is mixed with (before dimming: the theme dims it, lg-325). */
	avg: string;
}

/**
 * The background as the theme draws it, from the person's kind and colours.
 * Folds: the same repeating cone and two lights as variant 1 (lg-step6.css, body.lg-v1.lg-f-dark / lg-f-light);
 * the fourth stop and the base are mixed from the colours by the theme's own proportions.
 * Spots: the four spots of «Монолит» in the same places, over the base.
 */
export function composeField(kind: FieldKind, side: Side, colors: readonly string[], image?: { url: string; avg: string; size?: string }): FieldPaint | null {
	const c = colors.map(long);
	switch (kind) {
		case "folds": {
			const [a, b, l] = c;
			if (!a || !b || !l) return null;
			const dark = side === "dark";
			const fourth = mixHex(a, b, dark ? 0.5 : 0.3);
			const base = mixHex(a, b, dark ? 0.85 : 0.1);
			const lights = dark
				? `radial-gradient(90% 60% at 104% -6%,${rgba(mixHex("#ffffff", l, 0.41), 0.5)},transparent 60%),radial-gradient(60% 46% at -8% 62%,${rgba(mixHex("#ffffff", l, 0.05), 0.3)},transparent 72%)`
				: `radial-gradient(60% 46% at 104% -8%,rgba(255,255,255,.92),transparent 62%),radial-gradient(60% 46% at -8% 64%,${rgba(mixHex("#000000", a, 0.46), 0.55)},transparent 72%)`;
			const field = `${lights},repeating-conic-gradient(from 196deg at 112% 64%,${a} 0 5deg,${b} 8deg,${l} 10.6deg,${fourth} 11deg,${a} 14deg),${base}`;
			const avg = weighted([a, b, l], [0.5, 0.3, 0.2]);
			return { field, avg: dark ? avg : mixHex("#ffffff", avg, 0.15) };
		}
		case "spots": {
			const [s1, s2, s3, s4, base] = c;
			if (!s1 || !s2 || !s3 || !s4 || !base) return null;
			const field = `radial-gradient(46% 60% at 8% 12%,${s1},transparent 70%),radial-gradient(50% 64% at 96% 4%,${s2},transparent 70%),radial-gradient(60% 60% at 70% 104%,${s3},transparent 70%),radial-gradient(44% 50% at 18% 96%,${s4},transparent 70%),${base}`;
			return { field, avg: weighted([s1, s2, s3, s4, base], [0.1, 0.1, 0.1, 0.1, 0.6]) };
		}
		case "grad": {
			const [a, b, d] = c;
			if (!a || !b || !d) return null;
			return { field: `linear-gradient(160deg,${a},${b},${d})`, avg: weighted([a, b, d], [1 / 3, 1 / 3, 1 / 3]) };
		}
		case "solid": {
			const [a] = c;
			return a ? { field: a, avg: a } : null;
		}
		case "image": {
			if (!image) return null;
			const url = image.url.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
			const layer = IMAGE_LAYER[(image.size ?? "cover") as ImageSize] ?? IMAGE_LAYER.cover;
			// Whatever the picture leaves free (contain, center) is its mean colour.
			return { field: `url("${url}") ${layer},${long(image.avg)}`, avg: long(image.avg) };
		}
	}
}
