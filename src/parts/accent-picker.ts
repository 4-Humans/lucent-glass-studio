/**
 * Part «Окно акцентного цвета» (was the trial insert phone-accent-picker.js, 08.12 20:30, computer п. 23, phone by the same
 * code). Phone, tablet, computer: the main window and the separate settings window alike.
 *
 * Settings → «Оформление» → «Акцентный цвет» → a click (tap) on the colour circle opens our own popup instead of the
 * system colour dialog. The look was approved by the owner 08.12 20:18, one tile, the same everywhere:
 *  • on top the ready colours (PRESETS): the theme's blue (the default), red, green, yellow, black, grey, Obsidian violet.
 *    A ready colour sets the theme's class lg-ac-* (own shades for the dark and the light theme) and drops Obsidian's own
 *    colour by its own reset button (hidden by the theme, lg-251); Obsidian violet has no class;
 *  • under them the field «lighter/darker, more/less saturated» and the hue strip;
 *  • the switch «HEX | RGB»: one code field or three boxes R, G, B (0–255); the mode is remembered;
 *  • everything is linked and the accent changes at once; Obsidian's setting is written once, when the popup closes.
 * The popup closes by a tap outside (the tap goes no further), Esc, or a second click on the circle. It stands under the
 * circle (no room: above it), not past the edges or the keyboard; in landscape on the phone and the tablet it is two
 * columns beside the circle (lg-290). Opening 350 ms, closing 250 ms (the theme's --lg-fold-in / --lg-fold-out);
 * «Меньше движения»: at once. The whole look is in the theme (lg-273, lg-290); the part builds the markup and keeps
 * the values.
 *
 * Differences from the insert: none in behaviour. The markup is built without innerHTML; inline values go through
 * setCssProps (scrolling inside by the class lgs-cp-scroll); the HEX/RGB mode is kept by app.saveLocalStorage (the insert's old key is read once).
 */
import { Scope } from "obsidian";
import { Part, asElement, asHTMLElement, elIn, type Where } from "../core/part";

type HSL = [number, number, number];
type RGB = [number, number, number];

/** The ready colours: [name, theme class letter ('' = no class, Obsidian's own), dark theme H/S/L, light theme H/S/L]; the numbers are those of lg-step6.css (rounds 16–19). */
export const PRESETS: ReadonlyArray<readonly [string, string, HSL, HSL]> = [
	["Голубой (цвет темы)", "a", [212, 96, 57], [213, 92, 46]],
	["Красный", "r", [354, 100, 62], [352, 90, 48]],
	["Зелёный", "g", [135, 63, 50], [139, 80, 32]],
	["Жёлтый", "y", [50, 100, 52], [49, 100, 46.5]],
	["Чёрный", "k", [220, 10, 7], [220, 10, 7]],
	["Серый", "s", [220, 6, 62], [220, 6, 42]],
	["Фиолетовый Obsidian", "", [258, 88, 66], [258, 88, 66]],
];
const AC = PRESETS.map((p) => p[1])
	.filter(Boolean)
	.map((c) => "lg-ac-" + c);

/* ---------- colour (pure) ---------- */
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** "#3d8cf5", "3D8CF5" or "#38f" → [r, g, b]; anything else → null. */
export function hex2rgb(hex: unknown): RGB | null {
	let h = (typeof hex === "string" ? hex : "")
		.trim()
		.replace(/^#/, "");
	if (/^[0-9a-f]{3}$/i.test(h))
		h = h
			.split("")
			.map((c) => c + c)
			.join("");
	if (!/^[0-9a-f]{6}$/i.test(h)) return null;
	return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
}

export function rgb2hex(c: readonly number[]): string {
	return (
		"#" +
		c
			.map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, "0"))
			.join("")
			.toUpperCase()
	);
}

export function hsl2rgb(h: number, s: number, l: number): RGB {
	s /= 100;
	l /= 100;
	const k = (n: number) => (n + h / 30) % 12;
	const a = s * Math.min(l, 1 - l);
	const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
	return [f(0) * 255, f(8) * 255, f(4) * 255];
}

