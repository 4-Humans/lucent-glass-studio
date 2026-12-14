/**
 * The one writer of theme variables and classes (9.3 п. 3). One stylesheet per window holds both sides at once
 * (body.theme-dark {…} and body.theme-light {…}), so switching light/dark in Obsidian needs no code of ours.
 * The sheet is a constructed CSSStyleSheet in document.adoptedStyleSheets (no <style> element: the catalog's
 * rules forbid creating one). Adopted sheets come after every <style> of the page, so our values win over the
 * theme's own at the same selector. The theme sets its numbers on long selectors (body.lg-v1.lg-f-light.lg-g-grey),
 * so every value is written !important: what the person set wins whatever look is on. Classes go on <body>.
 * Parts never write theme variables themselves.
 */
export interface Paint {
	/** Variables for each side: name → value with its unit. */
	vars: { dark: Record<string, string>; light: Record<string, string> };
	/** Classes on <body>, for the side that is on now. */
	classes: string[];
	/** Every class this writer may ever set: removed before the new set goes on. */
	owned: readonly string[];
}

/** Text of the style element; exported for tests. */
export function cssText(vars: Paint["vars"]): string {
	const block = (side: "dark" | "light") => {
		const entries = Object.entries(vars[side]);
		if (!entries.length) return "";
		return `body.theme-${side}{${entries.map(([k, v]) => `${k}:${v} !important`).join(";")}}`;
	};
	return [block("dark"), block("light")].filter(Boolean).join("\n");
}

export class Writer {
	private docs = new Map<Document, CSSStyleSheet | null>();
	private pending: Paint | null = null;
	private frame = 0;
	private timer = 0;
	private last: Paint | null = null;
	/** Variables set straight on <body> while a slider is dragged; cleared on the next full paint. */
	private live = new Map<string, string>();
	/** What <body> held in its own style for a dragged variable before the drag (someone else's value, with its
	 *  priority): given back when the drag ends, instead of being taken away (Codex 15.12, п. 13). */
	private before = new Map<Document, Map<string, { v: string; prio: string }>>();

	attach(doc: Document): void {
		if (this.docs.has(doc)) return;
		this.docs.set(doc, null);
		if (this.last) this.paintDoc(doc, this.last);
	}

	detach(doc: Document, clean: boolean): void {
		if (clean) this.cleanDoc(doc, this.last?.owned ?? []);
		this.docs.delete(doc);
	}

	/**
	 * Paint once per frame however many changes come in. The frame is the main window's: while that window is hidden
	 * behind another program its frames stop (stand 13.12: nothing was painted for 600 ms and more, while the settings
	 * window in front was being used), so a timer paints too, whichever comes first.
	 */
	request(p: Paint): void {
		this.pending = p;
		if (this.frame) return;
		const go = () => {
			window.cancelAnimationFrame(this.frame);
			window.clearTimeout(this.timer);
			this.frame = 0;
			this.timer = 0;
			if (this.pending) this.paintNow(this.pending);
		};
		this.frame = window.requestAnimationFrame(go);
		this.timer = window.setTimeout(go, 32);
	}

	paintNow(p: Paint): void {
		this.pending = null;
		this.last = p;
		for (const d of this.docs.keys()) this.paintDoc(d, p);
		this.live.clear();
	}

	/**
	 * While a slider moves: one variable straight on <body>, no rebuild of the style (Gemini 5). A class the number
	 * needs to be seen at all (lg-field-fx) may come with it; the next full paint keeps it or takes it off.
	 */
	setLive(name: string, value: string, cls?: string): void {
		this.live.set(name, value);
		for (const d of this.docs.keys()) {
			let kept = this.before.get(d);
			if (!kept) this.before.set(d, (kept = new Map<string, { v: string; prio: string }>()));
			if (!kept.has(name)) kept.set(name, { v: d.body.style.getPropertyValue(name), prio: d.body.style.getPropertyPriority(name) });
			d.body.style.setProperty(name, value, "important");
			if (cls && !d.body.classList.contains(cls)) d.body.classList.add(cls);
		}
	}

	/**
	 * The theme's own values of these variables for the look that is on now: our sheet and the dragged values are
	 * taken off for one style read and put back in the same task, so nothing is ever drawn without them.
	 */
	readTheme(doc: Document, names: readonly string[]): Record<string, string> {
		const sheet = this.docs.get(doc) ?? null;
		const body = doc.body;
		const kept: Array<[string, string]> = [];
		for (const n of this.live.keys()) {
			kept.push([n, body.style.getPropertyValue(n)]);
			this.giveBack(doc, n, false);
		}
		if (sheet) sheet.disabled = true;
		const out: Record<string, string> = {};
		try {
			const cs = (doc.defaultView ?? window).getComputedStyle(body);
			for (const n of names) out[n] = cs.getPropertyValue(n).trim();
		} finally {
			if (sheet) sheet.disabled = false;
			for (const [n, v] of kept) body.style.setProperty(n, v, "important");
		}
		return out;
	}

	/** Take everything away from every window (session unload). */
	clear(): void {
		if (this.frame) window.cancelAnimationFrame(this.frame);
		window.clearTimeout(this.timer);
		this.frame = 0;
		this.timer = 0;
		const owned = this.last?.owned ?? [];
		for (const d of this.docs.keys()) this.cleanDoc(d, owned);
		this.docs.clear();
		this.last = null;
		this.pending = null;
	}

	private paintDoc(doc: Document, p: Paint): void {
		const text = cssText(p.vars);
		let sheet = this.docs.get(doc) ?? null;
		const win = doc.defaultView as (Window & { CSSStyleSheet: typeof CSSStyleSheet }) | null;
		if (!sheet && text && win) {
			// The sheet must be made in the window it is used in (each pop-out has its own CSSStyleSheet).
			sheet = new win.CSSStyleSheet();
			this.docs.set(doc, sheet);
		}
		if (sheet) {
			sheet.replaceSync(text);
			if (!doc.adoptedStyleSheets.includes(sheet)) doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
		}
		for (const name of this.live.keys()) this.giveBack(doc, name, true);
		const body = doc.body;
		const want = new Set(p.classes);
		for (const c of p.owned) if (!want.has(c) && body.classList.contains(c)) body.classList.remove(c);
		for (const c of p.classes) if (!body.classList.contains(c)) body.classList.add(c);
	}

	private cleanDoc(doc: Document, owned: readonly string[]): void {
		const sheet = this.docs.get(doc);
		if (sheet) doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((x) => x !== sheet);
		this.docs.set(doc, null);
		for (const name of this.live.keys()) this.giveBack(doc, name, true);
		this.before.delete(doc);
		doc.body.classList.remove(...owned);
	}

	/** The dragged variable off <body>, and what was there before it back; `done`: the drag is over for this window. */
	private giveBack(doc: Document, name: string, done: boolean): void {
		const kept = this.before.get(doc);
		const was = kept?.get(name);
		if (was && was.v) doc.body.style.setProperty(name, was.v, was.prio);
		else doc.body.style.removeProperty(name);
		if (done) kept?.delete(name);
	}
}
