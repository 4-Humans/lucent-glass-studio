/**
 * Part «Метки вместо :has» (owner 14.12 22:04: the theme's review in Obsidian's catalog must be all green).
 * All windows, phone and computer.
 *
 * The catalog's check warns at every `:has` in theme.css: a parent selector makes the browser look again at a wide
 * part of the page on every change. Up to 0.4.2 the theme found 26 states that way: «the active tab of this group is
 * the first one», «the open note is a graph», «this window has a button with an accent», «this list is a list of
 * commands»… Now the part puts a class on the element in that state, and the theme reads the class. The browser does
 * no wide look; the part looks once per batch of changes, and only at the places it names.
 * Without the plugin these classes are absent: the theme then shows its plain look in those places (as without the
 * plugin's other parts).
 *
 * How: one MutationObserver per window (new nodes, class, placeholder and style of nodes), its batch handled at once,
 * before the frame is painted, so a class never comes a frame late. Batches only from the text of a note (the editor
 * and the reading view change on every key) are skipped: no mark lives there. Changes of our own classes are skipped
 * too. Hover over the file tree is not a change of the page: it is read from the pointer (mouseover), as `:hover`.
 */
import { Part, asElement, type Where } from "../core/part";

/** Pure: the kind of a list window (.prompt) from its field's placeholder, Russian or English; "" when none of ours. */
export function promptKind(placeholder: string | null, hasInstructions: boolean): string {
	if (placeholder === null) return hasInstructions ? "" : "noph";
	const p = placeholder.trim();
	const KINDS: Record<string, string[]> = {
		cmd: ["Выберите команду...", "Select a command..."],
		file: ["Введите имя файла для создания или перехода...", "Find or create a note..."],
		folder: ["Введите название папки", "Type a folder"],
		vault: ["Сменить хранилище...", "Change vault..."],
		group: ["Перейти к группе", "Jump to group"],
		tpl: ["Введите имя шаблона...", "Type name of a template..."],
	};
	for (const [k, list] of Object.entries(KINDS)) if (list.includes(p)) return k;
	return "";
}

const PROMPT_KINDS = ["cmd", "file", "folder", "vault", "group", "tpl", "noph"];
/** Controls whose absence marks a settings list as plain text (theme: no hover there). */
const CONTROLS = "select,input:not([type=hidden]),textarea,button,.checkbox-container,.clickable-icon,.slider,.dropdown,.search-input-container";
const PLAIN_BUTTON = "button:not(.mod-cta):not(.mod-warning):not(.mod-destructive)";
const ROOT_ACTIVE = ".workspace-split.mod-root .workspace-leaf.mod-active>.workspace-leaf-content";

type Find = (doc: Document) => Iterable<Element>;

/** Each mark: the class and where it belongs right now. Body marks go on <body>, the rest on the elements found. */
const parentsOf = (doc: Document, sel: string): Element[] => {
	const out: Element[] = [];
	for (const el of Array.from(doc.querySelectorAll(sel))) if (el.parentElement) out.push(el.parentElement);
	return out;
};
const filter = (doc: Document, sel: string, test: (el: Element) => boolean): Element[] => Array.from(doc.querySelectorAll(sel)).filter(test);
const kids = (el: Element, sel: string): Element[] => Array.from(el.children).filter((c) => c.matches(sel));

/** The kind of the active note of the main area («graph», «empty», a note…); null when the main area has none active. */
const rootType = (d: Document): string | null => {
	const c = d.querySelector(ROOT_ACTIVE);
	return c ? (c.getAttribute("data-type") ?? "") : null;
};
/** The ancestor `n` levels up, if any. */
const up = (el: Element, n: number): Element | null => {
	let x: Element | null = el;
	for (let i = 0; i < n && x; i++) x = x.parentElement;
	return x;
};
const ups = (d: Document, sel: string, n: number): Element[] => Array.from(d.querySelectorAll(sel)).map((e) => up(e, n)).filter((x): x is Element => x !== null);

/** Body marks; `root` is rootType() of the pass, read once (Codex 15.12, п. 11). */
const BODY_MARKS: ReadonlyArray<[string, (doc: Document, root: string | null) => boolean]> = [
	["lg-m-root-graph", (_d, t) => t === "graph"],
	["lg-m-root-empty", (_d, t) => t === "empty"],
	["lg-m-root-other", (_d, t) => t !== null && t !== "graph" && t !== "empty"],
	["lg-m-graph-ctl", (d) => d.querySelector(".workspace-leaf.mod-active .graph-controls:not(.is-close)") !== null],
	["lg-m-tab-switcher", (d) => Array.from(d.body.children).some((c) => c.classList.contains("mobile-tab-switcher"))],
	["lg-m-gw-open", (d) => d.querySelector(".gistwise-panel.is-phone:not(.is-active):not(.is-collapsed):not(.lg-gw-ghost)") !== null],
	["lg-m-pop-tab", (d) => d.querySelector(".modal.mod-settings .vertical-tab-content-container[data-lg-tab]") !== null],
];

