import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { previewIconList } from "../src/public/leadgen/dynamic/r6-p05/iconlist";
import { ICON_LIST_SAMPLE_TEXT } from "../src/public/leadgen/dynamic/l3/options";
import { studioDynLibraryGroups } from "../src/admin/leadgen/dynamic/studio-slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as iconlist from "../src/public/leadgen/dynamic/iconlist";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LOOK_SCOPE, partLookSheet } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { shownField, writePartEdits } from "../src/public/leadgen/look/write-through";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const { revealTimes } = await vi.importActual<{ revealTimes(count: number, gap?: number): number[] }>(
  "../src/public/leadgen/dynamic/l3/client/limit",
);
const items = [
  { icon: { kind: "emoji", emoji: "🚶" }, title: "Walk <em>daily</em>", line: "At your pace & in your time" },
  { title: "Community", line: "<b>Meet your group</b>" },
  { icon: { kind: "icon", icon: "trophy" }, title: "Rewards" },
  { icon: { kind: "picture", media: "pictures/moon.webp" }, title: "Sleep", line: "Rest well" },
];

function part(icon_list: Record<string, unknown>, text?: string, vars?: object): LeadgenComponentNode {
  return { type: "TextBlock", question_id: "benefits", props: {
    role: "body", ...(text !== undefined && { text }), dyn: { icon_list, ...(vars && { vars }) },
  } };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l3, iconlist]);
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("registers one searchable Body text tile with the catalogue's four editable rows", () => {
  const tiles = studioDynLibraryGroups(true).flatMap(group => group.tiles);
  const tile = tiles.find(entry => entry.label === "Icon list");
  expect(tile).toBeDefined();
  for (const term of ["benefits", "checklist"]) {
    expect(tiles.filter(entry => entry.dataName.includes(term))).toContain(tile);
  }
  expect(tile).toMatchObject({ lane: "iconlist", defaultType: "TextBlock", defaultProps: {
    role: "body", dyn: { icon_list: { columns_phones: 2, items: [
      { icon: { kind: "emoji", emoji: "🚶" }, title: "Zone 2 walking plans", line: "Daily walks at your fat-burning pace" },
      { icon: { kind: "emoji", emoji: "👥" }, title: "Private community", line: "Walk with people who get it" },
      { icon: { kind: "emoji", emoji: "🌙" }, title: "Sleep tips", line: "Walks proven to improve rest" },
      { icon: { kind: "emoji", emoji: "🏆" }, title: "Rewards", line: "Earn while you walk" },
    ] } },
  } });
  expect(validateSectionContent({ components: [{ type: tile!.defaultType, question_id: "benefits", props: tile!.defaultProps }] }).errors).toEqual([]);
  expect(iconlist.register).toThrow(/duplicate dynamic library tile/i);
});

// Run the real pack dispatcher against the server's list. L1 may load on either side of the list pack.
async function visit(node: LeadgenComponentNode, values?: "first" | "later") {
  const html = renderSectionComponents([node], defaultFunnelDesign);
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  const list = document.querySelector("p.lg-text-list")!;
  const original = list.innerHTML;
  Object.assign(list, { dataset: {} });
  const window = new EventTarget() as EventTarget & { __LG_DYN__: { c(name: string, ...args: unknown[]): unknown } };
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("Element", MiniNode);
  vi.stubGlobal("Node", Object.assign(MiniNode, { TEXT_NODE: 3 }));
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  if (values === "first") await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/iconlist/client/pack");

  const component = toPublicComponent(node);
  const config = { sections: [{ components: [component] }] } as LeadgenPublicConfig;
  const answers: Record<string, unknown> = { name: "Cam & Jo" };
  const runtime = window.__LG_DYN__;
  runtime.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: () => document.querySelector("section") });
  if (values === "later") await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack");
  await Promise.resolve();
  return { document, list, original, component, config, answers, runtime, rows: list.querySelectorAll('[role="listitem"]') };
}

