import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { L4_KEYS, type ButtonLook } from "../shared/types";
import * as nav from "./nav";
import * as linkCopy from "./link-copy";

declare const window: { __LG_DYN__?: LgDynRuntime };

const brand = "var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary)))";
const wash = "var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-role-surface_wash,var(--lg-primary-wash))))";
const onWash = "var(--lg-dyn-ink-on-wash,var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,inherit)))";
const onFill = "var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-l4-preset-ink))))";
const lookCss = `
.lg-continue[data-l4-look="fill"]{--lg-btn-bg:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg));color:${onFill}!important;border:0}
.lg-continue[data-l4-look="outline"],.lg-continue[data-l4-look="text_link"]{background:transparent!important;color:${brand}!important}
.lg-continue[data-l4-look="outline"]{border:2px solid currentColor}
.lg-continue[data-l4-look="soft"]{background:${wash}!important;color:${onWash}!important;border:0}
.lg-continue[data-l4-look="text_link"]{border:0;box-shadow:none}
.lg-continue[data-l4-look="text_link"] .lg-btn-label{text-decoration:underline}
.lg-continue[data-l4-look="text_link"].lg-l4-tap-floor{min-height:44px}
.lg-continue[data-l4-look][data-loading="true"] .lg-btn-spinner{border-color:currentColor;border-top-color:transparent}
.lg-continue.lg-l4-with-sub-line{flex-wrap:wrap;row-gap:.125em}
.lg-continue .lg-l4-sub-line{flex-basis:100%;min-width:0;overflow-wrap:anywhere;font-size:.8em;color:inherit;opacity:.8}
.lg-continue[data-l4-letters="as_typed"]{text-transform:none;letter-spacing:normal}
.lg-continue[data-l4-letters="caps_spaced"]{text-transform:uppercase;letter-spacing:.16em}
.lg-continue[data-l4-width="fit"]{width:fit-content;max-width:100%}
.lg-continue[data-l4-width="full"]{width:100%;max-width:100%}
.lg-continue[data-l4-width="fit"][data-lg-stick-fixed]{width:fit-content!important;max-width:var(--lg-stick-width)!important;right:calc(100% - var(--lg-stick-left) - var(--lg-stick-width));margin-inline:auto!important}
`;

function mountStyle(id: string, css: string): void {
  if (!css || document.getElementById(id)) return;
  const style = document.createElement("style");
  style.setAttribute("id", id);
  style.textContent = css;
  document.head.appendChild(style);
}

type LookComponent = LgComponentConfig & { dyn?: { [L4_KEYS.look]?: ButtonLook } };
const lookHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: LookComponent, el) {
    const settings = comp.dyn?.[L4_KEYS.look];
    if (!settings) return;
    mountStyle("lg-dyn-l4-look", lookCss);
    if (settings.letters) el.setAttribute("data-l4-letters", settings.letters);
    if (settings.width) el.setAttribute("data-l4-width", settings.width);
    if (settings.look) {
      // The theme look adds its own border, pill and shadow to the base button.
      el.removeAttribute("data-btn-fill");
      if (settings.look === "fill") {
        // L3 Stick may have measured the previous transparent outline and supplied a backdrop.
        el.removeAttribute("data-lg-stick-surface");
        if (el.style.color) el.style.setProperty("--lg-l4-preset-ink", el.style.color);
      }
      if (settings.look === "text_link" && (parseFloat(getComputedStyle(el).minHeight) || 0) < 44) {
        el.classList.add("lg-l4-tap-floor");
      }
    }
    if (!settings.sub_line || el.querySelector(".lg-l4-sub-line")) return;
    // A separate flex row survives replacements of .lg-btn-label and keeps icons beside the label.
    const line = document.createElement("span");
    line.className = "lg-l4-sub-line";
    line.textContent = settings.sub_line;
    el.classList.add("lg-l4-with-sub-line");
    el.appendChild(line);
  },
};

// "When to move on" (timing.ts) ships in its own pack, pack-timing.ts.
const modules = [nav, linkCopy, { hooks: lookHooks, css: "" }];
const names = new Set(modules.flatMap(({ hooks }) => Object.keys(hooks) as (keyof LgDynHooks)[]));
const merged: Partial<LgDynHooks> = {};

for (const name of names) {
  Object.assign(merged, {
    [name](...args: unknown[]) {
      let veto = false;
      for (const { hooks } of modules) {
        const hook = hooks[name] as ((...args: unknown[]) => unknown) | undefined;
        if (hook?.(...args) === false) veto = true;
      }
      if (name === "beforeNext" && veto) return false;
    },
  });
}

const css = modules.map(module => module.css).filter(Boolean).join("\n");
mountStyle("lg-dyn-l4", css);

window.__LG_DYN__!.register("l4", merged);
