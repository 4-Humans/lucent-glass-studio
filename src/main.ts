/**
 * Lucent Glass Studio: the settings of the Lucent Glass theme.
 * How it is built: «Плагин\Устройство плагина.md», section 9. Step 1 is the frame: storage, the one settings table,
 * the one writer, the theme watcher and session, windows, shared hooks, «Общие» and «Вид».
 */
import { Notice, Platform, Plugin, TFile, normalizePath } from "obsidian";
import { initTexts, t } from "./i18n";
import { Store, type StoreHost } from "./core/store";
import { makeStoreHost } from "./core/store-host";
import { SETTINGS, KIND_BOUND, settingById, cssValue, type AdviceContext, type Value } from "./core/registry";
import { computePaint, effectiveValue, shownValue, FIELD_FX_CLASS, pluginOnIn } from "./core/paint";
import { FIELD_COLORS, FIELD_COLOR_IDS, type FieldKind } from "./core/field";
import { compat, readMarker, sameMarker, NO_THEME, type Compat, type Marker } from "./core/contract";
import { ThemeSession } from "./core/session";
import { ModeKeeper, currentSide, mainDoc } from "./core/mode";
import { VIEWS, viewById, type Side, type ViewId } from "./core/views";
import { PRESET_IDS, matchPreset, presetById, type PresetDef } from "./core/presets";
import { LgsSettingTab } from "./settings/tab";
import { FirstRunModal } from "./settings/first-run";
import { dropFileInputs } from "./settings/io";

interface InternalSetting {
	open?: () => void;
	openTabById?: (id: string) => unknown;
}

/** Obsidian's own accent colour as it was before a ready set cleared it (this device, this vault). */
const ACCENT_BEFORE = "lucent-glass-studio-accent-before";

/** Obsidian's own accent colour setting (not in the typings). */
interface AccentApp {
	vault: { getConfig(k: string): unknown; setConfig(k: string, v: unknown): void };
	updateAccentColor?: () => void;
}

export default class LucentGlassStudio extends Plugin {
	store!: Store;
	session: ThemeSession | null = null;
	marker: Marker = NO_THEME;
	compat: Compat = "none";
	private tab!: LgsSettingTab;
	private writeErrorShown = false;
	private firstRunOpen = false;
	/** onunload ran. */
	private gone = false;
	/** A picture being read for «Фон», one count per side: a later choice wins over an earlier one still being read. */
	private imageTurn: Record<Side, number> = { dark: 0, light: 0 };
	private mode!: ModeKeeper;
	/** The theme's own numbers for the look that is on now (our advice), read once per change of look. */
	private themeCache: Record<string, string> | null = null;

	async onload(): Promise<void> {
		initTexts();
		this.store = new Store(this.storeHost());
		// A change of data.json that came during our own write: read once the write is done (Store.loadExternal).
		this.store.onMissed = () => void this.onExternalSettingsChange();
		// Our write found a newer data.json and took it in: repaint (Codex 0.4.0, п. 2).
		this.store.onTaken = () => this.afterExternal();
		// The file stopped or started being readable while the plugin runs: the line in the settings comes or goes.
		this.store.onStatus = () => {
			if (!this.gone) this.refreshTab();
		};
		this.store.onWriteError = (e) => {
			console.error("Lucent Glass Studio: write", e);
			if (this.writeErrorShown) return;
			this.writeErrorShown = true;
			new Notice(t("err.write"));
		};
		await this.store.load();
		// Turned off while the file was read (Codex and DeepSeek 15.12, п. 7): nothing more is set up.
		if (this.gone) return;

		this.mode = new ModeKeeper(this.app, (side) => new Notice(t("view.modeFailed", { mode: t(side === "dark" ? "mode.dark" : "mode.light") })));
		this.register(() => this.mode.stop());
		this.tab = new LgsSettingTab(this.app, this);
		this.addSettingTab(this.tab);
		this.addCommands();

		this.app.workspace.onLayoutReady(() => {
			// Obsidian keeps this call after the plugin is turned off: it does nothing then.
			if (this.gone) return;
			this.check();
			// The theme's stylesheet may land a frame later than layout-ready.
			const f = window.requestAnimationFrame(() => {
				if (!this.gone) this.check();
			});
			this.register(() => window.cancelAnimationFrame(f));
		});
		this.registerEvent(
			this.app.workspace.on("css-change", () => {
				this.themeCache = null;
				this.check();
			}),
		);
	}

