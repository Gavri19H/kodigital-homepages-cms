import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { popupsNeverOpen, popupRulesNeverFire, RULES } from "../src/admin/leadgen/dynamic/check/popups";
import type { CheckContext, CheckFinding, CheckModel, CheckScreen } from "../src/admin/leadgen/dynamic/check/traps";
import { parseJsonColumn } from "../src/admin/leadgen/offers-handlers";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { L1Timer } from "../src/public/leadgen/dynamic/l1/area";
import type { PopupRule, PopupTrigger } from "../src/public/leadgen/dynamic/l7/popups-model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { resolveFrameComposition, type LeadgenFrameSource } from "../src/public/leadgen/serve";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
let db: SqliteDb;
let quote: Id;
let variant: Id;

async function request<T = Id>(method: string, path: string, body?: unknown, expected = 200): Promise<T> {
  const { status, json } = await call(db, method, "/api/admin/leadgen" + path, body);
  expect(status, method + " " + path + " " + JSON.stringify(json).slice(0, 1500)).toBe(expected);
  return json as T;
}

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  db = createDb();
  const created = await request<Id & { funnels: Funnel[] }>("POST", "/quotes", {
    quote_name: "Pop-up rules", activity: "quote_funnel", verticals: ["life"],
  }, 201);
  quote = created;
  variant = created.funnels[0]!.variants[0]!;
  await markNewerEngine(db, created.funnels[0]!.public_id); // CR-S2-8: pop-up rules and timers are newer-engine features
});
afterEach(() => db.close());

