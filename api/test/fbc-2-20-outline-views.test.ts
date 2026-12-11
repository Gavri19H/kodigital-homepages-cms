import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { groups } from "../src/public/leadgen/dynamic/l2/after-answer";
import { L2_KEYS } from "../src/public/leadgen/dynamic/l2/shared/types";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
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
  let rows: LeadgenSectionRow[], db: SqliteDb;
  beforeAll(() => { rows = JSON.parse(readFileSync(liveCopy, "utf8")); });
  beforeEach(() => { db = createDb(); });
  afterEach(() => { db.close(); });

  async function open(id = 17, mode: "screen" | "popup" | null = null) {
    const row = rows.find(section => section.id === id)!;
    const stored = { ...row, display_mode: mode };
    const keys = Object.keys(stored);
    db.prepare(`INSERT INTO leadgen_sections (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...Object.values(stored));
    const rendered = miniDocument(await page(db, "/admin/leadgen/sections/" + row.public_id + "/edit?inspector=2"));
    // FULL-X11: the page's widget chunk file runs first, as in the browser (it also fills #lg-inspector-bootstrap).
    const chunk = await servedWidgetChunk(rendered, env(db));
    const document = miniDocument("<html><body></body></html>");
    // Keep the served panels this section can open. Mini-dom walks its entire tree for each query.
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const entries = new Set([toast, popup, ...tree(content.components).map(node => entryForNode(node))]);
    const inspector = rendered.querySelector("[data-insp-root]")!;
    for (const el of inspector.children) {
      const entry = el.getAttribute("data-insp-entry");
      if (entry && !entries.has(entry)) inspector.removeChild(el);
    }
    // Boot the shipped island with its outline, inspector, and section Save controls.
    for (const selector of ['[data-studio-module="outline"]', "#lg-studio-meta", "#lg-section-data", "#lg-inspector-bootstrap",
      "[data-insp-root]", "#lg-section-save", "#lg-section-name", "#lg-section-activity", "#lg-section-vertical",
      "#lg-section-headline", "#lg-section-subheadline", "[data-studio-dirty-indicator]"]) {
      document.body!.appendChild(rendered.querySelector(selector)!);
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

  it.each([17, 43])("lists one Answer toast under each accepting question in W0 section %i", async id => {
    const ui = await open(id);
    const expected = tree(ui.client.studio.state().content.components).filter(part => accepts.includes(part.type));
    expect(expected.length).toBeGreaterThan(1);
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

  it("opens the clicked question once and Back restores its own panel", async () => {
    const ui = await open();
    const [first, second] = ui.client.studio.state().content.components.filter(part => accepts.includes(part.type));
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
    const ui = await open(17, "popup");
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
