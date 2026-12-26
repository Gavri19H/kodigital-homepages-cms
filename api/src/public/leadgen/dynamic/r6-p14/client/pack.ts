import { onRegistrationSuccess } from "./success";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { LgSectionConfig } from "../../../runtime/state";
import { registrationParts, type AccountPart } from "../form";
import { ACCOUNT_CSS, drawAccount } from "./presentation";
import type { AccountSettings } from "../settings";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
let engine: LgDynEngineApi & { pageValid(): boolean };
const visits = new Map<number, () => void>();
// A lone password can submit an account without the confirmation-based form layout.
function passwordSubmit(parts: AccountPart[]) {
  const passwords: AccountPart[] = [], buttons: AccountPart[] = [];
  function visit(part: AccountPart) {
    const dyn = part.props?.dyn ?? part.dyn;
    if (part.type === "FreeTextQuestion" && dyn?.secret === true && dyn.hidden_typing) passwords.push(part);
    if (part.type === "ContinueButton" && (!dyn?.button_action || dyn.button_action.do === "continue")) buttons.push(part);
    part.children?.forEach(visit);
  }
  parts.forEach(visit);
  if (passwords.length !== 1 || buttons.length !== 1) return;
  const password = passwords[0]!;
  if (!(password.props?.dyn ?? password.dyn)?.hidden_typing.must_match) return buttons[0];
}

window.__LG_DYN__.register("r6-p14", {
  boot(api) { engine = api as typeof engine; },
  screenEnter(index, section, el) {
    visits.get(index)?.();
    // "Look for the whole funnel" (quote area part_looks) is drawn into the section's own settings on the server
    // (r6-m02/section-looks.ts applySectionLooks): the form's own keys win.
    const settings = (section as LgSectionConfig & { dyn?: { create_account?: AccountSettings } }).dyn?.create_account;
    if (!settings) return;
    const parts = section.components as AccountPart[];
    const form = registrationParts(parts);
    const destination = settings.after_success?.[engine.config.funnel_id];
    const submit = form ? form.submit : destination && passwordSubmit(parts);
    if (!form && !submit) return;
    // All packs finish decorating the stored password inputs before the form draws their controls.
    let active = true, restore: (() => void) | undefined;
    if (form) queueMicrotask(() => { if (active) restore = drawAccount(el, form, settings, ACCOUNT_CSS, false); });
    const release = destination && submit
      ? onRegistrationSuccess(engine, window.__LG_DYN__, el, submit, section.section_public_id, destination) : undefined;
    visits.set(index, () => { active = false; release?.(); restore?.(); });
  },
  screenLeave(index) { visits.get(index)?.(); visits.delete(index); },
});
