import type { LgDynRuntime } from "../../client/hooks";
import type { TrustLook } from "../../trust/model";
import { TRUST_DISPLAY_CSS, trustDisplayMarkup } from "../trust-display";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

if (typeof window !== "undefined") window.__LG_DYN__?.register("r6-p06-trust", {
  decorateComponent(part, el) {
    const look = (part as { dyn?: { trust_look?: TrustLook } }).dyn?.trust_look;
    if (!look || !(look.show || look.logo_height || look.logos || look.badges)) return;
    if (!document.getElementById("lg-trust-display-style")) {
      const style = document.createElement("style");
      style.id = "lg-trust-display-style";
      style.textContent = TRUST_DISPLAY_CSS;
      document.head.appendChild(style);
    }
    if (el.querySelector(".lg-trust-extra-logos, .lg-trust-extra-badges")) return;
    const markup = trustDisplayMarkup(look, part.type, el.getAttribute("data-lg-trust-icon"));
    if (markup) el.insertAdjacentHTML("beforeend", markup);
  },
});
