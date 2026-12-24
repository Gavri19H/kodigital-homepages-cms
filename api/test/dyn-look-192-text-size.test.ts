// Order 192 (contract X84 e): a Text's exact size and its Small, Medium and Large. The exact size is stored in the part's own look, on the
// element its kind draws, and drawn over a size on the card around it, a theme's and a funnel's. A step pressed takes it away; the exact
// field emptied leaves the stored step. The cases in the middle are S0's. Without a browser; drawn in one: dyn-look-192-text-size-drawn.
import { describe, expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { LOOK_SCOPE, lookAttrs, mergeThemeLooks, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { saveLooks } from "../src/public/leadgen/look/save";
import { partLookEdits, partLookRows, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { makePart } from "./helpers/dyn-look-check7-inputs";

type A = Record<string, any>;
type State = { parts: A[]; theme: A; inline: A };
const { design } = resolveTokens(getFunnelDesign()), bp = design.breakpoints;
const get = (o: A, path: string) => path.split(".").reduce<any>((at, key) => at?.[key], o);
function put(o: A, path: string, value: unknown) {
  const keys = path.split("."), last = keys.pop()!;
  const trail = [o];
  for (const key of keys) trail.push(trail.at(-1)![key] ??= {});
  if (value !== undefined) { trail.at(-1)![last] = value; return; }
  delete trail.at(-1)![last];
  for (let i = keys.length; i > 0 && !Object.keys(trail[i]!).length; i--) delete trail[i - 1]![keys[i - 1]!];
}
function state(entry: string, values: A, theme: A = {}): State {
  const node = structuredClone(makePart(entry as never, 1)) as A;
  delete node.look;
  for (const [path, value] of Object.entries(values)) put(node, path, value);
  return { parts: [node], theme, inline: {} };
}
/** What a phone and a computer draw: the page's markup, the shared sheet and the parts' own sheet. */
const both = (s: State) => (["@phone", "@desktop"] as const).map(width => {
  const levels = { saved: s.theme.looks, funnel: s.inline.looks };
  const shared = levels.saved || levels.funnel ? mergeThemeLooks(levels.saved, levels.funnel) : undefined;
  const nodes = nodesWithOldLooks(s.parts, levels).map(n => {
    const looks = shared && n.look ? mergeThemeLooks(shared, n.look) : n.look ?? shared;
    return looks ? markupRecord(n, looks, partLookRows(n)) : n;
  });
  const node = nodes[0]!;
  return { width, id: lookAttrs(node as never)["data-lg-look"], html: renderComponent(node as never, design, 0, { ctx: { headline_text: "", subheadline_text: null }, errorBoundFields: new Set(), answerKeyClaims: new Map() } as never),
    shared: themeLookSheet(LOOK_SCOPE, levels, bp, { design }), own: partLookSheet(LOOK_SCOPE, nodes, bp, { design, levels }) };
});
/** The size a sheet or, below it, the element's own style gives the words. */
function style(p: ReturnType<typeof both>[number], target: string): { "font-size"?: string } {
  const media = p.width === "@phone" ? `@container lg-page (max-width: ${bp.mobileMax})` : `@container lg-page (min-width: ${bp.desktopMin})`;
  const sheet = (css: string, needle: string) => {
    let size: string | undefined;
    for (const part of [css.split("@container")[0]!, ...css.split(media).slice(1).map(c => c.split("@container")[0]!)])
      for (const [, selectors, body] of part.matchAll(/([^{}]+)\{([^{}]*)\}/g))
        if (selectors!.includes(needle)) size = /(?:^|;)font-size:([^;!]+)!important/.exec(body!)?.[1] ?? size;
    return size;
  };
  const inline = new RegExp(`<[^>]*class="[^"]*${target}[^"]*"[^>]*style="(?:[^"]*;)?font-size:([^;"]+)`).exec(p.html)?.[1];
  return { "font-size": (p.id && sheet(p.own, `[data-lg-look="${p.id}"]`)) ?? sheet(p.shared, `.${target}`) ?? inline };
}
const after = (s: State, requests: readonly { body: unknown }[]): State => {
  const body = requests[0]?.body as A | undefined;
  return body ? { ...s, parts: body.content_json.components } : s;
};
const opened = (s: State) => ({ scope: "part" as const, dryRun: true as const, current: { section: { public_id: "lgs_text", content_json: { components: structuredClone(s.parts) } }, nodePath: [0] } });
function save(s: State, scope: "part", more: A): State {
  const { requests, refused } = saveLooks([{ scope, targetId: "lgs_text", role: "", changes: {}, ...more } as never], opened(s));
  if (refused.length) throw new Error(refused.map(r => r.reason).join(" "));
  return after(s, requests as never);
}
/** Changes on the look panel. */
const change = (s: State, role: string, changes: A) => save(s, "part", { role, changes });
/** The part opened in the editor, changed and saved, as the section's own save route does it. */
function editor(s: State, edit: (node: A) => void): State {
  const before = { components: s.parts }, draft = structuredClone(partReadBack(before)) as A;
  edit(draft.components[0]);
  return { ...s, parts: (writePartEdits(partWithoutEchoes(before, draft), partLookEdits(before, draft, undefined, true)) as A).components };
}

// ---- order 192: an exact text size and the named Small, Medium, Large. The named size supplies no look value, so a typed one lies over it
// (row 2730: the exact field emptied, the stored step is on again); pressing a named size takes the typed one away.
const textSize = "text.size", sizePx = "props.dyn.text_look.size_px", sizeStep = "props.dyn.text_look.size";
const exactSize = "part-text/style/exact-size";
for (const [kind, role, target] of [["heading", "headline", "lg-text-heading"], ["body", "body_text", "lg-text-body"],
  ["helper", "helper_text", "lg-helper"], ["category_label", "chip", "lg-category"], [undefined, "headline", "lg-text-heading"]] as const) {
  const text = (values: A = {}, theme = {}) => state("part-text", { "props.role": kind, "props.text": "Example", "props.items": undefined, ...values }, theme);
  const size = (s: State) => both(s).map(p => style(p, target)["font-size"]);
  const typed = (s: State, value: number | null) => save(s, "part", { control: { id: exactSize, value } });
  const name = "text size, " + (kind ?? "no kind");
  for (const step of [undefined, "small", "medium", "large"]) it(name + ": 19 over " + step + " is stored once, drawn, shown, and emptied it leaves what was there", () => {
    const s = text({ [sizeStep]: step }), next = typed(s, 19);
    expect(next.parts[0].look).toEqual({ [role]: { [textSize]: 19 } });
    expect(get(next.parts[0], sizePx)).toBeUndefined();
    expect(size(next)).toEqual(["19px", "19px"]);
    const view = (partReadBack({ components: next.parts }) as A).components[0];
    expect(get(view, sizePx)).toBe(19);
    expect(size({ ...next, parts: [view] })).toEqual(["19px", "19px"]);
    expect(editor(next, () => {}).parts).toEqual(next.parts);
    // Emptied in the editor, and in the look panel; then once more.
    const emptied = editor(next, n => { put(n, sizePx, undefined); });
    for (const back of [emptied, change(next, role, { [textSize]: null }), typed(typed(emptied, 21), null)]) {
      expect(back.parts[0].look).toBeUndefined();
      expect(size(back)).toEqual(size(s));
      expect(get(back.parts[0], sizeStep)).toBe(step);
    }
  });
  it(name + ": pressing Small takes the typed size away, its neighbours stay", () => {
    const s = change(typed(text({ [sizeStep]: "large" }), 19), role, { "text.colour": "#0000FF" });
    for (const pick of ["small", "large"]) {
      const next = editor(s, n => { put(n, sizePx, undefined); put(n, sizeStep, pick); });
      expect(next.parts[0].look).toEqual({ [role]: { "text.colour": "#0000FF" } });
      expect(get(next.parts[0], sizeStep)).toBe(pick);
      expect(size(next)).toEqual(size(text({ [sizeStep]: pick })));
    }
  });
  it(name + ": a stored exact size draws as before, a typed one takes its place, over a theme's and a funnel's size", () => {
    for (const shared of [{}, { [role]: { [textSize]: 26 } }]) for (const level of ["theme", "funnel"]) {
      const s = text({ [sizePx]: 14 }, level === "theme" ? { looks: shared } : {});
      if (level === "funnel") s.inline = { looks: shared };
      expect(size(s)).toEqual(["14px", "14px"]);
      const next = change(s, role, { [textSize]: 19 });
      expect(get(next.parts[0], sizePx)).toBeUndefined();
      expect(size(next)).toEqual(["19px", "19px"]);
      expect(size(typed(next, null))).toEqual(size({ ...s, parts: text().parts }));
      const phone = change(s, role, { [textSize + "@phone"]: 19 });
      expect(size(phone)).toEqual(["19px", "14px"]);
      expect(change(phone, role, { [textSize + "@phone"]: null }).parts).toEqual(s.parts);
    }
  });
  it(name + ": a size outside the limits is refused and changes nothing", () => {
    const s = text({ [sizeStep]: "small" }), before = structuredClone(s);
    for (const value of [2, 999, 19.3]) expect(() => typed(s, value)).toThrow(/size/i);
    expect(s).toEqual(before);
  });
}
it("text size: a stored number the page never drew (over 144) is no size of the part", () => {
  const s = state("part-text", { "props.role": "body", [sizePx]: 150 }, { looks: { body_text: { [textSize]: 26 } } });
  expect(both(s).map(p => style(p, "lg-text-body")["font-size"])).toEqual(["26px", "26px"]);
});

describe("a size on the element around the words", () => {
  const card = (child: A, look?: A, before: A[] = []): A[] => [...before, { type: "CardPanel", question_id: "card", props: {}, ...(look && { look }), children: [child] }];
  /** The size of the words inside the card: every sheet that names them, the later or more exact one last. */
  const inCard = (parts: A[], levels: A, target: string) => {
    const nodes = nodesWithOldLooks(parts, levels) as A[], child = nodes.at(-1)!.children[0], id = lookAttrs(child)["data-lg-look"];
    const sheet = partLookSheet(LOOK_SCOPE, nodes, bp, { design, levels });
    const rules = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => sel!.includes(target)
      && (sel!.includes(`[data-lg-look="${id}"]`) || sel!.includes(`[data-lg-look="${lookAttrs(nodes.at(-1)!)["data-lg-look"]}"]`)));
    return { child, last: rules.map(([, , body]) => /font-size:([^;!]+)/.exec(body!)?.[1]).filter(Boolean).at(-1) };
  };
  const words = { info_card_text: { [textSize]: 30 } };
  const heading = (values: A = {}) => state("part-text", { "props.role": "heading", "props.text": "Example", "props.items": undefined, ...values }).parts[0]!;

  it.each([["heading", "headline", "h2.lg-text-heading"], ["body", "body_text", "p.lg-text-body"]])("a stored exact size of a %s goes over it: on the card, in the theme and in the funnel", (kind, role, target) => {
    const own = heading({ "props.role": kind, [sizePx]: 17 });
    for (const [parts, levels] of [[card(own, words), {}], [card(own), { saved: words }], [card(own), { funnel: words }],
      [card(own, { info_card_text: { [textSize + "@phone"]: 30 } }), {}]] as [A[], A][]) {
      const { child, last } = inCard(parts, levels, target);
      expect(child.look).toEqual({ [role]: { [textSize]: 17 } });
      expect(last).toBe("17px");
    }
  });
  const typed = { ...heading(), look: { headline: { [textSize]: 17 } } };
  it("a size typed now does too", () => {
    expect(inCard(card(typed, words), {}, "h2.lg-text-heading").last).toBe("17px");
  });
  it("also when the same words stand before the card", () => {
    expect(inCard(card(typed, words, [{ ...typed, question_id: "before" }]), {}, "h2.lg-text-heading").last).toBe("17px");
  });
  it("a size for phones only in a theme leaves the part's own", () => {
    const [node] = nodesWithOldLooks([heading({ [sizePx]: 17 })], { saved: { headline: { [textSize + "@phone"]: 30 } } } as never);
    expect(node!.look).toEqual({ headline: { [textSize]: 17 } });
  });
  it("nothing else is lifted: no exact size, a step, a helper, a part outside a card", () => {
    for (const parts of [card(heading(), words), card(heading({ [sizeStep]: "large" }), words), card(heading({ "props.role": "helper", [sizePx]: 17 }), words),
      [heading({ [sizePx]: 17 })], card(heading({ [sizePx]: 17 })), card(heading({ [sizePx]: 150 }), words)])
      expect(nodesWithOldLooks(parts, {})).toBe(parts);
  });
});

describe("undo, reset, copy, and what an earlier save left", () => {
  const kinds = [["heading", "headline"], ["body", "body_text"], ["helper", "helper_text"], ["category_label", "chip"]] as const;
  const text = (kind: string, values: A = {}) => state("part-text", { "props.role": kind, "props.text": "Example", "props.items": undefined, ...values });
  it.each(kinds)("%s", (kind, role) => {
    const plain = text(kind, { [sizeStep]: "small" }), s = change(change(plain, role, { [textSize]: 19 }), role, { "text.colour": "#0000FF" });
    // Undo of a press: the editor puts back the part it had opened.
    const view = structuredClone((partReadBack({ components: s.parts }) as A).components[0]);
    const pressed = editor(s, n => { put(n, sizePx, undefined); put(n, sizeStep, "large"); });
    expect(pressed.parts[0]!.look).toEqual({ [role]: { "text.colour": "#0000FF" } });
    expect(editor(pressed, n => { for (const key of Object.keys(n)) delete n[key]; Object.assign(n, structuredClone(view)); }).parts).toEqual(s.parts);
    // Reset of the size, then of the colour: the part as it was.
    expect(change(change(s, role, { [textSize]: null }), role, { "text.colour": null }).parts).toEqual(plain.parts);
    // A copy is a new part of the same save, with the shown value beside the look.
    const sized = change(plain, role, { [textSize]: 19 }), before = { components: sized.parts }, draft = structuredClone(partReadBack(before)) as A;
    draft.components.push({ ...structuredClone(draft.components[0]), question_id: "copy" });
    const saved = (writePartEdits(partWithoutEchoes(before, draft), partLookEdits(before, draft, undefined, true)) as A).components;
    expect(saved).toEqual([sized.parts[0], { ...sized.parts[0], question_id: "copy" }]);
  });
  it("a heading whose earlier save went to the body text: nothing shows, nothing is drawn, and a save of nothing leaves it", () => {
    const s = text("heading"), plain = both(s).map(p => style(p, "lg-text-heading"));
    s.parts[0]!.look = { body_text: { [textSize]: 19, "text.align": "center" } };
    expect((partReadBack({ components: s.parts }) as A).components).toEqual(s.parts);
    expect(both(s).map(p => /lg-text-heading/.test(p.own))).toEqual([false, false]);
    expect(both(s).map(p => p.html.replace(/ data-lg-look="[^"]*"/, ""))).toEqual(both(text("heading")).map(p => p.html));
    expect(plain).toEqual([{}, {}].map(() => ({ "font-size": undefined })));
    expect(editor(s, () => {}).parts).toEqual(s.parts);
  });
});
