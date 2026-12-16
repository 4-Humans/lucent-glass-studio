/**
 * The one table of settings ("Устройство плагина.md", 9.3 п. 2). The settings screen, the writer,
 * the checks and the comparison with the theme are all built from it: a new setting is one entry here.
 * Step 1 holds the "Общие" group; the other groups are added entry by entry in later steps.
 */
import { viewById, type Side, type ViewId } from "./views";
import { FIELD_KINDS, FIELD_COLOR_IDS, IMAGE_EXT, IMAGE_SIZES, fieldAdvice, fieldOfView, type FieldKind } from "./field";
import type { TextKey } from "../i18n/en";
import type { PlatformFlags } from "./paint";

export type Device = "all" | "desktop" | "mobile" | "notMac";
export type Scope = "common" | "side" | "local";
/** Where a row stands inside its group: the main rows, or one of the group's inner pages (step 3). */
export type Sub = "main" | "more" | "light" | "pop" | "hl" | "tile" | "travel" | "hlMore" | "bar" | "places" | "glowAt" | "lines" | "sepMore" | "textMore" | "noteMore";

interface Base {
	id: string;
	group: GroupId;
	/** Where the row exists at all ("Недоступное не показываем"). */
	device: Device;
	/** common: one value for both sides; side: own value for dark and light; local: this device only (Р2). */
	scope: Scope;
	/** Lowest minor number of the theme contract this setting needs (Р5). */
	contract?: number;
	/** Not in this version yet: kept in the table so storage and checks already know it (9.3 п. 11). */
	future?: boolean;
	/** Text keys: name, description and the hover hint (desktop only). */
	text: string;
	sub?: Sub;
	/** Kept and checked like any setting, but drawn by its page in its own way (or never: a measured number). */
	own?: boolean;
	/**
	 * The row is shown only while this holds («Недоступное не показываем»): other settings, the look, and since 0.9.4
	 * the other plugins that are on (`has`: Graph Color Legend for its row; owner 16.12 09:19).
	 */
	showIf?: (get: (id: string) => Value, view: ViewId, has: (pluginId: string) => boolean) => boolean;
	/** The description that is true now, when it depends on the shape, the device or the plugins that are on (0.9.4). */
	descKey?: (get: (id: string) => Value, platform: PlatformFlags, has: (pluginId: string) => boolean) => TextKey;
	/** The theme variable is written only while this holds (an own colour that is not chosen now stays stored, unused). */
	writeIf?: (get: (id: string) => Value) => boolean;
}

/** "theme": our advice is what the theme itself puts for the look that is on now (read from the theme, step 3). */
export type ThemeAdvice = "theme";

export interface ToggleDef extends Base {
	kind: "toggle";
	advice: boolean | ((ctx: AdviceContext) => boolean);
	/** A class on <body> while the toggle is on. */
	bodyClass?: string;
	/** The class belongs to the looks too (lg-slide): the look's own one is taken off while the toggle is off. */
	viewClass?: boolean;
	/** A class on <body> while the toggle is OFF (places without the tile: lg-notile-*). */
	offClass?: string;
}

export interface SliderDef extends Base {
	kind: "slider";
	min: number;
	max: number;
	step: number;
	unit: "%" | "px" | "ms" | "s" | "";
	/** The theme keeps a plain number where the row shows per cent (--lg-hl-a .8 = 80 %): written as value × scale, no unit. */
	scale?: number;
	advice: number | ThemeAdvice | ((ctx: AdviceContext) => number);
	/** Used when the theme gives no number for the variable (should not happen; kept so a row always has one). */
	fallback?: number;
	/** The theme variable this number is written to. */
	cssVar?: string;
	/** A line under the row when the number is above this (e.g. blur: heavier for the video card). */
	warnAbove?: number;
	/**
	 * A private setting that goes after a general one ("Настройки.md", раздел 7): what is stored is the distance from
	 * that setting, so moving the general one moves this one by as much. The row shows the sum.
	 */
	follows?: string;
	/** How the distance is written when the theme variable wants the full value: {v} is the distance with its unit. */
	writeAs?: string;
}

export interface ColorDef extends Base {
	kind: "color";
	/** "#rrggbb", or "theme" (ThemeAdvice): the theme's own colour for the look; or worked out from other settings. */
	advice: string | ((ctx: AdviceContext) => string);
	fallback?: string;
	/** The theme variable; none for colours the plugin builds a whole string from («Фон»). */
	cssVar?: string;
}

/** A file of the vault (a picture): its path, "" when none. */
export interface PathDef extends Base {
	kind: "path";
	advice: "";
	/** File endings that fit. */
	ext: readonly string[];
}

