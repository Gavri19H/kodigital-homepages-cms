import { ok } from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { resolveActivatedFunnelByVariant, resolvePagePlan } from "../src/public/leadgen/resolver";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const site = "popup-pickers";
const quote = mintPublicId("quote");
const variant = mintPublicId("funnel_variant");
const screen = mintPublicId("section");
const terms = mintPublicId("section");
let sqlite: SqliteDb;

beforeEach(() => {
  ensureDynamicRegistered();
  sqlite = createDb("0084");
  addSite(sqlite, site, "Pop-up pickers", "finance");
  sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Walk', 'quote_funnel', '[]', 'active')`).run(quote);
  sqlite.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (1, ?, 1, 'Walk', 'active')`).run(mintPublicId("funnel"));
  sqlite.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(variant);
  const section = sqlite.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, headline_text, display_mode, activity, vertical, content_json)
    VALUES (?, ?, ?, ?, ?, 'quote_funnel', 'life', '{"components":[]}')`);
  section.run(1, screen, "Welcome", "Welcome", null);
  section.run(2, terms, "Terms", "Terms of service", "popup");
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();
});
afterEach(() => sqlite.close());

// Use each inspector's real HTML, change handlers and collector. Only its fetch
// transport is replaced: the request runs through the admin router against SQLite.
async function openPickers() {
  const button: LeadgenComponentNode = { type: "ContinueButton", question_id: "open", props: { label: "Read terms" } };
  const text: LeadgenComponentNode = { type: "TextBlock", question_id: "terms-link", props: { role: "body", text: "Terms" } };
  const answer: LeadgenComponentNode = { type: "TwoButtonYesNo", question_id: "consent", question_key: "agree",
    internal_field: "field_agree", answer_type: "boolean" };
  const components = [button, text, answer];
  const groups = ["button_action", "linked_words", "after_answer"].map(key => dynInspectorGroups().find(g => g.key === key)!);
  const document = miniDocument("<body>" + groups.map(g => `<div id="${g.key}">${g.html()}</div>`).join("") + "</body>");
  type Inspector = { populate(node: LeadgenComponentNode, root: MiniNode): void; collect(node: LeadgenComponentNode, root: MiniNode): void };
  const handlers = new Map<string, Inspector>();
  const sandbox = createContext({
    document, Event, URL, URLSearchParams, state: { content: { components }, continue_mode: "button" },
    walkTree: (nodes: LeadgenComponentNode[], _depth: number, visit: (n: LeadgenComponentNode) => void) => nodes.forEach(visit),
    window: { location: { search: "?quote_id=" + quote }, __LG_STUDIO_DYN__: {
      group: (key: string, inspector: Inspector) => handlers.set(key, inspector),
    } },
    fetch: async (path: string) => {
      const { json, status } = await call(sqlite, "GET", path);
      return Response.json(json, { status });
    },
  });
  const find = (selector: string) => { const el = document.querySelector(selector); ok(el, selector); return el; };
  const copyField = find('[data-l4="copy-text"]');
  Object.assign(copyField, { dispatchEvent: (event: Event) => copyField.fire(event.type) });
  const collectors = groups.map((group, i) => {
    runInContext("(function () {" + group.script + "\n}())", sandbox);
    const inspector = handlers.get(group.key)!;
    const root = document.getElementById(group.key)!;
    inspector.populate(components[i]!, root);
    const collect = () => inspector.collect(components[i]!, root);
    root.addEventListener("change", collect);
    return collect;
  });
  function choose(selector: string, value: string) {
    const field = find(selector);
    field.value = value;
    field.fire("change");
  }
  choose('[data-l4="action"]', "popup_open");
  find('[data-l2="link-add"]').click();
  choose('[data-l2="link-words"]', "Terms");
  choose('[data-l2="link-kind"]', "popup");
  choose('[data-l2="after-then"]', "popup");
  await setImmediate();
  return {
    components,
    selects: ['[data-l4="popup"]', '[data-l2="link-popup"]', '[data-l2="after-popup"]'].map(find),
    notes: ["[data-l4-list-note]", '[data-l2="link-popup-note"]', '[data-l2="after-popup-note"]'].map(find),
    save: () => collectors.forEach(collect => collect()),
  };
}

it("tells the operator how to attach a pop-up in all three empty lists", async () => {
  const { selects, notes } = await openPickers();
  for (const select of selects) expect(select.children.map(option => option.value)).toEqual([""]);
  for (const note of notes) {
    expect.soft(note.hidden).toBe(false);
    expect.soft(note.textContent).toMatch(/attach a pop-up/i);
    expect.soft(note.textContent).toMatch(/Quote [>\u203a] Pop-ups/);
    expect.soft(note.textContent).toContain('"Only from a button or a linked word"');
  }
});

