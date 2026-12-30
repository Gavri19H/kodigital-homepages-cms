// Short names for calls the page script makes many times. Each is the plain call and nothing more:
// the bundle says the long name once (the page script has a byte limit, scripts/build-leadgen-runtime.ts).
export const qs = <T extends Element = Element>(el: ParentNode, sel: string): T | null => el.querySelector<T>(sel);
export const qsa = <T extends Element = Element>(el: ParentNode, sel: string): NodeListOf<T> => el.querySelectorAll<T>(sel);
export const near = (el: Element, sel: string): Element | null => el.closest(sel);
export const attr = (el: Element, name: string): string | null => el.getAttribute(name);
/** `el?.getAttribute(name)` */
export const attrIf = (el: Element | null | undefined, name: string): string | null | undefined => el?.getAttribute(name);
export const setAttr = (el: Element, name: string, value: string): void => el.setAttribute(name, value);
export const isEl = (v: unknown): v is Element => v instanceof Element;
export const isInput = (v: unknown): v is HTMLInputElement => v instanceof HTMLInputElement;
export const isArray = Array.isArray;
export const isStr = (v: unknown): v is string => typeof v === "string";
/** `v ?? ""` */
export const txt = <T>(v: T): NonNullable<T> | "" => v ?? "";