	onunload(): void {
		this.gone = true;
		dropFileInputs();
		// The store exists once onload got past its first line; a change not written yet goes to the file now.
		if (!this.store) return;
		void this.store.flush();
		this.store.stop();
		// Nothing repaints and nothing is said after the plugin is gone (Codex 0.4.0, п. 8; DeepSeek 15.12, п. 5).
		this.store.onMissed = null;
		this.store.onTaken = null;
		this.store.onStatus = null;
		this.store.onWriteError = (e) => console.error("Lucent Glass Studio: write", e);
		this.giveAccentBack();
		// The session is a child Component: Obsidian unloads it with the plugin and it takes everything away.
	}

	/** data.json changed on disk (Sync, Git, iCloud): read it again and repaint (9.3 п. 1). */
	async onExternalSettingsChange(): Promise<void> {
		if (this.gone || !(await this.store.loadExternal()) || this.gone) return;
		this.afterExternal();
	}

	private afterExternal(): void {
		if (this.gone) return;
		this.session?.repaintNow();
		this.themeCache = null;
		this.refreshTab();
	}

	// ---- theme watcher (9.3 п. 4) ----

	private check(): void {
		const m = readMarker(mainDoc().body);
		if (sameMarker(m, this.marker) && (this.session !== null) === (compat(m) === "ok")) return;
		this.marker = m;
		this.compat = compat(m);
		if (this.session) {
			this.removeChild(this.session);
			this.session = null;
		}
		if (this.compat === "ok") {
			this.session = new ThemeSession(
				{
					app: this.app,
					paintFor: (side) => this.paintFor(side),
					onSideChange: () => {
						this.themeCache = null;
						this.refreshTab();
					},
					value: (id) => this.value(id),
					setAccentPreset: (p) => {
						if (settingById("accent")?.kind !== "choice" || this.value("accent") === p) return;
						this.storeOrForget("accent", p);
						this.session?.repaint();
					},
				},
				m.minor,
			);
			this.addChild(this.session);
			this.themeCache = null;
			this.maybeFirstRun();
		}
		this.refreshTab();
	}

	/** The plugin is on (not yet turned off): for work that ends after an await. */
	get alive(): boolean {
		return !this.gone;
	}

	get minor(): number {
		return this.marker.minor;
	}

	get side(): Side {
		return this.session?.currentSide ?? currentSide();
	}

	private paintFor(side: Side) {
		return computePaint({
			side,
			view: (s) => this.store.view(s),
			value: (id, s) => this.value(id, s),
			stored: (id, s) => this.store.stored(id, s),
			platform: Platform,
			minor: this.minor,
			resource: (path) => this.resource(path),
		});
	}

	/** A vault file as a URL for the background; null when the file is not there any more. */
	resource(path: string): string | null {
		const f = this.app.vault.getAbstractFileByPath(path);
		return f instanceof TFile ? this.app.vault.getResourcePath(f) : null;
	}

	// ---- values ----

	value(id: string, side: Side = this.side): Value {
		const def = settingById(id);
		if (!def) return false;
		const stored = this.store.stored(id, side);
		// Hints only after the person said yes (В2): until the first-run answer they are off.
		if (id === "showHints" && stored === undefined && !this.store.local.firstRunDone) return false;
		return effectiveValue(def, stored, this.adviceCtx(side));
	}

