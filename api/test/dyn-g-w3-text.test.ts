// W3 item 4: Text part "Struck through" highlight style (live crossed-out
// prices, screens 41/42: CoachingUpsellStep.tsx:802-805, ExclusiveOfferStep.tsx:643)
// and "List with icons" for Body text lines (tick in the theme's success or accent colour).
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(ensureDynamicRegistered);

const design = defaultFunnelDesign;
const muted = design.page.textSecondaryColor;

function node(props: Record<string, unknown>): LeadgenComponentNode {
  return { type: "TextBlock", question_id: "t1", props } as LeadgenComponentNode;
}
const html = (props: Record<string, unknown>) => renderComponent(node(props), design);
const issues = (props: Record<string, unknown>) =>
  validateSectionContent({ components: [node(props)] }).errors.map(error => error.path);

describe("Struck through highlight", () => {
  it("draws a struck phrase crossed out in the theme's muted text colour, beside a bold one", () => {
    const body = html({ role: "body", text: "Was $39.99, now $19.99", dyn: { highlight: { words: ["$19.99"], struck: ["$39.99"] } } });
    expect(body).toContain(
      `>Was <s class="lg-text-strike" style="color:${muted}">$39.99</s>, now ` +
      `<strong class="lg-text-hl" style="color:${design.color.accent}">$19.99</strong></p>`,
    );
    const heading = html({ text: "Only $39.99", dyn: { highlight: { struck: ["$39.99"] } } });
    expect(heading).toContain(`>Only <s class="lg-text-strike" style="color:${muted}">$39.99</s></h2>`);
  });

  it("saves a struck-only highlight, publishes nothing to the page and refuses an empty one", () => {
    expect(issues({ text: "Was $39.99", dyn: { highlight: { struck: ["$39.99"] } } })).toEqual([]);
    expect(toPublicComponent(node({ text: "Was $39.99", dyn: { highlight: { struck: ["$39.99"] } } })).dyn).toBeUndefined();
    expect(issues({ text: "x", dyn: { highlight: { words: [], struck: [] } } })).toContainEqual("components[0].props.dyn.highlight.words");
    expect(issues({ text: "x", dyn: { highlight: { struck: [" "] } } })).toContainEqual("components[0].props.dyn.highlight.struck");
  });
});

describe("List with icons on Body text", () => {
  const tick = (colour: string) =>
    `<svg aria-hidden="true" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="${colour}" stroke-width="3" ` +
    `stroke-linecap="round" stroke-linejoin="round" style="flex:none;align-self:center"><path d="M5 12l5 5L20 7"/></svg>`;
  const row = (colour: string, inner: string) =>
    `<span class="lg-text-li" role="listitem" style="display:flex;gap:0.5em">${tick(colour)}<span>${inner}</span></span>`;

  it("draws each line as a list row with a tick in the theme's success colour", () => {
    const out = html({ role: "body", text: "Daily Burn Score analysis", dyn: { icon_list: {} } });
    expect(out).toBe(`<p class="lg-text-body lg-text-list" role="list" data-component-type="TextBlock" data-question-id="t1">` +
      `${row(design.color.success, "Daily Burn Score analysis")}</p>`);
    const two = html({ role: "body", text: "One\nTwo $9", dyn: { icon_list: { colour: "accent" }, highlight: { struck: ["$9"] } } });
    expect(two).toContain(row(design.color.accent, "One") +
      row(design.color.accent, `Two <s class="lg-text-strike" style="color:${muted}">$9</s>`) + "</p>");
  });

  it("keeps body text without the option byte-identical and saves only on Body text", () => {
    expect(html({ role: "body", text: "Plain" })).toBe(
      `<p class="lg-text-body" data-component-type="TextBlock" data-question-id="t1">Plain</p>`);
    expect(issues({ role: "body", text: "x", dyn: { icon_list: { colour: "success" } } })).toEqual([]);
    expect(toPublicComponent(node({ role: "body", text: "x", dyn: { icon_list: {} } })).dyn).toBeUndefined();
    expect(issues({ role: "body", text: "x", dyn: { icon_list: { colour: "red" } } })).toContainEqual("components[0].props.dyn.icon_list.colour");
    expect(issues({ role: "heading", text: "x", dyn: { icon_list: {} } })).toContainEqual("components[0].props.dyn.icon_list");
  });
});

// --- Studio ---------------------------------------------------------------------

