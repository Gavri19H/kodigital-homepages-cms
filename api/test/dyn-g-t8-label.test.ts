// dynfunnel T8: (a) "Question label: Hide" on every answer part, (b) the board's
// Preview tab honours it and the answer-media place, (d) 3 grid columns on phones.
import { ok } from "node:assert/strict";
import { runInNewContext, Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { L2_LABEL_TYPES } from "../src/public/leadgen/dynamic/l2/shared/answer-label";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

const design = getFunnelDesign("default");
const LOOK = "choice_look";
const HIDE_RULE = ".lg-label:has(+[data-l2-label=hidden],+*>[data-l2-label=hidden],+[data-l2-choice-units]+[data-l2-label=hidden])";

function part(type: string, look?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type, question_id: "q_" + type, question_key: "k_" + type, internal_field: "f_" + type,
    props: { label: "Height", ...(look && { dyn: { [LOOK]: look } }) },
    choices: [{ label: "Yes", value: "yes", analytics_id: "yes", icon: "shield" }, { label: "No", value: "no", analytics_id: "no", icon: "shield" }],
  } as unknown as LeadgenComponentNode;
}

function option() {
  const group = dynOptionGroups().find(def => def.key === LOOK);
  ok(group, "Missing the answer layout option");
  return group;
}

// The pack's own stylesheet, as the visitor page installs it.
function packCss(): string {
  const styles: Array<{ id: string; textContent: string }> = [];
  runInNewContext(LG_DYN_PACKS["l2-choice"]!.js, {
    window: { __LG_DYN__: { register: vi.fn() } },
    document: { createElement: () => ({}), head: { append: (style: typeof styles[number]) => styles.push(style) } },
  });
  return styles[0]!.textContent;
}

// Which arm of the hide rule the label meets in this markup (null = none).
function hideArm(label: MiniNode): string | null {
  const siblings = label.parentNode!.childNodes.filter(n => n.nodeType === 1);
  const next = siblings[siblings.indexOf(label) + 1];
  if (!next) return null;
  if (next.getAttribute("data-l2-label") === "hidden") return "+[data-l2-label=hidden]";
  if (next.childNodes.some(n => n.nodeType === 1 && n.getAttribute("data-l2-label") === "hidden")) return "+*>[data-l2-label=hidden]";
  return null;
}

