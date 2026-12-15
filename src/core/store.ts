/**
 * Settings storage ("Устройство плагина.md", 9.3 п. 1).
 * - Shared settings live in data.json and travel with the vault (Sync, Git, iCloud): Р2.
 * - Only what the person changed is kept; everything else is our advice: Р1.
 * - Device-only settings (economy mode, "first run done") live in app.saveLocalStorage.
 * - Writes are queued and debounced, and go over the very text read (adapter.process); a damaged or newer file is never
 *   overwritten on its own.
 */
import { ADVICE_VIEW, isViewOfSide, type Side, type ViewId } from "./views";
import { SETTINGS, settingById, validValue } from "./registry";

export const SCHEMA = 1;
export const LOCAL_SCHEMA = 1;
const LOCAL_KEY = "lucent-glass-studio";

/**
 * One side as data.json holds it: the raw values, also those this version does not understand (a look it does not know,
 * a value of another kind, a number out of range): they stay in the file and are never wiped by our write. What the
 * plugin applies is worked out on reading only: Store.view() and Store.stored() (круг 2, Б2 п. 3).
 */
export interface StoredSide {
	view?: unknown;
	/** Only the numbers the person changed (Р1). */
	values: Record<string, unknown>;
	[extra: string]: unknown;
}

export interface SharedData {
	schema: number;
	common: Record<string, unknown>;
	dark: StoredSide;
	light: StoredSide;
	/** Keys this version does not know: kept as they are, never dropped (newer file read by an older plugin). */
	[extra: string]: unknown;
}

export interface LocalData {
	schema: number;
	firstRunDone: boolean;
	values: Record<string, unknown>;
}

/** "unreadable": the file is there but could not be read at all (not the same as a file that is read and is not JSON).
 *  "checking": the file reads but is damaged (Sync may still be writing it): nothing is written, it is read again every
 *  2 s, and only the same text for 10 s makes it "broken" (plan v4, 2.3). */
export type LoadStatus = "ok" | "empty" | "checking" | "broken" | "newer" | "unreadable";

export function emptyShared(): SharedData {
	return { schema: SCHEMA, common: {}, dark: { view: ADVICE_VIEW.dark, values: {} }, light: { view: ADVICE_VIEW.light, values: {} } };
}

function isObj(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** Steps from one schema to the next. Each step is small and has a test. Index 0 is "from 0 to 1". */
const MIGRATIONS: ReadonlyArray<(d: Record<string, unknown>) => Record<string, unknown>> = [
	// 0 → 1: no earlier files exist; a file without a schema number is read as schema 1.
	(d) => ({ ...d, schema: 1 }),
];

/** Keys never put into a plain object: JSON.parse keeps «__proto__» as an ordinary key, and written into an object it would
 *  replace its prototype (Codex 14.12, п. 4: a crafted file for «Загрузить из файла»). */
const isBadKey = (k: string): boolean => k === "__proto__" || k === "constructor" || k === "prototype";

/** The raw values as they are (none of them dropped or changed: круг 2, Б2), without the keys above. */
function rawValues(raw: unknown): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (!isObj(raw)) return out;
	for (const [id, v] of Object.entries(raw)) if (!isBadKey(id)) out[id] = v;
	return out;
}

/** One side as read: raw. No look at all is our advice (nothing to lose); a look we do not know stays as it is. */
function rawSide(raw: unknown, side: Side): StoredSide {
	const r = isObj(raw) ? rawValues(raw) : {};
	return { ...r, view: "view" in r ? r.view : ADVICE_VIEW[side], values: rawValues(r.values) };
}

/** A container of our build: missing, or an object (круг 2, Б2 п. 2). */
const fits = (x: unknown): boolean => x === undefined || isObj(x);

function sideFits(x: unknown): boolean {
	if (x === undefined) return true;
	if (!isObj(x)) return false;
	return fits(x.values) && (x.view === undefined || typeof x.view === "string");
}

/**
 * Read data.json as Obsidian gave it (null when there is none).
 * Never throws: whatever is wrong becomes a status, and the plugin works on advice.
 * Order (круг 2, Б2 п. 1): the root is an object → the schema number is one we can read (none, or a whole number ≥ 0) →
 * newer than ours: «newer» → the containers are of our build → migration. Values stay raw.
 */
export function parseShared(raw: unknown): { data: SharedData; status: LoadStatus } {
	if (raw === null || raw === undefined) return { data: emptyShared(), status: "empty" };
	if (!isObj(raw)) return { data: emptyShared(), status: "broken" };
	let d: Record<string, unknown> = rawValues(raw);
	const sch = d.schema;
	if (sch !== undefined && !(typeof sch === "number" && Number.isInteger(sch) && sch >= 0)) return { data: emptyShared(), status: "broken" };
	const from = typeof sch === "number" ? sch : 0;
	if (from > SCHEMA) {
		// Newer plugin wrote it (another device): read safely what we can, write nothing. A part of another build is empty
		// here (our advice), and view()/stored() never throw on what is there (круг 2, Б2 п. 4).
		return { data: { ...d, schema: from, common: rawValues(d.common), dark: rawSide(d.dark, "dark"), light: rawSide(d.light, "light") }, status: "newer" };
	}
	if (!fits(d.common) || !sideFits(d.dark) || !sideFits(d.light)) return { data: emptyShared(), status: "broken" };
	for (let v = from; v < SCHEMA; v++) d = MIGRATIONS[v](d);
	return {
		data: { ...d, schema: SCHEMA, common: rawValues(d.common), dark: rawSide(d.dark, "dark"), light: rawSide(d.light, "light") },
		status: "ok",
	};
}

/** A value of a known setting as the plugin applies it: undefined (advice) when it is not of its kind or place; a number out
 *  of range is pulled to the nearest one (круг 2, Б2 п. 3). */
function applied(id: string, scope: "common" | "side", raw: unknown): unknown {
	const def = settingById(id);
	if (!def || def.scope !== scope || raw === undefined) return undefined;
	return validValue(def, raw);
}

