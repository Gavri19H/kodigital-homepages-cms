// Two made-up funnels for the proof of the live-page layer, built through the product's own create and save routes and handed over
// as table rows, the same form the private copy has: one on the older engine with the classic script, one on the newer engine with
// looks, movements, a pop-up and messages. No name, text or value is taken from a real funnel.
import admin from "../../src/admin/router";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic/index";
import { markOlderEngine } from "./dyn-look-engine-marker";
import type { Funnels } from "./dyn-look-live-data";
import { loadFixture, type AdminCall, type Fixture } from "./dyn-look-p05-fixture-load";
import { attachOffer, makeKvStub, seedAuction, seedAuctionOffer } from "./leadgen-analytics-harness";
import { addSite, createDb, env } from "./x06-a2-sqlite";
import { readFileSync } from "node:fs";

type Obj = Record<string, any>;
async function made(host: string, build: (send: (method: string, path: string, body?: unknown) => Promise<Obj>, db: ReturnType<typeof createDb>, call: AdminCall) => Promise<string>): Promise<Funnels> {
  ensureDynamicRegistered();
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
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug, settings_overrides_json) SELECT 'sample', id, 1, 'visit', '{\"ga4_measurement_id\":\"G-SAMPLE1\"}' FROM leadgen_quotes WHERE public_id = ?").run(quote);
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
    await section("screen two", [title, { type: "IconCardAnswerGrid", question_id: "q_size", internal_field: "size", answer_type: "enum", required: true, choices: choices("Small", "Middle", "Large", "Larger").map(c => ({ ...c, icon: "shield" })) }, next()], { continue_mode: "auto_advance" }),
    await section("screen three", [title, { type: "TextBlock", question_id: "q_text", props: { role: "body", text: "Some words between the questions." } }, { type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "zip", answer_type: "string", required: true, props: { label: "ZIP code" } }, next()]),
    await section("screen four", [title, { type: "TwoButtonYesNo", question_id: "q_owner", internal_field: "owner", answer_type: "boolean", required: true }, { type: "NumberRangeQuestion", question_id: "q_amount", internal_field: "amount", answer_type: "number", props: { min: 0, max: 100, step: 5, default: 50 } }, next()]),
    await section("screen five", [title, { type: "NameFieldsGroup", question_id: "q_name", internal_field: "name", answer_type: "object", required: true }, { type: "EmailInputQuestion", question_id: "q_mail", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } },
      { type: "PhoneInputQuestion", question_id: "q_phone", internal_field: "phone", answer_type: "string", required: true, props: { label: "Phone" } }, { type: "LegalNote", question_id: "q_legal", props: { html: "A small note about the form." } }, next("Send")]),
    await section("screen six", [title, sub, { type: "TrustBar", question_id: "q_trust", props: { items: [{ icon: "✓", text: "Checked" }, { icon: "✓", text: "Done" }] } }, next("See the offers")]),
  ];
  const quote = await send("POST", "/quotes", { quote_name: "Older", funnel_name: "Older", activity: "Sample", verticals: ["Sample"], status: "active" }), funnel = quote.funnels[0], variant = funnel.variants[0].public_id;
  await markOlderEngine(db, funnel.public_id);
  await send("PUT", `/funnels/${funnel.public_id}/frame`, { frame_config_json: { header: { enabled: true, brand_name_mode: "show", brand_name: "Sample brand", disclosure_link: true },
    disclosure: { enabled: true, location: "header", link_label: "About this page", text: "A few words about the page." }, progress: { style: "bar" } } });
  await send("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: first }] });
  await send("PUT", `/variants/${variant}`, { pages: rest.map((id, i) => ({ name: `p${i + 2}`, slots: [{ kind: "fixed", section_id: id }] })) });
  // Two offers at the end: what they are asked and how their answer stands on the page.
  const auction = seedAuction(db as never), offers = [seedAuctionOffer(db as never), seedAuctionOffer(db as never)];
  offers.forEach((o, i) => attachOffer(db as never, auction.id, o, i));
  db.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ?").run(JSON.stringify({ version: 1, root: { type: "object", children: ["zip", "kind", "email"].map(name => ({ path: `lead.${name}`, name, type: "string", source: "answer", internal_field: name })) } }));
  db.prepare("UPDATE leadgen_funnel_variants SET auction_id = ? WHERE public_id = ?").run(auction.id, variant);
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

/** A newer funnel made of screens written straight into the tables: the parts, their looks and the funnel's own looks. */
const screens = (host: string, list: { components: unknown[]; name?: string }[], theme: Obj, savedDyn?: Obj) => made(host, async (send, db) => {
  const ids: string[] = [];
  for (const [i, { components, name }] of list.entries()) {
    const id = (await send("POST", "/sections", { section_name: name ?? `screen ${i + 1}`, activity: "Sample", vertical: "Sample", headline_text: `Title ${i + 1}`, subheadline_text: "A line", status: "active", continue_mode: "button",
      content_json: { components: [title, next()] } })).public_id as string;
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components }), id);
    ids.push(id);
  }
  const quote = await send("POST", "/quotes", { quote_name: "Movements", funnel_name: "Movements", activity: "Sample", verticals: ["Sample"], status: "active" }), funnel = quote.funnels[0];
  await send("PUT", `/quotes/${quote.public_id}/shared-page`, { slots: [{ kind: "fixed", section_id: ids[0] }] });
  if (ids.length > 1) await send("PUT", `/variants/${funnel.variants[0].public_id}`, { pages: ids.slice(1).map((id, i) => ({ name: `p${i + 2}`, slots: [{ kind: "fixed", section_id: id }] })) });
  if (savedDyn) {
    const saved = (await send("POST", "/themes", { ...(JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture).theme, name: "Saved", dyn: savedDyn })).item.id;
    theme = { ...theme, theme_id: saved };
  }
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(theme), funnel.public_id);
  return quote.public_id;
});
const text = (id: string, words: string, more: Obj = {}) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words, ...(more.dyn && { dyn: more.dyn }) }, ...(more.look && { look: more.look }), ...(more.layout && { layout: more.layout }) });
const ask = (id: string, field: string) => ({ type: "TwoButtonYesNo", question_id: id, internal_field: field, answer_type: "boolean", required: true });

