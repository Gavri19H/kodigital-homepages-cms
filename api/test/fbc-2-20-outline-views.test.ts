import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { ANSWER_TOAST_TYPES } from "../src/admin/leadgen/studio/add-part";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { groups } from "../src/public/leadgen/dynamic/l2/after-answer";
import { L2_KEYS } from "../src/public/leadgen/dynamic/l2/shared/types";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
// FULL-Z2 (ruling M3, conductor 2026-12-11): an "Answer toast" row shows only under a question that has a message after
// an answer; every other question shows none. The committed prod fixture's Walk sections carry both kinds (Walk 01/04/22
// choice questions with messages; Walk 05 a choice question without one; Walk 13 height and Walk 40 text questions).
const prodSections = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
// The Walk sections store dyn settings (after_answer, answer_toast): the dyn lanes are on, as in production.
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
const toast = "part-answer-toast", popup = "part-popup";
const accepts = groups.find(group => group.key === L2_KEYS.afterAnswer)!.forTypes;

interface Client {
  studio: {
    state(): { content: LeadgenSectionContent };
    selected(): LeadgenComponentNode | null;
    select(qid: string): void;
  };
  openView(entry: string, record: object, target: { owner?: string }): void;
  changes(): unknown[];
  collectOwners(): unknown[];
}

function tree(nodes: LeadgenComponentNode[]): LeadgenComponentNode[] {
  return nodes.flatMap(node => [node, ...tree(node.children ?? [])]);
}