// S0, 24 Dec (REQUESTS 3096): words nobody wrote never go out to a visitor. The items are the list's only source.
it("a new Icon list whose items were changed sends out none of our sample words, with the page script or without", async () => {
  const tile = studioDynLibraryGroups().flatMap(group => group.tiles).find(entry => entry.label === "Icon list")!;
  const node = { type: tile.defaultType, question_id: "benefits", props: structuredClone(tile.defaultProps) } as LeadgenComponentNode;
  const sample = (tile.defaultProps as any).dyn.icon_list.items as { title: string; line: string }[];
  // With the second copy of the titles the tile stores (the older editor keeps its bytes), and without it.
  for (const text of [sample.map(item => item.title).join("\n"), undefined]) {
    const stored = { ...node, props: { ...node.props, ...(text && { text }) } } as LeadgenComponentNode;
    (stored.props as any).dyn.icon_list.items = items;
    const { original, list, rows } = await visit(stored);
    for (const { title, line } of sample) if (title !== "Rewards") for (const word of [title, line]) expect.soft(original).not.toContain(word);
    const served = miniDocument(`<html><body><p>${original}</p></body></html>`).querySelector("p")!;
    expect.soft(served.querySelectorAll("strong").map(title => title.textContent)).toEqual(items.map(item => item.title));
    expect.soft(served.textContent).toBe(items.map((item, i) => (i === 0 ? "🚶" : "") + item.title + (item.line ?? "")).join(""));
    expect.soft(served.querySelector("img")?.getAttribute("src")).toBe("/media/pictures/moon.webp");
    expect.soft(list.innerHTML, "the page script changes nothing in the rows").toBe(original);
    expect.soft(rows).toHaveLength(items.length);
  }
});

it("a list without items draws its text as before, byte for byte", () => {
  const li = (line: string) => `<span class="lg-text-li" role="listitem" style="display:flex;gap:0.5em"><svg aria-hidden="true" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="${defaultFunnelDesign.color.accent}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="flex:none;align-self:center"><path d="M5 12l5 5L20 7"/></svg><span>${line}</span></span>`;
  for (const settings of [{ colour: "accent" }, { colour: "accent", ticks: "tick_one_one" }]) {
    expect(renderSectionComponents([part(settings, "One\nTwo &amp; three")], defaultFunnelDesign)).toContain(`${li("One")}${li("Two &amp;amp; three")}</p>`);
  }
});

// Review by w1-tests-3 (S0 row 3274): whatever a request stored in `items`, the sample text beside them never goes out.
const SAMPLE = ICON_LIST_SAMPLE_TEXT.split("\n"), own = { title: "Own title", line: "Own line" };
const sent = (settings: Record<string, unknown>, text = ICON_LIST_SAMPLE_TEXT) => {
  const node = part(settings, text);
  return renderSectionComponents([node], defaultFunnelDesign) + JSON.stringify(toPublicComponent(node));
};
it.each<[string, Record<string, unknown>, boolean]>([
  ["missing", { columns_phones: 2 }, false], ["an empty list", { items: [] }, false], ["not a list", { items: "x" }, false],
  ["all titles empty", { items: [{ title: "" }, { title: " " }] }, false],
  ["one of two titles empty", { items: [own, { title: "", line: "x" }] }, true], ["one row not an item", { items: [own, null] }, true],
])("items %s: no sample word goes out, a good row does", (_name, settings, drawn) => {
  for (const word of SAMPLE) expect.soft(sent(settings), word).not.toContain(word);
  expect(sent(settings).includes("Own title")).toBe(drawn);
});
it.each(["Save $50", "Save $$ now", "$& and $1"])("the title %s keeps its dollar signs in the editor's preview", title => {
  const node = part({ items: [{ title }] });
  (node.props as { dyn: Record<string, unknown> }).dyn.icon_list_style = { items_appear: "one_by_one" };
  const html = renderSectionComponents([node], defaultFunnelDesign), shown = title.replaceAll("&", "&amp;");
  expect(html).toContain(shown);
  const preview = previewIconList(node as never, html);
  expect(preview).toContain(shown);
  expect(preview.split('class="lg-text-li"'), "one row").toHaveLength(2);
});
it("typed lines without items stay, also with one of our words among them", () => {
  const html = sent({ columns_phones: 2 }, "Rewards\nMy own line");
  expect(html).toContain("Rewards");
  expect(html).toContain("My own line");
});