const MARKS: ReadonlyArray<[string, Find]> = [
	// v2 on the computer: the first tab of a group is active (the sheet's top-left corner is square then)
	["lg-m-first-active", (d) => ups(d, ".workspace-tabs>.workspace-tab-header-container>.workspace-tab-header-container-inner>.workspace-tab-header:first-child.is-active", 3)],
	// phone v2: the tab container whose active note is a graph or an empty tab
	["lg-m-act-graph", (d) => ups(d, ".workspace-tab-container>.workspace-leaf.mod-active>.workspace-leaf-content[data-type=\"graph\"]", 2)],
	["lg-m-act-empty", (d) => ups(d, ".workspace-tab-container>.workspace-leaf.mod-active>.workspace-leaf-content[data-type=\"empty\"]", 2)],
	["lg-m-note-btn", (d) => parentsOf(d, ".canvas-card-menu .canvas-card-menu-button>svg.lucide-sticky-note")],
	["lg-m-has-value", (d) => parentsOf(d, ".modal .setting-item.mod-navigable>.setting-item-control>.setting-item-value")],
	["lg-m-table", (d) => filter(d, ".bases-view", (v) => kids(v, ".bases-table-container").length > 0 || v.querySelector(".bases-table") !== null)],
	["lg-m-search-open", (d) => filter(d, ".bases-header", (h) => {
		const n = h.nextElementSibling;
		return !!n && n.classList.contains("bases-search-row") && !/display:\s*none/.test(n.getAttribute("style") ?? "");
	})],
	["lg-m-last-toggle", (d) => filter(d, ".community-modal-controls>.setting-item.mod-toggle", (s) => !s.nextElementSibling?.matches(".setting-item.mod-toggle"))],
	["lg-m-no-ctl", (d) => filter(d, ".setting-group .setting-items", (s) => s.querySelector(CONTROLS) === null)],
	["lg-m-has-cta", (d) => filter(d, ".modal-button-container", (c) => kids(c, "button.mod-cta").length > 0)],
	["lg-m-has-plain", (d) => filter(d, ".modal-button-container", (c) => kids(c, PLAIN_BUTTON).length > 0)],
	["lg-m-three", (d) => filter(d, ".community-modal-button-container", (c) => c.firstElementChild?.matches("button.mod-cta") === true && c.children.length === 3 && c.children[2].matches("button"))],
	["lg-m-login", (d) => filter(d, ".modal-button-container", (c) => kids(c, "a.mod-secondary[href*=\"forgotpass\"]").length > 0)],
	["lg-m-general", (d) => filter(d, ".modal.mod-settings .vertical-tab-content", (c) => c.querySelector("option[value=\"zh-TW\"]") !== null)],
	["lg-m-headed", (d) => filter(d, ".modal.mod-settings .setting-group", (g) => kids(g, ".setting-item-heading").length > 0)],
	["lg-m-before-btn", (d) => filter(d, ".modal.mod-settings .setting-item-control>button:first-child", (b) => b.nextElementSibling?.tagName === "BUTTON")],
	["lg-m-list-page", (d) => filter(d, ".modal.mod-settings .vertical-tab-content", (c) => kids(c, ".setting-group.mod-list.mod-no-icon").length > 0)],
	["lg-m-titled", (d) => filter(d, ".modal.mod-settings .vertical-tab-content", (c) => kids(c, ".setting-page-titlebar").length > 0)],
	["lg-m-nav-modal", (d) => filter(d, ".modal", (m) => kids(m, ".modal-nav-action").length > 0)],
	["lg-m-before-spacer", (d) => filter(d, ".pdf-toolbar>.pdf-toolbar-left>.clickable-icon", (b) => b.nextElementSibling?.classList.contains("pdf-toolbar-spacer") === true)],
	["lg-m-fonts", (d) => filter(d, ".setting-group", (g) => kids(g, ".setting-group-search").some((s) => s.querySelector("input:is([placeholder=\"Введите имя шрифта...\"],[placeholder=\"Enter font name...\"])") !== null))],
	["lg-m-lang", (d) => filter(d, ".setting-item", (s) => s.querySelector("select.dropdown option[value=\"zh-TW\"]") !== null)],
	["lg-m-noname", (d) => filter(d, ".gcl-modal .setting-item", (s) => s.querySelector(".setting-item-name:empty") !== null)],
	["lg-m-swatch", (d) => parentsOf(d, ".modal .setting-item-name>.gcl-settings-swatch")],
	// list windows: the kind from the field's placeholder (see promptKind)
	...PROMPT_KINDS.map((k): [string, Find] => [`lg-m-p-${k}`, (d) => filter(d, ".prompt", (p) => {
		const input = p.querySelector(":scope>.prompt-input-container input.prompt-input");
		if (!input) return false;
		return promptKind(input.getAttribute("placeholder"), kids(p, ".prompt-instructions").length > 0) === k;
	})]),
];