	/** Our advice for a setting on the side being edited (or on the side given). */
	advice(id: string, side: Side = this.side): Value {
		const def = settingById(id);
		if (!def) return false;
		return effectiveValue(def, undefined, this.adviceCtx(side));
	}

	/** What a row shows (a private setting that goes after a general one shows the sum). */
	shown(id: string): Value {
		const def = settingById(id);
		if (!def) return false;
		return shownValue(def, (k) => this.value(k), settingById);
	}

	private adviceCtx(side: Side): AdviceContext {
		return {
			side,
			view: this.store.view(side),
			get: (k) => this.value(k, side),
			// The theme is read for the side that is on; the other side is never shown on the screen.
			theme: (name) => (side === this.side ? this.themeValues()[name] : undefined),
			apple: Platform.isMacOS || Platform.isIosApp,
		};
	}

	private themeValues(): Record<string, string> {
		if (this.themeCache) return this.themeCache;
		if (!this.session) return {};
		const names = SETTINGS.flatMap((d) => ((d.kind === "slider" || d.kind === "color") && d.cssVar && d.advice === "theme" ? [d.cssVar] : []));
		// «Фон»: the theme's own background of the look gives our colours for its kind (registry, fieldColor).
		names.push("--lg-field", "--lg-field-avg");
		this.themeCache = this.session.readTheme(names);
		return this.themeCache;
	}

	get hintsOn(): boolean {
		return Platform.isDesktop && this.value("showHints") === true;
	}

	setValue(id: string, v: Value): void {
		const def = settingById(id);
		if (def?.kind === "slider" && def.follows) {
			// The row gives the sum; what is kept is the distance from the general setting.
			const base = Number(this.shown(def.follows));
			v = Number((Number(v) - base).toFixed(6));
		}
		// The person chose another kind of background: a picture still being read for this side is dropped (Codex 15.12 повторно, п. 12).
		if (id === "fieldKind") this.imageTurn[this.side]++;
		// A slider let go on a new value: its preview became the value (DeepSeek 0.9.1 повторно, п. 11). Another setting's
		// value leaves a preview of this one on (Codex 0.9.2, круг 8, п. 37).
		if (this.liveId === id) {
			this.previewOn = false;
			this.liveId = null;
			this.liveOwner = null;
		}
		this.storeOrForget(id, v);
		// The bar has only «без бликов» and «вспышка»: a highlight it cannot have goes back to ours.
		if (id === "pickKind" && v === "bar" && ["run", "glow"].includes(String(this.value("hlKind")))) this.store.reset("hlKind", this.side);
		if (id === "glass") this.followNote();
		if (id === "glassNote" && this.value("keepNoteGap") === true) this.storeOrForget("keepNoteGap", false);
		if (id === "keepNoteGap" && v === true) this.followNote();
		// The general switch of colour puts the cross of a property's value the same way; after it that one can be set apart (раздел 9).
		if (id === "winColor") this.storeOrForget("pillColor", v === true);
		this.session?.repaint();
	}

	resetValue(id: string): void {
		if (id === "fieldKind") this.imageTurn[this.side]++;
		this.store.reset(id, this.side);
		if (id === "glass") this.followNote();
		if (id === "winColor") this.store.reset("pillColor", this.side);
		this.session?.repaint();
	}

	/** Our number is kept as «not changed» (Р1): the theme's own value then follows the look. */
	private storeOrForget(id: string, v: Value, side: Side = this.side): void {
		// Only for the theme's numbers (group «Стекло» and on): there a kept copy of our number would stop following the look.
		const def = settingById(id);
		if (def && def.group !== "general" && v === this.advice(id, side)) this.store.reset(id, side);
		else this.store.set(id, side, v);
	}

	/** «Держать разницу»: the note stays as far above the panels as in the theme's numbers for this glass. */
	followNote(): void {
		if (this.value("keepNoteGap") !== true) return;
		const want = Math.min(100, Math.max(0, Number(this.value("glass")) + this.noteGap()));
		this.storeOrForget("glassNote", want);
	}

