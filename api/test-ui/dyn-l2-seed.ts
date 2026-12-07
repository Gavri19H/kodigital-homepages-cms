import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite, type StudioNode } from "./leadgen-e-seed";
import { CONTINUE_ONLY, createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export const agreementText = "I agree to the Terms of use.";
export const popupText = "Terms for this test quote";

export function choiceQuestion(
  key: string,
  label: string,
  values: string[],
  type: "ButtonAnswerGroup" | "MultiChoiceCardGroup" = "ButtonAnswerGroup",
): StudioNode {
  return {
    type, question_id: `q_${key}`, question_key: key, internal_field: `field_${key}`,
    answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    props: { label },
    choices: values.map((value, i) => ({ label: value, value, analytics_id: `${key}_${i}` })),
  };
}

export function numberQuestion(key: string, step = 1): StudioNode {
  return {
    type: "NumberInputQuestion", question_id: `q_${key}`, question_key: key,
    internal_field: `field_${key}`, answer_type: "number", props: { label: key, step },
  };
}

export function passwordPair(): StudioNode[] {
  return ["password", "confirmation"].map(key => ({
    type: "FreeTextQuestion", question_id: `q_${key}`, question_key: key,
    internal_field: `field_${key}`, answer_type: "string", props: { label: key },
  }));
}

export function agreement(asTickBox = false): StudioNode {
  return {
    type: "TwoButtonYesNo", question_id: "q_agreement", question_key: "agreement",
    internal_field: "field_agreement", answer_type: "boolean",
    props: {
      yesLabel: agreementText, noLabel: "I disagree",
      ...(asTickBox && { dyn: { tick_box: { must_tick: false } } }),
    },
  };
}

export const termsCopy: StudioNode = {
  type: "TextBlock", question_id: "q_terms_copy", props: { role: "body", text: "Please read the Terms first." },
};

export interface L2Quote {
  host: string;
  slug: string;
  quotePublicId: string;
  funnelPublicId: string;
  first: Created;
  following: Created[];
  last: Created;
  popup?: Created;
}

// Each authored screen occupies its own page. A pop-up shares the triggering
// screen's page, so advancing to the next page cannot masquerade as opening it.
export async function seedL2Quote(
  rawRequest: APIRequestContext,
  components: StudioNode[],
  options: { following?: StudioNode[][]; popup?: boolean } = {},
): Promise<L2Quote> {
  const slug = `dyn-l2-${randomUUID()}`;
  const host = `${slug}.e2e.test`;
  const siteId = await seedActiveSite(rawRequest, host, slug);
  const request = retryingRequest(rawRequest);
  function screen(name: string, parts: StudioNode[]) {
    return createSection(request, `${slug} ${name}`, [...parts, ...CONTINUE_ONLY], {
      headline_text: name, continue_mode: "button",
    });
  }
  const first = await screen("First screen", components);
  const following: Created[] = [];
  for (const parts of options.following ?? []) {
    following.push(await screen(`Screen ${following.length + 2}`, parts));
  }
  const last = await screen("Last screen", [
    { type: "TextBlock", question_id: "q_finish", props: { role: "body", text: "Quote complete" } },
  ]);
  const popup = options.popup ? await createSection(request, `${slug} terms`, [
    { type: "TextBlock", question_id: "q_popup_copy", props: { role: "body", text: popupText } },
  ], { headline_text: "Terms", display_mode: "popup" }) : undefined;

  const quote = await json<{
    public_id: string;
    funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }>;
  }>(await request.post(`${LG_API}/quotes`, {
    data: { quote_name: slug, activity: "quote_funnel", verticals: ["life"] },
  }), "create L2 quote");
  const funnel = quote.funnels[0]!;
  const pages = [...following, last].map(section => ({ slots: [{ kind: "fixed", section_id: section.id }] }));
  await json(await request.put(`${LG_API}/variants/${funnel.variants[0]!.public_id}`, { data: { pages } }), "place L2 pages");
  await seedSharedFirstPage(request, quote.public_id, popup ? [first.id, popup.id] : [first.id]);
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);
  return { host, slug, quotePublicId: quote.public_id, funnelPublicId: funnel.public_id, first, following, last, popup };
}
