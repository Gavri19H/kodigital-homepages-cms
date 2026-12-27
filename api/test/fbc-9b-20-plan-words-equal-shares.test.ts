import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LG_CLIP_REVEAL_SCRIPT } from "../src/admin/leadgen/clip-reveal";
import { planRuleWords } from "../src/admin/leadgen/dynamic/l8/ui-offer-settings";
import admin from "../src/admin/router";
import { DEFAULT_OFFER_SETTINGS, validateOfferDoc, type OfferDoc, type OfferProduct } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const offers = "/admin/leadgen/dyn/l8/offers";
const split = "/admin/leadgen/dyn/l8/auctions/lga_plans";
const membersPath = "/api" + split + "/members";
const regular: OfferProduct = {
  key: "ongoing", name: "Standard <Plus> & family", kind: "subscription", addon: false, regular_cents: 2999,
  interval: { unit: "week", count: 4 }, provider_ref: "price_standard", labels: [],
};
const intro: OfferProduct = {
  ...regular, key: "intro", name: "First week", interval: { unit: "week", count: 1 }, renews_into: "ongoing",
  regular_cents: 1590, first_cents: 620, trial_days: 3, app_plan_id: "starter", provider_ref: "price_intro",
};
const addon: OfferProduct = {
  key: "unlock", name: "Feature", kind: "one_time", addon: true, interval: { unit: "once", count: 1 },
  regular_cents: 500, first_cents: 0, trial_days: 0, addon_route: "feature_unlock", app_plan_id: "unlock<&>",
  provider_ref: "price_feature", labels: [],
};
let db: SqliteDb;
beforeEach(() => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
});
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

function offer(name: string, products: OfferProduct[] = [regular]): OfferDoc {
  return {
    name, provider: "stripe", mode: "test", products, price_lists: [], codes: { from_link: false, items: [] },
    settings: { ...DEFAULT_OFFER_SETTINGS, currency: { code: "CAD", show: "offer", rates: [] } },
  };
}

async function postOffer(doc: OfferDoc): Promise<string> {
  const result = await call(db, "POST", "/api" + offers, doc);
  expect(result.status).toBe(201);
  return result.json.id as string;
}

it("renders each POST-saved plan's first charge, trial, regular price, renewal and payment details as text", async () => {
  const doc = offer("Subscription and extra", [intro, { ...regular, renews_into: "ongoing" }, addon]);
  const id = await postOffer(doc);
  const changes = db.prepare("SELECT total_changes()");
  const before = changes.get();
  const html = await page(db, offers + "/" + id);
  const editor = miniDocument(html);
  const lines = editor.querySelectorAll("[data-l8-product] [data-l8-plan-rule]");
  const words = lines.map(line => line.textContent);
  expect(lines.map(line => line.closest("details")?.hasAttribute("open"))).toEqual([false, false, false]);
  expect(editor.querySelectorAll('[data-l8-product] details summary').map(label => label.textContent)).toEqual(["More", "More", "More"]);
  expect(words).toEqual([
    "After a 3-day trial, the first charge is CAD 6.20 for 1 week. The regular price is CAD 15.90. " +
      "It then renews into Standard <Plus> & family at CAD 29.99 every 4 weeks. App plan ID starter.",
    "Today, the first charge is CAD 29.99 for 4 weeks. It then renews into the same plan at CAD 29.99 every 4 weeks.",
    "Today, the one-time charge is CAD 0.00. The regular price is CAD 5.00. " +
      "It uses the feature unlock add-on route. App plan ID unlock<&>.",
  ]);
  expect(doc.products.map(product => planRuleWords(product, doc.products, doc))).toEqual(words);
  expect(lines.every(line => line.tagName === "P" && line.children.length === 0)).toBe(true);
  expect(html).toContain("Standard &lt;Plus&gt; &amp; family at CAD 29.99");
  expect(changes.get()).toEqual(before);
});

it("shows no saved rule in the empty editor or its new-product template", async () => {
  const editor = miniDocument(await page(db, offers + "/new"));
  function checkEmpty(root: MiniNode) {
    const rules = root.querySelectorAll("[data-l8-plan-rule]").filter(el => !el.closest("script,style"));
    expect(rules.map(el => [el.tagName, el.textContent])).toEqual([]);
    for (const template of root.querySelectorAll("template")) checkEmpty(template.content!);
  }
  checkEmpty(editor.root);
});

it("shows the real POST rejection verbatim only on the affected legacy plan", async () => {
  const doc = offer("Renewal plans", [regular, intro]);
  const id = await postOffer(doc);
  const invalid = { ...doc, products: [regular, { ...intro, interval: { unit: "week", count: 2 } }] };
  const rejected = await call(db, "POST", "/api" + offers, invalid);
  expect(rejected.status).toBe(400);
  const issues = validateOfferDoc(invalid).issues;
  expect(rejected.json.issues).toEqual(issues);
  expect(issues.map(issue => issue.path)).toEqual(["products[1].interval"]);

  // The current POST refuses this interval. Reproduce an older saved value in the POST-created row.
  db.prepare(`UPDATE leadgen_dyn_products SET interval_count = 2 WHERE key = ?
    AND product_offer_id = (SELECT id FROM leadgen_dyn_product_offers WHERE public_id = ?)`).run(intro.key, id);
  const editor = miniDocument(await page(db, offers + "/" + id));
  const lines = editor.querySelectorAll("[data-l8-product] [data-l8-plan-rule]");
  expect(lines.map(line => line.textContent)).toEqual([planRuleWords(regular, doc.products, doc), issues[0]!.message]);
  expect(lines.map(line => line.closest("details")?.hasAttribute("open"))).toEqual([false, true]);
  expect(editor.querySelectorAll('[name="count"]').map(input => input.value)).toEqual(["4", "2"]);
});

