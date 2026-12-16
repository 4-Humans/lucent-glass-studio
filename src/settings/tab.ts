/**
 * The settings screen («Общие», «Вид», the pages of the theme's parts — step 3 begins with «Стекло» — and «О плагине»),
 * built with Obsidian's declarative settings
 * (1.13+): every row is found by Obsidian's own settings search, and update() redraws without our bookkeeping.
 * Owner's rules for this screen (memory «lucent-glass-plugin-rules»): every row has a hover hint on a computer,
 * every setting shows our advice and a way back to it, plain words, nothing that does not apply here is shown.
 * Each part of the theme is its own page (Obsidian's own way to go deeper, found by the settings search); rare
 * settings of a part sit on its inner pages so the first screen of a part stays short (owner 10.12 21:30, «делай»).
 */
import { Notice, Platform, PluginSettingTab, setTooltip, type App, type Setting, type SettingDefinition, type SettingDefinitionItem, type SettingDefinitionPage } from "obsidian";
import { t, type TextKey } from "../i18n";
import { SETTINGS, KIND_OWN, settingById, type ColorDef, type Sub } from "../core/registry";
import { glowAtVisible, settingLive } from "../core/paint";
import { VIEWS, ADVICE_VIEW, viewById, type ViewId } from "../core/views";
import { PRESETS as SETS, layoutOf, presetAdvice, presetsOf } from "../core/presets";
import { saveToFile, loadFromFile } from "./io";
import { rewriteNotice } from "../core/store";
import { accentRow, showBack, fieldColorsRow, fieldReadRow, fieldSampleRow, glassSampleRow, pickSampleRow, placesSampleRow, glowSampleRow, rowFor, sepSampleRow, textSampleRow, noteSampleRow, winColorsRow, winSampleRow, switchTryRow, hapticsTryRow, type AccentInfo, type RowHost } from "./rows";
import { PRESETS, hsl2rgb, rgb2hex } from "../parts/accent-picker";
import { MARKS, PlaceMarks } from "./place-mark";
import type LucentGlassStudio from "../main";

/** The Lucent Glass theme is in Obsidian's theme catalog (then «Открыть тему в каталоге» is shown). Since 0.4.2. */
const THEME_IN_CATALOG = true;

export class LgsSettingTab extends PluginSettingTab {
	/** «Картинка места» (step 4): the sample marks the place of the row under the pointer; it goes after the flash time. */
	private marks = new PlaceMarks(() => (Number(this.plugin.value("flashT")) || 1.15) * 1000);

	constructor(app: App, private plugin: LucentGlassStudio) {
		super(app, plugin);
		this.icon = "gem";
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.withMarks(this.definitions());
	}

	/**
	 * Every row that changes one place of its page's sample is taken by the marks (place-mark.ts); every sample tells
	 * them it was drawn again, so a mark that is on goes onto the new sample.
	 */
	private withMarks(items: SettingDefinitionItem[]): SettingDefinitionItem[] {
		for (const item of items) {
			const it = item as { type?: string; id?: string; items?: SettingDefinitionItem[]; render?: (s: Setting) => void };
			if (it.items) this.withMarks(it.items);
			const render = it.render;
			const id = it.id;
			if (!render || !id) continue;
			if (MARKS[id]) {
				it.render = (s) => {
					render(s);
					this.marks.attach(s.settingEl, id);
				};
			} else if (/Sample(-|$)/.test(id)) {
				it.render = (s) => {
					render(s);
					this.marks.redrawn();
				};
			}
		}
		return items;
	}

