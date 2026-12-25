// Funnels for a test: made through the admin's own routes, served to a browser over http by the site's own visitor routes.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import admin from "../../../src/admin/router";
import { DYN_MOMENTS } from "../../../src/public/leadgen/dynamic/shared/moments";
import { leadgenPublicRouter } from "../../../src/public/leadgen/runtime-routes";
import { ctxCapture } from "../leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "../x06-a2-sqlite";
import { bodyText, type Call, type Partners } from "./partners";

type Obj = Record<string, any>;
/** One screen: one question and Continue. `name` is what the page shows as "SCREEN name"; `key` names the answer. */
export interface Screen { name: string; key: string; asks: "email" | "text" | "number" | "choice"; choices?: string[]; skip?: boolean }
/** Whoever gives `answer` (on the screen with this `key`, else the first screen) goes to `funnel`; the smallest `number` wins. */
export interface Rule { answer: string | number; funnel: string; number?: number; key?: string }
export interface FunnelPlan {
  /** The screen every visitor starts on. */
  first: Screen;
  /** What comes after it; the first funnel is the one without a rule. */
  funnels: Record<string, Screen[]>;
  rules?: Rule[];
}
export interface Funnel { slug: string; quote: string; ids: Record<string, string>; url: string; testUrl(): Promise<string> }
export type Connection = "works" | "loses the answer" | "is cut";
export interface Funnels {
  make(plan: FunnelPlan): Promise<Funnel>;
  /** The connection between page and server. "loses the answer" can be told for one path only, such as "/lg/auction". */
  connection(does: Connection, path?: string): void;
  /** One call to the admin's own routes below /api/admin/leadgen. */
  api(method: string, path: string, body?: unknown): Promise<Obj>;
  db: SqliteDb; bindings: Obj; origin: string;
  close(): Promise<void>;
}

/** The words of the last screen. */
export const END = "We will call you";
const HOST = "visitor.localhost";
const ASKS = { email: ["EmailInputQuestion", "string"], text: ["FreeTextQuestion", "string"], number: ["NumberInputQuestion", "number"], choice: ["ButtonAnswerGroup", "enum"] } as const;
const ofLead = (s: Screen) => s.asks === "number" ? "number" : "string";

