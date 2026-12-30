// Release 2, lane 3b, "clear Saved on unsaved shares": the word "Saved" never stands beside something unsaved. Two places:
// the auction's Offers and shares, and the Apple Pay page. In Node, through each page's own HTML and script and the real
// router. Written from the order and release 1 alone. "guard" = right today and must stay so; the others are the fault.
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, miniWindow, type MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const AUCTION = "/admin/leadgen/dyn/l8/auctions/lga_pair", APPLE = "/admin/leadgen/dyn/l10/apple-pay";
const REFUSED = "The server refused this save.";
// The old page's own script in release 1 (84deeef36). The auction's: the shares' part, from updateTotal
// up to the Rule chips; what stands outside it belongs to other corrections.
const OLD = { auction: "711e26de170d4947cc549144e492cdc9c68372625ca86be28bd4c2edb0b86748", apple: "d29b0f25317d5f68d026809996ea6449369f7bbc22b67470af40433288e2afbc" };
/** The word itself: "Not saved yet" or "Saving..." may stand beside something unsaved. */
const SAVED = /\bSaved\b/;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const rest = () => new Promise(done => setTimeout(done, 5));

let sqlite: SqliteDb;
beforeEach(() => {
  if (!hasSqlite) return;
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  sqlite = createDb();
});
afterEach(() => {
  if (!hasSqlite) return;
  sqlite.close();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

/** The server: it can keep an answer back, or refuse the next save. */
function server() {
  const bindings = env(sqlite);
  const s = {
    sent: 0, refuse: false, hold: null as Promise<void> | null,
    /** Answers wait until the returned function is called. */
    keep() { let go!: () => void; s.hold = new Promise<void>(done => { go = done; }); return () => { s.hold = null; go(); }; },
    async fetch(url: string, init: RequestInit) {
      const refuse = s.refuse;
      s.sent++; s.refuse = false;
      if (s.hold) await s.hold;
      return refuse ? Response.json({ error: REFUSED }, { status: 400 }) : admin.request(url, init, bindings);
    },
  };
  return s;
}

// The browser's MutationObserver for attributes, told after the running script like the real one.
class Observer {
  constructor(private told: () => void) {}
  observe(node: MiniNode) {
    for (const name of ["setAttribute", "removeAttribute"] as const) {
      const real = node[name] as (...a: string[]) => void;
      Object.assign(node, { [name]: (...a: string[]) => { real.apply(node, a); void Promise.resolve().then(this.told); } });
    }
  }
  disconnect() {}
}

/** The page's own script: the function around `mark`, nothing of the frame around it. */
function own(html: string, mark: string) {
  const text = miniDocument(html).querySelectorAll("script").map(el => el.textContent).find(t => t.includes(mark))!;
  const from = text.lastIndexOf("(function () {", text.indexOf(mark));
  return text.slice(from, text.indexOf("\n})();", from) + 6);
}

async function until(what: string, ok: () => boolean) {
  for (let i = 0; i < 400; i++) { if (ok()) return; await rest(); }
  throw new Error("never came: " + what);
}

async function openAuction(query = "") {
  sqlite.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES ('lga_pair', 'Pair', 'static')").run();
  const offers: string[] = [];
  for (const name of ["Oak", "Pine", "Elm"]) {
    const saved = await createProductOffer(env(sqlite).DB, {
      name, provider: "stripe", mode: "test", settings: DEFAULT_OFFER_SETTINGS, price_lists: [], codes: { from_link: false, items: [] },
      products: [{ key: "plan", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 1000,
        interval: { unit: "week", count: 4 }, provider_ref: "price_plan", labels: [] }],
    });
    offers.push(saved.id!);
  }
  const put = await call(sqlite, "PUT", "/api/admin/leadgen/dyn/l8/auctions/lga_pair/members",
    { members: [{ offer: offers[0], share: 100 }, { offer: offers[1], share: 0 }] });
  expect(put.status).toBe(200);
  const html = await page(sqlite, AUCTION + query), doc = miniDocument(html), net = server();
  const boxes = () => doc.querySelectorAll("#l8-members input");
  boxes().forEach(box => Object.defineProperty(box, "defaultValue", { value: box.getAttribute("value") }));
  const script = own(html, "byId('l8-auction')");
  const window = { ...miniWindow(), lgRulesBuilder: { mount() {} } };
  runInNewContext(script, { document: doc, window, fetch: net.fetch, MutationObserver: Observer });
  const form = doc.getElementById("l8-members-form")!, message = doc.getElementById("l8-message")!;
  const button = doc.querySelectorAll('button[type="submit"]').find(b => /^Save/.test(b.textContent))!;
  return {
    doc, net, script, form,
    word: () => message.textContent,
    saveOn: () => !button.disabled,
    shares: () => boxes().map(box => Number(box.value)),
    /** The rule's conditions as the rule builder writes them: into the hidden field, then "input" and "change". */
    rule(...groups: object[]) {
      const out = doc.getElementById("l8-r-conditions")!;
      out.value = JSON.stringify({ groups }); out.fire("input"); out.fire("change");
    },
    type(...values: number[]) { boxes().forEach((box, i) => { box.value = String(values[i]); box.fire("input"); }); },
    save() {
      expect(button.disabled, "Save can be clicked").toBe(false);
      boxes().forEach(box => Object.assign(box, { reportValidity: () => true }));
      form.fire("submit");
    },
  };
}
type Auction = Awaited<ReturnType<typeof openAuction>>;

async function openApple(query = "", body = "file one\nline two") {
  addSite(sqlite, "site-a", "A", "jobs"); addSite(sqlite, "site-b", "B", "jobs");
  const put = await call(sqlite, "PUT", "/api/admin/leadgen/dyn/l10/site-files", { body, site_ids: ["site-a", "site-b"] });
  expect(put.status).toBe(200);
  const html = await page(sqlite, APPLE + query), doc = miniDocument(html), net = server();
  const form = doc.getElementById("l10-apple-pay")!, text = doc.getElementById("l10-file-text")!;
  // As a browser reads a text area: without its first line break, and with plain line breaks in what is typed.
  text.textContent = text.textContent.slice(1);
  text.value = text.textContent.replace(/\r\n?/g, "\n");
  const script = own(html, "getElementById('l10-apple-pay')");
  runInNewContext(script, { document: doc, window: miniWindow(), fetch: net.fetch, MutationObserver: Observer });
  const status = form.querySelector("p[role]")!, button = form.querySelector("button")!;
  const boxes = form.querySelectorAll('input[name="site_ids"]');
  return {
    net, script,
    word: () => status.textContent,
    saveOn: () => !button.disabled,
    type(value: string) { text.value = value; text.fire("input"); },
    tick(at: number, on: boolean) { const box = boxes[at]!; box.checked = on; box.fire("click"); box.fire("input"); box.fire("change"); },
    save() { expect(button.disabled, "Save can be clicked").toBe(false); form.fire("submit"); },
  };
}
type Apple = Awaited<ReturnType<typeof openApple>>;

async function saved(p: Auction | Apple) {
  const before = p.net.sent;
  p.save();
  await until("Saved", () => p.word() === "Saved");
  await rest();
  expect(p.net.sent, "one save sent").toBe(before + 1);
  expect(p.word(), "after a save").toBe("Saved");
}
/** Something is unsaved: Save is on, and the word is nowhere beside it. */
async function unsaved(p: Auction | Apple, what: string) {
  await rest();
  expect(p.saveOn(), what + ": Save is on").toBe(true);
  expect(SAVED.test(p.word()), `${what}: the page still says "${p.word()}"`).toBe(false);
}

describe.skipIf(!hasSqlite)("release 2: Saved never stands beside something unsaved", () => {
  describe("the auction's shares", () => {
    it("a share typed after a save takes the word away, the next save brings it back", async () => {
      const p = await openAuction();
      p.type(80, 20); await saved(p);
      expect(p.saveOn(), "nothing to save").toBe(false);
      p.type(50, 50); await unsaved(p, "50/50 typed");
      await saved(p);
      expect(p.saveOn(), "nothing to save again").toBe(false);
      expect(p.shares()).toEqual([50, 50]);
    });

    it("Make shares equal after a save takes the word away, the next save brings it back", async () => {
      const p = await openAuction();
      p.type(80, 20); await saved(p);
      p.doc.getElementById("l8-equal-shares")!.click(); await unsaved(p, "Make shares equal");
      expect(p.shares()).toEqual([50, 50]);
      await saved(p);
    });

    it("the word that came with Add goes too when a share is typed", async () => {
      const p = await openAuction();
      p.form.querySelectorAll("input").forEach(box => Object.assign(box, { reportValidity: () => true }));
      p.doc.getElementById("l8-add")!.click();
      await until("Saved", () => p.word() === "Saved");
      expect(p.shares()).toEqual([100, 0, 0]);
      p.type(60, 20, 20); await unsaved(p, "60/20/20 typed");
      await saved(p);
    });

    it("a rule begun after a save takes the word away; without a condition it stays, and a save beside the rule says it", async () => {
      const p = await openAuction(), first = { field: "country", op: "eq", value: "US" };
      p.type(80, 20); await saved(p);
      p.doc.getElementById("l8-rule-offer")!.fire("input"); await rest(); expect(p.word(), "a Rule offer chosen").toBe("Saved");
      p.doc.getElementById("l8-r-cond-mount")!.fire("input"); p.rule(); await rest(); expect(p.word(), "no condition yet").toBe("Saved");
      p.rule(first); await rest();
      expect(SAVED.test(p.word()), `a rule begun: the page still says "${p.word()}"`).toBe(false);
      // Wanted: the answer to a real save, though the rule is still open.
      p.type(50, 50); await saved(p);
      p.type(70, 30); p.net.refuse = true; p.save();
      await until("the error", () => p.word() === REFUSED);
      p.rule(first, { field: "country", op: "eq", value: "CA" }); await rest(); expect(p.word(), "the error").toBe(REFUSED);
    });

    it("guard: an error text stays while shares are typed, until the next save", async () => {
      const p = await openAuction();
      p.type(80, 20); p.net.refuse = true; p.save();
      await until("the error", () => p.word() === REFUSED);
      p.type(70, 30); await rest(); expect(p.word(), "after typing").toBe(REFUSED);
      p.doc.getElementById("l8-equal-shares")!.click(); await rest(); expect(p.word(), "after Make shares equal").toBe(REFUSED);
      await saved(p);
    });

    it("guard: during a save the boxes are closed, and Saved comes beside the saved shares only", async () => {
      const p = await openAuction(), answer = p.net.keep();
      p.type(80, 20); p.save(); await rest();
      expect(p.form.querySelector("fieldset")!.disabled, "boxes closed").toBe(true);
      expect(p.saveOn(), "Save during a save").toBe(false);
      p.type(10, 90); await rest(); expect(SAVED.test(p.word()), "Saved before the answer").toBe(false);
      answer(); await until("Saved", () => p.word() === "Saved"); await rest();
      expect(p.word()).toBe("Saved");
      expect(p.shares(), "the shares beside the word").toEqual([80, 20]);
      expect(p.saveOn(), "nothing to save").toBe(false);
    });

    it("guard: the old page stays as in release 1", async () => {
      const p = await openAuction("?inspector=1");
      p.type(80, 20); await saved(p);
      p.type(50, 50); await rest();
      expect(p.word()).toBe("Saved");
      expect(p.saveOn()).toBe(true);
      expect(sha(p.script.slice(p.script.indexOf("  function updateTotal("), p.script.indexOf("  // The Rule chips"))), "the old script").toBe(OLD.auction);
    });
  });

  describe("the Apple Pay page", () => {
    it("editing the text after a save takes the word away, the next save brings it back", async () => {
      const p = await openApple();
      p.type("file two"); await saved(p);
      p.type("file two, longer"); await unsaved(p, "text edited");
      await saved(p);
    });

    it("unticking and ticking a site after a save take the word away, the next save brings it back", async () => {
      // A file with Windows line breaks: the text area shows it otherwise, and that alone is nothing unsaved.
      const p = await openApple("", "file one\r\nline two\r\n");
      p.tick(1, false); await saved(p);
      p.tick(0, false); await unsaved(p, "a site unticked");
      await saved(p);
      p.tick(1, true); await unsaved(p, "a site ticked");
      await saved(p);
    });

    it("a change made while a save is on its way is not called Saved when the answer comes", async () => {
      const p = await openApple();
      for (const [what, change] of [
        ["text typed", () => p.type("file three")], ["site unticked", () => p.tick(1, false)],
      ] as const) {
        const answer = p.net.keep();
        p.type("sent before: " + what); p.save(); await rest();
        change();
        answer(); await until("the answer", () => p.saveOn());
        await unsaved(p, what + " during the save");
        await saved(p);
      }
    });

    it("guard: Saving... stays while something is changed during a save", async () => {
      const p = await openApple(), answer = p.net.keep();
      p.type("file two"); p.save(); await rest(); expect(p.word()).toBe("Saving...");
      p.type("file three"); await rest(); expect(p.word(), "after typing").toBe("Saving...");
      p.tick(1, false); await rest(); expect(p.word(), "after unticking").toBe("Saving...");
      p.type("file two"); p.tick(1, true); answer();
      await until("Saved", () => p.word() === "Saved");
    });

    it("guard: an error text stays while text and sites are changed, until the next save", async () => {
      const p = await openApple();
      p.type("file two"); p.net.refuse = true; p.save();
      await until("the error", () => p.word() === REFUSED);
      p.type("file three"); await rest(); expect(p.word(), "after typing").toBe(REFUSED);
      p.tick(1, false); await rest(); expect(p.word(), "after unticking").toBe(REFUSED);
      await saved(p);
    });

    it("guard: the old page stays as in release 1", async () => {
      const p = await openApple("?inspector=1");
      p.type("file two"); await saved(p);
      p.type("file three"); p.tick(1, false); await rest();
      expect(p.word()).toBe("Saved");
      expect(sha(p.script), "the old script").toBe(OLD.apple);
    });
  });
});