	private definitions(): SettingDefinitionItem[] {
		this.containerEl.addClass("lgs-tab");
		const p = this.plugin;
		if (p.compat !== "ok") {
			const key = p.compat === "major" ? "tab.major" : "tab.noTheme";
			return [
				{ type: "group", cls: "lgs-state", items: [{ name: t(`${key}.name` as TextKey), desc: t(`${key}.desc` as TextKey) }] },
				this.about(),
			];
		}
		const side = p.side;
		return [
			{
				type: "group",
				cls: "lgs-top",
				items: [
					// Only when there is something to say about the settings file: the rows are left out, not hidden, so they can
					// never show by mistake.
					...this.fileRows(),
					{ id: "side", name: t(side === "dark" ? "tab.side.dark" : "tab.side.light"), searchable: false, render: (s) => s.settingEl.addClass("lgs-side") },
				],
			},
			{
				type: "group",
				id: "general",
				heading: t("group.general"),
				items: [
					...this.rows("general"),
					{
						id: "io-save",
						name: t("io.save.name"),
						// A file of a newer version: what is here is not all of it, so it is not saved (круг 2, Б2 п. 5).
						desc: p.store.canExport ? t("io.save.desc") : t("io.exportNewer"),
						render: (s) => {
							this.hint(s, "io.save.hint");
							s.addButton((b) => {
								b.setButtonText(t("io.save.button")).onClick(() => void saveToFile(this.app, p.store));
								if (!p.store.canExport) b.setDisabled(true);
							});
						},
					},
					{
						id: "io-load",
						name: t("io.load.name"),
						desc: t("io.load.desc"),
						render: (s) => {
							this.hint(s, "io.load.hint");
							s.addButton((b) =>
								b.setButtonText(t("io.load.button")).onClick(() =>
									loadFromFile(
										b.buttonEl.doc,
										p.store,
										() => {
											p.afterImport();
											this.update();
										},
										() => p.alive,
									),
								),
							);
						},
					},
				],
			},
			{
				type: "group",
				id: "view",
				heading: t("group.view"),
				items: [
					{
						id: "view",
						name: t("view.select.name"),
						desc: t("view.select.desc"),
						aliases: VIEWS.map((v) => t(v.nameKey)),
						render: (s) => {
							const current = p.store.view(side);
							const advice = ADVICE_VIEW[side];
							if (current !== advice) s.setDesc(this.descWithAdvice(t("view.select.desc"), t(viewById(advice)!.nameKey)));
							this.hint(s, "view.select.hint");
							s.addDropdown((d) => {
								for (const v of VIEWS) d.addOption(v.id, t(v.nameKey));
								d.setValue(current).onChange((id) => {
									p.chooseView(id as ViewId);
									this.update();
								});
							});
							this.adviceButton(s, `view:${side}`, current !== advice, () => {
								p.chooseView(advice);
								this.update();
							});
						},
					},
					this.presetRow(),
				],
			},
			{ type: "group", id: "parts", items: [this.fieldPage(), this.glassPage(), this.pickPage(), this.sepPage(), this.textPage(), this.notePage(), ...(Platform.isDesktop ? [this.winPage()] : []), this.switchPage(), ...(Platform.isMobile ? [this.hapticsPage()] : [])] },
			this.about(),
		];
	}

	/** «Готовый набор» (owner 13.12 16:19 and 17:25): the six sets of the layout that is on; «Своё» while none fits. */
	private presetRow(): SettingDefinition {
		const p = this.plugin;
		return {
			id: "preset",
			name: t("preset.name"),
			desc: t("preset.desc"),
			aliases: SETS.map((pr) => t(`preset.${pr.id}` as TextKey)),
			render: (s) => {
				const layout = layoutOf(p.store.view(p.side));
				const cur = p.currentPreset();
				const advice = presetAdvice(layout);
				const off = cur?.id !== advice.id;
				if (off) s.setDesc(this.descWithAdvice(t("preset.desc"), t(`preset.${advice.id}` as TextKey)));
				this.hint(s, "preset.hint");
				s.addDropdown((d) => {
					if (!cur) d.addOption("own", t("preset.own"));
					for (const pr of presetsOf(layout)) d.addOption(pr.id, t(`preset.${pr.id}` as TextKey));
					d.setValue(cur?.id ?? "own").onChange((id) => {
						if (id === "own") return;
						p.choosePreset(id);
						this.update();
					});
				});
				this.adviceButton(s, "preset", off, () => {
					p.choosePreset(advice.id);
					this.update();
				});
			},
		};
	}

	hide(): void {
		this.marks.stop();
		this.plugin.endLiveIfOn();
		// The line about a dropped load has been seen (круг 2, П5).
		this.plugin.store.importLost = false;
		void this.plugin.store.flush();
	}

	// ---- rows ----

	private get rowHost(): RowHost {
		return { plugin: this.plugin, update: () => this.update(), hint: (s, key) => this.hint(s, key) };
	}

	/** Rows of a group (and of one inner page): only those that exist on this device and in this theme version. */
	private rows(group: string, sub?: Sub): SettingDefinition[] {
		const p = this.plugin;
		return SETTINGS.filter((d) => d.group === group && !d.own && (sub === undefined || (d.sub ?? "main") === sub) && settingLive(d, Platform, p.minor)).map((d) =>
			rowFor(this.rowHost, d),
		);
	}

