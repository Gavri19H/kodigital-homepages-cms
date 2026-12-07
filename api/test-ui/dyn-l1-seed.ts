import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export const sampleVisitor = { weightKg: 80, heightCm: 170 };
export const timerSeconds = 6;

export interface SeededL1Quote {
  host: string;
  slug: string;
  siteId: string;
  quoteId: number;
  quotePublicId: string;
  funnelPublicId: string;
  variantPublicId: string;
  sectionA: Created;
  sectionB: Created;
  sectionC: Created;
  sectionD: Created;
}

export function l1SettingsUrl(quotePublicId: string): string {
  return `${LG_API}/dyn/l1/variables?quote_id=${encodeURIComponent(quotePublicId)}`;
}

function variableText(questionId: string, text: string, ref: string, format?: string) {
  return {
    type: "TextBlock",
    question_id: questionId,
    props: { role: "body", text, dyn: { vars: { spans: { s1: { var: ref, format } } } } },
  };
}

export async function seedL1Quote(rawRequest: APIRequestContext): Promise<SeededL1Quote> {
  const slug = "dyn-l1";
  const name = `${slug}-${randomUUID()}`;
  const host = `${name}.e2e.test`;
  const siteId = await seedActiveSite(rawRequest, host, name);
  const request = retryingRequest(rawRequest);

  const sectionA = await createSection(request, `${name} A`, [{
    type: "ButtonAnswerGroup", question_id: "q_age", question_key: "age_group", internal_field: "age_group",
    answer_type: "enum", required: true, props: { label: "Age group" },
    choices: [
      { label: "30–39", value: "30–39", analytics_id: "age_30_39" },
      { label: "40–49", value: "40–49", analytics_id: "age_40_49" },
    ],
  }], { headline_text: "Age group", continue_mode: "auto_advance" });

  const sectionB = await createSection(request, `${name} B`, [
    {
      type: "NumberInputQuestion", question_id: "q_weight", question_key: "weight_kg", internal_field: "weight_kg",
      answer_type: "number", required: true, props: { label: "Current weight" },
    },
    {
      type: "NumberInputQuestion", question_id: "q_height", question_key: "height_cm", internal_field: "height_cm",
      answer_type: "number", required: true, props: { label: "Height" },
    },
    {
      type: "FreeTextQuestion", question_id: "q_nickname", question_key: "nickname", internal_field: "nickname",
      answer_type: "string", props: { label: "Nickname" },
    },
    { type: "ContinueButton", question_id: "b_continue", props: { label: "Continue" } },
  ], { headline_text: "Your details" });

  const sectionC = await createSection(request, `${name} C`, [
    variableText("bmi_text", "Your BMI is {{v:s1}}", "calc:c1"),
    variableText("age_text", "{{v:s1}}", "calc:c2"),
    variableText("weight_text", "Weight {{v:s1}}", "answer:weight_kg", "kg_lbs"),
    variableText("purchase_text", "Purchased: {{v:s1}}", "ready:has_purchased", "yesno"),
    variableText("account_text", "Email: {{v:s1}}", "ready:account_email"),
    { type: "TextBlock", question_id: "goal_note", props: { role: "body", text: "Goal note " } },
    { type: "ContinueButton", question_id: "c_continue", props: { label: "Continue" } },
  ], { headline_text: "Your results" });

  const sectionD = await createSection(request, `${name} D`, [
    variableText("offer_countdown", "Offer ends in {{v:s1}}", "timer:t1", "mmss"),
    {
      type: "TextBlock", question_id: "sale_over", props: { role: "body", text: "Sale over" },
      conditional: { when: "dyn:l1:timer_t1_ended", op: "eq", value: true },
    },
  ], { headline_text: "Your offer" });

  const quote = await json<Created & {
    funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }>;
  }>(await request.post(`${LG_API}/quotes`, {
    data: { quote_name: name, activity: "quote_funnel", verticals: ["life"] },
  }), `create quote ${name}`);
  const funnel = quote.funnels[0]!;
  const variantPublicId = funnel.variants[0]!.public_id;
  await json(await request.put(`${LG_API}/variants/${variantPublicId}`, {
    data: { sections: [sectionB, sectionC, sectionD].map((section, position) => ({ section_id: section.id, position })) },
  }), `place sections B–D on variant ${variantPublicId}`);
  await seedSharedFirstPage(request, quote.public_id, [sectionA.id]);

  const heightInMetres = { op: "div", args: [{ var: "answer:height_cm" }, { num: 100 }] };
  const bmi = { op: "div", args: [{ var: "answer:weight_kg" }, { op: "pow", args: [heightInMetres, { num: 2 }] }] };
  const saved = await request.put(l1SettingsUrl(quote.public_id), {
    data: {
      v: 1,
      calcs: [
        { id: "c1", label: "BMI", tree: { op: "round", digits: 1, args: [bmi] } },
        {
          id: "c2", label: "Age words",
          tree: {
            op: "if", cond: { groups: [{ field: "age_group", op: "eq", value: "40–49" }] },
            args: [{ text: "older" }, { text: "younger" }],
          },
        },
      ],
      timers: [{ id: "t1", label: "Offer timer", start: sectionD.public_id, seconds: timerSeconds }],
      samples: { "answer:weight_kg": sampleVisitor.weightKg, "answer:height_cm": sampleVisitor.heightCm },
    },
  });
  await expect(saved).toBeOK();
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);

  return {
    host, slug, siteId, quoteId: quote.id, quotePublicId: quote.public_id, funnelPublicId: funnel.public_id,
    variantPublicId, sectionA, sectionB, sectionC, sectionD,
  };
}
