// S0-0115 points 3, 4, 5, 9 and S0-0114: a rule saved while another window changes it, while someone types, and when the
// answer is lost. Both rule dialogs of the new editor, pressed on the page; the stored rule is read from the server.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Page, Route } from "playwright";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { withOpened } from "./helpers/rule-opened";
import { env } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test/admin/leadgen";
const clash = (what: string) => `Someone else changed ${what}. Save again to use yours.`; // by name and new value, as decided for X86
const LOST = "The server did not answer. Reload to see what is stored.";
const SINCE = "Rule saved. What you typed since then is not saved yet.";
let editor: Editor, page: Page, quote: string, variant: string, auction: string;
const offers: number[] = [];

async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const res = await editor.call(method, path, await withOpened(env(editor.db).DB, method, path, body));
  expect(res.status, `${method} ${path}: ${res.text}`).toBeLessThan(300);
  return JSON.parse(res.text);
}
const one = (sql: string, ...values: string[]) => editor.db.prepare(sql).get(...values) as Obj;
beforeAll(async () => {
  editor = await startEditor();
  ({ page } = editor);
  quote = editor.ids.quote;
  page.on("dialog", d => void d.accept());
  const { activity, verticals } = fixture().quote as { activity: string; verticals: string[] };
  variant = one("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id JOIN leadgen_quotes q ON q.id = f.quote_id WHERE q.public_id = ? LIMIT 1", quote).public_id as string;
  auction = (await api("POST", "/auctions", { auction_name: "Auction", quote_id: one("SELECT id FROM leadgen_quotes WHERE public_id = ?", quote).id, activity, vertical: verticals[0] })).public_id as string;
  for (const name of ["Offer A", "Offer B"]) {
    const made = await api("POST", "/offers", { offer_name: name, activity, vertical: verticals[0], placements: ["default"], conversion_tracking_method: "s2s_postback", offer_type: "cpl", cap_enabled: false, calls_provider_api: false, bid_source: "static" });
    editor.db.prepare("UPDATE leadgen_offers SET status = 'active', banner_url_template = 'https://partner.example.com/go' WHERE public_id = ?").run(made.public_id as string);
    offers.push(one("SELECT id FROM leadgen_offers WHERE public_id = ?", made.public_id as string).id as number);
  }
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });
beforeEach(async () => { await page.unroute("**/*"); });

const press = (selector: string) => page.locator(selector).first().evaluate(el => (el as unknown as { click(): void }).click());
const fill = (selector: string, value: string) => page.locator(selector).fill(value);

const kinds = {
  "routing rule": {
    table: "leadgen_quote_routing_rules", modal: "#lg-qr-modal", name: "[data-qr-modal-name]", priority: "[data-qr-modal-priority]", save: "[data-qr-save]", add: "[data-qr-new]",
    list: () => `/quotes/${quote}/routing-rules`, one: (id: string) => `/routing-rules/${id}`, edit: (id: string) => `[data-rule-public-id="${id}"] [data-qr-edit]`,
    body: { conditions_json: { groups: [] }, value_multiplier: 2 },
    open: async () => { await page.goto(`${ORIGIN}/quotes/${quote}/edit#tab=builder`); await page.reload(); },
  },
  "funnel rule": {
    table: "leadgen_funnel_rules", modal: "#lg-frr-modal", name: "#lg-frr-name", priority: "#lg-frr-priority", save: "[data-lg-frr-save]", add: "[data-lg-frr-new]",
    list: () => `/variants/${variant}/rules`, one: (id: string) => `/variants/${variant}/rules/${id}`, edit: (id: string) => `[data-rule-public-id="${id}"] [data-frr-edit]`,
    body: { conditions_json: { groups: [] }, rule_type: "eligibility" },
    open: async () => { await page.goto(`${ORIGIN}/auction/${auction}/edit?tab=rules&quote=${quote}&version=${variant}`); await page.getByText("Offer rules", { exact: true }).first().click(); },
  },
};
type Kind = (typeof kinds)[keyof typeof kinds];
const make = async (kind: Kind, more: Obj = {}) => (await api("POST", kind.list(), { rule_name: "Rule", priority: 50, ...kind.body, ...more })).public_id as string;
const stored = async (kind: Kind, id: string) => ((await api("GET", kind.list())).items as Obj[]).find(rule => rule.public_id === id)!;
const words = (kind: Kind) => page.locator(kind.modal).innerText();
async function openRule(kind: Kind, id: string) {
  await kind.open();
  await page.locator(kind.edit(id)).first().waitFor({ state: "attached" });
  await press(kind.edit(id));
  await page.locator(kind.name).waitFor();
}
/** Holds the next save on its way until let() is called; `lose` stores it and loses only the answer. */
async function hold(kind: Kind, how: "late" | "lose" = "late") {
  let let_ = () => {}, came = () => {};
  const free = new Promise<void>(done => { let_ = done; }), arrived = new Promise<void>(done => { came = done; });
  let taken = false;
  await page.route("**/*", async (route: Route) => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (taken || !["PATCH", "POST"].includes(request.method()) || !/\/(routing-)?rules(\/|$)/.test(path)) return route.fallback();
    taken = true;
    came();
    if (how === "late") { await free; return route.fallback(); }
    await api(request.method(), path.replace(/^.*\/admin\/leadgen/, ""), request.postDataJSON());
    return route.abort();
  });
  return { arrived, let: let_ };
}

