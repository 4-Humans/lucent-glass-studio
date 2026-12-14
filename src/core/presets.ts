/**
 * «Готовый набор» (owner 13.12 16:19: «у каждой этой штуки их по 6… предустановленные пресеты, уже сразу настроенные нами,
 * просто разных цветов и вариаций»; 17:25 «делай» on the sketch nabrosok-gotovye-nabory). Six sets for «Стекло», six for
 * «Монолит». A set is a look plus the person's values of the look's own groups («Фон», «Стекло», «Выделенный пункт»,
 * «Разделители») and the accent colour; everything else the person set (fonts, inside the note, window buttons…) stays.
 * Built only from settings the plugin already has: the bar has only «без бликов» and «вспышка» (registry, hlKind), so the
 * «Монолит» sets keep the flash where the sketch drew the glow or the running highlight.
 */
import { SETTINGS, type GroupId, type Value } from "./registry";
import type { ViewId } from "./views";

export type Layout = "v1" | "v2";

export interface PresetDef {
	id: string;
	view: ViewId;
	/** Values of the look's own groups on the look's side; anything not named here is our advice. */
	values: Readonly<Record<string, Value>>;
	/** The ready accent colour (registry «accent»); "a", the theme's blue, is our advice. */
	accent: string;
}

/** The groups a set owns: choosing a set brings every value of them back to ours first. */
export const PRESET_GROUPS: readonly GroupId[] = ["field", "glass", "pick", "sep"];

const grad = (a: string, b: string, c: string) => ({ fieldKind: "grad", fieldC1: a, fieldC2: b, fieldC3: c });
const spots = (s1: string, s2: string, s3: string, s4: string, base: string) => ({ fieldKind: "spots", fieldC1: s1, fieldC2: s2, fieldC3: s3, fieldC4: s4, fieldC5: base });

export const PRESETS: readonly PresetDef[] = [
	// «Стекло»
	{ id: "folds", view: "v1-dark", values: {}, accent: "a" },
	{ id: "capsules", view: "v1-dark", values: { ...spots("#3b6dff", "#a64dff", "#ff4f9a", "#20c4d8", "#14162e"), tileRadius: 20, hlColors: "three", tileGlow: 26, gap: 12, radius: 26 }, accent: "a" },
	{ id: "light", view: "v1-light", values: {}, accent: "a" },
	{ id: "white", view: "v1-white", values: { ...grad("#f4f5f8", "#eceef3", "#e3e6ee"), hlKind: "none" }, accent: "obsidian" },
	{ id: "crystal", view: "v1-dark", values: { glassKind: "crystal", ...grad("#04142e", "#0b3d78", "#1d7fc4"), hlKind: "glow", gap: 10, radius: 22 }, accent: "a" },
	{ id: "sunset", view: "v1-dark", values: { glassKind: "clear", ...grad("#1b1033", "#6a2c70", "#f08a4b"), hlKind: "run", gap: 10, radius: 22 }, accent: "y" },
	// «Монолит»
	{ id: "milky", view: "v2-dark", values: {}, accent: "a" },
	{ id: "milkyLight", view: "v2-light", values: {}, accent: "a" },
	{ id: "blue", view: "v2-dark", values: { glassKind: "crystal", ...grad("#061a3a", "#0d4a8c", "#2a8fd6") }, accent: "a" },
	{ id: "graphite", view: "v2-dark", values: { glassKind: "grey", fieldKind: "solid", fieldC1: "#17181b", pickKind: "well", hlKind: "none" }, accent: "s" },
	{ id: "forest", view: "v2-dark", values: grad("#06140c", "#0f3b24", "#2f7a4a"), accent: "g" },
	{ id: "berry", view: "v2-dark", values: spots("#d12a48", "#5a2a9a", "#8c2ad0", "#a0203c", "#1a0f1c"), accent: "r" },
];

export function layoutOf(view: ViewId): Layout {
	return view.startsWith("v2") ? "v2" : "v1";
}

export function presetById(id: unknown): PresetDef | undefined {
	return PRESETS.find((p) => p.id === id);
}

export function presetsOf(layout: Layout): PresetDef[] {
	return PRESETS.filter((p) => layoutOf(p.view) === layout);
}

/** Our advice: the first set of the layout (the look as the theme draws it). */
export function presetAdvice(layout: Layout): PresetDef {
	return presetsOf(layout)[0];
}

/** Ids of the settings a set owns. */
export const PRESET_IDS: readonly string[] = SETTINGS.filter((d) => PRESET_GROUPS.includes(d.group) && d.scope === "side").map((d) => d.id);

/**
 * The set that is on, or null («Своё»): the same look, the same accent, and exactly the set's values kept in its groups
 * (one moved slider makes it «Своё»; choosing the set again brings it back).
 */
export function matchPreset(view: ViewId, stored: (id: string) => unknown, accent: unknown): PresetDef | null {
	for (const p of presetsOf(layoutOf(view))) {
		if (p.view !== view || (accent ?? "a") !== p.accent) continue;
		if (PRESET_IDS.every((id) => (stored(id) === undefined ? !(id in p.values) : stored(id) === p.values[id]))) return p;
	}
	return null;
}
