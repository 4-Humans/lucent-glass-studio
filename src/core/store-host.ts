/**
 * The store's host on Obsidian's file adapter (data.json next to the plugin), kept apart from main.ts so tests can use it
 * with a fake adapter (круг 2, Б7). It does not import «obsidian»: normalizePath comes from the caller.
 */
import { FileChanged, NoFile, type StoreHost } from "./store";

/** The few calls of Obsidian's DataAdapter the host uses. */
export interface FileAdapter {
	exists(path: string): Promise<boolean>;
	read(path: string): Promise<string>;
	write(path: string, data: string): Promise<void>;
	process(path: string, fn: (data: string) => string): Promise<string>;
}

export interface StoreHostParts {
	adapter: FileAdapter;
	/** The plugin's folder (manifest.dir). */
	dir: string;
	normalizePath: (p: string) => string;
	loadLocal: (key: string) => unknown;
	saveLocal: (key: string, data: unknown) => void;
}

export function makeStoreHost(p: StoreHostParts): StoreHost {
	const { adapter, normalizePath } = p;
	const file = normalizePath(`${p.dir}/data.json`);
	/**
	 * The error says the file is not there, and the file is indeed not there. An error with a code is believed only for
	 * ENOENT; without a code only its message «ENOENT» / «no such file» counts. Any other error, or a file that is still
	 * there, or exists() failing itself, stays an error: a file that cannot be read is never taken for «no file» and written
	 * over (круг 2, Б7).
	 */
	const missing = async (e: unknown): Promise<boolean> => {
		const x = e as { code?: unknown; message?: unknown } | null;
		const says =
			x?.code !== undefined && x?.code !== null ? x.code === "ENOENT" : typeof x?.message === "string" && /ENOENT|no such file/i.test(x.message);
		if (!says) return false;
		try {
			return (await adapter.exists(file)) === false;
		} catch {
			return false;
		}
	};
	return {
		// The raw text, read by us: a damaged file must be seen as damaged, never taken for "no file" and written over.
		read: async () => {
			if (!(await adapter.exists(file))) return null;
			// Removed between the two calls (Sync, the person): no file, not a file that cannot be read (DeepSeek, ревью кода
			// 0.9.1, п. 3).
			try {
				return await adapter.read(file);
			} catch (e) {
				if (await missing(e)) return null;
				throw e;
			}
		},
		// The check and the write in one step (adapter.process): only over the very text that was read (plan v4, 2.1).
		// Stand 15.12 (2.E): with no file process throws ENOENT and makes none; our exception from inside comes out as it is.
		writeOver: async (base, text) => {
			if (!(await adapter.exists(file))) throw new NoFile();
			try {
				await adapter.process(file, (now) => {
					if (now !== base) throw new FileChanged();
					return text;
				});
			} catch (e) {
				if (e instanceof FileChanged || (e as { name?: unknown } | null)?.name === "FileChanged") throw new FileChanged();
				if (await missing(e)) throw new NoFile();
				throw e;
			}
		},
		// No file yet: made only while there is still none (plan v4, 2.2; what is left between the two calls is Р4).
		create: async (text) => {
			if (await adapter.exists(file)) return false;
			await adapter.write(file, text);
			return true;
		},
		// A copy of exactly this text next to data.json under a name of its own: date and time to the second and a random
		// ending, so a copy made by another device never has the same name; read back and compared (plan v4, 2.4).
		keep: async (prefix, text) => {
			const d = new Date();
			const two = (n: number) => String(n).padStart(2, "0");
			const at = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
			for (let n = 0; ; n++) {
				const name = `${prefix}-${at}-${Math.random().toString(36).slice(2, 8)}.json`;
				const to = normalizePath(`${p.dir}/${name}`);
				if (await adapter.exists(to)) {
					if (n >= 5) throw new Error("no free name for the copy");
					continue;
				}
				await adapter.write(to, text);
				if ((await adapter.read(to)) !== text) throw new Error("the copy is not the same text");
				return name;
			}
		},
		loadLocal: p.loadLocal,
		saveLocal: p.saveLocal,
	};
}
