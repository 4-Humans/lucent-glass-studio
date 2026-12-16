/**
 * What the theme should get right now, built from the settings table and the store.
 * Pure: no Obsidian, no DOM, so it is tested on its own.
 */
import { DEFAULT_ACCENT_CLASS, VIEW_CLASSES, viewById, ADVICE_VIEW, type Side, type ViewId } from "./views";
import { SETTINGS, GLASS_KINDS, HL_OWN_ADVICE, adviceOf, oklabOf, cssValue, deviceFits, validValue, type AdviceContext, type SettingDef, type Value } from "./registry";
import type { Paint } from "./writer";
import { FIELD_COLORS, FIELD_COLOR_IDS, composeField, type FieldKind } from "./field";

export interface PlatformFlags {
	isDesktop: boolean;
	isMobile: boolean;
	isMacOS: boolean;
}

export interface PaintInput {
	side: Side;
	view: (side: Side) => ViewId;
	/** Current value of a setting: the person's value or our advice. */
	value: (id: string, side: Side) => Value;
	/** The person's own value, undefined when it is our advice: theme variables are written only for these (Р1). */
	stored: (id: string, side: Side) => unknown;
	platform: PlatformFlags;
	/** Minor number of the theme contract (Р5): settings that need more are left out. */
	minor: number;
	/** A vault file as a URL the page can load; null when the file is gone. */
	resource?: (path: string) => string | null;
}

/** On <body> while the background is dimmed or blurred: the theme then draws it on its own layer (lg-325). */
export const FIELD_FX_CLASS = "lg-field-fx";

/** A setting takes part only where it exists: right device, this version, theme new enough. */
export function settingLive(def: SettingDef, platform: PlatformFlags, minor: number): boolean {
	return !def.future && deviceFits(def.device, platform) && (def.contract ?? 0) <= minor;
}

/**
 * «Где светится» (0.9.4) is shown when there is an edge at all (the highlight is not «none») and the theme knows the classes
 * lg-nohl-* (contract 2.10): the same test as for its rows, so the page and the rows come and go together.
 */
export function glowAtVisible(get: (id: string) => Value, platform: PlatformFlags, minor: number): boolean {
	const tree = SETTINGS.find((s) => s.id === "glow-tree");
	// «Вспышка» with «Меньше движения» draws no edge anywhere (--lg-fo stays 0): nothing to choose then (Codex 16.12).
	// The highlight that is drawn: a kind the shape cannot have (run or glow kept while the bar came back by «↺») is drawn as the flash,
	// as computePaint below and the row do (Codex 16.12, итоговая 2).
	const hl = SETTINGS.find((s) => s.id === "hlKind");
	let kind = String(get("hlKind"));
	if (hl?.kind === "choice") {
		const allowed = hl.optionsFor?.(get, minor) ?? hl.options;
		if (!allowed.includes(kind)) kind = allowed.includes("flash") ? "flash" : allowed[0];
	}
	if (kind === "none" || (kind === "flash" && get("lessMotion") === true)) return false;
	return tree !== undefined && settingLive(tree, platform, minor);
}

/**
 * A plugin is on now (app.plugins): it is in the set of enabled ids and it is loaded (Obsidian keeps a plugin that was only
 * unloaded, or failed to load, in that set). Anything not known — off.
 */
export function pluginOnIn(plugins: unknown, id: string): boolean {
	const pl = plugins as { enabledPlugins?: unknown; plugins?: unknown } | null | undefined;
	const on = pl?.enabledPlugins;
	const loaded = pl?.plugins;
	return on instanceof Set && on.has(id) && typeof loaded === "object" && loaded !== null && Object.prototype.hasOwnProperty.call(loaded, id);
}

/** Every class the plugin may put on <body>: taken off before the new set goes on, and on unload. */
export const OWNED_CLASSES: readonly string[] = [
	...VIEW_CLASSES,
	DEFAULT_ACCENT_CLASS,
	...SETTINGS.flatMap((s) => (s.kind === "toggle" && s.bodyClass ? [s.bodyClass] : [])),
	...SETTINGS.flatMap((s) => (s.kind === "toggle" && s.offClass ? [s.offClass] : [])),
	// Classes of a choice's options (lg-sel-well is in no look): taken off when the option changes or the plugin stops.
	...SETTINGS.flatMap((s) => (s.kind === "choice" && s.classes ? Object.values(s.classes).filter(Boolean) : [])),
	FIELD_FX_CLASS,
];

