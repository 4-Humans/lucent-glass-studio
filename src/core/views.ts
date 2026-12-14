/**
 * The five looks of Lucent Glass and the theme classes each one puts on <body>.
 * Class names are the ones the theme reads today (lg-step6.css); the theme contract is in
 * "Устройство темы.md", section 2. This is the only place that knows them.
 */
export type Side = "dark" | "light";
export type ViewId = "v1-dark" | "v1-light" | "v1-white" | "v2-dark" | "v2-light";

export interface ViewDef {
	id: ViewId;
	side: Side;
	/** Classes on <body>, besides the accent class that the colour picker owns. */
	classes: readonly string[];
	/** Key of the view name in the texts. */
	nameKey: `view.${ViewId}`;
}

export const VIEWS: readonly ViewDef[] = [
	{ id: "v1-dark", side: "dark", classes: ["lg-v1", "lg-dividers", "lg-hl-flash", "lg-g-smoke", "lg-f-dark", "lg-ns1", "lg-slide"], nameKey: "view.v1-dark" },
	{ id: "v1-light", side: "light", classes: ["lg-v1", "lg-dividers", "lg-hl-flash", "lg-g-grey", "lg-f-light", "lg-ns1", "lg-slide"], nameKey: "view.v1-light" },
	{ id: "v1-white", side: "light", classes: ["lg-v1", "lg-dividers", "lg-hl-flash", "lg-g-white", "lg-f-light", "lg-ns1", "lg-slide"], nameKey: "view.v1-white" },
	{ id: "v2-dark", side: "dark", classes: ["lg-v2", "lg-dividers", "lg-hl-flash", "lg-sel-bar", "lg-g-smoke", "lg-f-dark", "lg-ns1", "lg-slide"], nameKey: "view.v2-dark" },
	{ id: "v2-light", side: "light", classes: ["lg-v2", "lg-dividers", "lg-hl-flash", "lg-sel-bar", "lg-g-white", "lg-f-light", "lg-ns1", "lg-slide"], nameKey: "view.v2-light" },
];

/** Every class a view may set: removed before a view is put on, so views never mix. */
export const VIEW_CLASSES: readonly string[] = [
	"lg-v1", "lg-v2", "lg-v3", "lg-dividers", "lg-hl-flash", "lg-hl-run", "lg-hl-glow", "lg-sel-bar",
	"lg-g-smoke", "lg-g-grey", "lg-g-crystal", "lg-g-clear", "lg-g-white", "lg-f-dark", "lg-f-light", "lg-ns1", "lg-ns2", "lg-slide",
];

/** Accent: the colour picker owns lg-ac-*; a view only makes sure one is there. */
export const DEFAULT_ACCENT_CLASS = "lg-ac-a";

/** Our advice for each side: the look a new user gets. */
export const ADVICE_VIEW: Record<Side, ViewId> = { dark: "v1-dark", light: "v1-light" };
// «Настройки.md», раздел 0: раскладка «Стекло» — по умолчанию в обоих видах.

export function viewById(id: unknown): ViewDef | undefined {
	return VIEWS.find((v) => v.id === id);
}

export function isViewOfSide(id: unknown, side: Side): id is ViewId {
	return viewById(id)?.side === side;
}