it("uses the offer validator for App plan ID and one-time restrictions with only the binding context", () => {
  const drafts: OfferDoc[] = [
    { ...offer("App buyers"), payment_settings: { identity: "app_account", plan_source: "offer" } },
    { ...offer("App pricing"), payment_settings: { identity: "email", plan_source: "app_account" } },
    offer("Stripe add-on", [{ ...addon, app_plan_id: undefined }]),
    offer("One-time main plan", [{ ...addon, addon: false }]),
  ];
  for (const doc of drafts) {
    const [issue] = validateOfferDoc(doc).issues;
    expect(issue?.path).toMatch(/^products\[0\]\.(app_plan_id|kind)$/);
    expect(planRuleWords(doc.products[0]!, doc.products, {
      provider: doc.provider, payment_settings: doc.payment_settings,
    })).toBe(issue!.message);
  }
});

async function splitEditor() {
  const document = miniDocument(await page(db, split + "?inspector=1"));
  const script = document.querySelectorAll("script").find(el => el.textContent.includes("window.lgRulesBuilder = api;"))!;
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env(db)));
  runInNewContext(script.textContent.split(LG_CLIP_REVEAL_SCRIPT)[1]!, { document, window: {}, fetch });
  const form = document.getElementById("l8-members-form")!;
  const equal = form.querySelectorAll("button").find(button => button.textContent === "Make shares equal")!;
  equal.disabled = equal.hasAttribute("disabled"); // mini-DOM keeps parsed attributes separate from DOM properties.
  const boxes = () => form.querySelectorAll('[data-l8-member] input');
  const total = document.getElementById("l8-total")!;
  return { document, form, equal, boxes, total, fetch };
}

function addAuction() {
  db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES (?, ?, 'static')")
    .run("lga_plans", "Plan split");
}

it("fills three share boxes locally and sends the existing members PUT only when Save shares is submitted", async () => {
  addAuction();
  const members = [];
  for (const [name, share] of [["First", 0], ["Second", 20], ["Third", 40]] as const) {
    members.push({ offer: await postOffer(offer(name)), share });
  }
  expect((await call(db, "PUT", membersPath, { members })).status).toBe(200);
  const { document, form, equal, boxes, total, fetch } = await splitEditor();
  const save = form.querySelector('[type="submit"]')!;
  expect(save.textContent).toBe("Save shares");
  expect(equal.parentNode).toBe(save.parentNode);
  expect(equal.getAttribute("type")).toBe("button");
  expect(total.textContent).toBe("Shares add up to 60 % — visitors are split in proportion");
  const changes = db.prepare("SELECT total_changes()");
  const before = changes.get();
  equal.click();
  expect(boxes().map(box => box.value)).toEqual(["33.33", "33.33", "33.34"]);
  expect(total.textContent).toBe("Shares add up to 100 %");
  expect(fetch).not.toHaveBeenCalled();
  expect(changes.get()).toEqual(before);

  for (const box of boxes()) Object.assign(box, { reportValidity: () => true });
  form.fire("submit"); // The mini-DOM does not implement the submit button's native default action.
  await vi.waitFor(() => expect(document.getElementById("l8-message")!.textContent).toBe("Saved"));
  const expected = members.map((member, i) => ({ offer: member.offer, share: [33.33, 33.33, 33.34][i] }));
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0]!;
  expect([url, init.method, JSON.parse(String(init.body))]).toEqual([membersPath, "PUT", { members: expected }]);
  expect((await call(db, "GET", membersPath)).json.members).toMatchObject(expected);
});

it("handles an empty split and a single offer added with the existing editor", async () => {
  addAuction();
  await postOffer(offer("Only offer"));
  const { document, equal, boxes, total, fetch } = await splitEditor();
  expect(equal.disabled).toBe(true);
  equal.click();
  expect(fetch).not.toHaveBeenCalled();
  document.getElementById("l8-add")!.click();
  await vi.waitFor(() => expect(boxes()).toHaveLength(1));
  expect(equal.disabled).toBe(false);
  boxes()[0]!.value = "12";
  equal.click();
  expect(boxes()[0]!.value).toBe("100.00");
  expect(total.textContent).toBe("Shares add up to 100 %");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps the remainder within the share range and displays an exact total for larger splits", async () => {
  addAuction();
  const members: Array<{ offer: string; share: number }> = [];
  for (const [count, share, last] of [[6, "16.67", "16.65"], [120, "0.83", "1.23"], [198, "0.50", "1.50"]] as const) {
    while (members.length < count) {
      // Ruling: a split with every share at 0 is refused at save, so the first offer carries the share.
      members.push({ offer: await postOffer(offer("Offer " + (members.length + 1))), share: members.length ? 0 : 100 });
    }
    expect((await call(db, "PUT", membersPath, { members })).status).toBe(200);
    const { boxes, equal, total, fetch } = await splitEditor();
    equal.click();
    expect(boxes().map(input => input.value)).toEqual([...Array(count - 1).fill(share), last]);
    expect(total.textContent).toBe("Shares add up to 100 %");
    expect(fetch).not.toHaveBeenCalled();
  }
});
