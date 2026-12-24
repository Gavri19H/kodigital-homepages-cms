// Two made-up funnels for the proof of the live-page layer, built through the product's own create and save routes and handed over
// as table rows, the same form the private copy has: one on the older engine with the classic script, one on the newer engine with
// looks, movements, a pop-up and messages. No name, text or value is taken from a real funnel.
import admin from "../../src/admin/router";
import { markOlderEngine } from "./dyn-look-engine-marker";
import type { Funnels } from "./dyn-look-live-data";
import { loadFixture, type AdminCall, type Fixture } from "./dyn-look-p05-fixture-load";
import { makeKvStub } from "./leadgen-analytics-harness";
import { addSite, createDb, env } from "./x06-a2-sqlite";
import { readFileSync } from "node:fs";

type Obj = Record<string, any>;
async function made(host: string, build: (send: (method: string, path: string, body?: unknown) => Promise<Obj>, db: ReturnType<typeof createDb>, call: AdminCall) => Promise<string>): Promise<Funnels> {
  const db = createDb(), { kv, store } = makeKvStub(), bindings = { ...env(db), CACHE: kv };
  kv.list = async () => ({ keys: [], list_complete: true, cacheStatus: null });
  const call: AdminCall = async (method, path, body) => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, bindings,
      { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.allSettled(later);
    return { status: res.status, text: await res.text() };
  };
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await call(method, path, body);
    if (res.status > 299) throw new Error(`SETUP (not a red): ${method} ${path} ${res.status} ${res.text.slice(0, 700)}`);
    return res.text ? JSON.parse(res.text) as Obj : {};
  };
  addSite(db, "sample", "Sample", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', ?, 'active')").run(host);
  const quote = await build(send, db, call);
  // Straight into the table: what may be published is not the question here.
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug, settings_overrides_json) SELECT 'sample', id, 1, 'walk', '{\"ga4_measurement_id\":\"G-SAMPLE1\"}' FROM leadgen_quotes WHERE public_id = ?").run(quote);
  const tables = new Map<string, Obj[]>();
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) tables.set(name, (db.prepare(`SELECT * FROM "${name}"`).all() as Obj[]).map(r => ({ ...r })));
  db.close();
  return { tables, kv: new Map(store) };
}

const title = { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, sub = { type: "Subheadline", question_id: "q_sub", bind: "section_subheadline" };
const choices = (...labels: string[]) => labels.map((label, i) => ({ label, value: `v${i + 1}`, analytics_id: `v${i + 1}` }));
const next = (label = "Continue") => ({ type: "ContinueButton", question_id: "q_next", props: { label } });

/** The older engine: no newer setting anywhere, so the page runs the classic script. */
export const older = () => made("older.example", async (send, db) => {
  const section = async (name: string, components: unknown[], more: Obj = {}) => (await send("POST", "/sections", { section_name: name, activity: "Sample", vertical: "Sample", headline_text: `Title of ${name}`,
    subheadline_text: `Line under ${name}`, status: "active", continue_mode: "button", content_json: { components }, ...more })).public_id as string;
  const first = await section("screen one", [title, sub, { type: "ButtonAnswerGroup", question_id: "q_kind", internal_field: "kind", answer_type: "enum", required: true, choices: choices("First kind", "Second kind", "Third kind") }, next()]);
  const rest = [
    await section("screen two", [title, { type: "IconCardAnswerGrid", question_id: "q_size", internal_field: "size", answer_type: "enum", required: true, choices: choices("Small", "Middle", "Large", "Larger") }, next()], { continue_mode: "auto" }),
    await section("screen three", [title, { type: "TextBlock", question_id: "q_text", props: { role: "body", text: "Some words between the questions." } }, { type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "zip", answer_type: "string", required: true, props: { label: "ZIP code" } }, next()]),
    await section("screen four", [title, { type: "TwoButtonYesNo", question_id: "q_owner", internal_field: "owner", answer_type: "boolean", required: true }, { type: "NumberRangeQuestion", question_id: "q_amount", internal_field: "amount", answer_type: "number", props: { min: 0, max: 100, step: 5, default: 50 } }, next()]),
    await section("screen five", [title, { type: "NameFieldsGroup", question_id: "q_name", internal_field: "name", answer_type: "object", required: true }, { type: "EmailInputQuestion", question_id: "q_mail", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } },
      { type: "PhoneInputQuestion", question_id: "q_phone", internal_field: "phone", answer_type: "string", required: true, props: { label: "Phone" } }, { type: "LegalNote", question_id: "q_legal", props: { html: "A small note about the form." } }, next("Send")]),
    await section("screen six", [title, sub, { type: "TrustBar", question_id: "q_trust", props: { items: [{ icon: "✓", text: "Checked" }, { icon: "✓", text: "Done" }] } }]),
  ];
  const quote = await send("POST", "/quotes", { quote_name: "Older", funnel_name: "Older", activity: "Sample", verticals: ["Sample"], status: "active" }), funnel = quote.funnels[0], variant = funnel.variants[0].public_id;
  await markOlderEngine(db, funnel.public_id);
  await send("PUT", `/funnels/${funnel.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", header: { enabled: true, brand_name_mode: "show", brand_name: "Sample brand" }, progress: { style: "bar", position: "under_header" }, back: { enabled: true }, footer: { enabled: true, text: "Sample footer" } } })
    .catch(() => send("PUT", `/funnels/${funnel.public_id}/frame`, { frame_config_json: { version: 1, template: "centered" } }));
  await send("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: first }] });
  await send("PUT", `/variants/${variant}`, { pages: rest.map((id, i) => ({ name: `p${i + 2}`, slots: [{ kind: "fixed", section_id: id }] })) });
  db.prepare("UPDATE leadgen_funnel_variants SET lander_enabled = 1, lander_headline = 'Welcome', lander_subheadline = 'A word before the start', lander_cta_json = '{\"dynamic_popup\":true,\"label\":\"Begin\"}' WHERE public_id = ?").run(variant);
  return quote.public_id;
});

const NEWER = ["part-choice", "part-headline", "part-text", "part-picture-answers", "part-slider", "part-email", "part-group", "part-sticky", "part-timer", "part-line-chart", "part-loading-steps", "part-button", "screen-settings", "part-popup", "part-exit-offer", "theme-popups"];
/** The newer engine: the parts of the shared test funnel, looks with movements on several roles. */
export const newer = (more?: (screens: Fixture["screens"]) => void, looks: Obj = LOOKS) => made("newer.example", async (send, db, call) => {
  const whole = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture, screens = whole.screens.filter(s => NEWER.includes(s.entry));
  more?.(screens);
  const ids = await loadFixture(call, { ...whole, screens }, id => markOlderEngine(db, id));
  await send("PUT", `/funnels/${ids.funnel}/theme`, { looks });
  return ids.quote;
});
export const LOOKS: Obj = {
  headline: { "motion.in.type": "fade_up", "motion.in.duration_ms": 400, "text.size": 31 },
  body_text: { "motion.in.type": "slide", "motion.in.distance": 40, "motion.in.delay_ms": 200 },
  answer_card: { "motion.in.type": "pop", "motion.in.stagger_ms": 120, "box.border.width": 2 },
  button: { "motion.loop.effect": "pulse", "motion.loop.duration_ms": 1200 },
};
