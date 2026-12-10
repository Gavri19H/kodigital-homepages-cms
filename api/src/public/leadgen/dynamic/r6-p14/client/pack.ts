import { onRegistrationSuccess } from "./success";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { LgSectionConfig } from "../../../runtime/state";
import { registrationParts, type AccountPart } from "../form";
import { ACCOUNT_CSS, drawAccount } from "./presentation";
import type { AccountSettings } from "../settings";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
let engine: LgDynEngineApi & { pageValid(): boolean };
const visits = new Map<number, () => void>();
window.__LG_DYN__.register("r6-p14", {
  boot(api) { engine = api as typeof engine; },
  screenEnter(index, section, el) {
    visits.get(index)?.();
    const own = (section as LgSectionConfig & { dyn?: { create_account?: AccountSettings } }).dyn?.create_account;
    // "Look for the whole funnel" (quote area create_account) under the form's own settings.
    const funnel = (engine.config as { dyn?: { quote?: { create_account?: AccountSettings } } }).dyn?.quote?.create_account;
    if (!own && !funnel) return;
    const settings: AccountSettings = { ...funnel, ...own };
    const form = registrationParts(section.components as AccountPart[]);
    if (!form) return;
    // All packs finish decorating the stored password inputs before the form draws their controls.
    let active = true, restore: (() => void) | undefined;
    queueMicrotask(() => { if (active) restore = drawAccount(el, form, settings, ACCOUNT_CSS, false); });
    const destination = settings.after_success?.[engine.config.funnel_id];
    const release = destination && form.submit
      ? onRegistrationSuccess(engine, window.__LG_DYN__, el, form.submit, section.section_public_id, destination) : undefined;
    visits.set(index, () => { active = false; release?.(); restore?.(); });
  },
  screenLeave(index) { visits.get(index)?.(); visits.delete(index); },
});
