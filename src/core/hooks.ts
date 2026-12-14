/**
 * Shared hooks (9.3 п. 5): Obsidian moves drawers, sheets and groups with Element.animate and vibrates with
 * navigator.vibrate. One wrapper per window (each pop-out has its own Element.prototype and navigator),
 * put on only when a part asks for it; parts subscribe in their own order. Calls no part claims pass untouched.
 * monkey-around (ISC) lets wrappers come off in any order without breaking other plugins' wrappers.
 */
import { around } from "monkey-around";

export interface AnimateArgs {
	el: Element;
	/** A part may put new keyframes here (they go to the next part and then to Obsidian's call). */
	keyframes: Keyframe[] | PropertyIndexedKeyframes | null;
	options: number | KeyframeAnimationOptions | undefined;
	/** Run fn with the animation once it exists (pause it, hold it, fix up after it). */
	then(fn: (anim: Animation) => void): void;
}
/** Return new options to change the animation, or undefined to leave it. Keyframes are changed on the args. */
export type AnimateHandler = (a: AnimateArgs) => number | KeyframeAnimationOptions | undefined;
/** After the animation started: parts that move other elements along (ящики и «едет с листом»). */
export type AnimateAfter = (a: AnimateArgs, anim: Animation) => void;
/** Return false to swallow a vibration (e.g. too frequent). */
export type VibrateHandler = (pattern: VibratePattern) => boolean | void;

interface Sub<T> { order: number; fn: T }

export class Hooks {
	private animate: Sub<AnimateHandler>[] = [];
	private after: Sub<AnimateAfter>[] = [];
	private vibrate: Sub<VibrateHandler>[] = [];
	private unpatch = new Map<Window, Array<() => void>>();
	private wins = new Set<Window>();
	/** What each window's animate was before our wrapper: `raw` calls it, past every part and past wrappers put on later. */
	private before = new Map<Window, (...a: unknown[]) => unknown>();

	/** Called for every window of the session. Patches go on lazily, when the first subscriber exists. */
	addWindow(win: Window): void {
		this.wins.add(win);
		this.ensure(win);
	}

	removeWindow(win: Window): void {
		this.wins.delete(win);
		for (const u of this.unpatch.get(win) ?? []) u();
		this.unpatch.delete(win);
		this.before.delete(win);
	}

	onAnimate(order: number, fn: AnimateHandler, after?: AnimateAfter): () => void {
		const s = { order, fn };
		this.animate.push(s);
		this.animate.sort((a, b) => a.order - b.order);
		let a: Sub<AnimateAfter> | null = null;
		if (after) {
			a = { order, fn: after };
			this.after.push(a);
			this.after.sort((x, y) => x.order - y.order);
		}
		for (const w of this.wins) this.ensure(w);
		return () => {
			this.animate = this.animate.filter((x) => x !== s);
			if (a) this.after = this.after.filter((x) => x !== a);
		};
	}

	onVibrate(order: number, fn: VibrateHandler): () => void {
		const s = { order, fn };
		this.vibrate.push(s);
		this.vibrate.sort((a, b) => a.order - b.order);
		for (const w of this.wins) this.ensure(w);
		return () => {
			this.vibrate = this.vibrate.filter((x) => x !== s);
		};
	}

	/** el.animate without any part looking at it: for a part's own helper animations (a hold, an overlay copy). */
	raw(el: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions): Animation {
		const win = el.ownerDocument?.defaultView;
		const orig = win ? this.before.get(win) : undefined;
		return (orig ? orig.call(el, keyframes, options) : el.animate(keyframes, options)) as Animation;
	}

	/** Take every wrapper off every window. */
	clear(): void {
		for (const w of [...this.wins]) this.removeWindow(w);
		this.animate = [];
		this.after = [];
		this.vibrate = [];
	}

	private ensure(win: Window): void {
		const list = this.unpatch.get(win) ?? [];
		const has = (tag: string) => list.some((u) => (u as { tag?: string }).tag === tag);
		const animateSubs = () => this.animate;
		const afterSubs = () => this.after;
		const vibrateSubs = () => this.vibrate;
		const keep = (next: (...a: unknown[]) => unknown) => this.before.set(win, next);
		const proto = (win as unknown as { Element?: { prototype: Element } }).Element?.prototype;
		if (this.animate.length && proto && typeof proto.animate === "function" && !has("animate")) {
			const u = around(proto as unknown as Record<string, (...a: unknown[]) => unknown>, {
				animate(next) {
					keep(next);
					return function (this: Element, keyframes: unknown, options: unknown) {
						const thens: Array<(anim: Animation) => void> = [];
						const args: AnimateArgs = {
							el: this,
							keyframes: keyframes as AnimateArgs["keyframes"],
							options: options as AnimateArgs["options"],
							then: (fn) => thens.push(fn),
						};
						for (const s of animateSubs()) {
							try {
								const o = s.fn(args);
								if (o !== undefined) args.options = o;
							} catch (e) {
								console.error("Lucent Glass Studio: animate hook", e);
							}
						}
						const anim = next.call(this, args.keyframes, args.options) as Animation;
						for (const fn of thens) {
							try {
								fn(anim);
							} catch (e) {
								console.error("Lucent Glass Studio: animate hook", e);
							}
						}
						for (const s of afterSubs()) {
							try {
								s.fn(args, anim);
							} catch (e) {
								console.error("Lucent Glass Studio: animate hook", e);
							}
						}
						return anim;
					};
				},
			});
			(u as { tag?: string }).tag = "animate";
			list.push(u);
		}
		const nav = win.navigator as Navigator & { vibrate?: unknown };
		// iPhone, iPad and computers have no navigator.vibrate: nothing to wrap there.
		if (this.vibrate.length && typeof nav.vibrate === "function" && !has("vibrate")) {
			const u = around(nav as unknown as Record<string, (...a: unknown[]) => unknown>, {
				vibrate(next) {
					return function (this: Navigator, pattern: unknown) {
						for (const s of vibrateSubs()) {
							try {
								if (s.fn(pattern as VibratePattern) === false) return true;
							} catch (e) {
								console.error("Lucent Glass Studio: vibrate hook", e);
							}
						}
						return next.call(this, pattern);
					};
				},
			});
			(u as { tag?: string }).tag = "vibrate";
			list.push(u);
		}
		this.unpatch.set(win, list);
	}
}
