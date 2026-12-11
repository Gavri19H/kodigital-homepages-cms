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
    // "Look for the whole funnel" (quote area part_looks) is drawn into the section's own settings on the server
    // (r6-m02/section-looks.ts applySectionLooks): the form's own keys win.
    const settings = (section as LgSectionConfig & { dyn?: { create_account?: AccountSettings } }).dyn?.create_account;
    if (!settings) return;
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
