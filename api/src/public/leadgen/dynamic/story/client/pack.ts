import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import type { ScopedVars } from "../../l1/client/fill";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";

type StoryPart = LgComponentConfig & { props: { slides?: { text: string }[] }; dyn?: Record<string, unknown> };
type Caption = { text: string; part: StoryPart };
declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const captions = new Map<HTMLElement, Caption>();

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