export async function startFunnels(partners: Partners): Promise<Funnels> {
  const leads = partners.list.filter((p) => p.kind === "lead");
  if (leads.length !== 1) throw new Error("a funnel needs exactly one partner of the kind \"lead\"");
  const kept = new Map<string, string>();
  const CACHE = {
    get: async (k: string, how?: unknown) => { const v = kept.get(k) ?? null; return v !== null && (how === "json" || (how as Obj)?.type === "json") ? JSON.parse(v) : v; },
    put: async (k: string, v: string) => { kept.set(k, String(v)); }, delete: async (k: string) => { kept.delete(k); },
    list: async (o: { prefix?: string } = {}) => ({ keys: [...kept.keys()].filter((k) => k.startsWith(o.prefix ?? "")).map((name) => ({ name })), list_complete: true, cacheStatus: null })
  };
  const db: SqliteDb = createDb();
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', ?, 'active')").run(HOST);
  const bindings: Obj = { ...env(db), CACHE, LEADGEN_CONFIG_SIGNING_KEY: "test-only", AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s", LEADGEN_EVENTS_FIREHOSE_STREAM: "events" };
  const context = () => {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    return { ctx, promises };
  };
  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const { ctx, promises } = context();
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, bindings, ctx);
    await Promise.all(promises);
    const words = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${res.status === 409 ? JSON.stringify((JSON.parse(words).problems ?? [words]).filter((p: Obj) => p.severity !== "warning")) : words.slice(0, 700)}`);
    return words ? JSON.parse(words) : {};
  }

  let count = 0, origin = "";
  async function make({ first, funnels, rules = [] }: FunnelPlan): Promise<Funnel> {
    const n = ++count, slug = "funnel-" + n, all = new Map<string, Screen>();
    for (const s of [first, ...Object.values(funnels).flat()]) {
      if (!/^\w+$/.test(s.name)) throw new Error(`screen name "${s.name}": one word, please`);
      if (all.has(s.name) && JSON.stringify(all.get(s.name)) !== JSON.stringify(s)) throw new Error(`two different screens are called "${s.name}"`);
      all.set(s.name, s);
    }
    const answers = [...new Map([...all.values()].map((s) => [s.key, s])).values()];

    // The lead partner only receives the lead; each answer is an optional field of it.
    const offer = await api("POST", "/offers", { offer_name: "Receiver " + n, provider: "Receiver", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-receiver-" + n], calls_provider_api: true, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
    await api("PATCH", "/offers/" + offer.id, { endpoint_production: leads[0]!.url, endpoint_staging: leads[0]!.url, request_method: "POST", static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: END, static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
    await api("POST", `/offers/${offer.id}/payload-schemas`, {
      schema_json: { version: 1, root: { type: "object", children: answers.map((s) => ({ path: "lead." + s.key, name: s.key, type: ofLead(s), required: false, source: "answer", internal_field: s.key })) } },
      carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } }
    });
    await api("POST", `/offers/${offer.id}/test`, { environment: "production", sample_answers: Object.fromEntries(answers.map((s) => [s.key, s.asks === "number" ? 1 : s.asks === "email" ? "sample@example.com" : s.choices?.[0] ?? "x"])) });
    const placement = (await api("GET", "/offers/" + offer.id)).placements[0].id;

    const sections: Record<string, Obj> = {};
    for (const s of all.values()) {
      const [type, answer_type] = ASKS[s.asks], label = "SCREEN " + s.name;
      const question: Obj = { type, question_id: "q_" + s.key, question_key: s.key, internal_field: s.key, answer_type, required: !s.skip, props: s.asks === "choice" ? { label, auto_advance: false } : { label } };
      if (s.asks === "choice") question.choices = (s.choices ?? []).map((v) => ({ label: v, value: v, analytics_id: `${s.key}_${v.toLowerCase().replace(/\W+/g, "_")}` }));
      const buttons: Obj[] = [{ type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }];
      if (s.skip) buttons.push({ type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } });
      sections[s.name] = await api("POST", "/sections", {
        section_name: `Screen ${s.name} of ${n}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: label, continue_mode: "button", content_json: { components: [question, ...buttons] }, selected_offers: [offer.id],
        answer_maps: [{ question_id: question.question_id, question_key: s.key, internal_field: s.key, answer_type, offer_id: offer.id, offer_payload_field_path: "lead." + s.key, provider_expected_type: ofLead(s), required_for_offer: false }]
      });
    }

    const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] }), quote = `/quotes/${q.public_id}`;
    const auction = await api("POST", "/auctions", { auction_name: "Split " + slug, quote_id: q.id, status: "active" });
    await api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true }] });
    const ids: Record<string, string> = {};
    for (const [name, own] of Object.entries(funnels)) {
      const f = Object.keys(ids).length ? await api("POST", quote + "/funnels", { funnel_name: "Funnel " + name }) : q.funnels[0], v = f.variants[0].public_id;
      ids[name] = f.public_id;
      await api("PUT", "/variants/" + v, { sections: own.map((s, position) => ({ section_id: sections[s.name]!.id, position })) });
      await api("PATCH", "/variants/" + v, { auction_id: auction.id }).catch(() => api("PUT", "/variants/" + v, { auction_id: auction.id }));
      await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    }
    const shared = await api("GET", quote + "/shared-page");
    await api(shared.shared_page ? "PUT" : "POST", quote + "/shared-page", { sections: [{ section_id: sections[first.name]!.id }] });
    if (Object.keys(ids).length > 1) await api("PUT", quote + "/default-funnel", { funnel_id: Object.values(ids)[0] });
    for (const [i, r] of rules.entries()) {
      if (!ids[r.funnel]) throw new Error(`a rule leads to "${r.funnel}", which is no funnel of this plan`);
      await api("POST", quote + "/routing-rules", { status: "active", match_mode: "all", priority: r.number ?? i + 1, rule_name: `${r.answer} to ${r.funnel} (${i + 1})`, conditions_json: { groups: [{ field: r.key ?? first.key, op: "eq", value: r.answer }] }, target_funnel_id: ids[r.funnel] });
    }

    // A partner of the kind "moments": one request for every moment the editor offers.
    const told = partners.list.filter((p) => p.kind === "moments").map((p) => ({ ...p, id: randomUUID() }));
    if (told.length) {
      const answer = (name: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "answer:" + name } } } });
      const ready = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "ready:" + ref } } } });
      const area = {
        v: 1, connectors: told.map((p) => ({ id: p.id, name: p.name, kind: "web", web: { method: "POST", url: p.url, headers: [], body: "json" } })),
        plan: DYN_MOMENTS.map((moment) => ({ moment, cells: told.map((p, i) => ({ key: `cell-${moment}${i ? "-" + i : ""}`, connector_id: p.id, event: moment, rules: {}, fields: [
          { name: "moment", source: { const: moment } }, { name: "id", source: { event: "event_id" } }, { name: "page", source: { event: "page_url" } },
          ...answers.map((s) => answer(s.key)), ...(moment === "answer" ? [ready("question", "m_question_key"), ready("given", "m_answer"), ready("words", "m_answer_words")] : [])
        ] })) }))
      };
      const at = `/dyn/l11${quote}/connectors`, now = await api("GET", at);
      await api("PUT", at, "revision" in now ? { ...area, revision: now.revision } : area);
    }
    await api("PUT", quote + "/activation/visitor", { enabled: true, slug });
    return {
      slug, quote: q.public_id, ids, url: `${origin}/lg/${slug}`,
      async testUrl() { const u = new URL((await api("POST", "/dyn/l8/test-link", { quote: q.public_id, mark: true })).url); return origin + u.pathname + u.search; }
    };
  }

  let does: Connection = "works", only: string | undefined;
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", async () => {
      const url = new URL(req.url!, origin), body = Buffer.concat(parts), { ctx, promises } = context();
      const headers = Object.entries(req.headers).filter(([k]) => k !== "connection").map(([k, v]) => [k, String(v)] as [string, string]);
      const call: Call = { from: "page", to: "server", method: req.method!, url: url.href, headers: Object.fromEntries(headers), body: bodyText(body, req.headers["content-type"]) };
      // Open until its answer is out and everything handed to waitUntil is done, also what that work hands in itself.
      const ended = partners.opens(call), sent = new Promise<void>((gone) => { res.on("finish", gone); res.on("close", gone); });
      const ask = new Request(url, { method: req.method, headers, body: body.length ? body : undefined });
      Object.defineProperty(ask, "cf", { value: { country: "US", region: "Texas", regionCode: "TX", city: "Austin", postalCode: "78701", timezone: "America/Chicago" } });
      let done = false, note = "the page was gone before there was an answer";
      res.on("finish", () => { done = true; partners.write({ ...call, what: "answered", note }); });
      res.on("close", () => { if (!done) partners.write({ ...call, what: "answer lost", note }); });
      let out: Response, bytes: Buffer;
      try {
        const page = req.method === "GET" && !url.pathname.startsWith("/lg/runtime/");
        const from = url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/admin") ? admin : leadgenPublicRouter;
        out = await from.fetch(ask, { ...bindings, ...(page && { EDGE_INNER: "1" }) } as never, ctx); bytes = Buffer.from(await out.arrayBuffer());
        note = String(out.status);
      } catch (e) { out = new Response(null, { status: 500 }); bytes = Buffer.from(String(e)); note = "500, the server crashed: " + e; }
      if (does === "loses the answer" && (only === undefined || url.pathname === only)) req.socket.destroy();
      else {
        out.headers.forEach((v, k) => { if (k !== "set-cookie") res.setHeader(k, v); });
        if (out.headers.getSetCookie().length) res.setHeader("set-cookie", out.headers.getSetCookie());
        if (does !== "works") res.setHeader("connection", "close");
        res.writeHead(out.status).end(bytes);
      }
      await sent;
      for (let i = 0; i < promises.length; i++) await promises[i]!.catch(() => undefined);
      ended();
    });
  });
  server.prependListener("connection", (s: Socket) => { if (does === "is cut") s.destroy(); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://${HOST}:${(server.address() as AddressInfo).port}`;
  return {
    make, api, db, bindings, origin,
    connection(what, path) {
      if (path !== undefined && what !== "loses the answer") throw new Error("a path goes only with \"loses the answer\"");
      does = what; only = path;
      if (what === "is cut") server.closeAllConnections();
      // A browser sends again by itself when a used connection dies without an answer; on a fresh one it doesn't.
      if (what === "loses the answer") server.closeIdleConnections();
    },
    async close() { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); db.close(); }
  };
}
