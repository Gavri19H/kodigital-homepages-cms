import { prepareCover } from "./exact-cover";
import type { LgComponentConfig } from "../../../runtime/state";

// Run before the engine reads lg-config. The original packs are content
// addressed, so even a dormant branch there changes existing page HTML.
type FramePart = {
  question_id?: string;
  dyn_id?: string;
  dyn?: { stick?: { to: string }; scratch?: { cover: string } };
};

function prepareFrame() {
  const config = document.getElementById("lg-config");
  if (!config?.textContent) return;
  const page = JSON.parse(config.textContent) as { sections: { components: FramePart[] }[] };
  let changed = false;
  page.sections.forEach(({ components }, index) => {
    const section = document.querySelector('[data-lg-section][data-lg-index="' + index + '"]');
    if (!section) return;
    for (const component of components) {
      const { dyn, dyn_id, question_id } = component;
      if (!dyn?.scratch && dyn?.stick?.to !== "bottom") continue;
      const id = dyn_id || question_id;
      if (!id) continue;
      const attr = dyn_id ? "data-lg-dyn-id" : "data-question-id";
      const host = section.querySelector<HTMLElement>('[' + attr + '="' + CSS.escape(id) + '"]');
      if (!host) continue;
      if (dyn.stick?.to === "bottom") {
        // Include groups that become pinned only when decorated. Let the
        // frame own their position without a second fixed box or spacer.
        host.dataset.lgStickActive = "bottom";
        const owned = getComputedStyle(host).getPropertyValue("--lg-area-position").trim() === "1";
        if (!owned) delete host.dataset.lgStickActive;
        else {
          delete dyn.stick;
          changed = true;
        }
      }
      if (dyn.scratch && host.dataset.lgExact && host.dataset.lgExactCover) {
        // The scratch pack measures its host and paints a palette colour
        // into the bitmap. Give that host the cover dimensions and its own
        // colour, keeping the outside card and erased pixels independent.
        const frame = document.createElement("div");
        frame.dataset.lgExact = host.dataset.lgExact;
        delete host.dataset.lgExact;
        host.before(frame);
        frame.appendChild(host);
        host.style.width = host.style.height = "100%";
        if (host.dataset.lgExactCover === "paint") {
          const colour = getComputedStyle(host).backgroundColor;
          host.style.setProperty("background-color", "transparent", "important");
          host.style.setProperty("--lg-dyn-role-exact-cover", colour);
          if (dyn.scratch.cover !== "picture") {
            dyn.scratch.cover = "exact-cover";
            changed = true;
          }
        }
        if (prepareCover(host, dyn.scratch, component as LgComponentConfig)) changed = true;
      }
    }
  });
  if (changed) config.textContent = JSON.stringify(page);
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", prepareFrame, { once: true, capture: true });
  else prepareFrame();
}
export {};
