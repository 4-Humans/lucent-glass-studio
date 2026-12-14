/**
 * Part «Сильные правила» (owner 14.12 22:04: the theme's review in Obsidian's catalog must be all green).
 * All windows, phone and computer.
 *
 * The catalog's check warns at every `!important` in theme.css. Up to 0.4.2 the theme kept eight of them (besides one it no longer needs) where nothing
 * weaker can win: Obsidian's own `!important` or a value written into an element's style. They now live here, in a
 * sheet of the plugin, and work only while the theme is on (as every part):
 *  - «Меньше движения» (lg-less-motion, a class of this plugin): transitions and animations that Obsidian and CodeMirror
 *    write into style (the caret's blink) stop;
 *  - phone and tablet, the left drawer scrolls as one sheet: Obsidian gives a leaf `contain: strict !important`, and
 *    with it the leaf never grows to its content;
 *  - GistWise before 1.6 put its find colours into body's style: the theme's colours (lg-202) win over them.
 * Without the plugin: no «Меньше движения» at all (it is the plugin's setting), the left drawer on a phone scrolls inside
 * its panel as in Obsidian, and an old GistWise shows its own find colour.
 */
import { Part, type Where } from "../core/part";

const ALL = "body:is(:is(.is-phone,.is-tablet),:not(.is-mobile))";
export const STRONG_CSS = [
	`${ALL}.lg-less-motion *,${ALL}.lg-less-motion *::before,${ALL}.lg-less-motion *::after{transition-duration:0s!important;transition-delay:0s!important;animation-duration:1ms!important;animation-delay:0s!important;animation-iteration-count:1!important}`,
	"body:is(.is-phone,.is-tablet) .workspace-drawer.mod-left :is(.workspace-drawer-active-tab-content,.workspace-leaf,.workspace-leaf-content){contain:none!important}",
	`${ALL}{--gistwise-mark-bg:var(--lg-find-bg)!important;--gistwise-mark-text:var(--text-normal)!important}`,
].join("\n");

export class Strong extends Part {
	readonly id = "strong";
	readonly where: Where = "all";

	protected onDoc(doc: Document, undo: (fn: () => void) => void): void {
		const win = doc.defaultView;
		if (!win) return;
		const sheet = new win.CSSStyleSheet();
		sheet.replaceSync(STRONG_CSS);
		doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
		undo(() => (doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((x) => x !== sheet)));
	}
}
