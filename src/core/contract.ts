/**
 * The theme marks itself on <body>: --lg-theme: 1 and --lg-contract: "MAJOR.MINOR" (lg-315).
 * Reading a CSS variable is the official way to know the theme: no internal Obsidian calls (9.3 п. 4).
 */
export const SUPPORTED_MAJOR = 2;

export interface Marker {
	/** Lucent Glass is the active theme. */
	active: boolean;
	major: number;
	minor: number;
}

export const NO_THEME: Marker = { active: false, major: 0, minor: 0 };

/** Parse the two variables as getComputedStyle gives them. Anything odd means "no theme". */
export function parseMarker(theme: string, contract: string): Marker {
	if (theme.trim() !== "1") return NO_THEME;
	const m = /^\s*["']?(\d+)\.(\d+)["']?\s*$/.exec(contract);
	if (!m) return NO_THEME;
	return { active: true, major: Number(m[1]), minor: Number(m[2]) };
}

export function readMarker(body: HTMLElement): Marker {
	const cs = body.win.getComputedStyle(body);
	return parseMarker(cs.getPropertyValue("--lg-theme"), cs.getPropertyValue("--lg-contract"));
}

export type Compat = "none" | "ok" | "major";

/** Р5: a different major number means the plugin writes nothing and asks to update. */
export function compat(m: Marker): Compat {
	if (!m.active) return "none";
	return m.major === SUPPORTED_MAJOR ? "ok" : "major";
}

export function sameMarker(a: Marker, b: Marker): boolean {
	return a.active === b.active && a.major === b.major && a.minor === b.minor;
}
