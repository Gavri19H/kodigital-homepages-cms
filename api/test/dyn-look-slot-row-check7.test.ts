import { parse } from "postcss";
import { afterAll, expect, it } from "vitest";
import { checkOf } from "../scripts/dyn-look/check7";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { drawPlace, saveLook, setup, teardown } from "./helpers/dyn-look-check7-pages";
import { call } from "./helpers/dyn-look-editor-save";
import { parseHtml } from "./helpers/mini-dom";

afterAll(teardown);

const children = (section: { content_json?: unknown }) =>
  (JSON.parse(String(section.content_json)) as LeadgenSectionContent).components[1]!.children!;

// Inspect the outgoing join on the first child and the CSS targeting its slot.
// Check 7's browser lane also checks the boxes and resolves container units.
function drawing(html: string, id: string) {
  const doc = parseHtml(html);
  const slot = doc.querySelector(`.lg-card-panel [data-question-id="${id}"]`)!.closest(".lg-el")!;
  const row = slot.closest(".lg-el-row");
  const styles = doc.querySelectorAll("style").map(el => el.textContent);
  expect(doc.querySelectorAll(".lg-el")).toHaveLength(row ? 2 : 1);
  if (row) {
    expect(row.children).toHaveLength(2);
    expect(row.children[0]).toBe(slot);
    expect(row.children[1]!.classList.contains("lg-el")).toBe(true);
    expect(row.children[1]!.querySelector(".lg-text-body")).not.toBeNull();
  }
  const keep = row?.getAttribute("data-mobile") === "keep";
  if (keep) expect(styles.join("\n")).toContain('.lg-el-row[data-mobile="keep"]{flex-flow:row nowrap}');
  const kind = !row ? "standalone part" : keep ? "slots kept side by side" : "slot followed by another slot";
  const scope = slot.getAttribute("data-lg-look");
  const declarations: Record<string, string> = {};
  if (scope) {
    const selector = `.lg-el[data-lg-look="${scope}"]`;
    for (const style of styles) {
      if (!style.includes(selector)) continue;
      parse(style).walkRules(rule => {
        if (rule.selector.includes(selector)) rule.walkDecls(d => {
          if (d.important) declarations[d.prop] = d.value;
        });
      });
    }
  }
  return { kind, declarations };
}

it("saves each slot row choice on the part and draws width and bleed outside the shared row", async () => {
  const h = await setup();
  const stage = h.everyPart!;
  const card = stage.sections.find(s => s.section_name === "part-card")!;
  const id = children(card)[0]!.question_id;
  const read = (html: string) => drawing(html, id);

  // Plant both old conditions on an isolated visitor input. No save gives a theme a row placement (OL-47), so the theme
  // holds it as stored before that rule.
  const old = structuredClone(stage.input);
  const section = old.sections.find(s => s.section.id === card.id)!.section;
  const content = JSON.parse(section.content_json) as LeadgenSectionContent;
  for (const child of content.components[1]!.children!) child.layout = { row: "pair", mobile: "keep" };
  section.content_json = JSON.stringify(content);
  const look = { "place.row": "with_next" };
  const refused = await call(h, "PATCH", `/themes/${encodeURIComponent(h.themeId)}`, { looks: { slot: look } });
  expect(refused.status).toBe(400);
  const themes = JSON.parse(h.store.get("lg-funnel-themes")!);
  const plain = themes[h.themeId];
  const theme = { ...plain, looks: { ...plain.looks, slot: look } };
  expect(read(h.today.page(old, theme)).kind).toBe("slots kept side by side");

  // "Save as new" leaves such a value out (themes-handlers looksForCopy): the visitor page is the same without it.
  for (const input of [old, stage.input]) for (const key of ["place.row", "place.row@desktop", "place.row@phone"]) {
    for (const choice of ["own", "with_next", "with_next_keep"]) {
      const stored = { ...plain, looks: { ...plain.looks, slot: { [key]: choice } } };
      expect(h.today.page(input, stored) === h.today.page(input, plain), `${key} ${choice}`).toBe(true);
    }
  }

  const baseline = read(await drawPlace(h, "page", h.record, "slot"));
  expect(children(card).map(n => n.layout)).toEqual([{ row: "pair" }, { row: "pair" }]);
  expect(baseline.kind).toBe("slot followed by another slot");
  const save = async (values: Record<string, unknown>, batched?: Record<string, unknown>) => {
    const record = await saveLook(h, "slot", { ...values, ...batched });
    if (typeof record === "string") throw new Error(record);
    expect(record.stored).toMatchObject({ id: card.id });
    expect(record.draft).toMatchObject({ id: card.id });
    const before = children(record.before as typeof card);
    const expected = { "place.row": "own", ...values };
    const paired = expected["place.row"] === "own";
    expect(before.map(n => n.layout?.row)).toEqual(paired ? ["pair", "pair"] : [undefined, undefined]);
    for (const child of before) {
      expect(child.layout?.mobile).toBeUndefined();
      expect(child.look?.slot).toBeUndefined();
    }
    const page = read(await drawPlace(h, "page", record, "slot"));
    for (const place of ["canvas", "preview"] as const) {
      expect(read(await drawPlace(h, place, record, "slot")), place).toEqual(page);
    }
    const stored = children(record.stored as typeof card);
    const draft = children(record.draft as typeof card);
    expect(stored[0]!.look?.slot).toEqual(expected);
    expect(stored[1]!.look?.slot).toBeUndefined();
    for (const child of stored) {
      expect(child.layout?.row).toBeUndefined();
      expect(child.layout?.mobile).toBeUndefined();
    }
    const savedTheme = JSON.parse(h.store.get("lg-funnel-themes")!)[h.themeId];
    expect(savedTheme.looks?.slot).toEqual(batched);
    return { ...page, draft };
  };
  const own = await save({ "place.row": "own" });
  expect(own.kind).toBe("standalone part");
  expect(own.kind).not.toBe(baseline.kind);
  for (const [choice, kind] of [["with_next", "slot followed by another slot"], ["with_next_keep", "slots kept side by side"]] as const) {
    const joined = await save({ "place.row": choice });
    expect(joined.kind).toBe(kind);
    expect(joined.kind).not.toBe(own.kind);
    const row = joined.draft[0]!.layout?.row;
    expect(row).toBeTruthy();
    for (const child of joined.draft) {
      expect(child.layout?.row).toBe(row);
      expect(child.layout?.mobile).toBe(choice === "with_next_keep" ? "keep" : undefined);
    }
  }
  const width = checkOf("size.width")!.samples[0];
  const wide = await save({ "size.width": width }, { "size.height": "97px" });
  expect(wide.kind).toBe("standalone part");
  expect(wide.declarations.width).toBe(width);
  const bleed = await save({ "place.bleed": true });
  expect(bleed.kind).toBe("standalone part");
  expect(bleed.declarations).toMatchObject({
    width: "100cqi", "max-width": "none", "margin-inline": "calc(50% - 50cqi)", "padding-inline": "0",
  });

  // Back to the ordinary row for its flex share. Width and bleed on other roles stay on the theme.
  const basis = { "size.basis": 73 };
  const shared = await saveLook(h, "slot", basis);
  if (typeof shared === "string") throw new Error(shared);
  expect(shared.looks).toEqual({ slot: basis });
  expect(read(await drawPlace(h, "page", shared, "slot")).kind).toBe(baseline.kind);
  const other = { "size.width": width, "place.bleed": true };
  expect(await saveLook(h, "headline", other)).toMatchObject({ looks: { headline: other } });
}, 60_000);