	private sideLine(): SettingDefinitionItem {
		const side = this.plugin.side;
		return {
			type: "group",
			cls: "lgs-top",
			items: [{ id: "side", name: t(side === "dark" ? "tab.side.dark" : "tab.side.light"), searchable: false, render: (s) => s.settingEl.addClass("lgs-side") }],
		};
	}

	/**
	 * «Фон» (owner 12.12 19:32, the sketch as it was): the sample on top, then the kind, its colours or its picture,
	 * dimming and blur. Rows the theme cannot draw yet (older contract) are left out.
	 */
	private fieldPage(): SettingDefinitionPage {
		const p = this.plugin;
		const live = (id: string) => {
			const d = settingById(id);
			return d && settingLive(d, Platform, p.minor) ? [rowFor(this.rowHost, d)] : [];
		};
		return {
			type: "page",
			id: "field",
			name: t("group.field"),
			desc: t("page.field.desc"),
			displayValue: () => t(`field.kind.${String(p.value("fieldKind"))}` as TextKey),
			items: [
				this.sideLine(),
				{
					type: "group",
					id: "field-main",
					items: [fieldSampleRow(), ...live("fieldKind"), fieldColorsRow(this.rowHost), ...live("fieldImage"), ...live("fieldImageSize"), ...live("fieldBlur"), ...live("fieldDim"), ...live("fieldVeil"), fieldReadRow(this.rowHost)],
				},
			],
		};
	}

	/**
	 * «Выделенный пункт» (owner 12.12 20:34, the sketch as it was): the sample, the kind and its main numbers, the highlight,
	 * then the rare ones on their own pages. Rows of the other kind are not shown.
	 */
	private pickPage(): SettingDefinitionPage {
		const p = this.plugin;
		const get = (id: string) => p.value(id);
		const sub = (id: Sub, key: "tile" | "well" | "travel" | "hlMore" | "bar" | "places" | "glowAt", visible?: () => boolean): SettingDefinitionPage => ({
			type: "page",
			id: `pick-${id}`,
			name: t(`page.pick.${key}`),
			desc: t(`page.pick.${key}.desc`),
			visible,
			// The sample on top of every page of the group (owner 13.12 17:59); «Где показывать» has its own: the five places (step 4);
			// «Где светится» too: the places that glow (0.9.4).
			items: [
				this.sideLine(),
				{
					type: "group",
					id: `pick-${id}-rows`,
					items: [id === "places" ? placesSampleRow(this.rowHost) : id === "glowAt" ? glowSampleRow(this.rowHost) : { ...pickSampleRow(this.rowHost), id: `pickSample-${id}` }, ...this.rows("pick", id)],
				},
			],
		});
		return {
			type: "page",
			id: "pick",
			name: t("group.pick"),
			desc: t("page.pick.desc"),
			displayValue: () => t(`opt.pickKind.${String(p.value("pickKind"))}` as TextKey),
			items: [
				this.sideLine(),
				{ type: "group", id: "pick-main", items: [pickSampleRow(this.rowHost), ...this.rows("pick", "main")] },
				{ type: "group", id: "pick-hl", heading: t("page.pick.hl"), items: this.rows("pick", "hl") },
				{
					type: "group",
					id: "pick-more",
					heading: t("page.pick.deeper"),
					items: [
						// One page for the tile and the pressed-in item: the same rows, the name follows the kind.
						sub("tile", get("pickKind") === "well" ? "well" : "tile", () => get("pickKind") === "tile" || get("pickKind") === "well"),
						sub("bar", "bar", () => get("pickKind") === "bar"),
						sub("travel", "travel"),
						sub("hlMore", "hlMore", () => get("hlKind") !== "none"),
						sub("glowAt", "glowAt", () => glowAtVisible(get, Platform, p.minor)),
						sub("places", "places", () => settingLive(settingById("place-tree")!, Platform, p.minor)),
					],
				},
			],
		};
	}