/** Every movement of the newer engine that was once wrong, each on a part of its own. */
export const movements = () => screens("moves.example", [
  { components: [title, text("q_loop_time", "A loop's time alone", { look: { body_text: { "motion.loop.duration_ms": 3000 } } }), text("q_loop_none", "Loop none alone", { look: { body_text: { "motion.loop.effect": "none" } } }),
    { type: "TextBlock", question_id: "q_number", props: { role: "heading", text: "You keep 120 a year" } }, { type: "TextBlock", question_id: "q_counts", props: { role: "heading", text: "You keep 450 a year", dyn: { count_up: { seconds: 1.5 } } } }, next()] },
  { components: [title, text("q_before", "Beside the running line"), text("q_line", "The running line", { look: { body_text: { "motion.loop.effect": "marquee", "motion.loop.duration_ms": 8000 } }, layout: { nudge_x: 12, nudge_y: 6 } }), ask("q_glow", "glow"),
    { ...next(), props: { label: "Continue", dyn: { motion: { turns: "glow", loop: "pulse" } } }, look: { button: { "motion.loop.duration_ms": 5000, "motion.loop.repeat": "until_touch" } } }] },
  { components: [title, { type: "Stack", question_id: "q_group", props: {}, look: { group_box: { "motion.in.type": "fade_up", "motion.in.duration_ms": 900 } }, children: [text("q_in_group", "Inside the group")] }, next()] },
  { components: [title, text("q_only", "Seen by nobody", {}), next()].map((c: Obj) => ({ ...c, ...(c.question_id === "q_only" || c.question_id === "q_title" || c.question_id === "q_next" ? { conditional: { when: "glow", op: "eq", value: "nobody" } } : {}) }))
    .concat([{ type: "Stack", question_id: "q_empty", props: {}, look: { group_box: { "motion.in.type": "fade" } }, children: [] }] as never) },
  { components: [title, { type: "Stack", question_id: "q_pinned", props: { dyn: { stick: { to: "bottom", leave_room: true, arrives: "slides" }, motion: { loop: "pulse" } } }, look: { pinned_bar: { "motion.in.type": "grow", "motion.in.duration_ms": 600, "motion.loop.duration_ms": 4000, "motion.loop.repeat": "forever" } },
    children: [text("q_bar", "In the pinned bar")] }, next("End")] },
], { engine: "dyn", looks: { headline: { "motion.count.duration_ms": 9000 }, body_text: { "text.size": 18 }, page: { "motion.in.duration_ms": 700, "motion.in.type": "fade" } } });
/** One screen whose only movement is a part's look. */
export const onlyMove = () => screens("only.example", [{ components: [title, text("q_one", "The only thing that moves", { look: { body_text: { "motion.in.type": "fade_down" } } }), next()] }], { engine: "dyn", looks: {} });
/** Newer only by its saved theme: nothing in the funnel itself asks for the newer engine. */
export const byTheme = () => screens("theme.example", [{ components: [title, { type: "Stack", question_id: "q_group", props: {}, look: { group_box: { "motion.in.type": "fade_up" } }, children: [text("q_in", "Inside")] }, next()] }], {}, { card_look: { label: "pill" } });
