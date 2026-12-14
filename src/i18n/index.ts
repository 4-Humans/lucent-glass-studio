import { getLanguage } from "obsidian";
import { en, type Strings, type TextKey } from "./en";
import { ru } from "./ru";

export type { TextKey };

/** Obsidian language codes, lower case. A new language is a new file here; the code does not change. */
const LOCALES: Record<string, Strings> = { en, ru };

let current: Strings = en;

export function initTexts(): void {
	let lang = "en";
	try {
		lang = getLanguage() || "en";
	} catch {
		// Older Obsidian without getLanguage(): English.
	}
	const code = lang.toLowerCase().replace("_", "-");
	current = LOCALES[code] ?? LOCALES[code.split("-")[0] ?? "en"] ?? en;
}

/** Text by key with {name} placeholders filled in. */
export function t(key: TextKey, vars?: Record<string, string>): string {
	let s: string = current[key] ?? en[key] ?? key;
	if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
	return s;
}

/** For tests: every language has every key. */
export const ALL_LOCALES = LOCALES;
