import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { popupLook, popupLookCss, popupLookSelector, type PopupPart } from "../model";

// Visitor pack of the pop-up section's own settings (section dyn.popup_part). Loaded only when a delivered section
// stores popup_part (registry sectionPacks). Draws the look with CSS scoped to the open dialog's section element
// (l7/client/popup.ts moves the section into .lg-dyn-popup-host), adds the × when the pop-up asks for it, names the
// pop-up in its moments and goes to the chosen screen after an answer.
declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const ENDED = "lg-dyn-popup-ended";
type Section = { section_public_id: string; display_mode?: string; dyn?: { popup_part?: PopupPart } };

let engine: LgDynEngineApi | undefined;
let parts = new Map<string, PopupPart>();
let redirect: string | undefined;
let style: HTMLStyleElement | undefined;

function boot(api: LgDynEngineApi): void {
  engine = api;
  const sections = api.config.sections as unknown as Section[];
  parts = new Map();
  for (const section of sections) {
    const part = section.dyn?.popup_part;
    if (section.display_mode === "popup" && part) parts.set(section.section_public_id, part);
  }
  // "Use this look for every part of this kind": that pop-up's look is the base of every pop-up delivered with it.
  let base: PopupPart = {};
  for (const part of parts.values()) if (part.funnel_look) base = popupLook(part);
  const css: string[] = [];
  for (const section of sections) {
    if (section.display_mode !== "popup") continue;
    const look = { ...base, ...popupLook(parts.get(section.section_public_id)) };
    const { scope, closing } = popupLookSelector(section.section_public_id);
    css.push(popupLookCss(scope, look, closing));
    if (look.close === "top_right") parts.set(section.section_public_id, { ...parts.get(section.section_public_id), close: "top_right" });
  }
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("id", "lg-r6-p09");
    document.head.appendChild(style);
  }
  style.textContent = css.filter(Boolean).join("\n");
}

// The theme can hide the ×. A pop-up that asks for "× top right" gets the dialog's own close control
// (l7/client/popup.ts onClick closes on [data-lg-dyn-popup-x]).
function screenEnter(_index: number, section: Section, el: HTMLElement): void {
  const part = parts.get(section.section_public_id);
  if (section.display_mode !== "popup" || part?.close !== "top_right" || !el.closest(".lg-dyn-popup-host")) return;
  if (el.querySelector("[data-lg-dyn-popup-x]")) return;
  const x = document.createElement("button");
  x.type = "button";
  x.setAttribute("data-lg-dyn-popup-x", "");
  x.setAttribute("data-r6p09-x", "");
  x.setAttribute("aria-label", "Close");
  x.textContent = "✕";
  x.style.cssText = "position:absolute;top:0;right:0;width:2.75rem;height:2.75rem;min-width:44px;min-height:44px;" +
    "border:0;background:transparent;color:inherit;font:inherit;cursor:pointer";
  el.appendChild(x);
}

function screenLeave(_index: number, section: Section): void {
  const id = section.section_public_id;
  if (!parts.has(id)) return;
  document.querySelectorAll<HTMLElement>("[data-r6p09-x]").forEach(x => {
    const parent = x.parentNode as HTMLElement | null;
    if (parent?.getAttribute("data-lg-section-id") === id) parent.removeChild(x);
  });
}

// Moments keep their names; a named pop-up adds popup_name. An answered pop-up with "Go to a screen" continues there.
const emit = runtime.emit.bind(runtime);
runtime.emit = ((moment: string, props: Record<string, unknown>) => {
  const id = typeof props?.popup === "string" ? props.popup : undefined;
  const part = id ? parts.get(id) : undefined;
  emit(moment as Parameters<typeof emit>[0], part?.name ? { ...props, popup_name: part.name } : props);
  const answered = props?.reason === "answer" || props?.reason === "continue";
  if (part?.go_to && answered && (moment === ENDED || moment === "popup_closed") && engine) {
    const destination = part.go_to;
    redirect = destination;
    void Promise.resolve().then(() => {
      if (redirect !== destination) return;
      redirect = undefined;
      engine!.next(destination);
    });
  }
}) as LgDynRuntime["emit"];

runtime.register("r6-p09", {
  boot,
  screenEnter: screenEnter as never,
  screenLeave: screenLeave as never,
  // A Continue held behind the pop-up must not move on before the chosen screen.
  beforeNext() { if (redirect) return false; },
});