type StudioNode = { props?: { text?: string; role?: string; dyn?: Record<string, unknown> } };
type Binding = { populate(node: StudioNode, root: MiniNode): void; collect(node: StudioNode, root: MiniNode): void };

function studioGroup(key: string, globals: Record<string, unknown> = {}) {
  const group = dynInspectorGroups().find(entry => entry.key === key);
  expect(group, key).toBeDefined();
  expect(group!.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
  expect(/^[\x00-\x7f]*$/.test(group!.script + group!.html())).toBe(true);
  const register = vi.fn<(key: string, binding: Binding) => void>();
  runInNewContext(group!.script, { window: { __LG_STUDIO_DYN__: { group: register } }, ...globals });
  const binding = register.mock.calls.find(call => call[0] === key)![1];
  const { root } = miniDocument(`<div>${group!.html()}</div>`);
  return { group: group!, binding, root };
}

describe("Studio", () => {
  it("adds selected words as Struck through and keeps bold ones apart", () => {
    const text = "Was $39.99, now $19.99";
    const field = { value: text, selectionStart: text.indexOf("$39"), selectionEnd: text.indexOf(",") };
    const ui = studioGroup("highlight", {
      document: {
        getElementById: (id: string) => id === "lg-content-text" ? field : null,
        createElement: (tag: string) => miniDocument("").createElement(tag),
      },
      Event: function Event(this: { type: string }, type: string) { this.type = type; },
    });
    for (const store of ui.root.querySelectorAll("input[type=hidden]")) {
      (store as MiniNode & { dispatchEvent(): void }).dispatchEvent = () => {};
    }
    const style = ui.root.querySelector("[data-l3-highlight-style]")!;
    expect(style.querySelectorAll("option").map(option => option.textContent)).toEqual(["Bold, accent colour", "Struck through"]);
    const target: StudioNode = { props: { text } };
    ui.binding.populate(target, ui.root);
    style.value = "struck";
    ui.root.querySelector("[data-l3-highlight-add]")!.click();
    style.value = "bold";
    field.selectionStart = text.indexOf("$19");
    field.selectionEnd = text.length;
    ui.root.querySelector("[data-l3-highlight-add]")!.click();
    ui.binding.collect(target, ui.root);
    expect(target.props!.dyn).toEqual({ highlight: { words: ["$19.99"], struck: ["$39.99"] } });
    const items = ui.root.querySelectorAll("[data-l3-highlight-list] li");
    expect(items.map(item => item.textContent.replace(/\s+/g, " ").trim())).toEqual(["$19.99Remove", "$39.99 (struck through) Remove"]);
    items[0]!.querySelector("button")!.click();
    ui.binding.collect(target, ui.root);
    expect(target.props!.dyn).toEqual({ highlight: { struck: ["$39.99"] } });
    ui.binding.populate({ props: { text, dyn: { highlight: { struck: ["$39.99"] } } } }, ui.root);
    expect(ui.root.querySelectorAll("[data-l3-highlight-list] li")).toHaveLength(1);
  });

  it("switches List with icons on and off with its colour", () => {
    const { group, binding, root } = studioGroup("icon_list");
    expect(group.target).toEqual({ kind: "component", forTypes: ["TextBlock"] });
    const on = root.querySelector("[data-l3-icon-list-on]")!;
    const colour = root.querySelector("#lg-l3-icon-list-colour")!;
    expect(colour.querySelectorAll("option").map(option => option.textContent)).toEqual(["Success colour", "Accent colour"]);
    const target: StudioNode = { props: { role: "body", text: "A" } };
    binding.populate(target, root);
    expect(on.checked).toBe(false);
    binding.collect(target, root);
    expect(target.props).toEqual({ role: "body", text: "A" });
    on.checked = true;
    binding.collect(target, root);
    expect(target.props!.dyn).toEqual({ icon_list: {} });
    colour.value = "accent";
    binding.collect(target, root);
    expect(target.props!.dyn).toEqual({ icon_list: { colour: "accent" } });
    binding.populate({ props: {} }, root);
    expect([on.checked, colour.value]).toEqual([false, "success"]);
    binding.populate(target, root);
    expect([on.checked, colour.value]).toEqual([true, "accent"]);
    on.checked = false;
    binding.collect(target, root);
    expect(target.props).toEqual({ role: "body", text: "A" });
  });
});
