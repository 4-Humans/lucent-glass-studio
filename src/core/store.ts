/**
 * Settings storage ("Устройство плагина.md", 9.3 п. 1).
 * - Shared settings live in data.json and travel with the vault (Sync, Git, iCloud): Р2.
 * - Only what the person changed is kept; everything else is our advice: Р1.
 * - Device-only settings (economy mode, "first run done") live in app.saveLocalStorage.
 * - Writes are queued and debounced; a broken or newer file is never overwritten on its own.
 */
import { ADVICE_VIEW, isViewOfSide, type Side, type ViewId } from "./views";
import { SETTINGS, settingById, validValue } from "./registry";

export const SCHEMA = 1;
export const LOCAL_SCHEMA = 1;
const LOCAL_KEY = "lucent-glass-studio";

export interface SideData {
	view: ViewId;
	/** Only the numbers the person changed (Р1). */
	values: Record<string, unknown>;
}

export interface SharedData {
	schema: number;
	common: Record<string, unknown>;
	dark: SideData;
	light: SideData;
	/** Keys this version does not know: kept as they are, never dropped (newer file read by an older plugin). */
	[extra: string]: unknown;
}

export interface LocalData {
	schema: number;
	firstRunDone: boolean;
	values: Record<string, unknown>;
}

/** "unreadable": the file is there but could not be read at all (not the same as a file that is read and is not JSON). */
export type LoadStatus = "ok" | "empty" | "broken" | "newer" | "unreadable";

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

/** Bring stored values into shape: unknown ids are kept, known ones must fit their setting. */
function cleanValues(raw: unknown, scope: "common" | "side"): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (!isObj(raw)) return out;
	for (const [id, v] of Object.entries(raw)) {
		// JSON.parse keeps «__proto__» as an ordinary key; written into a plain object it would replace its prototype and
		// slip values past validValue() (Codex 14.12, п. 4: a crafted file for «Загрузить из файла»).
		if (id === "__proto__" || id === "constructor" || id === "prototype") continue;
		const def = settingById(id);
		if (!def) {
			out[id] = v; // a setting of a newer version: keep it untouched
			continue;
		}
		if (def.scope !== scope) continue;
		const ok = validValue(def, v);
		if (ok !== undefined) out[id] = ok;
	}
	return out;
}

function cleanSide(raw: unknown, side: Side): SideData {
	const r = isObj(raw) ? raw : {};
	return { ...r, view: isViewOfSide(r.view, side) ? (r.view) : ADVICE_VIEW[side], values: cleanValues(r.values, "side") };
}

/**
 * Read data.json as Obsidian gave it (null when there is none).
 * Never throws: whatever is wrong becomes a status, and the plugin works on advice.
 */
export function parseShared(raw: unknown): { data: SharedData; status: LoadStatus } {
	if (raw === null || raw === undefined) return { data: emptyShared(), status: "empty" };
	if (!isObj(raw)) return { data: emptyShared(), status: "broken" };
	let d: Record<string, unknown> = raw;
	const from = typeof d.schema === "number" && Number.isInteger(d.schema) ? d.schema : 0;
	if (from > SCHEMA) {
		// Newer plugin wrote it (another device): read what we understand, write nothing.
		return { data: { ...(d as object), schema: from, common: cleanValues(d.common, "common"), dark: cleanSide(d.dark, "dark"), light: cleanSide(d.light, "light") }, status: "newer" };
	}
	for (let v = Math.max(0, from); v < SCHEMA; v++) d = MIGRATIONS[v](d);
	return {
		data: { ...(d as object), schema: SCHEMA, common: cleanValues(d.common, "common"), dark: cleanSide(d.dark, "dark"), light: cleanSide(d.light, "light") },
		status: "ok",
	};
}

/**
 * A saved settings file (Р6) as «Загрузить из файла» takes it: every part must be there and of its kind, so a cut or
 * hand-made file never turns into «everything back to advice» (Codex 15.12, п. 2).
 */
