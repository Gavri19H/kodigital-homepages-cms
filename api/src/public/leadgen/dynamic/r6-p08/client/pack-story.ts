// A looping Story owns its deck lifecycle. Reuse the normal slide controller for navigation, timing,
// visibility, keyboard focus and reduced motion. The outer marker keeps the section's shared controller off this host.
import type { LgSectionConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { slidesHooks } from "../../l3/client/slides";
import { EVENT_SLIDES_FINISHED } from "../../shared/actions";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
interface Loop {
  id: number;
  root: HTMLElement;
  section?: LgSectionConfig;
}
const configured = new WeakMap<HTMLElement, Loop>();
const entered = new Map<number, Loop[]>();
let nextId = 0;

window.__LG_DYN__.register("r6-p08-story", {
  decorateComponent(comp, host) {
    if (comp.type !== "Story" || configured.has(host)) return;
    const inner = host.querySelector<HTMLElement>("[data-lg-story-loop-deck]");
    const raw = inner?.querySelector<HTMLElement>("[data-lg-story-deck]")?.dataset.lgStoryDeck;
    if (!inner || !raw) return;
    const options = JSON.parse(raw) as { mode: "slides"; start_s?: number };
    const loop: Loop = { id: --nextId, root: host };
    configured.set(host, loop);
    const slidePart = { ...comp, dyn: { show_as: options } };
    slidesHooks.decorateComponent!(slidePart, inner);
    inner.addEventListener(EVENT_SLIDES_FINISHED, event => {
      if (event.target !== inner || !loop.section) return;
      event.stopPropagation();
      const wait = options.start_s;
      slidesHooks.screenLeave!(loop.id, loop.section);
      // The authored first-slide wait applies only to entry from another screen.
      options.start_s = 0;
      slidesHooks.screenEnter!(loop.id, loop.section, host);
      options.start_s = wait;
    });
  },
  screenEnter(index, section, screen) {
    if (entered.has(index)) return;
    const loops: Loop[] = [];
    for (const root of Array.from(screen.querySelectorAll<HTMLElement>('[data-lg-show-as="story-loop"]'))) {
      const loop = configured.get(root);
      if (!loop) continue;
      loop.section = section;
      loops.push(loop);
      slidesHooks.screenEnter!(loop.id, section, root);
    }
    entered.set(index, loops);
  },
  beforeNext(index) {
    const loop = entered.get(index)?.[0];
    if (loop) return slidesHooks.beforeNext!(loop.id);
  },
  screenLeave(index, section) {
    for (const loop of entered.get(index) ?? []) {
      delete loop.section;
      slidesHooks.screenLeave!(loop.id, section);
    }
    entered.delete(index);
  },
});
