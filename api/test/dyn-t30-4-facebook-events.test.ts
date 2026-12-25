// T30.4: Facebook's automatic events. Two quotes alike with the same Facebook pixel ID in the funnel's settings; quote 1 also
// has a Facebook connection that sends one moment. Facebook's script is a stand-in that writes down every call.
import type { Page } from "playwright";
import { afterEach, beforeEach, expect, it } from "vitest";
import { picture, seen, startRig, type Obj, type Rig, type Visit } from "./helpers/dyn-t30-rig";

const PIXEL = "100000000000001", BANNER = "Harbor Cover", OLD = ["PageView", "Lead", "AddToCart"];
/** What version a79bca325 (release 3) sends for the same walk, written down there with this very test. */
const RELEASE_3 = { open: ["PageView"], answered: ["Lead"], emailed: [] as string[], offers: ["AddToCart"], reloaded: ["PageView"] };
/** And every call as it stood there, an event's ID by its first letters; after the reload the page opens anew at the first question. */
const RELEASE_3_CALLS = [["dataProcessingOptions", []], ["init", PIXEL, { external_id: "id" }], ["trackSingle", PIXEL, "PageView", {}, { eventID: "lgp_" }], ["trackSingle", PIXEL, "Lead", {}, { eventID: "lgl_" }],
  ["trackSingle", PIXEL, "AddToCart", {}, { eventID: "lga_" }], ["dataProcessingOptions", []], ["init", PIXEL, { external_id: "id" }], ["trackSingle", PIXEL, "PageView", {}, { eventID: "lgp_" }]];
