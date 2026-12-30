import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const sectionId = "lgs_01M99FH6F3GTB9N63FR1SG0CF9";
const entry = "part-iconlist";
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
// Walk 41 coaching_upsell, section 101. This exact exported node is the fixture for stand-alone checkouts.
const saved = { type: "TextBlock", question_id: "q_mxdxu2em_ciei", props: {
  role: "body", text: "Daily Burn Score analysis", dyn: { icon_list: {} },
} };
function readSnapshotPart(): LeadgenComponentNode {
  if (!existsSync(snapshot)) return structuredClone(saved) as LeadgenComponentNode;
  const rows = JSON.parse(readFileSync(snapshot, "utf8")) as { public_id: string; content_json: string }[];
  const section = rows.find(row => row.public_id === sectionId)!;
  const node = (JSON.parse(section.content_json).components as LeadgenComponentNode[]).find(n => n.question_id === saved.question_id)!;
  expect(node).toEqual(saved);
  return node;
}
const snapshotPart = readSnapshotPart();
function storedPart(): LeadgenComponentNode { return structuredClone(snapshotPart); }
type Fields = Record<string, unknown>;
function part(dyn: Fields = {}) {
  const node = storedPart();
  return { ...node, props: { ...node.props, dyn: { icon_list: {}, ...dyn } } };
}
const items = [
  { title: "Daily Burn Score analysis", line: "Personalized coaching", icon: { kind: "emoji", emoji: "✨" } },
  { title: "Data-driven guidance", icon: { kind: "picture", media: "2026/12/08/2b3368e7-35c9-4252-93c1-fe80e5c8014b.png" } },
  { title: "Rewards", icon: { kind: "icon", icon: "trophy" } },
];
const html = new Map<number | null, string>();
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  for (const quoteId of [null, 16]) {
    html.set(quoteId, renderInspectorV2({ sectionPublicId: sectionId, quoteId, live: true }, { entries: [entry] }));
  }
  script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