describe("(a) every answer part can hide its question label", () => {
  it("covers the number, dropdown, short text, date and every other labelled answer part", () => {
    expect(L2_LABEL_TYPES).toEqual(expect.arrayContaining([
      "NumberInputQuestion", "DropdownQuestion", "FreeTextQuestion", "DateQuestion", "CurrencyInputQuestion",
      "EmailInputQuestion", "PhoneInputQuestion", "ZIPInputQuestion", "NumberRangeQuestion", "SearchableDropdownQuestion",
      "AddressAutocompleteQuestion", "TwoButtonYesNo", "ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup",
    ]));
    expect([...option().forTypes].sort()).toEqual([...L2_LABEL_TYPES].sort());
  });

  it.each([...L2_LABEL_TYPES])("%s: saves the same value, marks its own control and the hide rule reaches its real label", type => {
    expect(option().validate({ label: "hidden" }, part(type) as never)).toEqual([]);
    const html = renderSectionComponents([part(type, { label: "hidden" })], design);
    const root = parseHtml(html).querySelector(`[data-question-id="q_${type}"]`)!;
    expect(root.getAttribute("data-l2-label")).toBe("hidden");
    const label = parseHtml(html).querySelector(".lg-label")!;
    expect(label.textContent).toBe("Height");
    const arm = hideArm(label);
    expect(arm, `${type}: label is followed by its marked control`).not.toBeNull();
    expect(HIDE_RULE).toContain(arm!);
    expect(projectSectionComponents([part(type, { label: "hidden" })])[0]!.dyn).toEqual({ [LOOK]: { label: "hidden" } });
    // Off by default: the part without the setting renders exactly as before.
    expect(renderSectionComponents([part(type)], design)).not.toContain("data-l2-label");
  });

  it("ships the hide rule (visually hidden, still read aloud) on the page and in the script-free previews", () => {
    const css = packCss();
    expect(css).toContain(`${HIDE_RULE},.lg-label:has(+:is(.lg-answer-group,.lg-card-grid)[data-l2-label=hidden]){position:absolute;width:1px;height:1px;`);
    expect(css).not.toMatch(/display:none/);
    const number = part("NumberInputQuestion", { label: "hidden" });
    expect(answerMediaPreviewCss([{ type: "Stack", children: [number] }])).toContain(HIDE_RULE);
    expect(answerMediaPreviewCss([part("NumberInputQuestion")])).toBe("");
  });

  it("keeps columns on phones and subtitles for answer choices only", () => {
    expect(option().validate({ label: "hidden", phone_cols: 2 }, part("DropdownQuestion") as never)).toMatchObject([{ path: "phone_cols" }]);
    expect(option().validate({ subtitles: true }, part("NumberInputQuestion") as never)).toMatchObject([{ path: "subtitles" }]);
    expect(option().validate({ label: "hidden", phone_cols: 2 }, part("IconCardAnswerGrid") as never)).toEqual([]);
    expect(validateSectionContent({ components: [part("NumberInputQuestion", { label: "hidden" })] }).errors).toEqual([]);
  });

  it("offers the same picked control in the Studio for a number part, without the choice-only settings", () => {
    const group = dynInspectorGroups().find(def => def.key === LOOK);
    ok(group && group.target.kind === "component");
    expect(group.target.forTypes).toContain("NumberInputQuestion");
    const root = miniDocument(`<div id="g">${group.html()}</div>`).getElementById("g")!;
    const register = vi.fn();
    new Script(group.script).runInNewContext({ window: { __LG_STUDIO_DYN__: { group: register } } });
    const impl = register.mock.calls[0]![1] as { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void };
    const node = { type: "NumberInputQuestion", props: { label: "Height" } } as { type: string; props: Record<string, unknown> };
    impl.populate(node, root);
    expect(root.querySelector('[data-l2="look-phone-cols-field"]')!.hidden).toBe(true);
    expect(root.querySelector('[data-l2="look-subtitles-field"]')!.hidden).toBe(true);
    const label = root.querySelector('[data-l2="look-label"]')!;
    expect(label.querySelectorAll("option").map(o => o.getAttribute("value"))).toEqual(["", "hidden"]);
    label.value = "hidden";
    root.querySelector('[data-l2="look-phone-cols"]')!.value = "2";
    impl.collect(node, root);
    expect(node.props.dyn).toEqual({ [LOOK]: { label: "hidden" } });
    const cards = { type: "IconCardAnswerGrid", props: {} };
    impl.populate(cards, root);
    expect(root.querySelector('[data-l2="look-phone-cols-field"]')!.hidden).toBe(false);
  });
});

// --- (b) the board's Preview tab: POST /variants/:id/preview with {} ----------

