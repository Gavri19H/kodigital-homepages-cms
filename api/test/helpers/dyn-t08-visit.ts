// The set-up of T08.1, on top of the ready rig of T11 (dyn-t11-rig.ts: the real admin and visitor routes, every request to
// the two made-up partners written down). Here: the funnels with a pickable question on screen 1, and a phone that picks.
import { appendFileSync, mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import admin from "../../src/admin/router";
import { DYN_MOMENTS } from "../../src/public/leadgen/dynamic/shared/moments";
import { resetVehicleStoreMemo } from "../../src/leadgen/vehicles/store";
import { startRig } from "./dyn-t11-rig";
import { ctxCapture } from "./leadgen-analytics-harness";
import { reads, readsFirst } from "./reads-first";

type Obj = Record<string, any>;
export type Kind = "single choice" | "several choices" | "slider" | "slider with two handles" | "tick box" | "drop-down";
export interface Pick { sent: string; needles: string[] }
/** One request as a partner got it. `answer` is what its optional field for screen 1's question holds, null when it isn't there. */
export interface Req { partner: 1 | 2; moment: string; answer: string | null; answerField: string; fields: Record<string, string> }
type Rule = "for the first pick" | "for the second pick";
/** Make on screen 1, Year and Model on screen 2, both from a made-up vehicle list. */
export type MakeAs = "drop-down" | "buttons";
export interface VisitOptions { kind: Kind; makeAs?: MakeAs; screen2?: Rule; screen3?: Rule }
type Screen = "0" | "1" | "2" | "3" | "end";
export interface Visit {
  log(): Req[]; startNeedles: string[]; shown(): Promise<string>; pick(which: "first" | "second"): Promise<Pick>;
  press(button: "Continue" | "Skip" | "Back"): Promise<void>; tapSkipTwice(gap: number): Promise<number>;
  screen(): Promise<Screen>; arrives(s: Screen): Promise<void>; screens(): string[]; endIsWhole(): Promise<boolean>;
  answerTheRest(): Promise<void>; pickMake(name: string): Promise<void>; pickYearAndModel(year: string, model: string): Promise<void>; vehicleShown(): Promise<{ make: string; year: string; model: string }>; leadArrived(): Promise<void>; reload(): Promise<void>; leave(): Promise<void>;
  /** Waits until partner 1 was told these moments since the last press or load; `settled`: all that the screen now shown tells by itself. */
  hears(moments: string[]): Promise<void>; settled(): Promise<void>;
  /** The whole visit's requests, partner 1's in the order the PAGE sent the moments, then partner 2's. Throws unless partner 1 got exactly what the page sent. */
  inPageOrder<R extends Req>(all: R[]): R[];
  quiet(ms: number): Promise<void>; picture(name: string): Promise<void>; close(): Promise<void>;
}
export interface T08 { visit(o: VisitOptions): Promise<Visit>; withoutIdsAndTimes(r: Req): Record<string, string>; stop(): Promise<void> }

const END = "We will call you", TWO = "https://partner-two.example/lead", ONE = "https://partner-one.example/moments";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const CHOICES = ([["Harbor view", "kestrel"], ["Meadow view", "bramble"], ["Hilltop view", "juniper"]] as Array<[string, string]>).map(([label, value]) => ({ label, value, analytics_id: value }));
const RANGE = { min: 41000, max: 49000, step: 2000 };
const START = [String(RANGE.min), String(RANGE.max)];
const TICK = "Yes, call me in the evening";
const KINDS: Record<Kind, { type: string; answer: string; props: Obj; first: Pick; second?: Pick; start: string[]; rule?: [Obj, Obj] }> = {
  "single choice": { type: "ButtonAnswerGroup", answer: "enum", props: { choices: CHOICES, auto_advance: false }, first: { sent: "kestrel", needles: ["kestrel", "Harbor view"] }, second: { sent: "bramble", needles: ["bramble", "Meadow view"] }, start: CHOICES.flatMap((c) => [c.value, c.label]), rule: [{ op: "eq", value: "kestrel" }, { op: "eq", value: "bramble" }] },
  "several choices": { type: "MultiChoiceCardGroup", answer: "array", props: { choices: CHOICES }, first: { sent: "kestrel, juniper", needles: ["kestrel", "juniper", "Harbor view", "Hilltop view"] }, start: CHOICES.flatMap((c) => [c.value, c.label]) },
  slider: { type: "NumberRangeQuestion", answer: "number", props: RANGE, first: { sent: "45000", needles: ["45000", "45,000"] }, second: { sent: "49000", needles: ["49000", "49,000"] }, start: START, rule: [{ op: "range", from: 44000, to: 46000 }, { op: "gte", value: 48000 }] },
  "slider with two handles": { type: "NumberRangeQuestion", answer: "object", props: { ...RANGE, slider_type: "dual_range" }, first: { sent: "43000 to 47000", needles: ["43000", "47000"] }, start: START },
  "tick box": { type: "TwoButtonYesNo", answer: "boolean", props: { yesLabel: TICK, noLabel: "No", dyn: { tick_box: { must_tick: false } } }, first: { sent: "true", needles: ["true", TICK] }, start: ["true", "false", TICK] },
  "drop-down": { type: "DropdownQuestion", answer: "enum", props: { choices: CHOICES, placeholder: "Choose" }, first: { sent: "kestrel", needles: ["kestrel", "Harbor view"] }, start: CHOICES.flatMap((c) => [c.value, c.label]) }
};
const SNAP = "2026-11-23", carFile = (make_id: number, years: Array<{ year: number; m: number[] }>, ...names: string[]) => ({ snapshot: SNAP, make_id, models: names.map((name, i) => ({ model_id: `m_0000${make_id}${String(i).padStart(3, "0")}`, name })), years });
const CARS: Obj = {
  "vehicles/live.json": { snapshot: SNAP },
  [`vehicles/${SNAP}/makes.json`]: { snapshot: SNAP, makes: [{ make_id: 460, name: "Ford", slug: "ford" }, { make_id: 448, name: "Toyota", slug: "toyota" }] },
  [`vehicles/${SNAP}/makes/448.json`]: carFile(448, [{ year: 2024, m: [0, 1] }, { year: 2023, m: [0, 1] }], "4Runner", "Corolla"),
  [`vehicles/${SNAP}/makes/460.json`]: carFile(460, [{ year: 2019, m: [0, 1] }, { year: 2018, m: [1] }], "Escape", "Maverick")
};
const words = (v: unknown): string => Array.isArray(v) ? v.map(words).join(", ") : v !== null && typeof v === "object" ? JSON.stringify(v) : v === null || v === undefined ? "" : String(v);

/** Runs in the page: which screen a person sees now. */
const SEES = `(() => {
  const walk = document.createTreeWalker(document.body, 4);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement, m = /SCREEN (\\d)|(${END})/.exec(walk.currentNode.data);
    if (!m || /SCRIPT|STYLE|TEMPLATE/.test(el.tagName) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const b = el.getBoundingClientRect();
    if (b.width && b.right > 0 && b.left < innerWidth) return m[1] || "end";
  }
  return "0";
})()`;

export async function startT08(): Promise<T08> {
  const rig = await startRig();
  resetVehicleStoreMemo();
  rig.bindings.MEDIA = { get: async (key: string) => { const text = CARS[key] && JSON.stringify(CARS[key]); return text ? { httpEtag: '"made-up"', body: text, text: async () => text } : null; } };
  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
    await Promise.all(promises);
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 900)}`);
    return text ? JSON.parse(text) : {};
  }

  // Partner 2, one offer per type of answer: the lead, with every answer as an optional field.
  const offers: Record<string, Promise<{ id: number; placement: number }>> = {};
  const offerFor = (type: string) => offers[type] ??= (async () => {
    const offer = await api("POST", "/offers", { offer_name: "Lead " + type, provider: "Receiver", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-" + type], calls_provider_api: true, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
    await api("PATCH", "/offers/" + offer.id, { endpoint_production: TWO, endpoint_staging: TWO, request_method: "POST", static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: END, static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
    const field = (name: string, t: string) => ({ path: "lead." + name, name, type: t, required: false, source: "answer", internal_field: name });
    const first = type === "vehicle" ? ["make", "year", "model"].map((f) => field(f, "string")) : type === "object" ? [field("first_min", "number"), field("first_max", "number")] : [field("first", type === "enum" ? "string" : type)];
    await api("POST", `/offers/${offer.id}/payload-schemas`, {
      schema_json: { version: 1, root: { type: "object", children: [...first, field("two", "string"), field("three", "string")] } },
      carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } }
    });
    await api("POST", `/offers/${offer.id}/test`, { environment: "production", sample_answers: { two: "x", three: "y" } });
    return { id: offer.id, placement: (await api("GET", "/offers/" + offer.id)).placements[0].id };
  })();

  let n = 0;
  async function make(o: VisitOptions): Promise<string> {
    const kind = KINDS[o.kind], offer = await offerFor(o.makeAs ? "vehicle" : kind.answer), slug = `t08-${++n}`;
    const screen = async (no: number, type: string, key: string, answerType: string, props: Obj) => {
      const question = { type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type: answerType, required: no > 1, ...(props.choices && { choices: props.choices }), props: { label: "SCREEN " + no, ...props, choices: undefined } };
      const buttons: Obj[] = [{ type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }];
      if (no === 1) buttons.push({ type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } });
      const map = (field: string, t: string) => ({ question_id: question.question_id, question_key: key, internal_field: field, answer_type: t, offer_id: offer.id, offer_payload_field_path: "lead." + field, provider_expected_type: t === "enum" ? "string" : t, required_for_offer: false });
      return api("POST", "/sections", {
        section_name: `${slug} screen ${no}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "SCREEN " + no, continue_mode: "button", content_json: { components: [question, ...buttons] }, selected_offers: [offer.id],
        answer_maps: answerType === "object" ? [map(key + "_min", "number"), map(key + "_max", "number")] : [map(key, answerType)]
      });
    };
    const carScreen = (no: number, components: Obj[], fields: string[]) => {
      const buttons: Obj[] = [{ type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }];
      if (no === 1) buttons.push({ type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } });
      return api("POST", "/sections", {
        section_name: `${slug} screen ${no}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "SCREEN " + no, continue_mode: "button", content_json: { components: [...components, ...buttons] }, selected_offers: [offer.id],
        answer_maps: fields.map((f) => ({ question_id: "q_" + f, question_key: f, internal_field: f, answer_type: "enum", offer_id: offer.id, offer_payload_field_path: "lead." + f, provider_expected_type: "string", required_for_offer: false }))
      });
    };
    const car = (f: string, type: string, required: boolean, props: Obj) => ({ type, question_id: "q_" + f, question_key: f, internal_field: f, answer_type: "enum", required, props: { label: f === "model" ? "Model" : `SCREEN ${f === "make" ? 1 : 2}`, choice_source: "vehicle", vehicle_asks: f, ...props } });
    const own = o.makeAs ? [
      await carScreen(1, [car("make", o.makeAs === "buttons" ? "ButtonAnswerGroup" : "DropdownQuestion", false, o.makeAs === "buttons" ? { vehicle_featured_makes: [448, 460], auto_advance: false } : {})], ["make"]),
      await carScreen(2, [car("year", "DropdownQuestion", true, { vehicle_make_field: "make" }), car("model", "DropdownQuestion", true, { vehicle_make_field: "make", vehicle_year_field: "year" })], ["year", "model"])
    ] : [await screen(1, kind.type, "first", kind.answer, kind.props), await screen(2, "FreeTextQuestion", "two", "string", {}), await screen(3, "FreeTextQuestion", "three", "string", {})];
    const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
    const auction = await api("POST", "/auctions", { auction_name: "Split " + slug, quote_id: q.id, status: "active" });
    await api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: offer.placement, static_order: 0, enabled: true }] });
    const f = q.funnels[0], v = f.variants[0].public_id;
    await api("PUT", "/variants/" + v, { sections: own.slice(1).map((s, position) => ({ section_id: s.id, position })) });
    await api("PATCH", "/variants/" + v, { auction_id: auction.id }).catch(() => api("PUT", "/variants/" + v, { auction_id: auction.id }));
    await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
    await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: own[0]!.id }] });
    const rules = ([[1, o.screen2], [2, o.screen3]] as const).flatMap(([at, rule]) => rule ? [{ section: own[at]!.public_id, show_when: { match: "all", conditions: [{ when: "first", ...kind.rule![rule === "for the first pick" ? 0 : 1] }] } }] : []);
    if (rules.length) await api("PUT", `/dyn/l12/flow?quote_id=${q.public_id}`, { v: 1, screens: rules });
    // Partner 1: one request for every moment the editor offers, each with the answers so far.
    const answer = (name: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "answer:" + name } } } });
    const ready = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "ready:" + ref } } } });
    const id = "11111111-1111-4111-8111-111111111111";
    const area = {
      v: 1, connectors: [{ id, name: "Partner one", kind: "web", web: { method: "POST", url: ONE, headers: [], body: "json" } }],
      plan: DYN_MOMENTS.map((moment) => ({ moment, cells: [{ key: "cell-" + moment, connector_id: id, event: moment, rules: {}, fields: [
        { name: "moment", source: { const: moment } }, { name: "id", source: { event: "event_id" } }, { name: "page", source: { event: "page_url" } },
        ...(o.makeAs ? ["make", "year", "model"] : [...(kind.answer === "object" ? ["first_min", "first_max"] : ["first"]), "two", "three"]).map(answer),
        ...(moment === "answer" ? [ready("question", "m_question_key"), ready("given", "m_answer"), ready("words", "m_answer_words")] : [])
      ] }] }))
    };
    const at = `/dyn/l11/quotes/${q.public_id}/connectors`, now = await api("GET", at);
    await api("PUT", at, "revision" in now ? { ...area, revision: now.revision } : area);
    await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
    return slug;
  }
  const funnels: Record<string, Promise<string>> = {};
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });

  async function visit(o: VisitOptions): Promise<Visit> {
    const kind = KINDS[o.kind], slug = await (funnels[JSON.stringify(o)] ??= make(o));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: UA, hasTouch: true, isMobile: true });
    const page: Page = await ctx.newPage(); page.setDefaultTimeout(8000); await readsFirst(page);
    const began = rig.everything().length, fromPage: Array<{ partner: 1 | 2; at: number; body: string }> = [], seen: string[] = [], errors: string[] = [];
    let last = Date.now();
    // Every moment is a POST of its own that waits for no other, so they may reach a partner in another order than the page sent them.
    const sent = new Map<string, string>();
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => {
      const partner = /^https:\/\/partner-(one|two)\.example\//.exec(r.url());
      if (partner) fromPage.push({ partner: partner[1] === "one" ? 1 : 2, at: Date.now(), body: r.postData() ?? r.url() });
      if (r.method() !== "GET") last = Date.now();
      // A repeated send keeps its first place.
      try { const e = JSON.parse(r.postData() ?? "").envelope; if (e?.event_id && !sent.has(e.event_id)) sent.set(e.event_id, e.moment); } catch { /* not a moment */ }
    });
    // Every screen a person gets to see is written down in the page itself, also one that only flashes by.
    const saw = (s: string) => { if (s !== "0" && seen.at(-1) !== s) seen.push(s); };
    await ctx.exposeFunction("t08Saw", saw);
    await ctx.addInitScript(`(() => { let was = "0"; setInterval(() => { if (!document.body) return; const now = ${SEES}; if (now !== was) { was = now; window.t08Saw(now); } }, 30); })()`);
    if (o.makeAs) await page.route("**/api/vehicles/**", async (route) => {
      // The page's own list per make, as the real address serves it: …/<list>/makes/448
      const file = CARS[`vehicles/${/v1\/(.+?)(\.json)?$/.exec(new URL(route.request().url()).pathname)?.[1]}.json`];
      await route.fulfill({ status: file ? 200 : 404, contentType: "application/json", body: JSON.stringify(file ?? {}) });
    });
    const carHost = (f: string) => page.locator(`[data-lg-field="${f}"], [data-lg-question="q_${f}"]`).first();
    const response = await page.goto(`${rig.origin}/lg/${slug}`);
    if (response?.status() !== 200) throw new Error("visitor page: " + response?.status());

    const log = (): Req[] => [...rig.everything().slice(began), ...fromPage].sort((a, b) => a.at - b.at).map((r) => {
      let body: Obj; try { body = JSON.parse(r.body); } catch { body = { unread: r.body }; }
      const flat: Obj = r.partner === 1 ? body : { ...body, ...body.lead }; if (r.partner === 2) delete flat.lead;
      const fields = Object.fromEntries(Object.entries(flat).map(([k, v]) => [k, words(v)]));
      const own = [fields.first, fields.first_min, fields.first_max].filter((v) => v !== undefined);
      return { partner: r.partner, moment: r.partner === 2 ? "lead" : fields.moment ?? "?", answer: own.length ? own.filter((v) => v !== "").join(" to ") : null, answerField: "first", fields };
    });
    const screen = async () => { const s = await page.evaluate(SEES).catch(() => "0") as Screen; saw(s); return s; };
    const until = async (what: string, done: () => Promise<boolean> | boolean) => {
      const end = Date.now() + 8000;
      while (!await done()) { if (Date.now() > end) throw new Error(`${what} did not come; the page stands on ${await screen()}, saw ${seen.join(" ")} ${errors.join(" ")}`); await page.waitForTimeout(25); }
    };
    const arrives = (s: Screen) => until("screen " + s, async () => await screen() === s);
    const button = (name: string) => name === "Back" ? page.locator("[data-lg-back]:visible").first() : page.locator("button:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
    const middle = async (name: string) => { const b = button(name); await b.scrollIntoViewIfNeeded(); const r = (await b.boundingBox())!; return [r.x + r.width / 2, r.y + r.height / 2] as const; };
    // A slow machine tells a new screen's moments late: a pick made before they left would stand in them.
    let since = 0;
    const hears = async (moments: string[]) => {
      const missing = () => { const came = log().slice(since).filter((r) => r.partner === 1).map((r) => r.moment); return moments.filter((m) => { const i = came.indexOf(m); if (i >= 0) came.splice(i, 1); return i < 0; }); };
      const end = Date.now() + 25_000;
      while (missing().length) { if (Date.now() > end) throw new Error(`partner 1 was never told ${missing().join(", ")}; the page stands on ${await screen()}`); await page.waitForTimeout(25); }
    };
    const settled = async () => { const s = await screen(); await hears(["screen_seen", ...Array(s === "1" || o.makeAs ? 3 : 2).fill("part_seen")]); };
    /** On a screen that has just come the visitor reads first; Back waits for nothing, and the two taps of tapSkipTwice do not come through here. */
    const press = async (name: string) => { if (name !== "Back") await reads(page); const [x, y] = await middle(name); since = log().length; await page.touchscreen.tap(x, y); };
    const choose = (label: string) => page.locator("[data-lg-choice]:visible").filter({ hasText: label }).first().tap();
    const track = async () => { const t = page.locator(".lg-range-track:visible").first(); await t.scrollIntoViewIfNeeded(); return (await t.boundingBox())!; };
    /** A finger on a handle that slides along the track. */
    async function drag(from: number, to: number) {
      const t = await track(), y = t.y + t.height / 2, cdp = await ctx.newCDPSession(page);
      const send = (type: string, at?: number) => cdp.send("Input.dispatchTouchEvent" as never, { type, touchPoints: at === undefined ? [] : [{ x: t.x + t.width * at, y }] } as never);
      await send("touchStart", from);
      for (let i = 1; i <= 8; i++) { await send("touchMove", from + (to - from) * i / 8); await page.waitForTimeout(16); }
      await send("touchEnd"); await cdp.detach();
    }
    return {
      log, screen, arrives, press, hears, settled, startNeedles: kind.start, screens: () => [...seen],
      shown: () => page.evaluate(() => {
        const g = globalThis as any, see = (e: any) => e.checkVisibility({ checkVisibilityCSS: true });
        const all = (s: string) => [...g.document.querySelectorAll(s)].filter(see);
        return JSON.stringify({
          picked: all('[aria-checked="true"], input:checked, .lg-selected').map((e: any) => e.getAttribute("data-lg-choice") ?? e.name ?? e.className),
          slider: all("input[type=range]").map((e: any) => e.value), says: all(".lg-range-value, .lg-range-handle").map((e: any) => e.textContent), list: all("select").map((e: any) => e.value)
        });
      }),
      async pick(which) {
        await settled();
        const pick = which === "first" ? kind.first : kind.second!;
        if (o.kind === "single choice") await choose(which === "first" ? "Harbor view" : "Meadow view");
        else if (o.kind === "several choices") { await choose("Harbor view"); await choose("Hilltop view"); }
        else if (o.kind === "slider") { const t = await track(); await page.touchscreen.tap(t.x + t.width * (which === "first" ? 0.5 : 0.995), t.y + t.height / 2); }
        else if (o.kind === "slider with two handles") { await drag(0, 0.25); await drag(1, 0.75); }
        else if (o.kind === "tick box") await page.getByText(TICK).first().tap();
        else await page.locator("select:visible").first().selectOption("kestrel");
        await page.waitForTimeout(150);
        return pick;
      },
      async tapSkipTwice(gap) {
        const [x, y] = await middle("Skip"), first = Date.now(); since = log().length;
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(Math.max(0, gap - (Date.now() - first)));
        const second = Date.now(); await page.touchscreen.tap(x, y);
        return second - first;
      },
      async endIsWhole() { return await screen() === "end" && await page.getByText("Within a day").first().isVisible(); },
      async answerTheRest() {
        for (let i = 0; i < 4; i++) {
          await until("a screen", async () => await screen() !== "0");
          const s = await screen();
          if (s === "end") return;
          if (s === "1") throw new Error("back on screen 1");
          await settled();
          const box = page.locator("input:visible, textarea:visible").first();
          await box.tap(); await box.pressSequentially(s === "2" ? "Tamberlyn" : "Wexcombe", { delay: 10 });
          await press("Continue");
          await until("the screen after " + s, async () => !["0", s].includes(await screen()));
          if (s === "3") await hears(["quote_completed"]);
        }
      },
      async pickMake(name) {
        await settled();
        if (o.makeAs === "buttons") await carHost("make").locator("[data-lg-choice]:visible").filter({ hasText: name }).first().tap();
        else await carHost("make").locator("select:visible").first().selectOption({ label: name });
        await page.waitForTimeout(150);
      },
      async pickYearAndModel(year, model) {
        await settled();
        await carHost("year").locator("select:visible").first().selectOption({ label: year });
        await carHost("model").locator("select:visible").first().selectOption({ label: model });
        await page.waitForTimeout(150);
      },
      async vehicleShown() {
        const show = (f: string) => page.evaluate((field) => {
          const host = (globalThis as any).document.querySelector(`[data-lg-question="q_${field}"]`);
          return [...host.querySelectorAll('[aria-checked="true"]')].map((e: any) => e.textContent.trim()).concat([...host.querySelectorAll("select, input")].filter((e: any) => e.checkVisibility() && e.value !== "").map((e: any) => e.selectedOptions?.[0]?.textContent ?? e.value)).join(", ");
        }, f);
        return { make: await show("make"), year: await show("year"), model: await show("model") };
      },
      leadArrived: () => until("the lead", () => log().some((r) => r.partner === 2)),
      async reload() { since = log().length; await page.reload(); },
      async leave() { await page.goto("about:blank"); },
      inPageOrder(all) {
        const told = all.filter((r) => r.partner === 1), order = [...sent.keys()], came = told.map((r) => r.fields.id ?? "");
        const wrong = [
          ...told.filter((r, i) => !sent.has(came[i]!)).map((r) => `${r.moment}: came, the page never sent it`),
          ...told.filter((r, i) => came.indexOf(came[i]!) < i).map((r) => `${r.moment}: came twice`),
          ...order.filter((id) => !came.includes(id)).map((id) => `${sent.get(id)}: sent, never came`)
        ];
        if (wrong.length) throw new Error("partner 1 and the page disagree: " + wrong.join("; "));
        return [...told.sort((a, b) => order.indexOf(a.fields.id!) - order.indexOf(b.fields.id!)), ...all.filter((r) => r.partner === 2)];
      },
      async quiet(ms) {
        const end = Date.now() + 15_000, latest = () => Math.max(last, ...rig.everything().slice(began).map((r) => r.at));
        last = Math.max(last, Date.now());
        while (Date.now() < end && Date.now() - latest() < ms) await page.waitForTimeout(50);
      },
      async picture(name) { const dir = process.env.T08_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await page.screenshot({ path: `${dir}/${o.kind.replace(/ /g, "-")}-${name}-390.png` }); } },
      async close() {
        if (process.env.T08_STORY) appendFileSync(process.env.T08_STORY, `== ${o.kind} ${o.screen2 ?? ""}/${o.screen3 ?? ""} screens ${seen.join(" ")}\n${log().map((r) => `${r.partner} ${r.moment} ${JSON.stringify({ ...r.fields, id: undefined, page: undefined, moment: undefined, event: undefined })}`).join("\n")}\n`);
        await ctx.close();
      }
    };
  }
  return {
    visit,
    withoutIdsAndTimes: (r) => Object.fromEntries(Object.entries(r.fields).map(([k, v]) => [k, k === "id" ? "-" : k === "page" ? new URL(v).pathname.replace(/t08-\d+/, "-") : v])),
    async stop() { await browser.close(); await rig.stop(); }
  };
}
