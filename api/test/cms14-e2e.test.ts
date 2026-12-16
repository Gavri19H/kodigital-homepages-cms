// #14 J3: the funnel setting "Show earlier answers in later boxes" end to end. The real
// buildPublicConfig → packsFor → renderVariantSectionsHtml → the GENERATED add-on engine plus
// every pack packsFor names, on a ZIP screen whose part also shows its town (so l1-inputs and
// l1-prior both ask for the same ZIP).
import { webcrypto } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const zip: LeadgenComponentNode = {
  type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "addr_zip", answer_type: "string",
  props: {
    label: "ZIP", dyn: { zip_town: { show_town_under: true } },
    maps: { enabled: true, jobs: { validate: true }, fills: { city: "addr_city", state: "addr_state" } },
  },
};
const email = (id: string): LeadgenComponentNode => ({
  type: "EmailInputQuestion", question_id: id, internal_field: "email", answer_type: "string", props: { label: "Email" },
});
const address: LeadgenComponentNode = {
  type: "AddressAutocompleteQuestion", question_id: "q_addr", internal_field: "addr", answer_type: "string",
  props: { label: "Address" },
};
const proceed = (id: string): LeadgenComponentNode => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const screens = [[zip, email("q_email1"), proceed("next1")], [address, email("q_email2"), proceed("next2")]];

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function build(setting: number | undefined) {
  const resolved = makeResolved(screens.map((_, i) => ({ public_id: "lgs_screen_" + i, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  if (setting !== undefined) Object.assign(resolved.funnel, { show_prior_answers: setting });
  screens.forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components }), continue_mode: "button", headline_text: "", subheadline_text: null,
  }));
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  return { config, markup: renderVariantSectionsHtml(resolved.sections, design, null), packs: packsFor(config) };
}