describe("(b) the board Preview tab", () => {
  let db: SqliteDb;
  beforeEach(() => { db = createDb(); });
  afterEach(() => db.close());

  async function boardPreview(components: unknown[], theme?: unknown) {
    const quote = await call(db, "POST", "/api/admin/leadgen/quotes", { quote_name: "T8", activity: "quote_funnel", verticals: ["life"] });
    expect(quote.status, JSON.stringify(quote.json)).toBe(201);
    const variant = (quote.json as { funnels: Array<{ variants: Array<{ public_id: string }> }> }).funnels[0]!.variants[0]!.public_id;
    if (JSON.stringify(components).includes('"dyn"')) await markNewerEngine(db); // CR-S2-8: parts with their own looks or live numbers (dyn) are newer-engine features; the plain case stays classic (one funnel per test)
    const section = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Body", headline_text: "Your body", activity: "quote_funnel", vertical: "life",
      content_json: JSON.stringify({ components }),
    });
    expect(section.status, JSON.stringify(section.json)).toBe(201);
    const id = (db.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(section.json.public_id) as { id: number }).id;
    const put = await call(db, "PUT", `/api/admin/leadgen/variants/${variant}`, { sections: [{ section_id: id }] });
    expect(put.status, JSON.stringify(put.json)).toBe(200);
    if (theme) db.prepare("UPDATE leadgen_funnels SET theme_json = ?").run(JSON.stringify(theme));
    // The exact body the board's Preview button posts (quotes-tabs/funnel.ts previewFunnel).
    const res = await call(db, "POST", `/api/admin/leadgen/variants/${variant}/preview`, {});
    expect(res.status).toBe(200);
    return (res.json as { preview: { css: string; desktop: string } }).preview;
  }

  it("uses the saved funnel display size for live numbers in the board preview", async () => {
    const theme = { typography: { display_size: "xl" } } as const;
    const size = resolveTokens(design, theme).design.rangeQuestion.valueFontSize;
    expect(size).not.toBe(design.rangeQuestion.valueFontSize);
    const shown = await boardPreview([{
      type: "NumberInputQuestion", question_id: "q_size", question_key: "size", internal_field: "saved_size",
      answer_type: "number", props: { label: "Size", min: 30, max: 300, step: 1, dyn: { live_value: true } },
    }], theme);
    expect(shown.css.match(/data-l2-live-value[^{}]*\{[^}]*?font-size:([^;]+)/)?.[1]).toBe(size);
  });

  it("ships the label and answer-media rules the saved answer cards need", async () => {
    const icons = {
      ...part("IconCardAnswerGrid", { label: "hidden" }),
      props: { label: "Do you walk?", dyn: { [LOOK]: { label: "hidden" }, answer_media: { place: "left", size: "m" } } },
    };
    const shown = await boardPreview([icons]);
    const cards = parseHtml(shown.desktop).querySelector('[data-question-id="q_IconCardAnswerGrid"]')!;
    expect(cards.getAttribute("data-l2-label")).toBe("hidden");
    expect(cards.getAttribute("data-l2-place")).toBe("left");
    expect(shown.css).toContain(".lg-label:has(+:is(.lg-answer-group,.lg-card-grid)[data-l2-label=hidden]){position:absolute;");
    expect(shown.css).toContain(mediaCss());
  });

  it("hides a number part's label too", async () => {
    const shown = await boardPreview([part("NumberInputQuestion", { label: "hidden" })]);
    const input = parseHtml(shown.desktop).querySelector('[data-question-id="q_NumberInputQuestion"]')!;
    expect(input.getAttribute("data-l2-label")).toBe("hidden");
    expect(shown.css).toContain(HIDE_RULE);
  });

  it("is byte-identical for a funnel that uses neither", async () => {
    const shown = await boardPreview([part("NumberInputQuestion")]);
    expect(shown.css).toBe(funnelChromeCss(design));
  });
});

// --- (d) grid columns on phones ----------------------------------------------

describe("(d) a grid can show 3 columns on phones", () => {
  const grid = (columnsMobile: unknown) => ({
    type: "GridContainer", question_id: "g", props: { columnsDesktop: 3, columnsTablet: 3, columnsMobile },
    children: [{ type: "TextBlock", question_id: "t", props: { role: "body", text: "Age" } }],
  }) as unknown as LeadgenComponentNode;

  it("saves 3 and draws 3 columns at the phone width; 4 is refused", () => {
    expect(validateSectionContent({ components: [grid(3)] }).errors).toEqual([]);
    expect(renderComponent(grid(3), design)).toContain("--lg-gc-cols-m:3");
    expect(validateSectionContent({ components: [grid(4)] }).errors.map(e => e.path)).toContain("components[0].props.columnsMobile");
    expect(funnelChromeCss(design)).toMatch(/grid-template-columns:\s*repeat\(var\(--lg-gc-cols-m, 1\), minmax\(0, 1fr\)\)/);
    expect(renderComponent(grid(2), design)).toContain("--lg-gc-cols-m:2");
  });

  it("offers 3 in the Studio's Columns (mobile) picker", async () => {
    __resetDynamicRegistryForTests();
    const db = createDb("0084");
    try {
      const doc = miniDocument(await page(db, "/admin/leadgen/sections/new"));
      const select = doc.getElementById("lg-container-GridContainer-columnsMobile")!;
      expect(select.querySelectorAll("option").map(o => o.getAttribute("value"))).toEqual(["", "1", "2", "3"]);
    } finally {
      db.close();
    }
  });
});