describe.each(Object.keys(kinds) as (keyof typeof kinds)[])("%s", name => {
  const kind = kinds[name];

  it("point 4: after the clash message a field put back to its opening value is saved, not dropped", async () => {
    const id = await make(kind);
    await openRule(kind, id);
    await api("PATCH", kind.one(id), { rule_name: "Theirs" });
    await fill(kind.name, "Mine");
    await press(kind.save);
    await expect.poll(() => words(kind)).toContain(clash("“Rule name” to “Theirs”"));
    expect((await stored(kind, id)).rule_name).toBe("Theirs");
    await fill(kind.name, "Rule");
    await press(kind.save);
    await expect.poll(async () => (await stored(kind, id)).rule_name).toBe("Rule");
    await expect.poll(() => page.locator(kind.modal).isVisible()).toBe(false);
  }, 60_000);

  it("point 9: what is typed while a save runs stays open, says it is unsaved, and is saved by the next press", async () => {
    const id = await make(kind);
    await openRule(kind, id);
    const way = await hold(kind);
    await fill(kind.name, "First");
    await press(kind.save);
    await way.arrived;
    await fill(kind.name, "Second");
    await press(kind.save); // a press while the save runs sends nothing of its own
    way.let();
    await expect.poll(() => words(kind)).toContain(SINCE);
    expect((await stored(kind, id)).rule_name).toBe("First");
    expect(await page.locator(kind.name).inputValue()).toBe("Second");
    await press(kind.save);
    await expect.poll(async () => (await stored(kind, id)).rule_name).toBe("Second");
    await expect.poll(() => page.locator(kind.modal).isVisible()).toBe(false);
  }, 60_000);

  it("a new rule: typed on while it is made, or its answer lost, it is still one rule", async () => {
    for (const how of ["late", "lose"] as const) {
      await kind.open();
      await page.locator(kind.add).first().waitFor({ state: "attached" });
      const id = await make(kind, { rule_name: "Copied " + how });
      await openRule(kind, id); // the dialog's own values, then as a new rule
      await press(kind.add);
      await page.locator(kind.name).waitFor();
      await fill(kind.name, "New " + how + " "); // the server stores it without the space
      if (name === "routing rule") {
        const row = page.locator(`${kind.modal} [data-qr-action="value_multiplier"]`);
        if (!/\bon\b/.test(await row.locator("[data-qr-action-toggle]").getAttribute("class") ?? "")) await press(`${kind.modal} [data-qr-action="value_multiplier"] [data-qr-action-toggle]`);
        await row.locator("input").fill("3");
      }
      const way = await hold(kind, how);
      await press(kind.save);
      await way.arrived;
      if (how === "late") { await fill(kind.priority, "77"); way.let(); }
      await expect.poll(() => words(kind)).toContain(how === "late" ? SINCE : LOST);
      await fill(kind.priority, "78");
      await press(kind.save);
      const mine = async () => ((await api("GET", kind.list())).items as Obj[]).filter(rule => rule.rule_name === "New " + how).map(rule => rule.priority);
      await expect.poll(mine).toEqual([78]);
      await expect.poll(() => page.locator(kind.modal).isVisible()).toBe(false);
      expect(await mine()).toEqual([78]);
      await page.unroute("**/*");
    }
  }, 90_000);

  it("an answer that is lost is said, and the same change saved again is no one else's", async () => {
    const id = await make(kind);
    await openRule(kind, id);
    await hold(kind, "lose");
    await fill(kind.name, "Once");
    await press(kind.save);
    await expect.poll(() => words(kind)).toContain(LOST);
    expect((await stored(kind, id)).rule_name).toBe("Once");
    await fill(kind.name, "Twice");
    await press(kind.save);
    await expect.poll(async () => (await stored(kind, id)).rule_name).toBe("Twice");
  }, 60_000);

  it("a refused save asked again after its dialog was closed never takes the values of the rule opened since", async () => {
    const [first, second] = [await make(kind, { rule_name: "One" }), await make(kind, { rule_name: "Two", priority: 70 })];
    await openRule(kind, first);
    const way = await hold(kind);
    await fill(kind.priority, "60");
    await press(kind.save);
    await way.arrived;
    await api("PATCH", kind.one(first), { priority: 70, opened: { priority: 50 } }); // someone else, in between: as the second rule has it
    await press(kind.edit(second));
    way.let();
    await expect.poll(() => page.locator("body").innerText()).toContain("The rule was not saved. Someone else changed");
    expect(await stored(kind, first)).toMatchObject({ rule_name: "One", priority: 70 });
    expect(await page.locator(kind.name).inputValue()).toBe("Two");
    await fill(kind.name, "Two typed");
    await press(kind.save);
    await expect.poll(async () => (await stored(kind, second)).rule_name).toBe("Two typed");
    expect(await stored(kind, second)).toMatchObject({ rule_name: "Two typed", priority: 70 });
    expect(await stored(kind, first)).toMatchObject({ rule_name: "One", priority: 70 });
  }, 60_000);
  it("a rule opened while another one's save runs stays open", async () => {
    const [first, second] = [await make(kind, { rule_name: "One" }), await make(kind, { rule_name: "Two" })];
    await openRule(kind, first);
    const way = await hold(kind);
    await fill(kind.name, "One saved");
    await press(kind.save);
    await way.arrived;
    await press(kind.edit(second));
    await fill(kind.name, "Two typed");
    way.let();
    await expect.poll(async () => (await stored(kind, first)).rule_name).toBe("One saved");
    await page.waitForTimeout(500);
    expect(await page.locator(kind.modal).isVisible()).toBe(true);
    expect(await page.locator(kind.name).inputValue()).toBe("Two typed");
    await press(kind.save);
    await expect.poll(async () => (await stored(kind, second)).rule_name).toBe("Two typed");
    expect((await stored(kind, first)).rule_name).toBe("One saved");
  }, 60_000);
});

