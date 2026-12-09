import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { createPassThroughSection, seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

const palettes = {
  light: { page_background: "#F4F6F9", card_background: "#FFFFFF", text_primary: "#1A1F36", text_muted: "#475569" },
  dark: { page_background: "#111827", card_background: "#1F2937", text_primary: "#F9FAFB", text_muted: "#D1D5DB" },
};

async function seed(raw: APIRequestContext, palette: typeof palettes.light): Promise<string> {
  const slug = "hidden-label";
  const name = `${slug}-${randomUUID()}`;
  const host = `${name}.e2e.test`;
  const site = await seedActiveSite(raw, host, name);
  const api = retryingRequest(raw);
  const showIf = { when: "include_details", op: "eq", value: "yes" };
  const first = await createSection(api, name, [
    { type: "ButtonAnswerGroup", question_id: "gate", internal_field: "include_details", answer_type: "enum",
      props: { label: "Add contact details?", dyn: { choice_look: { phone_cols: 2 } } },
      choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] },
    { type: "FreeTextQuestion", question_id: "nickname", internal_field: "nickname", conditional: showIf,
      props: { label: "Preferred name", helper: "Use the name you go by." } },
    { type: "TwoButtonYesNo", question_id: "contact", internal_field: "contact_me", conditional: showIf,
      props: { label: "May we contact you?", helper: "Choose your contact preference." } },
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ], { headline_text: "Contact details", continue_mode: "button" });
  const last = await createPassThroughSection(api, name);
  const quote = await json<{ public_id: string; funnels: { public_id: string; variants: { public_id: string }[] }[] }>(
    await api.post(`${LG_API}/quotes`, { data: { quote_name: name, activity: "quote_funnel", verticals: ["life"] } }),
    "create contact details quote",
  );
  const funnel = quote.funnels[0]!;
  await json(await api.put(`${LG_API}/variants/${funnel.variants[0]!.public_id}`, {
    data: { sections: [{ section_id: last, position: 0 }] },
  }), "place final section");
  await seedSharedFirstPage(api, quote.public_id, [first.id]);
  await json(await api.put(`${LG_API}/funnels/${funnel.public_id}/theme`, {
    data: { theme_json: { version: 1, palette } },
  }), "apply funnel palette");
  await activateQuoteOnSite(api, quote.public_id, site, slug);
  return shellUrl(host, slug);
}

for (const [theme, palette] of Object.entries(palettes)) {
  test.describe(`${theme} theme`, () => {
    let url: string;
    test.beforeAll(async ({ request }) => { url = await seed(request, palette); });

    for (const width of [390, 1280]) {
      test(`a show rule hides and restores each question's label and helper at ${width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(url);
        await ready(page);
        await expect(page.locator('script[src^="/lg/runtime/dyn/engine."]')).toHaveCount(1);
        await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-card", new RegExp(palette.card_background, "i"));
        const screen = page.locator('[data-lg-section][data-lg-index="0"]');
        const gate = screen.locator('[data-lg-question="gate"]');
        const details = [
          screen.locator('[data-lg-question="nickname"]'), screen.getByText("Preferred name", { exact: true }),
          screen.getByText("Use the name you go by.", { exact: true }),
          screen.locator('[data-lg-question="contact"]'), screen.getByText("May we contact you?", { exact: true }),
          screen.getByText("Choose your contact preference.", { exact: true }),
        ];
        for (const item of details) await expect(item).toHaveCount(1);
        for (const [step, answer] of ["Yes", "No", "Yes"].entries()) {
          await gate.getByRole("radio", { name: answer, exact: true }).click();
          await expect(screen.getByText("Add contact details?", { exact: true })).toBeVisible();
          const visible = answer === "Yes";
          await expect(details[0]!).toBeVisible({ visible });
          // Capture the hidden-state comparison even when a caption assertion fails on the old engine.
          if (step < 2) await testInfo.attach(visible ? "Questions shown" : "Questions hidden", {
            body: await page.screenshot(), contentType: "image/png",
          });
          for (const item of details.slice(1)) await expect(item).toBeVisible({ visible });
        }
      });
    }
  });
}
