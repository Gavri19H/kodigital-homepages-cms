import { conditionMet } from "../../../runtime/dependencies";
import { mountHeaderParts } from "../../header-area/client";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../../shared/actions";
import { closeFromAction, isOpen, open, popupHooks } from "./popup";
import type { createTriggers, L7Runtime } from "./triggers";

declare const window: Window & { __LG_DYN__: L7Runtime };
const runtime = window.__LG_DYN__;

runtime.actions[ACTION_OPEN_POPUP] = value => {
  const arg = value as { section?: string; via?: string; source?: string; stack?: boolean } | undefined;
  open(arg?.section, arg?.via ?? arg?.source ?? "button", undefined, arg?.stack === true);
};
runtime.actions[ACTION_CLOSE_POPUP] = value => {
  const arg = value as { section?: string; converted?: boolean } | undefined;
  closeFromAction(arg?.section, arg?.converted);
};
let triggers: ReturnType<typeof createTriggers> | undefined;
runtime.register("l7", {
  ...popupHooks,
  boot(engine) {
    triggers?.dispose();
    popupHooks.boot!(engine);
    mountHeaderParts(runtime, engine.config);
    triggers = runtime.createL7Triggers?.(engine, { open, isOpen, conditionMet });
  },
  answer(key, value) {
    // An answer rule can open or replace the dialog synchronously.
    popupHooks.answer!(key, value);
    triggers?.answer(key, value);
  },
  screenEnter(index, section) { triggers?.screenEnter(index, section); },
  screenLeave(index, section) {
    triggers?.screenLeave(index, section);
    popupHooks.screenLeave!(index, section);
  },
  back() {
    const closed = popupHooks.back!() === true;
    return triggers?.back(closed) || (closed ? true : undefined);
  },
});
