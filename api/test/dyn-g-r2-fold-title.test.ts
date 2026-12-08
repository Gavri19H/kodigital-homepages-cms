// Round 3 N-7a: a Collapsible container's optional second title, shown while
// an item is open (live 38: "Read more reviews (2+)" turns into "Show less").
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;

function reviews(show_as?: Fields) {
  return {
    type: "Stack", question_id: "reviews",
    children: [{
      type: "Stack", question_id: "more",
      children: [
        { type: "TextBlock", question_id: "more_title", props: { role: "body", text: "Read more reviews (2+)" } },
        { type: "TextBlock", question_id: "review_4", props: { role: "body", text: "Down 11 lbs." } },
      ],
    }],
    props: { dyn: { ...(show_as && { show_as: structuredClone(show_as) }) } as Fields },
  } as LeadgenComponentNode & { props: { dyn: Fields } };
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

describe("N-7a title while open: save gate", () => {
  it("publishes the second title and keeps it to Collapsible", () => {
    const node = reviews({ mode: "collapsible", open_title: "Show less" });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).dyn?.show_as).toStrictEqual({ mode: "collapsible", open_title: "Show less" });
    for (const bad of [{ mode: "collapsible", open_title: "x".repeat(81) }, { mode: "slides", open_title: "Show less" }]) {
      expect(validateSectionContent({ components: [reviews(bad)] }).errors)
        .toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.show_as.open_title" }));
    }
  });

  it("loads the collapsible from its own pack next to the slides pack", () => {
    const section = {
      section_index: 0, section_public_id: "s", headline: "", continue_mode: "button", address_validation_enabled: false,
      section_mapping_version: 1, answer_mapping_version: "0", components: [toPublicComponent(reviews({ mode: "collapsible" }))],
    };
    const { first } = packsFor({ sections: [section] } as unknown as Parameters<typeof packsFor>[0]);
    expect(first).toEqual(expect.arrayContaining(["l3-containers", "l3-fold"]));
  });
});

describe("N-7a title while open: Studio", () => {
  it("saves the typed second title only while it has text", () => {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } } });
    const node = reviews({ mode: "collapsible", single_open: true });
    handlers!.populate(node, root);
    const input = root.querySelector("#lg-l3-open_title")!;
    expect(root.querySelector('label[for="lg-l3-open_title"]')!.textContent).toBe("Title while open");
    expect(input.closest("[hidden]")).toBeNull();
    input.value = "Show less";
    handlers!.collect(node, root);
    expect(node.props.dyn.show_as).toEqual({ mode: "collapsible", single_open: true, open_title: "Show less" });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    handlers!.populate(node, root);
    expect(input.value).toBe("Show less");
    input.value = " ";
    handlers!.collect(node, root);
    expect(node.props.dyn.show_as).toEqual({ mode: "collapsible", single_open: true });
  });
});

describe("N-7a title while open: visitor", () => {
  async function page(show_as: Fields) {
    const node = reviews(show_as);
    // The real server markup of the container and its parts.
    const html = renderComponent(node, defaultFunnelDesign);
    const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
    Object.assign(document, { createElementNS: (_ns: string, tag: string) => document.createElement(tag) });
    vi.stubGlobal("document", document);
    vi.stubGlobal("window", {
      __LG_DYN__: { emit: vi.fn() }, matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => "" }),
    });
    const { collapsibleHooks } = await vi.importActual<{ collapsibleHooks: { decorateComponent(c: object, el: MiniNode): void } }>(
      "../src/public/leadgen/dynamic/l3/client/collapsible");
    const root = document.querySelector('[data-component-type="Stack"]')!;
    collapsibleHooks.decorateComponent(toPublicComponent(node), root);
    const toggle = root.querySelector("[data-lg-fold-toggle]")!;
    const title = toggle.querySelector('[data-component-type="TextBlock"]')!;
    return { toggle, title, alternate: toggle.querySelector("[data-lg-fold-open-title]") };
  }

  it("shows the second title in the title's own look while the item is open", async () => {
    const { toggle, title, alternate } = await page({ mode: "collapsible", open_title: "Show less" });
    expect(title.textContent).toBe("Read more reviews (2+)");
    expect(alternate).not.toBeNull();
    expect(alternate!.tagName).toBe(title.tagName);
    expect(alternate!.className).toBe(title.className);
    expect(alternate!.textContent).toBe("Show less");
    expect([title.style.display, alternate!.style.display]).toEqual(["", "none"]);
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect([title.style.display, alternate!.style.display]).toEqual(["none", ""]);
    toggle.click();
    expect([title.style.display, alternate!.style.display]).toEqual(["", "none"]);
  });

  it("keeps the fold unchanged without a second title", async () => {
    const { toggle, title, alternate } = await page({ mode: "collapsible" });
    expect(alternate).toBeNull();
    toggle.click();
    expect(title.style.display).toBeUndefined();
  });
});