export function computePaint(p: PaintInput): Paint {
	const view = viewById(p.view(p.side)) ?? viewById(ADVICE_VIEW[p.side])!;
	// The kind of glass the person chose takes the place of the look's own lg-g-* class.
	const kind = String(p.value("glassKind", p.side));
	const ownKind = (GLASS_KINDS as readonly string[]).includes(kind);
	// Classes a setting owns (the kind of the selected item, its highlight, the ride) replace the look's own ones.
	const controlled = new Set<string>();
	for (const def of SETTINGS) {
		if (!settingLive(def, p.platform, p.minor)) continue;
		if (def.kind === "choice" && def.classes) for (const c of Object.values(def.classes)) if (c) controlled.add(c);
		if (def.kind === "toggle" && def.viewClass && def.bodyClass) controlled.add(def.bodyClass);
	}
	// The accent class: the kept ready colour (setting «accent») puts its own; without it, the theme's blue.
	const accentDef = SETTINGS.find((d) => d.id === "accent");
	const accentKept = !!accentDef && accentDef.kind === "choice" && settingLive(accentDef, p.platform, p.minor) && accentDef.options.includes(String(p.value("accent", p.side)));
	const classes = [...view.classes.filter((c) => !(ownKind && c.startsWith("lg-g-")) && !controlled.has(c)), ...(ownKind ? [`lg-g-${kind}`] : []), ...(accentKept ? [] : [DEFAULT_ACCENT_CLASS])];
	const vars: Paint["vars"] = { dark: {}, light: {} };
	const get = (id: string) => p.value(id, p.side);
	for (const def of SETTINGS) {
		if (!settingLive(def, p.platform, p.minor)) continue;
		if (def.kind === "choice" && def.classes) {
			let v = String(get(def.id));
			if (!def.options.includes(v)) {
				// No value at all (should not happen): the look's own class stays.
				for (const c of Object.values(def.classes)) if (c && view.classes.includes(c) && !classes.includes(c)) classes.push(c);
				continue;
			}
			const allowed = def.optionsFor?.(get, p.minor) ?? def.options;
			if (!allowed.includes(v)) v = allowed.includes("flash") ? "flash" : allowed[0];
			const c = def.classes[v];
			if (c && !classes.includes(c)) classes.push(c);
		} else if (def.kind === "toggle") {
			const on = get(def.id) === true;
			if (def.bodyClass && on && !classes.includes(def.bodyClass)) classes.push(def.bodyClass);
			if (def.offClass && !on) classes.push(def.offClass);
		} else if ((def.kind === "slider" || def.kind === "color") && def.cssVar) {
			// Only what the person changed: everything else stays the theme's own number for the look (Р1).
			for (const side of ["dark", "light"] as const) {
				if (def.writeIf && !def.writeIf((id) => p.value(id, side))) continue;
				const raw = p.stored(def.id, side);
				const v = raw === undefined ? undefined : validValue(def, raw);
				if (v !== undefined) vars[side][def.cssVar] = cssValue(def, v);
			}
		}
	}
	for (const side of ["dark", "light"] as const) {
		// One's own «закрыть»: the theme also needs it in Oklab to compare it with the accent (the cross of a tag).
		const close = vars[side]["--lg-win-close"];
		if (close) {
			const [l, a, b] = oklabOf(close);
			Object.assign(vars[side], { "--lg-x-l": String(l), "--lg-x-a": String(a), "--lg-x-b": String(b) });
		}
		Object.assign(vars[side], highlightColors(p, side));
		const f = fieldFor(p, side);
		if (f) {
			vars[side]["--lg-field"] = f.field;
			vars[side]["--lg-field-avg"] = f.avg;
		}
	}
	const fx = (id: string) => {
		const def = SETTINGS.find((d) => d.id === id);
		return !!def && settingLive(def, p.platform, p.minor) && Number(p.value(id, p.side)) > 0;
	};
	if (fx("fieldDim") || fx("fieldBlur")) classes.push(FIELD_FX_CLASS);
	return { vars, classes, owned: OWNED_CLASSES };
}

/**
 * The background string, only when the person changed its kind, its colours or its picture (Р1): otherwise the
 * theme's own background of the look stays, with nothing written.
 */
export function fieldFor(p: PaintInput, side: Side): { field: string; avg: string } | null {
	const kindDef = SETTINGS.find((d) => d.id === "fieldKind");
	if (!kindDef || !settingLive(kindDef, p.platform, p.minor)) return null;
	const touched = p.stored("fieldKind", side) !== undefined || FIELD_COLOR_IDS.some((id) => p.stored(id, side) !== undefined);
	if (!touched) return null;
	const kind = String(p.value("fieldKind", side)) as FieldKind;
	if (kind === "image") {
		const path = p.stored("fieldImage", side);
		const url = typeof path === "string" && path ? (p.resource?.(path) ?? null) : null;
		if (!url) return null;
		return composeField("image", side, [], { url, avg: String(p.value("fieldImageAvg", side)), size: String(p.value("fieldImageSize", side)) });
	}
	const colors = FIELD_COLOR_IDS.slice(0, FIELD_COLORS[kind]).map((id) => String(p.value(id, side)));
	return composeField(kind, side, colors);
}

/** Value of a setting: what the person stored, if it still fits, else our advice (Р1). */
export function effectiveValue(def: SettingDef, stored: unknown, ctx: AdviceContext): Value {
	const v = stored === undefined ? undefined : validValue(def, stored);
	if (v !== undefined) return v;
	return adviceOf(def, ctx);
}

/** What a row shows: a private setting that goes after a general one shows the sum, held to its range. */
export function shownValue(def: SettingDef, value: (id: string) => Value, byId: (id: string) => SettingDef | undefined): Value {
	const v = value(def.id);
	if (def.kind !== "slider" || !def.follows) return v;
	const base = byId(def.follows);
	if (!base) return v;
	const sum = Number(shownValue(base, value, byId)) + Number(v);
	return Math.min(def.max, Math.max(def.min, Number(sum.toFixed(6))));
}

/** Own colours of the highlight: the theme's five stops get two or three colours (a b a b a / a b c b a). */
export function highlightColors(p: PaintInput, side: Side): Record<string, string> {
	const def = SETTINGS.find((d) => d.id === "hlColors");
	if (!def || !settingLive(def, p.platform, p.minor)) return {};
	// No highlight: its colours have nothing to paint, unless the dividers take them («Как подсветка»).
	if (p.stored("hlKind", side) === "none" && p.stored("sepColor", side) !== "hl") return {};
	const mode = p.stored("hlColors", side);
	if (mode !== "two" && mode !== "three") return {};
	const c = [0, 1, 2].map((i) => {
		const v = p.stored(`hlC${i + 1}`, side);
		return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : HL_OWN_ADVICE[i];
	});
	const order = mode === "two" ? [0, 1, 0, 1, 0] : [0, 1, 2, 1, 0];
	const out: Record<string, string> = {};
	order.forEach((k, i) => (out[`--lg-hl-c${i + 1}`] = c[k]));
	return out;
}