export interface ChoiceDef extends Base {
	kind: "choice";
	options: readonly string[];
	advice: string | ((ctx: AdviceContext) => string);
	/** A class on <body> for each option ("" = none). These classes belong to the looks: the look's own is replaced. */
	classes?: Readonly<Record<string, string>>;
	/** Options shown only while this holds (the bar has only two kinds of highlight). */
	optionsFor?: (get: (id: string) => Value, minor: number) => readonly string[];
}

export type SettingDef = ToggleDef | SliderDef | ColorDef | ChoiceDef | PathDef;
export type Value = boolean | number | string;

export type GroupId = "general" | "view" | "field" | "glass" | "pick" | "sep" | "text" | "note" | "win" | "switch" | "haptics" | "about";

export interface AdviceContext {
	side: Side;
	/** The look of this side. */
	view: ViewId;
	/** Read any other setting's current value: advice may depend on it (вид стекла и т. п.). */
	get(id: string): unknown;
	/** The theme's own value of a variable for the look that is on now, without anything the plugin wrote. */
	theme(cssVar: string): string | undefined;
	/** Mac or iPhone/iPad: there the theme's font is the system one (SF Pro), elsewhere Inter («Настройки.md», раздел 6). */
	apple?: boolean;
}

/** The five kinds of glass (theme classes lg-g-*), «Настройки.md», раздел 2. */
export const GLASS_KINDS = ["smoke", "grey", "crystal", "clear", "white"] as const;
export type GlassKind = (typeof GLASS_KINDS)[number];

/** Settings a kind of glass sets: choosing a kind brings them all back to the theme's numbers of that kind. */
export const KIND_BOUND: readonly string[] = ["glass", "glassNote", "blur", "saturate", "tint", "sheen", "sink", "popGlass"];
/** When one of these is the person's own, the kind is shown as «Своё». */
export const KIND_OWN: readonly string[] = ["glass", "glassNote", "blur", "saturate", "tint"];

const G = { group: "glass", device: "all", scope: "side" } as const;
const S = (id: string, sub: Sub, min: number, max: number, step: number, unit: SliderDef["unit"], cssVar: string, fallback: number, more?: Partial<SliderDef>): SliderDef => ({
	...G,
	id,
	kind: "slider",
	sub,
	min,
	max,
	step,
	unit,
	cssVar,
	advice: "theme",
	fallback,
	text: `set.${id}`,
	...more,
});

const F = { group: "field", device: "all", scope: "side" } as const;
export const FIELD_VEILS = ["black", "white"] as const;
/** Our colour number i of the background kind that is chosen. */
const fieldColor = (i: number) => (c: AdviceContext): string =>
	fieldAdvice({ kind: c.get("fieldKind") as FieldKind, side: c.side, view: c.view, themeField: c.theme("--lg-field"), themeAvg: c.theme("--lg-field-avg") })[i] ?? "#808080";

// «Выделенный пункт» (step 3, owner 12.12 20:34). «Настройки.md», разделы 3 и 4; first version: two kinds (В3 А, 09.12).
const P = { group: "pick", device: "all", scope: "side" } as const;
const isTile = (g: (id: string) => Value) => g("pickKind") === "tile";
const isBar = (g: (id: string) => Value) => g("pickKind") === "bar";
/** Tile or pressed-in: both have the tile's shape (rim and rounding). */
const hasTileShape = (g: (id: string) => Value) => g("pickKind") === "tile" || g("pickKind") === "well";
const hasClass = (view: ViewId, c: string) => viewById(view)?.classes.includes(c) ?? false;
export const PICK_KINDS = ["tile", "bar", "well"] as const;
export const HL_KINDS = ["none", "flash", "run", "glow"] as const;
export const HL_COLORS = ["rainbow", "two", "three"] as const;
/** Our own colours of the highlight to start from («Настройки.md», раздел 4). */
export const HL_OWN_ADVICE = ["#4dc3ff", "#a66bff", "#ff5fa2"] as const;
export const PLACES = ["tree", "tab", "settings", "menu", "prompt"] as const;
/** «Где светится» (0.9.4, owner 16.12 08:48, 08:52): where the coloured edge is drawn; off — the tile stays, without the edge (theme lg-nohl-*, contract 2.10). */
export const GLOW_AT = ["hover", "tree", "settings", "menu", "prompt", "legend"] as const;
/** Places whose edge the theme draws only on a computer, in the tile or the pressed-in item, not in the bar. */
const GLOW_NO_BAR: ReadonlySet<string> = new Set(["menu", "prompt", "legend"]);
/** Other plugins whose lists the theme dresses: their rows and words are shown only while the plugin is on (owner 16.12 09:19). */
export const PLUGIN_GISTWISE = "gistwise";
export const PLUGIN_LEGEND = "graph-color-legend";
/**
 * The words of a «Где светится» row that are true now (0.9.4): in the bar the menu and the settings sections have no edge under the
 * mouse; on a phone the pressed line of the tree flashes only with «Вспышка» in the tile or the pressed-in item; the line of the tree
 * under the mouse glows only while «Под указателем мыши» is on too; a plugin that is off is not named.
 */
