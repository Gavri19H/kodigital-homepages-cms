import { describe, it, expect } from "vitest";
import { API, openStage, type Stage } from "./helpers/t39-stage";
import { Hono } from "hono";
import type { Env } from "../src/env";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";

// T14's participating offers and per-share time limit. No visitor or provider
// delay is needed to find out whether the editor can persist an unsafe plan.
async function tiers(s: Stage, count: number) {
  const q = await s.send("POST", "/quotes", { quote_name: "Waterfall", activity: "quote_funnel", verticals: ["life"] });
  const a = await s.send("POST", "/auctions", { auction_name: "Waterfall", quote_id: q.id, status: "active" });
  const base = "/auctions/" + a.public_id;
  const offers = [], levels = [];
  for (let i = 0; i < count; i++) {
    const name = "Partner " + i;
    const offer = await s.send("POST", "/offers", { offer_name: name, provider: name, activity: "quote_funnel", vertical: "life",
      conversion_tracking_method: "s2s_postback", placements: ["pl-" + i], calls_provider_api: true, cap_enabled: false,
      bid_source: "static", offer_type: "cpl", static_bid_value: 12, static_bid_currency: "USD" });
    const full = await s.send("GET", "/offers/" + offer.id);
    offers.push({ offer_placement_id: full.placements[0].id, static_order: i, enabled: true });
    levels.push({ offer_ids: [offer.id] });
  }
  await s.send("PUT", base + "/offers", { offers });
  const bucket = async () => (await s.send("GET", base + "/buckets")).items[0];
  const b = await bucket(), share = b.shares[0];
  const limit = (timeout_ms: number) => ({ shares: [{ public_id: share.public_id, name: share.name, share_pct: 100, settings: { ...share.settings, timeout_ms } }] });
  const path = base + "/buckets/" + b.public_id;
  const rule = { action: "waterfall", share_id: share.public_id, tiers: levels, conditions_json: { groups: [] } };
  return { base, path, limit, rule, bucket };
}
describe("piece 1", () => {
  it("T444.1-1 S0:TIMEOUT-NO-LIMIT", async () => {
    const s = await openStage({ seedOffers: false });
    try {
      const bad = [];
      for (const n of [10, 4]) {
        const { base, path, limit, rule, bucket } = await tiers(s, n);
        const ms = 30000 / n + 1;
        await s.send("PATCH", path, limit(2500));
        const created = await s.send("POST", base + "/rules", n === 10 ? rule : { ...rule, tiers: rule.tiers.slice(0, 2) });
        const trySave = async (method: string, route: string, body: unknown) =>
          s.ask(API + route, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
        let reply = await trySave("PATCH", path, limit(ms));
        if (n === 4 && reply.ok) {
          reply = await trySave("PATCH", base + "/rules/" + created.public_id, rule);
        }
        if (![400, 409, 422].includes(reply.status)) bad.push(n + " × " + ms + " ms → " + reply.status);
        if (n === 10 && (await bucket()).shares[0].settings.timeout_ms !== 2500) bad.push("old 2500 ms overwritten");
      }
      expect(bad.join(", "), "Save waterfall → " + bad.join(", ") + " → expected refusal before 30 s can be exceeded").toBe("");
    } finally { await s.close(); }
  });

  it("T444.1-2 S0:HIDDEN-ANSWER-OPEN-TAB", async () => {
    const s = await openStage({ seedOffers: false });
    try {
      const node = { type: "FreeTextQuestion", question_id: "q_pin", internal_field: "pin", question_key: "pin", answer_type: "string", required: true, props: { label: "Code" } };
      const parts = [node, { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }];
      const section = await s.section("Code", parts);
      const f = await s.funnel("Private", section, [await s.section("Done", [parts[1]!])]);
      const quote = s.rowId("leadgen_quotes", f.id);
      const settings = (area: string, value: unknown) => s.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (?,?,?)").run(quote, area, JSON.stringify(value));
      const calc = (id: string, ref: string) => ({ id, label: id, tree: { op: "add", args: [{ var: ref }, { num: 1 }] } });
      settings("variables", { v: 1, calcs: [calc("c1", "answer:pin"), calc("c2", "calc:c1"), calc("c3", "answer:count")], timers: [], samples: {} });
      const id = crypto.randomUUID();
      // T11's web connector, T11's answer moment and L11's posted values.
      const values = { "answer:pin": "48213", "calc:c1": 48214, "calc:c2": 48215, "answer:count": 731, "calc:c3": 732, "ready:m_answer": "48213" };
      const fields = Object.keys(values).map((ref, i) => ({ name: "field" + i, source: { template: "{{v:pick}}", spans: { pick: { var: ref } } } }));
      settings("connectors", { v: 1, secret_answers: [], connectors: [{ id, name: "Partner", kind: "web", web: { method: "POST", url: "https://custom.example/events", headers: [], body: "json" } }],
        plan: [{ moment: "answer", cells: [{ key: "submission", connector_id: id, event: "submission", rules: {}, fields }] }] });
      const app = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
      async function post() {
        const { ctx, promises } = ctxCapture();
        s.partner.length = 0;
        const res = await app.request("/lg/dyn/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
          envelope: { moment: "answer", quote_id: f.id, variant_id: f.variant, visitor_id: "lgv-fixture", event_id: crypto.randomUUID(), ts: Date.now(), props: { question_key: "pin", answer: "48213" } },
          cells: ["submission"], values, page: { url: "https://quote.example/buy", referrer: "https://quote.example/" },
        }) }, s.env as Env, ctx);
        await Promise.all(promises);
        expect(await res.json()).toMatchObject({ accepted: 1 });
        return s.partner.filter((r: string) => r.includes("custom.example")).join(" ");
      }
      expect(await post()).toMatch(/48213.*48214.*48215/);
      s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({ components: [
        { ...node, props: { ...node.props, dyn: { hidden_typing: {} } } }, parts[1],
      ] }), section);
      const after = await post();
      expect(after.includes("731") && after.includes("732") && !/4821[345]/.test(after),
        "Hide typing → open tab sent " + after + " → expected count and safe calculation only").toBe(true);
    } finally { await s.close(); }
  });
});

import { splitPage } from "./helpers/dyn-t444-pair";

describe("piece 8", () => {
  it("T444.2-14 S0:WHOLE-NUMBER-WORDS server", async () => {
    const s = await openStage({ seedOffers: false });
    try {
      const { path, pair, read } = await splitPage(s);
      const previous = await read();
      expect(previous.members[0].share).toBe(42.5);
      expect(previous.price_list_gaps[0].list_name).toBe("Weekend");
      for (const n of [-1, 101]) {
        const reply = await s.ask(API + path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(pair(n)) });
        const message = await reply.text();
        expect(reply.status === 400 && /0 to 100/.test(message) && !/integer/i.test(message),
          "Save " + n + "% → " + reply.status + " " + message + " → expected plain 0 to 100 refusal").toBe(true);
        expect((await read()).members).toEqual(previous.members);
      }
    } finally { await s.close(); }
  });
});