// S0, 24 Dec (REQUESTS 3147, card 025): one number; without it the row is as before.
it("the space between icon and words is the number set, on a list with items and on one of plain lines", () => {
  const gaps = (settings: Record<string, unknown>, text?: string) =>
    [...renderSectionComponents([part(settings, text)], defaultFunnelDesign).matchAll(/class="lg-text-li"[^>]*;gap:([^"]+)"/g)].map(match => match[1]);
  expect(gaps({ items })).toEqual(items.map(() => "0.5em"));
  expect(gaps({ items, icon_gap_px: 14 })).toEqual(items.map(() => "14px"));
  expect(gaps({ icon_gap_px: 0 }, "One\nTwo")).toEqual(["0px", "0px"]);
  for (const wrong of [-1, 61, 2.5, "14"]) {
    expect(validateSectionContent({ components: [part({ items, icon_gap_px: wrong })] } as never).errors.length, String(wrong)).toBeGreaterThan(0);
    expect(gaps({ items, icon_gap_px: wrong })).toEqual(items.map(() => "0.5em"));
  }
});

it("the space saved in the full editor is stored as the row's look, drawn over the row's own space, and shown again", () => {
  const row = MAP_ROWS.find(entry => entry.control === "part-iconlist/style/space-between-icon-and-words")!;
  const saved = writePartEdits({ components: [part({ items })] }, [{ row, value: 14, nodePath: [0] }]) as { components: LeadgenComponentNode[] };
  const node = saved.components[0] as LeadgenComponentNode & { look?: object };
  expect(node.look).toEqual({ body_text: { "place.gap": 14 } });
  const refused = { components: [part({ items, icon_gap_px: 61 })] };
  expect(writePartEdits(refused, [{ row, value: 61, nodePath: [0] }]), "the box ends at 60: left for the save's own check").toBe(refused);
  expect(partLookSheet(LOOK_SCOPE, [node], defaultFunnelDesign.breakpoints)).toMatch(/span\.lg-text-li[^{]*\{[^}]*gap:14px!important/);
  expect(shownField(row, node as never, node.look)).toMatchObject({ path: "props.dyn.icon_list.icon_gap_px", stored: 14 });
});

it("draws the saved items in order using projected media, the themed fallback tick and literal text", async () => {
  const { list, rows, component, runtime } = await visit(part({ items, colour: "accent", columns_phones: 2 }, "Old body"));
  expect(component.dyn?.icon_list).toMatchObject({ items: [
    items[0], items[1], { icon: { kind: "icon", svg: expect.stringContaining("<svg") } },
    { icon: { kind: "picture", src: "/media/pictures/moon.webp" } },
  ] });
  expect(list.getAttribute("data-l3-icon-columns-phones")).toBe("2");
  expect(rows.map(row => row.querySelector("strong")?.textContent)).toEqual(items.map(item => item.title));
  expect(rows.map(row => row.children[1]!.textContent)).toEqual(items.map(item => item.title + (item.line ?? "")));
  expect(rows.map(row => row.children[0]!.getAttribute("aria-hidden"))).toEqual(items.map(() => "true"));
  expect(rows[0]!.children[0]!.textContent).toBe("🚶");
  expect(rows[1]!.children[0]!.getAttribute("stroke")).toBe(defaultFunnelDesign.color.accent);
  expect(rows[2]!.children[0]!.querySelector("svg path")).toBeTruthy();
  expect(rows[3]!.querySelector("img")?.getAttribute("src")).toBe("/media/pictures/moon.webp");
  expect(list.querySelector("em,b")).toBeNull();
  runtime.c("decorateComponent", component, list);
  expect(list.children[0]).toBe(rows[0]);
});

it("discards surplus Body text rows when the saved table has just one item", async () => {
  const { rows } = await visit(part({ items: [{ title: "Only item" }] }, "Before\nAnother\nLast"));
  expect(rows.map(row => row.textContent)).toEqual(["Only item"]);
  expect(rows[0]!.children[0]!.querySelector("path")?.getAttribute("d")).toBe("M5 12l5 5L20 7");
});

it.each(["first", "later"] as const)("keeps picked answers live in titles and lines when the variable pack loads %s", async order => {
  const row = { title: "Walk with {{v:who}}", line: "For {{v:who}}" };
  const vars = { spans: { who: { var: "answer:name", fallback: "you" } } };
  const { list, answers, runtime } = await visit(part({ items: [row] }, "Old body", vars), order);
  const title = list.querySelector("strong");
  expect(title?.textContent).toBe("Walk with Cam & Jo");
  expect(list.textContent).toBe("Walk with Cam & JoFor Cam & Jo");
  answers.name = "<i>Jo</i>";
  runtime.c("answer", "name", answers.name);
  expect(list.textContent).toBe("Walk with <i>Jo</i>For <i>Jo</i>");
  expect(list.querySelector("i")).toBeNull();
  delete answers.name;
  runtime.c("answer", "name", undefined);
  expect(title!.textContent).toBe("Walk with you");
});

it.each([true, false])("staggers just the icon at the existing reveal offsets (item table %s)", async withTable => {
  const { rows, list, document } = await visit(part(
    { ticks: "tick_one_one", ...(withTable && { items }) }, "One\nTwo\nThree\nFour",
  ));
  expect(list.getAttribute("data-l3-icon-ticks")).toBe("tick_one_one");
  const offsets = revealTimes(4);
  expect(rows.map(row => row.children[0]!.style.animationDelay)).toEqual(offsets.map(ms => ms + "ms"));
  expect(rows.every(row => !row.style.animationDelay && !row.children[1]!.style.animationDelay)).toBe(true);
  const motion = document.head!.querySelectorAll("style").find(sheet =>
    sheet.getAttribute("media") === "(prefers-reduced-motion: no-preference)");
  expect(motion?.textContent).toContain("lg-dyn-enter");
  expect(motion?.textContent).toMatch(/from\s*\{\s*visibility:\s*hidden/);
});

it("leaves every icon visible at once under reduced motion", async () => {
  const { rows, document } = await visit(part({ items, ticks: "tick_one_one" }));
  const sheets = document.head!.querySelectorAll("style");
  const appliesUnderReduce = (sheet: MiniNode) => !sheet.hasAttribute("media") ||
    sheet.getAttribute("media") === "(prefers-reduced-motion: reduce)";
  expect(rows).toHaveLength(4);
  for (const row of rows) {
    const marker = row.children[0]!;
    expect(marker.hidden).toBe(false);
    expect(marker.style.visibility).not.toBe("hidden");
    expect(marker.style.opacity).not.toBe("0");
  }
  expect(sheets.filter(appliesUnderReduce).map(sheet => sheet.textContent).join("")).not.toMatch(/animation:|visibility:\s*hidden/);
});

it.each(["shown", undefined])("keeps item icons static with ticks %s", async ticks => {
  const { document, rows } = await visit(part({ items, ticks }));
  expect(rows).toHaveLength(4);
  expect(rows.every(row => !row.children[0]!.style.animationDelay)).toBe(true);
  expect(document.head!.querySelector("style[media]")).toBeNull();
});

it("leaves a classic list's server rows intact even on a page where the pack is present", async () => {
  const { original, list, config, component } = await visit(part({ colour: "accent" }, "One\nTwo"));
  expect(component.dyn).toBeUndefined();
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  expect(list.hasAttribute("data-l3-icons")).toBe(false);
  expect(list.innerHTML).toBe(original);
});