function glowDesc(place: (typeof GLOW_AT)[number]): ToggleDef["descKey"] {
	if (place === "hover") return (g) => (g("pickKind") === "bar" ? "set.glow.hover.descBar" : "set.glow.hover.desc");
	if (place === "settings") return (g) => (g("pickKind") === "bar" ? "set.glow.settings.descBar" : "set.glow.settings.desc");
	if (place === "prompt") return (_g, _pl, has) => (has(PLUGIN_GISTWISE) ? "set.glow.prompt.desc" : "set.glow.prompt.descBare");
	if (place === "tree")
		return (g, pl) => {
			if (!pl.isMobile) return g("glow-hover") === false ? "set.glow.tree.descNote" : "set.glow.tree.desc";
			return g("pickKind") !== "bar" && g("hlKind") === "flash" && g("lessMotion") !== true ? "set.glow.tree.descTap" : "set.glow.tree.descNote";
		};
	return undefined;
}
const PS = (id: string, sub: Sub, min: number, max: number, step: number, unit: SliderDef["unit"], cssVar: string, fallback: number, more?: Partial<SliderDef>): SliderDef => ({
	...P,
	id,
	kind: "slider",
	sub,
	min,
	max,
	step,
	unit,
	cssVar,
	advice: "theme",
	fallback,
	text: `set.${id}`,
	...more,
});

// «Разделители».
const SP = { group: "sep", device: "all", scope: "side" } as const;
const divOn = (g: (id: string) => Value) => g("divOn") === true;
export const SEP_COLORS = ["text", "hl", "own"] as const;
export const NOTE_LINES = ["none", "props", "heads"] as const;
const PSEP = (id: string, sub: Sub, min: number, max: number, cssVar: string, fallback: number): SliderDef => ({
	...SP,
	id,
	kind: "slider",
	sub,
	min,
	max,
	step: 1,
	unit: "%",
	cssVar,
	advice: "theme",
	fallback,
	showIf: divOn,
	text: `set.${id}`,
});

// «Текст и цвет» (step 3, owner 13.12 06:04 «делай» on the sketch). «Настройки.md», раздел 6. The colour of the letters is
// the theme's own, always by the glass under them (owner 13.12 05:56: no setting «белый / чёрный»); the accent colour is
// Obsidian's own setting, drawn by the tab with our colour popup (not in this table).
const TX = { group: "text", device: "all", scope: "side" } as const;
/* Inter (Obsidian brings it) and the system font. Manrope, Iosevka Aile and the code font OpenMono are out of the choice
   from 0.4.0: an Obsidian theme is one file, the font files beside it are never loaded (stand 14.12). */
export const FONTS = ["inter", "system"] as const;
/** The theme's ready accent colours (its classes lg-ac-*), in the order of the colour popup; "obsidian" has no class. */
export const ACCENT_PRESETS = ["a", "r", "g", "y", "k", "s", "obsidian"] as const;
// «Внутри заметки» (owner 13.12 07:26): glass or plain for the whole note, then each place on its own (theme lg-335, contract 2.4).
const NT = { group: "note", device: "all", scope: "common" } as const;
export const NOTE_LOOKS = ["glass", "plain"] as const;
const noteGlass = (g: (id: string) => Value) => g("noteLook") === "glass";
// «Кнопки окна и крестики» (owner 13.12 08:13): computer only, there is nothing to point at on a phone. The theme draws it all
// (Настройки.md, раздел 9); on a Mac the window buttons are the system's, the crosses of tabs and windows are still the theme's.
const WB = { group: "win", device: "desktop", scope: "common" } as const;
const winColorOn = (g: (id: string) => Value) => g("winColor") === true;
// «Вибрация» (Настройки.md, раздел 12): phone and tablet only, kept on this device (how a phone answers is the phone's thing, Р2).
const HP = { group: "haptics", device: "mobile", scope: "local" } as const;
const hapOn = (g: (id: string) => Value) => g("hapOn") === true;
export const SW_MOTIONS = ["spring", "calm"] as const;
export const HAP_STRENGTHS = ["light", "medium", "strong"] as const;

