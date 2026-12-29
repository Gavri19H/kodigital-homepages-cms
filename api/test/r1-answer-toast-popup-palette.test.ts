import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec, toastViewOf } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { module as addPart, ANSWER_TOAST_BLOCKED, ANSWER_TOAST_TYPES, answerToastFor } from "../src/admin/leadgen/studio/add-part";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { __resetDynamicRegistryForTests, dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument, miniWindow } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

// Read-only production snapshot (quotes 16/17). Walk 01 motivation is approved render 01 (it shows a toast).
const snapshot = PROD_CONFIG_DIR + "/leadgen_sections.json";
type Row = { section_name: string; public_id: string; content_json: string | null; display_mode: string | null };
const rows: Row[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
const toast = "part-answer-toast";

function walkCopy(name: string) {
  const row = rows.find(item => item.section_name === name);
  if (!row) throw new Error(`${name} is missing from the snapshot`);
  const content = JSON.parse(row.content_json!) as { components: LeadgenComponentNode[] };
  const question = content.components.find(part => ANSWER_TOAST_TYPES.includes(part.type))!;
  const stored = JSON.parse(JSON.stringify((question.props!.dyn as Record<string, unknown>).after_answer));
  // The walk screen copy: the same screen with its toast taken off, as an operator starts from.
  delete (question.props!.dyn as Record<string, unknown>).after_answer;
  return { content, question, stored };
}

function mountPalette(section: object | null = null) {
  const document = miniDocument(addPart.html({ sectionPublicId: "walk", quoteId: 17, live: false }));
  const root = document.querySelector(".studio-parts")!;
  const listeners: Record<string, Array<() => void>> = {};
  let selected: LeadgenComponentNode | null = null;
  const studio = {
    selected: () => selected,
    select: vi.fn(),
    insert: vi.fn(),
    afterModelChange: vi.fn(() => (listeners.change ?? []).forEach(fn => fn())),
    on: (event: string, fn: () => void) => { (listeners[event] ??= []).push(fn); },
  };
  const openView = vi.fn();
  runInNewContext(addPart.script, {
    ...(section && { sectionProvider: { read: () => section } }),
    window: { __LG_INSPECTOR__: { openView, module: (_key: string, impl: { mount(root: MiniNode, api: object): void }) => impl.mount(root, studio) } },
    document,
  });
  const tile = () => root.querySelector('[data-part-groups] [data-part-id="part-answer-toast"]')!;
  return {
    popupTile: () => root.querySelector('[data-part-groups] [data-part-id="part-popup"]')!,
    studio, openView, tile, count: () => root.querySelector("[data-part-count]")!.textContent,
    pick(node: LeadgenComponentNode | null) { selected = node; (listeners.select ?? []).forEach(fn => fn()); },
  };
}

let l2Pack: string;
beforeAll(async () => { l2Pack = (await buildDynamicRuntime()).packs.l2!.js; });

// The visitor's l2 pack (the real built bundle) shows the toast after an answer.
function visitorToast(node: LeadgenComponentNode, value: string): string | null {
  const comp = toPublicComponent(node);
  const html = renderComponent(node, getFunnelDesign("default"));
  const document = miniDocument(`<html><head></head><body><div id="lg-funnel-root"><main class="lg-content">${html}</main></div></body></html>`);
  document.createElement = tag => {
    const el = new MiniNode(tag);
    return Object.defineProperty(el, "id", { get: () => el.getAttribute("id"), set: (id: string) => el.setAttribute("id", id) });
  };
  Object.assign(document.head!, { append: (el: MiniNode) => document.head!.appendChild(el) });
  const register = vi.fn<(lane: string, hooks: {
    boot(api: object): void; decorateComponent(c: PublicSectionComponent, host: MiniNode): void; answer(key: string, value: string): void;
  }) => void>();
  runInNewContext(l2Pack, {
    document, Element: MiniNode, setTimeout: () => 0, clearTimeout: () => undefined,
    getComputedStyle: () => ({ getPropertyValue: () => "", animationDuration: "0s" }),
    window: { __LG_DYN__: { register, c: () => undefined, vars: () => undefined }, matchMedia: () => ({ matches: false }) },
  });
  const hooks = register.mock.calls[0]![1];
  hooks.boot({ config: { sections: [{ components: [comp] }] }, current: () => 0, next: vi.fn(), answers: () => ({}) });
  hooks.decorateComponent(comp, document.querySelector(`[data-question-id="${comp.question_id}"]`)!);
  hooks.answer(comp.internal_field!, value);
  return document.querySelector("[data-l2-toast]")?.textContent ?? null;
}

describe.skipIf(!rows.length)("+ Answer toast on a walk screen copy", () => {
  it("is off until a Choice is selected, then stores a toast the validator accepts and the visitor sees", () => {
    const { content, question } = walkCopy("Walk 01 motivation");
    expect(question.type).toBe("IconCardAnswerGrid");
    const before = JSON.stringify(content);
    const ui = mountPalette();
    expect(ui.tile().getAttribute("aria-disabled")).toBe("true");
    ui.tile().click();
    expect(ui.studio.afterModelChange).not.toHaveBeenCalled();
    expect(ui.count()).toBe("Select a Choice, Picture answers, Yes / No or Multi-select question first.");
    // A headline is not a question with answers.
    ui.pick(content.components[0]!);
    expect(ui.tile().getAttribute("aria-disabled")).toBe("true");

    ui.pick(question);
    expect(ui.tile().getAttribute("aria-disabled")).toBe("false");
    ui.tile().click();
    expect(ui.studio.afterModelChange).toHaveBeenCalledTimes(1);
    expect(ui.studio.select).toHaveBeenCalledWith(question.question_id);
    expect(ui.openView).toHaveBeenCalledWith(toast, question, {});
    // One edit = one path: only props.dyn.after_answer is new; everything else is byte-identical.
    const after = JSON.parse(JSON.stringify(content));
    const added = (after.components.find((p: LeadgenComponentNode) => p.question_id === question.question_id).props.dyn);
    expect(added.after_answer).toEqual({
      then: "message_move", delay_ms: 1200, messages: {
        community: { text: "Walking with a community" }, gift_cards: { text: "Earning gift cards while I walk" },
        guidance: { text: "Personalized guidance" }, all: { text: "All of the above" },
      },
    });
    delete added.after_answer;
    expect(JSON.stringify(after)).toBe(before);
    expect(validateSectionContent(content).errors).toEqual([]);
    expect(toastViewOf(question)).toEqual({ questionId: question.question_id, answers: ["community", "gift_cards", "guidance", "all"] });
    expect(visitorToast(question, "gift_cards")).toBe("Earning gift cards while I walk");

    // A second click opens the same toast; it never rewrites it.
    ui.tile().click();
    expect(ui.studio.afterModelChange).toHaveBeenCalledTimes(1);
    expect(ui.openView).toHaveBeenCalledTimes(2);
  });

  it.each(["Walk 04 age", "Walk 22 primary_goal", "Walk 23 main_barrier", "Walk 28 commitment_check"])(
    "adds a valid toast the visitor sees on %s (approved toast screens)", name => {
      const { content, question } = walkCopy(name);
      const seed = answerToastFor(question, ANSWER_TOAST_TYPES);
      expect(seed).not.toBeNull();
      expect(seed).not.toBe("open");
      (question.props!.dyn as Record<string, unknown>).after_answer = (seed as { after_answer: unknown }).after_answer;
      expect(validateSectionContent(content).errors).toEqual([]);
      const first = question.choices![0]!;
      expect(visitorToast(question, String(first.value))).toBe(first.label);
    },
  );

  it("keeps a question that opens a pop-up or goes to a screen, and a multi-select stays on the screen", () => {
    const { question } = walkCopy("Walk 01 motivation");
    for (const then of ["popup", "go_to"]) {
      const node = { ...question, props: { ...question.props, dyn: { after_answer: { then } } } };
      expect(answerToastFor(node, ANSWER_TOAST_TYPES)).toBeNull();
      const ui = mountPalette();
      ui.pick(node);
      expect(ui.tile().getAttribute("aria-disabled")).toBe("true");
      ui.tile().click();
      expect(ui.count()).toBe(ANSWER_TOAST_BLOCKED);
      expect(ui.studio.afterModelChange).not.toHaveBeenCalled();
    }
    const multi = { ...question, type: "MultiChoiceCardGroup", answer_type: "array" } as LeadgenComponentNode;
    const seed = answerToastFor(multi, ANSWER_TOAST_TYPES) as { after_answer: Record<string, unknown> };
    expect(seed.after_answer.then).toBe("message_stay");
    expect(seed.after_answer).not.toHaveProperty("delay_ms");
    const moving = { ...question, props: { dyn: { after_answer: { then: "move_after", delay_ms: 700, icon: "tick" } } } };
    expect((answerToastFor(moving, ANSWER_TOAST_TYPES) as { after_answer: object }).after_answer)
      .toMatchObject({ then: "message_move", delay_ms: 700, icon: "tick" });
  });
});

interface Client {
  populate(entry: string, record: object, target?: object): void;
  records(owner: string, provider: { label: string; read(): object; write(): void }): void;
  collect<T>(record: T): { changed: boolean; record: T };
  changes(): { path: string }[];
  collectOwners(): unknown[];
}

describe.skipIf(!rows.length)("the Answer toast view is bound to the question's stored toast", () => {
  const bound = (id: string) => Object.entries(spec.bindings).some(([key, binding]) =>
    key === id || (binding.kind === "widget" && binding.covers.includes(id)));

  it("binds the message per answer, Then, the delay, the pop-up, its answers, the icon and the question", () => {
    for (const suffix of ["content/message-for-each-answer", "action/then", "action/move-on-after",
      "action/pop-up-when-open-a-pop-up", "action/only-after-these-answers", "style/icon",
      "content/after-an-answer-to", "content/advanced/part-id"]) {
      expect(bound(`${toast}/${suffix}`), suffix).toBe(true);
      expect(spec.pending).not.toContain(`${toast}/${suffix}`);
    }
    expect(spec.bindings[`${toast}/content/message-for-each-answer`]).toMatchObject({
      kind: "widget", widget: "dyn-group", owns: ["props.dyn.after_answer"], config: { groupKey: "after_answer" },
    });
  });

  it("opens the live walk toast with no write, and one icon pick writes only the icon", () => {
    const { content, question, stored } = walkCopy("Walk 01 motivation");
    (question.props!.dyn as Record<string, unknown>).after_answer = stored;
    const before = JSON.stringify(question);
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: 17, sectionPublicId: "walk" }, { entries: [toast] }));
    const client: Client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: miniWindow() });
    client.populate(toast, question);
    expect(document.querySelector(`[data-insp-entry="${toast}"]`)!.hidden).toBe(false);
    expect(client.changes()).toEqual([]);
    const untouched = client.collect(question);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(before);
    expect(client.collectOwners()).toEqual([]);

    const icon = document.querySelector(`[data-insp-control="${toast}/style/icon"]`)!;
    expect(icon.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("From the message");
    icon.querySelectorAll("button[data-insp-option]").find(b => b.getAttribute("data-insp-option") === "Tick")!.click();
    expect(client.changes().map(change => change.path)).toEqual(["props.dyn.after_answer.icon"]);
    const edited = client.collect(question);
    expect(edited.changed).toBe(true);
    const expected = JSON.parse(before);
    expected.props.dyn.after_answer.icon = "tick";
    expect(edited.record).toEqual(expected);
    const copy = { components: content.components.map(p => p.question_id === question.question_id ? edited.record : p) };
    expect(validateSectionContent(copy).errors).toEqual([]);
    expect(toPublicComponent(edited.record).dyn?.after_answer).toMatchObject({ icon: "tick" });
  });
});

