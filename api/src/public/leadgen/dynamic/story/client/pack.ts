import { contrastRatioAA, FUNNEL_TOKEN_ROLES, type FunnelTokenRole, parseHexColor, relativeLuminance } from "../../../designs/theme";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import type { ScopedVars } from "../../l1/client/fill";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import { roleColour, storyLookCss } from "./css";

type StoryPart = LgComponentConfig & {
  props: { slides?: { text: string }[]; story_bars?: boolean; logo_photo_slides?: "shown" | "hidden" };
  dyn?: Record<string, unknown>;
};
type Caption = { text: string; part: StoryPart };
declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const captions = new Map<HTMLElement, Caption>();
const mountedBars = new WeakSet<HTMLElement>();

function setPhotoColours(host: HTMLElement): void {
  const palette = window.getComputedStyle(host);
  const colour = (role: FunnelTokenRole) => palette.getPropertyValue("--lg-dyn-role-" + role).trim()
    || palette.getPropertyValue("--lg-role-" + role).trim();
  // Prefer the theme's reading pair. A low-contrast pair can borrow a clearer ink and shade from the same palette.
  const roles = contrastRatioAA(colour("text_primary"), colour("page_background"))?.passes
    ? ["text_primary", "page_background"] as const : FUNNEL_TOKEN_ROLES;
  const swatches = roles.flatMap(role => {
    const rgb = parseHexColor(colour(role));
    return rgb ? [{ role, luminance: relativeLuminance(rgb) }] : [];
  }).sort((a, b) => a.luminance - b.luminance);
  host.style.setProperty("--lg-story-photo-shade", roleColour(swatches[0]?.role ?? "text_primary"));
  host.style.setProperty("--lg-story-photo-ink", roleColour(swatches[swatches.length - 1]?.role ?? "page_background"));
}

function applyLook(host: HTMLElement, look: unknown): void {
  if (look !== "full_screen_photo" && look !== "card") return;
  const slides = Array.from(host.querySelectorAll<HTMLElement>("[data-lg-story-slide]"))
    .filter(slide => look === "card" || slide.querySelector("img"));
  if (!slides.length) return;
  if (!document.getElementById("lg-story-look-style")) {
    const style = document.createElement("style");
    style.setAttribute("id", "lg-story-look-style");
    style.textContent = storyLookCss;
    document.head.appendChild(style);
  }
  if (look === "full_screen_photo") setPhotoColours(host);
  for (const slide of slides) slide.setAttribute("data-lg-story-look", look);
}

const barCss = `
[data-lg-story-bars]{display:flex;gap:min(4px,1%);width:100%;margin-block-end:var(--lg-space-xs,.25rem)}
[data-lg-story-bar]{flex:1 1 0;min-width:0;height:3px;border-radius:2px;overflow:hidden;background:var(--lg-dyn-role-border,var(--lg-border))}
[data-lg-story-bar]>span{display:block;height:100%;width:0;background:var(--lg-dyn-role-text_primary,var(--lg-text,currentColor))}
[data-lg-story-bar=full]>span,[data-lg-story-bar=current]>span{width:100%}
[data-lg-story-bar=current]>span{animation:lg-story-fill var(--lg-story-time) linear both}
@keyframes lg-story-fill{from{width:0}to{width:100%}}
[hidden] [data-lg-story-bar=current]>span,[inert] [data-lg-story-bar=current]>span{animation:none}
@media (prefers-reduced-motion:reduce){[data-lg-story-bar=current]>span{animation:none}}`;

