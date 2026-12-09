import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { miniDocument } from "./helpers/mini-dom";

const rules: { selector: string; declarations: string[] }[] = [];

beforeAll(async () => {
  const doc = miniDocument("<html><head></head><body></body></html>");
  vi.stubGlobal("document", doc);
  const styles = await vi.importActual<{ installCheckoutLayout(): void; installOneTapStyle(): void }>(
    "../src/public/leadgen/dynamic/l9/client/style",
  );
  styles.installCheckoutLayout();
  styles.installOneTapStyle();
  const sheets = doc.head!.querySelectorAll("style");
  expect(sheets).toHaveLength(2);
  for (const sheet of sheets) {
    for (const [, selector, body] of sheet.textContent.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      rules.push({ selector: selector!.trim(), declarations: body!.split(";").map(decl => decl.trim()) });
    }
  }
});
afterAll(() => vi.unstubAllGlobals());

function declarations(selector: string): string[] {
  return rules.filter(rule => rule.selector === selector).flatMap(rule => rule.declarations);
}

it("uses equal tracks across rows starting with the third buy card", () => {
  expect(declarations(".l9-plans")).toContain("gap:var(--lg-space-sm)");
  expect(declarations(".l9-plans")).toContain("display:flex");
  expect(declarations(".l9-cards")).toEqual(["grid-template-columns:repeat(auto-fit,minmax(min(8em,100%),1fr))"]);
  expect(declarations("[data-l9-mode=buy] .l9-cards:has(> [data-l9-plan]:nth-of-type(3))")).toContain("display:grid");
  expect(declarations(".l9-cards > [data-l9-plan]")).toContain("flex:1 1 8em");
});

it("keeps a plan heading on its own row without reserving extra columns for three cards", () => {
  expect(declarations(".l9-cards > [data-l9-heading]")).toContain("grid-column:1/-1");
  expect(declarations(".l9-cards:has(> [data-l9-heading]):has(> [data-l9-plan]:nth-of-type(3):last-of-type)"))
    .toContain("grid-template-columns:repeat(auto-fit,minmax(min(100%,max(8em,(100% - 2 * var(--lg-space-sm)) / 3)),1fr))");
});

it("preserves each colour-role declaration and its selector from L8a-05", () => {
  const roleDeclarations = rules.flatMap(({ selector, declarations }) => declarations
    .filter(decl => /--lg-(?:dyn-)?role-/.test(decl))
    .map(decl => `${selector} { ${decl} }`));
  expect(roleDeclarations).toEqual([
    "[data-l9-plan],.l9-panel { background:var(--lg-role-card_background,var(--lg-dyn-role-card_background)) }",
    "[data-l9-plan],.l9-panel { border:1px solid var(--lg-role-border,var(--lg-dyn-role-border)) }",
    "[data-l9-selected=outline] [data-l9-plan]:is([aria-checked=true],[aria-selected=true]) { border-color:var(--lg-role-accent,var(--lg-dyn-role-accent)) }",
    "[data-l9-selected=outline] [data-l9-plan]:is([aria-checked=true],[aria-selected=true]) { box-shadow:inset 0 0 0 1px var(--lg-role-accent,var(--lg-dyn-role-accent)) }",
    "[data-l9-selected=filled] [data-l9-plan]:is([aria-checked=true],[aria-selected=true]) { background:var(--lg-role-button_secondary_bg,var(--lg-dyn-role-button_secondary_bg)) }",
    "[data-l9-selected=filled] [data-l9-plan]:is([aria-checked=true],[aria-selected=true]) { --l9-filled-muted:var(--lg-dyn-ink-checkout-filled-muted,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted))) }",
    "[data-l9-selected=filled] [data-l9-plan]:is([aria-checked=true],[aria-selected=true]) { --l9-filled-price:var(--lg-dyn-ink-checkout-filled-price,var(--lg-role-success,var(--lg-dyn-role-success))) }",
    "[data-l9-crossed-look=strike_muted] [data-l9-crossed] { color:var(--l9-filled-muted,var(--lg-dyn-ink-checkout-card-muted,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted)))) }",
    ".l9-info > [data-l9-note] { color:var(--l9-filled-muted,var(--lg-dyn-ink-checkout-card-muted,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted)))) }",
    "[data-l9-heading] { color:var(--lg-role-text_primary,var(--lg-dyn-role-text_primary)) }",
    ".l9-dot { border:2px solid var(--lg-role-border,var(--lg-dyn-role-border)) }",
    "[aria-checked=true] .l9-dot { border-color:var(--lg-role-accent,var(--lg-dyn-role-accent)) }",
    "[aria-checked=true] .l9-dot::after { background:var(--lg-role-accent,var(--lg-dyn-role-accent)) }",
    "[data-l9-badge] { color:var(--lg-dyn-ink-checkout-badge,var(--lg-role-button_primary_text,var(--lg-dyn-role-button_primary_text))) }",
    ".l9-list [data-l9-popular],.l9-panel > [data-l9-popular] { background:var(--lg-role-accent,var(--lg-dyn-role-accent)) }",
    ".l9-list [data-l9-popular],.l9-panel > [data-l9-popular] { color:var(--lg-dyn-ink-checkout-ribbon,var(--lg-role-button_primary_text,var(--lg-dyn-role-button_primary_text))) }",
    ".l9-info [data-l9-crossed] ~ [data-l9-price] { color:var(--l9-filled-price,var(--lg-dyn-ink-checkout-card-price,var(--lg-role-success,var(--lg-dyn-role-success)))) }",
    "[data-l9-unit] > small { color:var(--l9-filled-muted,var(--lg-dyn-ink-checkout-card-muted,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted)))) }",
    "[data-l9-daily] { background:var(--lg-role-button_secondary_bg,var(--lg-dyn-role-button_secondary_bg)) }",
    "[data-l9-discount] [data-l9-amount],[data-l9-save] { color:var(--lg-dyn-ink-checkout-discount,var(--lg-role-error,var(--lg-dyn-role-error))) }",
    "[data-l9-total] { border-top:thin solid var(--lg-role-border,var(--lg-dyn-role-border)) }",
    "[data-l9-guarantee] { color:var(--lg-dyn-ink-checkout-secondary,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted))) }",
    "[data-l9-mode=one_tap] .l9-ribbons > [data-l9-popular] { background:var(--lg-role-brand_primary,var(--lg-dyn-role-brand_primary)) }",
    "[data-l9-mode=one_tap] .l9-ribbons > [data-l9-popular] { color:var(--lg-role-button_primary_text,var(--lg-dyn-role-button_primary_text)) }",
    "[data-l9-skip] { color:var(--lg-dyn-ink-checkout-secondary,var(--lg-role-text_muted,var(--lg-dyn-role-text_muted))) }",
  ]);
});
