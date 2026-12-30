// The stage of T455.1-1, -2 and -6, on the ready rig of T11 (the real admin and visitor routes; every request to the two
// made-up partners is written down). Here: funnels of any screens, with or without a readable vehicle list, a page whose
// main script can be held, at any width, on the older or the newer engine.
import { chromium, type Locator, type Page } from "playwright";
import admin from "../../src/admin/router";
import { DYN_MOMENTS } from "../../src/public/leadgen/dynamic/shared/moments";
import { resetVehicleStoreMemo } from "../../src/leadgen/vehicles/store";
import { startRig } from "./dyn-t11-rig";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { ctxCapture } from "./leadgen-analytics-harness";

type Obj = Record<string, any>;
export type Engine = "older" | "newer";
/** "picked": the list is readable; "typed": there is a live list, but the lookup of a make fails; "mixed": the lookup fails until
 *  `lookupWorks()`, so Year is typed and Model picked; "none": no live list. */
export type Cars = "picked" | "typed" | "mixed" | "none";
export interface FunnelSpec { name: string; engine: Engine; cars?: Cars; fields: string[]; screens: Obj[][] }
export interface Sent { partner: 1 | 2; at: number; moment: string; fields: Record<string, string> }

const TWO = "https://partner-two.example/lead", ONE = "https://partner-one.example/moments";
const MAIN: Record<Engine, RegExp> = { older: /^\/lg\/runtime\/\d+\.js$/, newer: /^\/lg\/runtime\/dyn\/engine\.[^/]+\.js$/ };
const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
/** The test browser's own name is refused as a robot when the lead is asked for. */
const DESK_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SNAP = "2026-11-23";
const CARS: Obj = {
  "vehicles/live.json": { snapshot: SNAP },
  [`vehicles/${SNAP}/makes.json`]: { snapshot: SNAP, makes: [{ make_id: 460, name: "Ford", slug: "ford" }, { make_id: 448, name: "Toyota", slug: "toyota" }] },
  [`vehicles/${SNAP}/makes/448.json`]: { snapshot: SNAP, make_id: 448, models: [{ model_id: "m_0000448000", name: "4Runner" }, { model_id: "m_0000448001", name: "Corolla" }], years: [{ year: 2024, m: [0, 1] }, { year: 2023, m: [0, 1] }] }
};
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const words = (v: unknown): string => v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

export const question = (type: string, key: string, answer_type: string, required: boolean, props: Obj = {}, more: Obj = {}): Obj =>
  ({ type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type, required, props: { label: "Your " + key, ...props }, ...more });
export const text = (key: string, required: boolean) => question("FreeTextQuestion", key, "string", required);
export const car = (asks: string, more: Obj = {}) => question("DropdownQuestion", asks, "enum", false, { choice_source: "vehicle", vehicle_asks: asks, ...more });
/** The part that draws a screen's own headline ("SCREEN 1"): without it no headline stands on the page. */
export const TITLE: Obj = { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" };
export const SKIP: Obj = { type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } };

