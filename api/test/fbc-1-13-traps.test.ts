import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import type { DatabaseSync as SqliteDb, SQLInputValue } from "node:sqlite";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { parseJsonColumn } from "../src/admin/leadgen/offers-handlers";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { resolveFrameComposition, type LeadgenFrameSource } from "../src/public/leadgen/serve";
import type { L12Screen, L12ScreenCondition } from "../src/public/leadgen/dynamic/l12/area";
import { deadEnds, pagesOf, walkNodes, RULES as trapRules,
  type CheckContext, type CheckModel, type CheckNode, type CheckRule, type CheckScreen } from "../src/admin/leadgen/dynamic/check/traps";
import { readDeleted } from "../src/admin/leadgen/dynamic/check/destinations";
import { backOnlyScreens, hiddenScreens, RULES as screenRules } from "../src/admin/leadgen/dynamic/check/screens";
import { popupOpeners, popupsNeverOpen, RULES as popupRules } from "../src/admin/leadgen/dynamic/check/popups";
import { buildEnv } from "./helpers/admin-test-kit";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

// Local node:sqlite / transactional D1 harness from leadgen-activation-preflight-r2.
// Use the current migrations so the real section and quote-area writers both run.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const migrations = new URL("../migrations/", import.meta.url);
const schema = readdirSync(migrations).filter(file => /^\d{4}_.*\.sql$/.test(file)).sort()
  .map(file => readFileSync(new URL(file, migrations), "utf8"));

function d1FromSqlite(sqlite: SqliteDb): D1Database {
  return {
    prepare(sql: string) {
      let binds: SQLInputValue[] = [];
      return {
        bind(...values: SQLInputValue[]) { binds = values; return this; },
        async first() { return sqlite.prepare(sql).get(...binds) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...binds), success: true, meta: {} }; },
        async run() {
          const { changes, lastInsertRowid } = sqlite.prepare(sql).run(...binds);
          return { success: true, meta: { changes: Number(changes), last_row_id: Number(lastInsertRowid) } };
        },
      };
    },
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
let db: SqliteDb;
let env: Env;
let quote: Id;
let funnel: Funnel;
let variant: Id;

async function request<T = Id>(method: string, path: string, body: unknown, status = 200): Promise<T> {
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, env);
  const data = await response.text();
  expect(response.status, method + " " + path + " " + data.slice(0, 1500)).toBe(status);
  return JSON.parse(data) as T;
}

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  db = new DatabaseSync(":memory:");
  for (const sql of schema) db.exec(sql);
  env = buildEnv(d1FromSqlite(db));
  const created = await request<Id & { funnels: Funnel[] }>("POST", "/quotes", {
    quote_name: "Trap checks", activity: "quote_funnel", verticals: ["life"],
  }, 201);
  quote = created;
  funnel = created.funnels[0]!;
  variant = funnel.variants[0]!;
  await markNewerEngine(db, funnel.public_id); // CR-S2-8: the checked settings (Checkout, timing, after-answer actions, Flow and pop-up rules) are newer-engine features
});
afterEach(() => db.close());

