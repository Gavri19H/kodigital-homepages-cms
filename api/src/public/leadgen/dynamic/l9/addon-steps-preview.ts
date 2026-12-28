import { role as themeRole } from "./plan-css";

// The steps on top of an add-on offer for Studio's canvas, which runs no visitor script.
// Same words and styles as renderAddonSteps in client/onetap.ts: change both together.
const role = (name: string) => `var(--lg-role-${name},var(--lg-dyn-role-${name}))`;

export function addonStepsPreview(): string {
  const labels = ["Create account", "Add offer", "Get the app"];
  const current = 1;
  const steps = labels.map((label, index) => {
    const reached = index <= current;
    const connector = index < labels.length - 1
      ? '<span aria-hidden="true" style="position:absolute;bottom:calc(var(--lg-space-lg) / 2);height:calc(var(--lg-space-xs) / 2);' +
        "inset-inline-start:calc(50% + var(--lg-space-lg));inset-inline-end:calc(-50% + var(--lg-space-lg));" +
        `background-color:${role(index < current ? "brand_primary" : "border")}"></span>` : "";
    return `<li${index === current ? ' aria-current="step"' : ""} style="position:relative;flex:1 1 0;min-width:0;display:flex;flex-direction:column;` +
      'align-items:center;justify-content:flex-end;gap:var(--lg-space-xs);text-align:center;overflow-wrap:anywhere">' +
      `<span${index === current ? ` style="color:${role("text_primary")};font-weight:bold"` : ""}>${label}</span>` +
      '<b aria-hidden="true" style="display:grid;place-items:center;width:var(--lg-space-lg);height:var(--lg-space-lg);border-radius:var(--lg-radius-full);' +
      `background-color:${role(reached ? "brand_primary" : "border")};color:${role(reached ? "button_primary_text" : "text_muted")}">${index + 1}</b>${connector}</li>`;
  }).join("");
  return '<ol data-l9-steps role="list" aria-label="Checkout progress" style="display:flex;list-style:none;margin:0 0 var(--lg-space-md);padding:var(--lg-space-sm) 0;' +
    `background-color:${role("surface_wash")};color:${role("text_muted")};font-size:.75em">${steps}</ol>`;
}

// Same rules as installAddonLookStyle in client/style.ts, on the same condition.
export function addonLookPreviewCss(look?: { under_button?: string; lines_look?: string; skip_as?: string }): string {
  if (!look?.under_button && look?.lines_look !== "plain" && look?.skip_as !== "button") return "";
  return `[data-l9-skip][data-l9-skip-button]{box-sizing:border-box;padding:var(--lg-space-sm) var(--lg-space-md);border:1px solid ${themeRole("border")};border-radius:var(--lg-radius-md);background:${themeRole("card_background")};color:var(--lg-dyn-ink-on-card_background,inherit);text-decoration:none}
[data-l9-under-button]{margin:var(--lg-space-xs) 0 0;text-align:center;font-size:.8em;overflow-wrap:anywhere;color:var(--lg-dyn-ink-checkout-secondary,${themeRole("text_muted")})}
[data-l9-addon-lines=plain] [data-l9-plan]{border-width:0 0 1px;border-radius:0;background:none;box-shadow:none}
`;
}