export function isWholeExport(raw: unknown): boolean {
	if (!isObj(raw) || raw.app !== "lucent-glass-studio") return false;
	if (typeof raw.schema !== "number" || !Number.isInteger(raw.schema) || raw.schema < 1) return false;
	if (!isObj(raw.common)) return false;
	return (["dark", "light"] as const).every((k) => {
		const side = raw[k];
		// A look this version does not know is a damaged file, not a choice (Codex 15.12 повторно, п. 8).
		return isObj(side) && typeof side.view === "string" && isViewOfSide(side.view, k) && isObj(side.values);
	});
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

/** What the store needs from Obsidian; a fake one is used in tests. */
export interface StoreHost {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	/** Keep a copy of a file that could not be read, next to data.json. */
	backupBroken(): Promise<void>;
	/** Keep a copy of data.json as it is before a saved file replaces it (Codex 15.12, п. 2). */
	backupBeforeLoad?(): Promise<void>;
	/**
	 * The file's date and size as one text ("none" when there is no file, null when it cannot be told). Two reads with
	 * the same text saw the same file: a write is made only when the file is still the one that was read, and Obsidian's
	 * report of our own write is told apart from a write of another device by it (Codex and DeepSeek 15.12, п. 1, 4).
	 */
	stamp?(): Promise<string | null>;
	loadLocal(key: string): unknown;
	saveLocal(key: string, data: unknown): void;
}

/** Without the file's date (a host that cannot tell it): how long after a write of ours the same text coming back is taken
 *  for Obsidian's echo of it (stand: 0,3–0,5 s). */
const ECHO_MS = 5000;

/** How many times a write reads the file again when it changed between the read and the write. */
const WRITE_TRIES = 3;

/** The file could be read, but it is not JSON: broken. Anything else that stops the read: unreadable (Codex 15.12, п. 3). */
function isBrokenText(e: unknown): boolean {
	return e instanceof SyntaxError;
}

export class Store {
	shared: SharedData = emptyShared();
	local: LocalData = parseLocal(null);
	status: LoadStatus = "empty";
	private timer: number | null = null;
	/** The plugin is unloading: nothing new is queued (the write already asked for still runs). */
	private stopped = false;
	private chain: Promise<void> = Promise.resolve();
	private dirty = false;
	/** A copy of a broken file was made: after that, a change the person makes may write a new file. */
	private backedUp = false;
	/** The date and size of the broken file that was copied: only that file may be written over (Codex 15.12, п. 3). */
	private backedUpStamp: string | null = null;
	/** The text of data.json as this store last saw it (read or written), how many writes are on their way and how many
	 *  were started (see loadExternal). */
	private lastSeen: string | null = null;
	/** The texts of the last writes of this store. Obsidian reports each write back a moment later, and two quick writes
	 *  come back one after the other: the first one's echo is not a change from outside (stand 14.12, sets reverted). */
	private ours: { text: string; at: number; stamp: string | null }[] = [];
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

	constructor(private host: StoreHost, private delay = 400) {}

	/** Writing is off while the file is broken, unreadable or newer than this plugin (9.3 п. 1). */
	get canWrite(): boolean {
		return this.status === "ok" || this.status === "empty";
	}

	/** A change the person makes now would be written: also a broken file whose copy is safe. */
	get willWrite(): boolean {
		return this.canWrite || (this.status === "broken" && this.backedUp);
	}

	private async stampNow(): Promise<string | null> {
		if (!this.host.stamp) return null;
		try {
			return await this.host.stamp();
		} catch {
			return null;
		}
	}

	/** Copy a broken file; the copy counts for this very file only. */
	private async backup(stamp: string | null): Promise<void> {
		this.backedUp = false;
		this.backedUpStamp = null;
		try {
			await this.host.backupBroken();
			// The file changed while it was copied: the copy may be of another file, so it does not count.
			const after = await this.stampNow();
			if (stamp !== null && after !== stamp) return;
			this.backedUp = true;
			this.backedUpStamp = stamp;
		} catch {
			// The copy is a courtesy; the original file stays untouched either way.
		}
	}

	/** After flush(): the change is not in data.json (it cannot be written here, or the write failed). */
	get unsaved(): boolean {
		return this.dirty || !this.canWrite;
	}

	async load(): Promise<void> {
		const stamp = await this.stampNow();
		let raw: unknown;
		let failed: LoadStatus | null = null;
		try {
			raw = await this.host.loadData();
		} catch (e) {
			failed = isBrokenText(e) ? "broken" : "unreadable";
		}
		const r = failed ? { data: emptyShared(), status: failed } : parseShared(raw);
		this.lastSeen = failed ? null : JSON.stringify(raw ?? null);
		this.shared = r.data;
		this.status = r.status;
		this.backedUp = false;
		this.backedUpStamp = null;
		if (this.status === "broken") await this.backup(stamp);
		this.local = parseLocal(this.host.loadLocal(LOCAL_KEY));
	}

	/**
	 * data.json changed on disk. Obsidian 1.15 also calls this 0,3–0,5 s after the plugin's own write (stand 13.12: the look
	 * chosen right after a write went back to the one before). So the file is read only when no change of ours waits or
	 * is being written (ours goes to the file and wins), and taken only when it is not the file this store wrote itself.
	 * True when something new was taken.
	 */
	async loadExternal(): Promise<boolean> {
		// A write of ours is on its way: the file is read when it is done (the change may be ours, or not).
		if (this.writing > 0) {
			this.missed = true;
			return false;
		}
		const started = this.writes;
		const read = ++this.reads;
		const stamp = await this.stampNow();
		let raw: unknown;
		try {
			raw = await this.host.loadData();
		} catch {
			return false;
		}
		// A newer read started meanwhile: it is the one that counts (two reads may end in the other order).
		if (read !== this.reads) return false;
		if (this.writing > 0) {
			this.missed = true;
			return false;
		}
		// A write started and ended while the file was read (Codex 0.4.0, п. 1): what was read may be older than it. Read again.
		if (this.writes !== started) return this.loadExternal();
		const text = JSON.stringify(raw ?? null);
		if (text === this.lastSeen || this.isEcho(text, stamp)) return false;
		const r = parseShared(raw);
		if (r.status === "broken") return false;
		// The file as it is now: the same file coming again is not taken twice, an older one coming back is (Codex 0.4.0, п. 3).
		this.lastSeen = text;
		this.ours = [];
		this.backedUp = false;
		this.backedUpStamp = null;
		/* Step 6 (Codex 14.12, п. 6): a file from another device (Sync) is taken, and what the person changed here and
		   has not written yet goes on top of it, setting by setting; it is written as usual. Before, the file was not
		   read while a change waited, and the next write put the whole old state over the other device's. */
		const mine = this.shared;
		const pending = this.dirty || this.timer !== null;
		this.shared = r.data;
		this.status = r.status;
		if (pending) this.shared = mergeTouched(this.shared, mine, this.touched);
		// Nothing of ours waits: what was marked as changed here is in the file already, and a «*» of a load that was
		// never written must not make a later change replace the whole file (Codex 15.12, п. 5).
		else this.touched.clear();
		this.local = parseLocal(this.host.loadLocal(LOCAL_KEY));
		return true;
	}

	/**
	 * The file is one of our own writes: Obsidian reporting it back, not a change from outside. With the file's date the
	 * file must still be one of our writes (another device writing the text of an older write of ours again is a change
	 * and is taken: Codex and DeepSeek 15.12, п. 4; a read that came back with the text of our write before the last one
	 * while the file is our last one is an echo, stand 14.12); without the date, the same text within a few seconds.
	 */
	private isEcho(text: string, stamp: string | null): boolean {
		if (stamp !== null) return this.ours.some((o) => o.stamp === stamp) && this.ours.some((o) => o.text === text);
		const now = Date.now();
		return this.ours.some((o) => o.text === text && now - o.at < ECHO_MS);
	}

	// ---- values ----

	/** The stored value, or undefined when the person never changed it (then advice applies). */
	stored(id: string, side: Side): unknown {
		const def = settingById(id);
		if (!def) return undefined;
		if (def.scope === "local") return this.local.values[id];
		if (def.scope === "common") return this.shared.common[id];
		return this.shared[side].values[id];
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

	view(side: Side): ViewId {
		return this.shared[side].view;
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

	/** Everything that is kept, settings of newer versions too (DeepSeek 15.12, п. 15). */
	exportJson(): string {
		return JSON.stringify({ app: "lucent-glass-studio", ...this.shared }, null, "\t");
	}

	/**
	 * Replace the shared settings with a saved file. "bad": not a whole file of ours; "newer": of a newer plugin;
	 * "locked": the settings cannot be written here now (newer, unreadable or broken file without a copy), so nothing
	 * changes even in memory (Codex 15.12, п. 5); "nocopy": the copy of the settings as they are could not be made.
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
		if (!this.willWrite || this.stopped) return "locked";
		if (this.host.backupBeforeLoad) {
			try {
				await this.host.backupBeforeLoad();
			} catch {
				return "nocopy";
			}
			// The plugin went away or the file became one we may not write while the copy was made (Codex 15.12 повторно, п. 3).
			if (!this.willWrite || this.stopped) return "locked";
		}
		const { app: _app, ...rest } = r.data as SharedData & { app?: unknown };
		void _app;
		this.shared = rest;
		this.touched.add("*");
		if (this.status === "empty") this.status = "ok";
		this.queue();
		return "ok";
	}

	// ---- writing ----

	/** Unloading: the write asked for goes on, nothing new is queued after it. */
	stop(): void {
		this.stopped = true;
	}

	private queue(): void {
		if (this.stopped) return;
		// A broken file is never overwritten on its own; a change the person makes writes, once its copy is safe.
		if (this.status === "broken" && this.backedUp) this.status = "ok";
		if (!this.canWrite) return;
		this.dirty = true;
		if (this.timer) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => void this.flush(), this.delay);
	}

	/** Write now (on slider release, when settings close, on unload). Writes never overlap. */
	flush(): Promise<void> {
		if (this.timer) {
			window.clearTimeout(this.timer);
			this.timer = null;
		}
		if (!this.dirty || !this.canWrite) return this.chain;
		this.dirty = false;
		this.writing++;
		this.writes++;
		const st = { taken: false };
		this.chain = this.chain
			.then(async () => {
				for (let attempt = 1; (await this.writeOnce(attempt, st)) === "again"; attempt++);
			})
			.catch((e: unknown) => {
				// Keep the change for the next try and tell the person once (9.3 п. 1). The marks went back in writeOnce.
				this.dirty = true;
				this.onWriteError?.(e);
			})
			.finally(() => {
				this.writing--;
				if (st.taken) {
					this.local = parseLocal(this.host.loadLocal(LOCAL_KEY));
					this.onTaken?.();
				}
				if (this.writing === 0 && this.missed) {
					this.missed = false;
					this.onMissed?.();
				}
			});
		return this.chain;
	}

	/**
	 * One try of a write. The file is read right before it (Codex 0.4.0, п. 2): when another device changed it since this
	 * store last saw it, its settings are kept and only what was changed here goes on top. Then, right before the write,
	 * the file's date must still be the one that was read; when it is not, the file is read again (Codex and DeepSeek
	 * 15.12, п. 1: this narrows the time a write of another device can be lost to the moment of the write itself, which
	 * Obsidian gives no way to close).
	 */
	private async writeOnce(attempt: number, st: { taken: boolean }): Promise<"again" | "done"> {
		const stamp = await this.stampNow();
		let raw: unknown;
		let failed: LoadStatus | null = null;
		try {
			raw = await this.host.loadData();
		} catch (e) {
			failed = isBrokenText(e) ? "broken" : "unreadable";
		}
		// Could not be read at all: the file may be fine, so nothing is written over it; the change waits (Codex 15.12, п. 3).
		if (failed === "unreadable") {
			this.dirty = true;
			return "done";
		}
		const text = failed ? null : JSON.stringify(raw ?? null);
		const isBroken = failed === "broken" || parseShared(raw).status === "broken";
		// A broken file whose copy was made: the person's change may go over it, if it is still that very file.
		const overBroken = isBroken && this.backedUp && (stamp === null || stamp === this.backedUpStamp);
		if (!overBroken && (isBroken || (text !== this.lastSeen && !this.isEcho(text ?? "", stamp)))) {
			const r = isBroken ? { data: emptyShared(), status: "broken" as LoadStatus } : parseShared(raw);
			if (r.status === "broken" || r.status === "newer") {
				// Never write over a broken file or one of a newer version (9.3 п. 1): the change waits here.
				this.status = r.status;
				this.dirty = true;
				this.lastSeen = text;
				if (r.status === "broken") await this.backup(stamp);
				else {
					this.backedUp = false;
					this.backedUpStamp = null;
				}
				return "done";
			}
			this.shared = mergeTouched(r.data, this.shared, this.touched);
			this.status = r.status;
			this.lastSeen = text;
			this.ours = [];
			this.backedUp = false;
			this.backedUpStamp = null;
			st.taken = true;
		}
		if (!this.canWrite && !overBroken) {
			this.dirty = true;
			return "done";
		}
		// The file changed since it was read: read it again; still changing after a few reads, the write waits 2 s and is
		// tried again, so it is never made over a file that was not read (Codex 15.12 повторно, п. 1).
		if (stamp !== null && (await this.stampNow()) !== stamp) {
			if (attempt < WRITE_TRIES) return "again";
			this.dirty = true;
			if (!this.stopped) {
				if (this.timer) window.clearTimeout(this.timer);
				this.timer = window.setTimeout(() => void this.flush(), 2000);
			}
			return "done";
		}
		const snapshot = JSON.parse(JSON.stringify(this.shared)) as SharedData;
		const sent = [...this.touched];
		this.touched.clear();
		try {
			await this.host.saveData(snapshot);
		} catch (e) {
			for (const k of sent) this.touched.add(k);
			throw e;
		}
		if (overBroken) this.status = "ok";
		this.lastSeen = JSON.stringify(snapshot);
		// The copy was of the broken file that is now written over: a file broken again later gets a copy of its own.
		this.backedUp = false;
		this.backedUpStamp = null;
		this.ours = [...this.ours.slice(-7), { text: this.lastSeen, at: Date.now(), stamp: await this.stampNow() }];
		return "done";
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