// The runtime moves the delivered section into a dialog, and wraps the linked
// text with a DOM Range. Supply those browser primitives on the suite's mini-DOM.
function visitorDocument(html: string) {
  const doc = miniDocument(html);
  class VisitorNode extends MiniNode {
    override get id() { return super.id; }
    override set id(value: string) { this.setAttribute("id", value); }
    get dataset() { return { lgDyn: this.getAttribute("data-lg-dyn") }; }
    override get ownerDocument() { return doc; }
    get parentElement() { return this.parentNode; }
    get data() { return this.text; }
    append(child: MiniNode) { this.appendChild(child); }
    override remove() { this.parentNode?.removeChild(this); }
    override contains(child: MiniNode | null): boolean {
      for (let n = child; n; n = n.parentNode) if (n === this) return true;
      return false;
    }
    replaceChild(child: MiniNode, old: MiniNode) {
      const index = this.childNodes.indexOf(old);
      ok(index >= 0);
      child.parentNode?.removeChild(child);
      this.childNodes.splice(index, 1, child);
      child.parentNode = this;
      old.parentNode = null;
      return old;
    }
  }
  const wire = (node: MiniNode) => Object.setPrototypeOf(node, VisitorNode.prototype);
  [doc.root, ...doc.root.all()].forEach(wire);
  doc.createElement = tag => new VisitorNode(tag);
  return Object.assign(doc, {
    referrer: "",
    createComment: () => new VisitorNode("#comment", 8),
    createTreeWalker(root: MiniNode) {
      const nodes = [root, ...root.all()].flatMap(n => n.childNodes.filter(c => c.nodeType === 3));
      const text = nodes.map(wire).values();
      return { nextNode: () => text.next().value ?? null };
    },
    createRange() {
      let parent: MiniNode, start: number, end: number;
      return {
        setStartBefore(node: MiniNode) { parent = node.parentNode!; start = parent.childNodes.indexOf(node); },
        setEndAfter(node: MiniNode) { end = parent.childNodes.indexOf(node) + 1; },
        extractContents() {
          const fragment = doc.createDocumentFragment();
          for (const child of parent.childNodes.slice(start, end)) fragment.appendChild(child);
          return fragment;
        },
        insertNode(node: MiniNode) { parent.childNodes.splice(start, 0, node); node.parentNode = parent; },
      };
    },
  });
}

it("opens an unplaced L7 manual-rule pop-up from the selected button, linked word and answer", async () => {
  await markNewerEngine(sqlite, 1); // CR-S2-8: pop-up rules (quote pop-up settings) are a newer-engine feature
  const rule = { id: "terms", popup: terms, trigger: { kind: "manual" }, once: false, where: [] };
  expect(await call(sqlite, "PUT", "/api/admin/leadgen/dyn/l7/settings?quote=" + quote, { rules: [rule] }))
    .toMatchObject({ status: 200, json: { saved: true } });
  const ui = await openPickers();
  expect(ui.notes.map(note => note.hidden)).toEqual([true, true, true]);
  for (const select of ui.selects) {
    expect(select.children.map(o => [o.value, o.textContent])).toEqual([["", "Choose a pop-up"], [terms, "Terms"]]);
    select.value = select.children[1]!.value;
    select.fire("change");
  }
  ui.save();
  const saved = await call(sqlite, "PATCH", "/api/admin/leadgen/sections/" + screen, { content: { components: ui.components } });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, slug, enabled) VALUES (?, 1, 'walk', 1)").run(site);

  const resolved = await resolveActivatedFunnelByVariant(env(sqlite), site, variant);
  ok(resolved);
  const plan = resolvePagePlan(resolved.pages!, { hour: 12, weekday: 1 }, "test-visit");
  expect(plan.winners.map(w => w.section_public_id)).toEqual([screen]);
  expect(resolved.popups?.map(p => p.section.public_id)).toEqual([terms]);
  const design = getFunnelDesign("default");
  const config = buildPublicConfig(resolved, design);
  expect(config.dyn?.quote?.popups).toEqual({ rules: [rule] });
  const markup = renderVariantSectionsHtml([...resolved.sections, ...resolved.popups!], design, null);
  const document = visitorDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "loading";
  const window = Object.assign(new EventTarget(), {
    __LG_ATTEMPT_P__: { vid: variant, p: Promise.resolve({ funnel_attempt_id: "visit", page_plan: plan.winners }) },
    location: new URL("https://walk.example/lg/walk"), crypto, matchMedia: () => ({ matches: true }), setTimeout, clearTimeout,
  });
  const dispatchEvent = vi.fn();
  const sandbox = createContext({
    document, window, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, NodeFilter: { SHOW_TEXT: 4 },
    CSS: { escape: String }, Event, CustomEvent, URL, URLSearchParams, location: window.location,
    navigator: { sendBeacon: () => true }, Blob,
    setTimeout, clearTimeout, queueMicrotask, dispatchEvent, addEventListener: vi.fn(), getComputedStyle: () => ({ getPropertyValue: () => "" }),
    console: { warn: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  const packs = packsFor(config);
  for (const key of [...packs.first, ...packs.later]) runInContext(LG_DYN_PACKS[key]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await setImmediate();
  const delivered = document.querySelector(`[data-lg-section-id="${terms}"]`)!;
  for (const [selector, source] of [
    ['button[data-question-id="open"]', "button"], ['button[data-l2-link]', "link"], ['button[data-lg-choice="true"]', "answer"],
  ] as const) {
    expect(delivered.hidden).toBe(true);
    const control = document.querySelector(selector);
    ok(control, selector);
    control.click();
    await setImmediate();
    expect(delivered.hidden, source).toBe(false);
    expect(delivered.parentNode).toBe(document.querySelector('[role="dialog"][data-lg-dyn-popup-open]'));
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: "popup_shown", detail: expect.objectContaining({ popup: terms, source }),
    }));
    delivered.querySelector("[data-lg-dyn-popup-x]")!.click();
  }
});
