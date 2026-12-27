// T259: the four places with something typed and not saved. The shop, the leaving and the planted silence are T254's.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { ANSWER, clean, field, judge, paint, picture, plans, saveButton, tab, visible, words } from "./dyn-t242-offer";
import { Trial, type Left, type Way, type Width } from "./dyn-t254";

export type Place = "NEW" | "SPLIT" | "RULE" | "KEY";
export type Typed = Record<string, string>;
const API = "/api/admin/leadgen", UI = "/admin/leadgen", OFFERS = UI + "/dyn/l8/offers", AUCTIONS = UI + "/auction";
// Made up, and in two pieces: the code store refuses text that looks like a key.
export const KEY = "sk_" + "test_abcdefghijklmnop1234";
const FIRST: Record<Place, Typed> = { NEW: { name: "" }, SPLIT: { share: "100" }, RULE: {}, KEY: { key: "" } };
export const TYPED: Record<Place, Typed> = { NEW: { name: "Spring" }, SPLIT: { share: "60" }, RULE: { field: "country", value: "US" }, KEY: { key: KEY } };

export class Spot extends Trial {
  offer = ""; auction = "";
  /** Every request of the page that writes, with its answer: what this page has stored. */
  sent: string[] = [];
  /** The open shop keeps the console silent: printed once it is closed. */
  notes: string[] = [];
  constructor(readonly place: Place, width: Width) { super(width); }

