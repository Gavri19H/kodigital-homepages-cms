import { expect, test, type APIRequestContext } from "@playwright/test";
import { makeSection, seedJourney, textSection } from "./dyn-l9-seed";
import { ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

async function seed(request: APIRequestContext) {
  const ordinary = await textSection(request, "Ordinary next screen");
  const afterEmail = await textSection(request, "Ordinary screen after email");
  const summary = await textSection(request, "Your summary");
  const email = await makeSection(request, "Your email", [{
    type: "EmailInputQuestion", question_id: "email", internal_field: "email", required: true,
    props: { label: "Email address", dyn: { after_answer: { then: "go_to", go_to: { "*": summary.public_id } } } },
  }]);
  const choice = await makeSection(request, "How would you like to continue?", [{
    type: "ButtonAnswerGroup", question_id: "route", internal_field: "route", answer_type: "enum",
    choices: [
      { label: "Enter email", value: "email", analytics_id: "enter_email" },
      { label: "View summary", value: "summary", analytics_id: "view_summary" },
    ],
    props: { dyn: { after_answer: { then: "go_to", go_to: { email: email.public_id, summary: summary.public_id } } } },
  }]);
  const journey = await seedJourney(request, [ordinary, email, afterEmail, summary], choice);
  return { url: shellUrl(journey.host, journey.slug), choice, email, summary };
}

let funnel: Awaited<ReturnType<typeof seed>>;
test.beforeAll(async ({ request }) => { funnel = await seed(request); });

for (const width of [390, 1280]) {
  test(`answer destinations, Back and email Continue at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(funnel.url);
    await ready(page);
    const screen = (id: string) => page.locator(`[data-lg-section-id="${id}"]`);
    const question = screen(funnel.choice.public_id);
    const email = screen(funnel.email.public_id);
    const summary = screen(funnel.summary.public_id);
    const back = page.locator("[data-lg-back]:visible");
    const next = page.locator("[data-lg-continue]:visible");

    await question.getByRole("radio", { name: "View summary" }).click();
    await expect(summary).toBeVisible();
    await back.click();
    await expect(question).toBeVisible();

    await question.getByRole("radio", { name: "Enter email" }).click();
    await expect(email).toBeVisible();
    await next.click();
    await expect(email.locator('[aria-invalid="true"]')).toBeVisible();
    await email.getByRole("textbox").fill("reader@example.test");
    await expect(email).toBeVisible();
    await expect(summary).toBeHidden();
    await next.click();
    await expect(summary).toBeVisible();
    await back.click();
    await expect(email).toBeVisible();
  });
}
