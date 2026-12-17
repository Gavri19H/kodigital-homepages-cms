import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import * as onlyThis from "./only-this";
import * as afterAnswer from "./after-answer";
import * as tickBox from "./tick-box";
import * as answerSets from "./answer-sets";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

type HookName = keyof LgDynHooks;
type Listener = (...args: unknown[]) => unknown;

const features = [onlyThis, afterAnswer, tickBox, answerSets];
const names = new Set(features.flatMap(({ hooks }) => Object.keys(hooks) as HookName[]));
const merged: Partial<Record<HookName, Listener>> = {};
for (const name of names) {
  const listeners = features.map(({ hooks }) => hooks[name] as Listener | undefined);
  merged[name] = (...args) => {
    const results = listeners.map(listener => listener?.(...args));
    if (name === "beforeNext" && results.includes(false)) return false;
    if (name === "formatText") return results.find(value => typeof value === "string");
  };
}

const css = features.map(feature => feature.css).join("");
if (css) {
  const style = document.createElement("style");
  style.id = "lg-dyn-l2";
  style.textContent = css;
  document.head.append(style);
}
window.__LG_DYN__!.register("l2", merged as Partial<LgDynHooks>);