function followDeck(host: HTMLElement): void {
  const row = host.querySelector<HTMLElement>("[data-lg-story-bars]");
  if (!row || mountedBars.has(row)) return;
  mountedBars.add(row);
  if (!document.getElementById("lg-story-bars-style")) {
    const style = document.createElement("style");
    style.id = "lg-story-bars-style";
    style.textContent = barCss;
    document.head.appendChild(style);
  }
  const slides = Array.from(host.querySelectorAll<HTMLElement>("[data-lg-story-slide]"));
  const bars = row.querySelectorAll<HTMLElement>("[data-lg-story-bar]");
  const sync = () => {
    const track = slides[0]?.parentElement;
    if (!track?.hasAttribute("data-lg-slide-track")) return;
    if (row.parentElement !== host) host.insertBefore(row, host.firstChild);
    const active = slides.findIndex(slide => slide.hasAttribute("data-lg-slide-active"));
    bars.forEach((bar, index) => {
      bar.dataset.lgStoryBar = index === active ? "current" : index < active ? "full" : "empty";
    });
  };
  // L3's paint() marks the active item on autoplay, a swipe, a dot tap and screen entry.
  new MutationObserver(sync).observe(host, { subtree: true, attributes: true, attributeFilter: ["data-lg-slide-active"] });
  sync();
}

function copyPhotoLogos(host: HTMLElement): void {
  const image = host.closest("#lg-funnel-root")?.querySelector(".lg-frame-header header.lg-header img.lg-logo-img");
  if (!image) return;
  // The frame can use different image sources at the mobile breakpoint.
  const source = image.closest("picture") ?? image;
  host.querySelectorAll<HTMLElement>("[data-lg-story-photo-logo]").forEach(slide => {
    if (slide.querySelector("[data-lg-story-logo]")) return;
    const logo = source.cloneNode(true) as HTMLElement;
    logo.setAttribute("data-lg-story-logo", "");
    logo.setAttribute("aria-hidden", "true");
    slide.style.position = "relative";
    Object.assign(logo.style, { position: "absolute", insetBlockStart: "0", justifySelf: "center",
      maxWidth: "100%", pointerEvents: "none", zIndex: "1" });
    slide.insertBefore(logo, slide.firstChild);
  });
}

function fillCaption({ text, part }: Caption, el: HTMLElement): void {
  const vars = runtime.vars as ScopedVars;
  const previous = vars.at;
  vars.at = el;
  try {
    const filled = runtime.c("formatText", text, part);
    if (filled !== undefined && filled !== el.textContent) el.textContent = filled;
  } finally {
    vars.at = previous;
  }
}
const fillCaptions = () => captions.forEach(fillCaption);

// A preceding container can load L3 first. Give that already registered deck its options before
// its initial screenEnter collects the section's decks (l3/client/slides.ts:434–455).
for (const first of Array.from(document.querySelectorAll<HTMLElement>("[data-lg-story-deck]"))) {
  const host = first.parentElement;
  if (host?.dataset.lgDyn !== "Story") continue;
  const part = { type: "Story", question_id: host.dataset.lgDynId!, props: {},
    dyn: { show_as: JSON.parse(first.dataset.lgStoryDeck!) } };
  runtime.c("decorateComponent", part, host);
}

window.addEventListener(EVENT_DYN_VARS, fillCaptions);
runtime.register("story", {
  boot() { captions.clear(); },
  renderComponent(part: StoryPart, host) {
    if (part.type !== "Story") return false;
    markRuleHost(part, host);
    const options = host.querySelector<HTMLElement>("[data-lg-story-deck]")?.dataset.lgStoryDeck;
    if (options) part.dyn = { ...part.dyn, show_as: JSON.parse(options) };
    applyLook(host, part.props.look);
    if (part.props.story_bars) followDeck(host);
    if (part.props.logo_photo_slides === "shown") copyPhotoLogos(host);
    const elements = host.querySelectorAll<HTMLElement>("[data-lg-story-text]");
    part.props.slides?.forEach(({ text }, i) => {
      const el = elements[i];
      if (el && text.includes("{{")) {
        const caption = { text, part };
        captions.set(el, caption);
        fillCaption(caption, el);
      }
    });
    return true;
  },
  screenEnter: fillCaptions,
});
