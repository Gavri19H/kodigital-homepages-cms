import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";
import type { StudioModule } from "../src/admin/leadgen/inspector/types";
import { STUDIO_CHIP_LAYOUT, STUDIO_TOKENS } from "../src/admin/leadgen/studio-tokens";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import admin from "../src/admin/router";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, page } from "./helpers/x06-a2-sqlite";

const ctx = { sectionPublicId: null, quoteId: null, live: false };
const newSection = "/admin/leadgen/sections/new";

function declarations(css: string, selector: string): string {
  return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors!.split(",").some(s => s.trim().endsWith(selector)))
    .map(match => match[2]).join(";").replace(/\s/g, "");
}

function expectFit(element: MiniNode, title?: string) {
  expect(element.classList.contains("studio-chip-fit"), element.textContent).toBe(true);
  if (title !== undefined) expect(element.getAttribute("title")).toBe(title);
}

function mount(mod: StudioModule, document: MiniDocument, studio: object, fetch?: (url: string, init: RequestInit) => Promise<Response>) {
  const host = document.querySelector(`[data-studio-module="${mod.key}"]`)!;
  const register = (key: string, impl: { mount(el: MiniNode, api: object): void }) => {
    expect(key).toBe(mod.key);
    impl.mount(host, studio);
  };
  const window = { addEventListener() {}, __LG_INSPECTOR__: { module: register }, fetch, getComputedStyle: (el: MiniNode) => el.style };
  runInNewContext(mod.script, { document, window, setTimeout, clearTimeout });
  return host;
}

it("preserves the complete classic token set from a1019481", () => {
  const source = execFileSync("git", ["show", "a1019481:api/src/admin/leadgen/studio-tokens.ts"], {
    cwd: new URL("../", import.meta.url), encoding: "utf8",
  });
  const baseline = { exports: {} as { STUDIO_TOKENS: typeof STUDIO_TOKENS } };
  runInNewContext(transformSync(source, { loader: "ts", format: "cjs" }).code, { module: baseline });
  expect(STUDIO_TOKENS).toEqual(baseline.exports.STUDIO_TOKENS);
});

it("puts the outline badge in flow and gives chip rows and labels room to fit", () => {
  const document = miniDocument(outline.html(ctx));
  // Design: approved prototype #v-studio, top bar (tools/p10/checklists/D-01-topbar.json): the only Checks chip is the bar's (PLAN-P07 WI-01, WI-05).
  expect(document.querySelector("[data-outline-issue-chip]")).toBeNull();
  expect(declarations(outline.css, ".lg-editor-pubid")).toContain("position:static");
  const shared = declarations(outline.css + preview.css, ".studio-chip-fit");
  expect(shared).toContain("min-width:0");
  expect(shared).toContain("max-width:100%");
  expect(shared).toContain(`min-height:${STUDIO_CHIP_LAYOUT.minHeight}px`);
  expect(shared).toContain("overflow-wrap:anywhere");
  expect(declarations(outline.css, ".studio-outline-name")).toContain("text-overflow:ellipsis");
  for (const [css, selector] of [
    [outline.css, ".studio-outline header"],
    [preview.css, ".studio-preview-controls"],
    [preview.css, ".studio-preview-device"],
  ] as const) {
    const rules = declarations(css, selector);
    expect(rules, selector).toContain("flex-wrap:wrap");
    expect(rules, selector).toContain(`gap:${STUDIO_CHIP_LAYOUT.rowGap}px`);
  }
});

