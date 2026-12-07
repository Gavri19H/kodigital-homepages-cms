import type { LgDynRuntime } from "../../client/hooks";
import { PENDING_SECRET_ATTR, UNAVAILABLE_SECRET } from "../shared/secret-rules";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const pending = `[${PENDING_SECRET_ATTR}]`;
const help = "data-l2-secret-help";
const style = document.createElement("style");
style.id = "lg-dyn-l2-secret-guard";
style.textContent = `[${help}]{display:none}${pending}:not([hidden])+[${help}]{display:block;color:var(--lg-dyn-role-error,var(--lg-error))}`;
document.head.append(style);

// The password pack runs first and removes the pending marker once safe to type.
// Keep this check independently loadable so a missing password pack can report itself.
window.__LG_DYN__.register("l2-secret-guard", {
  decorateComponent(comp, el) {
    if (comp.type !== "FreeTextQuestion") return;
    const host = el.hasAttribute(PENDING_SECRET_ATTR) ? el : el.querySelector<HTMLElement>(pending);
    if (!host || host.getAttribute(PENDING_SECRET_ATTR) === UNAVAILABLE_SECRET) return;
    el.removeAttribute("data-lg-input");
    el.querySelectorAll("[data-lg-input]").forEach(input => input.removeAttribute("data-lg-input"));
    host.setAttribute("inert", "");
    host.setAttribute(PENDING_SECRET_ATTR, UNAVAILABLE_SECRET);
    const message = document.createElement("p");
    message.setAttribute(help, "");
    message.setAttribute("role", "alert");
    message.textContent = "The password field could not load. Reload this page to continue.";
    host.after(message);
  },
  beforeNext() {
    if (Array.from(document.querySelectorAll(pending)).some(field => !field.closest("[hidden]"))) return false;
  },
});