const OURS = /(^|\s)lg-m-[\w-]+/g;
/** Pure: the class attribute without our marks (to tell our own changes from Obsidian's). */
export function withoutMarks(cls: string | null): string {
	return (cls ?? "").replace(OURS, "").replace(/\s+/g, " ").trim();
}

export class Marks extends Part {
	readonly id = "marks";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const marked = new Map<string, Set<Element>>();
		const apply = () => {
			const body = doc.body;
			const root = rootType(doc);
			for (const [cls, test] of BODY_MARKS) body.classList.toggle(cls, test(doc, root));
			// the settings window drops its background: the page under the body too (theme: html.lg-m-pop-clear)
			doc.documentElement.classList.toggle("lg-m-pop-clear", body.classList.contains("is-popout-modal") && body.classList.contains("lg-pop-clear"));
			for (const [cls, find] of MARKS) {
				const now = new Set(find(doc));
				const was = marked.get(cls) ?? new Set<Element>();
				for (const el of was) if (!now.has(el)) el.classList.remove(cls);
				for (const el of now) if (!el.classList.contains(cls)) el.classList.add(cls);
				marked.set(cls, now);
			}
		};
		// Records only from the text of a note, or only our own class changes, need no new look.
		const quiet = (r: MutationRecord): boolean => {
			const t = asElement(r.target) ?? r.target.parentElement;
			if (t?.closest(".cm-content,.markdown-preview-sizer")) return true;
			if (r.type === "attributes" && r.attributeName === "class" && t) return withoutMarks(r.oldValue) === withoutMarks(t.getAttribute("class"));
			if (r.type === "attributes" && r.attributeName === "style") return !(t?.classList.contains("bases-search-row") ?? false);
			return false;
		};
		/* A few passes a frame at most (Codex and DeepSeek 15.12, п. 10): the first changes of a frame are marked at once,
		   before the frame is drawn, as before; when a busy window changes more often than that in one frame, the rest is
		   marked together by one pass in the frame's own time (requestAnimationFrame) instead of a pass for each. */
		const PER_FRAME = 3;
		let passes = 0;
		let fresh = 0;
		let later = 0;
		const pass = () => {
			apply();
			passes++;
			if (!fresh)
				fresh = win.requestAnimationFrame(() => {
					fresh = 0;
					passes = 0;
				});
		};
		const mo = new win.MutationObserver((list) => {
			if (list.every(quiet)) return;
			if (passes < PER_FRAME) {
				pass();
				return;
			}
			if (!later)
				later = win.requestAnimationFrame(() => {
					later = 0;
					// Counted with the passes of the new frame (Codex 15.12 повторно, п. 14).
					pass();
				});
		});
		undo(() => {
			if (fresh) win.cancelAnimationFrame(fresh);
			if (later) win.cancelAnimationFrame(later);
		});
		mo.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["class", "placeholder", "style", "data-type", "data-lg-tab"] });
		pass();

		// File tree: while the pointer is over a row other than the active one, the active row lets go of its tile
		// (as `.nav-files-container:has(.tree-item-self.is-clickable:hover)`).
		let hovered: Element | null = null;
		const setHover = (box: Element | null) => {
			if (hovered === box) return;
			hovered?.classList.remove("lg-m-tree-hover");
			box?.classList.add("lg-m-tree-hover");
			hovered = box;
		};
		this.listen(doc, undo, "mouseover", (e) => {
			const row = asElement(e.target)?.closest(".tree-item-self.is-clickable");
			setHover(row?.closest(".nav-files-container") ?? null);
		});
		this.listen(doc, undo, "mouseout", (e) => {
			if (!e.relatedTarget) setHover(null);
		});

		undo(() => {
			mo.disconnect();
			setHover(null);
			for (const [cls] of BODY_MARKS) doc.body.classList.remove(cls);
			doc.documentElement.classList.remove("lg-m-pop-clear");
			for (const [cls, set] of marked) for (const el of set) el.classList.remove(cls);
			marked.clear();
		});
	}
}