const own = (o: Record<string, unknown>, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/**
 * A saved settings file (Р6) as «Загрузить из файла» takes it: every part must be there and of its kind, so a cut or
 * hand-made file never turns into «everything back to advice» (Codex 15.12, п. 2).
 */
export function isWholeExport(raw: unknown): boolean {
	if (!isObj(raw) || raw.app !== "lucent-glass-studio") return false;
	if (typeof raw.schema !== "number" || !Number.isInteger(raw.schema) || raw.schema < 1) return false;
	if (!isObj(raw.common) || !allFit(raw.common, "common")) return false;
	return (["dark", "light"] as const).every((k) => {
		const side = raw[k];
		// A look this version does not know is a damaged file, not a choice (Codex 15.12 повторно, п. 8).
		return isObj(side) && typeof side.view === "string" && isViewOfSide(side.view, k) && isObj(side.values) && allFit(side.values, "side");
	});
}

/** Every setting this version knows fits its kind and its place: a damaged value is a damaged file, not half a load
 *  (DeepSeek 0.9.1, п. 10). Settings of newer versions are not judged. */
function allFit(values: Record<string, unknown>, scope: "common" | "side"): boolean {
	return Object.entries(values).every(([id, v]) => {
		const def = settingById(id);
		if (!def) return true;
		const ok = validValue(def, v);
		if (def.scope !== scope || ok === undefined) return false;
		// A number far outside its range is damage too, not a value to pull in (Codex 0.9.1 повторно, п. 14); within half a
		// step it is only rounding.
		return typeof v !== "number" || typeof ok !== "number" || def.kind !== "slider" || Math.abs(ok - v) <= def.step / 2 + 1e-9;
	});
}

/**
 * The saved settings file («Сохранить в файл», Р6) built from a copy: data.json itself is not changed. A value this version
 * does not understand (not of its kind or place, a number far out of range) is left out, the look is always a look of its
 * side (ours when the file's one is not understood), so the file always loads back (круг 2, Б2 п. 5). `partial`: something
 * was left out.
 */
export function exportOf(d: SharedData): { data: Record<string, unknown>; partial: boolean } {
	let partial = false;
	const pick = (raw: unknown, scope: "common" | "side"): Record<string, unknown> => {
		const out: Record<string, unknown> = {};
		for (const [id, v] of Object.entries(rawValues(raw))) {
			if (!settingById(id) || allFit({ [id]: v }, scope)) out[id] = v;
			else partial = true;
		}
		return out;
	};
	const side = (k: Side): Record<string, unknown> => {
		const r = isObj(d[k]) ? rawValues(d[k]) : {};
		const view = isViewOfSide(r.view, k) ? r.view : ADVICE_VIEW[k];
		if (view !== r.view) partial = true;
		return { ...r, view, values: pick(r.values, "side") };
	};
	const data = { ...rawValues(d), schema: SCHEMA, common: pick(d.common, "common"), dark: side("dark"), light: side("light") };
	return { data, partial };
}

/** What «Записать заново» ends with, as the notice the settings show (круг 2, П5); null: nothing to say. */
export function rewriteNotice(r: "ok" | "changed" | "locked" | "failed"): "tab.rewrite.done" | "tab.rewrite.changed" | "tab.rewrite.failed" | null {
	return r === "ok" ? "tab.rewrite.done" : r === "changed" ? "tab.rewrite.changed" : r === "failed" ? "tab.rewrite.failed" : null;
}

/** The notice after a whole file was loaded and its write ended (круг 2, П5); null: a failed write already said so. */
export function importNotice(st: { importLost: boolean; pending: boolean; canWrite: boolean; writeFailed: boolean }):
	| "tab.importLost"
	| "io.loaded"
	| "io.loadedUnsaved"
	| "io.loadedNotWritten"
	| null {
	if (st.importLost) return "tab.importLost";
	if (!st.pending && st.canWrite) return "io.loaded";
	if (!st.canWrite) return "io.loadedUnsaved";
	if (st.writeFailed) return null;
	return "io.loadedNotWritten";
}

export function parseLocal(raw: unknown): LocalData {
	const r = isObj(raw) ? raw : {};
	const values: Record<string, unknown> = {};
	if (isObj(r.values)) {
		for (const [id, v] of Object.entries(r.values)) {
			const def = settingById(id);
			if (!def || def.scope !== "local") continue;
			const ok = validValue(def, v);
			if (ok !== undefined) values[id] = ok;
		}
	}
	return { schema: LOCAL_SCHEMA, firstRunDone: r.firstRunDone === true, values };
}

/** data.json changed between our read and our write (the write did not happen): thrown by StoreHost.writeOver. */
export class FileChanged extends Error {
	constructor() {
		super("data.json changed before the write");
		this.name = "FileChanged";
	}
}

/** There is no data.json to write over (StoreHost.writeOver): another device or a person removed it. */
export class NoFile extends Error {
	constructor() {
		super("data.json is not there");
		this.name = "NoFile";
	}
}

const isChanged = (e: unknown): boolean => e instanceof FileChanged || (e as { name?: unknown } | null)?.name === "FileChanged";
const isNoFile = (e: unknown): boolean => e instanceof NoFile || (e as { name?: unknown } | null)?.name === "NoFile";

/** What the store needs from Obsidian; a fake one is used in tests. Everything works on the file's raw text (plan v4, 2.1). */
export interface StoreHost {
	/** data.json as it is on disk (null when there is no file). Throws when the file cannot be read. */
	read(): Promise<string | null>;
	/**
	 * Write `text` over data.json, only while its raw text is still `base` (Obsidian's adapter.process: the check and the
	 * write in one step). FileChanged when the text is another one, NoFile when there is no file.
	 */
	writeOver(base: string, text: string): Promise<void>;
	/** Make data.json with `text` only when there is none (true); false when a file is there now. */
	create(text: string): Promise<boolean>;
	/**
	 * Keep `text` as a new file next to data.json (<prefix>-<time>-<suffix>.json: a name no other device makes), read it
	 * back and compare (plan v4, 2.4). Its name; throws when the copy is not exactly the text.
	 */
	keep(prefix: string, text: string): Promise<string>;
	loadLocal(key: string): unknown;
	saveLocal(key: string, data: unknown): void;
}

/** How long a damaged text must stay the same before it counts as damaged, and how often it is read meanwhile (plan v4, 2.3). */
export interface StoreTiming {
	checkFor: number;
	checkEvery: number;
	/** A text of an earlier write of ours that Obsidian reports while it is not the last one: taken when it is still on disk
	 *  after this time (круг 2, Б3). */
	confirmAfter: number;
}
const TIMING: StoreTiming = { checkFor: 10000, checkEvery: 2000, confirmAfter: 1000 };

/** How many times a write reads the file again at once when it changed under the write. */
const WRITE_TRIES = 3;

/**
 * Pure: data.json's raw text as the plugin takes it. No file: "empty"; a file that is empty, not JSON or JSON null:
 * "broken" (a cut-off write, never «no settings»: Codex 0.9.1 повторно, п. 3; plan v4, 2.8).
 */
export function parseText(text: string | null): { data: SharedData; status: LoadStatus } {
	if (text === null) return { data: emptyShared(), status: "empty" };
	const broken = { data: emptyShared(), status: "broken" as LoadStatus };
	if (!text.trim()) return broken;
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return broken;
	}
	if (raw === null) return broken;
	return parseShared(raw);
}

/** The text a write puts into data.json (as Obsidian's own saveData). */
function textOf(d: SharedData): string {
	return JSON.stringify(d, null, 2);
}