	/**
	 * «Разделители» (owner 12.12 23:32, the sketch as it was): the sample, the switch and the line's numbers and colour,
	 * the lines in a note (their own setting, on even with the dividers off), the shadow under the line one page deeper.
	 */
	private sepPage(): SettingDefinitionPage {
		const p = this.plugin;
		return {
			type: "page",
			id: "sep",
			name: t("group.sep"),
			desc: t("page.sep.desc"),
			displayValue: () => (p.value("divOn") === true ? t(`sep.state.${String(p.value("sepColor"))}` as TextKey) : t("sep.state.off")),
			items: [
				this.sideLine(),
				{ type: "group", id: "sep-main", items: [sepSampleRow(this.rowHost), ...this.rows("sep", "main"), ...this.sepHighlightColors()] },
				{ type: "group", id: "sep-lines", heading: t("page.sep.lines"), items: this.rows("sep", "lines") },
				{
					type: "group",
					id: "sep-deeper",
					heading: t("page.pick.deeper"),
					items: [
						{
							type: "page",
							id: "sep-more",
							name: t("page.sep.more"),
							desc: t("page.sep.more.desc"),
							visible: () => p.value("divOn") === true,
							items: [this.sideLine(), { type: "group", id: "sep-more-rows", items: [{ ...sepSampleRow(this.rowHost), id: "sepSample-more" }, ...this.rows("sep", "sepMore")] }],
						},
					],
				},
			],
		};
	}

	/**
	 * The highlight colours, here too while the line takes them (owner 13.12 00:08): with «Без бликов» their row on
	 * «Выделенный пункт» is hidden, and the line's colours could not be changed. The same setting, a row of its own id.
	 */
	private sepHighlightColors(): SettingDefinition[] {
		const p = this.plugin;
		const def = settingById("hlColors");
		if (!def || !settingLive(def, Platform, p.minor)) return [];
		return [{ ...rowFor(this.rowHost, def), id: "sep-hlColors", visible: () => p.value("divOn") === true && p.value("sepColor") === "hl" }];
	}

	/**
	 * «Текст и цвет» (owner 13.12 06:04, the sketch with the colour of letters taken out): the sample, the accent colour,
	 * the font and the code font; dimmed text and the steepness of the white-to-black change one page deeper.
	 */
	private textPage(): SettingDefinitionPage {
		const p = this.plugin;
		return {
			type: "page",
			id: "text",
			name: t("group.text"),
			desc: t("page.text.desc"),
			displayValue: () => `${this.accentInfo().preset ?? this.accentInfo().hex.toUpperCase()} · ${t(`opt.font.${String(p.value("font"))}` as TextKey)}`,
			items: [
				this.sideLine(),
				{ type: "group", id: "text-main", items: [textSampleRow(), accentRow(this.rowHost, () => this.accentInfo()), ...this.rows("text", "main")] },
				{
					type: "group",
					id: "text-deeper",
					heading: t("page.pick.deeper"),
					items: [
						{
							type: "page",
							id: "text-more",
							name: t("page.text.more"),
							desc: t("page.text.more.desc"),
							items: [this.sideLine(), { type: "group", id: "text-more-rows", items: [{ ...textSampleRow(), id: "textSample-more" }, ...this.rows("text", "textMore")] }],
						},
					],
				},
			],
		};
	}

	/**
	 * «Внутри заметки» (owner 13.12 07:26 «вноси все это», the sketch as it was): the sample made of Obsidian's own
	 * callout, code and table (the theme draws it like a note), the look, each place on its own, numbers one page deeper.
	 */
	private notePage(): SettingDefinitionPage {
		const p = this.plugin;
		return {
			type: "page",
			id: "note",
			name: t("group.note"),
			desc: t("page.note.desc"),
			displayValue: () => t(`opt.noteLook.${String(p.value("noteLook"))}` as TextKey),
			items: [
				this.sideLine(),
				{ type: "group", id: "note-main", items: [noteSampleRow(), ...this.rows("note", "main")] },
				{
					type: "group",
					id: "note-deeper",
					heading: t("page.pick.deeper"),
					visible: () => p.value("noteLook") === "glass",
					items: [
						{
							type: "page",
							id: "note-more",
							name: t("page.note.more"),
							desc: t("page.note.more.desc"),
							visible: () => p.value("noteLook") === "glass",
							items: [this.sideLine(), { type: "group", id: "note-more-rows", items: [{ ...noteSampleRow(), id: "noteSample-more" }, ...this.rows("note", "noteMore")] }],
						},
					],
				},
			],
		};
	}

