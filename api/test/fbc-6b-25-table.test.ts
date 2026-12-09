import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const columns = ["", "Now", "Goal"];
const row = (...cells: string[]) => cells.map(text => ({ text }));
const rows = [row("Weight", "82 kg", "72 kg"), row("Steps a day", "3,000", "8,000")];
const table = (props: Record<string, unknown>, id = "comparison") => ({ type: "Table", question_id: id, props });
const conditional = { when: "age", op: "gt", value: 35 };

function render(...nodes: object[]) {
  return renderSectionComponents(parseSectionComponents(JSON.stringify({ components: nodes })), getFunnelDesign());
}

function errors(props: Record<string, unknown>) {
  return validateSectionContent({ components: [table(props)] }).errors;
}

it("selects the Table pack only for sections that contain a Table", () => {
  // contract part-table, L6b-26
  expect(dynComponents().filter(def => def.type === "Table")).toMatchObject([{ lane: "table", packs: ["table", "l1"] }]);
  const plain = toPublicComponent({ type: "TextBlock", question_id: "intro", props: { text: "Comparison" } });
  const part = toPublicComponent(table({ columns, rows }));
  const config = (...sections: object[][]) => ({ sections: sections.map(components => ({ components })) }) as LeadgenPublicConfig;
  expect(usesDynamic(config([plain]))).toBe(false);
  expect(packsFor(config([plain]))).toEqual({ first: [], later: [] });
  expect(usesDynamic(config([part]))).toBe(true);
  expect(packsFor(config([plain], [part])).later).toContain("table");
  expect(packsFor(config([plain], [part])).first).not.toContain("table");
  expect(packsFor(config([part], [plain])).first).toContain("table");
});

it("keeps the HTML and public config of a section without a Table byte-identical", () => {
  const text = { type: "TextBlock" as const, question_id: "goal", props: { text: "Your goal" } };
  const bytes = () => [render(text), JSON.stringify(toPublicComponent(text))];
  const registered = bytes();
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  expect(bytes()).toEqual(registered);
});

it("renders headings and row labels as escaped text and preserves each cell's own span map", () => {
  const text = " {{v:goal}} & <em>kg</em> ";
  const spans = { goal: { var: "answer:goal_weight", format: "whole" } };
  const props = { columns: ["Label", "<em>Now</em>", 'Goal & "target"'], heading_row: true,
    rows: [[{ text: "<b>Weight</b>" }, { text: "" }, { text, spans }]], rows_appear: "one_by_one" };
  const node = { ...table(props), conditional };
  expect(errors(props)).toEqual([]);
  expect(toPublicComponent(node)).toMatchObject({ type: "Table", dyn_id: "comparison", props, conditional });
  const doc = miniDocument(render(node));
  const host = doc.querySelector('[data-lg-dyn="Table"][data-lg-dyn-id="comparison"]')!;
  expect(host.querySelectorAll("thead th[scope=col]").map(cell => cell.textContent)).toEqual(props.columns);
  expect(host.querySelector("tbody th[scope=row]")?.textContent).toBe("<b>Weight</b>");
  // contract part-table, L6b-26
  expect(host.querySelectorAll("tbody td").map(cell => cell.textContent)).toEqual(["", "  & <em>kg</em> "]);
  expect(host.querySelector("script,em,b,[hidden]")).toBeNull();
  expect(host.innerHTML).not.toMatch(/opacity:\s*0|visibility:\s*hidden|display:\s*none/);
});

it("uses neutral rendering defaults without adding them to the public props", () => {
  const node = table({ columns, rows });
  expect(toPublicComponent(node).props).toEqual({ columns, rows });
  expect(toPublicComponent(table({})).props).toEqual({});
  expect(miniDocument(render(table({}))).querySelector("table")).toBeNull();
  const html = render(node);
  expect(html).toBe(render(table({ columns, rows, heading_row: false, look: "card", text_size: "medium", alignment: "left" })));
  const el = miniDocument(html).querySelector("table")!;
  expect(el.classList.contains("lg-dyn-table--card")).toBe(true);
  expect(el.classList.contains("lg-dyn-table--last-bold")).toBe(false);
  expect(el.querySelector("thead")).toBeNull();
  expect(el.querySelectorAll("tbody tr")).toHaveLength(2);
});