export class Store {
	shared: SharedData = emptyShared();
	local: LocalData = parseLocal(null);
	status: LoadStatus = "empty";
	/** The copy of the damaged file, by name (shown in the settings); null when there is none. */
	copyName: string | null = null;
	/** The copy of the damaged file could not be made: the file is left alone, and nothing can be written over it. */
	copyFailed = false;
	/** A whole file loaded here was dropped: the settings file changed and its copy could not be made (plan v5, 2.C). */
	importLost = false;
	private timer: number | null = null;
	/** The plugin is unloading: nothing new is queued (the write already asked for still runs). */
	private stopped = false;
	private chain: Promise<void> = Promise.resolve();
	private dirty = false;
	/**
	 * The raw text of data.json as this store last took it (read or written): null — no file; undefined — not known.
	 */
	private lastSeen: string | null | undefined = undefined;
	/**
	 * Our own writes not yet seen back, oldest first (plan v5, 2.B). Obsidian reports each write a moment later; a report of
	 * an earlier one may come after a later write (stand 14.12): that text is ours, not a change from outside, and it and
	 * the ones before it are seen. Reading the last one sees them all. A file taken from outside empties the list, so another
	 * device putting an older text of ours back is taken (Codex, ревью кода 0.9.1, п. 3).
	 */
	private ours: string[] = [];
	/** Reads of data.json from outside: only the newest one counts (Codex 0.4.0, second look, п. 3). */
	private reads = 0;
	private writing = 0;
	private writes = 0;
	/** What the person changed since the last write that reached the file: "c:<id>", "<side>:<id>", "<side>:view", or
	 *  "*" after a whole file was loaded from a saved copy. */
	private touched = new Set<string>();
	/** A change of data.json came while a write of ours was on its way: read again when it is done. */
	private missed = false;
	/** Called when data.json must be read again after our write (the plugin reads it the same way Obsidian asks it to). */
	onMissed: (() => void) | null = null;
	/** Called after a write that found a newer data.json and took it in (the plugin repaints). */
	onTaken: (() => void) | null = null;

	/** Called when a write fails; the plugin shows one line about it. */
	onWriteError: ((e: unknown) => void) | null = null;
	/** Called when the state of the file changes while the plugin runs: the settings show, change or drop the line. */
	onStatus: (() => void) | null = null;
	/** Reads of data.json that failed one after the other while the plugin runs, and the timer of the next try. */
	private readFails = 0;
	/** Writes on their way that carry changes of the person (итоговая проверка, И13): a write with nothing of them is not
	 *  «не сохранено». */
	private carrying = 0;
	private retry: number | null = null;
	/** Tries again one after the other (failed reads): each waits twice as long, up to 30 s (Codex 0.9.1, п. 12). */
	private waits = 0;
	/** Writes put off one after the other because the file kept changing: each waits longer (Codex 0.9.1 повторно, п. 7). */
	private putOffs = 0;
	/** What the file was before it stopped being readable (newer, broken): it comes back with the file (Codex 0.9.1, п. 1). */
	private beforeUnreadable: LoadStatus | null = null;
	/** The damaged text being checked (null: the file went away) and since when exactly this text is there (plan v4, 2.3). */
	private watch: { text: string | null; since: number } | null = null;
	private watchTimer: number | null = null;
	/** The damaged text that was found damaged for good: only this very text may be written over, by the button. */
	private brokenText: string | null = null;
	/** A whole file loaded here goes only over this text, the one whose copy was made (null: there was no file; plan v5, 2.C). */
	private importBase: string | null | undefined = undefined;
	/**
	 * The settings as they were before a whole file was loaded here and what the person changed before it (круг 2, Б4): when
	 * the load is called off, these go on top of the file from outside. A second load while the first one is not written
	 * keeps it, and adds what was changed between the two.
	 */
	private preImport: { marks: Set<string>; data: SharedData } | null = null;
	/** Loads from a file, one after the other, each with its own write (круг 2, Б4 п. 1а). */
	private importTurn: Promise<unknown> = Promise.resolve();
	/** The wait for a text of an earlier write of ours (круг 2, Б3): one timer, and its turn number. */
	private confirmTimer: number | null = null;
	private confirmTurn = 0;
	/** The turn of the check that may declare the file damaged (Codex, круг 2, п. 6). */
	private brokenTurn = 0;
	/** The last write failed (or the read right before it): the line «не удалось сохранить» while a change waits (круг 2, П5). */
	writeFailed = false;
	/** What the settings were last told (status and the lines): they hear again only when it changes (круг 2, П5). */
	private shown = "";
	private timing: StoreTiming;

	constructor(
		private host: StoreHost,
		private delay = 400,
		timing: Partial<StoreTiming> = {},
	) {
		this.timing = { ...TIMING, ...timing };
	}

	/** Writing is off while the file is checked, damaged, unreadable or newer than this plugin (9.3 п. 1). */
	get canWrite(): boolean {
		return this.status === "ok" || this.status === "empty";
	}

	/** A change the person makes now would be written (a damaged file is written over only by the button: plan v4, 2.5). */
	get willWrite(): boolean {
		return this.canWrite;
	}

	/** The button «Записать настройки заново» works: the file is damaged, it is still the text that was copied, the copy is there. */
	get canRewrite(): boolean {
		return this.status === "broken" && this.copyName !== null && this.brokenText !== null && !this.stopped && !this.fromNewer;
	}

	/** What is here came from a file of a newer plugin: it is not all of it, so it is never written or exported (итоговая
	 *  проверка, И2, И5). */
	get fromNewer(): boolean {
		const sch = this.shared.schema;
		return typeof sch === "number" && sch > SCHEMA;
	}

	/** «Сохранить в файл» works: the settings here are not a part of a newer file (итоговая проверка, И5). */
	get canExport(): boolean {
		return !this.fromNewer && this.status !== "newer";
	}

	/** A change made here waits and is not in data.json yet. */
	get waiting(): boolean {
		return this.dirty;
	}

	/** After flush(): the change is not in data.json (it cannot be written here, or the write failed). */
	get unsaved(): boolean {
		return this.dirty || !this.canWrite;
	}

	/** A change made here has not reached the file: waiting, on its way, or put off (круг 2, П5). */
	get pending(): boolean {
		return this.dirty || this.timer !== null || this.carrying > 0 || (this.writing > 0 && this.touched.size > 0);
	}

	/** The line about changes not saved the settings show (круг 2, П5): "broken" the file is damaged; "unsaved" it cannot be
	 *  written now; "writeFailed" the last write failed; null none. */
	get unsavedLine(): "broken" | "unsaved" | "writeFailed" | null {
		if (!this.pending) return null;
		if (this.status === "broken") return "broken";
		if (!this.canWrite) return "unsaved";
		if (this.writeFailed) return "writeFailed";
		return null;
	}

