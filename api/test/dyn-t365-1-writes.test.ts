// T365. The stage opens Chromium only in s.open(). Here every request goes straight to the real router.
import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { settingsTag } from "../src/admin/leadgen/auction-tags";
import { offerFormTag } from "../src/admin/leadgen/offers-handlers";
import { boardPagesTag } from "../src/admin/leadgen/quotes-handlers";
import { mintPublicId } from "../src/leadgen/ids";
import { API, next, openStage, words, type Obj, type Stage } from "./helpers/t39-stage";

let s: Stage, quote: string, variant: string, frame: string, section: string, shared: string;
const bar = { type: "ProgressBar", question_id: "bar", props: { mode: "percent" } };
const content = (value: string) => [words(value), next()];
beforeEach(async () => {
  s = await openStage({ seedOffers: false });
  shared = await s.section("Welcome", content("First"));
  const own = await s.section("Details", [...content("Here"), bar]);
  const q = await s.funnel("Cover", shared, [own]);
  quote = q.id;
  variant = "/variants/" + q.variant;
  frame = "/funnels/" + q.funnel + "/frame";
  section = "/sections/" + own;
});
afterEach(async () => { await s.close(); s.db.close(); });
const request = (method: string, path: string, body?: Obj, headers: Obj = {}) =>
  s.ask(API + path, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (path: string) => s.send("GET", path);

it.each([["static_headline", "First", "Second"], ["cap_amount", 17, 32]] as const)(
  "T365.1-1 %s refuses an older save, accepts a retry and the next own save", async (key, a, b) => {
    const o = await s.send("POST", "/offers", { offer_name: "Lead", activity: "quote_funnel", vertical: "finance",
      placements: ["p1"], offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false,
      bid_source: "static", static_bid_value: 5, cap_enabled: false });
    const path = "/offers/" + o.public_id, tag = await offerFormTag(s.env.DB, o.public_id);
    const save = (value: unknown, revision: string) => request("PATCH", path, { [key]: value }, { "If-Match": revision });
    const first = await save(a, tag);
    expect(first.status).toBe(200);
    const saved = await first.json() as Obj;
    expect((await save(b, tag)).status).toBe(412);
    expect((await get(path))[key]).toBe(a);
    expect((await save(a, tag)).status).toBe(200);
    expect((await save(b, saved.etag)).status).toBe(200);
    expect((await get(path))[key]).toBe(b);
  });

it.each([
  ["Archive", "active", "archived", { status: "paused" }],
  ["Archive instead", "active", "archived", { auction_name: "Renamed" }],
  ["Reactivate", "archived", "active", { auction_name: "Renamed" }],
] as const)("T365.2-2 %s checks the auction as displayed, including its name", async (_, status, next, change) => {
  const a = await s.send("POST", "/auctions", { auction_name: "Home", quote_id: s.rowId("leadgen_quotes", quote), status });
  const path = "/auctions/" + a.public_id, tag = async () => settingsTag((await get("/auctions?status=all")).items[0]);
  const press = (token: string) => request("PATCH", path, { status: next }, { "If-Match": token });
  const shown = await tag();
  await s.send("PATCH", path, change);
  const before = await get(path);
  expect((await press(shown)).status).toBe(412);
  expect(await get(path)).toEqual(before);
  const fresh = await tag();
  expect((await press(fresh)).status).toBe(200);
  expect((await press(fresh)).status).toBe(200);
  expect((await get(path)).status).toBe(next);
});

it.each(["before Duplicate", "inside Duplicate"])("T365.2-3 refuses a rule changed %s, one copy on retry", async when => {
  const path = variant + "/rules";
  const rule = await s.send("POST", path, { rule_name: "Winter", rule_type: "eligibility", status: "active",
    priority: 1, match_mode: "all", conditions_json: { groups: [] } });
  const rows = async () => (await get(path)).items as Obj[], old = (await rows())[0]!;
  const copy = (etag: string) => request("POST", path + "/" + rule.public_id + "/duplicate", {}, { "If-Match": etag, "Idempotency-Key": key });
  const key = mintPublicId("funnel_rule");
  const rename = () => s.db.prepare("UPDATE leadgen_funnel_rules SET rule_name = 'Spring' WHERE public_id = ?").run(rule.public_id);
  if (when === "before Duplicate") rename();
  else s.hook.gate = ({sql}) => { if (/INSERT INTO leadgen_funnel_rules/i.test(sql)) { s.hook.gate = null; rename(); } };
  const version = () => s.db.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id = ?").get(variant.split("/")[2]);
  const before = version();
  expect((await copy(old.etag)).status).toBe(412);
  expect(version()).toEqual(before);
  expect(await rows()).toHaveLength(1);
  const fresh = (await rows())[0]!;
  expect((await copy(fresh.etag)).status).toBe(201);
  const once = version();
  expect((await copy(fresh.etag)).status).toBe(200);
  expect(version()).toEqual(once);
  expect((await rows()).map(r => r.rule_name).sort()).toEqual(["Spring", "Spring (copy)"]);
});

it.each([false, true])("T365.3-4 missing proof, existing variables %s", async existing => {
  const path = "/dyn/l1/variables?quote_id=" + quote, header = "X-L1-Revision";
  const data = (label: string) => ({ v: 1, timers: [], samples: {}, calcs: [{ id: "c1", label, tree: { op: "add", args: [{ num: 1 }, { num: 2 }] } }] });
  if (existing) await s.send("PUT", path, data("First"), { [header]: (await request("GET", path)).headers.get(header) });
  const before = (await get(path)).settings;
  expect((await request("PUT", path, data("Second"))).status).toBe(409);
  expect((await get(path)).settings).toEqual(before);
});

it.each(["remove", "ab", "ruled"])("T365.3-5 an older shared slot %s leaves the new choice intact", async kind => {
  const path = "/quotes/" + quote + "/shared-page";
  const page = async () => (await get(path)).shared_page;
  const shown = await page(), other = await s.section("Extra", content("Extra"));
  const tag = boardPagesTag([[shown.page_id, shown.name, shown.slots.map((slot: Obj) => [slot.slot_id, slot.slot_revision])]]);
  const slots = kind === "remove" ? [] : kind === "ab" ? [{ kind, allocations: [shared, other].map(section_id => ({ section_id, bp: 5000 })) }]
    : [{ kind, cases: [{ section_id: other, conditions: { groups: [{ field: "state", op: "eq", value: "NY" }] } }], default_section_id: shared }];
  await s.send("PUT", path, { slots: [{ kind: "fixed", section_id: other }] });
  const before = await page();
  expect((await request("PUT", path, { slots }, { "If-Match": tag })).status).toBe(412);
  expect(await page()).toEqual(before);
});

it.each(["section", "frame", "race", "refusal", "missing", "success"])("T365.4-6 one guarded move, %s", async how => {
  const current = { progress: { style: "bar" }, header: { enabled: true } };
  await s.send("PUT", frame, { frame_config_json: current });
  const tag = (await request("GET", section)).headers.get("etag");
  const move = { funnel_id: frame.split("/")[2], frame_version: (await get(frame)).frame_version,
    frame_config_json: { ...current, progress: { style: "percent" } } };
  const press = () => request("PATCH", section, { content_json: { components: content("Here") }, move_to_frame: move },
    how === "missing" ? {} : { "If-Match": tag });
  if (how === "section") await s.send("PATCH", section, { content_json: { components: [...content("There"), bar] } });
  if (how === "frame") await s.send("PUT", frame, { frame_config_json: { ...current, progress: { style: "dots" } } });
  if (how === "race") s.hook.gate = ({sql}) => {
    if (!/UPDATE leadgen_sections/i.test(sql)) return;
    s.hook.gate = null;
    s.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ progress: { style: "dots" } }), move.funnel_id);
  };
  if (how === "refusal") move.frame_config_json.progress.style = "invalid";
  const read = async () => [(await get(section)).content_json, (await get(frame)).frame_config];
  const before = await read();
  const response = await press();
  if (how === "success") {
    expect(response.status).toBe(200);
    expect(await read()).toMatchObject([{ components: content("Here") }, move.frame_config_json]);
    await press();
    expect(await read()).toMatchObject([{ components: content("Here") }, move.frame_config_json]);
  } else {
    expect(response.status).toBe(how === "refusal" ? 400 : 412);
    if (how === "race") {
      // A frame GET also projects looks. Check the exact competing write in storage.
      expect((await read())[0]).toEqual(before[0]);
      const raw = s.db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE public_id = ?").get(move.funnel_id);
      expect(JSON.parse(raw.frame_config_json)).toEqual({ progress: { style: "dots" } });
    } else expect(await read()).toEqual(before);
  }
});

