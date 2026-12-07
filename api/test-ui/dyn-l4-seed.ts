import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, shellUrl, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export const checkoutSourcesUrl = LG_API + "/dyn/l8/checkout-sources";

export interface ButtonPart {
  id: string;
  label: string;
}

export const buttons = {
  a: { id: "a_continue", label: "Continue" },
  b: { id: "b_continue", label: "View options" },
  c: { id: "c_continue", label: "Next screen" },
  d: { id: "d_continue", label: "Finish" },
  skip: { id: "skip_date", label: "Skip this question" },
  claim: { id: "claim_discount", label: "Claim my discount" },
  dismiss: { id: "dismiss_discount", label: "Dismiss offer" },
} satisfies Record<string, ButtonPart>;

function buttonNode(part: ButtonPart, secondary = false) {
  // A second button needs an action to render beside the ordinary Continue.
  // The operator replaces this starting action in the Studio.
  const dyn = secondary ? { dyn: { button_action: { do: "copy", copy: { text: "Example" } } } } : {};
  return { type: "ContinueButton", question_id: part.id, props: { label: part.label, ...dyn } };
}

export interface PriceList {
  key: string;
  name: string;
  kind: "extra" | "sale" | "code";
}

export interface CheckoutSources {
  offers: Array<{ id: string; price_lists: PriceList[] }>;
}

export interface TestOffer {
  id: string;
  products: Array<{ key: string; regular_cents: number }>;
  price_lists: Array<PriceList & { items: Array<{ product: string; price_cents: number }> }>;
}

export async function seedExitOffer(request: APIRequestContext): Promise<TestOffer> {
  const suffix = randomUUID().slice(0, 12);
  return json<TestOffer>(await request.post(LG_API + "/dyn/l8/offers", {
    data: {
      name: `L4 offer ${suffix}`, provider: "stripe", mode: "test", status: "active",
      products: [{
        key: "new_1", name: "Walking plan", kind: "subscription", addon: false,
        regular_cents: 4999, interval: { unit: "week", count: 4 }, provider_ref: "price_l4_test_plan", labels: [],
      }],
      price_lists: [{
        key: "new_2", name: `Exit discount ${suffix}`, kind: "extra",
        items: [{ product: "new_1", price_cents: 1937, provider_ref: "price_l4_test_exit" }],
      }],
      codes: { from_link: false, items: [] },
      settings: {
        wallets: { apple_pay: false, google_pay: false },
        currency: { code: "USD", show: "offer", rates: [] }, labels: [],
        ltv: { enabled: false, cache_seconds: 0, timeout_ms: 1000 },
      },
    },
  }), "create local test offer");
}

export interface L4Quote {
  quoteId: string;
  funnelId: string;
  url: string;
  answerKey: string;
  answer: string;
  a: Created;
  b: Created;
  c: Created;
  d: Created;
  popup: Created;
}

export async function seedL4Quote(
  rawRequest: APIRequestContext,
  options: { date?: boolean; offer?: TestOffer } = {},
): Promise<L4Quote> {
  const uuid = randomUUID();
  const slug = `dyn-l4-${uuid}`;
  // Chromium treats *.localhost as a secure context for the real clipboard.
  const host = slug + ".localhost";
  const site = await seedActiveSite(rawRequest, host, slug);
  const request = retryingRequest(rawRequest);
  const suffix = uuid.slice(0, 8);
  const answerKey = `${options.date ? "date" : "choice"}_${suffix}`;
  const answer = `X ${suffix}`;
  const field = { question_id: "question_a", question_key: answerKey, internal_field: "answer_a", required: true };
  const question = options.date ? { type: "DateQuestion", answer_type: "string", ...field } : {
    type: "ButtonAnswerGroup", answer_type: "enum", ...field,
    choices: [
      { label: answer, value: answer, analytics_id: "pick_x" },
      { label: "Y", value: "Y", analytics_id: "pick_y" },
    ],
  };
  const a = await createSection(request, `Screen A ${suffix}`, [
    question, buttonNode(buttons.a), ...(options.date ? [buttonNode(buttons.skip, true)] : []),
  ], { headline_text: options.date ? "Choose a date" : "Choose an answer", continue_mode: "button" });
  const checkout = options.offer ? [{
    type: "Checkout", question_id: "plan_checkout",
    props: {
      source: { offer: options.offer.id }, mode: "buy", plans_look: "theme", price_shown: "total",
      show: { plans: true, summary: true, payment: false, guarantee: false },
    },
  }] : [];
  const b = await createSection(request, `Screen B ${suffix}`, [...checkout, buttonNode(buttons.b)]);
  const c = await createSection(request, `Screen C ${suffix}`, [buttonNode(buttons.c)]);
  const d = await createSection(request, `Screen D ${suffix}`, [buttonNode(buttons.d)]);
  const popup = await createSection(request, `Exit discount ${suffix}`, [
    buttonNode(buttons.claim), ...(options.offer ? [buttonNode(buttons.dismiss, true)] : []),
  ], { headline_text: "Your exit discount", display_mode: "popup" });

  const quote = await json<{ public_id: string; funnels: Array<{ public_id: string; variants: Created[] }> }>(
    await request.post(LG_API + "/quotes", {
      data: { quote_name: slug, activity: "quote_funnel", verticals: ["life"] },
    }), "create L4 quote",
  );
  const funnel = quote.funnels[0]!;
  // The exit sheet occupies its own page immediately after its Checkout.
  const order = options.offer ? [b, popup, c, d] : [b, c, d, popup];
  await json(await request.put(`${LG_API}/variants/${funnel.variants[0]!.public_id}`, {
    data: { sections: order.map((section, position) => ({ section_id: section.id, position })) },
  }), "place B, C, D and the pop-up");
  await seedSharedFirstPage(request, quote.public_id, [a.id]);
  await activateQuoteOnSite(request, quote.public_id, site, slug);
  return { quoteId: quote.public_id, funnelId: funnel.public_id, url: shellUrl(host, slug), answerKey, answer, a, b, c, d, popup };
}

export async function useBottomSheetTheme(request: APIRequestContext, quote: L4Quote) {
  const theme = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", {
    data: {
      name: `Exit sheet ${quote.quoteId}`,
      roles: {
        brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
        text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
      },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      dyn: { popups: { shape: "sheet" } },
    },
  }), "create bottom-sheet theme");
  await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/theme`, {
    data: { theme_json: { theme_id: theme.item.id } },
  }), "apply bottom-sheet theme to L4 test funnel");
}