	private shownKey(): string {
		return [this.status, this.unsavedLine, this.copyName, this.copyFailed, this.importLost, this.canRewrite].join("|");
	}

	/** The settings hear once for each change of what they show (круг 2, П5). */
	private notify(): void {
		const k = this.shownKey();
		if (k === this.shown) return;
		this.shown = k;
		this.onStatus?.();
	}

	/** A change that waits is written once the file can be written: also after the plugin is turned off, as one write in the
	 *  chain (круг 2, Б1). A damaged, unreadable or newer file is never written. */
	private finishPending(): void {
		if (!this.dirty || !this.canWrite) return;
		if (this.stopped) void this.flush();
		else if (this.timer === null) this.queue(false);
	}

	private async readText(): Promise<string | null> {
		return this.host.read();
	}

	/**
	 * data.json could not be read while the plugin runs (the disk busy): nothing is written over it, the read is tried
	 * again in 1,5 s, and the second failure in a row shows the line in the settings (DeepSeek 15.12 повторно, п. 9).
	 * A file being checked or found damaged stays so: its own checks go on.
	 */
	private readFailed(): void {
		this.readFails++;
		if (this.readFails >= 2 && (this.status === "ok" || this.status === "empty" || this.status === "newer")) {
			this.beforeUnreadable = this.status;
			this.status = "unreadable";
		}
		this.notify();
		this.later();
	}

	/**
	 * A read outside our writes failed: it counts only as the read that would count had it worked — the newest one, the
	 * plugin on, no write of ours on its way or done meanwhile (итоговая проверка, И7). A write on its way: read after it.
	 */
	private readError(read: number, started: number): void {
		if (this.stopped || read !== this.reads) return;
		if (this.writing > 0) {
			this.missed = true;
			return;
		}
		if (this.writes !== started) return;
		this.readFailed();
	}

	/** Read the file again in 1,5 s (after a failed read); longer each time in a row. */
	private later(): void {
		if (this.stopped || this.retry !== null) return;
		const ms = Math.min(30000, 1500 * 2 ** Math.min(this.waits, 5));
		this.waits++;
		this.retry = window.setTimeout(() => {
			this.retry = null;
			this.onMissed?.();
		}, ms);
	}

	/** A read that counts: the tries in a row start again from 1,5 s. */
	private readOk(): void {
		// A retry still waiting is not needed any more (Codex 0.9.1 повторно, п. 15).
		if (this.retry !== null) window.clearTimeout(this.retry);
		this.retry = null;
		this.readFails = 0;
		this.waits = 0;
	}

	async load(): Promise<void> {
		let text: string | null;
		try {
			text = await this.readText();
		} catch {
			this.shared = emptyShared();
			this.status = "unreadable";
			this.lastSeen = undefined;
			this.local = parseLocal(this.host.loadLocal(LOCAL_KEY));
			// Not readable at the start: read again shortly, as while running (DeepSeek 0.9.1, п. 4).
			this.readFails = 1;
			this.later();
			this.shown = this.shownKey();
			return;
		}
		const r = parseText(text);
		this.local = parseLocal(this.host.loadLocal(LOCAL_KEY));
		if (r.status === "broken") {
			// Maybe Sync is still writing it: checked for 10 s first; our advice meanwhile (plan v4, 2.3).
			this.shared = emptyShared();
			this.status = "empty";
			this.check(text);
			this.shown = this.shownKey();
			return;
		}
		this.shared = r.data;
		this.status = r.status;
		this.lastSeen = text;
		this.shown = this.shownKey();
	}

	/**
	 * A damaged text (or no file where there was one): nothing is written, the file is read again every 2 s by our own timer
	 * and taken as soon as it is whole. Only the same text for 10 s makes it damaged; a new text starts the 10 s again
	 * (plan v4, 2.3; v5, 2.D). Any change after a copy takes the button away (plan v5, 2.A).
	 */
	private check(text: string | null): void {
		if (!this.watch || this.watch.text !== text) this.watch = { text, since: Date.now() };
		this.brokenText = null;
		this.copyName = null;
		this.copyFailed = false;
		this.brokenTurn++;
		if (this.status !== "checking") {
			if (this.status === "unreadable") this.beforeUnreadable = null;
			this.status = "checking";
		}
		this.notify();
		this.pollCheck();
	}

	private pollCheck(): void {
		if (this.stopped || this.watchTimer !== null) return;
		this.watchTimer = window.setTimeout(() => {
			this.watchTimer = null;
			void this.recheck();
		}, this.timing.checkEvery);
	}

	private stopCheck(): void {
		this.watch = null;
		if (this.watchTimer !== null) window.clearTimeout(this.watchTimer);
		this.watchTimer = null;
	}

	/** One read of the file being checked. */
	private async recheck(): Promise<void> {
		if (this.stopped || this.status !== "checking") return;
		// Our write never runs while the file is checked; a read from outside on its way decides first.
		const read = ++this.reads;
		let text: string | null;
		try {
			text = await this.readText();
		} catch {
			this.pollCheck();
			return;
		}
		if (this.stopped || this.status !== "checking") return;
		// A read from outside started meanwhile: it is newer and decides (Codex, ревью кода 0.9.1, п. 9).
		if (read !== this.reads) {
			this.pollCheck();
			return;
		}
		const r = parseText(text);
		if (text !== null && r.status !== "broken") {
			// Whole now: taken (the plugin repaints); a change made meanwhile goes on top and is written (plan v5, 2.D).
			this.take(text, r);
			this.onTaken?.();
			this.notify();
			this.finishPending();
			return;
		}
		if (!this.watch || text !== this.watch.text) {
			this.watch = { text, since: Date.now() };
			this.pollCheck();
			return;
		}
		if (Date.now() - this.watch.since < this.timing.checkFor) {
			this.pollCheck();
			return;
		}
		if (text === null) {
			// No file for 10 s: there is none, taken as any file from outside; a change made here makes a new one.
			this.take(null, r);
			this.onTaken?.();
			this.notify();
			this.finishPending();
			return;
		}
		await this.declareBroken(text);
	}

	/**
	 * The same damaged text for 10 s: damaged. Its copy is made from the very text read, read back and compared, then the
	 * file is read again: only when it is still that text does the copy count (plan v4, 2.4). The file is never written
	 * over on its own; the button can, over this very text only.
	 */
	private async declareBroken(text: string): Promise<void> {
		this.stopCheck();
		this.status = "broken";
		this.brokenText = text;
		this.copyName = null;
		this.copyFailed = false;
		// A copy made for an earlier round (the file went A → B → A meanwhile) decides nothing (Codex, круг 2, п. 6).
		const turn = ++this.brokenTurn;
		let name: string | null = null;
		try {
			name = await this.host.keep("data.broken", text);
		} catch {
			name = null;
		}
		// The plugin off while the copy was made: nothing is read any more (итоговая проверка 3, Д1а).
		if (this.stopped) return;
		let now: string | null | undefined;
		try {
			now = await this.readText();
		} catch {
			now = undefined;
		}
		if (this.stopped || turn !== this.brokenTurn || this.status !== "broken" || this.brokenText !== text) return;
		if (now !== undefined && now !== text) {
			// Changed while it was copied: whatever it is now is seen as a change.
			if (this.seeText(now)) this.onTaken?.();
			return;
		}
		if (name !== null && now === text) this.copyName = name;
		else this.copyFailed = true;
		this.notify();
	}