const textNode = { type: "TextBlock", question_id: "copy", props: { text: "Details" } };
const next = { type: "ContinueButton", question_id: "next" };
const answer = { type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" };
const stack = (...children: unknown[]) => ({ type: "Stack", question_id: "group", children });

function section(name: string, nodes: unknown[] = [textNode], settings: Record<string, unknown> = {}) {
  return request("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
    vertical: "life", status: "active", content_json: { components: nodes }, ...settings }, 201);
}
function flat(sections: Id[], version = variant) {
  return request("PUT", "/variants/" + version.public_id, {
    sections: sections.map((s, position) => ({ section_id: s.id, position })),
  });
}
function savePages(pages: Id[][], version = variant) {
  return request("PUT", "/variants/" + version.public_id, {
    pages: pages.map(slots => ({ slots: slots.map(s => ({ kind: "fixed", section_id: s.public_id })) })),
  });
}
function frame(placement: CheckScreen["continuePlacement"]) {
  return request("PUT", "/funnels/" + funnel.public_id + "/frame", {
    frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: placement } },
  });
}
const flow = (screens: L12Screen[]) => request("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, screens });
const popups = (rules: unknown[]) => request("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules });
const manual = (s: Id, id = "offer") => ({ id, popup: s.public_id, trigger: { kind: "manual" }, where: [], once: true });
const show = (s: Id, match: "all" | "any", ...conditions: L12ScreenCondition[]): L12Screen =>
  ({ section: s.public_id, show_when: { match, conditions } });

type ScreenRow = LeadgenFrameSource & Pick<CheckScreen, "section" | "sectionName" | "funnel" | "variant" |
  "pageId" | "position" | "continueMode" | "displayMode"> & {
    content_json: string; continue_timing_json: string | null; dyn_json: string | null; funnel_design_id: string | null;
  };

// Each test database contains one quote and its own pop-up library. Assemble only
// persisted rows, including the frame the visitor would get for the saved variant.
function storedModel(): CheckModel {
  const owner = db.prepare("SELECT id, public_id, quote_name AS name, status FROM leadgen_quotes WHERE id = ?").get(quote.id)!;
  const funnels = db.prepare("SELECT public_id, funnel_name AS name, status, meta_pixel_id FROM leadgen_funnels WHERE quote_id = ? ORDER BY id")
    .all(quote.id) as unknown as CheckModel["funnels"];
  const rows = db.prepare(`
    SELECT s.public_id AS section, s.section_name AS sectionName, s.content_json, s.continue_mode AS continueMode,
      s.display_mode AS displayMode, s.continue_timing_json, s.dyn_json, p.page_id AS pageId, p.position,
      CASE WHEN v.id IS NOT NULL THEN f.public_id END AS funnel, v.public_id AS variant,
      f.frame_config_json, f.theme_json, v.frame_overrides_json, v.funnel_design_id
    FROM leadgen_sections s LEFT JOIN leadgen_funnel_variant_sections p ON p.section_id = s.id
    LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id
    LEFT JOIN leadgen_quotes q ON q.id = p.quote_id
    LEFT JOIN leadgen_funnels f ON f.id = COALESCE(v.funnel_id, q.default_funnel_id)
    WHERE s.status = 'active' AND (p.quote_id = ? OR (f.quote_id = ? AND f.status = 'active' AND v.status = 'active') OR s.display_mode = 'popup')
    ORDER BY s.display_mode IS 'popup', v.id IS NOT NULL, f.id, v.id, p.position, s.id
  `).all(quote.id, quote.id) as unknown as ScreenRow[];
  const screens: CheckScreen[] = rows.map(row => ({
    page: row.displayMode === "popup" ? "popup" : row.variant === null ? "shared" : "funnel",
    section: row.section, sectionName: row.sectionName, funnel: row.funnel, variant: row.variant,
    position: row.position ?? 0, pageId: row.pageId, continueMode: row.continueMode, displayMode: row.displayMode,
    continuePlacement: resolveFrameComposition(row, getFunnelDesign(row.funnel_design_id))?.frame.section_slot.continue_placement ?? null,
    timing: parseJsonColumn(row.continue_timing_json), dyn: parseJsonColumn(row.dyn_json) as CheckScreen["dyn"],
    nodes: JSON.parse(row.content_json).components,
  }));
  const areas = db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ?").all(quote.id);
  return { quote: { id: Number(owner.id), public_id: String(owner.public_id), name: String(owner.name) },
    live: owner.status === "active", funnels, screens,
    areas: Object.fromEntries(areas.map(row => [String(row.area), parseJsonColumn(String(row.json))])) };
}

// A pure rule has no reason to even read the connection from its context.
const context: CheckContext = { get db(): D1Database { throw new Error("A trap check accessed D1"); } };
const check = (rule: CheckRule) => rule(storedModel(), context);

it("keeps the deleted target warning and blocks only when Continue must use it", async () => {
  const main = await section("Details", [next]);
  const kept = await section("Summary", [next]);
  await flat([main, kept]);
  const model = storedModel();
  const question = (question_id: string, target: string) => ({
    type: "FreeTextQuestion", question_id, internal_field: question_id,
    props: { dyn: { after_answer: { then: "go_to", go_to: { "*": target } } } },
  });
  const broken = question("details", "lgs_gone");
  const working = question("summary", kept.public_id);
  const verify = async (parts: CheckNode[], blocked: boolean, areas = model.areas) => {
    const screen = { ...model.screens[0]!, nodes: [answer, ...parts, next] };
    const sample = { ...model, screens: [screen, model.screens[1]!], areas };
    const warnings = await readDeleted(sample, env.DB);
    expect(warnings).toMatchObject([{ rule: "deleted_destination", level: "warning", missingId: "lgs_gone", qid: "details" }]);
    expect(await deadEnds(sample, { db: env.DB, deleted: async () => warnings })).toMatchObject(
      blocked ? [{ rule: "dead_end", level: "block", section: main.public_id }] : []);
  };
  await verify([{ ...broken, conditional: covered }], false);
  await verify([{ ...stack(stack(broken)), conditional: covered }], false);
  await verify([broken], false, { flow: { screens: [show(main, "all", covered)] } });
  await verify([broken], true);
  await verify([{ ...working, conditional: covered }, broken], false);
  await verify([broken, working], true);
  await verify([{ ...broken, type: "QuestionGrid", children: [working] }], false);
  await verify([{ ...working, type: "QuestionGrid", children: [broken] }], true);
});

it("blocks a button-mode screen with no Continue and clears it when the saved frame supplies the slot", async () => {
  const trapped = await section("Details");
  const nested = await section("Next", [stack(next)]);
  const automatic = await section("Choose", [answer], { continue_mode: "auto_advance" });
  const checkout = await section("Checkout", [{ type: "Checkout", question_id: "pay",
    props: { source: { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" } } }]);
  await flat([automatic, nested, trapped, checkout]);
  const [finding] = await check(deadEnds);
  expect(await check(deadEnds)).toEqual([{ rule: "dead_end", level: "block", section: trapped.public_id,
    tab: "timing", key: expect.stringMatching(/^dead_end\./), message: "Screen 3 has no way forward" }]);
  await frame("inside_unit");
  expect(await check(deadEnds)).toEqual([finding]);
  await frame("below_unit");
  expect(storedModel().screens[2]?.continuePlacement).toBe("below_unit");
  expect(await check(deadEnds)).toEqual([]);
});

it("recognizes the rendered AutoAdvanceButton as the sole navigation and detects its removal on the same screen", async () => {
  await frame("inside_unit");
  const s = await section("Next step", [textNode, { type: "AutoAdvanceButton", question_id: "advance" }]);
  await flat([s]);
  const html = () => db.prepare("SELECT content_html FROM leadgen_sections WHERE id = ?").get(s.id)!.content_html;
  expect(html()).toMatch(/<button\b[^>]*lg-auto-advance[^>]* data-lg-continue\b/);
  expect(storedModel().screens[0]).toMatchObject({ continueMode: "button", continuePlacement: "inside_unit" });
  expect(await check(deadEnds)).toEqual([]);
  await request("PATCH", "/sections/" + s.public_id, { content_json: { components: [textNode] } });
  expect(html()).not.toContain("data-lg-continue");
  expect(await check(deadEnds)).toMatchObject([{ section: s.public_id, message: "Screen 1 has no way forward" }]);
});

it("checks one visitor page across its slots and restarts the page number for each version after the shared page", async () => {
  const intro = await section("Welcome", [next]);
  const button = await section("Vehicle", [next]);
  const plain = await section("Another Vehicle?");
  const automatic = await section("Choose", [answer], { continue_mode: "auto_advance" });
  const end = await section("Details");
  await request("POST", "/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: intro.id }] }, 201);
  await savePages([[button, plain, automatic], [end]]);
  const second = await request<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second funnel" }, 201);
  await flat([end], second.variants[0]);
  const model = storedModel();
  expect(pagesOf(model).map(page => page.map(s => s.sectionName))).toEqual([
    ["Welcome"], ["Vehicle", "Another Vehicle?", "Choose"], ["Details"], ["Details"],
  ]);
  const findings = await deadEnds(model, context);
  expect(findings.map(f => [f.section, f.message])).toEqual([
    [end.public_id, "Screen 3 has no way forward"], [end.public_id, "Screen 2 has no way forward"],
  ]);
  expect(new Set(findings.map(f => f.key)).size).toBe(2);
});

it("requires a forward control when a multi-section page cannot auto-advance", async () => {
  const automatic = await section("Choose", [answer], { continue_mode: "auto_advance" });
  const plain = await section("Details");
  await savePages([[automatic, plain]]);
  expect(await check(deadEnds)).toMatchObject([{ section: automatic.public_id, message: "Screen 1 has no way forward" }]);
});

it("counts advancing section timing and after-answer actions, including nested questions", async () => {
  const screens = [];
  for (const timing of [{ mode: "timer", seconds: 1 }, { mode: "slides" }, { mode: "visual" }]) {
    screens.push(await section(timing.mode, [textNode], { continue_timing: timing }));
  }
  const unlock = await section("Unlock", [textNode], { continue_timing: { mode: "visual", after: "unlock" } });
  for (const after_answer of [
    { then: "go_to", go_to: { "*": unlock.public_id } }, { then: "move_after", delay_ms: 200 },
    { then: "message_move", delay_ms: 200, messages: { true: { text: "Thanks" } } },
  ]) {
    screens.push(await section(after_answer.then, [stack({ ...answer, props: { dyn: { after_answer } } })]));
  }
  await flat([...screens, unlock]);
  expect(await check(deadEnds)).toMatchObject([{ section: unlock.public_id, message: "Screen 7 has no way forward" }]);
});

// C-20: "When the slides finish › Turn on Continue" ({ mode: "slides", after: "unlock" }) waits for a tap like the visual
// unlock, so a screen with it and no Continue has no way forward; slides Move on still advances by itself.
it("treats Turn on Continue after the slides as needing a forward control", async () => {
  const moves = await section("Slides move on", [textNode], { continue_timing: { mode: "slides" } });
  const waits = await section("Slides unlock", [textNode], { continue_timing: { mode: "slides", after: "unlock" } });
  const tapped = await section("Slides unlock with Continue", [textNode, next], { continue_timing: { mode: "slides", after: "unlock" } });
  await flat([moves, tapped, waits]);
  expect(await check(deadEnds)).toMatchObject([{ section: waits.public_id, message: "Screen 3 has no way forward" }]);
});

const opened = "dyn:l12:opened_with_back";
const yes = { when: opened, op: "eq", value: "yes" } as const;
const no = { when: opened, op: "eq", value: "no" } as const;
const covered = { when: "covered", op: "eq", value: true } as const;

it("honors Match ALL and Match ANY for Opened with Back, including one-of selections", async () => {
  const from = await section("Coverage", [answer]);
  const all = await section("Results");
  const any = await section("Back summary");
  const forward = await section("Forward");
  const mixed = await section("Mixed");
  const either = await section("Both directions");
  await flat([from, all, any, forward, mixed, either]);
  const onlyYes = { when: opened, op: "in", values: ["yes"] } as const;
  await flow([show(all, "all", covered, yes), show(any, "any", yes, { ...onlyYes, values: ["yes"] }),
    show(forward, "all", no), show(mixed, "any", yes, covered), show(either, "all", { ...onlyYes, values: ["yes", "no"] })]);
  expect(await check(backOnlyScreens)).toEqual([all, any].map((s, i) => ({
    rule: "back_only", level: "block", section: s.public_id, message: `Screen ${i + 2} can only go back`,
    tab: "show when", key: "back_only." + s.public_id,
  })));
  expect(await check(hiddenScreens)).toEqual([]);
});

it("finds contradictory equalities and reversed ranges only where the whole saved rule is impossible", async () => {
  const source = await section("Coverage", [answer]);
  const conflict = await section("Conflict");
  const possible = await section("Possible");
  const equivalent = await section("Equivalent");
  const range = await section("Range");
  const or = await section("Alternative");
  await flat([source, conflict, possible, equivalent, range, or]);
  const other = { ...covered, value: false };
  const reversed = { when: "covered", op: "range", from: 2, to: 1 } as const;
  await flow([show(conflict, "all", covered, other), show(possible, "any", covered, other),
    show(equivalent, "all", covered, { ...covered, value: "true" }), show(range, "any", reversed, reversed),
    show(or, "any", reversed, covered)]);
  expect(await check(hiddenScreens)).toEqual([conflict, range].map((s, i) => ({
    rule: "hidden_screen", level: "block", section: s.public_id, key: "hidden_screen." + s.public_id, tab: "show when",
    message: `Screen ${i === 0 ? 2 : 5} is hidden from every visitor`,
  })));
});

it("rechecks answer order after saves and allows an earlier answer in any active funnel", async () => {
  const source = await section("Coverage", [stack(answer)]);
  const target = await section("Summary");
  await flat([source, target]);
  await flow([show(target, "all", covered)]);
  const second = await request<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second" }, 201);
  await flat([source, target], second.variants[0]);
  await flat([target, source]);
  expect(await check(hiddenScreens)).toEqual([]);
  await flat([target, source], second.variants[0]);
  expect(await check(hiddenScreens)).toMatchObject([{ section: target.public_id, message: "Screen 1 is hidden from every visitor" }]);
  await flat([source, target]);
  await request("PATCH", "/sections/" + target.public_id, { content_json: { components: [stack({ ...answer, question_id: "own" })] } });
  // The rule is the screen's own, so the finding names the screen and no part (Section: Content, Timing, Show when).
  const hidden = await check(hiddenScreens);
  expect(hidden).toMatchObject([{ section: target.public_id, tab: "show when" }]);
  expect(hidden[0]).not.toHaveProperty("qid");
});

it("treats an empty stored one-of list as impossible while preserving a possible alternative", async () => {
  const target = await section("Results");
  const other = await section("Backup");
  await flat([target, other]);
  const picked = { when: opened, op: "in", values: ["no"] } as const;
  await flow([show(target, "all", { ...picked, values: ["no"] }), show(other, "any", { ...picked, values: ["no"] }, no)]);
  // Reproduce a damaged older row after the real writer persisted valid picks.
  db.prepare(`UPDATE leadgen_dyn_quote_settings SET json = json_set(json,
    '$.screens[0].show_when.conditions[0].values', json('[]'), '$.screens[1].show_when.conditions[0].values', json('[]'))
    WHERE quote_id = ? AND area = 'flow'`).run(quote.id);
  expect(await check(hiddenScreens)).toMatchObject([{ section: target.public_id }]);
  expect(await check(backOnlyScreens)).toEqual([]);
});

it("reports an untriggered pop-up once across manual rules and clears it when any automatic rule opens it", async () => {
  const offer = await section("Exit offer", [textNode], { display_mode: "popup" });
  const plain = await section("Unplaced trigger", [textNode], { display_mode: "popup" });
  const main = await section("Main", [{ ...textNode, props: { text: offer.public_id } }, next]);
  await flat([main]);
  await popups([manual(offer), manual(offer, "second")]);
  expect(await check(popupsNeverOpen)).toEqual([offer, plain].map((s, i) => ({
    rule: "popup_never_opens", level: "block", tab: "content", section: s.public_id, key: "popup_never_opens." + s.public_id,
    message: `Pop-up “${i === 0 ? "Exit offer" : "Unplaced trigger"}” never opens: no trigger`,
  })));
  await popups([manual(offer), { ...manual(offer, "leave"), trigger: { kind: "leave" } }]);
  expect(await check(popupsNeverOpen)).toMatchObject([{ section: plain.public_id }]);
  expect(await check(deadEnds)).toEqual([]);
});

type OpenerCase = [string, string, (target: string) => CheckNode];
const openerCases: OpenerCase[] = [
  ["Open pop-up", "button", popup => ({ ...next, props: { dyn: { button_action: { do: "popup_open", popup } } } })],
  ["Price list", "button", then_popup => ({ ...next, props: { dyn: { button_action: { do: "price_list", list: "offer", then_popup } } } })],
  ["Linked words", "link", popup => ({ ...textNode, props: { text: "Read terms", dyn: { linked_words: { links: [{ words: "terms", popup }] } } } })],
  ["After answer", "answer", popup => ({ ...answer, props: { dyn: { after_answer: { then: "popup", popup } } } })],
  ["Scratch card", "scratch", popup => ({ ...stack(textNode), props: { dyn: { scratch: { cover: "accent", popup } } } })],
  ["Other stored popup reference", "other", popup => ({ ...answer, props: { dyn: { after_answer: { then: "move_after", delay_ms: 200, popup } } } })],
];
it.each(openerCases)("accepts %s as the only opener and identifies its part", async (_name, via, makeNode) => {
  const offer = await section("Exit offer", [textNode], { display_mode: "popup" });
  const node = makeNode(offer.public_id);
  const main = await section("Main", [{ type: "CardPanel", question_id: "outer", children: [node] }]);
  await flat([main]);
  await popups([manual(offer)]);
  expect(popupOpeners(storedModel()).get(offer.public_id)).toEqual([{ section: main.public_id, qid: node.question_id, via }]);
  expect(await check(popupsNeverOpen)).toEqual([]);
  await popups([]);
  expect(await check(popupsNeverOpen)).toEqual([]);
});

it("handles missing and unreadable area rows and malformed stored conditions", async () => {
  const main = await section("Main", [next]);
  const offer = await section("Offer", [textNode], { display_mode: "popup" });
  await flat([main]);
  expect(await check(backOnlyScreens)).toEqual([]);
  expect(await check(hiddenScreens)).toEqual([]);
  expect(await check(popupsNeverOpen)).toMatchObject([{ section: offer.public_id }]);
  await flow([show(main, "all", no)]);
  await popups([manual(offer)]);
  db.prepare("UPDATE leadgen_dyn_quote_settings SET json = 'invalid' WHERE quote_id = ?").run(quote.id);
  expect(storedModel().areas).toMatchObject({ flow: null, popups: null });
  for (const rule of [...trapRules, ...screenRules, ...popupRules]) expect(await check(rule)).toEqual([]);
  db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'flow'")
    .run(JSON.stringify({ screens: [null, show(main, "all", no), { section: main.public_id, show_when: { match: "any", conditions: [null] } }] }), quote.id);
  expect(await check(backOnlyScreens)).toEqual([]);
  expect(await check(hiddenScreens)).toEqual([]);
});

it("walks containers and their children through depth six", () => {
  let tree: unknown = textNode;
  for (let n = 6; n >= 1; n--) tree = { ...stack(tree), question_id: String(n) };
  const ids: string[] = [];
  walkNodes([null, tree], node => ids.push(node.question_id!));
  expect(ids).toEqual(["1", "2", "3", "4", "5", "6"]);
});
