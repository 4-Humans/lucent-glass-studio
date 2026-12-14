/**
 * First start on a computer (В2): one window in the middle, "Показывать подсказки?" Yes / No.
 * Closing the window any other way counts as "No". Phones and tablets never see it: no hover there.
 */
import { Modal, type App } from "obsidian";
import { t } from "../i18n";

export class FirstRunModal extends Modal {
	private answered = false;

	constructor(app: App, private answer: (yes: boolean) => void) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("lgs-first-run");
		this.setTitle(t("first.title"));
		this.contentEl.createEl("p", { text: t("first.text") });
		const row = this.contentEl.createDiv({ cls: "modal-button-container" });
		const yes = row.createEl("button", { cls: "mod-cta", text: t("first.yes") });
		const no = row.createEl("button", { text: t("first.no") });
		yes.addEventListener("click", () => this.choose(true));
		no.addEventListener("click", () => this.choose(false));
		window.setTimeout(() => yes.focus(), 0);
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.answered) {
			this.answered = true;
			this.answer(false);
		}
	}

	/** The plugin goes off while the window is open: close it without an answer, nothing is written (Codex 14.12, п. 19). */
	dismiss(): void {
		this.answered = true;
		this.close();
	}

	private choose(yes: boolean): void {
		this.answered = true;
		this.answer(yes);
		this.close();
	}
}
