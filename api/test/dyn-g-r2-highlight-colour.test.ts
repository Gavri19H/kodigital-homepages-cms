// Round 3 N-1: a bold highlighted phrase can take a theme colour role other
// than Accent (live navy "2,847 women", teal "10% off", green step 2,
// purple-blue journey words). Real Studio script, real save gate, real renderer.
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { baseTokenForRole } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(ensureDynamicRegistered);

const accent = defaultFunnelDesign.color.accent;
const brand = baseTokenForRole(defaultFunnelDesign, "brand_primary");
const success = baseTokenForRole(defaultFunnelDesign, "success");

function textBlock(props: Record<string, unknown>, state?: unknown): string {
  const node = { type: "TextBlock", question_id: "t1", props } as LeadgenComponentNode;
  return renderComponent(node, defaultFunnelDesign, 1, state as Parameters<typeof renderComponent>[3]);
}

describe("N-1 highlight colour: renderer", () => {
  it("paints each bold phrase in its picked theme colour and the rest in Accent", () => {
    expect(brand).not.toBe(accent);
    expect(success).not.toBe(accent);
    const body = textBlock({
      role: "body", text: "Join 2,847 women and get 10% off today",
      dyn: { highlight: { words: ["2,847 women", "10% off", "today"], colours: { "2,847 women": "brand_primary", "10% off": "success" } } },
    });
    expect(body).toContain(
      `Join <strong class="lg-text-hl" style="color:${brand}">2,847 women</strong> and get ` +
      `<strong class="lg-text-hl" style="color:${success}">10% off</strong> ` +
      `<strong class="lg-text-hl" style="color:${accent}">today</strong></p>`,
    );
    const heading = textBlock({ text: "Start your journey", dyn: { highlight: { words: ["your journey"], colours: { "your journey": "brand_secondary" } } } });
    expect(heading).toContain(
      `<strong class="lg-text-hl" style="color:${baseTokenForRole(defaultFunnelDesign, "brand_secondary")};font-weight:inherit">your journey</strong></h2>`,
    );
  });

  it("follows the section's colour re-pointing the same way as Text color role", () => {
    const state = { ctx: { design_overrides: { palette: { brand_primary: "#0F1F3D" } } } };
    const html = textBlock({ role: "body", text: "2,847 women", dyn: { highlight: { words: ["2,847 women"], colours: { "2,847 women": "brand_primary" } } } }, state);
    expect(html).toContain(`<strong class="lg-text-hl" style="color:#0F1F3D">2,847 women</strong>`);
  });

  it("keeps a highlight without picked colours byte-identical", () => {
    const words = { words: ["save your progress"] };
    expect(textBlock({ role: "body", text: "save your progress", dyn: { highlight: { ...words, colours: {} } } }))
      .toBe(textBlock({ role: "body", text: "save your progress", dyn: { highlight: words } }));
  });
});

describe("N-1 highlight colour: save gate", () => {
  const node = (highlight: Record<string, unknown>) =>
    ({ type: "TextBlock", question_id: "t1", props: { text: "a b", dyn: { highlight } } }) as LeadgenComponentNode;

  it("accepts a theme role for a bold phrase and publishes nothing to the page", () => {
    const ok = node({ words: ["a"], colours: { a: "success" } });
    expect(validateSectionContent({ components: [ok] }).errors).toEqual([]);
    expect(toPublicComponent(ok).dyn).toBeUndefined();
  });

  it("rejects a typed colour and a colour for a phrase that is not bold", () => {
    for (const bad of [{ words: ["a"], colours: { a: "#7B8CDE" } }, { words: ["a"], struck: ["b"], colours: { b: "success" } }, { words: ["a"], colours: "success" }]) {
      expect(validateSectionContent({ components: [node(bad)] }).errors)
        .toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.highlight.colours" }));
    }
  });
});

type StudioNode = { props?: { text?: string; dyn?: Record<string, unknown> } };
type Binding = { populate(node: StudioNode, root: MiniNode): void; collect(node: StudioNode, root: MiniNode): void };

describe("N-1 highlight colour: Studio", () => {
  function studio(text: string, start: number, end: number) {
    const group = dynInspectorGroups().find(entry => entry.key === "highlight")!;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(/^[\x00-\x7f]*$/.test(group.script + group.html())).toBe(true);
    const field = { value: text, selectionStart: start, selectionEnd: end };
    const register = vi.fn<(key: string, binding: Binding) => void>();
    runInNewContext(group.script, {
      window: { __LG_STUDIO_DYN__: { group: register } },
      document: { getElementById: (id: string) => id === "lg-content-text" ? field : null, createElement: (tag: string) => miniDocument("").createElement(tag) },
      Event: function Event(this: { type: string }, type: string) { this.type = type; },
    });
    const binding = register.mock.calls.find(call => call[0] === "highlight")![1];
    const { root } = miniDocument(`<div>${group.html()}</div>`);
    const store = root.querySelector("[data-l3-highlight-words]")! as MiniNode & { dispatchEvent(e: unknown): void };
    store.dispatchEvent = () => {};
    return { binding, root, field, add: root.querySelector("[data-l3-highlight-add]")! };
  }

  it("picks a theme colour per bold phrase, lists it, and drops it with the phrase", () => {
    const text = "Join 2,847 women and get 10% off";
    const ui = studio(text, text.indexOf("2,847"), text.indexOf(" and"));
    const node: StudioNode = { props: { text } };
    ui.binding.populate(node, ui.root);
    const colour = ui.root.querySelector("[data-l3-highlight-colour]")!;
    const label = ui.root.querySelectorAll("label").find(el => el.getAttribute("for") === colour.id)!;
    expect(label.textContent).toBe("Bold colour");
    expect(colour.value).toBe("accent");
    expect(colour.querySelectorAll("option").map(o => o.textContent)).toEqual(expect.arrayContaining(["Accent", "Brand primary", "Success", "Text"]));
    colour.value = "brand_primary";
    ui.add.click();
    ui.field.selectionStart = text.indexOf("10%");
    ui.field.selectionEnd = text.length;
    colour.value = "accent";
    ui.add.click();
    ui.binding.collect(node, ui.root);
    expect(node.props!.dyn).toEqual({ highlight: { words: ["2,847 women", "10% off"], colours: { "2,847 women": "brand_primary" } } });
    expect(validateSectionContent({ components: [{ type: "TextBlock", question_id: "t1", props: node.props } as LeadgenComponentNode] }).errors).toEqual([]);
    const rows = ui.root.querySelectorAll("[data-l3-highlight-list] li");
    expect(rows.map(row => [row.querySelector("span")!.textContent, row.querySelector("small")?.textContent.trim() ?? null]))
      .toEqual([["2,847 women", "(Brand primary)"], ["10% off", null]]);

    ui.binding.populate(node, ui.root);
    ui.root.querySelectorAll("[data-l3-highlight-list] li")[0]!.querySelector("button")!.click();
    ui.binding.collect(node, ui.root);
    expect(node.props!.dyn).toEqual({ highlight: { words: ["10% off"] } });
  });

  it("hides the bold colour while Struck through is the style", () => {
    const ui = studio("ab", 0, 1);
    ui.binding.populate({ props: { text: "ab" } }, ui.root);
    const row = ui.root.querySelector("[data-l3-highlight-colour-row]")!;
    expect(row.hidden).toBe(false);
    const style = ui.root.querySelector("[data-l3-highlight-style]")!;
    style.value = "struck";
    style.fire("change");
    expect(row.hidden).toBe(true);
  });
});