const copy = { type: "TextBlock", question_id: "copy", props: { text: "Details" } };
const question = { type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" };
const stack = (...children: unknown[]) => ({ type: "Stack", question_id: "group", children });

function section(name: string, components: unknown[] = [copy], display_mode: "popup" | "screen" = "screen") {
  return request("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
    vertical: "life", status: "active", display_mode, content_json: { components } }, 201);
}
const popup = (name: string, components?: unknown[]) => section(name, components, "popup");
function place(sections: Id[], version = variant) {
  return request("PUT", "/variants/" + version.public_id, {
    sections: sections.map((s, position) => ({ section_id: s.id, position })),
  });
}
function placePages(pages: Id[][]) {
  return request("PUT", "/variants/" + variant.public_id, {
    pages: pages.map(slots => ({ slots: slots.map(s => ({ kind: "fixed", section_id: s.public_id })) })),
  });
}
function rule(id: string, target: Id, trigger: PopupTrigger, where: Id[] = []): PopupRule {
  return { id, popup: target.public_id, trigger, where: where.map(s => s.public_id), once: true };
}
const saveRules = (...rules: PopupRule[]) => request("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules });
const saveTimers = (...timers: L1Timer[]) => request("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id,
  { v: 1, calcs: [], timers, samples: {} });

type ScreenRow = LeadgenFrameSource & Pick<CheckScreen, "section" | "sectionName" | "funnel" | "variant" |
  "pageId" | "position" | "continueMode" | "displayMode"> & {
    content_json: string; continue_timing_json: string | null; dyn_json: string | null; funnel_design_id: string | null;
  };

// Read the active placements, pop-up library and quote areas from SQLite just as L1-13 does.
function storedModel(): CheckModel {
  const owner = db.prepare("SELECT id, public_id, quote_name AS name, status FROM leadgen_quotes WHERE id = ?")
    .get(quote.id) as Id & { name: string; status: string };
  const funnels = db.prepare("SELECT public_id, funnel_name AS name, status, meta_pixel_id FROM leadgen_funnels WHERE quote_id = ? ORDER BY id")
    .all(quote.id) as CheckModel["funnels"];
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
  `).all(quote.id, quote.id) as ScreenRow[];
  const screens: CheckScreen[] = rows.map(row => ({
    page: row.displayMode === "popup" ? "popup" : row.variant === null ? "shared" : "funnel",
    section: row.section, sectionName: row.sectionName, funnel: row.funnel, variant: row.variant,
    position: row.position ?? 0, pageId: row.pageId, continueMode: row.continueMode, displayMode: row.displayMode,
    continuePlacement: resolveFrameComposition(row, getFunnelDesign(row.funnel_design_id))?.frame.section_slot.continue_placement ?? null,
    timing: parseJsonColumn(row.continue_timing_json), dyn: parseJsonColumn(row.dyn_json) as CheckScreen["dyn"],
    nodes: JSON.parse(row.content_json).components,
  }));
  const areas = db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ?").all(quote.id) as { area: string; json: string }[];
  return { quote: { id: owner.id, public_id: owner.public_id, name: owner.name }, live: owner.status === "active",
    funnels, screens, areas: Object.fromEntries(areas.map(row => [row.area, parseJsonColumn(row.json)])) };
}

const context: CheckContext = { get db(): D1Database { throw new Error("The pop-up check accessed D1"); } };
const findings = () => popupRulesNeverFire(storedModel(), context);
function block(target: Id, name: string, id: string, reason: string): CheckFinding {
  return { rule: "popup_never_opens", level: "block", section: target.public_id, tab: "action",
    key: "popup_never_opens." + id, message: `Pop-up “${name}” never opens: ${reason}` };
}

it("reports all four reasons once per target and keeps the original no-trigger row on the same model", async () => {
  const home = await section("Welcome");
  const retired = await section("Previous screen");
  await place([home, retired]);
  const exit = await popup("Exit offer");
  const answer = await popup("Answer details");
  const clock = await popup("Timed offer");
  const archived = await popup("Archived offer");
  const help = await popup("Help");
  await saveTimers({ id: "t10", label: "Offer countdown", start: home.public_id, seconds: 10 });
  await saveRules(
    rule("manual-exit", exit, { kind: "manual" }),
    rule("on-leave", exit, { kind: "leave" }, [retired]),
    rule("on-time", exit, { kind: "timer_end", timer: "timer:t1" }),
    rule("after-coverage", answer, { kind: "after_answer", question: "covered" }),
    rule("after-clock", clock, { kind: "timer_end", timer: "timer:t1" }),
    rule("archived-manual", archived, { kind: "manual" }),
    rule("archived-back", archived, { kind: "back_press" }),
    rule("help-button", help, { kind: "manual" }),
  );
  // Both references pass the real writer before these later CMS edits make them stale.
  await place([home]);
  await request("PATCH", "/sections/" + archived.public_id, { status: "archived" });
  const model = storedModel();
  expect(RULES).toEqual([popupsNeverOpen, popupRulesNeverFire]);
  expect(await popupsNeverOpen(model, context)).toEqual([{ rule: "popup_never_opens", level: "block",
    section: help.public_id, tab: "content", key: "popup_never_opens." + help.public_id,
    message: "Pop-up “Help” never opens: no trigger" }]);
  expect(await popupRulesNeverFire(model, context)).toEqual([
    block(exit, "Exit offer", "on-leave", "its screens are not in any funnel"),
    block(answer, "Answer details", "after-coverage", "it waits for a question no screen asks"),
    block(clock, "Timed offer", "after-clock", "it waits for a timer that does not exist"),
    block(archived, archived.public_id, "archived-manual", "the pop-up section is missing"),
  ]);
});

it("counts a selected screen on the shared page or in any active funnel", async () => {
  const intro = await section("Shared welcome");
  const previous = await section("Earlier page");
  const other = await section("Other page");
  const replacement = await section("New page");
  await request("POST", "/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: intro.id }] }, 201);
  await place([previous]);
  const second = await request<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second funnel" }, 201);
  await markNewerEngine(db, second.public_id); // CR-S2-8: the second funnel is under the same pop-up rules
  await place([other], second.variants[0]!);
  const exit = await popup("Exit offer");
  const welcome = await popup("Welcome details");
  await saveRules(rule("on-pages", exit, { kind: "leave_pointer" }, [previous, other]),
    rule("on-welcome", welcome, { kind: "time_on_screen", seconds: 4 }, [intro]));
  await place([replacement]);
  expect(await findings()).toEqual([]);
  await place([replacement], second.variants[0]!);
  expect(await findings()).toEqual([block(exit, "Exit offer", "on-pages", "its screens are not in any funnel")]);
  await place([previous]);
  expect(await findings()).toEqual([]);
});

it("uses the exact emitted question key, including legacy field names and nested multi-field questions", async () => {
  const form = await section("Questions", [stack({ ...question, question_key: "coverage_choice" },
    { ...question, question_id: "legacy", internal_field: "legacy_field" },
    { type: "NameFieldsGroup", question_id: "names", props: { fields: ["given_name", "family_name"] } })]);
  await place([form]);
  await popup("More details", [{ ...question, question_key: "popup_only" }]);
  const picker = await request<{ questions: { question_key: string }[] }>("GET", "/dyn/l7/settings?quote=" + quote.public_id);
  expect(picker.questions.map(q => q.question_key)).toEqual(expect.arrayContaining(["coverage_choice", "legacy_field", "family_name"]));
  const working = ["coverage_choice", "legacy_field", "family_name"];
  const missing = ["covered", "Coverage_choice", "q_coverage", "popup_only"];
  const rules: PopupRule[] = [];
  const expected: CheckFinding[] = [];
  for (const key of [...working, ...missing]) {
    const target = await popup(key);
    const id = "question-" + rules.length;
    rules.push(rule(id, target, { kind: "after_answer", question: key }));
    if (missing.includes(key)) expected.push(block(target, key, id, "it waits for a question no screen asks"));
  }
  await saveRules(...rules);
  expect(await findings()).toEqual(expected);
});

it("matches any answer or a named answer across the slots of an eligible visitor page", async () => {
  const intro = await section("Information");
  const form = await section("Coverage", [stack(question)]);
  const named = await popup("Coverage help");
  const any = await popup("Answer help");
  const anywhere = await popup("Help anywhere");
  await placePages([[intro, form]]);
  await saveRules(rule("coverage", named, { kind: "after_answer", question: "covered" }, [intro]),
    rule("any", any, { kind: "after_answer", value: false }, [intro]),
    rule("any-screen", anywhere, { kind: "after_answer", value: false }));
  expect(await findings()).toEqual([]);
  await placePages([[intro], [form]]);
  expect(await findings()).toEqual([
    block(named, "Coverage help", "coverage", "it waits for a question no screen asks"),
    block(any, "Answer help", "any", "it waits for a question no screen asks"),
  ]);
});

it("counts the base-field answer emitted when a multi-field question applies a saved default", async () => {
  const intro = await section("Welcome");
  const slider = { type: "NumberRangeQuestion", question_id: "range", internal_field: "amount", answer_type: "object",
    props: { slider_type: "dual_range", min: 0, max: 100, step: 5 } };
  const range = await section("Range", [{ ...slider, props: { ...slider.props, default: 20 } }]);
  const target = await popup("Range details");
  await place([intro, range]);
  await saveRules(rule("after-amount", target, { kind: "after_answer", question: "amount", value: 20 }, [range]));
  const stored = db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(range.id) as { content_json: string };
  expect(projectSectionComponents(parseSectionComponents(stored.content_json))[0]).toMatchObject({
    internal_field: "amount", default_answer: { value: 20, answer_source: "default_applied" },
  });
  expect(await findings()).toEqual([]);
  await request("PATCH", "/sections/" + range.public_id, { content_json: { components: [slider] } });
  expect(await findings()).toEqual([block(target, "Range details", "after-amount", "it waits for a question no screen asks")]);
});

it("resolves timer:<id> against saved Values and clears the row when that exact timer is added", async () => {
  const main = await section("Start");
  const target = await popup("Countdown");
  await place([main]);
  await saveRules(rule("countdown", target, { kind: "timer_end", timer: "timer:t1" }));
  const expected = [block(target, "Countdown", "countdown", "it waits for a timer that does not exist")];
  expect(await findings()).toEqual(expected);
  const other = { id: "t10", label: "t1", start: main.public_id, seconds: 15 };
  await saveTimers(other);
  expect(await findings()).toEqual(expected);
  await saveTimers(other, { ...other, id: "t1", label: "Countdown" });
  expect(await findings()).toEqual([]);
});

it("accepts each viable automatic trigger alongside an impossible rule in either order", async () => {
  const main = await section("Coverage", [question]);
  await place([main]);
  await saveTimers({ id: "t1", label: "Countdown", start: main.public_id, seconds: 10 });
  const triggers: PopupTrigger[] = [
    { kind: "leave" }, { kind: "leave_pointer" }, { kind: "back_press" }, { kind: "time_on_screen", seconds: 2 },
    { kind: "condition", condition: { when: "covered", op: "eq", value: true } },
    { kind: "timer_end", timer: "timer:t1" }, { kind: "after_answer", question: "covered", value: false },
  ];
  const rules: PopupRule[] = [];
  for (const [i, trigger] of triggers.entries()) {
    const target = await popup("Offer " + i);
    const viable = rule("viable-" + i, target, trigger, [main]);
    const broken = rule("broken-" + i, target, { kind: "timer_end", timer: "timer:t2" });
    rules.push(...(i % 2 ? [viable, broken] : [broken, viable]));
  }
  await saveRules(...rules);
  expect(await findings()).toEqual([]);
});

const button = { type: "ContinueButton", question_id: "open" };
const openers: [string, (target: string) => unknown][] = [
  ["Open pop-up", popup => ({ ...button, props: { dyn: { button_action: { do: "popup_open", popup } } } })],
  ["Price list", then_popup => ({ ...button, props: { dyn: { button_action: { do: "price_list", list: "offer", then_popup } } } })],
  ["Linked words", popup => ({ ...copy, props: { text: "Read terms", dyn: { linked_words: { links: [{ words: "terms", popup }] } } } })],
  ["After answer", popup => ({ ...question, props: { dyn: { after_answer: { then: "popup", popup } } } })],
  ["Scratch card", popup => ({ ...stack(copy), props: { dyn: { scratch: { cover: "accent", popup } } } })],
  ["Another stored pop-up reference", popup => ({ ...question, props: { dyn: { after_answer: { then: "move_after", delay_ms: 200, popup } } } })],
];
it.each(openers)("suppresses a broken automatic rule while %s opens its target", async (_name, opener) => {
  const target = await popup("More information");
  const main = await section("Main", [{ type: "CardPanel", question_id: "panel", children: [opener(target.public_id)] }]);
  await place([main]);
  await saveRules(rule("on-clock", target, { kind: "timer_end", timer: "timer:t1" }));
  expect(await findings()).toEqual([]);
  await request("PATCH", "/sections/" + main.public_id, { content_json: { components: [copy] } });
  expect(await findings()).toEqual([block(target, "More information", "on-clock", "it waits for a timer that does not exist")]);
});
