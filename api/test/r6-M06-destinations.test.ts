// R6 slice M06 — after-answer destinations: "Then go to", "Next screen per answer", "Wait before moving on",
// "Pop-up to open", "Only after these answers" (35 catalogue rows on 18 question entries). Every row edits the one
// stored group props.dyn.after_answer (K5a-11 go_to, K5a-12 then, today's delay_ms / popup / popup_for) through the
// r6-m06 picker widget bound by spec/std/M06.ts. Parts are REAL stored shapes copied verbatim from production
// (prod-snapshot-3 leadgen_sections.content_json, section public id beside each); screens and pop-ups are the real
// Walk / Walk-fit funnel rows of the same snapshot. Amount and Question group have no stored part in production;
// they use the library's empty part.
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec/index";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = LeadgenComponentNode & { props?: Record<string, any> };
// prod-snapshot-3, leadgen_sections.content_json (section public id → the stored part, verbatim).
const STORED: Record<string, { section: string; name: string; node: Node }> = {
  "IconCardAnswerGrid@72": { section: "lgs_01M99DKY7H6JMJFNN00N5V23YD", name: "Walk 28 commitment_check",
    node: {"internal_field": "commitment", "required": true, "choices": [{"label": "Yes, I can do that!", "value": "absolutely", "analytics_id": "absolutely", "icon": "💪"}, {"label": "I think so", "value": "think_so", "analytics_id": "think_so", "icon": "🙌"}, {"label": "I'm not sure yet", "value": "not_sure", "analytics_id": "not_sure", "icon": "🤔"}], "answer_type": "enum", "type": "IconCardAnswerGrid", "question_id": "q_mxdwnq4j_fge6", "props": {"label": "Commitment", "dyn": {"after_answer": {"then": "message_move", "delay_ms": 1200, "messages": {"absolutely": {"text": "That energy is exactly what gets results. Let's go!"}, "think_so": {"text": "That's more than enough. Most women start exactly where you are."}, "not_sure": {"text": "That's completely okay — our plan starts with just 10 minutes. You'll build up naturally."}}}, "choice_look": {"label": "hidden"}}}, "design_overrides": {"columns": 1}} },
  "IconCardAnswerGrid@74": { section: "lgs_01M99DNSEEDA13P9X3YTBNG9EN", name: "Walk 05 activity",
    node: {"internal_field": "activityLevel", "required": true, "choices": [{"label": "Mostly sitting", "value": "sedentary", "analytics_id": "sedentary", "icon": "💻"}, {"label": "Lightly active", "value": "light", "analytics_id": "light", "icon": "🚶‍♀️"}, {"label": "Very active", "value": "active", "analytics_id": "active", "icon": "👟"}], "answer_type": "enum", "type": "IconCardAnswerGrid", "question_id": "q_mxdwp23i_16b3", "props": {"label": "Activity level", "dyn": {"after_answer": {"then": "move_after", "delay_ms": 700}, "answer_media": {"place": "left", "size": "m"}, "choice_look": {"label": "hidden"}}}, "design_overrides": {"columns": 1}} },
  "ImageCardAnswerGrid@85": { section: "lgs_01M99E5Y84CB1G8T114X6MBKRE", name: "Walk 04 age",
    node: {"internal_field": "ageGroup", "required": true, "choices": [{"label": "30–39", "value": "30-39", "analytics_id": "30-39", "imageMediaId": "2026/12/07/d0280c04-e833-439b-bc40-a1a87fa76cc8.png", "image_alt": "Age 30–39"}, {"label": "40–49", "value": "40-49", "analytics_id": "40-49", "imageMediaId": "2026/12/07/e3e87794-f205-40a1-a74e-ab4cc6f2eac8.png", "image_alt": "Age 40–49"}, {"label": "50–59", "value": "50-59", "analytics_id": "50-59", "imageMediaId": "2026/12/07/c496f3b9-72ac-4b00-a57a-a2917df2347a.png", "image_alt": "Age 50–59"}, {"label": "60+", "value": "60+", "analytics_id": "60+", "imageMediaId": "2026/12/07/c496f3b9-72ac-4b00-a57a-a2917df2347a.png", "image_alt": "Age 60+"}], "answer_type": "enum", "type": "ImageCardAnswerGrid", "question_id": "q_mxdwzz9f_khjl", "props": {"label": "Age group", "dyn": {"after_answer": {"then": "message_move", "delay_ms": 1700, "messages": {"30-39": {"text": "Prime time to build habits."}, "40-49": {"text": "Your metabolism responds fast."}, "50-59": {"text": "Walking is perfect for your phase."}, "60+": {"text": "Movement is the best medicine."}}}, "choice_look": {"label": "hidden", "phone_cols": 2}}}, "design_overrides": {"columns": 2}} },
  "MultiChoiceCardGroup@91": { section: "lgs_01M99F1BAJV6G0JVQTJ3KRFER3", name: "Walk 07 stress_symptoms",
    node: {"internal_field": "stressSymptoms", "choices": [{"label": "Stubborn belly fat", "value": "belly_fat", "analytics_id": "belly_fat"}, {"label": "Night cravings", "value": "night_cravings", "analytics_id": "night_cravings"}, {"label": "Chronic stress", "value": "chronic_stress", "analytics_id": "chronic_stress"}, {"label": "Constant fatigue", "value": "fatigue", "analytics_id": "fatigue"}, {"label": "Mood swings", "value": "mood_swings", "analytics_id": "mood_swings"}], "answer_type": "array", "type": "MultiChoiceCardGroup", "question_id": "q_mxdxjicx_k7om", "props": {"label": "Stress symptoms", "dyn": {"answer_media": {"place": "left", "size": "m", "items": {"belly_fat": {"kind": "emoji", "emoji": "🫃"}, "night_cravings": {"kind": "emoji", "emoji": "🌙"}, "chronic_stress": {"kind": "emoji", "emoji": "😤"}, "fatigue": {"kind": "emoji", "emoji": "😴"}, "mood_swings": {"kind": "emoji", "emoji": "🎢"}}}, "choice_look": {"label": "hidden"}}, "min": 1}, "required": true, "design_overrides": {"columns": 1}} },
  "TwoButtonYesNo@4": { section: "lgs_01KXXCGACYP8HEA01SYXHYGHXS", name: "Insured?",
    node: {"internal_field": "field_muv6sanm_1nmn", "answer_type": "boolean", "type": "TwoButtonYesNo", "question_id": "q_muv6sanm_1nmn", "required": true, "props": {"selected_marker": "wash"}} },
  "TwoButtonYesNo@100": { section: "lgs_01M99FCSMBYCFZ6J00FWK91R1Z", name: "Walk 40 create_account",
    node: {"internal_field": "termsAccepted", "answer_type": "boolean", "type": "TwoButtonYesNo", "question_id": "q_mxdxro6j_3l0k", "props": {"label": "Terms agreement", "yesLabel": "I understand and agree to the Terms & conditions and Privacy Policy", "defaultValue": true, "dyn": {"tick_box": {"must_tick": true}}}} },
  "DropdownQuestion@15": { section: "lgs_01KY26PMWQE8QAGMG717VMNKKQ", name: "How will you use the funds?",
    node: {"internal_field": "field_msrdb5kx_eb3i", "required": true, "choices": [{"label": "Starting a business", "value": "starting_a_business", "analytics_id": "starting_a_business"}, {"label": "Expanding a business", "value": "expanding_a_business", "analytics_id": "expanding_a_business"}, {"label": "Buying Equipment or inventory", "value": "buying_equipment_or_inventory", "analytics_id": "buying_equipment_or_inventory"}, {"label": "Refinancing debt", "value": "refinancing_debt", "analytics_id": "refinancing_debt"}, {"label": "Hiring employees", "value": "hiring_employees", "analytics_id": "hiring_employees"}, {"label": "Marketing", "value": "marketing", "analytics_id": "marketing"}, {"label": "Working capital", "value": "working_capital", "analytics_id": "working_capital"}, {"label": "Other", "value": "other", "analytics_id": "other"}], "answer_type": "enum", "type": "DropdownQuestion", "question_id": "q_msrdb5kx_eb3i", "props": {"placeholder": "Select One"}} },
  "ImageCardAnswerGrid@55": { section: "lgs_01M86V8H4SPG7WE5E7M3RF18YJ", name: "Car · Make",
    node: {"type": "ImageCardAnswerGrid", "question_id": "q_make", "internal_field": "car_make", "required": true, "design_overrides": {"columns": 3, "size": {"height": "small"}, "border_color": "neutral"}, "props": {"choice_source": "vehicle", "vehicle_asks": "make", "vehicle_featured_makes": [452, 467, 476, 460, 472, 474, 498, 483, 499, 473, 478, 496, 523, 441, 448, 482], "vehicle_other_label": "Other make", "choice_text": {"size": "s"}}} },
  "NumberInputQuestion@71": { section: "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2", name: "Walk 13 height",
    node: {"internal_field": "heightCm", "answer_type": "number", "type": "NumberInputQuestion", "question_id": "q_mxdwn3xs_iijc", "props": {"label": "Height", "min": 100, "max": 250, "dyn": {"units": {"pair": "cm_ftin", "start": "b"}, "number_look": {"look": "big"}, "choice_look": {"label": "hidden"}}}, "required": true} },
  "NumberRangeQuestion@11": { section: "lgs_01KY214MVF634HYGG32H9YG7EZ", name: "Funding needed - Slider",
    node: {"answer_type": "number", "type": "NumberRangeQuestion", "question_id": "q_mrugobc6_4oyj", "internal_field": "field_mrugobc6_4oyj", "props": {"min": 5000, "max": 1000000, "currency": "$", "minLabel": "$5,000", "maxLabel": "$1,000,000", "defaultValue": 500000, "default": 500000}} },
  "DateQuestion@79": { section: "lgs_01M99DSX480MJ2BWV9CBWSZZS2", name: "Walk 17 target_date",
    node: {"internal_field": "targetDate", "required": false, "answer_type": "string", "type": "DateQuestion", "question_id": "q_mxdwryq0_1x0v", "props": {"label": "Target date"}, "conditional": {"when": "targetDateChoice", "op": "eq", "value": "yes"}} },
  "NameFieldsGroup@21": { section: "lgs_01KY2B312JNFBHPHR3KDFPQ6NS", name: "Personal details 2",
    node: {"required": false, "answer_type": "object", "type": "NameFieldsGroup", "question_id": "q_mrun7kvo_e12b", "props": {"firstPlaceholder": "First name", "lastPlaceholder": "Last name", "firstLabel": " ", "lastLabel": " "}} },
  "FreeTextQuestion@21": { section: "lgs_01KY2B312JNFBHPHR3KDFPQ6NS", name: "Personal details 2",
    node: {"internal_field": "field_mvnslr7m_3dzy", "required": true, "answer_type": "string", "type": "FreeTextQuestion", "question_id": "q_mvnslr7m_3dzy", "props": {"placeholder": "Business Name"}} },
  "EmailInputQuestion@21": { section: "lgs_01KY2B312JNFBHPHR3KDFPQ6NS", name: "Personal details 2",
    node: {"internal_field": "field_mrun7kvo_e2ao", "required": false, "answer_type": "string", "type": "EmailInputQuestion", "question_id": "q_mrun7kvo_e2ao", "props": {"placeholder": "Email", "icon": "mail"}} },
  "PhoneInputQuestion@21": { section: "lgs_01KY2B312JNFBHPHR3KDFPQ6NS", name: "Personal details 2",
    node: {"internal_field": "field_mrun7kvo_l2s0", "required": false, "answer_type": "string", "type": "PhoneInputQuestion", "question_id": "q_mrun7kvo_l2s0", "props": {"placeholder": "Phone Number", "icon": "phone"}} },
  "AddressAutocompleteQuestion@10": { section: "lgs_01KXXDG1W0WA949HM5V14E4D00", name: "Zip Code",
    node: {"required": true, "internal_field": "address", "answer_type": "object", "type": "AddressAutocompleteQuestion", "question_id": "q_muv6ls98_gc7e", "props": {"fields": [{"field": "zip", "mode": "manual", "validation": "zip5"}], "icon": "location"}} },
  "ZIPInputQuestion@54": { section: "lgs_01M86V8689SK78Z35AD9K2573W", name: "Car · ZIP",
    node: {"type": "ZIPInputQuestion", "question_id": "q_zip", "internal_field": "address_zip", "required": true, "props": {"placeholder": "ZIP code"}} },
};
const real = (key: string): Node => JSON.parse(JSON.stringify(STORED[key]!.node));

