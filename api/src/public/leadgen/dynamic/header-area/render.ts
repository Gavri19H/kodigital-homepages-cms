import type { RenderQuoteFrameInput } from "../../designs/frame";
import type { HeaderArea } from "./model";

type HeaderSlots = NonNullable<RenderQuoteFrameInput["headerSlots"]>;

export function renderHeaderSlots(parts: readonly string[], slots: Readonly<HeaderArea["slots"]>): HeaderSlots {
  if (slots.length > parts.length) return {};

  const result: HeaderSlots = {};
  for (const slot of ["left", "centre", "right"] as const) {
    const html = parts.filter((_, index) => slots[index] === slot).join("");
    if (html) result[slot] = `<div class="lg-frame-header-slot" data-lg-header-slot="${slot}">${html}</div>`;
  }
  return result;
}
