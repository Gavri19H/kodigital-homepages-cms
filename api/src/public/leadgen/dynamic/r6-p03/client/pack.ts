import { afterContinueHooks } from "./after-continue";
import type { LgDynRuntime } from "../../client/hooks";
import { addPackStyles } from "../../l1/client/input-styles";
import { appearanceCss, p03FieldTypes, type Appearance } from "../appearance";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const painted = new Set<string>();

window.__LG_DYN__.register("r6-p03", {
  ...afterContinueHooks(),
  decorateComponent(part, el) {
    const style = (part as { dyn?: { field_appearance?: Appearance & { icon_image?: string } } }).dyn?.field_appearance;
    // field_appearance is shared with P04's field questions; their look is drawn by the r6-p04 pack.
    if (!style || !p03FieldTypes.includes(String(part.type))) return;
    addPackStyles("lg-p03-field-style", "data-p03-appearance", appearanceCss);
    if (style.look) el.setAttribute("data-p03-look", style.look);
    if (style.icon_colour) el.setAttribute("data-p03-ink", style.icon_colour);
    const icon = style.live_line_icon;
    if (!icon || icon === "none") return;
    el.setAttribute("data-p03-feedback", icon);
    if (painted.has(icon)) return;
    painted.add(icon);
    const mark = icon === "☝️" ? 'content:"☝️"' : (style.icon_image && /^data:image\/svg\+xml,[-%.!~*'()_A-Za-z0-9]+$/.test(style.icon_image)
      ? `content:"";mask:url("${style.icon_image}") center/contain no-repeat;background:currentColor` : "");
    if (mark) {
      const css = `.lg-field-boxed:has([data-p03-feedback="${CSS.escape(icon)}"]) [data-l1-live-line]::before{${mark};float:inline-start;width:1.2em;height:1.2em;margin-inline-end:.4em}`;
      document.getElementById("lg-p03-field-style")!.appendChild(document.createTextNode(css));
    }
  },
});