const WALK = "lgq_01M99DB8M0K7Y53H7NS2S9TE17"; // quote 16 "Walk challenge (CMS build)"
const WALK_FIT = "lgq_01M9AX1KXYHGXDQWSVBRFYKE31"; // quote 17 "Walk-fit style (CMS build)"
const S = {
  motivation: "lgs_01M99E1RJ2A2A406MGG7TPTZ4Z", age: "lgs_01M99E5Y84CB1G8T114X6MBKRE", sleep: "lgs_01M99F2NYQEEDXN5E3BS5C4MN2",
  commitment: "lgs_01M99DKY7H6JMJFNN00N5V23YD", results: "lgs_01M99GNP4X41XEF17DWAV4YQ0R",
  p1: "lgs_01M99FK1ZPBHVYB5G1D8M3V4PQ", p2: "lgs_01M99GP6CN327W7BFYB5W7PBW0",
  wfAge: "lgs_01M9AXFRD6FAPK9AQZ8XD05HDT", wfGoal: "lgs_01M9AXTF9JYHQYDZ44C4NH531H", wfP1: "lgs_01M9AXR9R4EM6F1T7H2ZR5D0WQ",
};
const SCREENS: Record<string, { id: string; name: string; headline: string; popup: boolean }[]> = {
  [WALK]: [
    { id: S.motivation, name: "Walk 01 motivation", headline: "", popup: false },
    { id: S.age, name: "Walk 04 age", headline: "", popup: false },
    { id: S.sleep, name: "Walk 08 sleep", headline: "How would you describe your sleep?", popup: false },
    { id: S.commitment, name: "Walk 28 commitment_check", headline: "", popup: false },
    { id: S.results, name: "Walk 29 expected_results", headline: "Your expected transformation", popup: false },
    { id: S.p1, name: "Walk P1 paywall exit offer", headline: "", popup: true },
    { id: S.p2, name: "Walk P2 payment exit offer", headline: "", popup: true },
  ],
  [WALK_FIT]: [
    { id: S.wfAge, name: "WF 01 age", headline: "Military Walking Plan", popup: false },
    { id: S.wfGoal, name: "WF 02 weight_goal", headline: "What is your weight goal?", popup: false },
    { id: S.wfP1, name: "WF P1 checkout_sheet", headline: "Checkout", popup: true },
  ],
};