export function hsv2rgb(h: number, s: number, v: number): RGB {
	const f = (n: number) => {
		const k = (n + h / 60) % 6;
		return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
	};
	return [f(5) * 255, f(3) * 255, f(1) * 255];
}

function hueOf(r: number, g: number, b: number, M: number, d: number): number {
	if (!d) return 0;
	let h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
	h *= 60;
	return h < 0 ? h + 360 : h;
}

export function rgb2hsv([r, g, b]: readonly number[]): [number, number, number] {
	r /= 255;
	g /= 255;
	b /= 255;
	const M = Math.max(r, g, b),
		m = Math.min(r, g, b),
		d = M - m;
	return [hueOf(r, g, b, M, d), M ? d / M : 0, M];
}

/** Obsidian's --accent-h/-s/-l of a colour: hue to 0.1°, saturation and lightness to 0.1 %. */
export function rgb2hsl([r, g, b]: readonly number[]): HSL {
	r /= 255;
	g /= 255;
	b /= 255;
	const M = Math.max(r, g, b),
		m = Math.min(r, g, b),
		d = M - m,
		l = (M + m) / 2;
	const h = hueOf(r, g, b, M, d);
	const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
	return [Math.round(h * 10) / 10, Math.round(s * 1000) / 10, Math.round(l * 1000) / 10];
}

/* ---------- Obsidian's inner API, as the insert used it ---------- */
interface WindowStack {
	scope: Scope;
	prevScopes: Scope[];
}
interface AppInner {
	setting?: { activeTab?: { id?: string } | null; modalEl?: HTMLElement };
	vault: { getConfig(k: string): unknown; setConfig(k: string, v: unknown): void };
	updateAccentColor?: () => void;
	keymap: { getWindowStack?: (w: Window) => WindowStack; popScope(s: Scope): void };
	workspace: { containerEl?: HTMLElement; floatingSplit?: { children?: Array<{ doc?: Document }> }; trigger(name: string): void };
	loadLocalStorage(k: string): unknown;
	saveLocalStorage(k: string, v: unknown): void;
}

const MODE_KEY = "lg-cp-mode";

export class AccentPicker extends Part {
	readonly id = "accent-picker";
	readonly where: Where = "all";