type Inspector = {
  select(record: LeadgenComponentNode): void;
  collect(record: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  collectOwners(): { paths: string[] }[];
  changes(): { path: string }[];
};
function open(node: LeadgenComponentNode, quoteId: number | null) {
  const document = miniDocument("<body>" + html.get(quoteId) + "</body>");
  const api: Inspector = script.runInNewContext({ document, window: { addEventListener() {}, confirm: () => true }, Event });
  const before = JSON.stringify(node);
  api.select(node);
  expect(api.collectOwners()).toEqual([]);
  expect(api.collect(node).changed).toBe(false);
  expect(JSON.stringify(api.collect(node).record)).toBe(before);
  const field = (suffix: string) => document.querySelector('[data-insp-control="' + entry + "/" + suffix + '"]')!;
  return { field, api };
}
function edit(field: MiniNode, option: string | number) {
  if (typeof option === "number") {
    const input = field.querySelector('input[type="number"]')!;
    expect(input.disabled).toBe(false);
    input.value = String(option);
    input.fire("input");
  } else {
    const button = field.querySelectorAll("[data-insp-option]").find(button => button.getAttribute("data-insp-option") === option)!;
    expect(button.disabled, option).toBe(false);
    button.click();
  }
}
function displays(field: MiniNode, value: string | number) {
  if (typeof value === "number") expect(field.querySelector('input[type="number"]')?.value).toBe(String(value));
  else expect(field.querySelector('[data-insp-option][aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe(value);
}
type Setting = { control: string; group: string; key: string; initial: unknown; shown: string | number; edit: string | number; value: unknown; bad: unknown };
const settings: Setting[] = [
  { control: "content/icon-for-every-item", group: "icon_list_style", key: "marker", initial: "dot", shown: "Dot", edit: "Number", value: "number", bad: "unknown" },
  { control: "style/look", group: "icon_list_style", key: "look", initial: "lines", shown: "Rows with lines", edit: "Cards", value: "cards", bad: "unknown" },
  { control: "style/text-size", group: "text_look", key: "size", initial: "large", shown: "Large", edit: "Small", value: "small", bad: "huge" },
  { control: "action/show-at-most", group: "icon_list_style", key: "max", initial: 3, shown: 3, edit: 2, value: 2, bad: 0 },
  { control: "animation/items-appear", group: "icon_list_style", key: "items_appear", initial: "one_by_one", shown: "One by one", edit: "All at once", value: undefined, bad: "all" },
  { control: "animation/gap-between-items", group: "icon_list_style", key: "gap_s", initial: 0.6, shown: 0.6, edit: 1, value: 1, bad: 9 },
  { control: "style/alignment", group: "icon_list_style", key: "align", initial: "center", shown: "Centre", edit: "Left", value: undefined, bad: "right" },
];
it.each(settings)("reads, edits and validates only $control on either entry path", { timeout: 30_000 }, spec => {
  const peers = spec.key === "gap_s" ? { items_appear: "one_by_one" } : spec.key === "items_appear" || spec.key === "align" ? { max: 3 } : {};
  const groups = { icon_list: { items, colour: "accent" }, [spec.group]: { ...peers, [spec.key]: spec.initial } };
  const before = part(groups);
  for (const quoteId of [null, 16]) {
    const ui = open(before, quoteId);
    displays(ui.field(spec.control), spec.shown);
    edit(ui.field(spec.control), spec.edit);
    const group: Fields = { ...groups[spec.group] };
    if (spec.value === undefined) delete group[spec.key];
    else group[spec.key] = spec.value;
    const expected = part({ ...groups, [spec.group]: group });
    const change = ui.api.collect(before);
    expect(change).toMatchObject({ changed: true });
    expect(change.record).toEqual(expected);
    expect(validateSectionContent({ components: [change.record] }).errors).toEqual([]);
    const reloaded = open(change.record, quoteId);
    displays(reloaded.field(spec.control), spec.edit);
  }
  const bad = part({ ...groups, [spec.group]: { ...groups[spec.group], [spec.key]: spec.bad } });
  expect(validateSectionContent({ components: [bad] }).errors.length).toBeGreaterThan(0);
  expect(storedPart().props?.dyn).toEqual({ icon_list: {} });
});

it("edits the stored icon rows without replacing the other rows, media objects, or legacy body text", () => {
  const node = part({ icon_list: { items, colour: "accent" } });
  for (const quoteId of [null, 16]) {
    const ui = open(node, quoteId);
    const fields = ui.field("content/items").querySelectorAll('[aria-label="Title"]');
    expect(fields.map(field => field.value)).toEqual(items.map(row => row.title));
    fields[1]!.value = "My guidance";
    fields[1]!.fire("input");
    const next = items.map((row, i) => i === 1 ? { ...row, title: "My guidance" } : row);
    const changed = ui.api.collect(node);
    expect(changed.record).toEqual(part({ icon_list: { items: next, colour: "accent" } }));
    expect(validateSectionContent({ components: [changed.record] }).errors).toEqual([]);
    expect(open(changed.record, quoteId).field("content/items").querySelectorAll('[aria-label="Title"]')[1]?.value).toBe("My guidance");
  }
  expect(validateSectionContent({ components: [part({ icon_list: { items: [{ title: "", icon: { kind: "bogus" } }] } })] }).errors.length).toBeGreaterThan(0);
});

it("derives editable rows from an old Body text and creates the items key only on an actual edit", () => {
  const old = part();
  const ui = open(old, null);
  const title = ui.field("content/items").querySelector('[aria-label="Title"]')!;
  expect(title.value).toBe(saved.props.text);
  title.value = "Edited benefit";
  title.fire("input");
  expect(ui.api.collect(old).record).toEqual(part({ icon_list: { items: [{ title: "Edited benefit" }] } }));
});

it("draws the edited marker and look, including the rich rows in the script-free canvas", () => {
  const node = part({ icon_list: { items }, icon_list_style: { marker: "number", look: "cards" } });
  const render = () => renderSectionComponents([node], defaultFunnelDesign);
  const visitor = parseHtml(render()).querySelector(".lg-text-list")!;
  expect(visitor.getAttribute("data-p05-marker")).toBe("number");
  expect(visitor.getAttribute("data-p05-list-look")).toBe("cards");
  const canvas = parseHtml(withPlainMediaUrls(render)).querySelector(".lg-text-list")!;
  expect(canvas.querySelectorAll("strong").map(element => element.textContent)).toEqual(items.map(row => row.title));
  expect(canvas.getAttribute("data-p05-marker")).toBe("number");
  const packs = (item: LeadgenComponentNode) => packsFor({ sections: [{ components: [toPublicComponent(item)] }] } as LeadgenPublicConfig).first;
  expect(packs(part())).not.toContain("r6-p05-iconlist");
  expect(packs(node)).toContain("r6-p05-iconlist");
});

it("displays the saved text and selected icon source after a marker override, without changing K6b-21", () => {
  const ui = open(part({ icon_list: { items }, icon_list_style: { marker: "tick" } }), null);
  const fields = ui.field("content/items");
  expect(fields.querySelectorAll('[aria-label="Icon type"]').map(input => input.value)).toEqual(["emoji", "picture", "icon"]);
  const emojis = fields.querySelectorAll('[aria-label="Emoji"]');
  emojis[0]!.value = "🌙";
  emojis[0]!.fire("input");
  expect(ui.api.changes().map(edit => edit.path)).toEqual(["props.dyn.icon_list.items"]);
});

it("draws saved rich rows on the Studio canvas when Items is the only edit to the legacy body", async () => {
  const node = part({ icon_list: { items } });
  const canvas = miniDocument('<html><head></head><body><div id="lg-studio-canvas-render">' +
    withPlainMediaUrls(() => renderSectionComponents([node], defaultFunnelDesign)) + '</div></body></html>');
  const document = miniDocument('<body><iframe id="lg-studio-canvas-frame"></iframe>' + html.get(null) + '</body>');
  Object.assign(document.getElementById("lg-studio-canvas-frame")!, { contentDocument: canvas });
  class Observer { observe() {} disconnect() {} }
  script.runInNewContext({ document, window: { addEventListener() {}, confirm: () => true }, MutationObserver: Observer,
    findRef: (id: string) => id === saved.question_id ? { node } : null, Event });
  await Promise.resolve();
  const rows = canvas.querySelectorAll(".lg-text-li");
  expect(rows.map(row => row.querySelector("strong")?.textContent)).toEqual(items.map(item => item.title));
  expect(rows[0]?.children[0]?.textContent).toBe("✨");
  expect(rows[1]?.querySelector("img")?.getAttribute("src")).toBe("/media/" + items[1]!.icon.media);
  expect(rows[2]?.querySelector("svg path")).toBeTruthy();
});

const rowControls = ["action/show-at-most", "animation/items-appear", "animation/gap-between-items", "style/alignment"];
it("binds the row settings on the real classic list: untouched save is a no-op and each first edit adds only its key", () => {
  for (const control of rowControls) expect(PENDING_CONTROLS[entry + "/" + control]).toBeUndefined();
  const classic = storedPart();
  for (const quoteId of [null, 16]) {
    let ui = open(classic, quoteId);
    displays(ui.field("animation/items-appear"), "All at once");
    displays(ui.field("style/alignment"), "Left");
    expect(ui.field("action/show-at-most").querySelector('input[type="number"]')?.value).toBe("");
    edit(ui.field("action/show-at-most"), 2);
    expect(ui.api.collect(classic).record).toEqual(part({ icon_list_style: { max: 2 } }));
    ui = open(classic, quoteId);
    edit(ui.field("style/alignment"), "Centre");
    expect(ui.api.collect(classic).record).toEqual(part({ icon_list_style: { align: "center" } }));
    ui = open(classic, quoteId);
    edit(ui.field("animation/items-appear"), "One by one");
    const revealed = ui.api.collect(classic).record;
    expect(revealed).toEqual(part({ icon_list_style: { items_appear: "one_by_one" } }));
    const gapUi = open(revealed, quoteId);
    displays(gapUi.field("animation/gap-between-items"), 0.3);
    edit(gapUi.field("animation/gap-between-items"), 0.5);
    const timed = gapUi.api.collect(revealed).record;
    expect(timed).toEqual(part({ icon_list_style: { items_appear: "one_by_one", gap_s: 0.5 } }));
    expect(validateSectionContent({ components: [timed] }).errors).toEqual([]);
    const back = open(timed, quoteId);
    edit(back.field("animation/items-appear"), "All at once");
    const cleared = back.api.collect(timed).record;
    // The engine keeps the emptied group object; it holds no setting and requests no pack.
    expect(Object.keys((cleared.props?.dyn as Fields).icon_list_style as Fields)).toEqual([]);
    expect(packsFor({ sections: [{ components: [toPublicComponent(cleared)] }] } as LeadgenPublicConfig).first).not.toContain("r6-p05-iconlist");
  }
  expect(validateSectionContent({ components: [part({ icon_list_style: { gap_s: 0.5 } })] }).errors.length).toBeGreaterThan(0);
  expect(validateSectionContent({ components: [{ ...storedPart(), props: { role: "body", text: "x", dyn: { icon_list_style: { max: 2 } } } }] }).errors.length).toBeGreaterThan(0);
});

it("draws the cap, centring and reveal on the classic list for visitors and the script-free canvas, loading the pack only when set", () => {
  const node = part({ icon_list_style: { max: 1, align: "center", items_appear: "one_by_one", gap_s: 0.5 } });
  const multi = { ...node, props: { ...node.props, text: "First benefit\nSecond benefit\nThird benefit" } } as LeadgenComponentNode;
  const render = () => renderSectionComponents([multi], defaultFunnelDesign);
  const visitor = parseHtml(render()).querySelector(".lg-text-list")!;
  expect(visitor.getAttribute("data-p05-limit")).toBe("1");
  expect(visitor.getAttribute("data-p05-align")).toBe("center");
  expect(visitor.hasAttribute("data-p05-item-reveal")).toBe(true);
  expect(visitor.getAttribute("style")).toContain("--lg-p05-gap:0.5s");
  expect(visitor.querySelectorAll(".lg-text-li").length).toBe(3);
  const canvas = parseHtml(withPlainMediaUrls(render)).querySelector(".lg-text-list")!;
  expect(canvas.querySelectorAll(".lg-text-li").length).toBe(1);
  expect(canvas.getAttribute("data-p05-align")).toBe("center");
  const packs = (item: LeadgenComponentNode) => packsFor({ sections: [{ components: [toPublicComponent(item)] }] } as LeadgenPublicConfig).first;
  expect(packs(storedPart())).not.toContain("r6-p05-iconlist");
  expect(packs(multi)).toContain("r6-p05-iconlist");
  expect(renderSectionComponents([storedPart()], defaultFunnelDesign)).not.toContain("data-p05-");
});
