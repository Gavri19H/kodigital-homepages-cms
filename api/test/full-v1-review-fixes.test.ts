import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const settle = async () => { for (let i = 0; i < 10; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

// FULL-V1 (review A4 a): the Outline reads the value names once per funnel + section, only when a drawn row holds a
// value, and again only for a value whose name the last read did not have.
describe("Outline value names (FULL-W2 chips) read on demand", () => {
  const sectionId = "lgs_full_v1";
  const names = { groups: [{ group: "Answers", items: [{ id: "answer:age", label: "Age" }] }] };
  function mountOutline(content: LeadgenSectionContent) {
    const document = miniDocument('<div data-studio-module="outline">'
      + outline.html({ sectionPublicId: sectionId, quoteId: null, live: false }) + "</div>");
    const root = document.querySelector('[data-studio-module="outline"]')!;
    const listeners = new Map<string, (detail?: unknown) => void>();
    const studio = {
      state: () => ({ public_id: sectionId, content, answer_maps: [] }),
      issues: () => [], select: vi.fn(),
      on: (event: string, fn: (detail?: unknown) => void) => listeners.set(event, fn),
    };
    const reads: string[] = [];
    let catalogue: unknown = names;
    const fetch = vi.fn(async (url: string) => {
      if (url.startsWith("/api/admin/leadgen/dyn/variables")) { reads.push(url); return Response.json(catalogue); }
      return Response.json({ ok: true, issues: [] });
    });
    const module = (_key: string, impl: { mount(root: MiniNode, studioApi: typeof studio): void }) => impl.mount(root, studio);
    runInNewContext(outline.script, {
      document, window: { addEventListener() {}, __LG_INSPECTOR__: { module, studio } }, fetch, setTimeout: () => 0, clearTimeout() {},
    });
    return {
      reads, root, change: () => listeners.get("change")!(),
      setCatalogue: (next: unknown) => { catalogue = next; },
      chips: () => root.querySelectorAll("[data-outline-value]").map(chip => chip.textContent),
    };
  }

  it("makes no request when no row holds a value", async () => {
    const view = mountOutline({ components: [{ type: "TextBlock", question_id: "intro", props: { text: "Hello" } }] });
    await settle();
    view.change();
    await settle();
    expect(view.reads).toEqual([]);
  });

  it("reads once for rows with values, names the chip, and reads again only for a value added since", async () => {
    const content: LeadgenSectionContent = { components: [{ type: "TextBlock", question_id: "intro", props: {
      text: "Hi {{v:s1}}", dyn: { vars: { spans: { s1: { var: "answer:age" } } } },
    } }] };
    const view = mountOutline(content);
    await settle();
    expect(view.reads).toEqual(["/api/admin/leadgen/dyn/variables?section_id=" + sectionId]);
    expect(view.chips()).toEqual(["{Age}"]); // D-02 draws a value in braces: "{Goal weight} by {Target date}"
    for (let i = 0; i < 3; i++) view.change();
    await settle();
    expect(view.reads).toHaveLength(1);
    expect(view.chips()).toEqual(["{Age}"]); // D-02 draws a value in braces: "{Goal weight} by {Target date}"

    const props = content.components[0]!.props as { text: string; dyn: { vars: { spans: Record<string, { var: string }> } } };
    props.text = "Hi {{v:s1}} and {{v:s2}}";
    props.dyn.vars.spans.s2 = { var: "calc:goal" };
    view.setCatalogue({ groups: [{ group: "Answers", items: [{ id: "answer:age", label: "Age" }, { id: "calc:goal", label: "Goal" }] }] });
    view.change();
    await settle();
    expect(view.reads).toHaveLength(2);
    expect(view.chips()).toEqual(["{Age}", "{Goal}"]);

    // A value whose name the server does not know is asked for once, never on every redraw.
    props.text = "Hi {{v:s1}} {{v:s2}} {{v:s3}}";
    props.dyn.vars.spans.s3 = { var: "answer:gone" };
    view.change();
    await settle();
    view.change();
    view.change();
    await settle();
    expect(view.reads).toHaveLength(3);
    expect(view.chips()).toEqual(["{Age}", "{Goal}", "{Value}"]);
  });
});

// FULL-V1 (review A4 b, c): "Format of a value…" follows "+ Value": off with the same reason while "+ Value" is off,
// and the pair sits side by side in a Choice answer's cell.
describe("+ Value / Format of a value… pair", () => {
  beforeAll(registerL1StudioGroups);
  afterEach(() => { vi.restoreAllMocks(); });

  function page() {
    const document = miniDocument(`<html><head></head><body><aside id="lg-studio-inspector"></aside>
      <div data-m07-rows><div class="l2-message-row"><textarea id="m07-1"></textarea>
      <button type="button" class="btn btn-secondary btn-sm" data-dyn-var-target="m07-1">+ Variable</button></div></div>
      </body></html>`);
    const observers: (() => void)[] = [];
    class MutationObserver {
      constructor(private callback: () => void) {}
      observe() { observers.push(this.callback); }
    }
    const window = { location: { search: "" } } as Record<string, unknown>;
    const console = { error: vi.fn(), warn: vi.fn(), log: vi.fn() };
    runInNewContext(studioDynClient(true)!.script, {
      document, window, fetch: async () => Response.json({ groups: [] }), Event, state: {}, MutationObserver, Promise,
      URLSearchParams, console,
    });
    // Every group registered (a throw is caught and logged by studioDynClient).
    expect(console.error).not.toHaveBeenCalled();
    const mutate = async () => { observers.forEach(fn => fn()); await settle(); };
    return { document, mutate };
  }

  it("turns Format off with {+}, with the same reason, and back on with it", async () => {
    const ui = page();
    await ui.mutate();
    const value = ui.document.querySelector("[data-dyn-var-target]")!;
    expect(value.textContent).toBe("{+}");
    const format = value.parentNode!.childNodes[value.parentNode!.childNodes.indexOf(value) + 1]!;
    expect(format.textContent).toBe("Format");
    expect(format.disabled).toBe(false);
    expect(format.hasAttribute("title")).toBe(false);

    const opened = vi.fn();
    value.addEventListener("click", opened);
    value.disabled = true;
    value.setAttribute("title", "Turn on a message first");
    await ui.mutate();
    expect(format.disabled).toBe(true);
    expect(format.getAttribute("title")).toBe("Turn on a message first");

    value.disabled = false;
    value.removeAttribute("title");
    await ui.mutate();
    expect(format.disabled).toBe(false);
    expect(format.hasAttribute("title")).toBe(false);
    expect(opened).not.toHaveBeenCalled();
  });

  it("styles a Choice answer cell so the pair sits side by side", async () => {
    const ui = page();
    await ui.mutate();
    const styles = ui.document.querySelectorAll("style[data-l1-pair-style]");
    expect(styles).toHaveLength(1);
    const css = styles[0]!.textContent;
    expect(css).toContain(".lg-choice-cell:has(> [data-l1-format-button]){flex-direction:row;flex-wrap:wrap");
    expect(css).toContain(".lg-choice-cell > [data-l1-value-button],.lg-choice-cell > [data-l1-format-button]{flex:0 1 auto;width:auto;max-width:100%");
  });
});
