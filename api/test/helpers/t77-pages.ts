import { planChoice } from "./event-plan-choice";
import type { Locator, Page, Request as BrowserRequest } from "playwright";
import { expect, vi } from "vitest";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { saveSection } from "./dyn-look-section-save";
import { operator } from "./t37-operator";
import type { startSales, Store } from "./t56-sales";
import { addSite } from "./x06-a2-sqlite";
import { openPlace } from "./quote-tabs";

type Sales = Awaited<ReturnType<typeof startSales>>;
const receiver = "https://partner-two.example/lead";
let count = 0;

async function makeReceiver({ api }: Store) {
  const samples: { method: string; url: string; body: string }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url !== receiver) throw Error("Unexpected destination " + request.url);
    samples.push({ method: request.method, url: request.url, body: await request.text() });
    return Response.json({ status: "accepted" });
  });
  const { id } = await api("POST", "/offers", {
    offer_name: "Receiver", provider: "Receiver", activity: "quote_funnel", vertical: "life",
    conversion_tracking_method: "s2s_postback", placements: ["pl-receiver"], calls_provider_api: true,
    cap_enabled: false, offer_type: "cpl", bid_source: "static", static_bid_value: 5, static_bid_currency: "USD",
  });
  const path = "/offers/" + id;
  await api("PATCH", path, {
    endpoint_production: receiver, endpoint_staging: receiver, request_method: "POST",
    static_logo_url: "/media/x.png", static_headline: "Receiver",
    send_only_json: { display: "send_only", accept: { kind: "any_ok" } },
  });
  await api("POST", path + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [
      { path: "lead.email", name: "email", type: "string", required: false, source: "answer", internal_field: "email" },
    ] } },
    carrier_parse_json: { fields: { carrier_name: "Receiver" } },
  });
  const test = await api("POST", path + "/test", { environment: "production", sample_answers: { email: "sample@example.com" } });
  expect(samples).toMatchObject([{ method: "POST", url: receiver }]);
  expect(test).toMatchObject({ test_status_saved: true, send_only: { accepted: true } });
  const offer = await api("GET", path);
  return { id, placement: offer.placements[0].id };
}

async function show(page: Page, control: Locator) {
  await control.waitFor({ state: "attached" });
  const tab = await control.locator("xpath=ancestor::*[@data-insp-tab][1]").all();
  if (tab.length && !await control.isVisible()) {
    const name = await tab[0]!.getAttribute("data-insp-tab");
    await page.locator('[data-insp-tab-btn="' + name + '"]:visible').first().click();
  }
  for (const group of await control.locator("xpath=ancestor::details[not(@open)]").all()) {
    await group.locator(":scope > summary").click();
  }
  await control.waitFor();
  return control;
}

