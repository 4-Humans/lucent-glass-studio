/**
 * One settings row of Lucent Glass Studio («Устройство плагина.md», раздел 3; «Настройки.md», раздел 7):
 *
 *   Название                                    [ползунок] [ 58 ] %  [↺]
 *   Короткое описание одной строкой
 *   Наш совет: 58 %                        ← only while the value is not our advice
 *
 * - The number is a field: digits only (one comma or point when the step has decimals), Enter applies, Esc brings
 *   the old number back, leaving the field applies, ↑ ↓ move one step, the frame turns red out of range, the number
 *   is held to the range and rounded to the step when applied. Slider and field follow each other.
 * - While the slider moves, the theme gets the number at once (one variable on <body>); it is stored on release.
 * - ↺ («Вернуть значение по умолчанию») brings our advice back; the line «Наш совет» only says where it goes
 *   (owner 10.12 22:12: no second «вернуть» link under the row). Our advice for the theme's numbers is the theme's own number
 *   for the look that is on now.
 * - The hover hint (computer only, «Показывать подсказки») is set by the tab.
 * The picture of the place (раздел 3, step 4): the sample of the page marks the place of the row under the pointer
 * (place-mark.ts); every row given here is taken by it in the tab.
 */
import { ButtonComponent, FuzzySuggestModal, Platform, SliderComponent, ToggleComponent, setIcon, setTooltip, type App, type Setting, type SettingDefinition, type TFile } from "obsidian";
import { t, type TextKey } from "../i18n";
import { GLASS_KINDS, KIND_OWN, clampToStep, settingById, type ChoiceDef, type ColorDef, type SettingDef, type SliderDef, type ToggleDef, type Value } from "../core/registry";
import { FIELD_KINDS, FIELD_COLORS, IMAGE_EXT, type FieldKind } from "../core/field";
import { settingLive } from "../core/paint";
import { readability, readsWell, isPoor, neededVeil, type ReadInput, type ReadResult } from "../core/readable";
import { currentSide, mainDoc } from "../core/mode";
import { elIn, lessMotion } from "../core/part";
import type LucentGlassStudio from "../main";

export interface RowHost {
	plugin: LucentGlassStudio;
	/** Redraw the whole tab (other rows may depend on the change). */
	update(): void;
	hint(s: Setting, key: TextKey): void;
}

// ── Pure rules (tests) ────────────────────────────────────────────────────────

export function stepDecimals(step: number): number {
	const s = String(step);
	const i = s.indexOf(".");
	return i < 0 ? 0 : s.length - i - 1;
}

/** A number as the row shows it: by the step's decimals, with the language's decimal sign. */
export function formatNumber(v: number, step: number, sep: string): string {
	return v.toFixed(stepDecimals(step)).replace(".", sep);
}

/** Typed text → number held to the range and rounded to the step; null when it is no number (the old one stays). */
export function parseTyped(text: string, def: Pick<SliderDef, "min" | "max" | "step">): number | null {
	const raw = text.trim().replace(",", ".").replace(/\s/g, "");
	const v = Number(raw);
	if (raw === "" || raw === "." || !Number.isFinite(v)) return null;
	return clampToStep(def, v);
}

/** Is the typed text outside the range (the field's frame turns red)? Text that is no number is not «outside». */
export function outOfRange(text: string, def: Pick<SliderDef, "min" | "max">): boolean {
	const v = Number(text.trim().replace(",", "."));
	return text.trim() !== "" && Number.isFinite(v) && (v < def.min || v > def.max);
}

/**
 * Only what a number field may hold: a minus in front, digits, and one decimal sign when the step has decimals. With no
 * decimals what comes after a decimal sign goes (a pasted «1,5» is 1, not 15); the minus stays, and the range then holds
 * the number (0.9.2: «-5» with min 0 is 0, not 5). A second decimal sign ends the number: «1,2.3» is 1,2, not 1,23
 * (Codex 0.9.2, круг 8, п. 30).
 */
export function cleanTyped(text: string, decimals: number): string {
	let out = "";
	let sep = false;
	for (const ch of text) {
		if (ch >= "0" && ch <= "9") out += ch;
		else if (ch === "-" && out === "") out += ch;
		else if (ch === "," || ch === ".") {
			if (decimals === 0 || sep) break;
			out += ch;
			sep = true;
		}
	}
	return out;
}

