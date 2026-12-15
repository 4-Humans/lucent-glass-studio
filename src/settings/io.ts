/**
 * «Сохранить настройки в файл» / «Загрузить из файла» (Р6): for people without Obsidian Sync.
 * The file goes to the root of the vault, where any file manager or cable copy can pick it up.
 */
import { Notice, normalizePath, type App } from "obsidian";
import { t } from "../i18n";
import { importNotice, type Store } from "../core/store";

function stamp(d = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
}

/** A saved settings file is a few kilobytes; anything far larger is not one (DeepSeek 15.12, п. 14). */
const MAX_FILE = 1024 * 1024;

/** The first free name: «… .json», then «… <date>.json», then «… <date> (2).json» and on (Codex 15.12, п. 14). */
function freePath(app: App, base: string): string {
	const at = stamp();
	for (let n = 0; ; n++) {
		const name = n === 0 ? base : n === 1 ? `${base} ${at}` : `${base} ${at} (${n})`;
		const path = normalizePath(`${name}.json`);
		if (!app.vault.getAbstractFileByPath(path)) return path;
	}
}

export async function saveToFile(app: App, store: Store): Promise<void> {
	// A file of a newer version: what this version holds is not all of it (круг 2, Б2 п. 5).
	if (!store.canExport) {
		new Notice(t("io.exportNewer"));
		return;
	}
	const base = t("io.fileName");
	const out = store.exportData();
	try {
		// Another save may take the name between the check and the write: the next free name then.
		let path = freePath(app, base);
		for (let tries = 1; ; tries++) {
			try {
				await app.vault.create(path, out.text);
				break;
			} catch (e) {
				if (tries >= 5 || !app.vault.getAbstractFileByPath(path)) throw e;
				path = freePath(app, base);
			}
		}
		new Notice(t("io.saved", { path }));
		if (out.partial) new Notice(t("io.exportPartial"));
	} catch (e) {
		console.error("Lucent Glass Studio: save to file", e);
		new Notice(t("err.write"));
	}
}

/** The file fields of «Загрузить» that are open now, so the plugin can take them away when it is turned off. */
const inputs = new Set<HTMLInputElement>();

/** The plugin is turned off: a dialog left open does nothing after it (Codex 15.12, п. 10). */
export function dropFileInputs(): void {
	for (const el of inputs) el.remove();
	inputs.clear();
}

/**
 * The system file dialog, opened from the window the button is in (the settings window is a window of its own
 * on a computer, and Obsidian's own pickers open in the main window behind it). Any folder works: Downloads,
 * a USB stick, a cloud folder. On a phone it opens the system file picker.
 */
export function loadFromFile(doc: Document, store: Store, done: () => void, alive: () => boolean): void {
	// One field at a time: a field left from a cancelled dialog goes first.
	for (const el of inputs) if (el.ownerDocument === doc) {
		inputs.delete(el);
		el.remove();
	}
	doc.body.querySelectorAll(".lgs-file-input").forEach((el) => el.remove());
	const input = doc.body.createEl("input", { type: "file", attr: { accept: ".json,application/json" } });
	input.addClass("lgs-file-input");
	inputs.add(input);
	const drop = () => {
		inputs.delete(input);
		input.remove();
	};
	input.addEventListener("cancel", drop, { once: true });
	input.addEventListener(
		"change",
		() => {
			const file = input.files?.[0];
			drop();
			if (!file) return;
			void (async () => {
				if (file.size > MAX_FILE) {
					new Notice(t("io.bad"));
					return;
				}
				let text: string;
				try {
					text = await file.text();
				} catch {
					new Notice(t("io.bad"));
					return;
				}
				if (!alive()) return;
				// The load and its write as one step; a second load waits for it (круг 2, Б4 п. 1а).
				const r = await store.loadFile(text);
				if (!alive()) return;
				if (r === "ok") {
					// One notice for how the write ended (круг 2, П5): success only when data.json holds it (Codex 14.12, п. 5);
					// the load dropped (plan v5, 2.C); not written now or not yet; a failed write already said so itself.
					const say = importNotice(store);
					if (say) new Notice(t(say));
					done();
				} else {
					new Notice(t(r === "newer" ? "io.newer" : r === "locked" ? "io.locked" : r === "nocopy" ? "io.noCopy" : "io.bad"));
				}
			})();
		},
		{ once: true },
	);
	input.click();
}