export const SETTINGS: readonly SettingDef[] = [
	{ id: "showHints", group: "general", kind: "toggle", device: "desktop", scope: "common", advice: true, text: "set.showHints" },
	{ id: "lessMotion", group: "general", kind: "toggle", device: "all", scope: "common", advice: false, bodyClass: "lg-less-motion", text: "set.lessMotion" },
	{ id: "economy", group: "general", kind: "toggle", device: "all", scope: "local", advice: false, bodyClass: "lg-economy", contract: 5, text: "set.economy" },

	// «Фон» (step 3, owner 12.12 19:32). «Настройки.md», раздел 1; «Цветные пятна» and the sample are added by the sketch.
	{ ...F, id: "fieldKind", kind: "choice", options: FIELD_KINDS, advice: (c) => fieldOfView(c.view), text: "set.fieldKind" },
	...FIELD_COLOR_IDS.map((id, i): ColorDef => ({ ...F, id, kind: "color", own: true, advice: fieldColor(i), text: "set.fieldColors" })),
	{ ...F, id: "fieldImage", kind: "path", own: true, advice: "", ext: IMAGE_EXT, text: "set.fieldImage" },
	// The mean colour of the picture, measured when it is picked: the glass is mixed with it (--lg-field-avg).
	{ ...F, id: "fieldImageAvg", kind: "color", own: true, advice: "#808080", text: "set.fieldImage" },
	// Dimming and blur are drawn by the theme (lg-325, contract 2.1): with an older theme the rows are not there.
	// Step 5 (owner 14.12 03:11–03:15): the picture is shown as it is; how it lies on the window is the person's choice.
	{ ...F, id: "fieldImageSize", kind: "choice", options: IMAGE_SIZES, advice: "cover", showIf: (g) => g("fieldKind") === "image", text: "set.fieldImageSize" },
	{ ...F, id: "fieldDim", kind: "slider", min: 0, max: 90, step: 1, unit: "%", cssVar: "--lg-field-dim", advice: 0, contract: 1, text: "set.fieldDim" },
	{ ...F, id: "fieldBlur", kind: "slider", min: 0, max: 40, step: 1, unit: "px", cssVar: "--lg-field-blur", advice: 0, contract: 1, text: "set.fieldBlur" },
	// The colour «Затемнение» mixes in: black darkens, white lightens (theme lg-339, contract 2.8). Any background, not only a picture.
	{ ...F, id: "fieldVeil", kind: "choice", options: FIELD_VEILS, classes: { black: "", white: "lg-veil-white" }, advice: "black", contract: 8, text: "set.fieldVeil" },

	// «Выделенный пункт». Untouched: everything is the look's own (its classes and the theme's numbers).
	{ ...P, id: "pickKind", kind: "choice", options: PICK_KINDS,
		classes: { tile: "", bar: "lg-sel-bar", well: "lg-sel-well" },
		// The pressed-in item is drawn by the theme from lg-328 (contract 2.3, owner 12.12 21:40).
		optionsFor: (_g, minor) => (minor >= 3 ? PICK_KINDS : ["tile", "bar"]),
		 advice: (c) => (hasClass(c.view, "lg-sel-bar") ? "bar" : "tile"), text: "set.pickKind" },
	{ ...P, id: "tileColor", kind: "color", cssVar: "--lg-tile-color", advice: "theme", fallback: "#ffffff", showIf: isTile, text: "set.tileColor" },
	PS("tileFill", "main", 0, 100, 1, "%", "--lg-tile-fill", 15, { showIf: isTile }),
	PS("hoverK", "main", 0, 100, 1, "%", "--lg-hover-k", 42, { scale: 0.01, contract: 2 }),
	{
		...P,
		id: "hlKind",
		kind: "choice",
		sub: "hl",
		options: HL_KINDS,
		classes: { none: "", flash: "lg-hl-flash", run: "lg-hl-run", glow: "lg-hl-glow" },
		optionsFor: (g) => (isBar(g) ? ["none", "flash"] : HL_KINDS),
		advice: (c) => HL_KINDS.find((k) => k !== "none" && hasClass(c.view, `lg-hl-${k}`)) ?? "none",
		text: "set.hlKind",
	},
	PS("flashT", "hl", 0.5, 6, 0.05, "s", "--lg-flash-t", 1.15, { showIf: (g) => g("hlKind") === "flash" }),
	{ ...P, id: "hlColors", kind: "choice", sub: "hl", options: HL_COLORS, advice: "rainbow", showIf: (g) => g("hlKind") !== "none", text: "set.hlColors" },
	...[0, 1, 2].map((i): ColorDef => ({ ...P, id: `hlC${i + 1}`, kind: "color", own: true, advice: HL_OWN_ADVICE[i], text: "set.hlColors" })),
	PS("tileRim", "tile", 0, 100, 1, "%", "--lg-tile-rim", 40, { showIf: hasTileShape }),
	PS("tileGlow", "tile", 0, 60, 1, "%", "--lg-tile-glow", 14, { showIf: isTile }),
	PS("tileGlowR", "tile", 0, 40, 1, "px", "--lg-tile-glow-r", 18, { showIf: isTile }),
	PS("tileRadius", "tile", 0, 20, 1, "px", "--lg-tile-radius", 10, { showIf: hasTileShape }),
	{ ...P, id: "slide", kind: "toggle", sub: "travel", bodyClass: "lg-slide", viewClass: true, advice: (c) => hasClass(c.view, "lg-slide"), text: "set.slide" },
	PS("slideT", "travel", 0.15, 0.8, 0.01, "s", "--lg-slide-t", 0.37, { showIf: (g) => g("slide") === true }),
	// Overshoot: the curve's last point goes above 1 (2.9 × overshoot gives about that much past the place). The theme has none now.
	PS("travelOver", "travel", 0, 30, 1, "%", "--lg-slide-ease", 0, {
		advice: 0,
		scale: 0.01,
		writeAs: "cubic-bezier(.22,.8,.24,calc(1 + {v} * 2.9))",
		showIf: (g) => g("slide") === true,
	}),
	PS("hlA", "hlMore", 0, 100, 1, "%", "--lg-hl-a", 80, { scale: 0.01 }),
	PS("hlW", "hlMore", 0.5, 3, 0.1, "px", "--lg-hl-w", 1),
	// The width of the soft light, on its own (owner 13.12 19:27); untouched it follows the thickness (two of them; theme contract 2.7).
	PS("hlR", "hlMore", 0, 20, 0.5, "px", "--lg-hl-r", 2, { contract: 7, advice: (c) => 2 * (Number(c.get("hlW")) || 1) }),
	PS("hlSoft", "hlMore", 0, 100, 1, "%", "--lg-hl-soft", 45, { scale: 0.01 }),
	PS("hlT", "hlMore", 2, 30, 0.5, "s", "--lg-hl-t", 7, { showIf: (g) => g("hlKind") === "run" }),
	{ ...P, id: "hlAlways", kind: "toggle", sub: "hlMore", bodyClass: "lg-hl-always", advice: false, contract: 2, showIf: (g) => g("hlKind") === "run", text: "set.hlAlways" },
	PS("rowSoft", "bar", 0, 12, 1, "px", "--lg-row-soft", 0),
	PS("rowDrop", "bar", 0, 100, 1, "%", "--lg-row-drop", 0, { scale: 0.01 }),
	PS("rowTop", "bar", 0, 40, 1, "%", "--lg-row-top", 0),
	PS("rowBottom", "bar", 0, 40, 1, "%", "--lg-row-bottom", 0),
	PS("rowIcon", "bar", 0, 60, 1, "%", "--lg-row-icon", 0, { contract: 2 }),
	...PLACES.map(
		(place): ToggleDef => ({
			...P,
			id: `place-${place}`,
			kind: "toggle",
			sub: "places",
			advice: true,
			offClass: `lg-notile-${place}`,
			contract: 2,
			// In «Монолит» the tab is part of the sheet: there is no tile on it to take away.
			showIf: place === "tab" ? (_g, view) => !view.startsWith("v2") : undefined,
			// «Палитра и поиск» names GistWise and the graph legend only while they are on (0.9.4).
			descKey:
				place === "prompt"
					? (_g, _pl, has) =>
							has(PLUGIN_GISTWISE)
								? has(PLUGIN_LEGEND)
									? "set.place.prompt.desc"
									: "set.place.prompt.descGw"
								: has(PLUGIN_LEGEND)
									? "set.place.prompt.descLegend"
									: "set.place.prompt.descBare"
					: undefined,
			text: `set.place.${place}`,
		}),
	),
	// «Где светится»: the tree glows on phones and in the bar too; under the mouse, the settings window (its own window), menus, lists
	// and the legend only on a computer; menus, lists and the legend have no edge in the bar.
	...GLOW_AT.map(
		(place): ToggleDef => ({
			...P,
			id: `glow-${place}`,
			kind: "toggle",
			sub: "glowAt",
			device: place === "tree" ? "all" : "desktop",
			advice: true,
			offClass: `lg-nohl-${place}`,
			contract: 10,
			showIf:
				place === "legend"
					? (g, _v, has) => g("pickKind") !== "bar" && has(PLUGIN_LEGEND)
					: GLOW_NO_BAR.has(place)
						? (g) => g("pickKind") !== "bar"
						: undefined,
			descKey: glowDesc(place),
			text: `set.glow.${place}`,
		}),
	),

	// «Стекло» (step 3). Numbers and ranges: «Настройки.md», раздел 2; our advice is the theme's number for the look.
	{ ...G, id: "glassKind", kind: "choice", sub: "main", options: GLASS_KINDS, advice: (c) => glassOfView(c.view), text: "set.glassKind" },
	S("glass", "main", 0, 100, 1, "%", "--lg-glass", 58),
	S("glassNote", "main", 0, 100, 1, "%", "--lg-glass-note", 72),
	{ ...G, id: "keepNoteGap", kind: "toggle", sub: "main", advice: true, text: "set.keepNoteGap" },
	S("blur", "main", 0, 60, 1, "px", "--lg-blur", 28, { warnAbove: 30 }),
	{ ...G, id: "tint", kind: "color", sub: "main", cssVar: "--lg-tint", advice: "theme", fallback: "#26272b", text: "set.tint" },
	S("saturate", "more", 0, 2, 0.05, "", "--lg-saturate", 1.35),
	S("rim", "more", 0, 2, 0.1, "", "--lg-rim", 1),
	S("edge", "more", 0, 80, 1, "%", "--lg-edge", 9),
	S("drop", "more", 0, 1.5, 0.05, "", "--lg-drop", 1),
	S("radius", "more", 0, 32, 1, "px", "--lg-radius", 18),
	S("gap", "more", 0, 16, 1, "px", "--lg-gap", 8),
	S("depth", "light", 0, 1.5, 0.05, "", "--lg-depth", 1),
	S("sheen", "light", 0, 40, 1, "%", "--lg-sheen", 15),
	S("sink", "light", 0, 30, 1, "%", "--lg-sink", 10),
	// Menus: the theme keeps the menu as «panel + addition» (--lg-pop-add); the row shows the sum.
	S("popGlass", "pop", 0, 100, 1, "%", "--lg-pop-add", 16, { follows: "glass" }),
	S("popBlur", "pop", 0, 80, 1, "px", "--lg-blur-pop", 6),
	// Windows go after the menus until moved, and then keep their distance (Настройки.md, «Окна второго слоя»).
	S("winGlass", "pop", 0, 100, 1, "%", "--lg-glass-win", 0, { follows: "popGlass", advice: 0, writeAs: "clamp(0%, calc(var(--lg-glass-pop) + {v}), 100%)" }),
	S("winBlur", "pop", 0, 80, 1, "px", "--lg-blur-win", 0, { follows: "popBlur", advice: 0, writeAs: "max(0px, calc(var(--lg-blur-pop) + {v}))" }),

	// «Разделители» (step 3, owner 12.12 23:32). «Настройки.md», раздел 5; in the theme the numbers are --lg-sep-*.
	// The sample and «Тень под линией» are added by the sketch.
	{ ...SP, id: "divOn", kind: "toggle", bodyClass: "lg-dividers", viewClass: true, advice: (c) => hasClass(c.view, "lg-dividers"), text: "set.divOn" },
	PSEP("sepLine", "main", 0, 100, "--lg-sep-line", 74),
	PSEP("sepGlow", "main", 0, 60, "--lg-sep-glow", 8),
	PSEP("sepX", "main", 30, 70, "--lg-sep-x", 50),
	{ ...SP, id: "sepColor", kind: "choice", options: SEP_COLORS, classes: { text: "", hl: "lg-div-hl", own: "" }, advice: "text", showIf: divOn, text: "set.sepColor" },
	{ ...SP, id: "sepInk", kind: "color", cssVar: "--lg-sep-ink", advice: "theme", fallback: "#ffffff", showIf: (g) => divOn(g) && g("sepColor") === "own", writeIf: (g) => g("sepColor") === "own", text: "set.sepInk" },
	{
		...SP,
		id: "noteLines",
		kind: "choice",
		sub: "lines",
		options: NOTE_LINES,
		classes: { none: "", props: "lg-ns1", heads: "lg-ns2" },
		advice: (c) => (hasClass(c.view, "lg-ns2") ? "heads" : hasClass(c.view, "lg-ns1") ? "props" : "none"),
		text: "set.noteLines",
	},
	PSEP("sepUnder", "sepMore", 0, 40, "--lg-sep-under-a", 14),

	// «Текст и цвет». The ready accent colour: chosen in the colour popup (no row of its own), kept here so it lives through
	// a restart; one's own colour is Obsidian's setting and needs none of it («a» stays then, the own colour is written over it).
	{
		...TX,
		id: "accent",
		kind: "choice",
		scope: "common",
		own: true,
		options: ACCENT_PRESETS,
		classes: { a: "lg-ac-a", r: "lg-ac-r", g: "lg-ac-g", y: "lg-ac-y", k: "lg-ac-k", s: "lg-ac-s", obsidian: "" },
		advice: "a",
		text: "set.accent",
	},
	// The fonts are one choice for both sides (a font is not a dark or a light thing).
	{
		...TX,
		id: "font",
		kind: "choice",
		scope: "common",
		options: FONTS,
		classes: { inter: "lg-ft-i", system: "lg-ft-s" },
		advice: (c) => (c.apple ? "system" : "inter"),
		text: "set.font",
	},
	// The theme puts up to 96 % in grey and crystal glass: the range goes to 100 (owner 13.12 06:04).
	{ ...TX, id: "muted", kind: "slider", sub: "textMore", min: 30, max: 100, step: 1, unit: "%", cssVar: "--lg-muted", advice: "theme", fallback: 64, text: "set.muted" },
	{ ...TX, id: "inkK", kind: "slider", sub: "textMore", min: 1, max: 10, step: 0.5, unit: "", cssVar: "--lg-ink-k", advice: "theme", fallback: 4, text: "set.inkK" },
	// Accent fills get darker under white text (theme 0.9.2); off, they keep the exact accent colour: the theme's class
	// lg-accent-exact, contract 2.9 (owner 16.12 03:04). One value for both sides: it is about the accent, not the glass.
	{ ...TX, id: "accentReadable", kind: "toggle", scope: "common", sub: "main", offClass: "lg-accent-exact", advice: true, contract: 9, text: "set.accentReadable" },

	// «Внутри заметки». The look: the theme's glass tiles or Obsidian's own (lg-note-plain, the canvas goes with it).
	{ ...NT, id: "noteLook", kind: "choice", options: NOTE_LOOKS, classes: { glass: "", plain: "lg-note-plain" }, advice: "glass", text: "set.noteLook" },
	// Each place can be Obsidian's own while the rest stays glass («спорный по вкусу элемент получает свою настройку»).
	{ ...NT, id: "noteCallouts", kind: "toggle", offClass: "lg-np-co", advice: true, contract: 4, showIf: noteGlass, text: "set.noteCallouts" },
	{ ...NT, id: "noteCode", kind: "toggle", offClass: "lg-np-code", advice: true, contract: 4, showIf: noteGlass, text: "set.noteCode" },
	{ ...NT, id: "noteTables", kind: "toggle", offClass: "lg-np-tb", advice: true, contract: 4, showIf: noteGlass, text: "set.noteTables" },
	{ ...NT, scope: "side", id: "noteRadius", kind: "slider", sub: "noteMore", min: 0, max: 24, step: 1, unit: "px", cssVar: "--lg-in-r", advice: "theme", fallback: 14, showIf: noteGlass, text: "set.noteRadius" },
	{
		...NT,
		scope: "side",
		id: "noteTint",
		kind: "slider",
		sub: "noteMore",
		min: 0,
		max: 40,
		step: 1,
		unit: "%",
		cssVar: "--lg-co-tint",
		advice: "theme",
		fallback: 18,
		contract: 4,
		showIf: (g) => noteGlass(g) && g("noteCallouts") === true,
		text: "set.noteTint",
	},
	{
		...NT,
		scope: "side",
		id: "noteCodeDepth",
		kind: "slider",
		sub: "noteMore",
		min: 0,
		max: 60,
		step: 1,
		unit: "%",
		cssVar: "--lg-code-depth",
		advice: "theme",
		fallback: 30,
		contract: 4,
		showIf: (g) => noteGlass(g) && g("noteCode") === true,
		text: "set.noteCodeDepth",
	},

	// «Кнопки окна и крестики». The general switch of colour first, the cross of a property's value after it (раздел 7).
	{ ...WB, id: "winColor", kind: "toggle", offClass: "lg-win-plain", advice: true, text: "set.winColor" },
	// The three colours are drawn as round dots in one row (own). «Закрыть» stays with the colour off: «Удалить» has it too.
	{ ...WB, scope: "side", id: "winClose", kind: "color", own: true, cssVar: "--lg-win-close", advice: "theme", fallback: "#ff3b4e", text: "set.winClose" },
	{ ...WB, device: "notMac", scope: "side", id: "winMin", kind: "color", own: true, cssVar: "--lg-win-min", advice: "theme", fallback: "#ffbd2e", showIf: winColorOn, text: "set.winMin" },
	{ ...WB, device: "notMac", scope: "side", id: "winMax", kind: "color", own: true, cssVar: "--lg-win-max", advice: "theme", fallback: "#30d158", showIf: winColorOn, text: "set.winMax" },
	{ ...WB, id: "winMotion", kind: "toggle", offClass: "lg-win-still", advice: true, text: "set.winMotion" },
	{ ...WB, id: "pillColor", kind: "toggle", bodyClass: "lg-pill-color", advice: false, text: "set.pillColor" },

	// «Переключатели» (owner 06.12 17:32–18:11): the spring, or calm as in Obsidian (lg-sw-calm). «Меньше движения» is always calm.
	{ id: "swMotion", group: "switch", kind: "choice", device: "all", scope: "common", options: SW_MOTIONS, classes: { spring: "", calm: "lg-sw-calm" }, advice: "spring", text: "set.swMotion" },

	// «Вибрация». The general switch first; each kind of element after it, hidden while it is off (раздел 7). Strength «сильная»: owner 09.12 12:03.
	{ ...HP, id: "hapOn", kind: "toggle", advice: true, text: "set.hapOn" },
	{ ...HP, id: "hapStrength", kind: "choice", options: HAP_STRENGTHS, advice: "strong", showIf: hapOn, text: "set.hapStrength" },
	{ ...HP, id: "hapButtons", kind: "toggle", advice: true, showIf: hapOn, text: "set.hapButtons" },
	{ ...HP, id: "hapDanger", kind: "toggle", advice: true, showIf: hapOn, text: "set.hapDanger" },
	{ ...HP, id: "hapSliders", kind: "toggle", advice: true, showIf: hapOn, text: "set.hapSliders" },
];

