// I-F3 (Phase I review-1 M2): a second plain Continue button added from the
// Studio library rendered NOTHING on the canvas (the §11.5 single-control rule
// hides it from visitors), so the operator could not select it to give it an
// action. The canvas now paints it as a faded, labelled stand-in and the
// issues list names it — only when a lane can edit ContinueButton options,
// and never on any visitor surface.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { studioDynEditsButtons } from "../src/admin/leadgen/dynamic/studio-slots";
import { registerDynInspectorGroup, type DynInspectorGroup } from "../src/admin/leadgen/dynamic/slots";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import {
  renderSectionComponents,
  renderSectionComponentsVisible,
  type LeadgenSectionRenderCtx,
} from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { parseHtml } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const question: LeadgenComponentNode = {
  type: "TwoButtonYesNo", question_id: "ready", question_key: "ready", internal_field: "ready", answer_type: "boolean",
};
const primary: LeadgenComponentNode = { type: "ContinueButton", question_id: "continue", props: { label: "Continue" } };
const added: LeadgenComponentNode = { type: "ContinueButton", question_id: "added" };
const withAction: LeadgenComponentNode = {
  type: "ContinueButton", question_id: "added", props: { label: "Copy", dyn: { button_action: { do: "copy" } } },
};
const plain: LeadgenSectionRenderCtx = { headline_text: "", subheadline_text: null };
const studio: LeadgenSectionRenderCtx = { ...plain, studio_hidden_buttons: true };
const buttonGroup: DynInspectorGroup = {
  lane: "l4", key: "f3_button_probe", target: { kind: "component", forTypes: ["ContinueButton"] },
  tab: "content", title: "Button action", html: () => "<div></div>",
  script: "window.__LG_STUDIO_DYN__.group('f3_button_probe', { populate() {}, collect() {} });",
};
const api = "/api/admin/leadgen";

function hiddenIds(html: string): string[] {
  return parseHtml(html).querySelectorAll("button[data-lg-studio-hidden-button]")
    .map(button => button.getAttribute("data-question-id") ?? "");
}

describe("renderer: the studio stand-in for a button visitors don't see", () => {
  it("paints a second plain Continue in place, selectable, without the advance hook", () => {
    const html = renderSectionComponents([question, primary, added], design, studio);
    expect(hiddenIds(html)).toEqual(["added"]);
    const doc = parseHtml(html);
    const standIn = doc.querySelector('[data-question-id="added"]')!;
    expect(standIn.getAttribute("data-component-type")).toBe("ContinueButton");
    expect(standIn.hasAttribute("data-lg-continue")).toBe(false);
    expect(standIn.getAttribute("type")).toBe("button");
    expect(doc.querySelectorAll("button[data-lg-continue]").map(b => b.getAttribute("data-question-id"))).toEqual(["continue"]);
    expect(html).toContain("Visitors don’t see this button yet");
    expect(renderSectionComponentsVisible([question, primary, added], design, new Set(["ready", "continue", "added"]), studio))
      .toBe(html);
  });

  it("keeps visitor markup byte-identical without the flag", () => {
    expect(renderSectionComponents([question, primary, added], design, plain))
      .toBe(renderSectionComponents([question, primary], design, plain));
    expect(renderSectionComponents([question, primary, added], design))
      .toBe(renderSectionComponents([question, primary, added], design, undefined));
  });

  it("leaves buttons that visitors see untouched under the flag", () => {
    expect(renderSectionComponents([question, primary], design, studio))
      .toBe(renderSectionComponents([question, primary], design, plain));
    expect(renderSectionComponents([question, primary, withAction], design, studio))
      .toBe(renderSectionComponents([question, primary, withAction], design, plain));
  });
});

