import { funnelColourCss } from "../../../designs/colour";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime, LgDynHooks } from "../../client/hooks";
import { fieldCss, fieldTypes, type ProjectedAppearance } from "../appearance";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const sheet = document.createElement("style");
sheet.textContent = fieldCss;
document.head.appendChild(sheet);

type FieldComponent = LgComponentConfig & {
  dyn?: { field_appearance?: ProjectedAppearance };
};
const hooks: Partial<LgDynHooks> = {
  decorateComponent(part: FieldComponent, el) {
    const look = part.dyn?.field_appearance;
    // field_appearance is shared with P03's typed questions; their look is drawn by the r6-p03 pack.
    if (!look || !(fieldTypes as readonly string[]).includes(part.type)) return;
    if (look.boxes === "first" && part.type === "NameFieldsGroup") {
      // The existing required/pattern checks and answer recorder both read these slots from the visitor DTO.
      // The authored pair stays on the Studio record, including its original surname mapping.
      const first = Array.isArray(part.props?.fields) ? part.props.fields[0] : undefined;
      part.props = { ...part.props, fields: [typeof first === "string" && first ? first : "first"] };
      const last = el.querySelector<HTMLInputElement>('[data-name-field="last"]');
      if (last) { last.disabled = true; last.required = false; }
    }
    const prefix = el.querySelector<HTMLElement>(".lg-currency-prefix");
    if (prefix && look.icon_svg && !prefix.querySelector(".lg-amount-icon")) {
      const icon = document.createElement("span");
      icon.className = "lg-amount-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.style.cssText = "width:20px;height:20px;background-color:currentColor";
      // A data-URI SVG draws only with its namespace; the projected icon markup omits it.
      const svg = /\sxmlns=/.test(look.icon_svg) ? look.icon_svg : look.icon_svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
      icon.style.mask = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '") center/contain no-repeat';
      prefix.prepend(icon);
    }
    if (look.icon_colour && part.type === "ZIPInputQuestion") {
      const icon = el.closest(".lg-field-box")?.querySelector<HTMLElement>(".lg-field-icon");
      if (icon) icon.style.color = funnelColourCss(look.icon_colour, `var(--lg-role-${look.icon_colour},currentColor)`);
    }
    if (look.subtitles === true) {
      const lines = new Map((part.choices ?? []).map(choice => [String(choice.value), "subtitle" in choice ? choice.subtitle : undefined]));
      for (const item of Array.from(el.querySelectorAll<HTMLElement>("button[data-lg-choice]"))) {
        const line = lines.get(item.dataset.lgChoice ?? "");
        if (typeof line !== "string" || !line.trim() || item.querySelector(".lg-card-desc,.lg-card-subtitle,.lg-tscard-subtitle,.lg-l2-sub")) continue;
        const small = document.createElement("small");
        small.className = "lg-l2-sub";
        small.textContent = line;
        item.appendChild(small);
      }
    }
  },
};
window.__LG_DYN__.register("r6-p04", hooks);