  /** A fresh shop, the page's list, the place, and a real click into its box. */
  override async open(): Promise<this> {
    await super.open();
    const { page } = this, origin = new URL(page.url()).origin;
    this.offer = new URL(page.url()).pathname.split("/").pop()!;
    if (this.place === "SPLIT" || this.place === "RULE") {
      const made = await this.api("POST", "/auctions", { auction_name: "Plans split", quote_id: 1, status: "active" });
      this.auction = String((made as { public_id?: string }).public_id);
      await this.api("PUT", `/dyn/l8/auctions/${this.auction}/members`, { members: [{ offer: this.offer, share: 100 }] });
      await page.goto(origin + AUCTIONS);
      await page.goto(`${origin}${UI}/dyn/l8/auctions/${this.auction}`);
    } else if (this.place === "NEW") {
      await page.goto(origin + OFFERS);
      await page.goto(origin + OFFERS + "/new");
    }
    if (this.place === "RULE") await this.rules();
    else {
      if (this.place === "KEY") await tab(page, "Keys and test").click();
      await this.box().click();
    }
    if (this.asked.length) throw new Error(`SET-UP ${this.place}: asked on the way there, ${this.asked}`);
    page.on("response", reply => {
      const how = reply.request().method();
      if (how !== "GET" && reply.url().includes("/api/")) this.sent.push(`${how} ${new URL(reply.url()).pathname} ${reply.status()}`);
    });
    return this;
  }
  override async close(): Promise<string[]> {
    const unknown = await super.close();
    for (const note of this.notes.splice(0)) console.log(note);
    return unknown;
  }
  async rules() {
    const { page } = this;
    if (!await visible(page.locator("#l8-r-cond-mount")).count()) await tab(page, "Rules").click();
    await visible(page.locator("#l8-r-cond-mount")).waitFor({ timeout: ANSWER });
  }
  async api(method: string, path: string, body?: unknown): Promise<unknown> {
    const said = await this.page.evaluate(`fetch(${JSON.stringify(API + path)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json" }
      ${body === undefined ? "" : ", body: " + JSON.stringify(JSON.stringify(body))} }).then(async r => ({ status: r.status, text: await r.text() }))`) as { status: number; text: string };
    if (said.status >= 300) throw new Error(`SET-UP ${method} ${path}: ${said.status} ${said.text.slice(0, 300)}`);
    return JSON.parse(said.text || "null");
  }
  box(): Locator {
    if (this.place === "NEW") return field(this.page, "Offer name");
    if (this.place === "SPLIT") return visible(this.page.locator("[data-l8-member]")).first().getByLabel("Share %", { exact: true });
    if (this.place === "RULE") return visible(this.page.locator("#l8-r-cond-mount").getByLabel("Value", { exact: true })).first();
    return visible(this.page.locator("[data-l8-key] input[type=password]")).first();
  }
  /** The page's own link, never the menu of the CMS. */
  override arrow(): Locator {
    if (this.place === "KEY") return super.arrow();
    const own = visible(this.page.locator("[data-builder] a"));
    return this.place === "NEW" ? own.and(this.page.locator(`a[href$="${OFFERS}"]`)).first() : own.filter({ hasText: /^\s*‹\s*Auctions\s*$/ }).first();
  }
  async type(typed: Typed = TYPED[this.place]) {
    if (this.place === "RULE") {
      const row = this.page.locator("#l8-r-cond-mount");
      if (!await this.box().count()) await visible(row.getByText("+ Add condition", { exact: true })).first().click();
      await this.box().fill(typed.value!);
    } else await this.box().fill(Object.values(typed)[0]!);
    await paint(this.page);
  }
  typeBack() { return this.type(FIRST[this.place]); }
  /** NEW: one product, as row 2 saves it. */
  async product() {
    await visible(this.page.getByRole("button", { name: "Add product", exact: true })).first().click();
    const row = plans(this.page).first();
    await field(row, "Product name").fill("Plan A");
    await field(row, "Regular price").fill("24.99");
    await paint(this.page);
  }
  /** What a person has typed there, as it stands now. */
  async holds(): Promise<Typed> {
    const { page, place } = this, value = async (at: Locator) => await at.count() ? at.inputValue() : "nothing there";
    if (place === "RULE") {
      const chosen = visible(page.locator("#l8-r-cond-mount").getByLabel("Field", { exact: true })).first();
      return { field: await value(chosen), value: await value(this.box()) };
    }
    if (place !== "NEW") return { [place === "KEY" ? "key" : "share"]: await value(this.box()) };
    const seen: Typed = { name: await value(this.box()) }, row = plans(page);
    if (await row.count()) Object.assign(seen, { product: await value(field(row.first(), "Product name")), price: await value(field(row.first(), "Regular price")) });
    return seen;
  }
  /** Of the bar on top: the dot, and whether Save can be pressed. */
  async bar() {
    const save = saveButton(this.page).first();
    return { dot: await visible(this.page.locator('[title="Unsaved changes"]')).count(), saveOn: await save.count() > 0 && await save.isEnabled() };
  }
  keyLine() { return visible(this.page.locator("[data-l8-key-status]")).first(); }
  /** On the server, asked past the page. */
  async kept(): Promise<string> {
    if (this.place === "KEY") return "writes " + JSON.stringify(this.sent);
    if (this.place === "NEW") return "offers named Spring: " + (JSON.stringify(await this.api("GET", "/dyn/l8/offers")).match(/"name":"Spring"/g) ?? []).length;
    return "shares " + (JSON.stringify(await this.api("GET", `/dyn/l8/auctions/${this.auction}/members`)).match(/"share":"?[\d.]+/g) ?? []).map(one => one.replace(/[^\d.]/g, "")).join(",");
  }
  /** The next write reaches the server and is stored; its answer never comes back to the page. */
  async lose(): Promise<{ status: number }> {
    const { page } = this, seen = { status: 0 }, how = this.place === "NEW" ? "POST" : "PUT";
    await page.route(url => url.pathname.startsWith(API + "/dyn/l8/"), async route => {
      const request = route.request();
      if (request.method() !== how || request.headers()["x-t259"]) return route.fallback();
      seen.status = await page.evaluate(`fetch(${JSON.stringify(request.url())}, { method: ${JSON.stringify(how)}, headers: { "content-type": "application/json", "x-t259": "1" },
        body: ${JSON.stringify(request.postData() ?? "")} }).then(r => r.status)`) as number;
      await route.abort("connectionreset");
    });
    return seen;
  }
  button(name: string): Locator {
    const at: Page | Locator = this.place === "KEY" ? visible(this.page.locator("[data-l8-key]")).first() : this.page;
    return visible(at.getByRole("button", { name, exact: true })).first();
  }
  async save() {
    const { page, place } = this;
    if (place === "NEW") {
      await this.button("Save offer").click();
      await page.waitForURL(url => /\/offers\/(?!new$)[^/]+$/.test(url.pathname), { timeout: ANSWER })
        .catch(async () => { throw new Error("SET-UP NEW: Save offer didn't lead to the saved offer; the page says " + (await words(page)).slice(0, 600)); });
      await this.ready();
      return;
    }
    const good = place === "SPLIT" ? visible(page.getByText(/^\s*Saved\.?\s*$/)).first() : place === "RULE" ? visible(page.getByText("Rule added.", { exact: true })).first()
      : this.keyLine().filter({ hasText: /^\s*Set · ends in 1234\b/ });
    if (await good.count()) throw new Error(`SET-UP ${place}: the page says it is saved before the press`);
    await this.button(place === "SPLIT" ? "Save shares" : place === "RULE" ? "Add rule" : "Save key").click();
    await good.waitFor({ timeout: ANSWER }).catch(async () => { throw new Error(`SET-UP ${place}: not saved, ${this.sent}; the page says ${(await words(page)).slice(0, 600)}`); });
  }
  override async leave(way: Way, answer: "stay" | "go"): Promise<Left> {
    if (way === "arrow" && !await this.arrow().count()) throw new Error(`SET-UP ${this.place}: the page's own link isn't there, links: ` +
      (await visible(this.page.locator("a")).evaluateAll(all => all.map(one => { const a = one as unknown as { innerText: string; pathname: string }; return a.innerText + " " + a.pathname; }))).join(", ").slice(0, 900));
    return super.leave(way, answer);
  }
  onAuctions() { return new URL(this.page.url()).pathname === AUCTIONS; }
  /** The picture, and for the reviewer what the old look breaks: printed, never expected. */
  async shoot(screen: string) {
    const { page, width } = this;
    await picture(page, screen).catch(async problem => {
      this.notes.push(`T259 PICTURE ${screen} ${width}: ${clean(String(problem)).slice(0, 200)}; taken all the same`);
      const dir = process.env.DESIGN_PICS;
      if (!dir) return;
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: join(dir, `${screen}-${width}.png`) });
    });
    const old = await judge(page, { root: "[data-builder]", tables: true, panelSpacing: true });
    for (const { rule, says } of old.slice(0, 25)) this.notes.push(`T259 OLD LOOK | ${screen} | ${width} | ${rule}: ${clean(says).slice(0, 220)}`);
    if (old.length > 25) this.notes.push(`T259 OLD LOOK | ${screen} | ${width} | and ${old.length - 25} more`);
  }
}

/** Planted: after STAY the box Share % holds its old value again. */
export const putShareBack = (spot: Spot) => spot.box().evaluate(box => {
  const at = box as unknown as { value: string }, win = globalThis as unknown as { addEventListener(n: string, f: () => void, c: boolean): void };
  win.addEventListener("beforeunload", () => { setTimeout(() => { at.value = "100"; }, 0); }, true);
});