async function visit(setting: number | undefined) {
  const { config, markup, packs } = build(setting);
  const document = miniDocument(`<html lang="en"><head></head><body>
    <main id="lg-funnel-root" data-lg-preview="1">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "loading";
  const head = document.head!;
  Object.assign(head, { append: (node: MiniNode) => head.appendChild(node) });
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = createElement(tag);
    Object.defineProperty(node, "id", { get: () => node.getAttribute("id") || "", set: (v: string) => node.setAttribute("id", v) });
    return node;
  };
  for (const el of document.root.all()) {
    Object.assign(el, {
      ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
      contains: (child: MiniNode) => el === child || el.all().includes(child),
      replaceChild(next: MiniNode, old: MiniNode) {
        const index = el.childNodes.indexOf(old);
        el.removeChild(old);
        el.childNodes.splice(index, 0, next);
        next.parentNode = el;
      },
      // MiniNode lacks dispatchEvent and the native sibling insertion the town line uses.
      dispatchEvent(event: Event) { el.fire(event.type); return true; },
      after(line: MiniNode) {
        const parent = el.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, line);
        line.parentNode = parent;
      },
    });
  }
  const timers = new Map<number, () => void>();
  let timerId = 0;
  const fetches: string[] = [];
  const fetch = vi.fn(async (url: string) => {
    fetches.push(url);
    return url === "/lg/dyn/l1/zip-town?zip=10001"
      ? Response.json({ city: "New York", state: "NY" })
      : Response.json({}, { status: 404 });
  });
  const window = Object.assign(new EventTarget(), {
    location: new URL("https://example.test/lg/target"), crypto: webcrypto, history: { replaceState() {}, pushState() {} },
  }) as EventTarget & { location: URL; __LG_ENGINE__?: { getAnswers(): Record<string, unknown> } };
  const sandbox = createContext({
    window, document, location: window.location, crypto: webcrypto, navigator: { userAgent: "test", language: "en" },
    Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, HTMLSelectElement: MiniNode,
    CSS: { escape: String }, URL, URLSearchParams, TextEncoder, Event, CustomEvent, console, queueMicrotask, fetch,
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    performance: { now: () => 0 }, requestAnimationFrame: () => 0,
    setTimeout: (fn: () => void) => { timers.set(++timerId, fn); return timerId; },
    clearTimeout: (id: number) => timers.delete(id),
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  for (const name of [...packs.first, ...packs.later]) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  async function settle() {
    for (let round = 0; round < 5; round++) {
      const due = [...timers.values()];
      timers.clear();
      for (const fn of due) fn();
      await tick();
    }
  }
  const box = (field: string, screen: number) => {
    // The engine's own key lookup (closest data-lg-field); mini-dom mis-matches the descendant selector here.
    const scope = document.querySelector(`[data-lg-index="${screen}"]`)!;
    return scope.querySelectorAll("[data-lg-input]").find(el => el.closest("[data-lg-field]")?.getAttribute("data-lg-field") === field)!;
  };
  const changes = new Map<string, number>();
  for (const field of ["addr_city", "addr_state", "addr_zip"]) {
    box(field, field === "addr_zip" ? 0 : 1).addEventListener("change", () => changes.set(field, (changes.get(field) ?? 0) + 1));
  }
  return {
    config, packs, fetches, changes, box, settle,
    answers: () => window.__LG_ENGINE__!.getAnswers(),
    shown: (screen: number) => !document.querySelector(`[data-lg-index="${screen}"]`)!.hidden,
    town: () => document.querySelectorAll(".lg-helper").map(el => el.textContent).join("|"),
    type(field: string, screen: number, value: string) {
      const input = box(field, screen);
      input.value = value;
      input.fire("input");
      input.fire("change");
    },
    next: (id: string) => document.querySelector(`[data-question-id="${id}"]`)!.click(),
  };
}

it("setting on: later boxes show earlier answers, the ZIP fills City and State, one lookup per ZIP change", async () => {
  const page = await visit(1);
  expect(page.config.dyn).toMatchObject({ prior_answers: true });
  expect(usesDynamic(page.config)).toBe(true);
  expect([...page.packs.first, ...page.packs.later]).toEqual(expect.arrayContaining(["l1-prior", "l1-inputs"]));
  page.type("addr_zip", 0, "10001");
  page.type("email", 0, "a@example.com");
  await page.settle();
  expect(page.fetches.filter(url => url.startsWith("/lg/dyn/l1/zip-town"))).toEqual(["/lg/dyn/l1/zip-town?zip=10001"]);
  expect(page.town()).toBe("New York, NY");
  expect(page.changes.get("addr_city")).toBe(1);
  expect(page.changes.get("addr_state")).toBe(1);
  page.next("next1");
  await page.settle();
  expect(page.shown(1)).toBe(true);
  expect(page.box("addr_city", 1).value).toBe("New York");
  expect(page.box("addr_state", 1).value).toBe("NY");
  expect(page.box("addr_zip", 1).value).toBe("10001");
  expect(page.box("email", 1).value).toBe("a@example.com");
  expect(page.answers()).toMatchObject({ addr_zip: "10001", addr_city: "New York", addr_state: "NY", email: "a@example.com" });
  // Nothing wired twice: still one lookup and one fill per target.
  expect(page.fetches.filter(url => url.startsWith("/lg/dyn/l1/zip-town"))).toHaveLength(1);
  expect([page.changes.get("addr_city"), page.changes.get("addr_state")]).toEqual([1, 1]);
  // One request per ZIP for the visit: 90210 fails (stubbed 404), 10001 is kept, 90210 is asked again.
  for (const value of ["90210", "10001", "90210"]) { page.type("addr_zip", 0, value); await page.settle(); }
  expect(page.fetches.filter(url => url.startsWith("/lg/dyn/l1/zip-town"))).toEqual(
    ["10001", "90210", "90210"].map(value => "/lg/dyn/l1/zip-town?zip=" + value));
});

it("setting off: no l1-prior, the same config and scripts as without the column, later boxes open empty", async () => {
  const off = build(0);
  for (const other of [build(undefined), build("1" as unknown as number)]) {
    expect(JSON.stringify(other.config)).toBe(JSON.stringify(off.config));
    expect(other.packs).toEqual(off.packs);
  }
  expect([...off.packs.first, ...off.packs.later]).not.toContain("l1-prior");
  expect(JSON.stringify(off.config)).not.toContain("prior_answers");
  const page = await visit(0);
  page.type("addr_zip", 0, "10001");
  page.type("email", 0, "a@example.com");
  await page.settle();
  expect(page.town()).toBe("New York, NY");
  expect(page.fetches.filter(url => url.startsWith("/lg/dyn/l1/zip-town"))).toHaveLength(1);
  // Without l1-prior nothing is shared or kept: going 10001 → 90210 → 10001 asks again, as before #14.
  for (const value of ["90210", "10001"]) { page.type("addr_zip", 0, value); await page.settle(); }
  expect(page.fetches.filter(url => url.startsWith("/lg/dyn/l1/zip-town"))).toEqual(
    ["10001", "90210", "10001"].map(value => "/lg/dyn/l1/zip-town?zip=" + value));
  page.next("next1");
  await page.settle();
  expect(page.shown(1)).toBe(true);
  for (const field of ["addr_city", "addr_state", "addr_zip", "email"]) expect(page.box(field, 1).value, field).toBe("");
  expect(page.answers()).not.toHaveProperty("addr_city");
});