	/** The theme's distance between the note and the panels for the glass that is on. */
	noteGap(): number {
		return Number(this.advice("glassNote")) - Number(this.advice("glass"));
	}

	/** While a slider moves: the variable straight on <body>, nothing stored (the store writes on release). */
	setLive(id: string, shownNumber: number, owner: object | null = null): void {
		const def = settingById(id);
		if (!def || def.kind !== "slider" || !def.cssVar || !this.session) return;
		this.previewOn = true;
		this.liveId = id;
		this.liveOwner = owner;
		let v = shownNumber;
		if (def.follows) v = Number((shownNumber - Number(this.shown(def.follows))).toFixed(6));
		this.session.setLive(def.cssVar, cssValue(def, v), id === "fieldDim" || id === "fieldBlur" ? FIELD_FX_CLASS : undefined);
		if (id === "glass" && this.value("keepNoteGap") === true) {
			const note = settingById("glassNote");
			if (note?.kind === "slider" && note.cssVar) this.session.setLive(note.cssVar, cssValue(note, Math.min(100, shownNumber + this.noteGap())));
		}
	}

	/** A slider let go without a change (Esc, moved back to where it was): the preview goes, the settings as they are come
	 *  back (Codex 15.12 повторно, п. 11). */
	endLive(): void {
		this.previewOn = false;
		this.liveId = null;
		this.liveOwner = null;
		this.session?.repaintNow();
	}

	/** A slider's preview is on <body> and was neither kept nor dropped (the settings closed meanwhile). */
	private previewOn = false;
	/** Whose preview it is: a row ends only its own (0.9.2). */
	private liveId: string | null = null;
	/** The row as drawn that began it: a row drawn anew for the same setting is another one (Codex 0.9.2, круг 8, п. 36). */
	private liveOwner: object | null = null;

	/** A row ends its own preview, never another row's that began meanwhile (0.9.2, Codex круг 7, план 11б). */
	endLiveOf(owner: object): void {
		if (this.previewOn && this.liveOwner === owner) this.endLive();
	}

	/** The settings close: a preview still on goes (DeepSeek 0.9.1, п. 8). */
	endLiveIfOn(): void {
		if (this.previewOn) this.endLive();
	}

	/** A kind of glass: its class goes on and its numbers come back to the theme's own (Настройки.md, раздел 2). */
	chooseGlass(kind: string): void {
		this.storeOrForget("glassKind", kind);
		for (const id of KIND_BOUND) this.store.reset(id, this.side);
		this.session?.repaintNow();
		this.themeCache = null;
	}

	// ---- «Фон» ----

	/** The colours of the background kind that is chosen, as the rows show them. */
	fieldColors(): string[] {
		const kind = String(this.value("fieldKind")) as FieldKind;
		return FIELD_COLOR_IDS.slice(0, FIELD_COLORS[kind] ?? 0).map((id) => String(this.value(id)));
	}

	fieldColorsOwn(): boolean {
		return FIELD_COLOR_IDS.some((id) => this.store.stored(id, this.side) !== undefined);
	}

	/** A kind of background: its own colours come with it (ours for that kind); the picture is kept for later. */
	chooseField(kind: string): void {
		// A picture still being read for this side is dropped (Codex 0.9.1, п. 8).
		this.imageTurn[this.side]++;
		this.storeOrForget("fieldKind", kind);
		this.resetFieldColors();
	}

	/**
	 * One colour of the background: every colour of the kind is kept, so the background stays the same on the other
	 * side and after the theme changes its numbers. All back at ours = nothing kept (Р1).
	 */
	setFieldColor(i: number, hex: string): void {
		const ids = FIELD_COLOR_IDS.slice(0, FIELD_COLORS[String(this.value("fieldKind")) as FieldKind] ?? 0);
		const want = ids.map((id, k) => (k === i ? hex : String(this.value(id))));
		if (want.every((c, k) => c === String(this.advice(ids[k])))) {
			this.resetFieldColors();
			return;
		}
		ids.forEach((id, k) => this.store.set(id, this.side, want[k]));
		this.session?.repaint();
	}