// Design: approved prototype #v-studio, top bar (tools/p10/checklists/D-01-topbar.json) and #v-preview (D-07-preview-overlay.json): ▶ Preview stands in
// the bar; Refresh, Open in a new tab and the Funnel picker stay in ⋯; Both, Phone, Desktop and Replay stand in the overlay, which is
// served closed with the page. "Edit on canvas" is gone: the canvas is always editable (PLAN-P07 WI-01 + WI-14a, INT §24.2).
it("fits every rendered preview action, including Retry", async () => {
  const db = createDb();
  try {
    const document = miniDocument(await page(db, newSection + "?inspector=2"));
    const bar = document.querySelector("[data-studio-topbar]")!;
    const named = (text: string, root: MiniNode | MiniDocument = document) => root.querySelectorAll("button").filter(el => el.textContent.trim() === text);
    // The overlay: what holds Replay together with the Both / Phone / Desktop switch.
    const [replay] = named("↻ Replay");
    expect(replay, "↻ Replay in the overlay").toBeTruthy();
    let overlay = replay!;
    while (overlay.parentNode && !named("Phone", overlay).length) overlay = overlay.parentNode;
    expect(overlay.querySelector("[data-studio-topbar]"), "the overlay stands outside the bar").toBeNull();
    const actions = [["▶ Preview", true], ["Refresh", true], ["New tab", true], ["Both", false], ["Phone", false], ["Desktop", false],
      ["↻ Replay", false], ["Retry", false]] as const;
    const previewControls = document.querySelector(".studio-preview-controls")!;
    expect(previewControls, "Preview controls").toBeTruthy();
    for (const [text, inBar] of actions) {
      const [found, ...more] = named(text, text === "Retry" ? previewControls : inBar ? bar : overlay), action = found!;
      if (text === "Retry") expect(action, "Preview owns Retry").toBe(previewControls.querySelector("[data-preview-retry]"));
      expect(action, text + (inBar ? " in the bar" : " in the overlay")).toBeTruthy();
      expect(more, text + " stands once").toEqual([]);
      expectFit(action);
      expect(action.getAttribute("title")?.trim(), text).toBeTruthy();
    }
    expect(named("Edit on canvas")).toEqual([]);
    expect(bar.querySelectorAll("button").filter(el => ["Both", "Phone", "Desktop"].includes(el.textContent.trim()))).toEqual([]);
    expect(document.querySelector(".studio-preview-in")).toBeNull();
    expect(bar.querySelectorAll(".builder-menu")).toHaveLength(1);
    const funnel = bar.querySelector(".builder-menu [data-preview-in]")!;
    expectFit(document.querySelector("[data-preview-in]")!);
    expectFit(funnel.closest("label")!);
    expectFit(document.querySelector("[data-preview-status]")!);
  } finally {
    db.close();
  }
});

