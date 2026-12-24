import { registerDynAdminRoute, registerDynSectionField } from "../registry";
import { validateSectionContent } from "../../components/content-schema";
import { withoutGaps } from "../shared/unfinished";
import { validateAccountSettings } from "./settings";

import { FLOW_PATH, patchRegistrationFlow } from "./flow";

export function register(): void {
  registerDynAdminRoute({ lane: "r6-p14", method: "POST", path: "r6-p14/check-form", async handler(c) {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") return c.json({ error: "Enter a registration form." }, 400);
    const issue = validateSectionContent(withoutGaps(body.content), body.continue_mode).errors[0] ?? validateAccountSettings(body.settings)[0];
    return issue ? c.json({ error: issue.message }, 400) : c.json({ valid: true });
  } });
  registerDynAdminRoute({ lane: "r6-p14", method: "PATCH", path: FLOW_PATH, handler: patchRegistrationFlow,
    publicChange: { quoteId: async c => c.get("l12SavedQuoteId") ?? null } });
  // FULL-FD (C-18): "Saved looks" and "Look for the whole funnel" use the one store of every part — the
  // component-presets list (M01) and the quote area part_looks (M02, entry part-create-account), see
  // r6-m02/section-looks.ts. The funnel look reaches visitors drawn into the form section's dyn.create_account.
  registerDynSectionField({
    lane: "r6-p14", key: "create_account", packs: ["r6-p14"],
    validate: validateAccountSettings,
    project: value => !validateAccountSettings(value).length && Object.keys(value as object).length ? value : undefined,
  });
}