describe("studio: the canvas and the issues list", () => {
  let db: SqliteDb;
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    registerDynamicLanes([]);
    db = createDb();
  });
  afterEach(() => {
    db.close();
    __resetDynamicRegistryForTests();
  });

  async function twoButtonSection(): Promise<string> {
    const saved = await call(db, "POST", api + "/sections", {
      section_name: "Two buttons", activity: "quote_funnel", vertical: "life", headline_text: "Two buttons",
      content_json: { components: [question, primary, added] },
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(201);
    return saved.json["public_id"] as string;
  }

  it("is off with no lane that edits buttons, on once one is registered", () => {
    expect(studioDynEditsButtons()).toBe(false);
    registerDynInspectorGroup({ ...buttonGroup, key: "f3_all", target: { kind: "component", forTypes: "*" } });
    expect(studioDynEditsButtons()).toBe(false);
    registerDynInspectorGroup(buttonGroup);
    expect(studioDynEditsButtons()).toBe(true);
  });

  it("the preview endpoint paints the stand-in only when the canvas asks", async () => {
    const body = { content_json: JSON.stringify({ components: [question, primary, added] }), viewport: "desktop", sim: { state: "selected", answers: {} } };
    const visitor = await call(db, "POST", api + "/sections/preview", body);
    const canvas = await call(db, "POST", api + "/sections/preview", { ...body, studio_hidden_buttons: true });
    expect(visitor.status).toBe(200);
    expect(canvas.status).toBe(200);
    const html = (r: typeof visitor) => (r.json["preview"] as { html: string }).html;
    expect(hiddenIds(html(visitor))).toEqual([]);
    expect(hiddenIds(html(canvas))).toEqual(["added"]);
    const notTrue = await call(db, "POST", api + "/sections/preview", { ...body, studio_hidden_buttons: "yes" });
    expect(html(notTrue)).toBe(html(visitor));
  });

  it("without a button lane the Studio neither paints nor asks for hidden buttons", async () => {
    const id = await twoButtonSection();
    const html = await page(db, `/admin/leadgen/sections/${id}/edit?inspector=1`);
    expect(html).not.toContain("data-lg-studio-hidden-button");
    expect(html).not.toContain("studio_hidden_buttons");
    expect(html).not.toContain("firstButtonSeen");
  });

  it("with a button lane the first paint, the re-render request and the issues list show the hidden button", async () => {
    registerDynInspectorGroup(buttonGroup);
    const id = await twoButtonSection();
    const html = await page(db, `/admin/leadgen/sections/${id}/edit?inspector=1`);
    // SSR first paint (inside the canvas iframe's srcdoc).
    expect(html).toContain("data-lg-studio-hidden-button");
    const script = SECTION_STUDIO_SCRIPT;
    // The canvas re-render asks for the stand-ins; the visitor Preview drawer
    // (runtime: true) and every other request go out unchanged.
    const fetchStart = script.indexOf("  function fetch(url, init) {");
    expect(fetchStart).toBeGreaterThan(0);
    const fetchEnd = script.indexOf("\n  }", fetchStart) + "\n  }".length;
    const sent: Array<{ url: string; body?: string }> = [];
    const wrapped = runInNewContext(`(function () { ${script.slice(fetchStart, fetchEnd)}\n return fetch; }())`, {
      globalThis: { fetch: (url: string, init?: { body?: string }) => { sent.push({ url, body: init?.body }); return "sent"; } },
      JSON, Object,
    }) as (url: string, init?: { method?: string; body?: string }) => unknown;
    const canvasBody = { content_json: "{}", viewport: "desktop", sim: { state: "selected", answers: {} } };
    expect(wrapped("/api/admin/leadgen/sections/preview", { method: "POST", body: JSON.stringify(canvasBody) })).toBe("sent");
    wrapped("/api/admin/leadgen/sections/preview", { method: "POST", body: JSON.stringify({ ...canvasBody, runtime: true }) });
    wrapped("/api/admin/leadgen/sections/abc", { method: "GET" });
    expect(JSON.parse(sent[0]!.body!)).toEqual({ ...canvasBody, studio_hidden_buttons: true });
    expect(JSON.parse(sent[1]!.body!)).toEqual({ ...canvasBody, runtime: true });
    expect(sent[2]).toEqual({ url: "/api/admin/leadgen/sections/abc", body: undefined });

    const start = script.indexOf("    var firstButtonSeen = false;");
    const end = script.indexOf("    });", start) + "    });".length;
    expect(start).toBeGreaterThan(0);
    const walkStart = script.indexOf("  function walkTree(");
    const walkEnd = script.indexOf("\n  }", walkStart) + "\n  }".length;
    const run = (components: unknown[]) => runInNewContext(`(function () {
      var issues = [];
      ${script.slice(walkStart, walkEnd)}
      ${script.slice(start, end)}
      return issues;
    }())`, {
      state: { content: { components } },
      trimStr: (v: unknown) => (v === undefined || v === null ? "" : String(v).trim()),
      isContainerType: (t: string) => t === "Stack",
      typeMeta: () => ({}),
    }) as Array<{ qid: string; message: string }>;

    expect(JSON.parse(JSON.stringify(run([question, primary, added])))).toEqual([
      { qid: "added", message: "Button “Continue” is hidden from visitors — pick its action, or remove it" },
    ]);
    // Nested, labelled, and after an action button: the renderer's walk order.
    const nested = { type: "Stack", question_id: "row", children: [{ ...added, props: { label: "Skip" } }] };
    expect(run([question, withAction, nested]).map(i => i.message)).toEqual([
      "Button “Skip” is hidden from visitors — pick its action, or remove it",
    ]);
    expect(run([question, primary, withAction])).toHaveLength(0);
    expect(run([question, primary])).toHaveLength(0);
  });
});
