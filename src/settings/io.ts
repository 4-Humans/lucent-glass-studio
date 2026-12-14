/**
 * «Сохранить настройки в файл» / «Загрузить из файла» (Р6): for people without Obsidian Sync.
 * The file goes to the root of the vault, where any file manager or cable copy can pick it up.
 */
import { Notice, normalizePath, type App } from "obsidian";
import { t } from "../i18n";
import type { Store } from "../core/store";

function stamp(d = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
}

export async function saveToFile(app: App, store: Store): Promise<void> {
	const base = t("io.fileName");
	let path = normalizePath(`${base}.json`);
	if (app.vault.getAbstractFileByPath(path)) path = normalizePath(`${base} ${stamp()}.json`);
	try {
		await app.vault.create(path, store.exportJson());
		new Notice(t("io.saved", { path }));
	} catch (e) {
		console.error("Lucent Glass Studio: save to file", e);
		new Notice(t("err.write"));
	}
}

/**
 * The system file dialog, opened from the window the button is in (the settings window is a window of its own
 * on a computer, and Obsidian's own pickers open in the main window behind it). Any folder works: Downloads,
 * a USB stick, a cloud folder. On a phone it opens the system file picker.
 */
export function loadFromFile(doc: Document, store: Store, done: () => void): void {
	// One field at a time: a field left from a cancelled dialog goes first.
	doc.body.querySelectorAll(".lgs-file-input").forEach((el) => el.remove());
	const input = doc.body.createEl("input", { type: "file", attr: { accept: ".json,application/json" } });
	input.addClass("lgs-file-input");
	input.addEventListener("cancel", () => input.remove(), { once: true });
	input.addEventListener(
		"change",
		() => {
			const file = input.files?.[0];
			input.remove();
			if (!file) return;
			void (async () => {
				let text: string;
				try {
					text = await file.text();
				} catch {
					new Notice(t("io.bad"));
					return;
				}
				const r = store.importJson(text);
				if (r === "ok") {
					await store.flush();
					// Success only when data.json holds it (Codex 14.12, п. 5); a failed write already said so itself.
					if (!store.unsaved) new Notice(t("io.loaded"));
					else if (!store.canWrite) new Notice(t("io.loadedUnsaved"));
					done();
				} else {
					new Notice(t(r === "newer" ? "io.newer" : "io.bad"));
				}
			})();
		},
		{ once: true },
	);
	input.click();
}