/**
 * A colour in Oklab, as the theme keeps the colour «закрыть» (--lg-x-l/-a/-b): the theme compares it with the accent to tell
 * whether a red cross can be seen on a tag (Настройки.md, раздел 9). Rounded to 4 places, as the theme writes them.
 */
export function oklabOf(hex: string): [number, number, number] {
	const lin = (i: number) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	};
	const [r, g, b] = [lin(1), lin(3), lin(5)];
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const round = (v: number) => Number(v.toFixed(4));
	return [round(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s), round(1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s), round(0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}

/** The kind of glass a look puts on (its lg-g-* class). */
export function glassOfView(view: ViewId): GlassKind {
	if (view === "v1-light") return "grey";
	if (view === "v1-white" || view === "v2-light") return "white";
	return "smoke";
}

export function settingById(id: string): SettingDef | undefined {
	return SETTINGS.find((s) => s.id === id);
}

/** Clamp a number to the range and round it to the step ("Настройки.md", раздел 7). */
export function clampToStep(def: Pick<SliderDef, "min" | "max" | "step">, value: number): number {
	if (!Number.isFinite(value)) return def.min;
	const v = Math.min(def.max, Math.max(def.min, value));
	const steps = Math.round((v - def.min) / def.step);
	const out = def.min + steps * def.step;
	// Keep the decimals of the step, so 0.1 + 0.2 stays 0.3.
	const dec = (String(def.step).split(".")[1] ?? "").length;
	return Number(Math.min(def.max, out).toFixed(dec));
}

/** A stored value that fits the setting, or undefined when it does not (then advice is used). */
export function validValue(def: SettingDef, raw: unknown): Value | undefined {
	switch (def.kind) {
		case "toggle":
			return typeof raw === "boolean" ? raw : undefined;
		case "color":
			return typeof raw === "string" && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : undefined;
		case "choice":
			return typeof raw === "string" && def.options.includes(raw) ? raw : undefined;
		case "path":
			return typeof raw === "string" && raw.length > 0 && raw.length < 1024 && def.ext.includes((raw.split(".").pop() ?? "").toLowerCase()) ? raw : undefined;
		case "slider": {
			if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
			if (!def.follows) return clampToStep(def, raw);
			// A distance from the general setting: anything from −span to +span.
			const span = def.max - def.min;
			return clampToStep({ min: -span, max: span, step: def.step }, raw);
		}
	}
}

/** A number as the theme writes it ("58%", "28px", ".45"); undefined when there is none. */
export function themeNumber(text: string | undefined): number | undefined {
	if (text === undefined) return undefined;
	const v = parseFloat(text.trim());
	return Number.isFinite(v) ? v : undefined;
}

/** A colour as the theme writes it, as #rrggbb; undefined for anything else. */
export function themeColor(text: string | undefined): string | undefined {
	const s = (text ?? "").trim().toLowerCase();
	if (/^#[0-9a-f]{6}$/.test(s)) return s;
	const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
	return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : undefined;
}

export function adviceOf(def: SettingDef, ctx: AdviceContext): Value {
	const a = def.advice;
	if (typeof a === "function") return (a as (c: AdviceContext) => Value)(ctx);
	if (a !== "theme") return a;
	if (def.kind === "color") return themeColor(def.cssVar ? ctx.theme(def.cssVar) : undefined) ?? def.fallback ?? "#000000";
	if (def.kind === "slider") {
		const t = themeNumber(def.cssVar ? ctx.theme(def.cssVar) : undefined);
		const n = t === undefined ? (def.fallback ?? def.min) : def.scale ? t / def.scale : t;
		return def.follows ? n : clampToStep(def, n);
	}
	return a;
}

/** What a theme variable gets from a stored value. */
export function cssValue(def: SliderDef | ColorDef, v: Value): string {
	if (def.kind === "color") return String(v);
	const withUnit = def.scale ? String(Number((Number(v) * def.scale).toFixed(6))) : `${String(v)}${def.unit}`;
	return def.writeAs ? def.writeAs.split("{v}").join(withUnit) : withUnit;
}

export function deviceFits(device: Device, p: { isDesktop: boolean; isMobile: boolean; isMacOS: boolean }): boolean {
	switch (device) {
		case "all": return true;
		case "desktop": return p.isDesktop;
		case "mobile": return p.isMobile;
		case "notMac": return p.isDesktop && !p.isMacOS;
	}
}