it("point 3: their redirect goes to a URL, mine to another offer: told once, then the next save counts", async () => {
  const kind = kinds["routing rule"];
  const id = await make(kind, { redirect_pct: 50, target_offer_id: offers[0] });
  await openRule(kind, id);
  // The other window's save, as it is stored (the test server allows no redirect host).
  editor.db.prepare("UPDATE leadgen_quote_routing_rules SET target_offer_id = NULL, redirect_url = 'https://partner.example.com/x', redirect_url_allowlisted = 1 WHERE public_id = ?").run(id);
  await page.locator("[data-qr-target-offer]").selectOption(String(offers[1]));
  await press(kind.save);
  await expect.poll(() => words(kind)).toContain(clash("“Redirect to offer” to empty and “Redirect URL”")); // an address by its name alone
  await press(kind.save);
  await expect.poll(async () => { const now = await stored(kind, id); return [now.target_offer_id, now.redirect_url]; }).toEqual([offers[1], null]);
}, 60_000);

it("point 5: the same funnel chosen in both windows is no one else's change, another funnel is", async () => {
  const kind = kinds["routing rule"], id = await make(kind);
  const funnel = one("SELECT f.id, f.public_id FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id WHERE q.public_id = ? LIMIT 1", quote);
  await openRule(kind, id);
  await api("PATCH", kind.one(id), { target_funnel_id: funnel.public_id });
  const row = `${kind.modal} [data-qr-action="target_funnel"]`;
  await press(`${row} [data-qr-action-toggle]`);
  await page.locator(`${row} select`).selectOption(funnel.public_id as string);
  await fill(kind.name, "Both");
  await press(kind.save);
  await expect.poll(async () => (await stored(kind, id)).rule_name).toBe("Both");
  expect((await stored(kind, id)).target_funnel_id).toBe(funnel.id);
}, 60_000);

