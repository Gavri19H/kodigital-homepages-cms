// N-8: every pop-up trigger (Tries to leave, Presses back, ...) can carry an "Only when" condition,
// e.g. not once "Exit discount claimed" is Yes. Runtime runs the shipped L7 packs; the admin part
// drives the real quote editor page and its Pop-ups tab script.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as popups from "../src/public/leadgen/dynamic/l7";
import { projectPopups, validatePopups, type PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { EXIT_CLAIMED_FIELD } from "../src/public/leadgen/dynamic/l9/rules";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ACTION_CLOSE_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynRuleFieldProvider,
} from "../src/public/leadgen/dynamic/registry";
import type { LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { panelNote } from "../src/admin/leadgen/studio/messages";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const paywall = "offer-screen";
const exitOffer = "exit-popup";
const notClaimed = { when: EXIT_CLAIMED_FIELD, op: "eq", value: "no" };

async function visit(rules: PopupRule[], claimed: { value: string }) {
  const ids = ["welcome", paywall, exitOffer];
  const sections: LgSectionConfig[] = ids.map((id, i) => ({
    section_public_id: id, section_index: i, headline: id, continue_mode: "button",
    section_mapping_version: 1, address_validation_enabled: false, answer_mapping_version: "1", components: [],
    ...(i === 2 ? { display_mode: "popup" } : {}),
  }));
  const current = 1;
  const markup = ids.map((id, i) =>
    `<section data-lg-section data-lg-section-id="${id}" data-lg-index="${i}"${i === current ? "" : " hidden"}></section>`).join("");
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main></body></html>`), {
    createComment: () => new MiniNode("#comment", 8),
  });
  document.readyState = "loading";
  document.createElement = tag => {
    const el = new MiniNode(tag);
    return Object.assign(el, { remove: () => el.parentNode?.removeChild(el) });
  };
  document.addEventListener = document.root.addEventListener.bind(document.root);
  Object.assign(document, { removeEventListener: document.root.removeEventListener.bind(document.root) });
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    const at = root.childNodes.indexOf(old);
    root.childNodes.splice(at, 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  const elements = root.querySelectorAll("[data-lg-section]");
  const events = new MiniNode("window");
  const history = { state: null as unknown, pushState: vi.fn((state: unknown) => { history.state = state; }), back: vi.fn() };
  const values = new Map<string, string>();
  const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: () => {} };
  const context = createContext({
    document, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String }, Date, history, localStorage: storage,
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" || query === "(hover: hover) and (pointer: fine)" }),
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, console: { warn: vi.fn() },
  });
  context.window = context;
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  runtime.emit = vi.fn();
  // The page fact a Checkout lane answers for "Exit discount claimed".
  runtime.register("l9-memory", { ruleValue: (id: string) => id === EXIT_CLAIMED_FIELD ? claimed.value : undefined });
  const engine = {
    config: { sections, quote_id: "quote", dyn: { quote: { popups: { rules } } } },
    current: () => current, sectionEl: (index: number) => elements[index], answers: () => ({}), next: vi.fn(),
  } as unknown as LgDynEngineApi;
  runInContext(LG_DYN_PACKS.l7!.js, context);
  runInContext(LG_DYN_PACKS["l7-triggers"]!.js, context);
  runtime.c("boot", engine);
  events.addEventListener("popstate", () => runtime.c("back"));
  await vi.advanceTimersByTimeAsync(0);
  const browserBack = async () => {
    history.state = null;
    for (const listener of (events.listeners.get("popstate") ?? []).slice()) {
      listener({ type: "popstate", state: null, target: events } as unknown as MiniEvent);
      await Promise.resolve();
    }
    await vi.advanceTimersByTimeAsync(0);
  };
  const visiblePopup = () => {
    const popup = root.querySelector("[data-lg-dyn-popup-open]")?.querySelector("[data-lg-section]");
    return popup && !popup.closest("[hidden]") ? popup.getAttribute("data-lg-section-id") : null;
  };
  const leaveTop = () => document.root.fire("mouseleave", { clientY: 0 } as Partial<MiniEvent>);
  const close = () => runtime.actions[ACTION_CLOSE_POPUP]!({});
  return { runtime, history, browserBack, visiblePopup, leaveTop, close };
}

describe("N-8 pop-up Only when at run time (shipped L7 packs)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const rule = (trigger: PopupRule["trigger"], show_when?: unknown): PopupRule =>
    ({ id: "exit", popup: exitOffer, where: [paywall], once: false, trigger, ...(show_when ? { show_when } : {}) });

  it("Presses back opens the exit offer only while the exit discount is not claimed, then lets the visitor leave", async () => {
    const claimed = { value: "no" };
    const h = await visit([rule({ kind: "back_press" }, notClaimed)], claimed);
    await h.browserBack();
    expect(h.visiblePopup()).toBe(exitOffer);
    h.close();
    claimed.value = "yes";
    await h.browserBack();
    expect(h.visiblePopup()).toBeNull();
    // The back press was not consumed: the guard steps the browser back.
    expect(h.history.back).toHaveBeenCalledTimes(1);
  });

  it("Tries to leave and Time on a screen respect Only when at the moment they fire", async () => {
    const claimed = { value: "yes" };
    const h = await visit([rule({ kind: "leave_pointer" }, notClaimed),
      { ...rule({ kind: "time_on_screen", seconds: 2 }, notClaimed), id: "timed" }], claimed);
    h.leaveTop();
    expect(h.visiblePopup()).toBeNull();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.visiblePopup()).toBeNull();
    claimed.value = "no";
    h.leaveTop();
    expect(h.visiblePopup()).toBe(exitOffer);
  });

  it("A rule without Only when opens as before", async () => {
    const h = await visit([rule({ kind: "back_press" })], { value: "yes" });
    await h.browserBack();
    expect(h.visiblePopup()).toBe(exitOffer);
  });
});

describe("N-8 pop-up rule storage", () => {
  const base = { id: "exit", popup: "lgs_01J9W5TBHJ2WVSVKBK3X9W3N9C", trigger: { kind: "back_press" }, where: [], once: false };
  it("keeps a rule without Only when byte-identical and stores a picked condition", () => {
    expect(JSON.stringify(projectPopups({ rules: [base] }))).toBe(JSON.stringify({ rules: [base] }));
    expect(projectPopups({ rules: [{ ...base, show_when: notClaimed }] }).rules[0]).toEqual({ ...base, show_when: notClaimed });
    expect(validatePopups({ rules: [{ ...base, show_when: "exit claimed" }] }).map(issue => issue.code)).toEqual(["invalid_show_when"]);
  });
});

const quoteId = 17;
const publicId = mintPublicId("quote");
const popup = mintPublicId("section");
const settingsUrl = "/api/admin/leadgen/dyn/l7/settings?quote=" + publicId;

function change(control: MiniNode, value: string) {
  control.value = value;
  control.fire("change");
}

function editorDocument(html: string) {
  const document = miniDocument(html);
  const createElement = document.createElement;
  const withDispatch = (node: MiniNode) => Object.assign(node, {
    dispatchEvent(event: { type: string; detail?: unknown }) { return !node.fire(event.type, event).defaultPrevented; },
  });
  document.root.all().forEach(withDispatch);
  return Object.assign(document, {
    createElement: (tag: string) => withDispatch(createElement(tag)),
    createEvent: () => ({
      type: "", detail: undefined as unknown,
      initEvent(type: string) { this.type = type; },
      initCustomEvent(type: string, _b: boolean, _c: boolean, detail: unknown) { this.type = type; this.detail = detail; },
    }),
  });
}

describe("N-8 Pop-ups tab Only when control (real quote editor page)", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;

  beforeEach(async () => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, popups]);
    registerDynRuleFieldProvider({ lane: "l9", fields: async () => [{
      internal_field: EXIT_CLAIMED_FIELD, label: "Exit discount claimed", group: "visitor",
      choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
      stored_choices: [{ stored: "yes", label: "Yes" }, { stored: "no", label: "No" }],
    }] });
    const db = bindings.DB;
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Quote', 'quote_funnel', '[]')")
      .bind(quoteId, publicId).run();
    await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, ?, ?, 'Funnel')")
      .bind(mintPublicId("funnel"), quoteId).run();
    await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)")
      .bind(mintPublicId("funnel_variant")).run();
    for (const [section, mode, variant, owner] of [[mintPublicId("section"), null, null, quoteId], [popup, "popup", 1, null]] as const) {
      await db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
        VALUES (?, 'Section', 'quote_funnel', 'life', 'Details', ?, ?)`).bind(section, JSON.stringify({ components: [] }), mode).run();
      await db.prepare(`INSERT INTO leadgen_funnel_variant_sections (section_id, variant_id, quote_id, position)
        SELECT id, ?, ?, 0 FROM leadgen_sections WHERE public_id = ?`).bind(variant, owner, section).run();
    }
  });
  afterEach(() => {
    sqlite.close();
    __resetDynamicRegistryForTests();
  });

  const request = (url: string, init?: RequestInit) => admin.request(url, init, bindings);
  async function openTab() {
    const html = await (await request("/admin/leadgen/quotes/" + publicId + "/edit")).text();
    const document = editorDocument(html);
    const panel = document.querySelector('[data-panel="dyn-popups"]')!;
    panel.hidden = false;
    runInNewContext(RULES_BUILDER_SCRIPT + popupsQuoteTab.script!, { document, window: { __studio: { messages: { panelNote } } }, fetch: vi.fn(request) });
    // T354.1.1 and T354.4.1 The add action follows the list. Confirmed pop-up saves use the page’s success line.
    const save = panel.querySelector("[data-l7-save]")!;
    // Loaded once the rule fields are on (INT-F10: Save itself stays off until a change).
    await vi.waitFor(() => expect(save.closest("[data-l7-quote]")!.querySelector("[data-l7-fields]")!.disabled).toBe(false));
    const saveRules = async () => {
      save.click();
      await vi.waitFor(() => expect(panel.querySelector("[data-l7-status]")!.textContent).toBe("Saved."));
      const body = await (await request(settingsUrl)).json() as { rules: PopupRule[] };
      return body.rules;
    };
    return { panel, box: panel.querySelector("#lg-l7-cond")!, saveRules, rows: () => panel.querySelectorAll("[data-l7-rule]") };
  }

  it("picks Only when for Presses back from the field list, saves it, shows it after reload and clears it with Always", async () => {
    let ui = await openTab();
    ui.panel.querySelectorAll("button").find(b => b.textContent === "+ Add pop-up rule")!.click();
    let row = ui.rows()[0]!;
    change(row.querySelector('[name="popup"]')!, popup);
    change(row.querySelector('[name="kind"]')!, "back_press");
    expect(row.querySelector("[data-l7-show-summary]")!.textContent).toBe("Always");
    row.querySelector("[data-l7-show-set]")!.click();
    expect(ui.box.hidden).toBe(false);
    if (!ui.box.querySelector(".lg-rb-field")) ui.box.querySelectorAll("button").find(b => /add condition/i.test(b.textContent))!.click();
    const field = ui.box.querySelector(".lg-rb-field")!;
    // Picked, never typed: the field comes from the quote's list.
    expect(field.querySelectorAll("option").map(o => o.textContent)).toContain("Exit discount claimed");
    change(field, EXIT_CLAIMED_FIELD);
    change(ui.box.querySelector(".lg-rb-op")!, "eq");
    const answer = ui.box.querySelector(".lg-rb-answer")!;
    change(answer, answer.querySelectorAll("option").find(o => o.textContent === "No")!.value);
    const [saved] = await ui.saveRules();
    expect(saved).toMatchObject({ popup, trigger: { kind: "back_press" }, show_when: notClaimed });

    ui = await openTab();
    row = ui.rows()[0]!;
    expect(row.querySelector("[data-l7-show-summary]")!.textContent).toContain("Exit discount claimed");
    expect(row.querySelector("[data-l7-show-clear]")!.hidden).toBe(false);
    row.querySelector("[data-l7-show-clear]")!.click();
    expect(row.querySelector("[data-l7-show-summary]")!.textContent).toBe("Always");
    expect((await ui.saveRules())[0]).not.toHaveProperty("show_when");
  });

  it("offers no Only when for a button-only pop-up", async () => {
    const ui = await openTab();
    ui.panel.querySelectorAll("button").find(b => b.textContent === "+ Add pop-up rule")!.click();
    const row = ui.rows()[0]!;
    change(row.querySelector('[name="kind"]')!, "manual");
    expect(row.querySelector("[data-l7-show-set]")).toBeNull();
  });
});
