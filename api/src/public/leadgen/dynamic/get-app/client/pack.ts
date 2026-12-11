import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { devicePlatform, pickLink } from "../../l4/shared/device";
import { L4_KEYS, type ButtonAction } from "../../l4/shared/types";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type GetAppPart = LgComponentConfig & { dyn?: { [L4_KEYS.action]?: ButtonAction } };
const runtime = window.__LG_DYN__;
const actions = new WeakMap<HTMLAnchorElement, ButtonAction>();

function visitorPlatform() {
  return devicePlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
}

// Walk controller.ts:3570 opens on tap. Use the CMS Button's moment and tab handling
// (l4/client/link-copy.ts:138–143) so the Walk preset can derive the store from the URL.
function openStore(this: HTMLAnchorElement, event: MouseEvent): void {
  const action = actions.get(this);
  if (!action?.links || event.defaultPrevented) return;
  const platform = visitorPlatform();
  const url = pickLink(action.links, platform);
  runtime.emit("app_link_opened", { platform, url });
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  event.stopPropagation();
  if (action.new_tab) window.open(url, "_blank", "noopener");
  else location.assign(url);
}

runtime.register("get-app", {
  renderComponent(part: GetAppPart, host) {
    if (part.type !== "GetApp") return false;
    markRuleHost(part, host);
    const platform = visitorPlatform();
    if (part.props.buttons_shown === "visitor_store" && platform !== "other") host.setAttribute("data-lg-get-app-platform", platform);
    else host.removeAttribute("data-lg-get-app-platform");
    const action = part.dyn?.[L4_KEYS.action];
    if (action?.do === "link" && action.links) {
      const url = pickLink(action.links, platform);
      // KR6-P09-01: the open-the-app link opens the same device destination as the store buttons.
      host.querySelectorAll<HTMLAnchorElement>("a[data-lg-get-app-store],a[data-lg-get-app-open]").forEach(anchor => {
        // Native link gestures, including long-press, should use the visitor's destination too.
        anchor.setAttribute("href", url);
        if (!actions.has(anchor)) anchor.addEventListener("click", openStore);
        actions.set(anchor, action);
      });
    }
    return true;
  },
});