// ---- the 35 rows -------------------------------------------------------------------------------------------------
type Use = "then-go-to" | "next-screen" | "wait" | "popup" | "popup-for";
const SUFFIX: Record<Use, string> = {
  "then-go-to": "action/then-go-to", "next-screen": "action/next-screen-per-answer",
  wait: "action/wait-before-moving-on", popup: "action/pop-up-to-open", "popup-for": "action/only-after-these-answers",
};
const ENTRY_NODE: Record<string, () => Node> = {
  "part-choice": () => real("IconCardAnswerGrid@72"),
  "part-picture-answers": () => real("ImageCardAnswerGrid@85"),
  "part-multi-select": () => real("MultiChoiceCardGroup@91"),
  "part-yes-no": () => real("TwoButtonYesNo@4"),
  "part-tick-box": () => real("TwoButtonYesNo@100"),
  "part-dropdown": () => real("DropdownQuestion@15"),
  "part-car": () => real("ImageCardAnswerGrid@55"),
  "part-number": () => real("NumberInputQuestion@71"),
  "part-slider": () => real("NumberRangeQuestion@11"),
  "part-date": () => real("DateQuestion@79"),
  "part-email": () => real("EmailInputQuestion@21"),
  "part-phone": () => real("PhoneInputQuestion@21"),
  "part-name": () => real("NameFieldsGroup@21"),
  "part-free-text": () => real("FreeTextQuestion@21"),
  "part-address": () => real("AddressAutocompleteQuestion@10"),
  "part-zip": () => real("ZIPInputQuestion@54"),
  "part-amount": () => ({ type: "CurrencyInputQuestion", question_id: "q_amount", internal_field: "amount", answer_type: "number", props: { label: "How much?" } }) as Node,
  "part-question-group": () => ({
    type: "QuestionGrid", question_id: "q_group", props: {}, children: [],
  }) as unknown as Node,
};
const ROWS: [string, Use][] = [
  ...["part-address", "part-amount", "part-date", "part-email", "part-free-text", "part-multi-select", "part-name",
    "part-number", "part-phone", "part-question-group", "part-slider", "part-tick-box", "part-zip"].map(e => [e, "then-go-to"] as [string, Use]),
  ...["part-car", "part-choice", "part-dropdown", "part-picture-answers", "part-yes-no"].flatMap(e =>
    (["next-screen", "wait"] as Use[]).map(use => [e, use] as [string, Use])),
  ...["part-car", "part-choice", "part-dropdown", "part-multi-select", "part-picture-answers", "part-yes-no"].flatMap(e =>
    (["popup", "popup-for"] as Use[]).map(use => [e, use] as [string, Use])),
];
const id = (entry: string, use: Use) => `${entry}/${SUFFIX[use]}`;