	protected onDoc(D: Document, undo: (fn: () => void) => void): void {
		const W0 = D.defaultView;
		if (!W0) return;
		const W = W0;
		const app = this.ctx.app as unknown as AppInner;

		/* ---------- windows and the accent row ---------- */
		const mainDoc = () => app.workspace.containerEl?.ownerDocument ?? D;
		const docs = (): Document[] => {
			const s = new Set<Document>([mainDoc(), D]);
			try {
				for (const w of app.workspace.floatingSplit?.children ?? []) if (w.doc) s.add(w.doc);
			} catch {
				/* no pop-outs */
			}
			const sd = app.setting?.modalEl?.ownerDocument;
			if (sd) s.add(sd);
			return [...s];
		};
		/* the circle of «Оформление», or ours in «Текст и цвет» (class lgs-accent-dot, step 3, owner 13.12 06:04): one setting, two entrances */
		const isOurs = (inp: Element | null) => !!inp && inp.matches("input[type=color].lgs-accent-dot");
		const isAccent = (inp: Element | null): inp is HTMLInputElement =>
			!!inp &&
			inp.matches("input[type=color]") &&
			!!inp.closest(".modal.mod-settings .vertical-tab-content") &&
			(isOurs(inp) || (app.setting?.activeTab?.id === "appearance" && !inp.matches(".lgs-dot")));
		/* Obsidian redraws the row after a reset: the circle is another element then, found again */
		const findAnchor = (): HTMLInputElement | null => {
			/* the same entrance as before: our circle when the popup was opened from it */
			const ours = !!anchor && isOurs(anchor);
			for (const i of Array.from(D.querySelectorAll(".modal.mod-settings .vertical-tab-content input[type=color]"))) if (isAccent(i) && isOurs(i) === ours) return i;
			return null;
		};
		const live = (): HTMLInputElement | null => {
			if (anchor && !anchor.isConnected) {
				const n = findAnchor();
				if (n) {
					anchor = n;
					n.classList.add("lg-cp-open");
				}
			}
			return anchor && anchor.isConnected ? anchor : null;
		};
		const dark = () => mainDoc().body.classList.contains("theme-dark");

		/* What is shown: want — '' (a ready colour, none of one's own) or '#RRGGBB'; undefined — as Obsidian's setting has it.
		   Shown at once by --accent-h/-s/-l on body of all windows; written to the setting once, on closing (Obsidian rereads
		   its file and brings the old colour back when written more often than once in 1–2 s: 5 of 11 rolled back). */
		let want: string | undefined;
		const cfg = () => String((app.vault.getConfig("accentColor") as string | null) || "").toUpperCase();
		const shown = () => (want !== undefined ? want : cfg());
		const curPreset = () => {
			if (shown()) return -1;
			const b = mainDoc().body;
			const i = PRESETS.findIndex((p) => p[1] && b.classList.contains("lg-ac-" + p[1]));
			return i >= 0 ? i : PRESETS.findIndex((p) => !p[1]);
		};
		const bodyHex = () => {
			const md = mainDoc();
			const cs = (md.defaultView ?? W).getComputedStyle(md.body),
				v = (n: string) => parseFloat(cs.getPropertyValue(n));
			return rgb2hex(hsl2rgb(v("--accent-h"), v("--accent-s"), v("--accent-l")));
		};
		const curHex = () => shown() || bodyHex();
		const show = (hx: string) => {
			want = hx;
			/* one's own colour: the kept ready colour goes back to the theme's blue (its class stays under the own colour) */
			if (hx) this.ctx.accent?.set("a");
			for (const d of docs()) {
				if (!hx) d.body.setCssProps({ "--accent-h": "", "--accent-s": "", "--accent-l": "", "--text-on-accent": "" });
				else {
					const c = hex2rgb(hx);
					if (!c) continue;
					/* one's own colour: the ready colour's class goes (owner 13.12 06:51) — after a reset of the own colour the
					   theme's blue comes back, not the ready colour chosen before. lg-ac-a (the theme's blue) stays: the own
					   colour is written over it on body itself, and the plugin keeps that class there anyway */
					d.body.classList.remove(...AC.filter((c) => c !== "lg-ac-a"));
					d.body.classList.add("lg-ac-a");
					const [h, s, l] = rgb2hsl(c);
					d.body.setCssProps({ "--accent-h": String(h), "--accent-s": s + "%", "--accent-l": l + "%" });
				}
			}
			const a = live();
			if (a) a.value = (hx || bodyHex()).toLowerCase();
		};
		/* written to Obsidian's setting by its own ways: one's own colour by the circle's change, a ready one by its reset button */
		const save = () => {
			if (want === undefined) return;
			const w = want;
			want = undefined;
			const a = live() || findAnchor();
			/* our circle in «Текст и цвет»: its row redraws its name (the ready colour or the HEX), also when only the ready colour changed */
			const tell = () => {
				if (a && isOurs(a)) a.dispatchEvent(new (a.ownerDocument.defaultView ?? W).Event("change", { bubbles: true }));
			};
			if (w === cfg()) return tell();
			const setCfg = (v: string) => {
				app.vault.setConfig("accentColor", v);
				app.updateAccentColor?.();
			};
			if (!w) {
				const b = isOurs(a) ? null : asHTMLElement(a?.parentElement?.querySelector(":scope>.extra-setting-button"));
				if (b) b.click();
				else setCfg("");
			} else if (a && !isOurs(a)) {
				/* Obsidian compares the new colour with the one on body and writes nothing when equal: the shown one goes first (same frame) */
				for (const d of docs()) d.body.setCssProps({ "--accent-h": "", "--accent-s": "", "--accent-l": "" });
				a.value = w.toLowerCase();
				a.dispatchEvent(new (a.ownerDocument.defaultView ?? W).Event("change", { bubbles: true }));
			} else setCfg(w.toLowerCase());
			try {
				app.workspace.trigger("css-change");
			} catch {
				/* nothing to tell */
			}
			tell();
		};

		/* ---------- the popup ---------- */
		let tick = 0,
			pop: HTMLElement | null = null,
			anchor: HTMLInputElement | null = null,
			st = { h: 0, s: 0, v: 0 },
			hasSt = false,
			swallow = false,
			q = 0,
			pend: string | null = null;
		let mode = (() => {
			const m = app.loadLocalStorage(MODE_KEY) ?? W.localStorage.getItem(MODE_KEY);
			return m === "rgb" ? "rgb" : "hex";
		})();

		const el = (tag: string, cls: string | null, attrs?: Record<string, string> | null, kids?: Array<Node | string>): HTMLElement => {
			const e: HTMLElement = elIn(anchor ? anchor.ownerDocument : D, tag as keyof HTMLElementTagNameMap);
			if (cls) e.className = cls;
			if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k] ?? "");
			if (kids) for (const c of kids) e.append(c);
			return e;
		};
		const build = (): HTMLElement => {
			const sw = PRESETS.map((p, i) => el("button", "lg-cp-sw", { type: "button", role: "radio", "aria-label": p[0], "data-i": String(i) }));
			const presets = el("div", "lg-cp-presets", { role: "radiogroup", "aria-label": "Готовые цвета" }, sw);
			const sv = el("div", "lg-cp-sv", { role: "slider", tabindex: "0", "aria-label": "Светлее или темнее, насыщеннее или бледнее" }, [el("i", "lg-cp-sv-dot")]);
			const hue = el("div", "lg-cp-hue", { role: "slider", tabindex: "0", "aria-label": "Оттенок", "aria-valuemin": "0", "aria-valuemax": "360" }, [el("i", "lg-cp-hue-dot")]);
			const seg = el("div", "lg-cp-seg", { role: "radiogroup", "aria-label": "Как вписать свой цвет" }, [
				el("button", "lg-cp-seg-b", { type: "button", role: "radio", "data-m": "hex", "aria-label": "Код цвета HEX" }, ["HEX"]),
				el("button", "lg-cp-seg-b", { type: "button", role: "radio", "data-m": "rgb", "aria-label": "Три числа R, G, B от 0 до 255" }, ["RGB"]),
			]);
			const inAttrs = { type: "text", autocomplete: "off", spellcheck: "false", autocapitalize: "off", enterkeyhint: "done" };
			const hex = el("label", "lg-cp-hex", null, [
				el("span", "lg-cp-pre", null, ["#"]),
				el("input", "lg-cp-field", Object.assign({ maxlength: "7", "aria-label": "Код цвета HEX, например 3D8CF5" }, inAttrs)),
			]);
			const rgb = el(
				"div",
				"lg-cp-rgb",
				null,
				["R", "G", "B"].map((n, i) =>
					el("label", "lg-cp-ch", null, [
						el("span", "lg-cp-pre", null, [n]),
						el("input", "lg-cp-field", Object.assign({ inputmode: "numeric", maxlength: "3", "data-ch": String(i), "aria-label": n + " от 0 до 255" }, inAttrs)),
					]),
				),
			);
			const p = el("div", "lg-cp", { role: "dialog", "aria-label": "Акцентный цвет" }, [presets, sv, hue, seg, el("div", "lg-cp-in", null, [hex, rgb])]);
			/* 08.12 п. 29: the mode is set before the popup goes in, or the switch's plate rides inside the opening popup */
			p.classList.toggle("is-rgb", mode === "rgb");
			for (const b of Array.from(seg.children)) {
				const on = (b as HTMLElement).dataset.m === mode;
				b.classList.toggle("is-active", on);
				b.setAttribute("aria-checked", String(on));
			}
			return p;
		};
		const one = (s: string) => asHTMLElement(pop?.querySelector(s));
		const all = (s: string) => (pop ? Array.from(pop.querySelectorAll(s)).map((e) => e as HTMLElement) : []);

		/* show the state st = {h,s,v} and the chosen ready colour */
		const paint = (skip?: "hex" | "rgb") => {
			if (!pop) return;
			const rgb = hsv2rgb(st.h, st.s, st.v),
				hx = rgb2hex(rgb);
			pop.setCssProps({ "--lg-cp-h": st.h.toFixed(1), "--lg-cp-c": hx });
			const sv = one(".lg-cp-sv"),
				hu = one(".lg-cp-hue");
			/* 09.12 09:00: the dot moves by translate, not transform (scale under the finger would stretch the shift) */
			if (sv) one(".lg-cp-sv-dot")?.setCssProps({ transform: "", translate: `${(st.s * sv.clientWidth).toFixed(1)}px ${((1 - st.v) * sv.clientHeight).toFixed(1)}px` });
			if (hu) one(".lg-cp-hue-dot")?.setCssProps({ transform: "", translate: `${((st.h / 360) * hu.clientWidth).toFixed(1)}px 0` });
			sv?.setAttribute("aria-valuetext", `насыщенность ${Math.round(st.s * 100)} %, яркость ${Math.round(st.v * 100)} %`);
			hu?.setAttribute("aria-valuenow", String(Math.round(st.h)));
			/* the field being typed in is not overwritten */
			const f = one(".lg-cp-hex input") as HTMLInputElement | null;
			if (f && !(skip === "hex" && f.ownerDocument.activeElement === f)) f.value = hx.slice(1);
			all(".lg-cp-rgb input").forEach((x, i) => {
				if (!(skip === "rgb" && x.ownerDocument.activeElement === x)) (x as HTMLInputElement).value = String(Math.round(rgb[i] ?? 0));
			});
			const pi = curPreset();
			all(".lg-cp-sw").forEach((b, i) => {
				const on = i === pi;
				b.classList.toggle("is-active", on);
				b.setAttribute("aria-checked", String(on));
			});
			all(".lg-cp-seg-b").forEach((b) => {
				const on = b.dataset.m === mode;
				b.classList.toggle("is-active", on);
				b.setAttribute("aria-checked", String(on));
			});
			pop.classList.toggle("is-rgb", mode === "rgb");
		};
		const swatches = () => {
			const dk = dark();
			all(".lg-cp-sw").forEach((b, i) => {
				const p = PRESETS[i];
				if (p) b.setCssProps({ "--lg-cp-sw": rgb2hex(hsl2rgb(...(dk ? p[2] : p[3]))) });
			});
		};
		const fromHex = (hx: string) => {
			const c = hex2rgb(hx);
			if (!c) return;
			const [h, s, v] = rgb2hsv(c);
			st = { h: s && v ? h : hasSt ? st.h : h, s: v ? s : hasSt ? st.s : s, v };
			hasSt = true;
		};
		/* one's own colour: shown not more than once a frame (now: at once) */
		const commit = (now?: boolean) => {
			pend = rgb2hex(hsv2rgb(st.h, st.s, st.v));
			const go = () => {
				q = 0;
				const hx = pend;
				pend = null;
				if (hx && hx !== shown()) show(hx);
				paint();
			};
			if (now) {
				if (q) W.cancelAnimationFrame(q);
				go();
			} else if (!q) q = W.requestAnimationFrame(go);
		};
		/* a ready colour: the theme's class (own shades for dark and light) and none of one's own */
		const preset = (i: number) => {
			const p = PRESETS[i];
			if (!p) return;
			for (const d of docs()) {
				d.body.classList.remove(...AC);
				if (p[1]) d.body.classList.add("lg-ac-" + p[1]);
			}
			/* kept by the plugin: the choice lives through a restart (owner 13.12 06:51) */
			this.ctx.accent?.set(p[1] || "obsidian");
			show("");
			fromHex(curHex());
			paint();
		};

		/* place: under the circle, by its right edge; no room — above it; not past the window's edges or the keyboard (gap 12) */
		const place = () => {
			if (!pop || !anchor) return;
			if (!live()) return close(true);
			const P = pop,
				A = anchor;
			/* 09.12 lg-290: first the usual popup (one column); wide only when it ends up beside the circle in landscape */
			P.classList.remove("lg-cp-wide");
			P.setCssProps({ height: "" });
			const d = A.ownerDocument,
				w = d.defaultView ?? W,
				r = A.getBoundingClientRect(),
				G = 12,
				vv = w.visualViewport,
				kb = parseFloat(w.getComputedStyle(d.body).getPropertyValue("--keyboard-height")) || 0,
				WW = w.innerWidth,
				H = (vv ? Math.min(w.innerHeight, vv.height + vv.offsetTop) : w.innerHeight) - (kb && vv && vv.height < w.innerHeight - kb / 2 ? 0 : kb),
				pw = P.offsetWidth;
			let ph = P.offsetHeight;
			const sc = A.closest(".vertical-tab-content");
			if (sc) {
				const s = sc.getBoundingClientRect();
				if (r.bottom < s.top || r.top > s.bottom) return close();
			}
			let x = clamp(r.right - pw, G, WW - pw - G),
				y = r.bottom + 8,
				up = false;
			P.setCssProps({ "max-height": "" });
			P.classList.remove("lgs-cp-scroll");
			const sv0 = asHTMLElement(P.querySelector(".lg-cp-sv"));
			if (sv0 && sv0.style.height) {
				sv0.setCssProps({ height: "" });
				ph = P.offsetHeight;
			}
			if (y + ph > H - G) {
				if (r.top - 8 - ph >= G) {
					y = r.top - 8 - ph;
					up = true;
				} else {
					/* 09.12 (breakage 07): no room under or over the row (the phone in landscape) — beside the circle, between the
					   bottom of the popup's header (← and ×) and the bottom of the screen with a gap of 12; still too tall — it scrolls */
					const hb = Array.from(d.querySelectorAll(".modal-close-button,.modal-setting-back-button,.modal-header"))
						.map((e) => e.getBoundingClientRect())
						.filter((b) => b.height && b.bottom < H / 2);
					const sab = parseFloat(w.getComputedStyle(d.body).getPropertyValue("--safe-area-inset-bottom")) || 0;
					const top = Math.max(G, ...hb.map((b) => b.bottom + G)),
						bot = H - G - sab,
						room = Math.max(120, bot - top);
					/* 09.12 lg-290 (owner 07:03, В1-в): in landscape on the phone and the tablet two columns on the whole height */
					if (WW > H && d.body.classList.contains("is-mobile")) {
						P.classList.add("lg-cp-wide");
						sv0?.setCssProps({ height: "" });
						P.setCssProps({ "max-height": "", height: room + "px" });
						const pw2 = P.offsetWidth;
						y = top;
						x = r.left - 8 - pw2 >= G ? r.left - 8 - pw2 : clamp(r.right - pw2, G, WW - pw2 - G);
						P.setCssProps({ left: x + "px", top: y + "px", "transform-origin": `${clamp(r.left + r.width / 2 - x, 0, pw2)}px 0` });
						return;
					}
					/* 09.12 04:20: first the field gets lower (150 → not under 90 px), only then it scrolls inside */
					if (ph > room && sv0) {
						const k = Math.max(90, sv0.offsetHeight - (ph - room));
						if (k < sv0.offsetHeight) {
							sv0.setCssProps({ height: k + "px" });
							ph = P.offsetHeight;
						}
					}
					if (ph > room) {
						P.setCssProps({ "max-height": room + "px" });
						P.classList.add("lgs-cp-scroll");
					}
					const h = Math.min(ph, room);
					y = clamp(r.top + r.height / 2 - h / 2, top, bot - h);
					if (r.left - 8 - pw >= G) x = r.left - 8 - pw;
				}
			}
			P.setCssProps({ left: x + "px", top: y + "px", "transform-origin": `${clamp(r.left + r.width / 2 - x, 0, pw)}px ${up ? "100%" : "0"}` });
		};

		const open = (inp: HTMLInputElement) => {
			anchor = inp;
			const d = inp.ownerDocument;
			const p = build();
			pop = p;
			d.body.appendChild(p);
			swatches();
			fromHex(curHex());
			p.addEventListener("click", onClick);
			p.addEventListener("pointerdown", onDown);
			p.addEventListener("input", onInput);
			p.addEventListener("keydown", onKey);
			p.addEventListener("focusout", onBlur);
			place();
			paint();
			inp.classList.add("lg-cp-open");
			scopeOn(d.defaultView ?? W);
			want = undefined;
			tick = W.setInterval(() => {
				if (pop && !live()) close(true);
			}, 400);
			W.requestAnimationFrame(() => W.requestAnimationFrame(() => pop?.classList.add("is-open")));
		};
		function close(fast?: boolean): void {
			if (!pop) return;
			if (q) commit(true);
			save();
			W.clearInterval(tick);
			const p = pop,
				a = anchor;
			pop = null;
			anchor = null;
			scopeOff();
			a?.classList.remove("lg-cp-open");
			p.classList.remove("is-open");
			p.classList.add("is-closing");
			const less = p.ownerDocument.body.classList.contains("lg-less-motion");
			if (fast || less) p.remove();
			else {
				p.addEventListener("transitionend", () => p.remove(), { once: true });
				W.setTimeout(() => p.remove(), 400);
			}
		}

		/* ---------- input ---------- */
		const onClick = (e: MouseEvent) => {
			const b = asHTMLElement(asElement(e.target)?.closest("button"));
			if (!b) return;
			if (b.classList.contains("lg-cp-sw")) return preset(+(b.dataset.i ?? -1));
			const m = b.dataset.m;
			if (m === "hex" || m === "rgb") {
				mode = m;
				app.saveLocalStorage(MODE_KEY, m);
				paint();
			}
		};
		const drag = (e: PointerEvent, area: HTMLElement) => {
			const r = area.getBoundingClientRect();
			const set = (ev: PointerEvent) => {
				const x = clamp((ev.clientX - r.left) / r.width, 0, 1),
					y = clamp((ev.clientY - r.top) / r.height, 0, 1);
				if (area.classList.contains("lg-cp-hue")) st.h = x * 360;
				else {
					st.s = x;
					st.v = 1 - y;
				}
				paint();
				commit();
			};
			area.setPointerCapture(e.pointerId);
			area.classList.add("is-drag");
			set(e);
			const mv = (ev: PointerEvent) => {
				if (ev.pointerId === e.pointerId) set(ev);
			};
			const up = (ev: PointerEvent) => {
				if (ev.pointerId !== e.pointerId) return;
				area.removeEventListener("pointermove", mv);
				area.removeEventListener("pointerup", up);
				area.removeEventListener("pointercancel", up);
				area.classList.remove("is-drag");
				commit(true);
			};
			area.addEventListener("pointermove", mv);
			area.addEventListener("pointerup", up);
			area.addEventListener("pointercancel", up);
		};
		const onDown = (e: PointerEvent) => {
			const a = asHTMLElement(asElement(e.target)?.closest(".lg-cp-sv,.lg-cp-hue"));
			if (!a || e.button > 0) return;
			e.preventDefault();
			a.focus({ preventScroll: true });
			drag(e, a);
		};
		const isField = (t: unknown): t is HTMLInputElement => !!asElement(t)?.classList.contains("lg-cp-field");
		const onInput = (e: { target: EventTarget | null }) => {
			const f = e.target;
			if (!isField(f)) return;
			if (f.dataset.ch == null) {
				const v = f.value
					.replace(/[^0-9a-f]/gi, "")
					.slice(0, 6)
					.toUpperCase();
				if (v !== f.value) f.value = v;
				if (v.length === 6) {
					fromHex(v);
					paint("hex");
					commit();
				}
			} else {
				const v = f.value.replace(/\D/g, "").slice(0, 3);
				if (v !== f.value) f.value = v;
				if (v === "" || +v > 255) return;
				const c = all(".lg-cp-rgb input").map((x) => clamp(+(x as HTMLInputElement).value || 0, 0, 255));
				fromHex(rgb2hex(c));
				paint("rgb");
				commit();
			}
		};
		const apply = (f: HTMLInputElement) => {
			if (f.dataset.ch == null) {
				if (hex2rgb(f.value)) {
					fromHex(f.value);
					commit(true);
				}
				paint();
			} else {
				const c = all(".lg-cp-rgb input").map((x) => {
					const v = (x as HTMLInputElement).value;
					return v === "" ? null : clamp(+v, 0, 255);
				});
				if (c.every((x) => x != null)) {
					fromHex(rgb2hex(c));
					commit(true);
				}
				paint();
			}
		};
		const onBlur = (e: FocusEvent) => {
			if (pop && isField(e.target)) apply(e.target);
		};
		const onKey = (e: KeyboardEvent) => {
			const t = asHTMLElement(e.target);
			if (!t) return;
			if (isField(t)) {
				if (e.key === "Enter") {
					e.preventDefault();
					apply(t);
					t.select();
				} else if (t.dataset.ch != null && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
					e.preventDefault();
					t.value = String(clamp((+t.value || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1), 0, 255));
					onInput({ target: t });
				}
				return;
			}
			const k = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
			if (!k) return;
			e.preventDefault();
			const m = e.shiftKey ? 10 : 1;
			if (t.classList.contains("lg-cp-hue")) st.h = clamp(st.h + (k[0] || k[1]) * m, 0, 360);
			else if (t.classList.contains("lg-cp-sv")) {
				st.s = clamp(st.s + (k[0] * m) / 100, 0, 1);
				st.v = clamp(st.v + (k[1] * m) / 100, 0, 1);
			} else return;
			paint();
			commit();
		};

		/* Esc — by a layer of Obsidian's keys over the settings window (as its menus do): or Esc would close the whole settings
		   window. Esc in a field leaves the field (the entry applies), otherwise it closes the popup. */
		let scope: Scope | null = null;
		const scopeOn = (w: Window) => {
			try {
				const stk = app.keymap.getWindowStack?.(w);
				if (!stk) return;
				const s = new Scope(stk.scope);
				s.register([], "Escape", () => {
					if (!pop) return;
					const f = pop.ownerDocument.activeElement;
					if (isField(f) && pop.contains(f)) {
						f.blur();
						paint();
					} else {
						const a = live();
						close();
						a?.focus({ preventScroll: true });
					}
					return false;
				});
				stk.prevScopes.push(stk.scope);
				stk.scope = s;
				(s as unknown as { win?: Window }).win = w;
				scope = s;
			} catch {
				scope = null;
			}
		};
		const scopeOff = () => {
			if (scope) {
				try {
					app.keymap.popScope(scope);
				} catch {
					/* already gone */
				}
				scope = null;
			}
		};

		/* ---------- the circle intercepted, a tap outside, Esc, scrolling ---------- */
		this.listen(D, undo, "click", (e) => {
			const t = asElement(e.target);
			if (swallow && !(pop && t && pop.contains(t))) {
				swallow = false;
				e.preventDefault();
				e.stopImmediatePropagation();
				return;
			}
			const inp = t?.closest("input[type=color]") ?? null;
			if (!isAccent(inp)) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			if (pop) {
				const same = anchor === inp;
				close();
				if (same) return;
			}
			open(inp);
		});
		this.listen(D, undo, "keydown", (e) => {
			const inp = asElement(e.target);
			if ((e.key === "Enter" || e.key === " ") && inp && isAccent(inp)) {
				e.preventDefault();
				e.stopImmediatePropagation();
				if (pop) close();
				else open(inp);
			}
		});
		this.listen(D, undo, "pointerdown", (e) => {
			const t = asElement(e.target);
			if (!pop || (t && pop.contains(t))) return;
			const a = anchor;
			if (t && (t === a || t.closest("input[type=color]") === a)) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			close();
			swallow = true;
			W.setTimeout(() => {
				swallow = false;
			}, 700);
		});
		const onHide = () => close(true);
		W.addEventListener("pagehide", onHide);
		undo(() => W.removeEventListener("pagehide", onHide));
		/* 09.12 lg-290: after a change of layout the dots of the field and the strip follow the new sizes */
		const re = () => {
			if (pop) {
				place();
				paint();
			}
		};
		this.listen(D, undo, "scroll", re);
		W.addEventListener("resize", re);
		undo(() => W.removeEventListener("resize", re));
		const vv = W.visualViewport;
		if (vv) {
			vv.addEventListener("resize", re);
			undo(() => vv.removeEventListener("resize", re));
		}
		/* the theme changes (dark / light): swatches and the colour again */
		const mo = new W.MutationObserver(() => {
			if (pop) {
				swatches();
				fromHex(curHex());
				paint();
			}
		});
		mo.observe(mainDoc().body, { attributes: true, attributeFilter: ["class"] });
		undo(() => {
			close(true);
			mo.disconnect();
			if (q) W.cancelAnimationFrame(q);
		});
	}
}