export async function startStage() {
  const rig = await startRig();
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });
  let cars: Cars = "none", made = 0;
  rig.bindings.MEDIA = { get: async (key: string) => { const t = cars !== "none" && CARS[key] && JSON.stringify(CARS[key]); return t ? { httpEtag: '"made-up"', body: t, text: async () => t } : null; } };
  const useCars = (c: Cars = "none") => { cars = c; resetVehicleStoreMemo(); };

  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
    await Promise.all(promises);
    const t = await res.text();
    if (!res.ok) throw new Error(`set-up ${method} ${path}: ${res.status} ${t.slice(0, 700)}`);
    return t ? JSON.parse(t) : {};
  }

  async function make(s: FunnelSpec): Promise<string> {
    useCars(s.cars);
    const slug = `t455a-${++made}`;
    const offer = await api("POST", "/offers", { offer_name: "Lead " + slug, provider: "Receiver", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-" + slug], calls_provider_api: true, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
    await api("PATCH", "/offers/" + offer.id, { endpoint_production: TWO, endpoint_staging: TWO, request_method: "POST", static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: "We will call you", static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
    await api("POST", `/offers/${offer.id}/payload-schemas`, {
      schema_json: { version: 1, root: { type: "object", children: s.fields.map((f) => ({ path: "lead." + f, name: f, type: "string", required: false, source: "answer", internal_field: f })) } },
      carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } }
    });
    await api("POST", `/offers/${offer.id}/test`, { environment: "production", sample_answers: Object.fromEntries(s.fields.map((f) => [f, "x"])) });
    const placement = (await api("GET", "/offers/" + offer.id)).placements[0].id;

    const sections: Obj[] = [];
    for (const [i, components] of s.screens.entries()) sections.push(await api("POST", "/sections", {
      section_name: `${slug} screen ${i + 1}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "SCREEN " + (i + 1), continue_mode: "button", selected_offers: [offer.id],
      content_json: { components: [...components.filter((c) => c !== SKIP), { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }, ...components.filter((c) => c === SKIP)] },
      answer_maps: components.filter((c) => s.fields.includes(c.internal_field)).map((c) => ({ question_id: c.question_id, question_key: c.question_key, internal_field: c.internal_field, answer_type: c.answer_type, offer_id: offer.id, offer_payload_field_path: "lead." + c.internal_field, provider_expected_type: "string", required_for_offer: false }))
    }));
    const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
    const split = await api("POST", "/auctions", { auction_name: "Split " + slug, quote_id: q.id, status: "active" });
    await api("PUT", `/auctions/${split.id}/offers`, { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true }] });
    const f = q.funnels[0], v = f.variants[0].public_id;
    await api("PUT", "/variants/" + v, { sections: sections.slice(1).map((x, position) => ({ section_id: x.id, position })) });
    await api("PATCH", "/variants/" + v, { auction_id: split.id }).catch(() => api("PUT", "/variants/" + v, { auction_id: split.id }));
    await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
    await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: sections[0]!.id }] });
    if (s.engine === "newer") {
      const id = "11111111-1111-4111-8111-111111111111", at = `/dyn/l11/quotes/${q.public_id}/connectors`;
      const from = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: ref } } } });
      const area = {
        v: 1, connectors: [{ id, name: "Partner one", kind: "web", web: { method: "POST", url: ONE, headers: [], body: "json" } }],
        plan: DYN_MOMENTS.map((moment) => ({ moment, cells: [{ key: "cell-" + moment, connector_id: id, event: moment, rules: {}, fields: [
          { name: "moment", source: { const: moment } }, { name: "id", source: { event: "event_id" } }, ...s.fields.map((x) => from(x, "answer:" + x)),
          ...(moment === "answer" ? [from("question", "ready:m_question_key"), from("given", "ready:m_answer")] : [])
        ] }] }))
      };
      const now = await api("GET", at);
      await api("PUT", at, "revision" in now ? { ...area, revision: now.revision } : area);
    } else await markOlderEngine(rig.bindings.DB, f.public_id);
    await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
    return slug;
  }

  const funnels: Record<string, Promise<string>> = {};
  /** Opens a visit; with `held` the main script waits until `arrives()`. */
  async function open(s: FunnelSpec, width: number, held = false) {
    const slug = await (funnels[`${s.name} ${s.engine} ${s.cars}`] ??= make(s));
    useCars(s.cars);
    const small = width < 700, height = small ? 844 : 900;
    const ctx = await browser.newContext({ viewport: { width, height }, userAgent: small ? PHONE_UA : DESK_UA, ...(small && { hasTouch: true, isMobile: true }) });
    // When the visitor's press on Skip reached the page, by the browser's clock.
    await ctx.addInitScript(`addEventListener("click", (e) => { if (/^\\s*Skip\\s*$/.test(e.target.closest?.("button, a")?.textContent ?? "")) window.t455Skip = Date.now(); }, true)`);
    const page: Page = await ctx.newPage(); page.setDefaultTimeout(8000);
    const began = rig.everything().length, direct: Obj[] = [], errors: string[] = [], requests: string[] = [], left = new Map<string, any>();
    let script: Engine | undefined, lookup = false;
    let events: Obj[] = [], asked = 0, hold = held, last = Date.now(), let_go!: () => void, gate = new Promise<void>((r) => { let_go = r; });
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("request", (r) => {
      const partner = /^https:\/\/partner-(one|two)\.example\//.exec(r.url());
      if (partner) direct.push({ partner: partner[1] === "one" ? 1 : 2, at: Date.now(), body: r.postData() ?? "" });
      if (r.method() !== "GET") last = Date.now();
      try { const e = JSON.parse(r.postData() ?? "").envelope; if (e?.event_id && !left.has(e.event_id)) left.set(e.event_id, r); } catch { /* not a moment */ }
      if (new URL(r.url()).pathname !== "/lg/track") return;
      try { events.push(...JSON.parse(r.postData() ?? "{}").events); } catch { errors.push("a /lg/track nobody can read"); }
    });
    page.on("response", (r) => requests.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`));
    page.on("requestfailed", (r) => requests.push(`failed ${r.method()} ${new URL(r.url()).pathname}`));
    await page.route("**/lg/runtime/**", async (route) => {
      const path = new URL(route.request().url()).pathname, which = (["older", "newer"] as Engine[]).find((e) => MAIN[e].test(path));
      if (which) { script = which; asked++; if (hold) await gate; }
      await route.fallback();
    });
    await page.route("**/media/**", (route) => route.fulfill({ contentType: "image/png", body: PIXEL }));
    await page.route("**/api/vehicles/**", (route) => {
      const file = (s.cars === "picked" || s.cars === "mixed" && lookup) && CARS[`vehicles/${/v1\/(.+?)(\.json)?$/.exec(new URL(route.request().url()).pathname)?.[1]}.json`];
      return route.fulfill({ status: file ? 200 : 404, contentType: "application/json", body: JSON.stringify(file || {}) });
    });
    const answer = await page.goto(`${rig.origin}/lg/${slug}`, { waitUntil: "commit" });
    if (answer?.status() !== 200) throw new Error("set-up: visitor page " + answer?.status());

    const screen = (): Promise<string> => page.evaluate(() => {
      const d = (globalThis as any).document;
      if (!d.body) return "0";
      const walk = d.createTreeWalker(d.body, 4);
      while (walk.nextNode()) {
        const el = walk.currentNode.parentElement, m = /SCREEN (\d)|(We will call you)/.exec(walk.currentNode.data);
        if (!m || /SCRIPT|STYLE|TEMPLATE/.test(el.tagName) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
        const b = el.getBoundingClientRect();
        if (b.width && b.right > 0 && b.left < (globalThis as any).innerWidth) return m[1] || "end";
      }
      return "0";
    }).catch(() => "0");
    const says = () => page.evaluate(() => String((globalThis as any).document.body?.innerText ?? "(no page yet)").replace(/\s+/g, " ").trim().slice(0, 400)).catch((e) => `(unreadable: ${String(e).slice(0, 80)})`);
    const until = async (what: string, done: () => boolean | Promise<boolean>, ms = 9000) => {
      const end = Date.now() + ms;
      while (!await done()) { if (Date.now() > end) throw new Error(`set-up: ${what} did not come; the page stands on ${await screen()}; it says "${await says()}"; last requests: ${requests.slice(-8).join(", ")}; errors: ${errors.join(" ") || "none"}`); await page.waitForTimeout(25); }
    };
    const touch = (l: Locator) => small ? l.tap() : l.click();
    const quiet = async (ms = 1200) => {
      const from = Date.now(), latest = () => Math.max(from, last, ...rig.everything().slice(began).map((r) => r.at));
      while (Date.now() - from < 12_000 && Date.now() - latest() < ms) await page.waitForTimeout(40);
    };
    const started = async () => { await until("the script's first word", () => events.some((e) => e.event_type === "section_view")); await page.waitForTimeout(300); };
    const ready = async () => { await until("screen 1", async () => await screen() !== "0"); await until("the main script's request", () => asked > 0); if (!hold) await started(); else await page.waitForTimeout(200); };
    await ready();
    const box = (field: string) => page.locator(`[data-lg-question="q_${field}"] :is(input, select, textarea):visible, [data-lg-question="q_${field}"]:is(input, select, textarea):visible`).first();
    const leaves = async () => { if (small) await page.touchscreen.tap(4, height - 4); else await page.mouse.click(4, height - 4); await page.waitForTimeout(60); };
    const visit = {
      /** Whose main script the page loaded. */
      script: () => script,
      lookupWorks: () => { lookup = true; },
      page, errors, screen, quiet, leaves, box, until,
      arrives: async () => { if (events.length) throw new Error("set-up: the script had already told something"); let_go(); await started(); },
      /** The page anew, the script held again; the events from here on are told apart. */
      async reloadsHeld() { await quiet(); events = []; asked = 0; hold = true; gate = new Promise<void>((r) => { let_go = r; }); await page.reload({ waitUntil: "commit" }); await ready(); },
      enters: (field: string) => touch(box(field)),
      /** Types into the box in place of what stands there; the cursor stays in it. */
      async types(field: string, keys: string) { await touch(box(field)); await page.keyboard.press("Control+A"); await page.keyboard.type(keys, { delay: 25 }); },
      /** A box of the vehicle questions: picks from the list where there is one, types where there is a box. */
      async gives(field: string, label: string) {
        await box(field).waitFor();
        if (await box(field).evaluate((e: any) => e.localName) === "select") { await until(`${label} in the list`, () => box(field).evaluate((e: any, l) => [...e.options].some((o: any) => o.textContent.trim() === l), label)); await box(field).selectOption({ label }); }
        else { await visit.types(field, label); await leaves(); }
        await page.waitForTimeout(150);
      },
      kind: (field: string) => box(field).evaluate((e: any) => e.localName as string),
      picks: async (label: string) => { await touch(page.locator("[data-lg-choice]:visible").filter({ hasText: label }).first()); await page.waitForTimeout(150); },
      presses: async (name: "Continue" | "Skip" | "Back") => touch(name === "Back" ? page.locator("[data-lg-back]:visible").first() : page.locator("button:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first()),
      goes: (to: string) => until("screen " + to, async () => await screen() === to),
      /** What a person reads in the box: a list's words, a text's letters; "" where nothing stands or no box is there. */
      shows: async (field: string) => await box(field).count() ? box(field).evaluate((e: any) => e.localName === "select" ? e.value === "" ? "" : e.selectedOptions[0].textContent.trim() : e.value) as Promise<string> : "",
      stored: (): Promise<Record<string, string>> => page.evaluate(() => {
        const out: Record<string, string> = {}, kept = (globalThis as any).sessionStorage;
        for (const key of Object.keys(kept)) { try { for (const [name, a] of Object.entries<any>(JSON.parse(kept[key]).answers ?? {})) out[name] = String(a.value); } catch { /* not the answers */ } }
        return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a < b ? -1 : 1));
      }),
      /** The words in the two labels of the before/after picture that a person sees. */
      labels: () => page.evaluate(() => ["left", "right"].map((side) => {
        const l = [...(globalThis as any).document.querySelectorAll(`[data-lg-compare-label=${side}]`)].find((e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) as any;
        return l ? l.innerText.replace(/\s+/g, " ").trim() : "(no label)";
      }).join(" | ")),
      told: () => [...events].sort((a, b) => a.timestamp - b.timestamp).map((e) => [e.event_type, e.internal_field, e.answer_value_normalized, e.answer_source].filter((x) => x !== undefined && x !== null && x !== "").join(" ")),
      changes: (field: string) => [...events].sort((a, b) => a.timestamp - b.timestamp).filter((e) => e.event_type === "answer_change" && e.internal_field === field).map((e) => String(e.answer_value_normalized)),
      sent: (): Sent[] => [...rig.everything().slice(began), ...direct as any[]].sort((a, b) => a.at - b.at).map((r) => {
        let b: Obj; try { b = JSON.parse(r.body); } catch { b = { unread: r.body }; }
        const flat: Obj = r.partner === 2 ? { ...b, ...b.lead, lead: undefined } : b;
        return { partner: r.partner, at: r.at, moment: r.partner === 2 ? "lead" : words(b.moment), fields: Object.fromEntries(Object.entries(flat).filter(([, x]) => x !== undefined).map(([k, x]) => [k, words(x)])) };
      }),
      /** The requests with the ms between the last press on Skip and the moment the PAGE sent them (a lead: its arrival); below 0 is before the press. */
      async sinceSkip(): Promise<Array<Sent & { ms: number }>> {
        const press = await page.evaluate(() => (globalThis as any).t455Skip as number | undefined);
        if (!press) throw new Error("set-up: no press on Skip on this page");
        return visit.sent().map((r) => { const own = left.get(r.fields.id ?? "")?.timing().startTime; return { ...r, ms: Math.round((own > 0 ? own : r.at) - press) }; }).sort((a, b) => a.ms - b.ms);
      },
      /** The lead's own answers, one line per lead. */
      leads: () => visit.sent().filter((r) => r.partner === 2).map((r) => s.fields.map((f) => `${f}=${r.fields[f] ?? ""}`).join(" ")),
      /** From the last press to the end of the visit. */
      async ends() { await visit.goes("end"); await until("the lead", () => visit.leads().length > 0); await quiet(); },
      close: () => ctx.close()
    };
    return visit;
  }
  return { open, async stop() { await browser.close(); await rig.stop(); } };
}
export type Stage = Awaited<ReturnType<typeof startStage>>;
export type Visit = Awaited<ReturnType<Stage["open"]>>;

/** One line per check; `ends()` gives the wrong ones after all have run. */
export function checks(name: string, width: number) {
  const wrong: string[] = [], say = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
  const line = (what: string, wanted: unknown, saw: unknown, end: string) => process.stdout.write(`T455 | ${name} | ${what} ${width} | wanted ${say(wanted)} | saw ${say(saw)} | ${end}\n`);
  return {
    is(what: string, wanted: unknown, saw: unknown, why = "not as wanted") { const ok = say(wanted) === say(saw); line(what, wanted, saw, ok ? "ok" : "WRONG: " + why); if (!ok) wrong.push(`${what}: wanted ${say(wanted)}, saw ${say(saw)}`); },
    /** For the reader only: the contract is silent. */
    note(what: string, saw: unknown) { line(what, "(contract silent)", saw, "ok"); },
    notHere: (why: string) => process.stdout.write(`T455 | ${name} | older engine ${width} | NOT HERE: ${why}\n`),
    wrong
  };
}
