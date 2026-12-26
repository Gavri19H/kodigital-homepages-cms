// T48.2: a checkout that takes its offer from a split, and offers in it without payment keys. Written from
// tasks/T48-tester.md alone, before any product code was read. One funnel, one window, the rows in order; nobody pays.
// A finding is judged only when it names the offer and speaks of its keys or of buyers who can't pay. "Block" = every kind the
// list shows that isn't a warning. A refusal is seen twice: in the editor after Save, and as the server's 409 to the same request.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Locator } from "playwright";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { next, setUp, type Made, type SetUp } from "./helpers/t37-set-up";
import type { Finding } from "./helpers/t37-operator";
import { addSite, hasSqlite } from "./helpers/x06-a2-sqlite";

const SITE = "north", ADDRESS = "plans-split";
const email = { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } };
type Name = "Club" | "Pass";
const NAMES: Name[] = ["Club", "Pass"];
const keys = (name: Name) => (f: Finding) => new RegExp(`\\b${name}\\b`).test(f.text) && /\bkeys?\b|(can(no|')t|cannot|not able to) (pay|buy)/i.test(f.text) && !/not been checked/.test(f.text);
const named = (text: string, name: Name) => new RegExp(`\\b${name}\\b`).test(text) && /\bkeys?\b|(can(no|')t|cannot) (pay|buy)/i.test(text);

describe.skipIf(!hasSqlite)("T48.2 a split in which no offer has payment keys", () => {
  let t: SetUp, q: Made, split: string;
  const offers = {} as Record<Name, string>, card: string[] = [];
  const tell = (row: string, what: unknown) => console.log(`T48 | T48.2 ${row} | ${typeof what === "string" ? what : JSON.stringify(what)}`);

  beforeAll(async () => {
    t = await setUp();
    vi.mocked(globalThis.fetch).mockImplementation(async (input: any, init?: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const url = new URL(String(input?.url ?? input)), method = String(init?.method ?? input?.method ?? "GET"), id = /\/v1\/prices\/(price_(?:club|pass))$/.exec(url.pathname)?.[1];
      card.push(`${method} ${url.origin}${url.pathname}`);
      if (method === "GET" && id) return Response.json({ id, object: "price", active: true, livemode: false, currency: "usd", type: "recurring", unit_amount: 900, unit_amount_decimal: "900",
        recurring: { interval: "week", interval_count: 4 }, product: "prod_" + id, metadata: {} });
      if (method === "GET") return Response.json({ object: "list", has_more: false, data: [] });
      return Response.json({ error: { type: "invalid_request_error", message: "Not part of this stand-in" } }, { status: 400 });
    });
    addSite(t.kit.database as never, SITE, "North", "finance");
    t.kit.database.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, 'north.example', 'active')").run(SITE);
    const plans = await t.plain("Plans");
    q = await t.funnel("Split shop", await t.plain("Welcome"), [await t.screen("Email", [email, next]), plans, await t.plain("Thanks")]);
    for (const name of NAMES) offers[name] = String((await t.kit.send("POST", "/dyn/l8/offers", { name, provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_" + name.toLowerCase(), labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] } })).id);
    split = String((await t.kit.send("POST", "/auctions", { auction_name: "Plans split", quote_id: q.num, status: "active" })).public_id);
    await t.kit.send("PUT", `/dyn/l8/auctions/${split}/members`, { members: [{ offer: offers.Club, share: 100 }] });
    await t.op.screen(plans.public_id, q.id); await t.op.add("part-checkout");
    await t.page.locator("#l9-source:visible").selectOption({ label: "Auction · Plans split" });
    await t.op.more("After"); await t.page.getByLabel("After payment go to").filter({ visible: true }).first().selectOption({ label: "Thanks" });
    await t.op.saveScreen();
  }, 180_000);
  afterAll(() => t?.close());

  /** CHECK: the editor loaded afresh, 'Check before publishing' read; only the missing keys of these two offers. */
  async function check(row: string) {
    const all = await t.list(q), of = (name: Name) => all.filter(keys(name)).map(f => f.kind === "warning" ? "warning" : "block");
    tell(row + ", check", all.map(f => `[${f.kind}] ${f.text}`).join(" || ") || "nothing");
    await t.page.locator("#lg-preflight-panel").scrollIntoViewIfNeeded().catch(() => {}); await pic("check-" + row.replace(/ /g, ""));
    return { Club: [...new Set(of("Club"))], Pass: [...new Set(of("Pass"))] };
  }
  const dir = process.env.HAND_PICTURES ?? "/tmp"; let shot = 0;
  const pic = async (name: string) => { await t.page.screenshot({ path: `${dir}/ed-${String(++shot).padStart(2, "0")}-${name}-${t.page.viewportSize()!.width}.png` }); };
  const isOn = () => (t.kit.database.prepare("SELECT enabled FROM leadgen_site_quotes WHERE site_id = ?").get(SITE) as { enabled: number } | undefined)?.enabled === 1;

  /** The site's own controls in Activation, wherever the editor draws them, on their tab and unfolded. */
  async function siteRow() {
    await t.op.board(q.id, q.funnel);
    await t.page.locator("[data-tab=activation]").click(); await t.op.settle();
    const see = async (one: Locator) => {
      await one.waitFor({ state: "attached" });
      const tab = await one.evaluate((e: any) => e.closest("[data-insp-tab]")?.getAttribute("data-insp-tab") ?? ""); // eslint-disable-line @typescript-eslint/no-explicit-any
      if (tab && !await one.isVisible()) await t.op.tab(tab);
      for (const group of await one.locator("xpath=ancestor::details").all()) if (await group.getAttribute("open") === null) await group.locator(":scope > summary").click();
      await one.waitFor();
      return one;
    };
    return { tick: () => see(t.page.locator("label", { hasText: /^\s*North\s*$/ }).locator("[data-site-enabled]")),
      address: () => see(t.page.locator('[data-site-slug][aria-label="Address for North"]')),
      save: () => see(t.page.locator(`[data-site-id="${SITE}"] [data-save-activation]`)) };
  }
  const isTicked = async () => (await (await siteRow()).tick()).isChecked();
  /** Sets the tick and the address, presses Save and confirms where the page asks; what was sent and what the page says then. */
  async function turn(on: boolean) {
    const site = await siteRow(), from = t.kit.sent.length;
    if (on) await (await site.address()).fill(ADDRESS);
    // The editor may refuse by a control that can't be pressed; then nothing is pressed, and that is written down.
    const dead: string[] = [], tick = await site.tick();
    if (await tick.isEnabled()) await tick.setChecked(on); else dead.push("tick");
    const save = await site.save();
    if (await save.isEnabled()) await save.click(); else dead.push("Save");
    await t.page.waitForTimeout(700);
    const anyway = t.page.locator("[data-publish-anyway]:visible").first(), offered = await anyway.count() > 0;
    await pic("on-" + on + "-asked");
    if (offered && await anyway.isEnabled()) await anyway.click(); else if (offered) dead.push("Publish anyway");
    await t.page.waitForTimeout(1200);
    await pic("on-" + on + "-after");
    const says = await t.page.evaluate(() => (globalThis as any).document.body.innerText.split("\n").map((s: string) => s.replace(/\s+/g, " ").trim()).filter(Boolean)) as string[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    await t.op.settle();
    const puts = t.kit.sent.slice(from).filter(s => s.method === "PUT" && /\/activation\//.test(s.path)).map(s => s.status);
    const ticked = await isTicked();
    return { offered, dead, puts, ticked, on: isOn(), says };
  }
  /** ON where it must be refused: by the editor, by the server to the same request, and still off after a reload. */
  async function refused(row: string) {
    const page = await turn(true), text = page.says.filter(line => named(line, "Club"));
    tell(row + ", ON in the editor", { ...page, says: text });
    if (isOn()) await turn(false);
    const reply = await t.kit.ask(`${t.API}/quotes/${q.id}/activation/${SITE}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true, slug: ADDRESS }) });
    const answer = await reply.text(), after = isOn();
    tell(row + ", ON sent directly", `${reply.status} ${answer.slice(0, 700)}`);
    if (after) await turn(false);
    const ticked = await isTicked();
    return { editor: { on: page.on, ticked: page.ticked, namesClub: text.length > 0 }, server: { status: reply.status, namesClub: named(answer, "Club"), on: after }, ticked };
  }
  const REFUSED = { editor: { on: false, ticked: false, namesClub: true }, server: { status: 409, namesClub: true, on: false }, ticked: false };

  /** Keys and test of an offer, with 'Keys for' Test chosen. */
  async function keysFor(name: Name) {
    await t.op.go(`/dyn/l8/offers/${offers[name]}`); await t.op.tab("Keys and test");
    await t.page.locator('[data-p17-option="Test"]:visible').first().click();
    return (slot: string) => t.page.locator(`[data-l8-key="test_stripe_${slot}_key"]:visible`).first();
  }
  async function saveKeys(name: Name) {
    for (const [slot, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) {
      const entry = (await keysFor(name))(slot);
      await entry.locator("input").fill([prefix, "test", "StandIn" + name + "00000000000000"].join("_"));
      await t.op.sends(() => entry.locator("[data-l8-action=save-key]").click(), /keys?/);
      expect(await entry.locator("[data-l8-key-status]").innerText(), "SET-UP: the key").not.toMatch(/Not set/);
    }
  }
  async function removeSecret(name: Name) {
    const entry = (await keysFor(name))("secret");
    await t.op.sends(() => entry.getByRole("button", { name: "Remove key" }).click(), /keys?/);
    await expect.poll(() => entry.locator("[data-l8-key-status]").innerText()).toMatch(/Not set/);
  }

  it("row 1: CHECK: a block names Club's missing payment keys", async () => {
    expect(await check("row 1")).toEqual({ Club: ["block"], Pass: [] });
  }, 90_000);

  it("row 2: ON: refused, Club named, still off after a reload", async () => {
    expect(await refused("row 2")).toEqual(REFUSED);
  }, 150_000);

  it("row 2 at 390", async () => { await t.page.setViewportSize({ width: 390, height: 844 }); try { expect(await refused("row 2 at 390")).toEqual(REFUSED); } finally { await pic("end"); await t.page.setViewportSize({ width: 1280, height: 1000 }); } }, 150_000);

  it("row 3: both keys for Club: the finding is gone, the funnel goes on", async () => {
    await saveKeys("Club");
    expect(await check("row 3")).toEqual({ Club: [], Pass: [] });
    const { says, ...page } = await turn(true);
    tell("row 3, ON", { ...page, says: page.on ? [] : says.slice(-60) });
    expect({ ticked: page.ticked, on: page.on }).toEqual({ ticked: true, on: true });
  }, 150_000);

  it("row 4: Club's secret key removed while on: a warning about Club only, the funnel stays on", async () => {
    await removeSecret("Club");
    expect(await check("row 4")).toEqual({ Club: ["warning"], Pass: [] });
    expect({ stored: isOn(), ticked: await isTicked() }).toEqual({ stored: true, ticked: true });
  }, 120_000);

  it("row 5: two seconds later OFF, then ON: refused, Club named", async () => {
    expect(isOn(), "the funnel is on before").toBe(true);
    await t.page.waitForTimeout(2000);
    expect((await turn(false)).on, "OFF").toBe(false);
    expect(await refused("row 5")).toEqual(REFUSED);
  }, 150_000);

  it("row 6: keys for Pass, Pass added, both 50%: a warning about Club only", async () => {
    await saveKeys("Pass");
    await t.op.go(`/dyn/l8/auctions/${split}`);
    await t.page.locator("#l8-product-offer:visible").selectOption({ value: offers.Pass });
    await t.page.getByRole("button", { name: "Add", exact: true }).filter({ visible: true }).first().click();
    await t.op.settle();
    const shares = t.page.locator("[data-l8-member]:visible").getByLabel("Share %");
    await expect.poll(() => shares.count()).toBe(2);
    for (const i of [0, 1]) await shares.nth(i).fill("50");
    await t.op.sends(() => t.page.getByRole("button", { name: "Save shares" }).click(), /members/);
    await t.page.reload(); await t.op.settle();
    expect([await shares.nth(0).inputValue(), await shares.nth(1).inputValue()], "SET-UP: the shares").toEqual(["50", "50"]);
    expect(await check("row 6")).toEqual({ Club: ["warning"], Pass: [] });
  }, 150_000);

  it("row 6 at 390", async () => { await t.page.setViewportSize({ width: 390, height: 844 }); try { expect(await check("row 6 at 390")).toEqual({ Club: ["warning"], Pass: [] }); } finally { await pic("end"); await t.page.setViewportSize({ width: 1280, height: 1000 }); } }, 150_000);

  it("row 7: Pass's secret key removed too: blocks name Club and Pass", async () => {
    await removeSecret("Pass");
    expect(await check("row 7")).toEqual({ Club: ["block"], Pass: ["block"] });
  }, 90_000);

  it("nobody paid: every request to the card company only read", () => {
    tell("card company", [...new Set(card)]);
    expect(card.filter(line => !line.startsWith("GET "))).toEqual([]);
  });
});
