/**
 * The shared observer (9.3 п. 5): one narrow MutationObserver per window instead of one per part.
 * It watches only what parts ask for and never the text being typed in the editor:
 *  - "body": nodes added to or removed from <body> itself (menus, windows, sheets, notices land there);
 *  - "workspace-class": class changes inside .workspace (panels opening and closing), with the old value.
 * Parts subscribe per window; the observer is created when the first part asks and goes with the session.
 */
export type BodyListener = (records: MutationRecord[]) => void;
export type ClassListener = (target: Element, oldClass: string) => void;

interface DocWatch {
	body: MutationObserver | null;
	ws: MutationObserver | null;
	bodySubs: BodyListener[];
	classSubs: ClassListener[];
}

export class SharedObserver {
	private docs = new Map<Document, DocWatch>();

	/** Records of <body>'s own children. Returns the way to unsubscribe. */
	onBodyChildren(doc: Document, fn: BodyListener): () => void {
		const w = this.watch(doc);
		w.bodySubs.push(fn);
		if (!w.body) {
			const win = doc.defaultView;
			if (!win) return () => {};
			w.body = new win.MutationObserver((list) => {
				for (const s of [...w.bodySubs]) {
					try {
						s(list);
					} catch (e) {
						console.error("Lucent Glass Studio: observer", e);
					}
				}
			});
			w.body.observe(doc.body, { childList: true });
		}
		return () => {
			w.bodySubs = w.bodySubs.filter((x) => x !== fn);
		};
	}

	/** Class changes of elements inside .workspace (there is none in the separate settings window). */
	onWorkspaceClass(doc: Document, fn: ClassListener): () => void {
		const w = this.watch(doc);
		w.classSubs.push(fn);
		if (!w.ws) {
			const win = doc.defaultView;
			const root = doc.querySelector(".workspace");
			if (!win || !root) return () => {};
			w.ws = new win.MutationObserver((list) => {
				for (const m of list) {
					if (m.type !== "attributes") continue;
					const target = m.target as Element;
					for (const s of [...w.classSubs]) {
						try {
							s(target, m.oldValue ?? "");
						} catch (e) {
							console.error("Lucent Glass Studio: observer", e);
						}
					}
				}
			});
			w.ws.observe(root, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
		}
		return () => {
			w.classSubs = w.classSubs.filter((x) => x !== fn);
		};
	}

	removeDoc(doc: Document): void {
		const w = this.docs.get(doc);
		if (!w) return;
		w.body?.disconnect();
		w.ws?.disconnect();
		this.docs.delete(doc);
	}

	clear(): void {
		for (const d of [...this.docs.keys()]) this.removeDoc(d);
	}

	private watch(doc: Document): DocWatch {
		let w = this.docs.get(doc);
		if (!w) {
			w = { body: null, ws: null, bodySubs: [], classSubs: [] };
			this.docs.set(doc, w);
		}
		return w;
	}
}