// Exercise the CMS response too. A tagged hand-written request alone would miss
// both the old auction menu and the old pair of independent Move writes.
it("T365.2 and .4 the rendered actions carry the proof that the handlers accept", { timeout: 60000 }, async () => {
  const a = await s.send("POST", "/auctions", { auction_name: "Home", quote_id: s.rowId("leadgen_quotes", quote), status: "active" });
  const tag = await settingsTag((await get("/auctions")).items[0]);
  async function page(path: string) {
    const res = await s.ask("/admin/leadgen" + path, { method: "GET" });
    expect(res.status).toBe(200);
    const html = await res.text();
    for (const [, attrs, js] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!/type=["'](?:application\/json|module|text\/plain)/i.test(attrs!) && js!.trim()) new Script(js!);
    }
    return html;
  }
  const list = await page("/auction");
  const held = (action: string) => list.split('data-auction-' + action + '="' + a.public_id + '"')[1]?.split(">")[0]?.replaceAll("&quot;", '"');
  for (const action of ["archive", "delete"]) expect(held(action)?.includes(tag), action).toBe(true);
  const detail = await page("/auction/" + a.public_id + "/edit");
  expect(detail.includes("window.lgAuctionStatus(ids.auction")).toBe(true);
  expect(detail.includes("'If-Match': rule.etag")).toBe(true);
  const studio = await page(section + "/edit?quote_id=" + quote);
  expect(studio.includes("move_to_frame:")).toBe(true);
  expect(studio.includes("finishMoveToFrame(qid, funnel, wasDirty)")).toBe(false);
});
