import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";

type PictureComponent = LgComponentConfig & { dyn?: { over_picture?: { picture?: "first" } } };

// The container's first own picture becomes the background. Its other parts
// stay in authored order on top, over a gradient made from the theme text colour.
export const pictureHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: PictureComponent, host) {
    if (comp.dyn?.over_picture?.picture !== "first") return;
    const part = "[data-component-type],[data-lg-dyn]";
    const picture = Array.from(host.querySelectorAll<HTMLElement>('[data-component-type="ImageBlock"]'))
      .find(el => el.parentElement?.closest(part) === host);
    if (!picture || picture.closest("[data-lg-picture-background]")?.parentElement?.parentElement === host) return;
    const slot = picture.parentElement?.classList.contains("lg-el") ? picture.parentElement : picture;
    const row = slot.parentElement;
    const frame = document.createElement("div");
    const content = document.createElement("div");
    frame.style.cssText = "display:grid;grid-column:1/-1;isolation:isolate;width:100%;min-width:0;gap:inherit;overflow:clip;border-radius:inherit";
    slot.style.gridArea = "1/1";
    slot.setAttribute("data-lg-picture-background", "");
    frame.appendChild(slot);
    if (row?.classList.contains("lg-el-row") && !row.children.length) row.remove();
    while (host.firstChild) content.appendChild(host.firstChild);
    content.setAttribute("data-lg-picture-content", "");
    content.style.cssText = "grid-area:1/1;position:relative;gap:inherit;background:linear-gradient(180deg,var(--lg-dyn-role-text_primary,var(--lg-text)),transparent 35%,transparent 65%,var(--lg-dyn-role-text_primary,var(--lg-text)))";
    if (!host.classList.contains("lg-card-panel")) content.className = host.className;
    for (const key of ["data-direction", "data-align", "data-ratio", "data-mobile", "data-sizing"]) {
      const value = host.getAttribute(key);
      if (value) content.setAttribute(key, value);
    }
    const image = picture.querySelector("img");
    if (image) Object.assign(image.style, { width: "100%", height: "100%", objectFit: "cover" });
    frame.appendChild(content);
    host.appendChild(frame);
  },
};
