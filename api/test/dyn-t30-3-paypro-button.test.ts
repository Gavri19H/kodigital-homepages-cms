// T30.3: the button under PayPro's frame of an extra offer takes the theme's button colour. A visitor signed in to the app
// pays plan B through PayPro (its shop and the app are stand-ins) and accepts the extra offer.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUYERS, picture, plan, seen as words_, startRig, type Obj, type Rig } from "./helpers/dyn-t30-rig";

const B = plan(1, "Plan B", 4, 2499), EXTRA = plan(2, "Coaching", 4, 999);
B.ref = "9900001"; EXTRA.ref = "9900002";
const GREEN = "rgb(14, 122, 75)", PLUM = "rgb(122, 14, 75)", WHITE = "rgb(255, 255, 255)";
let people = 0, rig: Rig, theme: Obj, quote: Awaited<ReturnType<Rig["quote"]>>;
const look = { name: "Shop theme", roles: { brand_primary: "#1f4e79", accent: "#1f4e79", page_bg: "#f7f8fa", card: "#ffffff", text: "#1b2733", success: "#2e7d4f", error: "#b3261e" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded", field_look: "filled", field_label: "inside_field", field_focus_role: "accent" } };
beforeEach(async () => {
  rig = await startRig([B, EXTRA]);
  rig.side.payproPlan = B.appId;
  const offer = await rig.offer("PayPro shop", "paypro", [rig.product(B, "new_1"), rig.product(EXTRA, "new_2", { addon: true, addon_route: "special" })], {}, { paypro: { delivery: "iframe" } });
  const [plain, extra] = offer.products;
  const welcome = await rig.screen("Welcome", [rig.words("shop_welcome", "Hello."), rig.go("shop_go", "See the plans")]);
  const checkout = await rig.screen("Checkout", [{ type: "Checkout", question_id: "shop_checkout", props: { source: { offer: offer.id }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", products: [plain.key], picked_first: plain.key } }]);
  const more = await rig.screen("One more thing", [{ type: "Checkout", question_id: "shop_extra", props: { source: { offer: offer.id }, mode: "one_tap",
    show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "theme", price_shown: "total", products: [extra.key] } }]);
  quote = await rig.quote("plans", welcome, [checkout, more, await rig.screen("Thanks", [rig.words("shop_thanks", "Your plan is on its way.")])]);
  theme = (await rig.api("POST", "/themes", look)).item;
  await rig.api("PUT", `/funnels/${quote.funnel}/theme`, { theme_json: { theme_id: theme.id } });
  await button("#0E7A4B", "#FFFFFF");
}, 120_000);
afterEach(() => rig.stop());

/** 'Button' and, when given, 'Button text' of the funnel's theme, typed where the operator types them: Themes, Colours. */
async function button(fill: string, words?: string) {
  const { page, context } = await rig.visitor(1280, false);
  try {
    await page.goto(`${rig.editor}/admin/leadgen/quotes/${quote.id}/edit`);
    await page.locator('[data-tab="themes"]').click();
    await page.locator('[data-insp-screen="theme-colours"]:visible').first().click({ timeout: 3000 }).catch(() => {});
    const box = (name: string) => page.locator(`input[aria-label="${name} colour value"]:visible`).first();
    await box("Button").waitFor();
    await box("Button").fill(fill);
    if (words) await box("Button text").fill(words);
    await page.keyboard.press("Tab");
    await page.waitForTimeout(500);
    await picture(page, "3-theme-" + fill.slice(1), false);
    const sent = page.waitForResponse(res => /^(PUT|PATCH|POST)$/.test(res.request().method()) && res.url().includes("theme"));
    sent.catch(() => {});
    await page.locator("[data-insp-host-save]:visible, #lg-theme-save:visible").first().click();
    const all = page.locator("[data-insp-save-all]:visible");
    await all.click({ timeout: 1500 }).catch(() => {});
    const reply = await sent;
    if (!reply.ok()) throw new Error(`${reply.url()} ${reply.status()} ${await reply.text()}`);
    console.error("T30.3 theme: " + reply.url().replace(/.*leadgen/, "") + " " + reply.request().postData()?.slice(0, 500));
  } catch (error) {
    await picture(page, "3-theme-stuck", false);
    throw new Error(String(error).slice(0, 700) + " | shown: " + (await words_(page)).slice(0, 900));
  } finally { await context.close(); }
}

/** A new visitor pays plan B in PayPro's frame, then accepts the extra offer; what stands under the frame that opens then. */
async function extraOffer(width: number, name: string) {
  // Another person: the app account that has paid already can't buy plan B again.
  rig.side.payproPaid = [];
  const visit = await rig.visitor(width, BUYERS[people++ % BUYERS.length]), { page, paypro } = visit;
  await page.goto(quote.address);
  await page.getByText("See the plans").click();
  const pay = page.locator('[data-question-id="shop_checkout"] button:visible, [data-lg-pay-confirm]:visible').last();
  await pay.waitFor();
  for (let i = 0; i < 20 && !paypro.length; i++) { if (await pay.isVisible() && await pay.isEnabled()) await pay.click().catch(() => {}); await page.waitForTimeout(500); }
  expect(paypro, "PayPro's shop opens for plan B").toHaveLength(1);
  rig.side.payproPaid.push({ attemptId: paypro[0]!.url.searchParams.get("x-attemptId")!, at: new Date().toISOString() });
  const accept = page.getByRole("button", { name: "Add to my plan" });
  await page.getByText("9.99").first().waitFor({ timeout: 40_000 });
  await accept.click();
  await expect.poll(() => paypro.length, { timeout: 15_000 }).toBe(2).catch(async error => {
    await picture(page, `3-stuck-${name}-${width}`);
    throw new Error(`${error.message} | shown: ${await words_(page)} | asked: ${rig.side.asked.map(one => one.method + new URL(one.url).pathname).join(" ")} | first: ${paypro[0]!.url.search} | refused: ${visit.refused} | errors: ${visit.errors}`);
  });
  expect(paypro[1]!.frame).toBe(true);
  const button = page.getByRole("button", { name: "Checkout not showing?" });
  await button.waitFor({ timeout: 30_000 });
  await button.scrollIntoViewIfNeeded();
  await page.mouse.move(1, 1);
  await page.waitForTimeout(1200);
  await picture(page, `3-${name}-${width}`, false);
  const out = await button.evaluate((el: Obj) => {
    const s = (globalThis as Obj).getComputedStyle(el), box = el.getBoundingClientRect();
    const frame = [...(globalThis as Obj).document.querySelectorAll("iframe")].filter((f: Obj) => f.checkVisibility() && /payproglobal/.test(f.src)).map((f: Obj) => f.getBoundingClientRect().bottom);
    const line = ["Top", "Right", "Bottom", "Left"].map(side => s["border" + side + "Style"] === "none" ? 0 : parseFloat(s["border" + side + "Width"]));
    return { fill: s.backgroundColor, picture: s.backgroundImage, words: s.color, line, outline: s.outlineStyle === "none" ? 0 : parseFloat(s.outlineWidth), shadow: s.boxShadow, opacity: s.opacity, under: frame.length === 1 && box.top >= frame[0], width: box.width };
  });
  const asked = paypro[1]!.url.searchParams;
  await visit.context.close();
  return { ...out, kind: asked.get("x-kind") };
}

describe.each([390, 1280])("at %i", width => {
  it("row 1: the button under PayPro's frame has the theme's colour, white words and no border line", async () => {
    const seen = await extraOffer(width, "green");
    expect(seen).toMatchObject({ kind: "upsell", under: true, fill: GREEN, picture: "none", words: WHITE, line: [0, 0, 0, 0], outline: 0, opacity: "1" });
  }, 120_000);
  it("row 2: after the theme's button colour is changed, a new visitor sees the new colour", async () => {
    const before = await extraOffer(width, "before");
    await button("#7A0E4B");
    const seen = await extraOffer(width, "plum");
    expect([before.fill, seen.fill]).toEqual([GREEN, PLUM]);
    expect(seen).toMatchObject({ kind: "upsell", under: true, picture: "none", words: WHITE, line: [0, 0, 0, 0], outline: 0 });
  }, 150_000);
});
