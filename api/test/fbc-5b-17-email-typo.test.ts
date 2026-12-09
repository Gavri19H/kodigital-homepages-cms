import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const enabled = { suggest_fix_common: true };
function email(check?: Record<string, unknown>, field = "email"): LeadgenComponentNode {
  return {
    type: "EmailInputQuestion", question_id: "q_" + field, internal_field: field,
    props: check ? { dyn: { email_check: check } } : {},
  };
}

function screen(parts: LeadgenComponentNode[]) {
  const resolved = makeResolved([{ public_id: "contact", content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  resolved.sections[0]!.section.content_json = JSON.stringify({ components: parts });
  const design = getFunnelDesign();
  return { html: renderVariantSectionsHtml(resolved.sections, design, null), config: buildPublicConfig(resolved, design) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
let classic: ReturnType<typeof screen>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  try { classic = screen([email()]); } finally { vi.unstubAllGlobals(); }
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

async function visit(...parts: LeadgenComponentNode[]) {
  const { html, config } = screen(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' +
    html + '</main><script id="lg-config" type="application/json">' + JSON.stringify(config).replace(/</g, "\\u003c") + "</script></body></html>");
  document.readyState = "loading";
  for (const el of document.root.all()) {
    Object.assign(el, {
      ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
      contains: (child: MiniNode) => el === child || el.all().includes(child),
      after(sibling: MiniNode) {
        const parent = el.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, sibling);
        sibling.parentNode = parent;
      },
      dispatchEvent(event: Event) { expect(event.bubbles).toBe(true); el.fire(event.type); return true; },
    });
  }
  const window = Object.assign(new EventTarget(), { __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined });
  const warn = vi.fn();
  const sandbox = createContext({
    window, document, location: new URL("https://preview.invalid/"), crypto, URLSearchParams,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    Event, CustomEvent, addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { warn },
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const pack of packsFor(config).first) runInContext(assets.packs[pack]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls).toEqual([]);
  const box = (field = "email") => document.querySelector(`input[data-lg-field="${field}"]`)!;
  return {
    document, box, answers: () => window.__LG_ENGINE__!.getAnswers(),
    type(value: string, field?: string) {
      const input = box(field);
      input.value = value;
      input.fire("input");
    },
    suggestion: () => document.querySelectorAll('[aria-live="polite"] button').find(button => !button.closest("[hidden]")),
  };
}

it("accepts the boolean on Email parts and projects it with the canonical blocked list", () => {
  const group = dynOptionGroups().find(def => def.key === "email_check")!;
  const node = email({ ...enabled, blocked_domains: ["@GMAIL.COM", "gmail.com"] });
  expect(group.forTypes).toEqual(["EmailInputQuestion"]);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { config } = screen([node]);
  expect(config.sections[0]!.components[0]!.dyn).toEqual({ email_check: { ...enabled, blocked_domains: ["gmail.com"] } });
  expect(packsFor(config)).toEqual({ first: ["l1-inputs"], later: [] });
  expect(group.validate({ suggest_fix_common: false }, node)).toEqual([]);
  for (const value of [null, 1, "true"]) {
    expect(group.validate({ suggest_fix_common: value }, node)).toMatchObject([{ path: "suggest_fix_common" }]);
    expect(group.project({ suggest_fix_common: value }, node)).toBeUndefined();
  }
  expect(validateSectionContent({ components: [{ ...node, type: "FreeTextQuestion" }] }).errors)
    .toMatchObject([{ path: "components[0].props.dyn.email_check" }]);
});

it("serves the classic markup and config and loads no pack when the switch is absent or off", () => {
  for (const check of [undefined, {}, { suggest_fix_common: false }]) {
    const page = screen([email(check)]);
    expect(page).toEqual(classic);
    expect(usesDynamic(page.config)).toBe(false);
    expect(packsFor(page.config)).toEqual({ first: [], later: [] });
  }
});

it("shows one polite suggestion under the box and stores the correction only on tap", async () => {
  const page = await visit(email(enabled));
  const box = page.box();
  const events: [string, string][] = [];
  for (const type of ["input", "change"]) page.document.addEventListener(type, e => {
    if (e.target === box) events.push([type, box.value]);
  });
  page.type("anna@gmial.com");
  expect(page.suggestion()).toBeUndefined();
  box.fire("change");
  const button = page.suggestion();
  expect(button?.textContent).toBe("anna@gmail.com");
  const line = button!.closest('[aria-live="polite"]')!;
  expect(line.textContent).toBe("Did you mean anna@gmail.com?");
  const control = box.closest(".lg-field-box") ?? box;
  expect(control.parentNode!.children[control.parentNode!.children.indexOf(control) + 1]).toBe(line);
  box.fire("blur"); // Blurring onto the button must preserve the pending click.
  expect(page.suggestion()).toBe(button);
  expect(page.answers()).toEqual({ email: "anna@gmial.com" });
  expect(events).toEqual([["input", "anna@gmial.com"], ["change", "anna@gmial.com"]]);
  button!.click();
  expect(events.slice(2)).toEqual([["input", "anna@gmail.com"], ["change", "anna@gmail.com"]]);
  expect(box.value).toBe("anna@gmail.com");
  expect(page.answers()).toEqual({ email: "anna@gmail.com" });
  expect(page.suggestion()).toBeUndefined();
});

it.each([
  ["GMIAL.COM", "gmail.com"], ["gmail.co", "gmail.com"], ["yaho.com", "yahoo.com"], ["hotmial.com", "hotmail.com"],
  ["outlok.com", "outlook.com"], ["iclod.com", "icloud.com"], ["aol.co", "aol.com"], ["liv.com", "live.com"],
  ["msn.co", "msn.com"], ["comcas.net", "comcast.net"], ["mo.com", "me.com"],
])("offers the nearest common domain for %s on blur and preserves the local part", async (typo, domain) => {
  const page = await visit(email(enabled));
  page.type("Anna+Team@" + typo);
  page.box().fire("blur");
  expect(page.suggestion()?.textContent).toBe("Anna+Team@" + domain);
  expect(page.box().value).toBe("Anna+Team@" + typo);
});

it("leaves known domains, distant domains and incomplete addresses alone", async () => {
  const page = await visit(email(enabled));
  for (const address of ["anna@gmail.com", "anna@YAHOO.COM", "anna@company.co", "anna@gxxxl.com",
    "gmial.com", "@gmial.com", "anna@", "anna@@gmial.com"]) {
    page.type(address);
    page.box().fire("blur");
    expect(page.suggestion(), address).toBeUndefined();
    expect(page.answers().email).toBe(address);
  }
});

it("excludes blocked suggestions and never redirects a correctly spelt listed domain", async () => {
  const page = await visit(email({ ...enabled, blocked_domains: ["@GMAIL.COM", "MSN.COM"] }));
  for (const domain of ["gmial.com", "msn.com"]) {
    page.type("anna@" + domain);
    page.box().fire("change");
    expect(page.suggestion()).toBeUndefined();
  }
  page.type("anna@mn.com");
  page.box().fire("blur");
  expect(page.suggestion()?.textContent).toBe("anna@me.com");
});

it("dismisses the line on the next keystroke and renders the visitor's local part as text", async () => {
  const page = await visit(email(enabled));
  page.type("anna@gmial.com");
  page.box().fire("blur");
  expect(page.suggestion()?.textContent).toBe("anna@gmail.com");
  page.type("Anna&Ada@yaho.com");
  expect(page.suggestion()).toBeUndefined();
  expect(page.answers().email).toBe("Anna&Ada@yaho.com");
  page.box().fire("blur");
  const button = page.suggestion()!;
  expect(button.innerHTML).toBe("Anna&amp;Ada@yahoo.com");
  button.click();
  expect(page.answers().email).toBe("Anna&Ada@yahoo.com");
});

it("keeps other Email parts untouched on a screen that loads the pack", async () => {
  const blocked = { blocked_domains: ["example.com"] };
  const page = await visit(email(enabled), email(undefined, "plain"), email(blocked, "work"),
    email({ ...blocked, suggest_fix_common: false }, "off"));
  for (const field of ["plain", "work", "off"]) {
    page.type("anna@gmial.com", field);
    page.box(field).fire("blur");
    expect(page.suggestion()).toBeUndefined();
    expect(page.answers()[field]).toBe("anna@gmial.com");
  }
});
