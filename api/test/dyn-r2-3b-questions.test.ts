// Release 2, lane 3b: "Buy's question names what is cleared". A question before an action names everything that is cleared,
// stops working or gets lost by it, as release 1 (84deeef36) did. The real handlers of the served scripts run in node:vm; the
// question is taken from the browser window or the CMS dialog alike, and only the content words of release 1 are looked for.
import { runInNewContext, Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { call, createDb, page } from "./helpers/x06-a2-sqlite";
import { V2_CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { OFFER_EDITOR_SCRIPT, OFFER_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import { offerFieldsScript } from "../src/admin/leadgen/inspector/spec/parts-offers";

type Obj = Record<string, any>;

/** The statement that begins at the last `head` before `inside`: up to the first end where it is a whole statement. */
function cut(script: string, head: string, inside = head): string {
  const at = script.lastIndexOf(head, script.indexOf(inside));
  if (at < 0 || !script.includes(inside)) throw new Error("not in the served script: " + head + " / " + inside);
  for (let end = script.indexOf("}", at); end > 0; end = script.indexOf("}", end + 1)) {
    const code = script.slice(at, end + 1) + (head.includes("addEventListener") ? ")" : "");
    try { new Script(code); return code; } catch { /* not whole yet */ }
  }
  throw new Error("no whole statement: " + head);
}

/** Both ways a page can ask, answered with yes; `texts` keeps the words of each question. */
function asker() {
  const texts: string[] = [];
  const confirmStep = (step: Obj) => { texts.push(step.title + " " + step.body); return Promise.resolve(true); };
  const confirm = (text: string) => { texts.push(text); return true; };
  return { texts, confirmStep, confirm, window: { confirm, __studio: { messages: { confirmStep } } } as Obj };
}
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

/** The facts the question leaves out; one question must have been asked. */
function missing(texts: string[], facts: Record<string, RegExp>): string[] {
  if (texts.length !== 1) return [`${texts.length} questions`];
  return Object.keys(facts).filter(name => !facts[name]!.test(texts[0]!));
}

describe("Checkout, One-tap add-on to Buy: the question and what the switch clears agree", () => {
  const paid = { follow_payment: true }, own = { offer: "lgpo_plan" };
  it.each([
    { name: "purchase value, the offer just paid with", props: { value_multiplier: 2, source: paid }, cleared: ["add-ons", "purchase value", "offer"] },
    { name: "purchase value, an offer of its own", props: { final_value_base: 40, source: own }, cleared: ["add-ons", "purchase value"] },
    { name: "no purchase value, the offer just paid with", props: { source: paid }, cleared: ["add-ons", "offer"] },
    { name: "no purchase value, an offer of its own", props: { source: own }, cleared: ["add-ons"] },
  ])("$name", async ({ props, cleared }) => {
    const script = offerFieldsScript(), from = script.indexOf("var onlyAddon = ["), to = script.indexOf("function modeChips(");
    if (from < 0 || to < from) throw new Error("switchMode is not where it was");
    const before: Obj = { mode: "one_tap", products: ["extra"], ...structuredClone(props) };
    const node: Obj = { type: "Checkout", question_id: "pay", props: structuredClone(before) };
    const ask = asker();
    const api = { studio: { selected: () => node, afterModelChange() {}, select() {} }, collect: () => ({ changed: false }), select() {} };
    await runInNewContext(`(function () { ${script.slice(from, to)}; return switchMode; })()`, { api, window: ask.window })("buy");
    await settle();
    const gone = (...keys: string[]) => keys.some(key => before[key] !== undefined && node.props[key] === undefined);
    const did = { "add-ons": gone("products"), "purchase value": gone("value_multiplier", "final_value_base"), offer: gone("source") };
    const text = ask.texts.join(" ");
    const said = { "add-ons": /add-ons[^.]*\bcleared/i.test(text), "purchase value": /purchase value/i.test(text),
      offer: /\b(choose|pick)\b[^.]*\boffer\b|\bsame offer\b/i.test(text) };
    const names = (of: Obj) => Object.keys(of).filter(key => of[key]);
    expect({ questions: ask.texts.length, cleared: names(did), said: names(said) }, text).toEqual({ questions: 1, cleared, said: cleared });
  });
});

describe("a question names what stops or is lost", () => {
  it("offer › connection › Remove key: which key, and that what uses it stops working", async () => {
    const seen: string[] = [];
    for (const [name, script] of [["new", OFFER_EDITOR_SCRIPT_V2], ["old", OFFER_EDITOR_SCRIPT]] as const) {
      const ask = asker(), sent: string[] = [], message = { setAttribute() {}, textContent: "" };
      const row = { getAttribute: () => "test_webhook", querySelector: (q: string) => q.includes("status") ? message : q.includes("input") ? { value: "" } : { textContent: " Webhook key " } };
      const fetch = (_url: string, init: Obj) => { sent.push(init.method); return Promise.resolve({ ok: true, json: () => Promise.resolve([]) }); };
      runInNewContext(cut(script, "function writeKey(") + "; writeKey(row, false);", { row, fetch, window: ask.window, offerId: "lgpo_plan",
        keyContextChanged: () => false, radio: () => "", fields: {}, resetIdReads() {}, encodeURIComponent });
      await settle();
      if (sent[0] !== "DELETE") seen.push(name + ": nothing removed");
      seen.push(...missing(ask.texts, { "the key's name": /Webhook key/, "stops working": /stops? working/i, "enter it again": /enter it again/i }).map(x => name + ": " + x));
    }
    expect(seen).toEqual([]);
  });

  it("connectors › Save with a Facebook pixel: which pixel switches which way, and that Cancel leaves the changes unsaved", async () => {
    const facebook = { id: "c1", kind: "facebook" }, full = { connectors: [facebook], plan: [{ cells: ["lead"] }] }, bare = { connectors: [facebook], plan: [] }, none = { connectors: [], plan: [] };
    const seen: string[] = [];
    for (const [way, savedArea, next] of [["off", bare, full], ["on", none, bare]] as const) {
      const ask = asker();
      const answer = await runInNewContext(cut(V2_CONNECTORS_SCRIPT, "function confirmFacebookMove(") + "; confirmFacebookMove(next);", { next, savedArea, pixelIds: ["1"],
        window: ask.window, confirmStep: ask.confirmStep, document: { querySelector: () => ({ getAttribute: () => "active" }) } });
      if (answer !== true) seen.push(way + ": yes was not taken");
      seen.push(...missing(ask.texts, { Facebook: /Facebook/, pixel: new RegExp(`pixel\\b[^.]*\\b${way}\\b`, "i"), "changes stay unsaved": /unsaved|not saved|without saving/i }).map(x => way + ": " + x));
    }
    expect(seen).toEqual([]);
  });

  it("offer split › Remove rule: which rule, and that it is gone for good", async () => {
    const db = createDb();
    (db["exec"] as (sql: string) => void)("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES ('lga_x', 'Walk checkout', 'static')");
    const html = await page(db, "/admin/leadgen/dyn/l8/auctions/lga_x");
    const ask = asker(), sent: string[] = [];
    let press: (e: Obj) => unknown = () => undefined;
    const row = { getAttribute: () => "rule_1", querySelector: () => ({ textContent: "Plan one: exclude when Country is US" }) };
    runInNewContext(cut(html, "rules.addEventListener('click', function", "hasAttribute('data-l8-remove-rule')"), { window: ask.window, confirmStep: ask.confirmStep, encodeURIComponent,
      rules: { addEventListener: (_: string, f: typeof press) => { press = f; } }, request: (path: string, method: string) => { sent.push(method + " " + path); } });
    press({ target: { hasAttribute: (name: string) => name === "data-l8-remove-rule", closest: () => row } });
    await settle();
    expect([sent, missing(ask.texts, { "the rule": /Country is US/, "for good": /for good|permanent|cannot be undone/i })]).toEqual([["DELETE /rules/rule_1"], []]);
  });

  const auctionEditor = async () => {
    const db = createDb();
    const made = async (path: string, body: Obj) => {
      const res = await call(db, "POST", "/api/admin/leadgen" + path, body);
      if (res.status !== 201) throw new Error(path + ": " + res.status + " " + JSON.stringify(res.json));
      return res.json as Obj;
    };
    const quote = await made("/quotes", { quote_name: "Loans", activity: "quote_funnel", verticals: ["life"] });
    const auction = await made("/auctions", { auction_name: "Loans", quote_id: quote.id, auction_type: "dynamic" });
    return page(db, `/admin/leadgen/auction/${auction.public_id}/edit`);
  };

  it("auction › Save a rule without its inactive offers: which offers leave the rule", async () => {
    const ask = asker(), sent: string[] = [];
    const send = (...args: any[]) => { sent.push(args.find(a => a?.method).method); return new Promise(() => {}); };
    runInNewContext(cut(await auctionEditor(), "function saveRule()") + "; saveRule();", { window: ask.window, editingRuleId: "rule_1", editing: true, editingMissing: [41, 57],
      initialRule: "before", ruleFormValue: () => "after", val: (id: string) => id === "lg-r-action" ? "waterfall" : "offer", parseJsonField: () => ({ groups: [] }), numVal: () => 1,
      isChecked: () => true, collectTiers: () => [[12]], shareId: "", apiBase: "", ruleAddBtn: null, fetch: send, sendTagged: send, showMsg() {}, errorText: () => "", encodeURIComponent });
    await settle();
    expect([sent, missing(ask.texts, { "offer 41": /\b41\b/, "offer 57": /\b57\b/, "no longer run": /no longer runs?/i })]).toEqual([["PATCH"], []]);
  });

  it("auction › Delete a Bucket: which one, what stops, and that its rules stay saved but reach no visitor", async () => {
    const ask = asker(), sent: string[] = [];
    let press: (e: Obj) => unknown = () => undefined;
    const del: Obj = { "data-bucket-delete": "bkt_1", "data-bucket-name": "Night visitors" };
    const target = { getAttribute: (name: string) => del[name] ?? null };
    runInNewContext(cut(await auctionEditor(), "root.addEventListener('click', function", "closestWith(t, 'data-bucket-delete')"), { window: ask.window, encodeURIComponent,
      root: { addEventListener: (_: string, f: typeof press) => { press = f; } }, closestWith: (el: typeof target, name: string) => el.getAttribute(name) === null ? null : el,
      bkAction: (_: unknown, method: string, path: string) => { sent.push(method + " " + path); } });
    press({ target });
    await settle();
    expect([sent, missing(ask.texts, { "the Bucket": /Night visitors/, "shares and rules stop": /shares\b[^.]*\brules\b[^.]*\bstop/i, "rules stay saved": /rules\b[^.]*\bsaved/i, "no visitor gets them": /no visitor/i })])
      .toEqual([["DELETE /buckets/bkt_1"], []]);
  });
});
