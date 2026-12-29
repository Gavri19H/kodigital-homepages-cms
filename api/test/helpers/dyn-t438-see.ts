import type { Locator } from "playwright";

// T47 readable and T59 inspect, including hit testing over a dialog.
// Return measurements before judging so one red never prevents another observation.
export async function look(at: Locator) {
  await at.scrollIntoViewIfNeeded();
  return at.evaluate(element => {
    const w = globalThis as any;
    const el = element as any, box = el.getBoundingClientRect(), style = w.getComputedStyle(el);
    const hit = w.document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      readable: el.contains(hit) && el.scrollWidth <= el.clientWidth + 1 && box.left >= -1 &&
        box.right <= w.innerWidth + 1 && w.document.documentElement.scrollWidth <= w.innerWidth + 1,
      text: el.innerText, size: parseFloat(style.fontSize), weight: Number(style.fontWeight),
      colour: style.color, background: style.backgroundColor, radius: style.borderRadius,
      font: style.fontFamily, height: box.height, opacity: style.opacity, direction: style.direction,
      live: !!el.closest('[role=status],[aria-live=polite]'), busy: el.getAttribute("aria-busy"),
      spinner: !!el.querySelector(".lg-dyn-pay-spinner"),
    };
  });
}
export function check(pressed: string, seen: unknown, expected: string, ok: boolean) {
  if (!ok) throw new Error(pressed + " saw " + JSON.stringify(seen) + " expected " + expected);
}
export function once<T>(visit: () => Promise<T>) {
  let result: Promise<T> | undefined;
  return () => result ??= visit();
}