let rig: Rig, one: Awaited<ReturnType<Rig["quote"]>>, two: typeof one;
beforeEach(async () => {
  rig = await startRig([]);
  // One made-up partner that answers with one banner.
  const at1 = "https://partner-one.example/lead";
  const offer = await rig.api("POST", "/offers", { offer_name: "Harbor", provider: "Harbor", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-harbor"],
    calls_provider_api: true, bid_source: "response", cap_enabled: false });
  await rig.api("PATCH", "/offers/" + offer.id, { endpoint_production: at1, endpoint_staging: at1, request_method: "POST" });
  await rig.api("POST", `/offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object", children: [{ path: "lead.email", name: "email", type: "string", required: false, source: "answer", internal_field: "email" }] } },
    carrier_parse_json: { carriers_path: "list", fields: { carrier_name: "name", bid: "price", click_url: "link" } } });
  await rig.api("POST", `/offers/${offer.id}/test`, { environment: "production", sample_answers: { email: "sample@example.com" } });
  const placement = (await rig.api("GET", "/offers/" + offer.id)).placements[0].id;
  const make = async (slug: string) => {
    const question = await rig.screen(slug + " question", [{ type: "ButtonAnswerGroup", question_id: "q_home", question_key: "home", internal_field: "home", answer_type: "enum", required: true,
      choices: [{ label: "I own it", value: "own", analytics_id: "own" }, { label: "I rent it", value: "rent", analytics_id: "rent" }], props: { label: "Your home?", auto_advance: false } }, rig.go("go_1", "Continue")]);
    const email = await rig.screen(slug + " email", [{ type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, rig.go("go_2", "Continue")], { selected_offers: [offer.id],
      answer_maps: [{ question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", offer_id: offer.id, offer_payload_field_path: "lead.email", provider_expected_type: "string", required_for_offer: false }] });
    const made = await rig.quote(slug, question, [email]);
    const auction = await rig.api("POST", "/auctions", { auction_name: "Auction " + slug, quote_id: made.row, status: "active" });
    await rig.api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true }] });
    await rig.api("PATCH", "/variants/" + made.variant, { auction_id: auction.id }).catch(() => rig.api("PUT", "/variants/" + made.variant, { auction_id: auction.id, sections: [{ section_id: email.id, position: 0 }] }));
    // The funnel settings' 'Facebook pixel ID', as they keep it. (Their box asks the conversions service first, which is not here.)
    rig.db.prepare("UPDATE leadgen_funnels SET meta_pixel_id = ? WHERE public_id = ?").run(PIXEL, made.funnel);
    return made;
  };
  one = await make("one");
  two = await make("two");
  const at = `/dyn/l11/quotes/${one.id}/connectors`, now = await rig.api("GET", at), id = "11111111-1111-4111-8111-111111111111";
  const area = { v: 1, connectors: [{ id, name: "Facebook", kind: "facebook", preset: "facebook_server", facebook: { pixel_ids: [PIXEL], browser: true, server: false, api_version: "v21.0" } }],
    plan: [{ moment: "email_given", cells: [{ key: "cell-email", connector_id: id, event: "Subscribe", rules: {}, fields: [] }] }] };
  await rig.api("PUT", at, "revision" in now ? { ...area, revision: now.revision } : area);
}, 180_000);
afterEach(() => rig.stop());

/** The events Facebook got since `from`, each with its pixel. */
const events = (visit: Visit, from: number) => visit.facebook.slice(from).filter(({ call }) => /^track/.test(String(call[0])) || call[0] === "image")
  .map(({ call }) => call[0] === "image" ? new URLSearchParams(String(call[1])).get("ev")! : /Single/.test(String(call[0])) ? (expect(String(call[1])).toBe(PIXEL), String(call[2])) : String(call[1]));
const QUIET = 3000;
async function offersShown(page: Page) { await page.getByText(BANNER).first().waitFor({ timeout: 20_000 }).catch(async error => { throw new Error(error.message + " | shown: " + (await seen(page)).slice(0, 600)); }); await page.waitForTimeout(QUIET); }

async function walk(quote: typeof one, name: string) {
  const visit = await rig.visitor(390, false), { page } = visit, out: Record<string, string[]> = {};
  let from = 0;
  const mark = (step: string) => { out[step] = events(visit, from); from = visit.facebook.length; };
  await page.goto(quote.address);
  await page.getByText("I own it").waitFor();
  await page.waitForTimeout(QUIET); mark("open");
  await page.getByText("I own it").click();
  await page.locator("button:visible", { hasText: "Continue" }).click();
  await page.locator("input[type=email]:visible").waitFor();
  await page.waitForTimeout(QUIET); mark("answered");
  await page.locator("input[type=email]:visible").fill("test@example.com");
  await page.locator("button:visible", { hasText: "Continue" }).click();
  await offersShown(page);
  // Given at the press that also shows the offers: the e-mail's event is told apart by its name.
  const last = events(visit, from); from = visit.facebook.length;
  out.emailed = last.filter(event => !OLD.includes(event)); out.offers = last.filter(event => OLD.includes(event));
  await picture(page, `4-${name}-offers`, false);
  await page.reload();
  // The same page again: the offers, or the first question. What Facebook hears is asked, not where the visitor stands.
  await page.waitForTimeout(QUIET * 2);
  await picture(page, `4-${name}-reloaded`, false);
  mark("reloaded");
  const calls = visit.facebook.map(({ call }) => JSON.parse(JSON.stringify(call), (key, value) => key === "eventID" ? String(value).slice(0, 4) : key === "external_id" ? "id" : value));
  expect(visit.errors).toEqual([]);
  return { out, calls };
}

it("rows 1 and 3: quote 1 sends Subscribe once and none of the automatic events, also after a reload at the offers", async () => {
  const { out: got } = await walk(one, "quote-1");
  expect(got.open, "row 1: when the page opens").toEqual([]);
  expect(got.answered, "row 1: after the first answer").toEqual([]);
  expect(got.emailed, "row 1: the e-mail").toEqual(["Subscribe"]);
  expect(got.offers, "row 1: when the offers show").toEqual([]);
  expect(got.reloaded!.filter(event => OLD.includes(event)), "row 3: after the reload").toEqual([]);
}, 90_000);

it("rows 2 and 3: quote 2 sends PageView, Lead and AddToCart once each as on release 3, also after a reload at the offers", async () => {
  const { out: got, calls } = await walk(two, "quote-2");
  expect([got.open, got.answered, got.emailed, got.offers], "row 2").toEqual([["PageView"], ["Lead"], [], ["AddToCart"]]);
  expect(got, "rows 2 and 3: as on release 3").toEqual(RELEASE_3);
  expect(calls, "row 2: every call to Facebook's script as on release 3").toEqual(RELEASE_3_CALLS);
}, 90_000);