	resetFieldColors(): void {
		for (const id of FIELD_COLOR_IDS) this.store.reset(id, this.side);
		this.session?.repaint();
	}

	/** A picture from the vault: its mean colour is measured once, here, and kept with it. */
	async setFieldImage(file: TFile): Promise<boolean> {
		// The side the person chose the picture for: Obsidian may switch light/dark while the picture is read (Codex 14.12,
		// п. 18); everything of this choice goes to that side (Codex and DeepSeek 15.12, п. 6).
		const side = this.side;
		const turn = ++this.imageTurn[side];
		// The background of this side as it was when the picture was chosen: a change of it meanwhile by any road (another
		// kind, advice back, a loaded file, Sync) drops the picture too (Codex 0.9.1, п. 8).
		const was = JSON.stringify(["fieldKind", "fieldImage"].map((id) => this.store.stored(id, side)));
		const avg = await this.measureImage(file);
		// Turned off meanwhile, or another picture was chosen for this side after this one: this one is dropped.
		if (this.gone || turn !== this.imageTurn[side]) return false;
		if (JSON.stringify(["fieldKind", "fieldImage"].map((id) => this.store.stored(id, side))) !== was) return false;
		this.store.set("fieldImage", side, file.path);
		if (avg) this.store.set("fieldImageAvg", side, avg);
		else this.store.reset("fieldImageAvg", side);
		this.storeOrForget("fieldKind", "image", side);
		this.session?.repaint();
		return true;
	}

	/** Mean colour of a picture. */
	private async measureImage(file: TFile): Promise<string | null> {
		return (await this.readImage(file))?.avg ?? null;
	}

	/**
	 * Step 5: the small grid of the person's picture for the line about readability (rows.ts). Only read, never changed or
	 * kept on disk (owner 14.12 03:11: the plugin does not shrink or blur the person's picture); kept in memory by path,
	 * date and size of the file.
	 */
	async imageCells(path: string): Promise<{ avg: string; cells: string[] } | null> {
		const f = this.app.vault.getAbstractFileByPath(path);
		if (!(f instanceof TFile)) return null;
		const key = `${f.path}|${f.stat.mtime}|${f.stat.size}`;
		const kept = this.cellsCache.get(key);
		if (kept) return kept;
		const got = await this.readImage(f);
		if (got) {
			this.cellsCache.clear();
			this.cellsCache.set(key, got);
		}
		return got;
	}

	private cellsCache = new Map<string, { avg: string; cells: string[] }>();

	/** Read from the file itself (a picture drawn from its app:// address would taint the canvas): mean colour and a 32 × 32 grid. */
	private async readImage(file: TFile): Promise<{ avg: string; cells: string[] } | null> {
		const N = 32;
		const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
		try {
			const data = await this.app.vault.readBinary(file);
			const type = file.extension === "svg" ? "image/svg+xml" : `image/${file.extension === "jpg" ? "jpeg" : file.extension}`;
			const url = URL.createObjectURL(new Blob([data], { type }));
			try {
				const img = createEl("img");
				img.src = url;
				await img.decode();
				const canvas = createEl("canvas");
				canvas.width = N;
				canvas.height = N;
				const g = canvas.getContext("2d");
				if (!g) return null;
				g.imageSmoothingEnabled = true;
				g.imageSmoothingQuality = "high";
				g.drawImage(img, 0, 0, N, N);
				const px = g.getImageData(0, 0, N, N).data;
				const sum = [0, 0, 0];
				let n = 0;
				const cells: string[] = [];
				for (let k = 0; k < px.length; k += 4) {
					const a = px[k + 3] / 255;
					sum[0] += px[k] * a;
					sum[1] += px[k + 1] * a;
					sum[2] += px[k + 2] * a;
					n += a;
					// A see-through cell shows the mean colour behind it (the theme puts it under the picture): left out.
					if (a > 0.5) cells.push(hex([px[k], px[k + 1], px[k + 2]]));
				}
				if (n === 0) return null;
				return { avg: hex(sum.map((v) => v / n)), cells };
			} finally {
				URL.revokeObjectURL(url);
			}
		} catch (e) {
			console.error("Lucent Glass Studio: picture", e);
			return null;
		}
	}