describe.skipIf(!rows.length)("Pop-up inside a section in + Add part", () => {
  const popup = "part-popup";
  function walkSection(name: string) {
    const row = rows.find(item => item.section_name === name)!;
    return { public_id: row.public_id, display_mode: row.display_mode, content: JSON.parse(row.content_json!) };
  }

  it("is a button in the list in a quote, and opens the Pop-up view on a pop-up section", () => {
    const loader = walkSection("WF P5 loader_q1");
    expect(loader.display_mode).toBe("popup");
    const ui = mountPalette(loader);
    const tile = ui.popupTile();
    expect(tile.tagName.toLowerCase()).toBe("button");
    expect(tile.hasAttribute("href")).toBe(false);
    expect(tile.textContent).toBe("Pop-up");
    tile.click();
    expect(ui.openView).toHaveBeenCalledWith(popup, loader, { owner: "section" });
    expect(ui.studio.insert).not.toHaveBeenCalled();

    const screen = walkSection("Walk 01 motivation");
    const other = mountPalette(screen);
    other.popupTile().click();
    expect(other.openView).not.toHaveBeenCalled();
    expect(other.count()).toContain("Show as to Pop-up");
  });

  it("binds the theme's pop-up time and page behind; open = no write, one pick = one path the theme accepts", () => {
    for (const suffix of ["animation/takes", "animation/page-behind"]) {
      expect(spec.bindings[`${popup}/${suffix}`], suffix).toMatchObject({ kind: "scalar", owner: "theme" });
      expect(spec.pending).not.toContain(`${popup}/${suffix}`);
    }
    const loader = walkSection("WF P5 loader_q1");
    const section = { ...loader, display_mode: "popup" };
    expect(dynSectionFields().find(f => f.key === "display_mode")!.validate(section.display_mode)).toEqual([]);
    expect(validateSectionContent(section.content).errors).toEqual([]);
    const theme = {
      id: "thm_walk", name: "Walk",
      roles: { brand_primary: "#163453", accent: "#389AFF", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424", success: "#0E7C3A", error: "#B23A2C" },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      dyn: { popups: { shape: "card" } },
    };
    const themeBefore = JSON.stringify(theme);
    const sectionBefore = JSON.stringify(section);
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: 17, sectionPublicId: section.public_id }, { entries: [popup] }));
    const client: Client = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: miniWindow() });
    client.records("theme", { label: "Theme", read: () => theme, write: vi.fn() });
    client.populate(popup, section, { owner: "section" });
    expect(client.changes()).toEqual([]);
    expect(client.collect(section).changed).toBe(false);
    expect(client.collectOwners()).toEqual([]);

    const behind = document.querySelector(`[data-insp-control="${popup}/animation/page-behind"]`)!;
    expect(behind.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Dims");
    behind.querySelectorAll("button[data-insp-option]").find(b => b.getAttribute("data-insp-option") === "Dims and blurs")!.click();
    expect(client.changes().map(change => change.path)).toEqual(["dyn.popups.page_behind"]);
    const owners = client.collectOwners() as { owner: string; record: typeof theme & { dyn: { popups: Record<string, unknown> } }; paths: string[] }[];
    expect(owners).toHaveLength(1);
    expect(owners[0]).toMatchObject({ owner: "theme", paths: ["dyn.popups.page_behind"] });
    expect(owners[0]!.record.dyn.popups).toEqual({ shape: "card", page_behind: "dims_blurs" });
    expect(popupsThemeGroup.validate(owners[0]!.record.dyn.popups)).toEqual([]);
    // The visitor's theme sheet carries it.
    expect(dynThemeCss(owners[0]!.record as never)).toContain("--lg-dyn-popups-page-behind:dims_blurs");
    expect(client.collect(section).changed).toBe(false);
    expect(JSON.stringify(section)).toBe(sectionBefore);
    expect(JSON.stringify(theme)).toBe(themeBefore);
  });
});