describe.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("L2-20 outline settings views", () => {
  let rows: LeadgenSectionRow[], walkRows: LeadgenSectionRow[], db: SqliteDb;
  beforeAll(() => {
    rows = JSON.parse(readFileSync(liveCopy, "utf8"));
    walkRows = JSON.parse(readFileSync(prodSections, "utf8"));
  });
  beforeEach(() => { db = createDb(); });
  afterEach(() => { db.close(); });

  async function open(id = 17, mode: "screen" | "popup" | null = null, from: "w0" | "walk" = "w0") {
    const row = (from === "walk" ? walkRows : rows).find(section => section.id === id)!;
    const stored = { ...row, display_mode: mode };
    const keys = Object.keys(stored);
    db.prepare(`INSERT INTO leadgen_sections (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...Object.values(stored));
    const rendered = miniDocument(await page(db, "/admin/leadgen/sections/" + row.public_id + "/edit?inspector=2"));
    // FULL-X11: the page's widget chunk file runs first, as in the browser (it also fills #lg-inspector-bootstrap).
    const chunk = await servedWidgetChunk(rendered, env(db));
    const document = miniDocument("<html><body></body></html>");
    // Keep the served panels this section can open. Mini-dom walks its entire tree for each query.
    // The Section's own view is one of them: it holds the name, headline and subtitle fields, which then come with [data-insp-root].
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const entries = new Set([toast, popup, "section-settings", ...tree(content.components).map(node => entryForNode(node))]);
    const inspector = rendered.querySelector("[data-insp-root]")!;
    for (const el of inspector.children) {
      const entry = el.getAttribute("data-insp-entry");
      if (entry && !entries.has(entry)) inspector.removeChild(el);
    }
    // Boot the shipped island with its outline, inspector, and section Save controls.
    for (const selector of ['[data-studio-module="outline"]', "#lg-studio-meta", "#lg-section-data", "#lg-inspector-bootstrap",
      "[data-insp-root]", "#lg-section-save", "#lg-section-name", "#lg-section-activity", "#lg-section-vertical",
      "#lg-section-headline", "#lg-section-subheadline", "[data-studio-dirty-indicator]",
      "[data-studio-maps-job-risk-banner]", "[data-studio-maps-banner]"]) {
      if (!document.querySelector(selector)) document.body!.appendChild(rendered.querySelector(selector)!);
    }
    const panel = (entry: string) => document.querySelector(`[data-insp-entry="${entry}"]`)!;
    // The engine inserts Back before the tabs. Supply mini-dom's missing insertion primitive.
    for (const entry of [toast, popup]) {
      const host = panel(entry);
      Object.assign(host, { insertBefore(node: MiniNode, reference: MiniNode | null) {
        if (!reference) return host.appendChild(node);
        node.parentNode?.removeChild(node);
        host.childNodes.splice(host.childNodes.indexOf(reference), 0, node);
        node.parentNode = host;
        return node;
      } });
    }
    // MiniNode bubbles events only. Run the real Save capture listeners first, as a native button does.
    const save = document.getElementById("lg-section-save")!;
    const capture = new EventTarget();
    const onButton = save.addEventListener.bind(save);
    Object.assign(save, { addEventListener(type: string, fn: Parameters<typeof onButton>[1], capturing?: boolean) {
      if (type === "click" && capturing) capture.addEventListener(type, fn as unknown as EventListener);
      else onButton(type, fn);
    } });
    function clickSave() {
      if (!save.disabled && capture.dispatchEvent(new Event("click", { cancelable: true }))) save.click();
    }
    const fetch = vi.fn((path: string, init?: RequestInit) => admin.request(path, init, env(db)));
    const client: Client = runInNewContext(chunk + "\n;" + SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__", {
      document, fetch, URLSearchParams, setTimeout() {}, clearTimeout() {},
      window: { document, location: { search: "?inspector=2" }, addEventListener() {} },
    });
    const outline = document.querySelector("[data-outline-parts]")!;
    const buttons = (name: string) => outline.querySelectorAll("button").filter(el => el.textContent === name);
    const owner = (button: MiniNode) => button.closest("ul")?.parentNode?.children[0]?.getAttribute("data-outline-qid");
    const openView = vi.spyOn(client, "openView");
    return { row, client, buttons, owner, outline, openView, panel, document, fetch, clickSave, save };
  }

  const hasMessage = (part: LeadgenComponentNode) => {
    const after = (part.props?.dyn as { after_answer?: { then?: string; messages?: Record<string, unknown> } } | undefined)?.after_answer;
    return (after?.then === "message_move" || after?.then === "message_stay") && Object.keys(after.messages ?? {}).length > 0;
  };

  it.each([84, 85, 81])("lists one Answer toast under each question with a message after an answer in Walk section %i", async id => {
    const ui = await open(id, null, "walk");
    const parts = tree(ui.client.studio.state().content.components);
    const expected = parts.filter(part => ANSWER_TOAST_TYPES.includes(part.type) && hasMessage(part));
    expect(expected.length).toBeGreaterThan(0);
    const buttons = ui.buttons("Answer toast");
    expect(buttons.map(ui.owner)).toEqual(expected.map(part => part.question_id));
    for (const button of buttons) {
      expect(button.tagName).toBe("BUTTON");
      expect(button.disabled).toBe(false);
      expect(button.getAttribute("tabindex")).not.toBe("-1");
      expect(button.classList.contains("studio-chip-fit")).toBe(true);
    }
    expect(ui.openView).not.toHaveBeenCalled();
  });

  it.each([71, 74, 100])("lists no Answer toast under a question without a message after an answer in Walk section %i", async id => {
    const ui = await open(id, null, "walk");
    const parts = tree(ui.client.studio.state().content.components);
    // Each of these screens has a question that takes an answer, and none of them has a message after it.
    expect(parts.some(part => accepts.includes(part.type))).toBe(true);
    expect(parts.some(hasMessage)).toBe(false);
    expect(ui.buttons("Answer toast")).toEqual([]);
    expect(ui.outline.querySelectorAll('[data-outline-view="part-answer-toast"]')).toHaveLength(0);
  });

  it.each([17, 43])("lists no Answer toast in W0 section %i (no question there has a message after an answer)", async id => {
    const ui = await open(id);
    expect(tree(ui.client.studio.state().content.components).some(part => accepts.includes(part.type))).toBe(true);
    expect(ui.buttons("Answer toast")).toEqual([]);
  });

  it("opens the clicked question once and Back restores its own panel", async () => {
    // Walk 01 motivation: another part is selected, then the message question's Answer toast row is clicked.
    const ui = await open(84, null, "walk");
    const parts = ui.client.studio.state().content.components;
    const second = parts.find(part => ANSWER_TOAST_TYPES.includes(part.type) && hasMessage(part));
    // The choice panel places its value chips with insertAdjacentElement, which mini-dom lacks: supply it for this test.
    const proto = Object.getPrototypeOf(ui.document.body!) as MiniNode & Record<string, unknown>;
    const had = Object.hasOwn(proto, "insertAdjacentElement");
    if (!had) Object.assign(proto, { insertAdjacentElement(this: MiniNode, where: string, node: MiniNode) {
      const parent = where === "afterbegin" || where === "beforeend" ? this : this.parentNode;
      if (!parent) return null;
      node.parentNode?.removeChild(node);
      const at = where === "afterbegin" ? 0 : where === "beforeend" ? parent.childNodes.length
        : parent.childNodes.indexOf(this) + (where === "afterend" ? 1 : 0);
      parent.childNodes.splice(at, 0, node);
      node.parentNode = parent;
      return node;
    } });
    onTestFinished(() => { if (!had) delete proto.insertAdjacentElement; });
    const first = parts.find(part => part.type === "Subheadline" && entryForNode(part));
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    ui.client.studio.select(first!.question_id);
    const button = ui.buttons("Answer toast").find(el => ui.owner(el) === second!.question_id);
    expect(button).toBeDefined();
    button!.click();
    expect(ui.openView).toHaveBeenCalledExactlyOnceWith(toast, second, {});
    expect(ui.openView.mock.calls[0]![1]).toBe(second);
    expect(ui.panel(toast).hidden).toBe(false);
    expect(ui.panel(entryForNode(second!)!).hidden).toBe(true);
    ui.panel(toast).querySelector("[data-insp-back]")!.click();
    expect(ui.client.studio.selected()).toBe(second);
    expect(ui.panel(entryForNode(second!)!).hidden).toBe(false);
    expect(ui.panel(toast).hidden).toBe(true);
    // Native buttons activate on Enter. MiniNode dispatches the key without its default click.
    button!.focus();
    expect(button!.fire("keydown", { key: "Enter" }).defaultPrevented).toBe(false);
    button!.click();
    expect(ui.openView).toHaveBeenCalledTimes(2);
    expect(ui.openView).toHaveBeenLastCalledWith(toast, second, {});
  });

  it("opens Pop-up from the first row of the current section with its section record", async () => {
    const ui = await open(17, "popup");
    const buttons = ui.buttons("Pop-up");
    expect(buttons).toHaveLength(1);
    const sectionList = ui.outline.querySelector("[data-outline-section]")!.querySelector("ul")!;
    expect(sectionList.children[0]!.querySelector("button")).toBe(buttons[0]);
    expect(buttons[0]!.classList.contains("studio-chip-fit")).toBe(true);
    buttons[0]!.click();
    expect(ui.openView).toHaveBeenCalledExactlyOnceWith(popup,
      expect.objectContaining({ display_mode: "popup", section_name: ui.row.section_name, answer_maps: [] }), { owner: "section" });
    expect(ui.openView.mock.calls[0]![1]).not.toHaveProperty("content");
    expect(ui.panel(popup).hidden).toBe(false);
  });

  it.each(["screen", null] as const)("omits Pop-up when the stored mode is %s", async mode => {
    expect((await open(17, mode)).buttons("Pop-up")).toHaveLength(0);
  });

  it.each(["Answer toast", "Pop-up"])("sends no changed path on an untouched %s Save and allows an actual edit", async name => {
    // The Answer toast row is on a question with a message (Walk 01 motivation); Pop-up on the W0 pop-up section.
    const ui = name === "Answer toast" ? await open(84, null, "walk") : await open(17, "popup");
    // A second editor saves a name after this one opens. An untouched panel must never send the stale name.
    db.prepare("UPDATE leadgen_sections SET section_name = ? WHERE id = ?").run("Renamed elsewhere", ui.row.id);
    const count = db.prepare("SELECT total_changes() AS writes");
    const before = count.get();
    ui.fetch.mockClear();
    const button = ui.buttons(name)[0];
    expect(button).toBeDefined();
    button!.click();
    expect(ui.client.changes()).toEqual([]);
    expect(ui.client.collectOwners()).toEqual([]);
    // R1-b2 ruling: an untouched Save is disabled and sends nothing.
    expect(ui.save.disabled).toBe(true);
    ui.clickSave();
    await new Promise(resolve => setImmediate(resolve));
    const writes = ui.fetch.mock.calls.filter(([, init]) => init?.method === "PATCH" || init?.method === "PUT");
    expect(writes.map(([path, init]) => [init?.method, path])).toEqual([]);
    expect(ui.client.changes()).toEqual([]);
    expect(JSON.stringify(ui.client.studio.state().content)).toBe(ui.row.content_json);
    expect(count.get()).toEqual(before);

    // R1-b2 ruling: the actual edit goes to a column the second editor did not save, so it
    // merges; an edit to their newer name is refused (dyn-r1-b2-studio-save-revision.test.ts).
    const field = ui.document.getElementById("lg-section-headline")!;
    field.value = "Headline here";
    field.fire("input");
    expect(ui.save.disabled).toBe(false);
    ui.clickSave();
    await vi.waitFor(() => expect(db.prepare("SELECT headline_text FROM leadgen_sections WHERE id = ?").get(ui.row.id))
      .toEqual({ headline_text: "Headline here" }));
    expect(db.prepare("SELECT section_name FROM leadgen_sections WHERE id = ?").get(ui.row.id))
      .toEqual({ section_name: "Renamed elsewhere" });
  });
});
