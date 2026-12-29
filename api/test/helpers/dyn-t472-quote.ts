// Opening harness from dyn-l1-client.test.ts
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../../src/leadgen/funnel";
import { flattenComponents } from "../../src/public/leadgen/components/content-schema";
import { toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { sampleScope } from "../../src/public/leadgen/dynamic/l1/samples";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEXT } from "../../src/public/leadgen/dynamic/shared/actions";
import type { CalcNode, VarSpan } from "../../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./mini-dom";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { walk } from "../fixtures/prod-config-fixture/r7-render.json";
import { createDb, env } from "./x06-a2-sqlite";

type Spans = Record<string, VarSpan>;
type Part = PublicSectionComponent;
type Page = { html: string; components?: Part[]; spans?: Spans };
type Calculation = { id: string; tree: CalcNode };
type VisitorWindow = EventTarget & {
  __LG_ASSIGNMENT__?: { variant_label: string };
  [DYN_READY_GLOBAL]: Record<string, unknown>;
  [GLOBAL_TEXT]: {
    fill(text: string, spans: Spans): string;
    format(value: unknown, format: string, ref?: string): string;
  };
};

function question(key: string, field: string, options: Partial<Part> = {}): Part {
  return { type: "TextInput", question_id: "q_" + key, question_key: key, internal_field: field, props: {}, ...options };
}

function textPart(id: string, spans: Spans): Part {
  return { type: "TextBlock", question_id: id, props: {}, dyn: { vars: { spans } } };
}

async function openQuote(
  pages: Page[], answers: Record<string, unknown> = {}, calcs: Calculation[] = [], ready?: Record<string, unknown>,
  latePack?: string, unit_from?: Record<string, string>, width = 390,
) {
  const html = pages.map((page, i) => `<section${i ? " hidden" : ""}>${page.html}</section>`).join("");
  const document = Object.assign(miniDocument(`<html lang="fr-FR"><head></head><body>${html}</body></html>`), {
    referrer: "https://example.test/start",
  });
  // The real number and units packs install their own style sheets.
  const create = document.createElement;
  document.createElement = tag => tag === "style" ? Object.defineProperty(create(tag), "id", { writable: true }) : create(tag);
  Object.assign(document.head!, { append: (el: MiniNode) => document.head!.appendChild(el) });
  Object.assign(document.documentElement, { lang: "fr-FR" });
  for (const el of document.root.all()) {
    Object.assign(el, {
      dataset: {},
      replaceChild(next: MiniNode, previous: MiniNode) {
        const index = el.childNodes.indexOf(previous);
        if (index < 0) throw new Error("Expected a child of the template's parent");
        el.removeChild(previous);
        el.childNodes.splice(index, 0, next);
        next.parentNode = el;
        return previous;
      },
    });
  }
  const window = Object.assign(new EventTarget(), { innerWidth: width }) as VisitorWindow;
  if (ready) window[DYN_READY_GLOBAL] = ready;
  const events: string[][] = [];
  window.addEventListener(EVENT_DYN_VARS, event => events.push((event as CustomEvent).detail.ids));
  const fetch = vi.fn<() => Promise<Response>>();
  const warn = vi.fn();
  onTestFinished(() => { expect(warn).not.toHaveBeenCalled(); });
  const navigator = { language: "en-GB", userAgent: "Mozilla/5.0 (iPad; CPU OS 17 like Mac OS X) Mobile" };
  const sandbox = createContext({
    window, document, navigator, fetch, Date, URL, CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode,
    queueMicrotask, getComputedStyle: () => ({ getPropertyValue: () => "" }),
    CSS: { escape: String }, Node: { TEXT_NODE: 3 }, console: { warn },
    location: { href: "https://example.test/quote?lg_test=fixture&keep=one&lg_screen=2&keep=two&lg_test=again#end" },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  const sections = pages.map((page, i) => ({
    section_public_id: "screen_" + i, section_index: i, headline: "", continue_mode: "button",
    address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
    components: page.components ?? [], ...(page.spans && { dyn: { vars_section: { spans: page.spans } } }),
  }));
  const id = "00000000000000000000000001";
  const config: LeadgenPublicConfig = {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "Test", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "control",
    traffic_allocation_bp: 10000, assignment_reason: "single_control", sections,
    ...(calcs.length > 0 && { dyn: { quote: { variables: { calcs, ...(unit_from && { unit_from }) } } } }),
  };
  ensureDynamicRegistered();
  const { first, later } = packsFor(config);
  const packs = [...first, ...later];
  const load = (name: string) => runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  for (const name of packs) if (name !== latePack) load(name);
  const hosts = document.querySelectorAll("section");
  let current = 0;
  runtime.c("boot", { config, answers: () => answers, current: () => current, sectionEl: (i: number) => hosts[i] });
  await Promise.resolve();
  if (latePack && packs.includes(latePack)) load(latePack);
  return {
    runtime, window, document, fetch, events, navigator,
    l1Packs: packs.filter(name => name === "l1" || name.startsWith("l1-")),
    enter(index: number) {
      current = index;
      runtime.c("screenEnter", index, sections[index], hosts[index]);
    },
    changed(...ids: string[]) { window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } })); },
  };
}

export { openQuote, textPart, question };