	/**
	 * «Кнопки окна и крестики» (owner 13.12 08:13, the sketch as it was): the sample, the colour switch, the three colours,
	 * the motion and the cross of a property's value. Computer only.
	 */
	private winPage(): SettingDefinitionPage {
		const p = this.plugin;
		const live = (id: string) => {
			const d = settingById(id);
			return d && settingLive(d, Platform, p.minor) ? [d] : [];
		};
		const row = (id: string) => live(id).map((d) => rowFor(this.rowHost, d));
		const colors = ["winClose", "winMin", "winMax"].flatMap(live).filter((d): d is ColorDef => d.kind === "color");
		return {
			type: "page",
			id: "win",
			name: t("group.win"),
			desc: t("page.win.desc"),
			displayValue: () => `${t(p.value("winColor") === true ? "win.state.color" : "win.state.plain")} · ${t(p.value("winMotion") === true ? "win.state.motion" : "win.state.still")}`,
			items: [
				this.sideLine(),
				{
					type: "group",
					id: "win-main",
					items: [winSampleRow(Platform.isMacOS), ...row("winColor"), ...(colors.length ? [winColorsRow(this.rowHost, colors)] : []), ...row("winMotion"), ...row("pillColor")],
				},
			],
		};
	}

	/** «Переключатели» (owner 13.12 08:28 «доделаем все»): the motion of toggles, and a toggle to try it on. */
	private switchPage(): SettingDefinitionPage {
		const p = this.plugin;
		return {
			type: "page",
			id: "switch",
			name: t("group.switch"),
			desc: t("page.switch.desc"),
			displayValue: () => t(`opt.swMotion.${String(p.value("swMotion"))}` as TextKey),
			items: [{ type: "group", id: "switch-main", items: [...this.rows("switch"), switchTryRow(this.rowHost)] }],
		};
	}

	/** «Вибрация» (Настройки.md, раздел 12): phone and tablet only; the switches, then three things to try with a finger. */
	private hapticsPage(): SettingDefinitionPage {
		const p = this.plugin;
		return {
			type: "page",
			id: "haptics",
			name: t("group.haptics"),
			desc: t("page.haptics.desc"),
			displayValue: () => (p.value("hapOn") === true ? t(`opt.hapStrength.${String(p.value("hapStrength"))}` as TextKey) : t("haptics.state.off")),
			items: [{ type: "group", id: "haptics-main", items: [...this.rows("haptics"), { ...hapticsTryRow(), visible: () => p.value("hapOn") === true }] }],
		};
	}

	/**
	 * The accent as it is now: one's own colour (Obsidian's setting) or the theme's ready one, kept by the plugin.
	 */
	private accentInfo(): AccentInfo {
		const body = activeDocument.body;
		const cs = getComputedStyle(body);
		const n = (v: string) => parseFloat(cs.getPropertyValue(v));
		const hex = rgb2hex(hsl2rgb(n("--accent-h"), n("--accent-s"), n("--accent-l")));
		const vault = this.app.vault as unknown as { getConfig?: (k: string) => unknown };
		const cfg = typeof vault.getConfig === "function" ? vault.getConfig("accentColor") : undefined;
		const own = typeof cfg === "string" ? cfg : "";
		if (own) return { hex: own, preset: null };
		// The ready colour the plugin keeps (setting «accent»; "obsidian" is Obsidian's violet, the popup's preset without a class).
		const kept = String(this.plugin.value("accent"));
		const preset = PRESETS.find((pr) => (pr[1] || "obsidian") === kept);
		return { hex, preset: preset ? preset[0] : null };
	}

	/** «Стекло»: main rows first; the rare ones, light, menus and windows on their own pages. */
	private glassPage(): SettingDefinitionPage {
		const p = this.plugin;
		const sub = (id: Sub, key: "more" | "light" | "pop", visible?: () => boolean): SettingDefinitionPage => ({
			type: "page",
			id: `glass-${id}`,
			name: t(`page.glass.${key}`),
			desc: t(`page.glass.${key}.desc`),
			visible,
			items: [this.sideLine(), { type: "group", id: `glass-${id}-rows`, items: [{ ...glassSampleRow(), id: `glassSample-${id}` }, ...this.rows("glass", id)] }],
		});
		return {
			type: "page",
			id: "glass",
			name: t("group.glass"),
			desc: t("page.glass.desc"),
			displayValue: () =>
				KIND_OWN.some((id) => p.store.stored(id, p.side) !== undefined) ? t("glass.kind.own") : t(`glass.kind.${String(p.value("glassKind"))}` as TextKey),
			items: [
				this.sideLine(),
				{ type: "group", id: "glass-main", items: [glassSampleRow(), ...this.rows("glass", "main")] },
				{
					type: "group",
					id: "glass-more",
					heading: t("page.glass.deeper"),
					items: [
						sub("more", "more"),
						sub("light", "light"),
						// In «Монолит» menus and windows are made of the note's sheet: these numbers do nothing there (Настройки.md).
						sub("pop", "pop", () => !p.store.view(p.side).startsWith("v2")),
					],
				},
			],
		};
	}