it.each(["lines", "striped", "card"])("renders the %s look with theme roles and the selected type and alignment", look => {
  const props = { columns, rows, look, text_size: "small", alignment: "centre", last_column: "bold" };
  expect(errors(props)).toEqual([]);
  const doc = miniDocument(render(table(props)));
  const el = doc.querySelector("table")!;
  for (const modifier of [look, "small", "centre", "last-bold"]) {
    expect(el.classList.contains("lg-dyn-table--" + modifier)).toBe(true);
  }
  const css = doc.querySelector("style")!.textContent;
  expect(css).toMatch(/\.lg-dyn-table--lines[^{]*\{[^}]*border-/);
  expect(css).toMatch(/\.lg-dyn-table--striped[^{}]*nth-child\(even\)[^{]*\{[^}]*--lg-dyn-role-surface_wash/);
  expect(css).toMatch(/\.lg-dyn-table--card\s*\{[^}]*--lg-dyn-role-card_background/);
  expect(css).toMatch(/\.lg-dyn-table--small\s*\{[^}]*font-size/);
  expect(css).toMatch(/\.lg-dyn-table--centre\s*\{[^}]*text-align:\s*center/);
  expect(css).toMatch(/\.lg-dyn-table--last-bold[^{]*:last-child\s*\{[^}]*font-weight:\s*(?:bold|700)/);
  expect(css).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(/i);
});

it("makes each of the 14 theme-role choices both bold and coloured on the final column", () => {
  for (const last_column of FUNNEL_TOKEN_ROLES) {
    const props = { columns, rows, last_column };
    expect(errors(props)).toEqual([]);
    expect(toPublicComponent(table(props)).props).toEqual(props);
    const el = miniDocument(render(table(props))).querySelector("table")!;
    expect(el.classList.contains("lg-dyn-table--last-bold")).toBe(true);
    expect(el.getAttribute("style")).toContain(`var(--lg-dyn-role-${last_column},`);
  }
});

it("accepts the largest rectangle and wraps unbroken words inside five fixed-width columns", () => {
  const word = "🌱".repeat(120);
  const props = { columns: ["Label", "1", "2", "3", "4"], rows: Array.from({ length: 30 }, () => row("", word, word, word, word)) };
  expect(errors(props)).toEqual([]);
  const doc = miniDocument(render(table(props)));
  expect(doc.querySelectorAll("tbody tr")).toHaveLength(30);
  expect(doc.querySelectorAll("tbody td")).toHaveLength(120);
  const css = doc.querySelector("style")!.textContent;
  for (const rule of ["width:100%", "max-width:100%", "min-width:0", "table-layout:fixed", "overflow-wrap:anywhere"]) {
    expect(css.replace(/\s/g, "")).toContain(rule);
  }
});

it.each([
  ["columns", ["only"], "columns"], ["columns", Array(6).fill("Col"), "columns"],
  ["columns", ["", 3, "Goal"], "columns[1]"], ["columns", ["", "x".repeat(121), "Goal"], "columns[1]"],
  ["rows", [], "rows"], ["rows", Array(31).fill(rows[0]), "rows"],
  ["rows", [row("Label", "1")], "rows[0]"], ["rows", [row("Label", "1", "2", "3")], "rows[0]"],
  ["rows", [row("Label", "1", "a".repeat(121))], "rows[0][2].text"],
  ["rows", [[{ text: "Label" }, { text: false }, { text: "" }]], "rows[0][1].text"],
  ["heading_row", 1, "heading_row"], ["look", "grid", "look"], ["alignment", "right", "alignment"],
  ["text_size", "large", "text_size"], ["rows_appear", "slow", "rows_appear"],
  ["last_column", "#abcdef", "last_column"], ["last_column", "bold_in_a_theme_colour", "last_column"],
  ["last_column_colour", "accent", "last_column_colour"],
] as const)("reports the field path for invalid %s (case %#)", (field, value, path) => {
  expect(errors({ columns, rows, [field]: value })).toContainEqual({
    path: "components[0].props." + path, code: expect.any(String), message: expect.stringMatching(/\S/),
  });
});

it("applies the vars validation and projection rules inside the offending cell", () => {
  for (const [spans, path] of [
    [[], "spans"], [{ "Bad key": { var: "answer:x" } }, "spans.Bad key"],
    [{ a: { var: "x" } }, "spans.a.var"], [{ a: { var: "answer:x", format: "x".repeat(33) } }, "spans.a.format"],
    [{ a: { var: "answer:x", fallback: "{{v:oops}}" } }, "spans.a.fallback"],
  ] as const) {
    const props = { columns: ["", "Value"], rows: [[{ text: "Label" }, { text: "{{v:a}}", spans }]] };
    expect(errors(props).map(issue => issue.path)).toContain("components[0].props.rows[0][1]." + path);
    expect(toPublicComponent(table(props)).props?.rows).toEqual([row("Label", "{{v:a}}")]);
  }
});

it("publishes only accepted fields, including an explicit false, without leaking unknown cell or span metadata", () => {
  const props = { columns: ["", "Goal"], heading_row: false, colour: "success", last_column: "purple", rows: [[
    { text: "Weight", note: "private" }, { text: "{{v:kg}}", spans: { kg: { var: "answer:kg", note: "private" } } },
  ]] };
  expect(toPublicComponent(table(props)).props).toEqual({ columns: props.columns, heading_row: false, rows: [[
    { text: "Weight" }, { text: "{{v:kg}}", spans: { kg: { var: "answer:kg" } } },
  ]] });
});

// Boot the actual pack through the engine's client hook dispatcher on its server HTML.
async function screen(reduced: boolean) {
  const parts = [
    { ...table({ columns, rows, rows_appear: "one_by_one" }), conditional },
    table({ columns, rows }, "together"),
    table({ columns, rows, rows_appear: "one_by_one" }, "second"),
  ];
  const doc = miniDocument(`<html><body><section hidden>${render(...parts)}</section></body></html>`);
  const section = doc.querySelector("section")! as MiniNode & { lgShow(shown: boolean): void };
  for (const host of section.querySelectorAll("[data-lg-dyn]")) {
    Object.assign(host, { dataset: { lgDyn: host.getAttribute("data-lg-dyn") } });
  }
  const fades: { row: MiniNode; frames: { opacity: number }[]; timing: { delay: number; duration: number; fill: string }; cancel: () => void }[] = [];
  for (const tr of section.querySelectorAll("tr")) {
    Object.assign(tr, { animate(frames: typeof fades[number]["frames"], timing: typeof fades[number]["timing"]) {
      const animation = { row: tr, frames, timing, cancel: vi.fn() };
      fades.push(animation);
      return animation;
    } });
  }
  const preference = Object.assign(new EventTarget(), { matches: reduced });
  const win: { __LG_DYN__?: { c(name: string, ...args: unknown[]): unknown } } = {};
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string) => name === "--lg-dyn-motion-ms" ? "250ms" : "" }));
  vi.stubGlobal("matchMedia", (query: string) => {
    expect(query).toBe("(prefers-reduced-motion: reduce)");
    return preference;
  });
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/table/client/pack");
  win.__LG_DYN__!.c("boot", { config: { sections: [{ components: parts.map(part => toPublicComponent(part)) }] }, sectionEl: () => section });
  return { section, preference, fades };
}

