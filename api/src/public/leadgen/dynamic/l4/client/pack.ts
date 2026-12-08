import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import * as nav from "./nav";
import * as linkCopy from "./link-copy";

declare const window: { __LG_DYN__?: LgDynRuntime };

// "When to move on" (timing.ts) ships in its own pack, pack-timing.ts.
const modules = [nav, linkCopy];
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
if (css && !document.getElementById("lg-dyn-l4")) {
  const style = document.createElement("style");
  style.id = "lg-dyn-l4";
  style.textContent = css;
  document.head.append(style);
}

window.__LG_DYN__!.register("l4", merged);