	/** A whole file from outside (ok or newer) is taken: what the person changed here and has not written yet goes on top. */
	private take(text: string | null, r: { data: SharedData; status: LoadStatus }): void {
		this.stopCheck();
		this.stopConfirm();
		this.brokenTurn++;
		this.lastSeen = text;
		this.ours = [];
		this.brokenText = null;
		this.copyName = null;
		this.copyFailed = false;
		this.beforeUnreadable = null;
		/* Step 6 (Codex 14.12, п. 6): a file from another device (Sync) is taken, and what the person changed here and
		   has not written yet goes on top of it, setting by setting; it is written as usual. */
		const pending = this.dirty || this.timer !== null;
		const mine = this.shared;
		this.shared = r.data;
		this.status = r.status;
		if (pending) this.shared = mergeTouched(this.shared, mine, this.touched);
		// Nothing of ours waits: what was marked as changed here is in the file already, and a «*» of a load that was
		// never written must not make a later change replace the whole file (Codex 15.12, п. 5).
		else {
			this.touched.clear();
			this.preImport = null;
			this.writeFailed = false;
		}
		this.local = parseLocal(this.host.loadLocal(LOCAL_KEY));
	}

	/**
	 * data.json changed on disk. Obsidian 1.15 also calls this 0,3–0,5 s after the plugin's own write (stand 13.12). So the
	 * file is read only when no write of ours is on its way, and taken only when it is not the file this store wrote
	 * itself. True when something new was taken.
	 */
	async loadExternal(): Promise<boolean> {
		// The plugin off: no new read, and a read begun before takes nothing (итоговая проверка 2, Д1); a write asked for
		// before stop() reads the file itself (writeOnce).
		if (this.stopped) return false;
		// A write of ours is on its way: the file is read when it is done (the change may be ours, or not).
		if (this.writing > 0) {
			this.missed = true;
			return false;
		}
		const started = this.writes;
		const read = ++this.reads;
		let text: string | null;
		try {
			text = await this.readText();
		} catch {
			this.readError(read, started);
			return false;
		}
		// A newer read started meanwhile: it is the one that counts (two reads may end in the other order).
		if (this.stopped || read !== this.reads) return false;
		// An old read counts for nothing, good or bad (итоговая проверка 2, К1): checked before it counts as a good one.
		if (this.writing > 0) {
			this.missed = true;
			return false;
		}
		// A write started and ended while the file was read (Codex 0.4.0, п. 1): what was read may be older than it. Read again.
		if (this.writes !== started) return this.loadExternal();
		this.readOk();
		return this.seeText(text);
	}

	/**
	 * What the file is now, read from outside our writes: decides what it is (true when something new was taken).
	 * `trustOurs` false: a text of an earlier write of ours is not taken for a late report (the wait of Б3 is over).
	 */
	private seeText(text: string | null, trustOurs = true): boolean {
		this.stopConfirm();
		const before = this.status;
		// It reads again: it is what it was before it could not be read, then judged as any read.
		if (before === "unreadable") {
			this.status = this.beforeUnreadable ?? (this.lastSeen === null ? "empty" : "ok");
			this.beforeUnreadable = null;
		}
		const done = (taken: boolean): boolean => {
			void before;
			this.notify();
			// A change that waited (the file could not be read, or a write was put off) is written now (Codex 0.9.1, п. 4);
			// after the plugin is turned off too, as one write in the chain (круг 2, Б1).
			this.finishPending();
			return taken;
		};
		const r = parseText(text);
		if (text === null) {
			// Still no file, as before: nothing new.
			if (this.lastSeen === null && this.status !== "checking" && this.status !== "broken") return done(false);
			// A damaged file (or one being checked) went away: checked again, and the button goes (plan v5, 2.A).
			if (this.status === "checking" || this.status === "broken") {
				this.check(null);
				return done(false);
			}
			// A whole file was removed (by the person or another device): taken as no file, as before 0.9.1; what was changed
			// here and not written yet goes on top, and the next write makes the file again (plan v4, 2.2).
			this.take(null, r);
			return done(true);
		}
		if (r.status === "broken") {
			// The damaged file already found, unchanged: nothing new.
			if (this.status === "broken" && text === this.brokenText) return done(false);
			this.check(text);
			return done(false);
		}
		const settled = this.status !== "checking" && this.status !== "broken";
		// The very file seen last: nothing new.
		if (settled && text === this.lastSeen) {
			this.ours = [];
			return done(false);
		}
		// A text of an earlier write of ours: most likely Obsidian's late report, but Sync may have put it back. Not taken now;
		// taken when it is still on disk after a moment (круг 2, Б3, variant А).
		if (settled && trustOurs && this.ours.includes(text)) {
			this.waitConfirm(text);
			return done(false);
		}
		// A whole file loaded here waits to be written over this one (it makes a copy of this one first: plan v5, 2.C):
		// the settings here stay the loaded ones.
		if ((this.dirty || this.timer !== null) && this.touched.has("*")) {
			this.stopCheck();
			this.lastSeen = text;
			this.ours = [];
			this.brokenText = null;
			this.copyName = null;
			this.copyFailed = false;
			this.status = r.status;
			return done(false);
		}
		this.take(text, r);
		return done(true);
	}

	/** One timer for the wait of Б3; a new late report starts it again with a new turn. */
	private waitConfirm(text: string): void {
		this.stopConfirm();
		if (this.stopped) return;
		const turn = this.confirmTurn;
		this.confirmTimer = window.setTimeout(() => {
			this.confirmTimer = null;
			void this.confirm(turn, text);
		}, this.timing.confirmAfter);
	}

	private stopConfirm(): void {
		this.confirmTurn++;
		if (this.confirmTimer !== null) window.clearTimeout(this.confirmTimer);
		this.confirmTimer = null;
	}

