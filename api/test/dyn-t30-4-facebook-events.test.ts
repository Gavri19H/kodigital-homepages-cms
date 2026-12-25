// T30.4: Facebook's automatic events. Two quotes alike with the same Facebook pixel ID in the funnel's settings; quote 1 also
// has a Facebook connection that sends one moment. Facebook's script is a stand-in that writes down every call.
import type { Page } from "playwright";
import { afterEach, beforeEach, expect, it } from "vitest";
import { picture, seen, startRig, type Obj, type Rig, type Visit } from "./helpers/dyn-t30-rig";

const PIXEL = "100000000000001", BANNER = "Compare cover in minutes", OLD = ["PageView", "Lead", "AddToCart"];
/** What version a79bca325 (release 3) sends for the same walk, written down there with this very test. */
const RELEASE_3 = { open: ["PageView"], answered: ["Lead"], emailed: [] as string[], offers: ["AddToCart"], reloaded: [] as string[] };
let rig: Rig, one: Awaited<ReturnType<Rig["quote"]>>, two: typeof one;
beforeEach(async () => {
  rig = await startRig([]);
  const offer = await rig.api("POST", "/offers", { offer_name: "Harbor", provider: "Harbor", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-harbor"],
    calls_provider_api: false, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
  await rig.api("PATCH", "/offers/" + offer.id, { static_logo_url: "/media/x.png", static_brand_name: "Harbor Cover", static_headline: BANNER, static_subheadline: "Within a day" });
  const placement = (await rig.api("GET", "/offers/" + offer.id)).placements[0].id;
  const make = async (slug: string) => {
    const question = await rig.screen(slug + " question", [{ type: "ButtonAnswerGroup", question_id: "q_home", question_key: "home", internal_field: "home", answer_type: "enum", required: true,
      choices: [{ label: "I own it", value: "own", analytics_id: "own" }, { label: "I rent it", value: "rent", analytics_id: "rent" }], props: { label: "Your home?", auto_advance: false } }, rig.go("go_1", "Continue")]);
    const email = await rig.screen(slug + " email", [{ type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, rig.go("go_2", "Continue")]);
    const made = await rig.quote(slug, question, [email]);
    const auction = await rig.api("POST", "/auctions", { auction_name: "Auction " + slug, quote_id: made.row, status: "active" });
    await rig.api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true }] });
    await rig.api("PATCH", "/variants/" + made.variant, { auction_id: auction.id }).catch(() => rig.api("PUT", "/variants/" + made.variant, { auction_id: auction.id, sections: [{ section_id: email.id, position: 0 }] }));
    // The pixel ID goes in where the operator types it: the funnel's settings.
    const { page, context } = await rig.visitor(1280, false);
    await page.goto(`${rig.editor}/admin/leadgen/quotes/${made.id}/edit`);
    // Funnel settings: from the funnel's menu on the board, or from the panel beside it.
    const menu = page.locator('[aria-haspopup="menu"]:visible, [data-funnel-menu]:visible, [data-funnel-more]:visible');
    const box = page.locator('#lg-funnel-meta-pixel:visible, input[aria-label="Facebook pixel ID"]:visible').first(), item = page.locator('[data-menu-action="funnel-settings"]:visible');
    for (let i = 0; i < await menu.count() && !await item.count(); i++) await menu.nth(i).click().catch(() => {});
    if (await item.count()) await item.first().click(); else await page.locator('[data-insp-tab-btn="Funnel settings"]:visible').first().click();
    await box.waitFor().catch(async error => { await picture(page, "4-no-settings"); throw error; });
    await box.fill(PIXEL);
    await page.keyboard.press("Tab");
    await picture(page, "4-settings-" + slug, false);
    const sent = page.waitForResponse(res => res.request().method() !== "GET" && res.url().includes("/leadgen/") && res.request().postData()?.includes(PIXEL) === true);
    await page.locator("[data-funnel-settings-save]:visible, [data-insp-host-save]:visible").first().click();
    const reply = await sent.catch(async error => { await picture(page, "4-not-saved-" + slug, false); throw new Error(error.message + " | shown: " + (await seen(page)).slice(0, 1500)); });
if (!reply.ok()) throw new Error(`the pixel ID is not saved: ${reply.url()} ${reply.request().postData()?.slice(0, 600)} ${await reply.text()}`);
    await context.close();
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
async function offersShown(page: Page) { await page.getByText(BANNER).first().waitFor({ timeout: 20_000 }); await page.waitForTimeout(QUIET); }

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
  const where = await seen(page);
  console.error(`T30.4 ${name}: ${JSON.stringify(out)} after the reload: ${where.slice(0, 120)} all: ${JSON.stringify(visit.facebook.map(({ call }) => call)).slice(0, 1500)}`);
  expect(visit.errors).toEqual([]);
  return out;
}

it("rows 1 and 3: quote 1 sends Subscribe once and none of the automatic events, also after a reload at the offers", async () => {
  const got = await walk(one, "quote-1");
  expect(got.open, "row 1: when the page opens").toEqual([]);
  expect(got.answered, "row 1: after the first answer").toEqual([]);
  expect(got.emailed, "row 1: the e-mail").toEqual(["Subscribe"]);
  expect(got.offers, "row 1: when the offers show").toEqual([]);
  expect(got.reloaded!.filter(event => OLD.includes(event)), "row 3: after the reload").toEqual([]);
}, 90_000);

it("rows 2 and 3: quote 2 sends PageView, Lead and AddToCart once each as on release 3, also after a reload at the offers", async () => {
  const got = await walk(two, "quote-2");
  expect([got.open, got.answered, got.emailed, got.offers], "row 2").toEqual([["PageView"], ["Lead"], [], ["AddToCart"]]);
  expect(got, "rows 2 and 3: as on release 3").toEqual(RELEASE_3);
}, 90_000);