/** HEX as typed: with or without #, short or long; null when it is not a colour. */
export function parseHex(text: string): string | null {
	const s = text.trim().replace(/^#/, "").toLowerCase();
	if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
	if (/^[0-9a-f]{3}$/.test(s)) return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
	return null;
}

function unitText(def: SliderDef): string {
	return def.unit === "%" ? " %" : def.unit === "" ? "" : ` ${t(`unit.${def.unit}` as TextKey)}`;
}

// ── Rows ─────────────────────────────────────────────────────────────────────

const name = (def: SettingDef) => t(`${def.text}.name` as TextKey);
const desc = (def: SettingDef) => t(`${def.text}.desc` as TextKey);
/** The description that is true now: its own words for the shape, the device and the plugins that are on, where the row has them. */
const descOf = (h: RowHost, def: SettingDef) => {
	const p = h.plugin;
	return def.descKey ? t(def.descKey((id) => p.value(id), Platform, (id) => p.pluginEnabled(id))) : desc(def);
};
const hintKey = (def: SettingDef) => `${def.text}.hint` as TextKey;

export function rowFor(h: RowHost, def: SettingDef): SettingDefinition {
	const row = rowOf(h, def);
	const show = def.showIf;
	if (show) {
		const p = h.plugin;
		row.visible = () => show((id) => p.value(id), p.store.view(p.side), (id) => p.pluginEnabled(id));
	}
	return row;
}

function rowOf(h: RowHost, def: SettingDef): SettingDefinition {
	switch (def.kind) {
		case "slider":
			return sliderRow(h, def);
		case "toggle":
			return toggleRow(h, def);
		case "color":
			return colorRow(h, def);
		case "choice":
			if (def.id === "fieldKind") return fieldKindRow(h, def);
			if (def.id === "glassKind") return glassKindRow(h, def);
			return choiceRow(h, def);
		case "path":
			return fieldImageRow(h);
	}
}

/** Description, optional extra lines, and «Наш совет: …» while the value is not our advice. */
function setDesc(s: Setting, text: string, advice: string | null, extra?: (frag: DocumentFragment) => void): void {
	s.setDesc(
		createFragment((frag) => {
			frag.createSpan({ text });
			extra?.(frag);
			if (advice === null) return;
			frag.createDiv({ cls: "lgs-advice", text: t("tab.advice", { value: advice }) });
		}),
	);
}

/**
 * What each row's ↺ shows and when it began to change: per window, by the row's setting (0.9.2; was by the row's name,
 * shared by rows of the same name on other pages and in other windows).
 */
const backWas = new WeakMap<Document, Map<string, { show: boolean; at: number }>>();

/**
 * ↺ «Вернуть значение по умолчанию» takes room only while the value is not our advice (owner 14.12 18:49 and 15.12,
 * the same on every device): with the advice the control stands at the right edge, a change brings ↺ in over 350 ms
 * and moves the control aside, ↺ goes in 250 ms (the theme's fold timings, styles.css). Obsidian draws the row anew
 * on every change, sometimes twice in a row, so a new row starts as the old one was and goes on from the time already
 * passed (a negative delay), its width measured first so the motion is the button's own width. The durations in
 * styles.css are the theme's --lg-fold-in / --lg-fold-out.
 */
export function showBack(btn: HTMLElement, show: boolean, key: string): void {
	const doc = btn.doc;
	let was = backWas.get(doc);
	if (!was) {
		was = new Map<string, { show: boolean; at: number }>();
		backWas.set(doc, was);
	}
	const last = was.get(key);
	const now = Date.now();
	const at = !last ? -Infinity : last.show !== show ? now : last.at;
	was.set(key, { show, at });
	// The times of the motion table, not read from the theme: reading a style here would draw the new button once
	// in its final state before the start state is set, and it would then move the wrong way.
	const span = show ? 350 : 250;
	if (!(now - at < span) || lessMotion(doc) || lessMotion(mainDoc())) {
		btn.toggleClass("lgs-hidden", !show);
		return;
	}
	btn.toggleClass("lgs-hidden", show);
	const win = btn.win;
	const still = () => btn.isConnected && !lessMotion(doc) && !lessMotion(mainDoc());
	win.requestAnimationFrame(() => {
		// Gone or «Less motion» turned on meanwhile: the end state at once (Codex 15.12 повторно, п. 13).
		if (!still()) { btn.toggleClass("lgs-hidden", !show); return; }
		btn.addClass("lgs-measure");
		btn.removeClass("lgs-hidden");
		const w = btn.offsetWidth;
		// Nothing to measure (the row is not drawn): the end state at once, never a button of width 0 (DeepSeek 15.12 повторно, п. 6).
		if (!w) {
			btn.removeClass("lgs-measure");
			btn.toggleClass("lgs-hidden", !show);
			return;
		}
		btn.toggleClass("lgs-hidden", show);
		void btn.offsetWidth;
		btn.removeClass("lgs-measure");
		btn.setCssProps({ "--lgs-back-w": `${w}px` });
		win.requestAnimationFrame(() => {
			if (!still()) { btn.toggleClass("lgs-hidden", !show); return; }
			btn.setCssProps({ "--lgs-back-skip": `${-Math.min(span, Math.max(0, Date.now() - at))}ms` });
			btn.toggleClass("lgs-hidden", !show);
		});
	});
}

/** ↺ «Вернуть значение по умолчанию»: there while the value is not our advice. */
function backButton(s: Setting, key: string, show: boolean, onClick: () => void): HTMLElement {
	let el: HTMLElement | null = null;
	s.addExtraButton((b) => {
		b.setIcon("rotate-ccw").setTooltip(t("tab.adviceBack")).onClick(onClick);
		el = b.extraSettingsEl;
	});
	const btn = el as unknown as HTMLElement;
	btn.addClass("lgs-advice-back");
	showBack(btn, show, key);
	return btn;
}

function sliderRow(h: RowHost, def: SliderDef): SettingDefinition {
	const p = h.plugin;
	return {
		id: def.id,
		name: name(def),
		desc: desc(def),
		render: (s) => {
			const sep = t("num.sep");
			const dec = stepDecimals(def.step);
			const fmt = (v: number) => formatNumber(v, def.step, sep);
			const value = Number(p.shown(def.id));
			// For a setting that goes after another one, the advice is shown as a sum too.
			const adviceShown = def.follows ? Math.min(def.max, Math.max(def.min, Number(p.shown(def.follows)) + Number(p.advice(def.id)))) : Number(p.advice(def.id));
			// After another setting, by the stored offset, not by the sums held to the range: two offsets may show the same number
			// at the edge and still differ (winBlur has no upper bound in CSS) — Codex 0.9.2, круг 7, Б2.
			const differs = def.follows ? Math.abs(Number(p.value(def.id)) - Number(p.advice(def.id))) > 1e-9 : Math.abs(value - adviceShown) > 1e-9;
			let range: HTMLInputElement | null = null;
			const back = () => {
				// A disabled slider is not reset either (Codex 0.9.2, круг 8, п. 31).
				const rr = range;
				if (rr?.matches(":disabled")) return;
				p.resetValue(def.id);
				h.update();
			};
			let warnEl: HTMLElement | null = null;
			const capped = def.id === "glassNote" && p.value("keepNoteGap") === true && Number(p.value("glass")) + p.noteGap() > 100;
			setDesc(s, desc(def), differs ? fmt(adviceShown) + unitText(def) : null, (frag) => {
				if (def.warnAbove !== undefined) {
					warnEl = frag.createDiv({ cls: "lgs-warnline", text: t(`${def.text}.warn` as TextKey) });
					warnEl.toggleClass("lgs-gone", value <= def.warnAbove);
				}
				if (capped) frag.createDiv({ cls: "lgs-warnline", text: t("set.glassNote.capped") });
			});
			h.hint(s, hintKey(def));
			s.settingEl.addClass("lgs-row", "lgs-row-slider");

			s.addSlider((sl) => {
				sl.setLimits(def.min, def.max, def.step).setValue(value);
				range = sl.sliderEl;
			});
			const r = range as unknown as HTMLInputElement;
			const box = s.controlEl.createDiv({ cls: "lgs-num-box" });
			const field = box.createEl("input", {
				cls: "lgs-num",
				type: "text",
				attr: { inputmode: dec > 0 ? "decimal" : "numeric", enterkeyhint: "done", autocomplete: "off", spellcheck: "false", "aria-label": t("slider.value") },
			});
			field.value = fmt(value);
			// As wide as the longest number of this setting.
			const width = Math.max(fmt(def.min).length, fmt(def.max).length) + 1;
			field.setCssProps({ "--lgs-num-ch": `${width}ch` });
			if (def.unit) box.createSpan({ cls: "lgs-unit", text: unitText(def).trim() });
			backButton(s, def.id, differs, back);

			let current = value;
			// Our rows are never disabled now; a disabled slider here takes nothing and ends its preview (0.9.2, п. 34).
			const off = () => r.matches(":disabled");
			// A preview is on <body> (the slider or the arrows moved it) and has not become a value yet.
			let previewing = false;
			// This row as it is drawn now: the preview is this row's own, not of the setting (a row drawn anew for the same
			// setting has another one — Codex 0.9.2, круг 8, п. 36).
			const me = {};
			// While this row's preview is on, each frame looks whether the row is still there: gone (drawn anew, another page,
			// anything) — its preview goes, and only its own (0.9.2, Codex круг 7, п. 36).
			let watch = 0;
			const watchRow = () => {
				watch = 0;
				if (!previewing) return;
				if (!s.settingEl.isConnected || !r.isConnected) {
					previewing = false;
					p.endLiveOf(me);
					return;
				}
				// Disabled halfway with no event after it: the preview ends all the same (Codex 0.9.2, круг 8, п. 33).
				if (off()) {
					endPreview();
					return;
				}
				watch = s.settingEl.win.requestAnimationFrame(watchRow);
			};
			const live = (v: number) => {
				previewing = true;
				if (!watch) watch = s.settingEl.win.requestAnimationFrame(watchRow);
				p.setLive(def.id, v, me);
				if (warnEl && def.warnAbove !== undefined) warnEl.toggleClass("lgs-gone", v <= def.warnAbove);
			};
			// Let go without a change: the slider, the number and the settings as they were (Codex 15.12 повторно, п. 11).
			const endPreview = () => {
				r.value = String(current);
				field.value = fmt(current);
				if (warnEl && def.warnAbove !== undefined) warnEl.toggleClass("lgs-gone", current <= def.warnAbove);
				if (!previewing) return;
				previewing = false;
				p.endLiveOf(me);
			};
			const commit = (v: number) => {
				if (off() || Math.abs(v - current) < 1e-9) {
					endPreview();
					return;
				}
				previewing = false;
				current = v;
				p.setValue(def.id, v);
				h.update();
			};
			// A value put on the slider by code: the field shows it, unless the person is typing in it (0.9.2).
			r.addEventListener("lg-value", () => {
				if (field.doc.activeElement !== field) field.value = fmt(Number(r.value));
			});
			r.addEventListener("input", () => {
				if (off()) {
					endPreview();
					return;
				}
				const v = Number(r.value);
				field.value = fmt(v);
				field.removeClass("lgs-num-bad");
				live(v);
			});
			r.addEventListener("change", () => commit(Number(r.value)));
			// Esc on the slider itself: the preview goes, and Esc closes the settings as Obsidian has it (DeepSeek 0.9.1, п. 8).
			r.addEventListener("keydown", (e) => {
				if (e.key === "Escape") endPreview();
			});

			const apply = () => {
				const v = parseTyped(field.value, def);
				field.removeClass("lgs-num-bad");
				if (off()) {
					endPreview();
					return;
				}
				// Nothing readable typed: the number, the slider and a preview of the arrows go back (Codex 0.9.1, п. 13).
				if (v === null) {
					endPreview();
					return;
				}
				// What the slider took (its own rounding) is what is kept (Codex 0.9.2, круг 8, п. 35).
				r.value = String(v);
				const got = Number(r.value);
				field.value = fmt(got);
				commit(got);
			};
			field.addEventListener("focus", () => field.select());
			field.addEventListener("input", () => {
				const clean = cleanTyped(field.value, dec);
				if (clean !== field.value) field.value = clean;
				field.toggleClass("lgs-num-bad", outOfRange(field.value, def));
			});
			field.addEventListener("keydown", (e) => {
				if (e.key === "Enter") {
					e.preventDefault();
					apply();
				} else if (e.key === "Escape") {
					// Esc gives the old number back and does not close the settings window.
					e.preventDefault();
					e.stopPropagation();
					field.removeClass("lgs-num-bad");
					endPreview();
					field.blur();
				} else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
					e.preventDefault();
					if (off()) {
						endPreview();
						return;
					}
					// The arrows give a number in range: the red frame of a number typed outside it goes (Codex круг 7, п. 35).
					field.removeClass("lgs-num-bad");
					const now = parseTyped(field.value, def) ?? current;
					const v = clampToStep(def, now + (e.key === "ArrowUp" ? def.step : -def.step));
					field.value = fmt(v);
					r.value = String(v);
					live(v);
				}
			});
			field.addEventListener("blur", () => {
				if (field.value !== fmt(current)) apply();
				// The arrows moved the preview and the number came back by hand: nothing changes, the preview goes.
				else if (previewing) endPreview();
			});
		},
	};
}