	/** Description with our advice under it, on its own line. */
	private descWithAdvice(text: string, advice: string): DocumentFragment {
		return createFragment((frag) => {
			frag.createSpan({ text });
			frag.createDiv({ cls: "lgs-advice", text: t("tab.advice", { value: advice }) });
		});
	}

	/** «Вернуть совет»: a round arrow, there only while the value is not our advice (showBack). */
	private adviceButton(s: Setting, key: string, show: boolean, onClick: () => void): HTMLElement {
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

	/** Hover hint for the row's name and description: computer only, and only when the person said yes (В2). */
	/**
	 * The lines about the settings file (plan v4, 2.8): checked, damaged with the name of its copy and the button that writes
	 * the settings again, damaged without a copy, newer, not readable; a load that was dropped; changes not saved yet. They
	 * change with every change of the file's state (Store.onStatus).
	 */
	private fileRows(): SettingDefinition[] {
		const store = this.plugin.store;
		const warn = (id: string, name: string): SettingDefinition => ({
			id,
			name,
			searchable: false,
			render: (s: Setting) => {
				s.settingEl.addClass("lgs-warn");
			},
		});
		const out: SettingDefinition[] = [];
		const status = store.status;
		if (status === "checking") out.push(warn("status", t("tab.checking")));
		else if (status === "broken") {
			out.push(warn("status", store.copyName !== null ? t("tab.broken", { name: store.copyName }) : t("tab.brokenNoCopy")));
			if (store.canRewrite) {
				out.push({
					id: "rewrite",
					name: t("tab.rewrite.name"),
					desc: t("tab.rewrite.desc"),
					searchable: false,
					render: (s: Setting) => {
						s.addButton((btn) =>
							btn
								.setButtonText(t("tab.rewrite.button"))
								.setDestructive()
								.onClick(() => void this.rewrite()),
						);
					},
				});
			}
		} else if (status === "newer") out.push(warn("status", t("tab.newer")));
		else if (status === "unreadable") out.push(warn("status", t("tab.unreadable")));
		if (store.importLost) out.push(warn("import-lost", t("tab.importLost")));
		// Changes not saved (круг 2, П5): over a damaged file, while the file cannot be written, after a failed write.
		const line = store.unsavedLine;
		if (line === "broken") out.push(warn("unsaved", t("tab.unsavedBroken")));
		else if (line === "unsaved") out.push(warn("unsaved", t("tab.unsaved")));
		else if (line === "writeFailed") out.push(warn("unsaved", t("tab.writeFailed")));
		return out;
	}

	/** «Записать настройки заново»: only over the damaged file whose copy was made (plan v4, 2.5). */
	private async rewrite(): Promise<void> {
		const r = await this.plugin.store.rewriteBroken();
		if (!this.plugin.alive) return;
		const say = rewriteNotice(r);
		if (say) new Notice(t(say));
		this.update();
	}

	private hint(s: Setting, key: TextKey): void {
		if (!Platform.isDesktop || !this.plugin.hintsOn) return;
		setTooltip(s.infoEl, t(key), { placement: "top", classes: ["lgs-hint"] });
	}

	private about(): SettingDefinitionItem {
		return {
			type: "group",
			id: "about",
			heading: t("group.about"),
			items: [
				{
					id: "made",
					name: t("about.made.name"),
					desc: `${t("about.made.desc")} ${t("about.version", { version: this.plugin.manifest.version })}`,
					render: (s) => {
						this.hint(s, "about.made.hint");
						s.addButton((b) => b.setButtonText(t("about.site")).onClick(() => window.open("https://4humans.io")));
					},
				},
				// Shown once the theme is in Obsidian's catalog: a button to a page that is not there is not shown (owner's rule).
				...(THEME_IN_CATALOG
					? [
							{
								id: "catalog",
								name: t("about.catalog"),
								desc: t("about.catalog.desc"),
								render: (s: Setting) => {
									this.hint(s, "about.catalog.hint");
									s.addButton((b) => b.setButtonText(t("about.catalog.button")).onClick(() => this.plugin.openThemePage()));
								},
							},
						]
					: []),
			],
		};
	}
}
