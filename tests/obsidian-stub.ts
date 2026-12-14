// The few Obsidian names the pure core touches in tests.
export function getLanguage(): string {
	return (globalThis as { __lang?: string }).__lang ?? "en";
}
export class Component {}
export class Menu {}
export function setIcon(): void {}
export class Scope {
	constructor(public parent?: Scope) {}
	register(): void {}
}
export function setTooltip(): void {}
export class FuzzySuggestModal {
	constructor(public app?: unknown) {}
	setPlaceholder(): void {}
	emptyStateText = "";
}
export const Platform = { isDesktopApp: false, isMobile: false };
export class ButtonComponent {}
export class SliderComponent {}
export class ToggleComponent {}