	/** The wait is over: the file is read the way Obsidian's reports are (круг 2, Б3 п. 3). */
	private async confirm(turn: number, waited: string): Promise<void> {
		if (turn !== this.confirmTurn || this.stopped) return;
		// A write of ours is on its way: the file is read when it is done (it calls onMissed).
		if (this.writing > 0) {
			this.missed = true;
			return;
		}
		const started = this.writes;
		const read = ++this.reads;
		let text: string | null;
		try {
			text = await this.readText();
		} catch {
			if (turn === this.confirmTurn) this.readError(read, started);
			return;
		}
		if (this.stopped || read !== this.reads || turn !== this.confirmTurn) return;
		if (this.writing > 0) {
			this.missed = true;
			return;
		}
		if (this.writes !== started) {
			// A write started and ended while the file was read: what was read may be older than it. Read again.
			this.onMissed?.();
			return;
		}
		this.readOk();
		// Only the very text that waited is taken now (it is still on disk); another one is judged as any read: a late report
		// of another write of ours waits too (итоговая проверка, И6).
		if (this.seeText(text, text !== waited)) this.onTaken?.();
	}

	// ---- values ----

	/** The stored value, or undefined when the person never changed it (then advice applies). */
	stored(id: string, side: Side): unknown {
		const def = settingById(id);
		if (!def) return undefined;
		if (def.scope === "local") return this.local.values[id];
		if (def.scope === "common") return applied(id, "common", own(this.shared.common, id));
		const values = this.shared[side]?.values;
		return isObj(values) ? applied(id, "side", own(values, id)) : undefined;
	}

	set(id: string, side: Side, value: unknown): void {
		const def = settingById(id);
		if (!def) return;
		const ok = validValue(def, value);
		if (ok === undefined) return;
		if (def.scope === "local") {
			this.local.values[id] = ok;
			this.saveLocalNow();
			return;
		}
		if (def.scope === "common") this.shared.common[id] = ok;
		else this.shared[side].values[id] = ok;
		this.touched.add(def.scope === "common" ? `c:${id}` : `${side}:${id}`);
		this.queue();
	}

	/** «Вернуть совет»: forget the person's value (Р1). */
	reset(id: string, side: Side): void {
		const def = settingById(id);
		if (!def) return;
		if (def.scope === "local") {
			delete this.local.values[id];
			this.saveLocalNow();
			return;
		}
		if (def.scope === "common") delete this.shared.common[id];
		else delete this.shared[side].values[id];
		this.touched.add(def.scope === "common" ? `c:${id}` : `${side}:${id}`);
		this.queue();
	}

	/** The look applied: the file's one when it is a look of this side, our advice otherwise (круг 2, Б2 п. 3). */
	view(side: Side): ViewId {
		const v = this.shared[side]?.view;
		return isViewOfSide(v, side) ? v : ADVICE_VIEW[side];
	}

	setView(side: Side, id: ViewId): void {
		if (!isViewOfSide(id, side)) return;
		this.shared[side].view = id;
		this.touched.add(`${side}:view`);
		this.queue();
	}

	setFirstRunDone(): void {
		this.local.firstRunDone = true;
		this.saveLocalNow();
	}

	// ---- export / import (Р6) ----

	/** Everything that is kept, settings of newer versions too (DeepSeek 15.12, п. 15); what this version does not
	 *  understand is left out (круг 2, Б2 п. 5). */
	exportData(): { text: string; partial: boolean } {
		const e = exportOf(this.shared);
		// Our mark last: a root «app» of data.json never takes its place (итоговая проверка, И4).
		return { text: JSON.stringify({ ...e.data, app: "lucent-glass-studio" }, null, "\t"), partial: e.partial };
	}

	exportJson(): string {
		return this.exportData().text;
	}