export async function leadEditor(sales: Sales) {
  const store = await sales.empty();
  const { api, db } = store;
  addSite(db, "club", "Club", "health");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('club','club.example','active')").run();
  const offer = await makeReceiver(store);
  const page = await store.windowFor(true);
  page.on("dialog", d => d.accept());
  const op = operator(page, store.editor);

  async function quote(on: "Welcome" | "Details") {
    const slug = "leads-" + ++count;
    const q = await api("POST", "/quotes", {
      quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"], status: "active",
    });
    const f = q.funnels[0], variant = f.variants[0];
    await markNewerEngine(db, f.public_id);
    const { id } = await api("POST", "/auctions", { auction_name: "Leads", quote_id: q.id, status: "active" });
    await api("PUT", "/auctions/" + id + "/offers", {
      offers: [{ offer_placement_id: offer.placement, static_order: 0, enabled: true }],
    });

    const question = { question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string" };
    async function screen(name: string) {
      const email = name === on;
      return api("POST", "/sections", {
        section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life",
        status: "active", continue_mode: "button", content_json: { components: [
          { type: "TextBlock", question_id: "line_" + name, props: { role: "heading", text: name + " screen" } },
          ...(email ? [{ type: "EmailInputQuestion", ...question, required: false, props: { label: "Email" } }] : []),
          { type: "ContinueButton", question_id: "next_" + name, props: { label: "Continue" } },
        ] },
        selected_offers: email ? [offer.id] : [],
        answer_maps: email ? [{ ...question, offer_id: offer.id, offer_payload_field_path: "lead.email",
          provider_expected_type: "string", required_for_offer: false }] : [],
      });
    }
    const welcome = await screen("Welcome"), details = await screen("Details");
    const section = on === "Welcome" ? welcome : details;
    await api("PUT", "/quotes/" + q.public_id + "/shared-page", { sections: [{ section_id: welcome.id, position: 0 }] });
    await api("PUT", "/variants/" + variant.public_id, {
      pages: [{ name: "Details", slots: [{ kind: "fixed", section_id: details.public_id }] }],
    });
    await api("PUT", "/funnels/" + f.public_id + "/frame", { frame_config_json: {
      version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
      back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
    } });
    await api("PUT", "/dyn/l1/variables?quote_id=" + q.public_id, { v: 1, samples: {},
      calcs: [{ id: "c1", label: "Score", tree: { num: 7 } }],
      timers: [{ id: "t1", label: "Sale", start: welcome.public_id, seconds: 30 }],
    });

    const state = () => db.prepare("SELECT enabled FROM leadgen_site_quotes WHERE quote_id=? AND site_id='club'")
      .get(q.id) as { enabled: number } | undefined;
    expect(state()).toBeUndefined();
    function mapped() {
      expect(db.prepare(`SELECT question_id FROM leadgen_section_answer_maps WHERE section_id=? AND offer_id=?
        AND offer_payload_field_path='lead.email' AND internal_field='email' AND mapping_status='complete'`).all(section.id, offer.id)).toEqual([{ question_id: "q_email" }]);
    }
    async function auction(value: number | null) {
      await op.board(q.public_id, f.public_id);
      await op.tab("Settings");
      const pick = page.locator("#lg-auction-id:visible");
      const wanted = String(value ?? "");
      if (await pick.inputValue() !== wanted) {
        await pick.selectOption(wanted);
        await op.sends(() => page.locator("[data-funnel-settings-save]:visible").click(), /\/variants\//);
      }
      expect(db.prepare("SELECT auction_id FROM leadgen_funnel_variants WHERE public_id=?").get(variant.public_id))
        .toMatchObject({ auction_id: value });
      mapped();
    }
    await auction(id);

    async function rule(field: "Score" | "Sale" | "Remove") {
      await op.screen(section.public_id, q.public_id);
      const layer = page.locator('[data-outline-qid="q_email"] [data-outline-row]').first();
      await layer.waitFor({ state: "attached" });
      if (!await layer.isVisible()) await page.locator('[data-rail-tab="layers"]').click();
      await op.part("q_email");
      await op.tab("Show when");
      const pick = (part: string) => page.locator('[data-inspector-cond="' + part + '"]:visible');
      if (field === "Remove") {
        expect(await pick("when").inputValue()).toBe("dyn:l1:calc_c1");
        await page.locator("[data-rules-remove-condition]:visible").click();
      } else {
        await page.locator("[data-rules-add-condition]:visible").first().click();
        await pick("when").selectOption({ label: field === "Score" ? "Score (calculation)" : "Sale has ended" });
        await pick("op").selectOption("eq");
        if (field === "Score") {
          await pick("value").fill("7");
          await pick("value").press("Tab");
        } else await page.locator('[data-inspector-cond="value-enum"]:visible, [data-inspector-cond="value-bool"]:visible')
          .selectOption({ label: "Yes" });
      }
      await saveSection(page);
      checkSaved(field);
    }
    function checkSaved(field: "Score" | "Sale" | "Remove") {
      mapped();
      const saved = db.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(section.id) as { content_json: string };
      const email = JSON.parse(saved.content_json).components.find((part: { question_id: string }) => part.question_id === "q_email");
      expect(email).toMatchObject({ internal_field: "email" });
      if (field === "Remove") expect(email.conditional).toBeFalsy();
      else {
        const condition = email.conditional.conditions?.[0] ?? email.conditional;
        expect(condition).toMatchObject({ when: field === "Score" ? "dyn:l1:calc_c1" : "dyn:l1:timer_t1_ended", op: "eq" });
        expect(String(condition.value)).toBe(field === "Score" ? "7" : "true");
      }
    }

    // Launch (4cee1a05b) gives Club its own settings disclosure and Save.
    const row = page.locator('details[data-site-id="club"]').filter({ has: page.locator("[data-site-name]", { hasText: /^Club$/ }) });
    const tick = row.locator("[data-site-enabled]");
    async function inspect() {
      await op.list(q.public_id, f.public_id);
      const panel = page.locator("#lg-preflight-panel:visible");
      await panel.waitFor();
      // T272 keeps the old message hidden and draws each finding in data-check-said.
      const blockers = await panel.locator(':is([data-problem-severity="error"], [data-preflight-code]) > [data-check-said]:visible').allInnerTexts();
      const warnings = await panel.locator('[data-problem-severity="warning"] > [data-check-said]:visible').allInnerTexts();
      expect(await panel.getAttribute("data-preflight-state")).toBe(blockers.length ? "blocked" : "pass");
      const enabled = state()?.enabled === 1;
      expect(await tick.isChecked()).toBe(enabled);
      return { enabled, blockers, warnings };
    }
    async function publish(on: boolean) {
      await op.board(q.public_id, f.public_id);
      await openPlace(page, "activation");
      await op.settle();
      if (on) {
        const address = await show(page, row.getByLabel("Address", { exact: true }));
        if (await address.isEditable()) await address.fill(slug);
        await show(page, tick);
        if (await tick.isEnabled()) await tick.check();
        const save = await show(page, row.locator("[data-save-activation]"));
        if (await save.isEnabled()) await save.click();
        await op.settle();
        const confirm = page.locator("[data-publish-anyway]:visible");
        if (await confirm.isVisible() && await confirm.isEnabled()) await confirm.click();
      } else {
        const off = await show(page, row.locator("[data-deactivate]"));
        await op.sends(async () => {
          await off.click();
          await op.button("Turn off").click();
        }, /\/activation\/club$/);
        expect(db.prepare("SELECT updated_at > created_at AS paused FROM leadgen_site_quotes WHERE quote_id=? AND site_id='club'")
          .get(q.id)).toMatchObject({ paused: 1 });
      }
      await op.settle();
      return inspect();
    }
    return { rule, async noAuction() { await auction(null); checkSaved("Score"); }, publish, inspect };
  }
  return { quote };
}

const pixel = "1234567890";

async function shopConnection(store: Store) {
  const p = await store.windowFor(true);
  try {
    const op = operator(p, store.editor);
    await p.goto(store.editUrl + "#tab=dyn-connectors");
    await openPlace(p, "dyn-connectors");
    await p.locator("[data-l11-add]:visible").click();
    await p.locator('[data-l11-choice="facebook_server"]:visible').click();
    const form = p.locator("[data-l11-editor]");
    await form.locator('[name="name"]').fill("Shop");
    await form.locator('[name="pixel_id"]').fill(pixel);
    for (const name of ["browser", "server"]) await form.locator('[name="' + name + '"]').check();
    await form.locator('[name="capi_token"]').fill("fixture");
    await op.sends(() => form.getByRole("button", { name: "Save key", exact: true }).first().click(), /\/capi_token$/);
    await form.locator("[data-l11-done]").click();
    await form.waitFor({ state: "hidden" });
    await p.locator("[data-insp-screen=scr-event-plan]:visible").click();
    await p.locator('[data-l11-moment="purchase"] [aria-label^="Add cell for Purchase and Shop"]').click();
    const cell = p.locator("[data-l11-cell][open]");
    await cell.locator('[name="event"]').fill("Purchase");
    for (const [name, source] of [
      ["value", "Predicted value"], ["actual_amount", "Event amount"],
      ["currency", "Event currency"], ["transaction_id", "Event ID"],
    ] as const) {
      await cell.locator("[data-l11-add-field]").click();
      const row = cell.locator("[data-l11-cell-field]").last();
      await row.locator('[name="field_name"]').fill(name);
      await row.locator("summary").click();
      await planChoice(row, "group", "Custom data");
      if (source === "Event ID") {
        await planChoice(row, "source_kind", "Event detail");
        await planChoice(row, "event_detail", source);
      } else {
        await planChoice(row, "source_kind", "Variable");
        await row.locator("[data-dyn-var-target]").click();
        const picker = p.locator("#lg-dyn-var-picker");
        await picker.locator('input[type="search"]').fill(source.replace("Event ", ""));
        await picker.getByRole("button", { name: new RegExp("^" + source + "\\b", "i") }).first().click();
        await picker.waitFor({ state: "hidden" });
      }
    }
    await cell.getByText("Only when", { exact: true }).click();
    for (const rule of ["plans_only", "only_if_browser_fired"]) await cell.locator('[name="' + rule + '"]').check();
    await cell.locator("[data-l11-apply-cell]").click();
    await cell.waitFor({ state: "hidden" });
    // The editor loads itself again after this save, so the reply's body may be gone: its status is enough.
    const [saved] = await Promise.all([p.waitForResponse(r => r.request().method() !== "GET" && /\/connectors$/.test(new URL(r.url()).pathname)), p.locator("[data-l11-save]:visible").click()]);
    expect(saved.status()).toBe(200);
  } finally { await p.context().close(); }
}

interface PurchasePost {
  envelope: { event_id: string; moment: string; props: { transaction_id: string; first_purchase: string } };
  values: Record<string, unknown>;
  cells: string[];
  fb_fired: string[];
}
interface Purchase {
  event_name: string;
  event_id: string;
  custom_data: Record<string, unknown>;
}

async function capture(request: BrowserRequest) {
  const headers = new Headers(await request.allHeaders());
  headers.delete("content-length");
  headers.set("CF-Connecting-IP", "192.0.2.56");
  headers.set("CF-IPCountry", "US");
  const url = request.url(), body = request.postData()!;
  return { body, request: (data = body) => new Request(url, { method: "POST", headers, body: data }) };
}

async function stopBeforeConfirmation(store: Store) {
  const { p, email } = await store.visit([""], false);
  try {
    // Keep the browser waiting for the intent. Only the worker gets to finish the request.
    const intent = "**/lg/dyn/pay/stripe/intent*";
    await p.route(intent, () => {});
    await email.fill("other-" + crypto.randomUUID().slice(0, 12) + "@example.com");
    await p.getByRole("button", { name: "Continue", exact: true }).first().tap();
    await p.getByLabel("Test card", { exact: true }).fill("4242 4242 4242 4242");
    const [request] = await Promise.all([
      p.waitForRequest(intent), p.locator(".lg-dyn-pay-submit:visible:enabled").tap(),
    ]);
    const response = await store.send((await capture(request)).request());
    expect(response.status).toBe(200);
    const { subscriptionId } = await response.json() as { subscriptionId: string };
    expect(subscriptionId).toMatch(/^sub_/);
    expect(store.db.prepare("SELECT status FROM leadgen_dyn_pay_attempts WHERE provider_ref=?").get(subscriptionId))
      .toMatchObject({ status: "requires_payment" });
    expect(store.cards.confirmations).toBe(1);
    expect(store.cards.charges).toHaveLength(1);
    return subscriptionId;
  } finally { await p.context().close(); }
}

export async function paidVisit(sales: Sales) {
  const store = await sales.fresh("Pay");
  await shopConnection(store);
  const posts: Awaited<ReturnType<typeof capture>>[] = [];
  const sale = await store.pay([""], "facebook", async p => {
    await p.route("**/lg/dyn/events*", async route => {
      const request = route.request();
      if (request.method() !== "POST" || JSON.parse(request.postData()!).envelope.moment !== "purchase") {
        return route.fallback();
      }
      posts.push(await capture(request));
      await route.fulfill({ status: 202, json: { accepted: 1 } });
    });
  });
  expect(sale.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
  expect(sale.subscriptions).toEqual([{ id: expect.stringMatching(/^sub_/), price: "price_fixture4" }]);
  const id = sale.subscriptions[0]!.id;
  expect(store.db.prepare("SELECT status, amount_cents, currency FROM leadgen_dyn_pay_attempts WHERE provider_ref=?").get(id))
    .toMatchObject({ status: "succeeded", amount_cents: 2499, currency: "USD" });
  expect(posts).toHaveLength(1);
  const post = posts[0]!;
  const original: PurchasePost = JSON.parse(post.body);
  expect(original).toMatchObject({
    envelope: { event_id: id, props: { transaction_id: id, kind: "plan", first_purchase: "unknown" } },
    fb_fired: [pixel], values: { "ready:m_amount": 24.99, "ready:m_currency": "USD" },
  });
  expect(original.cells).toHaveLength(1);
  const browser = sale.events.filter(e => e.from === "browser" && e.name === "Purchase");
  expect(browser).toEqual([{ name: "Purchase", from: "browser", pixel, id }]);

  function purchases(): Purchase[] {
    return store.server.flatMap(request => {
      const data: Purchase[] = JSON.parse(request.body).data;
      const found = data.filter(event => event.event_name === "Purchase");
      if (found.length) expect(request.path.split("/").at(-2)).toBe(pixel);
      return found;
    });
  }
  expect(purchases()).toEqual([]);
  return {
    id, original, purchases, browserIds: browser.map(e => e.id),
    replaceId(other: string): PurchasePost {
      expect(other).not.toBe(id);
      return JSON.parse(post.body.replaceAll(id, other));
    },
    async replay(body: PurchasePost) {
      const response = await store.send(post.request(body === original ? post.body : JSON.stringify(body)));
      // The refusal can be an acknowledgement with no sends, or a client error.
      expect(response.ok || (response.status >= 400 && response.status < 500),
        response.status + " " + await response.text()).toBe(true);
    },
    stopBeforeConfirmation: () => stopBeforeConfirmation(store),
  };
}