// ---- the real inspector, with the real After an answer editor beside the rows ---------------------------------------
interface Inspector {
  select(node: Node): void;
  collect(node: Node): { changed: boolean; record: Node };
  changes(): { path: string; control: string }[];
  seedNewPart(type: string): Record<string, unknown>;
}
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  // The real After an answer editor runs beside the rows (other dyn groups stay unregistered: their rows draw empty).
  const groups = dynInspectorGroups().filter(group => group.key === "after_answer");
  script = new Script(`${groups.map(group => `(function () { ${group.script} }());`).join("\n")}
${engine.inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
});
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)); };

function api(requests: string[], usage: { quote_public_id: string; quote_name: string }[], makes?: { make_id: number; name: string }[]) {
  return (url: string) => {
    requests.push(url);
    const reply = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    const quote = /dyn\/screens\?quote_id=(.+)$/.exec(url);
    if (quote) {
      const key = decodeURIComponent(quote[1]!);
      const screens = SCREENS[key === "16" ? WALK : key];
      return screens ? reply({ screens }) : Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    }
    if (makes && url.endsWith("/vehicles/live")) return reply({ makes });
    if (/\/sections\/[^/]+\/usage$/.test(url)) return reply({ usage: { variants: usage, rules: [] }, live_funnels: 1 });
    const section = /\/sections\/([^/?]+)$/.exec(url);
    if (section) return reply({ section_name: "Moved screen " + decodeURIComponent(section[1]!).slice(-4) });
    return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
  };
}

async function open(entry: string, node: Node,
  options: { quote?: string | null; usage?: { quote_public_id: string; quote_name: string }[]; offscreen?: boolean; makes?: { make_id: number; name: string }[] } = {}) {
  const quote = options.quote === undefined ? "16" : options.quote;
  const section = "lgs_01M99DKY7H6JMJFNN00N5V23YD";
  const html = engine.renderInspectorV2({ sectionPublicId: section, quoteId: quote === null ? null : Number(quote), live: true },
    { entries: [entry] });
  const document = miniDocument(`<html><body><div id="lg-section-editor" data-section-public-id="${section}">${html}</div></body></html>`);
  const requests: string[] = [];
  const state = { public_id: section, content: { components: [node] }, continue_mode: "button" };
  const studioGroups: Record<string, unknown> = {};
  const context = {
    document, selectedNode: () => node, state, setContinueMode: (mode: string) => { state.continue_mode = mode; },
    fetch: api(requests, options.usage ?? [{ quote_public_id: WALK, quote_name: "Walk challenge (CMS build)" }], options.makes),
    window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: studioGroups, group: (key: string, editor: unknown) => { studioGroups[key] = editor; } } },
    setTimeout, clearTimeout, Promise,
    // The rows read their lists once they are on screen; here every row is on screen at once.
    IntersectionObserver: class {
      constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { this.callback([{ isIntersecting: options.offscreen !== true }]); }
    },
  };
  const inspector: Inspector = script.runInNewContext(context);
  inspector.select(node);
  await settle();
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden, entry).toBe(false);
  const row = (use: Use) => panel.querySelector(`[data-insp-control="${id(entry, use)}"]`)!;
  return { inspector, panel, row, requests };
}
function pick(select: MiniNode, value: string) {
  select.value = value;
  select.fire("change");
}
const optionValues = (select: MiniNode) => select.querySelectorAll("option").map(option => option.getAttribute("value"));
const afterAnswer = (node: Node) => node.props?.dyn?.after_answer;
function withAfter(node: Node, value: unknown): Node {
  const copy = JSON.parse(JSON.stringify(node)) as Node;
  copy.props = { ...copy.props, dyn: { ...copy.props?.dyn, after_answer: value } };
  return copy;
}
// Everything except props.dyn.after_answer keeps its bytes.
function rest(node: Node) {
  const copy = JSON.parse(JSON.stringify(node)) as Node;
  if (copy.props?.dyn) {
    delete copy.props.dyn.after_answer;
    if (!Object.keys(copy.props.dyn).length) delete copy.props.dyn;
  }
  return JSON.stringify(copy);
}
const afterIssues = (node: Node) => validateSectionContent({ components: [node] }).errors
  .filter(error => JSON.stringify(error).includes("after_answer"));
const answerValue = (node: Node) => node.type === "TwoButtonYesNo" ? "true" : String(node.choices![0]!.value);

describe("bindings", () => {
  it("binds all 35 rows to the r6-m06 picker and leaves no reason row", () => {
    expect(ROWS).toHaveLength(35);
    const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
    for (const [entry, use] of ROWS) {
      expect(bindings[id(entry, use)], id(entry, use)).toEqual({
        kind: "widget", widget: "r6-m06", covers: [id(entry, use)], owns: ["props.dyn.after_answer"], config: { use },
      });
      expect(SPEC_FILES.some(file => file.pending.includes(id(entry, use)))).toBe(false);
      expect(PENDING_CONTROLS[id(entry, use)]).toBeUndefined();
    }
  });
});

describe.each(ROWS)("%s %s", (entry, use) => {
  it("an untouched open writes nothing and a new part has no setting", async () => {
    const node = ENTRY_NODE[entry]!();
    const before = JSON.stringify(node);
    const { inspector, row } = await open(entry, node);
    expect(row(use).hasAttribute("hidden")).toBe(false);
    expect(row(use).querySelector("[data-m06-note], select, button, table")).not.toBeNull();
    expect(row(use).querySelector("[data-insp-option-unavailable]")).toBeNull();
    expect(row(use).querySelectorAll("[title]").filter(el => el.getAttribute("title") === "Not available yet")).toEqual([]);
    expect(inspector.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(before);
    expect(inspector.changes()).toEqual([]);
    expect(afterAnswer(inspector.seedNewPart(node.type) as Node)).toBeUndefined();
  });
});

describe("requests", () => {
  it.each(ROWS)("%s %s: opening the part sends no request until the row is on screen", async (entry, use) => {
    const { inspector, requests, row } = await open(entry, ENTRY_NODE[entry]!(), { offscreen: true });
    const mine = () => requests.filter(url => /\/dyn\/screens\?|\/sections\//.test(url));
    expect(mine()).toEqual([]);
    expect(inspector.collect(ENTRY_NODE[entry]!()).changed).toBe(false);
    row(use).querySelector("[data-m06-note]")!.fire("focusin");
    await settle();
    expect(mine().length > 0).toBe(use !== "wait" && use !== "popup-for");
  });
});

const goToRows = ROWS.filter(([, use]) => use === "then-go-to" || use === "next-screen");
describe.each(goToRows)("%s %s (destinations)", (entry, use) => {
  it("lists the funnel's screens, shows the stored destination, and an edit writes only after_answer", async () => {
    const node = ENTRY_NODE[entry]!();
    const key = use === "then-go-to" || entry === "part-car" ? "*" : answerValue(node);
    const select = (r: MiniNode) => use === "then-go-to" ? r.querySelector("[data-m06-pick]")!
      : r.querySelector(`select[data-m06-key="${key}"]`)!;
    const { inspector, row, requests } = await open(entry, node);
    expect(requests).toContain("/api/admin/leadgen/dyn/screens?quote_id=16");
    expect(optionValues(select(row(use)))).toEqual(["", S.motivation, S.age, S.sleep, S.commitment, S.results]);
    expect(select(row(use)).querySelector("option")!.textContent).toBe("Next screen");
    if (use === "next-screen" && entry !== "part-car") {
      const labels = row(use).querySelectorAll("tr").map(tr => tr.querySelector("td"))
        .filter(cell => cell !== null).map(cell => cell!.textContent);
      expect(labels[0]).toBe("Any answer");
      expect(labels.length).toBe(1 + (node.type === "TwoButtonYesNo" ? 2 : node.choices!.length));
    }
    pick(select(row(use)), S.sleep);
    const saved = inspector.collect(node);
    expect(saved.changed).toBe(true);
    expect(rest(saved.record)).toBe(rest(node));
    const kept = afterAnswer(node) ?? {};
    expect(afterAnswer(saved.record)).toMatchObject({ then: "go_to", go_to: { [key]: S.sleep } });
    if (kept.icon) expect(afterAnswer(saved.record).icon).toBe(kept.icon);
    expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.after_answer"]);
    expect(afterIssues(saved.record)).toEqual([]);

    // Reopened, the row shows the stored destination; Next screen removes it again (byte-identical to the original).
    const reopened = await open(entry, saved.record);
    expect(select(reopened.row(use)).value).toBe(S.sleep);
    expect(reopened.inspector.collect(saved.record).changed).toBe(false);
    pick(select(reopened.row(use)), "");
    const back = reopened.inspector.collect(saved.record);
    expect(back.changed).toBe(true);
    // The group is gone; every other byte is the original's (the engine keeps an emptied props.dyn parent).
    expect(afterAnswer(back.record)).toBeUndefined();
    expect(rest(back.record)).toBe(rest(node));
  });

  it("on the Sections list (no funnel) lists the screens of every funnel that uses the section, grouped by funnel", async () => {
    const node = ENTRY_NODE[entry]!();
    const usage = [
      { quote_public_id: WALK, quote_name: "Walk challenge (CMS build)" },
      { quote_public_id: WALK, quote_name: "Walk challenge (CMS build)" },
      { quote_public_id: WALK_FIT, quote_name: "Walk-fit style (CMS build)" },
    ];
    const stored = withAfter(node, { then: "go_to", go_to: { "*": S.wfGoal } });
    const { inspector, row, requests } = await open(entry, stored, { quote: null, usage });
    expect(requests).toEqual(expect.arrayContaining([
      "/api/admin/leadgen/sections/lgs_01M99DKY7H6JMJFNN00N5V23YD/usage",
      `/api/admin/leadgen/dyn/screens?quote_id=${WALK}`, `/api/admin/leadgen/dyn/screens?quote_id=${WALK_FIT}`,
    ]));
    const select = use === "then-go-to" ? row(use).querySelector("[data-m06-pick]")! : row(use).querySelector('select[data-m06-key="*"]')!;
    expect(select.querySelectorAll("optgroup").map(group => group.getAttribute("label")))
      .toEqual(["Walk challenge (CMS build)", "Walk-fit style (CMS build)"]);
    expect(select.value).toBe(S.wfGoal);
    expect(select.querySelector(`option[value="${S.wfGoal}"]`)!.textContent).toBe("WF 02 weight_goal");
    expect(inspector.collect(stored).changed).toBe(false);
    pick(select, S.wfAge);
    expect(afterAnswer(inspector.collect(stored).record)).toMatchObject({ then: "go_to", go_to: { "*": S.wfAge } });
  });

  it("keeps a stored destination of another funnel by its name", async () => {
    const stored = withAfter(ENTRY_NODE[entry]!(), { then: "go_to", go_to: { "*": S.wfGoal } });
    const { inspector, row } = await open(entry, stored);
    const select = use === "then-go-to" ? row(use).querySelector("[data-m06-pick]")! : row(use).querySelector('select[data-m06-key="*"]')!;
    expect(select.value).toBe(S.wfGoal);
    expect(select.querySelector("[data-m06-kept]")!.textContent).toBe("Moved screen 531H (not in this funnel)");
    expect(inspector.collect(stored).changed).toBe(false);
  });
});

const waitRows = ROWS.filter(([, use]) => use === "wait");
describe.each(waitRows)("%s wait", entry => {
  it("shows the stored wait, writes only the delay, and starts a timed move when there was none", async () => {
    const node = ENTRY_NODE[entry]!();
    // Choice: Walk 28 as stored (message_move, 1.2 s). Others: the same shape on their own answers; the car (answers
    // from the car database) uses a plain timed move.
    const timed = entry === "part-choice" ? node : withAfter(node, entry === "part-car" ? { then: "move_after", delay_ms: 1200 }
      : { then: "message_move", delay_ms: 1200, messages: { [answerValue(node)]: { text: "Nice." } } });
    const { inspector, row } = await open(entry, timed);
    const select = row("wait").querySelector("[data-m06-pick]")!;
    expect(select.value).toBe("1200");
    expect(select.disabled).toBe(false);
    pick(select, "2000");
    const saved = inspector.collect(timed);
    expect(saved.record).toEqual(withAfter(timed, { ...afterAnswer(timed), delay_ms: 2000 }));
    expect(afterIssues(saved.record)).toEqual([]);

    // Custom seconds.
    const custom = await open(entry, timed);
    pick(custom.row("wait").querySelector("[data-m06-pick]")!, "custom");
    expect(custom.inspector.collect(timed).changed).toBe(false);
    const seconds = custom.row("wait").querySelector("[data-m06-seconds]")!;
    seconds.value = "4.25";
    seconds.fire("input");
    expect(afterAnswer(custom.inspector.collect(timed).record).delay_ms).toBe(4250);
    seconds.value = "12";
    seconds.fire("input");
    expect(afterAnswer(custom.inspector.collect(timed).record).delay_ms).toBe(4250);

    // No action yet: picking a wait means "go on after a wait".
    const base = JSON.parse(rest(node)) as Node;
    const plain = await open(entry, base);
    pick(plain.row("wait").querySelector("[data-m06-pick]")!, "1000");
    const moved = plain.inspector.collect(base).record;
    expect(afterAnswer(moved)).toEqual({ then: "move_after", delay_ms: 1000 });
    expect(afterIssues(moved)).toEqual([]);

    // While the part opens a pop-up, the wait is not used.
    const popup = await open(entry, withAfter(node, { then: "popup", popup: S.p1 }));
    expect(popup.row("wait").querySelector("[data-m06-pick]")!.disabled).toBe(true);
    expect(popup.row("wait").querySelector("[data-m06-note]")!.textContent).toMatch(/Not used while it opens a pop-up/);
  });
});

const popupRows = ROWS.filter(([, use]) => use === "popup");
describe.each(popupRows)("%s pop-up", entry => {
  it("lists the funnel's pop-ups, opens one after the answer, picks answers, and None removes it", async () => {
    const node = ENTRY_NODE[entry]!();
    const { inspector, row, panel } = await open(entry, node);
    const select = row("popup").querySelector("[data-m06-pick]")!;
    expect(optionValues(select)).toEqual(["", S.p1, S.p2]);
    expect(select.querySelector("option")!.textContent).toBe("None");
    const chipsBefore = row("popup-for").querySelectorAll("[data-m06-answer]");
    expect(chipsBefore.every(chip => chip.hasAttribute("disabled"))).toBe(true);
    pick(select, S.p2);
    // The sibling row follows at once.
    const chips = row("popup-for").querySelectorAll("[data-m06-answer]");
    expect(chips.some(chip => chip.hasAttribute("disabled"))).toBe(false);
    if (chips.length) chips[0]!.click();
    const saved = inspector.collect(node);
    expect(rest(saved.record)).toBe(rest(node));
    const value = chips.length ? chips[0]!.getAttribute("data-m06-answer") : undefined;
    expect(afterAnswer(saved.record)).toEqual(value === undefined ? { then: "popup", popup: S.p2 }
      : { then: "popup", popup: S.p2, popup_for: [value] });
    expect(afterIssues(saved.record)).toEqual([]);
    expect(panel.querySelectorAll("[data-insp-control]").length).toBeGreaterThan(0);

    const reopened = await open(entry, saved.record);
    expect(reopened.row("popup").querySelector("[data-m06-pick]")!.value).toBe(S.p2);
    const pressed = reopened.row("popup-for").querySelectorAll('[aria-pressed="true"]').map(chip => chip.textContent);
    if (value === undefined) expect(pressed).toEqual([entry === "part-car" ? "Any make" : "Any answer"]);
    else expect(pressed).toHaveLength(1);
    expect(reopened.inspector.collect(saved.record).changed).toBe(false);
    pick(reopened.row("popup").querySelector("[data-m06-pick]")!, "");
    const none = reopened.inspector.collect(saved.record).record;
    expect(afterAnswer(none)).toBeUndefined();
    expect(rest(none)).toBe(rest(node));
  });
});

const forRows = ROWS.filter(([, use]) => use === "popup-for");
describe.each(forRows)("%s only after these answers", entry => {
  it("shows the stored answers, toggles one, and writes only popup_for", async () => {
    const node = ENTRY_NODE[entry]!();
    if (entry === "part-car") {
      const { row } = await open(entry, withAfter(node, { then: "popup", popup: S.p1 }));
      expect(row("popup-for").querySelectorAll("button").map(b => [b.textContent, b.getAttribute("aria-pressed")]))
        .toEqual([["Any make", "true"]]);
      return;
    }
    const answers = node.type === "TwoButtonYesNo" ? ["true", "false"] : node.choices!.map(choice => String(choice.value));
    const stored = withAfter(node, { then: "popup", popup: S.p1, popup_for: [answers[1]] });
    const { inspector, row } = await open(entry, stored);
    const chips = row("popup-for").querySelectorAll("[data-m06-answer]");
    expect(chips.map(chip => chip.getAttribute("data-m06-answer"))).toEqual(answers);
    expect(chips.filter(chip => chip.getAttribute("aria-pressed") === "true").map(chip => chip.getAttribute("data-m06-answer")))
      .toEqual([answers[1]]);
    chips[0]!.click();
    const saved = inspector.collect(stored);
    expect(saved.record).toEqual(withAfter(node, { then: "popup", popup: S.p1, popup_for: [answers[0], answers[1]] }));
    expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.after_answer"]);
    expect(afterIssues(saved.record)).toEqual([]);
    chips[0]!.click();
    chips[1]!.click();
    expect(afterAnswer(inspector.collect(stored).record)).toEqual({ then: "popup", popup: S.p1 });
  });
});

describe("a car question lists its answers", () => {
  const makes = [{ make_id: 441, name: "Acura" }, { make_id: 460, name: "Ford" }];
  const asking = (asks: string) => {
    const node = JSON.parse(JSON.stringify(ENTRY_NODE["part-car"]!())) as Node;
    node.props = { ...node.props, vehicle_asks: asks };
    return node;
  };
  it("make: each make can go to its own screen, saved under the make's own number", async () => {
    const node = asking("make"), { inspector, row } = await open("part-car", node, { makes });
    const rows = () => row("next-screen").querySelectorAll("[data-m06-key]");
    expect(rows().map(select => [select.getAttribute("data-m06-key"), select.getAttribute("aria-label")]))
      .toEqual([["*", "Goes to, Any answer"], ["441", "Goes to, Acura"], ["460", "Goes to, Ford"]]);
    pick(rows()[2]!, optionValues(rows()[2]!)[1]!);
    const saved = inspector.collect(node).record;
    expect(Object.keys(afterAnswer(saved).go_to)).toEqual(["460"]);
    expect(afterIssues(saved)).toEqual([]);
    expect(rest(saved)).toBe(rest(node));
  });
  it("make: a pop-up can open for one make only", async () => {
    const node = withAfter(asking("make"), { then: "popup", popup: S.p1 }), { inspector, row } = await open("part-car", node, { makes });
    const chips = row("popup-for").querySelectorAll("[data-m06-answer]");
    expect(chips.map(chip => chip.textContent)).toEqual(["Acura", "Ford"]);
    chips[1]!.click();
    const saved = inspector.collect(node).record;
    expect(afterAnswer(saved)).toEqual({ then: "popup", popup: S.p1, popup_for: ["460"] });
    expect(afterIssues(saved)).toEqual([]);
  });
  it("make: a stored make stays listed when the vehicle list can't be read", async () => {
    const node = withAfter(asking("make"), { then: "popup", popup: S.p1, popup_for: ["460"] }), { inspector, row } = await open("part-car", node);
    expect(row("popup-for").querySelectorAll("[data-m06-answer]").map(chip => [chip.textContent, chip.getAttribute("aria-pressed")]))
      .toEqual([["Saved answer 460", "true"]]);
    expect(inspector.collect(node).changed).toBe(false);
  });
  it("year: every year of the vehicle list, newest first", async () => {
    const { row } = await open("part-car", asking("year"));
    const years = row("next-screen").querySelectorAll("[data-m06-key]").map(select => select.getAttribute("data-m06-key"));
    expect([years[0], years[1], years.at(-1)]).toEqual(["*", String(new Date().getFullYear() + 1), "1981"]);
  });
});

describe("the save validator", () => {
  const group = () => dynOptionGroups().find(item => item.key === "after_answer")!;
  it.each(ROWS)("%s %s: rejects a malformed destination, an unknown answer and a delay out of range", (entry, use) => {
    const node = ENTRY_NODE[entry]!();
    const check = (value: unknown) => group().validate(value, node as never);
    const bad: unknown[] = use === "wait" ? [{ then: "move_after", delay_ms: 50 }, { then: "move_after", delay_ms: 10001 }]
      : use === "popup" ? [{ then: "popup", popup: "not a section id!" }, { then: "popup" }]
      : use === "popup-for" ? [{ then: "popup", popup: S.p1, popup_for: ["no-such-answer"] }]
      : [{ then: "go_to", go_to: { "*": "../../screen" } }, { then: "go_to", go_to: { "no-such-answer": S.sleep } }];
    for (const value of bad) expect(check(value), JSON.stringify(value)).not.toEqual([]);
  });
});
