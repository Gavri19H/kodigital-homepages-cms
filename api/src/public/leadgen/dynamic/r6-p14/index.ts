import { registerDynAdminRoute, registerDynQuoteArea, registerDynSectionField } from "../registry";
import { validateSectionContent } from "../../components/content-schema";
import { validateAccountLook, validateAccountSettings } from "./settings";
import { ACCOUNT_AREA, FUNNEL_LOOK_PATH, SAVED_LOOKS_PATH, getFunnelLook, listSavedLooks, putFunnelLook, saveLook } from "./looks";

import { FLOW_PATH, patchRegistrationFlow } from "./flow";

export function register(): void {
  registerDynAdminRoute({ lane: "r6-p14", method: "POST", path: "r6-p14/check-form", async handler(c) {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") return c.json({ error: "Enter a registration form." }, 400);
    const issue = validateSectionContent(body.content, body.continue_mode).errors[0] ?? validateAccountSettings(body.settings)[0];
    return issue ? c.json({ error: issue.message }, 400) : c.json({ valid: true });
  } });
  registerDynAdminRoute({ lane: "r6-p14", method: "PATCH", path: FLOW_PATH, handler: patchRegistrationFlow,
    publicChange: { quoteId: async c => c.get("l12SavedQuoteId") ?? null } });
  // "Look for the whole funnel": the funnel default look, drawn by the same pack on every registration form.
  registerDynQuoteArea({
    lane: "r6-p14", area: ACCOUNT_AREA, packs: ["r6-p14"], validate: validateAccountLook,
    project: value => validateAccountLook(value).length ? undefined : value,
  });
  registerDynAdminRoute({ lane: "r6-p14", method: "GET", path: FUNNEL_LOOK_PATH, handler: getFunnelLook });
  registerDynAdminRoute({ lane: "r6-p14", method: "PUT", path: FUNNEL_LOOK_PATH, handler: putFunnelLook,
    publicChange: { quoteId: async c => { const id = Number(c.req.query("quote_id")); return Number.isSafeInteger(id) && id > 0 ? id : null; } } });
  registerDynAdminRoute({ lane: "r6-p14", method: "GET", path: SAVED_LOOKS_PATH, handler: listSavedLooks });
  registerDynAdminRoute({ lane: "r6-p14", method: "POST", path: SAVED_LOOKS_PATH, handler: saveLook });
  registerDynSectionField({
    lane: "r6-p14", key: "create_account", packs: ["r6-p14"],
    validate: validateAccountSettings,
    project: value => !validateAccountSettings(value).length && Object.keys(value as object).length ? value : undefined,
  });
}