	/** Р3 A: a look of the other side switches Obsidian's own light/dark mode. */
	chooseView(id: ViewId): void {
		const v = viewById(id);
		if (!v) return;
		this.store.setView(v.side, id);
		// A look is a ready set: its own kind of glass comes with it.
		this.store.reset("glassKind", v.side);
		this.showSide(v.side);
	}

	/**
	 * «Готовый набор»: its look, then every value of the look's own groups back to ours and the set's values on top, and its
	 * accent colour (presets.ts). Fonts, the note, window buttons and the rest of the person's settings stay as they are.
	 */
	choosePreset(id: string): void {
		const pr = presetById(id);
		const v = pr && viewById(pr.view);
		if (!pr || !v) return;
		// A picture still being read for that side is dropped (Codex 0.9.1 повторно, п. 13).
		this.imageTurn[v.side]++;
		this.store.setView(v.side, v.id);
		for (const k of PRESET_IDS) this.store.reset(k, v.side);
		for (const [k, val] of Object.entries(pr.values)) this.store.set(k, v.side, val);
		if (pr.accent === "a") this.store.reset("accent", v.side);
		else this.store.set("accent", v.side, pr.accent);
		// A set's colour is a ready one: Obsidian's own accent colour, if any, would be drawn over it.
		if (this.ownAccent()) {
			const app = this.app as unknown as AccentApp;
			// The person's own colour is kept on this device and given back when the plugin is turned off (Codex 14.12, п. 15).
			this.app.saveLocalStorage(ACCENT_BEFORE, this.ownAccent());
			app.vault.setConfig("accentColor", "");
			app.updateAccentColor?.();
		}
		this.showSide(v.side);
	}