it("moves the actual new-section badge above Outline and keeps complete part and issue labels", async () => {
  const db = createDb();
  try {
    const document = miniDocument(await page(db, newSection + "?inspector=2"));
    const header = document.querySelector("[data-studio-topbar]")!;
    expect(header.querySelectorAll(".builder-menu")).toHaveLength(1);
    for (const selector of ["[data-studio-mapping-badge]", "[data-studio-tools]"]) {
      expect(header.querySelector(".builder-menu " + selector), selector).toBeTruthy();
    }
    // Design: approved prototype #v-studio, top bar (tools/p10/checklists/D-01-topbar.json): ‹ Sections stands in the bar itself, first, not in ⋯.
    const back = header.querySelector(".studio-back")!;
    expect(back.closest(".builder-menu")).toBeNull();
    expect(header.all().indexOf(back)).toBeLessThan(header.all().indexOf(header.querySelector("#lg-section-name")!));
    expect(header.querySelector("[data-play-screen]")).toBeNull();
    // Design: proto-1280-studio.png and proto-375-studio.png draw nothing under the canvas. Play's new home is asserted in fbc-2-13-play-timing.test.ts.
    expect(document.querySelector(".builder-desk .studio-cell-canvas")).toBeTruthy();
    expect(document.querySelector(".builder-desk [data-play-screen]")).toBeNull();
    const groups = document.querySelector(".studio-funnel")!.children;
    expect(groups.map(group => group.querySelector("summary")!.textContent.trim())).toEqual([
      "◐Theme · Funnel theme", "→Flow and screens", "$Offers and checkout", "⇄Connections and events",
    ]);
    expect(groups.every(group => !group.hasAttribute("open"))).toBe(true);
    const styles = document.querySelector("style[data-studio-modules]")!.textContent;
    expect(styles.includes(outline.css) && styles.includes(preview.css)).toBe(true);
    const badge = document.querySelector(".lg-editor-pubid")!;
    const state = JSON.parse(document.getElementById("lg-section-data")!.textContent) as {
      public_id: null; content: LeadgenSectionContent;
    };
    const text = "A long part label that might need an ellipsis";
    const problem = "Review the answer " + "a".repeat(120);
    state.content.components.push(
      { type: "TextBlock", question_id: "note", props: { text, role: "heading" } },
      { type: "ImageCardAnswerGrid", question_id: "pictures", choices: ["A", "B", "C", "D"].map(label => ({ label, value: label, analytics_id: label })) },
    );
    const issues = [{ qid: "note", message: problem }];
    const listeners: Record<string, (detail?: unknown) => void> = {};
    const studio = { state: () => state, issues: () => issues, on(name: string, fn: (detail?: unknown) => void) { listeners[name] = fn; } };
    const root = mount(outline, document, studio);
    expect(document.querySelectorAll(".lg-editor-pubid")).toHaveLength(1);
    const panel = root.querySelector(".studio-outline")!;
    expect(panel.children[0]?.querySelector(".lg-editor-pubid")).toBe(badge);
    expectFit(badge, "New Section");
    expect(document.querySelector("[data-outline-issue-chip]")).toBeNull();
    const checks = document.querySelector("[data-studio-validation-chip]")!;
    // T119: a hint isn't counted; its whole sentence stands at its part, below.
    expectFit(checks, "Save to check");
    expect(checks.textContent.trim()).toBe("Checks");
    const row = root.querySelector('[data-outline-qid="note"]')!;
    expect(row.querySelector("[data-outline-handle]")!.textContent).toBe("T");
    const answers = root.querySelector('[data-outline-qid="pictures"]')!;
    expect(answers.querySelector("[data-outline-handle]")!.textContent).toBe("▦");
    expect(answers.querySelector("[data-outline-count]")!.textContent).toBe("· 4");
    expectFit(row.querySelector(".studio-outline-name")!, text);
    expectFit(row.querySelector("[data-outline-issue]")!, problem);
    // What stops the save is counted, with the whole sentence in the title.
    const at = state.content.components.findIndex(part => part.question_id === "note");
    listeners["save-refused"]!({ status: 400, fields: { [`content.components[${at}].props.text`]: "This text is too long" } });
    expectFit(checks, "1 issue");
    expect(checks.textContent.trim()).toBe("Checks (1)");
  } finally {
    db.close();
  }
});

