import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

test("Yes and a date reveal Continue on the target screen and lead to the weight projection", async ({ request, page }) => {
  const slug = "target-date";
  const name = `${slug}-${randomUUID()}`;
  const host = `${name}.e2e.test`;
  const site = await seedActiveSite(request, host, name);
  const api = retryingRequest(request);
  const yes = { when: "targetDateChoice", op: "eq", value: "yes" };
  const hasDate = { when: "targetDate", op: "neq", value: "" };
  const spans = { s1: { var: "answer:q_q_target" } };
  const components = [
    { type: "Subheadline", question_id: "subtitle", bind: "section_subheadline" },
    { type: "ButtonAnswerGroup", question_id: "q_choice", question_key: "decision", internal_field: "targetDateChoice",
      answer_type: "enum", props: { label: "Do you have a target date?" },
      choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] },
    { type: "DateQuestion", question_id: "q_target", internal_field: "targetDate",
      props: { label: "Target date" }, conditional: yes },
    { type: "TextBlock", question_id: "feedback", props: { role: "body", text: "Target: {{v:s1}}", dyn: { vars: { spans } } },
      conditional: { match: "all", conditions: [yes, hasDate] } },
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" }, conditional: yes },
  ];
  const first = await createSection(api, name + " target", components, {
    continue_mode: "button", headline_text: "Target date", subheadline_text: "Your target: {{v:s1}}",
    dyn: { vars_section: { spans } }, content_json: { components, continue_visible_when: hasDate },
  });
  const last = await createSection(api, name + " projection", [
    { type: "FreeTextQuestion", question_id: "q_goal", internal_field: "goalWeight", props: { label: "Goal weight" } },
    { type: "TextBlock", question_id: "projection", conditional: { when: "goalWeight", op: "neq", value: "" },
      props: { role: "body", text: "Goal weight: {{v:s1}} kg by {{v:s2}}", dyn: { vars: {
        spans: { s1: { var: "answer:q_q_goal" }, s2: { var: "answer:q_q_target" } },
      } } } },
  ], { headline_text: "Weight projection" });
  const quote = await json<{ public_id: string; funnels: { variants: { public_id: string }[] }[] }>(
    await api.post(`${LG_API}/quotes`, { data: { quote_name: name, activity: "quote_funnel", verticals: ["life"] } }),
    "create target-date quote",
  );
  await json(await api.put(`${LG_API}/variants/${quote.funnels[0]!.variants[0]!.public_id}`, {
    data: { sections: [{ section_id: last.id, position: 0 }] },
  }), "place weight projection");
  await seedSharedFirstPage(api, quote.public_id, [first.id]);
  await activateQuoteOnSite(api, quote.public_id, site, slug);

  await page.goto(shellUrl(host, slug));
  await ready(page);
  const target = page.locator(`[data-lg-section-id="${first.public_id}"]`);
  const input = target.locator('input[type="date"]');
  const feedback = target.locator('[data-question-id="feedback"]');
  const next = target.locator("[data-lg-continue]");
  const subtitle = target.locator('[data-question-id="subtitle"]');
  await expect(input).toBeHidden();
  await expect(next).toBeHidden();
  await target.getByRole("radio", { name: "Yes", exact: true }).click();
  await expect(input).toBeVisible();
  await expect(feedback).toBeHidden();
  await expect(next).toBeHidden();
  await input.fill("2027-03-01");
  await expect(feedback).toBeVisible();
  await expect(feedback).toHaveText("Target: 2027-03-01");
  await expect(next).toBeVisible();
  await expect(subtitle).toHaveText("Your target: 2027-03-01");
  await input.fill("");
  await expect(next).toBeHidden();
  await expect(feedback).toBeHidden();
  await expect(subtitle).toHaveText("Your target:");
  await input.fill("2027-04-02");
  await target.getByRole("radio", { name: "No", exact: true }).click();
  await expect(input).toBeHidden();
  await expect(feedback).toBeHidden();
  await expect(next).toBeHidden();
  await target.getByRole("radio", { name: "Yes", exact: true }).click();
  await expect(next).toBeVisible();
  await next.click();
  const projection = page.locator(`[data-lg-section-id="${last.public_id}"]`);
  const goal = projection.getByRole("textbox");
  const result = projection.locator('[data-question-id="projection"]');
  await expect(projection).toBeVisible();
  await expect(result).toBeHidden();
  await goal.fill("65");
  await expect(result).toBeVisible();
  await expect(result).toHaveText("Goal weight: 65 kg by 2027-04-02");
  await goal.fill("");
  await expect(result).toBeHidden();
});