	/**
	 * The person turned the plugin off (not a restart: Obsidian takes the plugin out of its list of enabled ones only
	 * then): Obsidian's own accent colour that a ready set cleared comes back, unless the person chose another meanwhile.
	 */
	private giveAccentBack(): void {
		const before = this.app.loadLocalStorage(ACCENT_BEFORE) as unknown;
		if (typeof before !== "string" || !before) return;
		const plugins = (this.app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins;
		const on = plugins?.enabledPlugins;
		if (!(on instanceof Set) || on.has(this.manifest.id)) return;
		this.app.saveLocalStorage(ACCENT_BEFORE, null);
		if (this.ownAccent()) return;
		const app = this.app as unknown as AccentApp;
		app.vault.setConfig("accentColor", before);
		app.updateAccentColor?.();
	}

	/**
	 * The plugin with this id is on now (0.9.4, owner 16.12 09:19): rows and words about GistWise and the graph legend are shown only
	 * then. Not known (no list of plugins) — counted as off: better a row missing than one for a plugin that is not there.
	 */
	pluginEnabled(id: string): boolean {
		return pluginOnIn((this.app as unknown as { plugins?: unknown }).plugins, id);
	}

	/** Obsidian's own accent colour («Оформление»), "" when none. */
	private ownAccent(): string {
		const c = (this.app as unknown as AccentApp).vault.getConfig("accentColor");
		return typeof c === "string" ? c : "";
	}

	/** The set that is on for the side being edited, or null («Своё»). */
	currentPreset(): PresetDef | null {
		const side = this.side;
		if (this.ownAccent()) return null;
		return matchPreset(this.store.view(side), (k) => this.store.stored(k, side), this.value("accent", side));
	}

	/** Paint the side a look belongs to: same side now; the other side switches Obsidian's mode, the session paints it. */
	private showSide(side: Side): void {
		const mode = t(side === "dark" ? "mode.dark" : "mode.light");
		const r = this.mode.set(side);
		if (r === "failed") new Notice(t("view.modeFailed", { mode }));
		else if (r === "fromSystem") new Notice(t("view.systemOverride", { mode }));
		// Same side: paint now. Other side: the session sees the mode change and paints that side.
		if (r === "same" || r === "failed") this.session?.repaintNow();
		this.themeCache = null;
	}

	afterImport(): void {
		this.imageTurn.dark++;
		this.imageTurn.light++;
		this.session?.repaintNow();
		this.themeCache = null;
	}

	// ---- first start (В2) ----

	private maybeFirstRun(): void {
		if (!Platform.isDesktop || this.firstRunOpen || this.store.local.firstRunDone) return;
		// Another computer already answered and the answer came with the vault: do not ask again.
		if (this.store.stored("showHints", this.side) !== undefined) {
			this.store.setFirstRunDone();
			return;
		}
		this.firstRunOpen = true;
		const modal = new FirstRunModal(this.app, (yes) => {
			this.firstRunOpen = false;
			this.store.set("showHints", this.side, yes);
			this.store.setFirstRunDone();
			void this.store.flush();
			if (yes) new Notice(t("first.yesNotice"), 8000);
			this.refreshTab();
		});
		modal.open();
		this.register(() => modal.dismiss());
	}

	// ---- commands ----

	private addCommands(): void {
		// The way in from anywhere: Ctrl+P → «Настройки темы Lucent Glass» (owner 10.12 23:03).
		this.addCommand({
			id: "open-settings",
			name: t("cmd.openSettings"),
			callback: () => {
				const s = (this.app as unknown as { setting?: InternalSetting }).setting;
				s?.open?.();
				s?.openTabById?.(this.manifest.id);
			},
		});
		for (const v of VIEWS) {
			this.addCommand({
				id: `view-${v.id}`,
				name: t("cmd.view", { name: t(v.nameKey) }),
				checkCallback: (checking) => {
					if (!this.session) return false;
					if (!checking) this.chooseView(v.id);
					return true;
				},
			});
		}
		this.addCommand({
			id: "toggle-less-motion",
			name: t("cmd.lessMotion"),
			checkCallback: (checking) => {
				if (!this.session) return false;
				if (!checking) {
					this.setValue("lessMotion", this.value("lessMotion") !== true);
					this.refreshTab();
				}
				return true;
			},
		});
		if (Platform.isDesktop) {
			this.addCommand({
				id: "toggle-hints",
				name: t("cmd.showHints"),
				checkCallback: (checking) => {
					if (!this.session) return false;
					if (!checking) {
						this.setValue("showHints", this.value("showHints") !== true);
						this.refreshTab();
					}
					return true;
				},
			});
		}
	}

	// ---- helpers ----

	/** The theme's page in Obsidian's theme directory (there it can be added to Obsidian or updated). */
	openThemePage(): void {
		window.open("https://community.obsidian.md/themes/lucent-glass");
	}

	/** Always rebuild the definitions: Obsidian keeps the last ones and shows them when the settings open next time. */
	private refreshTab(): void {
		this.tab?.update();
	}

	private storeHost(): StoreHost {
		// The host lives in core/store-host.ts, where tests reach it (круг 2, Б7).
		return makeStoreHost({
			adapter: this.app.vault.adapter,
			dir: this.manifest.dir ?? "",
			normalizePath,
			loadLocal: (key) => this.app.loadLocalStorage(key) as unknown,
			saveLocal: (key, data) => this.app.saveLocalStorage(key, data),
		});
	}
}