// Contract X86: the old editors save rules through the same routes, so their script names what the page had read, too.
const OLD = { "routing rule": () => `${ORIGIN}/quotes/${quote}/edit?inspector=1#tab=builder`, "funnel rule": () => `${ORIGIN}/auction/${auction}/edit?inspector=1&tab=rules&quote=${quote}&version=${variant}` };
describe.each(Object.keys(kinds) as (keyof typeof kinds)[])("the old editor, %s", name => {
  const kind = kinds[name];
  async function openOld(id: string) {
    await page.goto(OLD[name]());
    await page.reload();
    // The old auction page has no "Offer rules": the funnel rules stand on its tab "Who goes where". Only the new editor has that name.
    if (name === "funnel rule") await page.locator('.lg-atab[data-tab="rules"]', { hasText: "Who goes where" }).click();
    await page.locator(kind.edit(id)).first().waitFor({ state: "attached" });
    await press(kind.edit(id));
    await page.locator(kind.name).waitFor();
  }

  it("saves a rule it has read, and switches it off", async () => {
    const id = await make(kind);
    await openOld(id);
    await fill(kind.name, "Old page");
    await press(kind.save);
    await expect.poll(async () => (await stored(kind, id)).rule_name).toBe("Old page");
    await expect.poll(() => page.locator(kind.modal).isVisible()).toBe(false);
    await page.locator(`[data-rule-public-id="${id}"]`, { hasText: "Old page" }).waitFor({ state: "attached" });
    await press(name === "routing rule" ? `[data-rule-public-id="${id}"] [data-qr-toggle]` : `[data-rule-public-id="${id}"] [data-frr-toggle]`);
    await expect.poll(async () => (await stored(kind, id)).status).toBe("disabled");
  }, 60_000);

  it("is refused in words when the rule is another by now, writes nothing and keeps what was typed", async () => {
    const id = await make(kind);
    await openOld(id);
    await api("PATCH", kind.one(id), { priority: 7 });
    await fill(kind.name, "Mine");
    await press(kind.save);
    await expect.poll(() => words(kind)).toContain("Someone else made changes, so nothing was saved. Reload and retry.");
    expect(await stored(kind, id)).toMatchObject({ rule_name: "Rule", priority: 7 });
    expect(await page.locator(kind.name).inputValue()).toBe("Mine");
  }, 60_000);

  it("a tab opened before the release names nothing: refused in words, nothing written, the typed name stays", async () => {
    const id = await make(kind);
    await openOld(id);
    await page.route("**/*", route => {
      if (route.request().method() !== "PATCH") return route.fallback();
      const { opened, ...body } = route.request().postDataJSON() as Obj;
      expect(opened).toBeTruthy();
      return route.fallback({ postData: JSON.stringify(body) });
    });
    await fill(kind.name, "Mine");
    await press(kind.save);
    await expect.poll(() => words(kind)).toContain("Reload this page, then save again.");
    expect(await stored(kind, id)).toMatchObject({ rule_name: "Rule", priority: 50 });
    expect(await page.locator(kind.name).inputValue()).toBe("Mine");
  }, 60_000);
});