it("fits the picture in both canvases and shrinks the device preview for a shorter draft", async () => {
  const db = createDb();
  try {
    const document = miniDocument(await page(db, newSection + "?inspector=2"));
    const editFrame = document.getElementById("lg-studio-canvas-frame")!;
    const editDoc = miniDocument(editFrame.getAttribute("srcdoc")!);
    const rootStyle = editDoc.documentElement.style;
    Object.assign(rootStyle, {
      setProperty(name: string, value: string) { rootStyle[name] = value; },
      removeProperty(name: string) { delete rootStyle[name]; },
    });
    // mini-dom renders the real documents but has no layout engine. Supply
    // the pane and device measurements consumed by the frame load handler.
    Object.assign(editFrame, { contentDocument: editDoc, offsetWidth: 1280 });
    editFrame.style.width = "1280px";
    Object.assign(editFrame.parentNode!, { clientWidth: 600 });
    Object.assign(editFrame.parentNode!.style, { paddingLeft: "24px", paddingRight: "24px" });
    Object.assign(editDoc.body!, { scrollHeight: 360 });
    const surface = document.querySelector(".studio-preview-surface")!;
    const frame = surface.querySelector("iframe")!;
    Object.assign(surface, { clientWidth: 312 });
    const viewportHeight = () => Number.parseFloat(frame.style.height || "600");
    Object.defineProperties(frame, {
      offsetWidth: { get: () => frame.getAttribute("data-device") === "desktop" ? 1280 : 390 },
      offsetHeight: { get: viewportHeight },
    });
    const state = {
      public_id: null, headline_text: "Your plan is ready",
      content: { components: [
        { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
        { type: "ImageBlock", question_id: "photo", props: { logoMediaId: "plan.jpg", alt: "Your plan" } },
      ] },
    };
    const bindings = env(db);
    const host = mount(preview, document, { state: () => state, on() {} },
      async (url, init) => admin.request(url, init, bindings));
    const editRegion = editDoc.getElementById("lg-studio-canvas-render")!;
    // S0, 24 December (REQUESTS 3344): the page is laid out at its real width and scaled into the pane, no longer squeezed to it.
    expect(rootStyle["--lg-studio-device-height"]).toBe("844px");
    expect(editRegion.style.maxWidth ?? "").toBe("");
    expect(editFrame.style.transform).toBe("translateX(-50%) scale(0.43125)"); // 552 / 1280
    expect(editFrame.style.width).toBe("1280px");
    await vi.waitFor(() => expect(frame.getAttribute("srcdoc")).toContain('<img class="lg-image-block-img"'));
    const previewDoc = miniDocument(frame.getAttribute("srcdoc")!);
    Object.defineProperty(previewDoc.body!, "scrollHeight", { get: () => Math.max(900, viewportHeight()) });
    Object.assign(frame, { contentDocument: previewDoc });
    frame.fire("load");
    expect(frame.style.height).toBe("900px");
    expect(surface.style.height).toBe("720px"); // 900 × 312 / 390
    expect(host.querySelector("[data-preview-in]")!.getAttribute("title")).toContain("Section only");

    // The Studio replaces the render region on every edit. Document-level
    // fitting must survive that replacement as well as later iframe loads.
    editFrame.fire("load");
    expect(editDoc.querySelectorAll("#studio-canvas-fit")).toHaveLength(1);
    editRegion.innerHTML = previewDoc.body!.innerHTML;
    for (const doc of [editDoc, previewDoc]) {
      expect(doc.querySelector("h1")?.textContent).toBe(state.headline_text);
      expect(doc.querySelector(".lg-question-card img")?.getAttribute("alt")).toBe("Your plan");
      const styles = doc.querySelectorAll("style").map(style => style.textContent).join("\n");
      expect(declarations(styles, ".lg-image-block-img")).toContain("max-width:100%");
    }

    state.content.components.pop();
    host.querySelector('[data-preview-device="desktop"]')!.click();
    await vi.waitFor(() => expect(frame.getAttribute("srcdoc")).toContain('class="lg-preview lg-preview-desktop"'));
    const shorter = miniDocument(frame.getAttribute("srcdoc")!);
    Object.defineProperty(shorter.body!, "scrollHeight", { get: () => Math.max(350, viewportHeight()) });
    Object.assign(frame, { contentDocument: shorter });
    frame.fire("load");
    expect(frame.style.height).toBe("600px");
    expect(surface.style.height).toBe("147px"); // ceil(600 × 312 / 1280)
  } finally {
    db.close();
  }
});

it("serves the byte-identical classic new-section page when the inspector is off", async () => {
  const db = createDb();
  try {
    const classic = Buffer.from(await page(db, newSection + "?inspector=1"));
    const golden = readFileSync(new URL("./fixtures/dyn-f-studio-golden.html", import.meta.url));
    expect(classic.equals(golden)).toBe(true);
  } finally {
    db.close();
  }
});