function toggleRow(h: RowHost, def: ToggleDef): SettingDefinition {
	const p = h.plugin;
	return {
		id: def.id,
		name: name(def),
		desc: descOf(h, def),
		render: (s) => {
			const value = p.value(def.id) === true;
			const advice = p.advice(def.id) === true;
			setDesc(s, descOf(h, def), value !== advice ? t(advice ? "tab.on" : "tab.off") : null);
			h.hint(s, hintKey(def));
			s.settingEl.addClass("lgs-row");
			s.addToggle((tg) =>
				tg.setValue(value).onChange((v) => {
					p.setValue(def.id, v);
					// Hints on or off, and toggles that move other rows, change the screen.
					h.update();
				}),
			);
			// No ↺ at a switch: one click puts it back (owner 11.12 01:00).
		},
	};
}

function colorRow(h: RowHost, def: ColorDef): SettingDefinition {
	const p = h.plugin;
	return {
		id: def.id,
		name: name(def),
		desc: desc(def),
		render: (s) => {
			const value = String(p.value(def.id));
			const advice = String(p.advice(def.id));
			const back = () => {
				p.resetValue(def.id);
				h.update();
			};
			setDesc(s, desc(def), value !== advice ? advice.toUpperCase() : null);
			h.hint(s, hintKey(def));
			s.settingEl.addClass("lgs-row", "lgs-row-color");
			const sw = s.controlEl.createDiv({ cls: "lgs-swatch", attr: { "aria-hidden": "true" } });
			sw.setCssProps({ "--lgs-swatch": value });
			const field = s.controlEl.createEl("input", {
				cls: "lgs-num lgs-hex",
				type: "text",
				attr: { autocomplete: "off", spellcheck: "false", maxlength: "7", "aria-label": t("color.hex") },
			});
			field.value = value.toUpperCase();
			backButton(s, def.id, value !== advice, back);
			// Until our colour window serves every colour (next piece of step 3), the square leads to the HEX field.
			sw.addEventListener("click", () => field.focus());
			/* The colour this field already gave. Enter redraws the rows, which takes the focused field out of the page; the
			   browser then sends blur, and blur must not apply the same colour a second time in the middle of the redraw (that was
			   the removeChild error of Obsidian after Enter, step 6 autotest). */
			let current = value;
			const apply = () => {
				const hex = parseHex(field.value);
				field.removeClass("lgs-num-bad");
				if (!hex || hex === current) {
					field.value = current.toUpperCase();
					return;
				}
				current = hex;
				field.value = hex.toUpperCase();
				p.setValue(def.id, hex);
				h.update();
			};
			field.addEventListener("focus", () => field.select());
			field.addEventListener("input", () => {
				const clean = field.value.replace(/[^#0-9a-fA-F]/g, "");
				if (clean !== field.value) field.value = clean;
				const hex = parseHex(field.value);
				field.toggleClass("lgs-num-bad", field.value.replace("#", "").length >= 6 && !hex);
				if (hex) sw.setCssProps({ "--lgs-swatch": hex });
			});
			field.addEventListener("keydown", (e) => {
				if (e.key === "Enter") {
					e.preventDefault();
					apply();
				} else if (e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					field.value = current.toUpperCase();
					sw.setCssProps({ "--lgs-swatch": current });
					field.blur();
				}
			});
			field.addEventListener("blur", () => {
				if (field.value.toUpperCase() !== current.toUpperCase()) apply();
			});
		},
	};
}

/** «Вид стекла»: five kinds; when the person moved one of its numbers, the list says «Своё». */
function glassKindRow(h: RowHost, def: ChoiceDef): SettingDefinition {
	const p = h.plugin;
	return {
		id: def.id,
		name: name(def),
		desc: desc(def),
		aliases: GLASS_KINDS.map((k) => t(`glass.kind.${k}` as TextKey)),
		render: (s) => {
			const kind = String(p.value(def.id));
			const advice = String(p.advice(def.id));
			const own = KIND_OWN.some((id) => p.store.stored(id, p.side) !== undefined);
			const back = () => {
				p.chooseGlass(advice);
				h.update();
			};
			setDesc(s, desc(def), kind !== advice || own ? t(`glass.kind.${advice}` as TextKey) : null);
			h.hint(s, hintKey(def));
			s.settingEl.addClass("lgs-row");
			s.addDropdown((d) => {
				for (const k of GLASS_KINDS) d.addOption(k, t(`glass.kind.${k}` as TextKey));
				if (own) d.addOption("own", t("glass.kind.own"));
				d.setValue(own ? "own" : kind).onChange((k) => {
					if (k === "own") return;
					p.chooseGlass(k);
					h.update();
				});
			});
			backButton(s, def.id, kind !== advice || own, back);
		},
	};
}

/** Is a value the same as our advice (for tests and the tab)? */
export function sameValue(a: Value, b: Value): boolean {
	return typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 : a === b;
}

// ── «Фон» (step 3, owner 12.12 19:32) ────────────────────────────────────────

/**
 * «Образец»: the background as it is now, small, with two cards of glass over it, so a change is seen at once
 * without closing the settings. It draws the same variables the theme draws the window with.
 */
export function fieldSampleRow(): SettingDefinition {
	return {
		id: "fieldSample",
		name: t("field.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			// Straight in the row, not in its control: the theme holds a row's control to its own width (lg-step6.css 2937).
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			// Obsidian draws the row again in the same element and empties only its control: the old sample goes first.
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const box = s.settingEl.createDiv({ cls: "lgs-sample", attr: { "aria-label": t("field.sample.name"), role: "img" } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const a = box.createDiv({ cls: "lgs-sample-card" });
			a.createDiv({ cls: "lgs-sample-title", text: t("field.sample.card1") });
			a.createDiv({ cls: "lgs-sample-line" });
			a.createDiv({ cls: "lgs-sample-line lgs-short" });
			const b = box.createDiv({ cls: "lgs-sample-card lgs-note" });
			b.createDiv({ cls: "lgs-sample-title", text: t("field.sample.card2") });
			b.createDiv({ cls: "lgs-sample-line" });
		},
	};
}

/**
 * «Стекло» (owner 13.12 17:59: a live sample on top of every page): the background with the theme's own sheets on it
 * (class lg-sheet: light, rim, shadow, rounding and gap as in the window), a menu and a window over the note. Every number
 * of the glass is a variable of the theme, so the sample follows each slider at once. In «Монолит» it is one sheet (CSS).
 */
export function glassSampleRow(): SettingDefinition {
	return {
		id: "glassSample",
		name: t("glass.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const box = s.settingEl.createDiv({ cls: ["lgs-sample", "lgs-glass-sample"], attr: { "aria-label": t("glass.sample.name"), role: "img" } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const work = box.createDiv({ cls: "lgs-gs-work" });
			const side = work.createDiv({ cls: ["lg-sheet", "lgs-gs-side"] });
			side.createDiv({ cls: "lgs-sample-title", text: t("field.sample.card1") });
			side.createDiv({ cls: "lgs-sample-line" });
			side.createDiv({ cls: "lgs-sample-line lgs-short" });
			side.createDiv({ cls: "lgs-sample-line" });
			const note = work.createDiv({ cls: ["lg-sheet", "lgs-gs-note"] });
			note.createDiv({ cls: "lgs-sample-title", text: t("field.sample.card2") });
			note.createDiv({ cls: "lgs-sample-line" });
			note.createDiv({ cls: "lgs-sample-line lgs-short" });
			note.createDiv({ cls: "lgs-sample-line" });
			const menu = box.createDiv({ cls: "lgs-gs-menu" });
			for (const k of ["glass.sample.copy", "glass.sample.paste", "glass.sample.delete"] as const) menu.createDiv({ cls: "lgs-gs-item", text: t(k) });
			const win = box.createDiv({ cls: "lgs-gs-win" });
			win.createDiv({ cls: "lgs-sample-title", text: t("glass.sample.win") });
			win.createDiv({ cls: "lgs-sample-line" });
			win.createDiv({ cls: "lgs-sample-line lgs-short" });
		},
	};
}

/** «Вид фона»: the kinds; choosing one brings our colours of that kind. */
function fieldKindRow(h: RowHost, def: ChoiceDef): SettingDefinition {
	const p = h.plugin;
	return {
		id: def.id,
		name: name(def),
		desc: desc(def),
		aliases: FIELD_KINDS.map((k) => t(`field.kind.${k}` as TextKey)),
		render: (s) => {
			const kind = String(p.value(def.id));
			const advice = String(p.advice(def.id));
			setDesc(s, desc(def), kind !== advice ? t(`field.kind.${advice}` as TextKey) : null);
			h.hint(s, hintKey(def));
			s.settingEl.addClass("lgs-row");
			s.addDropdown((d) => {
				for (const k of FIELD_KINDS) d.addOption(k, t(`field.kind.${k}` as TextKey));
				d.setValue(kind).onChange((k) => {
					p.chooseField(k);
					h.update();
				});
			});
			backButton(s, def.id, kind !== advice, () => {
				p.chooseField(advice);
				h.update();
			});
		},
	};
}

/** Names of the colours of each kind, said by the hover hint and read by a screen reader. */
const COLOR_NAMES: Record<FieldKind, readonly TextKey[]> = {
	folds: ["field.c.shadow", "field.c.fold", "field.c.light"],
	spots: ["field.c.spot1", "field.c.spot2", "field.c.spot3", "field.c.spot4", "field.c.base"],
	grad: ["field.c.top", "field.c.middle", "field.c.bottom"],
	solid: ["field.c.one"],
	image: [],
};

/**
 * «Цвета фона»: one round swatch per colour of the kind (3, 5, 3 or 1), each opens the system palette with its HEX
 * field. The background follows while the palette is open; the row is redrawn when it closes.
 */
export function fieldColorsRow(h: RowHost): SettingDefinition {
	const p = h.plugin;
	return {
		id: "fieldColors",
		name: t("set.fieldColors.name"),
		desc: t("set.fieldColors.desc"),
		visible: () => (FIELD_COLORS[String(p.value("fieldKind")) as FieldKind] ?? 0) > 0,
		render: (s) => {
			const kind = String(p.value("fieldKind")) as FieldKind;
			const colors = p.fieldColors();
			const own = p.fieldColorsOwn();
			const advice = colors.map((_, i) => String(p.advice(`fieldC${i + 1}`)));
			setDesc(s, t("set.fieldColors.desc"), own ? advice.map((c) => c.toUpperCase()).join(", ") : null);
			h.hint(s, "set.fieldColors.hint");
			s.settingEl.addClass("lgs-row", "lgs-row-colors");
			const box = s.controlEl.createDiv({ cls: "lgs-swatches" });
			colors.forEach((c, i) => {
				const label = t(COLOR_NAMES[kind][i] ?? "field.c.one");
				const input = box.createEl("input", { cls: "lgs-dot", type: "color", attr: { "aria-label": label } });
				input.value = c;
				if (h.plugin.hintsOn) setTooltip(input, label, { placement: "top", classes: ["lgs-hint"] });
				input.addEventListener("input", () => p.setFieldColor(i, input.value.toLowerCase()));
				input.addEventListener("change", () => {
					p.setFieldColor(i, input.value.toLowerCase());
					h.update();
				});
			});
			backButton(s, "fieldColors", own, () => {
				p.resetFieldColors();
				h.update();
			});
		},
	};
}

/** «Картинка»: a picture of the vault under the glass; only while the kind is «Своя картинка». */
function fieldImageRow(h: RowHost): SettingDefinition {
	const p = h.plugin;
	return {
		id: "fieldImage",
		name: t("set.fieldImage.name"),
		desc: t("set.fieldImage.desc"),
		visible: () => p.value("fieldKind") === "image",
		render: (s) => {
			const path = p.store.stored("fieldImage", p.side);
			const url = typeof path === "string" ? p.resource(path) : null;
			const state = typeof path !== "string" ? t("field.image.none") : url ? path : t("field.image.gone", { path });
			setDesc(s, t("set.fieldImage.desc"), null, (frag) => {
				frag.createDiv({ cls: url ? "lgs-file" : "lgs-warnline", text: state });
			});
			h.hint(s, "set.fieldImage.hint");
			s.settingEl.addClass("lgs-row", "lgs-row-image");
			const thumb = s.controlEl.createDiv({ cls: "lgs-thumb", attr: { "aria-hidden": "true" } });
			if (url) thumb.createEl("img", { attr: { src: url, alt: "" } });
			s.addButton((b) =>
				b.setButtonText(t("field.image.pick")).onClick(() => {
					new ImagePicker(p.app, (file) => {
						void p.setFieldImage(file).then((taken) => {
							if (taken) h.update();
						});
					}).open();
				}),
			);
		},
	};
}

/**
 * Step 5, variant 3 (owner 14.12 03:15): a line under «Затемнение» only while the letters or the links read poorly over
 * the person's picture, with a button that puts as much «Затемнение» (or lightening, in white) as it takes. Nothing is
 * changed by itself: the theme has no limits of readability («Настройки.md», раздел 5). The picture is only read.
 */
let readKept: { key: string; result: ReadResult | null; input: ReadInput | null } | null = null;
let readPending = "";

/** The colour of links as the main window draws it now: the accent of the theme, any notation turned into #rrggbb. */
function linkColor(): string | null {
	const doc = mainDoc();
	const probe = doc.body.createSpan({ cls: "lgs-probe" });
	try {
		const css = doc.defaultView?.getComputedStyle(probe).color ?? "";
		const canvas = elIn(doc, "canvas");
		canvas.width = 1;
		canvas.height = 1;
		const g = canvas.getContext("2d");
		if (!g || !css) return null;
		g.fillStyle = css;
		g.fillRect(0, 0, 1, 1);
		const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
		return `#${[r, gr, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
	} finally {
		probe.remove();
	}
}

export function fieldReadRow(h: RowHost): SettingDefinition {
	const p = h.plugin;
	const veilOk = () => {
		const d = settingById("fieldVeil");
		return !!d && settingLive(d, Platform, p.minor);
	};
	/** What the line stands on now; null when there is nothing to measure (not a picture, or the other side is shown). */
	const inputNow = (): { key: string; path: string; base: Omit<ReadInput, "cells" | "avg"> } | null => {
		if (p.value("fieldKind") !== "image") return null;
		const path = p.store.stored("fieldImage", p.side);
		if (typeof path !== "string" || !p.resource(path)) return null;
		// The colour of links is read from the window: only the side on screen can be measured.
		if (p.side !== currentSide()) return null;
		const link = linkColor();
		if (!link) return null;
		const base = {
			tint: String(p.value("tint")),
			glass: Number(p.value("glass")),
			k: Number(p.value("inkK")) || 4,
			link,
			dim: Number(p.value("fieldDim")) || 0,
			veil: veilOk() && p.value("fieldVeil") === "white" ? ("white" as const) : ("black" as const),
		};
		return { key: JSON.stringify([path, base]), path, base };
	};
	const current = (): { result: ReadResult; input: ReadInput } | null => {
		const now = inputNow();
		if (!now) return null;
		if (readKept?.key === now.key) return readKept.result && readKept.input ? { result: readKept.result, input: readKept.input } : null;
		if (readPending !== now.key) {
			readPending = now.key;
			void p.imageCells(now.path).then((got) => {
				const input = got ? { ...now.base, cells: got.cells, avg: got.avg } : null;
				const result = input ? readability(input) : null;
				const before = !!readKept?.result && isPoor(readKept.result);
				readKept = { key: now.key, result, input };
				if (readPending === now.key) readPending = "";
				// Only when the line comes or goes: the rest of the page stays as it is.
				if ((!!result && isPoor(result)) !== before || (result && isPoor(result))) h.update();
			});
		}
		return null;
	};
	return {
		id: "fieldRead",
		name: t("field.read.name"),
		searchable: false,
		visible: () => {
			const c = current();
			return !!c && isPoor(c.result);
		},
		render: (s) => {
			const c = current();
			s.settingEl.addClass("lgs-row", "lgs-row-read");
			if (!c) return;
			const { result, input } = c;
			const where = t(result.lightInk ? "field.read.bright" : "field.read.dark");
			const what = result.text < 3 && result.link < 3 ? "field.read.both" : result.text < 3 ? "field.read.text" : "field.read.links";
			const ratio = Math.min(result.text, result.link).toFixed(1).replace(".", t("num.sep"));
			s.setName("");
			s.setDesc(createFragment((frag) => frag.createSpan({ text: t(what, { where, ratio }) })));
			const need = neededVeil(input, veilOk() ? ["black", "white"] : ["black"]);
			// Nothing more the veil can give (already at the most): the line stays, without a button.
			if (!need || (need.veil === input.veil && need.dim <= input.dim)) return;
			s.addButton((b) =>
				b
					.setButtonText(t(need.veil === "white" ? "field.read.lighten" : "field.read.darken"))
					.setCta()
					.onClick(() => void cure(need.veil, need.dim, input)),
			);
		},
	};

	/**
	 * Put the veil, then measure again in the window: the theme draws the links by the colour under them (lg-link-safe and
	 * the like), so they change with the veil; a few more steps until it reads, at most to 90 %.
	 */
	async function cure(veil: "black" | "white", dim: number, input: ReadInput): Promise<void> {
		const wait = () => new Promise<void>((done) => window.setTimeout(done, 0));
		for (let i = 0; i < 12; i++) {
			if (veilOk()) p.setValue("fieldVeil", veil);
			p.setValue("fieldDim", dim);
			await wait();
			const now = inputNow();
			if (!now) break;
			const fresh: ReadInput = { ...now.base, cells: input.cells, avg: input.avg };
			const x = readability(fresh);
			if (!x || readsWell(x) || dim >= 90) break;
			const n = neededVeil(fresh, [veil]);
			dim = Math.min(90, Math.max(dim + 2, n?.dim ?? dim + 2));
		}
		h.update();
	}
}

/** The pictures of the vault, found by typing a part of the name (Obsidian's own quick search window). */
class ImagePicker extends FuzzySuggestModal<TFile> {
	constructor(
		app: App,
		private onPick: (file: TFile) => void,
	) {
		super(app);
		this.setPlaceholder(t("field.image.placeholder"));
		this.emptyStateText = t("field.image.empty");
	}

	getItems(): TFile[] {
		return this.app.vault.getFiles().filter((f) => IMAGE_EXT.includes(f.extension.toLowerCase()));
	}

	getItemText(file: TFile): string {
		return file.path;
	}

	onChooseItem(file: TFile): void {
		this.onPick(file);
	}
}

// ── «Выделенный пункт» (step 3, owner 12.12 20:34) ──────────────────────────

/** A list of named options: the kind of the selected item, the kind of highlight, its colours. */
function choiceRow(h: RowHost, def: ChoiceDef): SettingDefinition {
	const p = h.plugin;
	const label = (o: string) => t(`opt.${def.id}.${o}` as TextKey);
	return {
		id: def.id,
		name: name(def),
		desc: desc(def),
		aliases: def.options.map(label),
		render: (s) => {
			const options = def.optionsFor?.((id) => p.value(id), p.minor) ?? def.options;
			let value = String(p.value(def.id));
			if (!options.includes(value)) value = options.includes("flash") ? "flash" : options[0];
			const advice = String(p.advice(def.id));
			// «Шрифт»: a font the person chose in Obsidian's «Оформление» wins over the theme's (Настройки.md, раздел 6).
			const own = def.id === "font" ? ownObsidianFont(p, "interfaceFontFamily", "textFontFamily") : false;
			setDesc(s, desc(def), value !== advice ? label(advice) : null, own ? (frag) => frag.createDiv({ cls: "lgs-warnline", text: t(`${def.text}.obsidian` as TextKey) }) : undefined);
			h.hint(s, hintKey(def));
			s.settingEl.addClass("lgs-row");
			s.addDropdown((d) => {
				for (const o of options) d.addOption(o, label(o));
				d.setValue(value).onChange((o) => {
					p.setValue(def.id, o);
					h.update();
				});
			});
			if (def.id === "hlColors" && value !== "rainbow") ownColorDots(h, s, value === "two" ? 2 : 3);
			backButton(s, def.id, value !== advice, () => {
				p.resetValue(def.id);
				h.update();
			});
		},
	};
}

/** Has the person chosen a font of their own in Obsidian's «Оформление» (inner config, read with a check)? */
function ownObsidianFont(p: LucentGlassStudio, ...keys: string[]): boolean {
	const vault = p.app.vault as unknown as { getConfig?: (k: string) => unknown };
	if (typeof vault.getConfig !== "function") return false;
	return keys.some((k) => {
		const v = vault.getConfig?.(k);
		return typeof v === "string" && v.trim() !== "";
	});
}

/** The person's own colours of the highlight, round swatches beside the list (system palette with HEX). */
function ownColorDots(h: RowHost, s: Setting, n: number): void {
	const p = h.plugin;
	const box = s.controlEl.createDiv({ cls: "lgs-swatches" });
	for (let i = 0; i < n; i++) {
		const id = `hlC${i + 1}`;
		const label = t("set.hlColors.dot", { n: String(i + 1) });
		const input = box.createEl("input", { cls: "lgs-dot", type: "color", attr: { "aria-label": label } });
		input.value = String(p.value(id));
		if (p.hintsOn) setTooltip(input, label, { placement: "top", classes: ["lgs-hint"] });
		input.addEventListener("input", () => p.setValue(id, input.value.toLowerCase()));
		input.addEventListener("change", () => {
			p.setValue(id, input.value.toLowerCase());
			h.update();
		});
	}
}

/**
 * «Образец»: a bit of the file tree on the glass of a panel — a row under the pointer and the selected one, drawn by the
 * theme's own rules for the tile (class lg-tile) or with the bar's colours, so every number is seen at once.
 */
export function pickSampleRow(h: RowHost): SettingDefinition {
	const p = h.plugin;
	return {
		id: "pickSample",
		name: t("pick.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const bar = p.value("pickKind") === "bar";
			const box = s.settingEl.createDiv({ cls: ["lgs-sample", "lgs-pick-sample", bar ? "lgs-bar" : "lgs-tile"], attr: { "aria-label": t("pick.sample.name"), role: "img" } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const panel = box.createDiv({ cls: "lgs-pick-panel" });
			// The modal keeps its own tile radius; the sample shows the panel's one.
			panel.setCssProps({ "--lg-tile-radius": `${String(p.value("tileRadius"))}px` });
			const items: Array<[string, string]> = [
				[t("pick.sample.folder"), ""],
				[t("pick.sample.hover"), "lgs-hov"],
				[t("pick.sample.selected"), "lgs-sel"],
				[t("pick.sample.other"), ""],
			];
			for (const [text, cls] of items) {
				const sel = cls === "lgs-sel";
				// The selected one gets the highlight too, by the theme's own rules (class lg-hl-here, lines of the bar on
				// lg-hl-line): «Толщина», «Мягкий ореол» and the flash are seen in the sample (owner 13.12 18:45).
				const it = panel.createDiv({ cls: ["lgs-it", ...(cls ? [cls] : []), ...(!bar && cls ? ["lg-tile"] : []), ...(sel ? ["lg-hl-here"] : [])], text: sel ? undefined : text });
				if (sel) {
					it.setAttr("aria-current", "true");
					it.createSpan({ cls: "lg-hl-line", text });
				}
			}
		},
	};
}

/**
 * «Где показывать» (step 4, owner 14.12 01:21): the sample is five small places — the file tree, the tabs, the settings
 * window, a menu and the palette — each with its selected item drawn as in «Образец» of the group. A place that is off
 * shows its item at once with the plain soft underlay the theme gives it then (lg-notile-*). In «Монолит» the tab is
 * part of the sheet: no tabs in the sample, as there is no row for them.
 * The coloured edge is drawn only where the theme draws it now (0.9.4, «Где светится»): never on tabs, and not where it is off.
 */
export function placesSampleRow(h: RowHost): SettingDefinition {
	return placeFragments(h, "placesSample", false);
}

/**
 * «Где светится» (0.9.4, owner 16.12 08:48, 08:52): the places that glow — the file tree (with a line under the mouse),
 * the settings window, a menu (its item under the mouse), the palette and the graph legend; each shown only where its row is
 * (on a phone only the tree; in the bar no menu, palette or legend). A place off here keeps its tile without the edge.
 */
export function glowSampleRow(h: RowHost): SettingDefinition {
	return placeFragments(h, "glowSample", true);
}

/** A row of the settings table that is there now: this device, this theme, and its own condition. */
function rowHere(h: RowHost, id: string): boolean {
	const p = h.plugin;
	const d = settingById(id);
	if (!d || !settingLive(d, Platform, p.minor)) return false;
	return !d.showIf || d.showIf((x) => p.value(x), p.store.view(p.side), (x) => p.pluginEnabled(x));
}

/** The edge of a place is drawn: the theme draws it there now and it is not switched off in «Где светится». */
function glowsHere(h: RowHost, place: string, hover = false): boolean {
	const p = h.plugin;
	if (place === "tab") return false;
	if (p.value("hlKind") === "none") return false;
	const id = `glow-${place}`;
	if (settingById(id) && settingLive(settingById(id)!, Platform, p.minor)) {
		if (!rowHere(h, id) || p.value(id) === false) return false;
		if (hover && (!rowHere(h, "glow-hover") || p.value("glow-hover") === false)) return false;
		return true;
	}
	// An older theme (contract < 2.10): its edge is where it was in 0.9.3 — the tree and the settings window.
	return place === "tree" || (place === "settings" && Platform.isDesktop);
}

function placeFragments(h: RowHost, id: "placesSample" | "glowSample", glowPage: boolean): SettingDefinition {
	const p = h.plugin;
	return {
		id,
		name: t("places.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const bar = p.value("pickKind") === "bar";
			const mono = p.store.view(p.side).startsWith("v2");
			const box = s.settingEl.createDiv({ cls: ["lgs-sample", "lgs-pick-sample", "lgs-places-sample", ...(glowPage ? ["lgs-glow-sample"] : []), bar ? "lgs-bar" : "lgs-tile"], attr: { "aria-label": t("places.sample.name"), role: "img" } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const grid = box.createDiv({ cls: ["lgs-pl-grid", mono ? "lgs-pl-mono" : "lgs-pl-glass"] });
			const radius = `${String(p.value("tileRadius"))}px`;
			const item = (parent: HTMLElement, text: string) => parent.createDiv({ cls: "lgs-it", text });
			// `tile`: the place whose tile it is in «Где показывать» (the legend's is «Палитра и поиск»); `hover`: the item is under the mouse.
			const chosen = (parent: HTMLElement, place: string, text: string, tile = place, hover = false) => {
				const marks = hover ? ["lgs-hover"] : [];
				if (p.value(`place-${tile}`) === false) return parent.createDiv({ cls: ["lgs-it", "lgs-soft", ...marks], text });
				const edge = glowsHere(h, place, hover);
				const it = parent.createDiv({ cls: ["lgs-it", "lgs-sel", ...marks, ...(!bar ? ["lg-tile"] : []), ...(edge ? ["lg-hl-here"] : [])] });
				if (!hover) it.setAttr("aria-current", "true");
				it.createSpan({ cls: "lg-hl-line", text });
				return it;
			};
			const frag = (place: string, pop: boolean, label: TextKey) => {
				const f = grid.createDiv({ cls: ["lgs-pick-panel", "lgs-pl-frag", `lgs-pl-${place}`, ...(pop ? ["lgs-pl-pop"] : [])] });
				f.setCssProps({ "--lg-tile-radius": radius });
				f.createDiv({ cls: "lgs-pl-label", text: t(label) });
				return f;
			};
			const shown = (place: string) => !glowPage || rowHere(h, `glow-${place}`);
			if (shown("tree")) {
				const tree = frag("tree", false, glowPage ? "set.glow.tree.name" : "set.place.tree.name");
				item(tree, t("places.tree.a"));
				chosen(tree, "tree", t("places.tree.sel"));
				// Under the mouse: a computer only (its row is not on a phone).
				if (glowPage && rowHere(h, "glow-hover")) chosen(tree, "tree", t("places.tree.hover"), "tree", true);
				else item(tree, t("places.tree.b"));
			}
			if (!glowPage && !mono) {
				const tabs = frag("tab", false, "set.place.tab.name").createDiv({ cls: "lgs-pl-tabs" });
				chosen(tabs, "tab", t("places.tab.sel"));
				item(tabs, t("places.tab.b"));
			}
			if (shown("settings")) {
				const set = frag("settings", true, glowPage ? "set.glow.settings.name" : "set.place.settings.name");
				item(set, t("places.settings.a"));
				chosen(set, "settings", t("places.settings.sel"));
				item(set, t("places.settings.b"));
			}
			if (shown("menu")) {
				const menu = frag("menu", true, glowPage ? "set.glow.menu.name" : "set.place.menu.name");
				item(menu, t("places.menu.a"));
				// The menu glows only under the mouse: its edge needs «Под указателем мыши» too.
				chosen(menu, "menu", t("places.menu.sel"), "menu", true);
				item(menu, t("places.menu.b"));
			}
			if (shown("prompt")) {
				const pr = frag("prompt", true, glowPage ? "set.glow.prompt.name" : "set.place.prompt.name");
				pr.createDiv({ cls: "lgs-pl-query", text: t("places.prompt.q") });
				chosen(pr, "prompt", t("places.prompt.sel"));
				item(pr, t("places.prompt.b"));
			}
			if (glowPage && shown("legend")) {
				const lg = frag("legend", true, "set.glow.legend.name");
				item(lg, t("places.legend.a"));
				chosen(lg, "legend", t("places.legend.sel"), "prompt");
				item(lg, t("places.legend.b"));
			}
		},
	};
}

/**
 * «Разделители»: a bit of the file tree on a panel's glass, with the line under the buttons and the one between folders
 * and files. The lines are drawn from the theme's own numbers (--lg-sep-*), so every change is seen at once.
 */
export function sepSampleRow(h: RowHost): SettingDefinition {
	const p = h.plugin;
	return {
		id: "sepSample",
		name: t("sep.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const box = s.settingEl.createDiv({ cls: ["lgs-sample", "lgs-sep-sample"], attr: { "aria-label": t("sep.sample.name"), role: "img" } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const panel = box.createDiv({ cls: "lgs-pick-panel" });
			const on = p.value("divOn") === true;
			panel.createDiv({ cls: "lgs-it", text: "⟲  ＋  ⇅  ⊟" });
			if (on) panel.createDiv({ cls: "lgs-sep-line" });
			panel.createDiv({ cls: "lgs-it", text: t("pick.sample.folder") });
			panel.createDiv({ cls: "lgs-it", text: t("sep.sample.folder2") });
			if (on) panel.createDiv({ cls: "lgs-sep-line" });
			panel.createDiv({ cls: "lgs-it", text: t("pick.sample.other") });
		},
	};
}

// ── «Текст и цвет» (step 3, owner 13.12 06:04) ──────────────────────────────

/** The theme's ready accent colours, their names as the colour popup shows them (accent-picker PRESETS, same order). */
export interface AccentInfo {
	/** #rrggbb as it is on the screen now. */
	hex: string;
	/** The ready colour's name, or null for one's own colour. */
	preset: string | null;
}

/**
 * «Цвет акцента»: Obsidian's own setting, the same as in «Оформление». The round raised circle opens our colour popup
 * (part «Окно акцентного цвета» knows the class lgs-accent-dot); the name of the ready colour or the HEX stands beside it.
 * No ↺: the theme's blue is among the ready colours (owner 08.12 02:01). The row is redrawn when the popup closes
 * (it triggers css-change, the plugin redraws the tab).
 */
export function accentRow(h: RowHost, info: () => AccentInfo): SettingDefinition {
	return {
		id: "accent",
		name: t("set.accent.name"),
		desc: t("set.accent.desc"),
		render: (s) => {
			const a = info();
			h.hint(s, "set.accent.hint");
			s.settingEl.addClass("lgs-row");
			const box = s.controlEl.createDiv({ cls: "lgs-swatches" });
			const input = box.createEl("input", { cls: ["lgs-dot", "lgs-accent-dot"], type: "color", attr: { "aria-label": t("set.accent.name") } });
			input.value = a.hex.toLowerCase();
			// The colour popup sends «change» to our circle when it closes: the row shows the new name at once.
			input.addEventListener("change", () => h.update());
			box.createSpan({ cls: "lgs-accent-name", text: a.preset ?? t("set.accent.own", { hex: a.hex.toUpperCase() }) });
		},
	};
}

/**
 * «Образец»: a card of the panel's glass with a title, dimmed text, plain text with a link and code, and a button: the
 * theme's own colours (--lg-ink, --text-muted, the accent) and fonts, so every change is seen at once.
 */
export function textSampleRow(): SettingDefinition {
	return {
		id: "textSample",
		name: t("text.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const box = s.settingEl.createDiv({ cls: ["lgs-sample", "lgs-text-sample"], attr: { "aria-label": t("text.sample.name"), role: "img" } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const card = box.createDiv({ cls: "lgs-text-card" });
			card.createDiv({ cls: "lgs-text-title", text: t("text.sample.title") });
			card.createDiv({ cls: "lgs-text-muted", text: t("text.sample.muted") });
			const body = card.createDiv({ cls: "lgs-text-body" });
			body.appendText(`${t("text.sample.body")} `);
			body.createSpan({ cls: "lgs-text-link", text: t("text.sample.link") });
			body.appendText(", ");
			body.appendText(`${t("text.sample.code")} `);
			body.createEl("code", { text: "npm ci" });
			card.createDiv({ cls: "lgs-text-button", text: t("text.sample.button") });
		},
	};
}

/**
 * «Внутри заметки»: a callout, a code block, inline code and a table made of Obsidian's own markup inside
 * .markdown-rendered, so the theme draws them exactly as in a note, and every change here shows at once.
 */
export function noteSampleRow(): SettingDefinition {
	return {
		id: "noteSample",
		name: t("note.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const box = s.settingEl.createDiv({ cls: ["lgs-sample", "lgs-note-sample"], attr: { "aria-label": t("note.sample.name"), role: "img" } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const sheet = box.createDiv({ cls: ["lgs-note-sheet", "markdown-rendered"] });
			const co = sheet.createDiv({ cls: "callout", attr: { "data-callout": "info" } });
			const title = co.createDiv({ cls: "callout-title" });
			setIcon(title.createDiv({ cls: "callout-icon" }), "info");
			title.createDiv({ cls: "callout-title-inner", text: t("note.sample.callout") });
			co.createDiv({ cls: "callout-content" }).createEl("p", { text: t("note.sample.calloutText") });
			const row = sheet.createDiv({ cls: "lgs-note-pair" });
			const pre = row.createEl("pre");
			pre.createEl("code", { text: "npm ci\nnpm test" });
			const table = row.createEl("table");
			const head = table.createEl("thead").createEl("tr");
			head.createEl("th", { text: t("note.sample.what") });
			head.createEl("th", { text: t("note.sample.where") });
			const body = table.createEl("tbody");
			for (const [a, b] of [
				[t("note.sample.code"), t("note.sample.left")],
				[t("note.sample.table"), t("note.sample.here")],
			]) {
				const tr = body.createEl("tr");
				tr.createEl("td", { text: a });
				tr.createEl("td", { text: b });
			}
			const line = sheet.createEl("p", { cls: "lgs-note-line" });
			line.appendText(`${t("note.sample.inline")} `);
			line.createEl("code", { text: "lg-step6.css" });
		},
	};
}

/**
 * «Цвета» of «Кнопки окна и крестики»: round dots with the system palette and HEX, a caption under each. With the colour off
 * only «закрыть» is left (the buttons «Удалить» keep it); on a Mac only «закрыть» (the window buttons are the system's).
 */
export function winColorsRow(h: RowHost, defs: readonly ColorDef[]): SettingDefinition {
	const p = h.plugin;
	return {
		id: "winColors",
		name: t("set.winColors.name"),
		desc: t("set.winColors.desc"),
		render: (s) => {
			const shown = defs.filter((d) => !d.showIf || d.showIf((id) => p.value(id), p.store.view(p.side), (id) => p.pluginEnabled(id)));
			const only = shown.length === 1;
			s.setName(t(only ? "set.winClose.name" : "set.winColors.name"));
			const differs = shown.filter((d) => String(p.value(d.id)) !== String(p.advice(d.id)));
			setDesc(s, t(only ? "set.winClose.desc" : "set.winColors.desc"), differs.length ? shown.map((d) => String(p.advice(d.id)).toUpperCase()).join(" · ") : null);
			h.hint(s, "set.winColors.hint");
			s.settingEl.addClass("lgs-row");
			const box = s.controlEl.createDiv({ cls: "lgs-swatches" });
			for (const d of shown) {
				const cap = box.createDiv({ cls: "lgs-dot-cap" });
				const label = t(`${d.text}.dot` as TextKey);
				const input = cap.createEl("input", { cls: "lgs-dot", type: "color", attr: { "aria-label": label } });
				input.value = String(p.value(d.id));
				cap.createSpan({ text: label });
				input.addEventListener("input", () => p.setValue(d.id, input.value.toLowerCase()));
				input.addEventListener("change", () => {
					p.setValue(d.id, input.value.toLowerCase());
					h.update();
				});
			}
			backButton(s, "winColors", differs.length > 0, () => {
				for (const d of defs) p.resetValue(d.id);
				h.update();
			});
		},
	};
}

/**
 * «Образец» of «Кнопки окна и крестики»: a bit of the top line (tabs with their crosses, the window buttons) and two tags
 * of a note's properties. Point at them: they answer as the real ones, by the same body classes and colours of the theme.
 */
export function winSampleRow(mac: boolean): SettingDefinition {
	return {
		id: "winSample",
		name: t("win.sample.name"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-sample-row");
			s.infoEl.addClass("lgs-gone");
			s.controlEl.addClass("lgs-gone");
			s.settingEl.querySelector(":scope > .lgs-sample")?.remove();
			const box = s.settingEl.createDiv({ cls: ["lgs-sample", "lgs-win-sample"], attr: { "aria-label": t("win.sample.name") } });
			box.createDiv({ cls: "lgs-sample-bg" });
			const bar = box.createDiv({ cls: "lgs-win-bar" });
			for (const [i, name] of [t("win.sample.note"), t("win.sample.canvas")].entries()) {
				const tab = bar.createDiv({ cls: ["lgs-win-tab", i === 0 ? "is-active" : "is-idle"] });
				tab.createSpan({ text: name });
				setIcon(tab.createSpan({ cls: "lgs-win-x" }), "x");
			}
			const btns = bar.createDiv({ cls: "lgs-win-btns" });
			const kinds: [string, string][] = mac ? [["mod-close", "x"]] : [["mod-minimize", "minus"], ["mod-maximize", "square"], ["mod-close", "x"]];
			for (const [cls, icon] of kinds) setIcon(btns.createSpan({ cls: ["lgs-win-btn", cls] }), icon);
			const pills = box.createDiv({ cls: "lgs-win-pills" });
			for (const tag of ["#метка", "#проект"]) {
				const pill = pills.createDiv({ cls: "lgs-win-pill" });
				pill.createSpan({ text: tag });
				setIcon(pill.createSpan({ cls: "lgs-win-x" }), "x");
			}
			box.createDiv({ cls: "lgs-win-tip", text: t("win.sample.tip") });
		},
	};
}

/**
 * «Попробовать» of «Переключатели»: a real toggle of Obsidian, drawn and moved by the theme, that stores nothing.
 * Click it to feel the spring or the calm way.
 */
export function switchTryRow(h: RowHost): SettingDefinition {
	return {
		id: "swTry",
		name: t("switch.try.name"),
		desc: t("switch.try.desc"),
		searchable: false,
		render: (s) => {
			h.hint(s, "switch.try.hint");
			s.settingEl.addClass("lgs-row");
			new ToggleComponent(s.controlEl).setValue(true);
		},
	};
}

/**
 * «Попробовать» of «Вибрация»: a button, a red button and a slider that do nothing but answer the finger the way the
 * part «Вибрация» answers every such element of Obsidian.
 */
export function hapticsTryRow(): SettingDefinition {
	return {
		id: "hapTry",
		name: t("haptics.try.name"),
		desc: t("haptics.try.desc"),
		searchable: false,
		render: (s) => {
			s.settingEl.addClass("lgs-row", "lgs-hap-try");
			new SliderComponent(s.controlEl).setLimits(0, 10, 1).setValue(5);
			new ButtonComponent(s.controlEl).setButtonText(t("haptics.try.button"));
			new ButtonComponent(s.controlEl).setButtonText(t("haptics.try.danger")).setDestructive();
		},
	};
}