	/** A whole file loaded here and its write, as one step; loads go one after the other (круг 2, Б4 п. 1а). */
	loadFile(text: string): Promise<"ok" | "bad" | "newer" | "locked" | "nocopy"> {
		const run = this.importTurn.then(async () => {
			this.importLost = false;
			this.notify();
			const r = await this.importJson(text);
			if (r === "ok") await this.flush();
			return r;
		});
		this.importTurn = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	/**
	 * Replace the shared settings with a saved file. "bad": not a whole file of ours; "newer": of a newer plugin;
	 * "locked": the settings cannot be written here now (a newer, damaged, checked or unreadable file), so nothing
	 * changes even in memory (Codex 15.12, п. 5; plan v4, 2.7); "nocopy": the copy of the settings file as it is could not
	 * be made. The copy is of the very text read, read back and compared, and the file is read again after it (plan v4, 2.7).
	 */
	async importJson(text: string): Promise<"ok" | "bad" | "newer" | "locked" | "nocopy"> {
		let raw: unknown;
		try {
			raw = JSON.parse(text);
		} catch {
			return "bad";
		}
		if (!isObj(raw) || raw.app !== "lucent-glass-studio") return "bad";
		const r = parseShared(raw);
		if (r.status === "newer") return "newer";
		if (r.status !== "ok" || !isWholeExport(raw)) return "bad";
		if (!this.canWrite || this.stopped) return "locked";
		// In the chain of writes: no write of ours is on its way while the file is copied and the settings replaced, and the
		// marks a write took with it are back before the snapshot below (круг 2, Б4 п. 1).
		const run = this.chain.then(async (): Promise<"ok" | "locked" | "nocopy"> => {
			if (!this.canWrite || this.stopped) return "locked";
			let base: string | null = null;
			for (let tries = 0; ; tries++) {
				let now: string | null;
				// A file that cannot be read is «locked» (io.locked says so), not «no copy» (круг 2, П5).
				try {
					base = await this.readText();
				} catch {
					return "locked";
				}
				// The plugin off while the file was read: no copy, no read any more (итоговая проверка 4, Д1б).
				if (this.stopped) return "locked";
				if (base !== null && parseText(base).status !== "ok") return "locked";
				try {
					if (base !== null) await this.host.keep("data.before-load", base);
				} catch {
					return "nocopy";
				}
				// The plugin off while the copy was made: nothing is read any more (итоговая проверка 3, Д1а).
				if (this.stopped) return "locked";
				try {
					now = await this.readText();
				} catch {
					return "locked";
				}
				if (this.stopped) return "locked";
				// The copy belongs to the file that is the same before and after it (Codex 0.9.1 повторно, п. 1–2).
				if (now === base) break;
				if (tries >= 2) return "nocopy";
			}
			// The plugin went away or the file became one we may not write while the copy was made (Codex 15.12 повторно, п. 3).
			if (!this.canWrite || this.stopped) return "locked";
			const { app: _app, ...rest } = r.data as SharedData & { app?: unknown };
			void _app;
			// What the person changed before: kept for a load called off (круг 2, Б4 п. 2). A load not yet written keeps the
			// state before it, and what was changed between the two loads is added to it (v4).
			const mid = new Set([...this.touched].filter((k) => k !== "*"));
			if (this.preImport) {
				this.preImport.data = mergeTouched(this.preImport.data, this.shared, mid);
				for (const k of mid) this.preImport.marks.add(k);
			} else this.preImport = { marks: mid, data: JSON.parse(JSON.stringify(this.shared)) as SharedData };
			this.shared = rest;
			this.importBase = base;
			this.importLost = false;
			this.touched = new Set(["*"]);
			if (this.status === "empty" && base !== null) this.status = "ok";
			this.queue();
			return "ok";
		});
		this.chain = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	// ---- writing ----

	/** Unloading: the write asked for goes on, nothing new is queued after it. */
	stop(): void {
		this.stopped = true;
		if (this.retry !== null) window.clearTimeout(this.retry);
		this.retry = null;
		// A change not written by then waits no more (круг 2, П10): onunload writes it with flush() before stop().
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		this.stopCheck();
		this.stopConfirm();
	}

	private queue(byPerson = true): void {
		if (this.stopped) return;
		void byPerson;
		this.dirty = true;
		// The file cannot be read for a moment: the change waits and is written once it reads again; the settings show
		// «not saved» from the first change (круг 2, П5).
		if (this.status === "unreadable") {
			this.notify();
			this.later();
			return;
		}
		// Newer, checked or damaged: nothing is written, but the change is kept as waiting, so a file taken later goes
		// under it and does not wipe it (DeepSeek 0.9.1 повторно, п. 1). The settings show «not saved».
		if (!this.canWrite) {
			this.notify();
			return;
		}
		if (this.timer) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.flush(), this.delay);
	}

	/** Write now (on slider release, when settings close, on unload). Writes never overlap. */
	flush(): Promise<void> {
		if (this.timer) {
			window.clearTimeout(this.timer);
			this.timer = null;
		}
		// Every change already written by an earlier write: nothing waits, whatever the file is now (итоговая проверка 2, К5/И3).
		if (this.dirty && this.touched.size === 0) this.dirty = false;
		if (!this.dirty || !this.canWrite) return this.chain;
		this.dirty = false;
		this.writing++;
		this.writes++;
		const st = { taken: false, status: this.status };
		this.chain = this.chain
			.then(async () => {
				for (let attempt = 1; (await this.writeOnce(attempt, st)) === "again"; attempt++);
			})
			.catch((e: unknown) => {
				// Keep the change for the next try and tell the person once (9.3 п. 1). The marks went back in writeOnce.
				this.dirty = true;
				this.writeFailed = true;
				this.onWriteError?.(e);
			})
			.finally(() => {
				this.writing--;
				if (st.taken) {
					this.local = parseLocal(this.host.loadLocal(LOCAL_KEY));
					this.onTaken?.();
				}
				this.notify();
				if (this.writing === 0 && this.missed) {
					this.missed = false;
					// The plugin off: nothing is read any more (итоговая проверка 2, Д1).
					if (!this.stopped) this.onMissed?.();
				}
			});
		return this.chain;
	}

	/**
	 * One try of a write. The file is read right before it (Codex 0.4.0, п. 2): when another device changed it since this
	 * store last saw it, its settings are kept and only what was changed here goes on top. The write itself goes over that
	 * very text only (adapter.process: plan v4, 2.1); a text changed meanwhile makes the write read it again. This narrows
	 * the time a write of another device can be lost to the moment inside Obsidian's process (Р4).
	 */
	private async writeOnce(attempt: number, st: { taken: boolean }): Promise<"again" | "done"> {
		// An earlier write already took every change: nothing to write, the disk is not touched (итоговая проверка, И3).
		if (this.touched.size === 0) {
			this.dirty = false;
			if (this.timer !== null) window.clearTimeout(this.timer);
			this.timer = null;
			return "done";
		}
		// The file became one we may not write while this write waited in the chain (checked, damaged, unreadable, newer):
		// the change waits, its marks stay (круг 2, Б5).
		if (!this.canWrite) {
			this.dirty = true;
			return "done";
		}
		let text: string | null;
		try {
			text = await this.readText();
		} catch {
			// Could not be read at all: the file may be fine, so nothing is written over it; the change waits and the file is
			// read again shortly (Codex 15.12, п. 3; DeepSeek 15.12 повторно, п. 9). The line shows at once (круг 2, П5).
			this.dirty = true;
			this.writeFailed = true;
			this.readFailed();
			return "done";
		}
		this.readOk();
		if (text === null) {
			// The file was removed since it was read: taken as no file, as before 0.9.1 (only what was changed here stays).
			if (typeof this.lastSeen === "string") {
				this.shared = mergeTouched(emptyShared(), this.shared, this.touched);
				this.lastSeen = null;
				this.ours = [];
				this.status = "empty";
				st.taken = true;
			}
			// No file: made new, only while there is still none (plan v4, 2.2).
			const out = this.snapshot();
			const sent = this.sendTouched();
			let made: boolean;
			const carry = this.carry(sent);
			try {
				made = await this.host.create(out);
			} catch (e) {
				for (const k of sent) this.touched.add(k);
				throw e;
			} finally {
				carry();
			}
			if (!made) {
				for (const k of sent) this.touched.add(k);
				return this.putOff(attempt);
			}
			this.wrote(out);
			return "done";
		}
		const r = parseText(text);
		if (r.status === "broken") {
			// Never written over on its own (9.3 п. 1): checked first, the change waits here (plan v4, 2.3).
			this.dirty = true;
			if (!(this.status === "broken" && text === this.brokenText)) this.check(text);
			return "done";
		}
		// The read right before a write is the disk itself, and the write goes only over this very text: any text but the
		// last one seen is a change from outside, an earlier write of ours put back by Sync too (круг 2, Б3 п. 1).
		const fresh = text !== this.lastSeen;
		if (fresh) {
			// Another device's file: its settings are kept, only what was changed here goes on top. A whole file loaded here
			// stays as loaded (mergeTouched keeps it) and goes over this file only after this file's own copy (below).
			this.shared = mergeTouched(r.data, this.shared, this.touched);
			this.ours = [];
			st.taken = true;
		}
		this.lastSeen = text;
		this.status = r.status;
		this.beforeUnreadable = null;
		// Newer than this plugin: never written over, even when it is the very file seen before (Codex 0.9.1, п. 1).
		if (r.status === "newer") {
			this.dirty = true;
			return "done";
		}
		if (this.touched.has("*") && this.importBase !== text) {
			// A whole loaded file goes only over the file whose copy was made; this one (Sync after the copy) is copied first,
			// and the copy counts only when the file did not change while it was made. No copy: the load is dropped and the
			// file is taken (plan v5, 2.C).
			let name: string | null;
			try {
				name = await this.host.keep("data.before-load", text);
			} catch {
				name = null;
			}
			let now: string | null | undefined;
			try {
				now = await this.readText();
			} catch {
				now = undefined;
			}
			// Changed again while it was copied: read again (the copy, made or not, is of a file that is gone).
			if (now !== text) return this.putOff(attempt);
			if (name === null) {
				// The load is dropped and the file taken; what the person changed here after the load stays on top and is
				// written over it (Codex, ревью кода 0.9.1, п. 2).
				// What was changed before the load (and between loads) goes under what was changed after it (круг 2, Б4 п. 3).
				const post = new Set([...this.touched].filter((k) => k !== "*"));
				const pre = this.preImport;
				const under = pre ? mergeTouched(r.data, pre.data, pre.marks) : r.data;
				this.shared = mergeTouched(under, this.shared, post);
				this.touched = new Set([...(pre?.marks ?? []), ...post]);
				this.preImport = null;
				this.importBase = undefined;
				this.importLost = true;
				st.taken = true;
				if (!this.touched.size) return "done";
				this.dirty = true;
				return "again";
			}
			this.importBase = text;
		}
		const out = this.snapshot();
		const sent = this.sendTouched();
		const carry = this.carry(sent);
		try {
			await this.host.writeOver(text, out);
		} catch (e) {
			for (const k of sent) this.touched.add(k);
			// The file changed or went away right before the write: read again (no error: plan v4, 2.1).
			if (isChanged(e) || isNoFile(e)) return this.putOff(attempt);
			throw e;
		} finally {
			carry();
		}
		this.wrote(out);
		return "done";
	}

	private snapshot(): string {
		return textOf(JSON.parse(JSON.stringify(this.shared)) as SharedData);
	}

	/** A write carrying changes of the person is on its way until the function given back is called (итоговая проверка, И13). */
	private carry(sent: string[]): () => void {
		if (!sent.length) return () => undefined;
		this.carrying++;
		let done = false;
		return () => {
			if (done) return;
			done = true;
			this.carrying--;
		};
	}

	/** The marks of what this write carries: taken off now, put back if the write does not happen. */
	private sendTouched(): string[] {
		const sent = [...this.touched];
		this.touched.clear();
		return sent;
	}

	/** Our write is in the file. */
	private wrote(text: string): void {
		this.lastSeen = text;
		this.ours = [...this.ours.slice(-7), text];
		this.putOffs = 0;
		this.writeFailed = false;
		this.stopConfirm();
		if (this.status === "empty") this.status = "ok";
		if (!this.touched.has("*")) {
			this.importBase = undefined;
			this.preImport = null;
		}
		// Nothing changed since this write took its marks: nothing waits (DeepSeek, круг 2, п. 5).
		if (this.touched.size === 0) {
			this.dirty = false;
			if (this.timer !== null) window.clearTimeout(this.timer);
			this.timer = null;
		}
	}

	/** The file kept changing: read again; still changing after a few reads, the write waits 2 s and is tried again, longer
	 *  each time, so it is never made over a file that was not read. */
	private putOff(attempt: number): "again" | "done" {
		if (attempt < WRITE_TRIES) return "again";
		this.dirty = true;
		if (!this.stopped) {
			if (this.timer) window.clearTimeout(this.timer);
			const ms = Math.min(30000, 2000 * 2 ** Math.min(this.putOffs, 4));
			this.putOffs++;
			this.timer = window.setTimeout(() => void this.flush(), ms);
		}
		return "done";
	}

	/**
	 * «Записать настройки заново» (plan v4, 2.5): the settings as they are here (our advice and the changes made here) go
	 * over the damaged file whose copy was made — only while it is still that very text (adapter.process). Any change of the
	 * file takes the button away, and the file is looked at again; it is never tried again on its own (plan v5, 2.A).
	 * "ok" written; "changed" the file is another one now; "locked" the button cannot work now; "failed" the write failed.
	 */
	rewriteBroken(): Promise<"ok" | "changed" | "locked" | "failed"> {
		const run = this.chain.then(async (): Promise<"ok" | "changed" | "locked" | "failed"> => {
			if (!this.canRewrite || this.brokenText === null) return "locked";
			const base = this.brokenText;
			this.writing++;
			this.writes++;
			try {
				let now: string | null;
				try {
					now = await this.readText();
				} catch {
					return "failed";
				}
				if (now !== base) {
					if (this.seeText(now)) this.onTaken?.();
					return "changed";
				}
				// What this write carries; a change made while it is on its way stays waiting and is written after it
				// (Codex, ревью кода 0.9.1, п. 1).
				const out = this.snapshot();
				const sent = this.sendTouched();
				const wasDirty = this.dirty;
				this.dirty = false;
				const carry = this.carry(sent);
				try {
					await this.host.writeOver(base, out);
				} catch (e) {
					carry();
					for (const k of sent) this.touched.add(k);
					if (wasDirty) this.dirty = true;
					if (!isChanged(e) && !isNoFile(e)) {
						// One notice only: the button's own result (круг 2, П5).
						console.error("Lucent Glass Studio: write again", e);
						return "failed";
					}
					// The file is not the copied one any more: the button goes at once, whatever is read next (plan v5, 2.A;
					// Codex, ревью кода 0.9.1, п. 6).
					this.brokenText = null;
					this.copyName = null;
					let after: string | null;
					try {
						after = await this.readText();
					} catch {
						this.check(base);
						return "changed";
					}
					if (this.seeText(after)) this.onTaken?.();
					return "changed";
				}
				carry();
				this.status = "ok";
				this.brokenText = null;
				this.copyName = null;
				this.copyFailed = false;
				this.wrote(out);
				this.finishPending();
				return "ok";
			} finally {
				this.writing--;
				this.notify();
				if (this.writing === 0 && this.missed) {
					this.missed = false;
					// The plugin off: nothing is read any more (итоговая проверка 2, Д1).
					if (!this.stopped) this.onMissed?.();
				}
			}
		});
		this.chain = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	private saveLocalNow(): void {
		this.host.saveLocal(LOCAL_KEY, this.local);
	}
}

/**
 * Pure: the file from another device with the person's not yet written changes of this device on top (loadExternal).
 * A key that is gone here (a value given back to our advice) is removed there too. "*" (a whole file loaded) keeps
 * this device's settings as they are.
 */
export function mergeTouched(theirs: SharedData, mine: SharedData, touched: ReadonlySet<string>): SharedData {
	if (touched.has("*")) return mine;
	const out = JSON.parse(JSON.stringify(theirs)) as SharedData;
	const put = (to: Record<string, unknown>, from: Record<string, unknown>, id: string) => {
		if (Object.prototype.hasOwnProperty.call(from, id)) to[id] = from[id];
		else delete to[id];
	};
	for (const k of touched) {
		const at = k.indexOf(":");
		const where = k.slice(0, at);
		const id = k.slice(at + 1);
		if (where === "c") put(out.common, mine.common, id);
		else if (where === "dark" || where === "light") {
			if (id === "view") out[where].view = mine[where].view;
			else put(out[where].values, mine[where].values, id);
		}
	}
	return out;
}

/** Every shared setting the current table knows, for checks. */
export const KNOWN_IDS: readonly string[] = SETTINGS.map((s) => s.id);
