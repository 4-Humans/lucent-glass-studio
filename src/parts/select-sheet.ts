/**
 * Part «Выпадающие списки шторкой и их высота» (were the trial inserts phone-select-sheet.js, 07.12 п. 71,
 * and phone-dropdown-height.js, 07.12 п. 44). Phone and tablet.
 *
 * 1. A drop-down list (select.dropdown: settings, windows, sheets) no longer opens Android's system picker: it opens
 *    Obsidian's own menu, which on a phone is a bottom sheet with all the theme's sheet styles, 350/250 and the dimming
 *    (owner 07.12 17:16: «Высота строки» of a base opened «заготовленное меню самого Obsidian»). Items are the list's
 *    options, the chosen one checked; choosing sets the value and tells the list (input, change) like the system
 *    picker; a disabled option is disabled in the menu; option groups are split by a line. A finger moving more than
 *    8 px is a scroll, the menu does not open. Obsidian's code is not changed.
 *    The insert had to borrow the menu class from the tab menu; the plugin uses Obsidian's official Menu.
 * 2. The drawer's tab list («Файловый менеджер» / «Поиск GistWise») opens with the same motion as folders: Obsidian
 *    opens it by max-height from 0 to «no limit», which cannot be animated, so the list's real height is measured and
 *    given to the theme as --lg-dd-h on the list (theme rule lg-320, which brings back lg-194 of 07.12). Measured on a tap on the drawer's tab switch,
 *    when the switch changes its class and when the window is resized.
 */
import { Menu } from "obsidian";
import { Part, asElement, asHTMLElement, type Where } from "../core/part";

const SLOP = 8;
const TAB_OPTIONS = ".workspace-drawer-tab-options";
const TAB_LIST = ".workspace-drawer-tab-options-list";

const phoneOrTablet = (doc: Document) => doc.body.classList.contains("is-phone") || doc.body.classList.contains("is-tablet");

/** What the menu shows for a list: options in order, a line between option groups. Pure, for tests. */
export interface MenuRow {
	separator?: true;
	title?: string;
	value?: string;
	checked?: boolean;
	disabled?: boolean;
}

export function rowsOf(options: ReadonlyArray<{ text: string; value: string; selected: boolean; disabled: boolean; group: unknown }>): MenuRow[] {
	const rows: MenuRow[] = [];
	let grp: unknown = undefined;
	let n = 0;
	for (const o of options) {
		if (n && o.group !== grp) rows.push({ separator: true });
		grp = o.group;
		n++;
		rows.push({ title: o.text, value: o.value, checked: o.selected, disabled: o.disabled });
	}
	return rows;
}

export class SelectSheet extends Part {
	readonly id = "select-sheet";
	readonly where: Where = "mobile";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win || !phoneOrTablet(doc)) return;
		this.selectSheets(doc, undo);
		this.tabListHeight(doc, win, undo);
	}

	private selectSheets(doc: Document, undo: (fn: () => void) => void): void {
		let start: { s: HTMLSelectElement; x: number; y: number } | null = null;
		const sel = (e: Event): HTMLSelectElement | null => {
			const t = asElement(e.target)?.closest("select.dropdown");
			const s = t && t.tagName === "SELECT" ? (t as unknown as HTMLSelectElement) : null;
			return s && phoneOrTablet(doc) && !s.disabled && !s.classList.contains("is-measuring") && s.getBoundingClientRect().width ? s : null;
		};
		const open = (s: HTMLSelectElement) => {
			const m = new Menu();
			const opts = Array.from(s.querySelectorAll("option"));
			const rows = rowsOf(
				opts.map((o) => ({
					text: o.textContent ?? "",
					value: o.value,
					selected: o.selected,
					disabled: o.disabled,
					group: o.parentElement?.tagName === "OPTGROUP" ? o.parentElement : null,
				})),
			);
			for (const r of rows) {
				if (r.separator) {
					m.addSeparator();
					continue;
				}
				m.addItem((i) => {
					i.setTitle(r.title ?? "").setChecked(!!r.checked);
					if (r.disabled) i.setDisabled(true);
					i.onClick(() => {
						if (s.value === r.value) return;
						s.value = r.value ?? "";
						s.dispatchEvent(new Event("input", { bubbles: true }));
						s.dispatchEvent(new Event("change", { bubbles: true }));
					});
				});
			}
			const b = s.getBoundingClientRect();
			m.showAtPosition({ x: b.left, y: b.bottom, width: b.width }, doc);
		};
		const o: AddEventListenerOptions = { capture: true, passive: false };
		this.listen(doc, undo, "touchstart", (e) => {
			const s = sel(e);
			if (!s) return;
			e.preventDefault();
			const p = e.touches[0];
			if (p) start = { s, x: p.clientX, y: p.clientY };
		}, o);
		this.listen(doc, undo, "touchmove", (e) => {
			const p = e.touches[0];
			if (start && p && Math.hypot(p.clientX - start.x, p.clientY - start.y) > SLOP) start = null;
		}, o);
		this.listen(doc, undo, "touchend", (e) => {
			const s = sel(e);
			if (!s && !start) return;
			if (s) e.preventDefault();
			if (s && start && start.s === s) open(s);
			start = null;
		}, o);
		this.listen(doc, undo, "mousedown", (e) => {
			if (sel(e)) e.preventDefault();
		}, o);
		// A click with no touch (mouse, a call from code) opens the menu too.
		this.listen(doc, undo, "click", (e) => {
			const s = sel(e);
			if (!s) return;
			e.preventDefault();
			if (!e.isTrusted || e.pointerType === "mouse" || e.detail === 0) open(s);
		}, o);
		this.listen(doc, undo, "keydown", (e) => {
			const s = sel(e);
			if (s && (e.key === " " || e.key === "Enter" || e.key === "ArrowDown")) {
				e.preventDefault();
				open(s);
			}
		}, o);
	}

	private tabListHeight(doc: Document, win: typeof window, undo: (fn: () => void) => void): void {
		const measure = () => {
			doc.querySelectorAll(TAB_LIST).forEach((l) => {
				const h = l.scrollHeight;
				if (h > 0) asHTMLElement(l)?.setCssProps({ "--lg-dd-h": `${h}px` });
			});
		};
		this.listen(doc, undo, "pointerdown", (e) => {
			if (asElement(e.target)?.closest(TAB_OPTIONS)) measure();
		});
		// The switch changes its class when it opens: the shared observer sees it inside .workspace.
		undo(
			this.ctx.observer.onWorkspaceClass(doc, (target) => {
				if (target.matches(TAB_OPTIONS)) measure();
			}),
		);
		// If a drawer lives outside .workspace, watch its switches directly (the insert re-attached every 3 s).
		const outside = Array.from(doc.querySelectorAll(TAB_OPTIONS)).filter((x) => !x.closest(".workspace"));
		if (outside.length) {
			const mo = new win.MutationObserver(measure);
			const watch = () => {
				mo.disconnect();
				doc.querySelectorAll(TAB_OPTIONS).forEach((x) => {
					if (!x.closest(".workspace")) mo.observe(x, { attributes: true, attributeFilter: ["class"] });
				});
			};
			watch();
			const iv = win.setInterval(watch, 3000);
			undo(() => {
				mo.disconnect();
				win.clearInterval(iv);
			});
		}
		win.addEventListener("resize", measure);
		undo(() => win.removeEventListener("resize", measure));
		measure();
		undo(() => doc.querySelectorAll(TAB_LIST).forEach((l) => asHTMLElement(l)?.setCssProps({ "--lg-dd-h": "" })));
	}
}