it("starts each opted-in table's rows on screen entry at the theme interval and cancels them on exit", async () => {
  const { section, fades } = await screen(false);
  expect(section.querySelector('[data-lg-node="comparison"]')).toBeTruthy();
  expect(fades).toHaveLength(0);
  section.lgShow(true);
  expect(fades.map(fade => fade.row.closest("[data-lg-dyn-id]")?.getAttribute("data-lg-dyn-id")))
    .toEqual(["comparison", "comparison", "second", "second"]);
  expect(fades.map(fade => fade.timing.delay)).toEqual([0, 250, 0, 250]);
  for (const { frames, timing } of fades) {
    expect(frames.map(frame => Number(frame.opacity))).toEqual([0, 1]);
    expect(timing).toMatchObject({ duration: 250, fill: "backwards" });
  }
  section.lgShow(false);
  expect(fades.every(fade => vi.mocked(fade.cancel).mock.calls.length === 1)).toBe(true);
  section.lgShow(true);
  expect(fades.slice(4).map(fade => fade.timing.delay)).toEqual([0, 250, 0, 250]);
});

it("keeps all rows readable for reduced motion, including a preference change during the reveal", async () => {
  const { section, preference, fades } = await screen(true);
  section.lgShow(true);
  expect(fades).toHaveLength(0);
  expect(section.querySelectorAll("tbody tr").every(tr => !tr.hidden)).toBe(true);
  preference.matches = false;
  section.lgShow(true);
  expect(fades).toHaveLength(4);
  preference.matches = true;
  preference.dispatchEvent(new Event("change"));
  expect(fades.every(fade => vi.mocked(fade.cancel).mock.calls.length === 1)).toBe(true);
});
