import { beforeFrameAndColumnChanges } from "./helpers/recorded-page";
import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime, buildRuntimeBundle } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const required = "This field is required.";
const classicScript = "/lg/runtime/25.js";
const classicQuestion: LeadgenComponentNode = {
  type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f", answer_type: "boolean",
};
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

function walkQuestions(dynamic: boolean, min = 1): LeadgenComponentNode[] {
  return [
    { type: "MultiChoiceCardGroup", question_id: "q_stress", question_key: "stressors", internal_field: "stress",
      answer_type: "array", required: true, props: { label: "What adds to your stress?", min },
      choices: [
        { label: "Work", value: "work", analytics_id: "work" },
        { label: "Sleep", value: "sleep", analytics_id: "sleep" },
      ] },
    { type: "FreeTextQuestion", question_id: "q_detail", internal_field: "detail", required: true,
      props: dynamic ? { dyn: { messages: { if_not_answered: "Add a detail." } } } : {} },
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ];
}

// The IDs and classic question match the existing pristine shell fixture.
async function shell(components: LeadgenComponentNode[], pageColor?: string) {
  const db = createDb();
  onTestFinished(() => db.close());
  const env = sqliteEnv(db);
  const { kv, store } = makeKvStub();
  env.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
  const id = (prefix: string) => prefix + "_00000000000000000000000001";
  addSite(db, "shell-test", "Shell Test", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('shell-test', 'shell-test.example', 'active')").run();
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Life', 'quote_funnel', '["life"]', 'active')`).run(id("lgq"));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('shell-test', 1, 1, 'legacy')").run();
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json, theme_json)
    VALUES (1, ?, 1, 'Life', 'active', ?, ?)`).run(id("lgf"),
    pageColor ? JSON.stringify({ version: 1, template: "centered" }) : null,
    pageColor ? JSON.stringify({ version: 1, palette: { page_background: pageColor } }) : null);
  db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
    VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'f', 'quote_funnel', 'life', 'Headline f', ?)`).run(id("lgs"), JSON.stringify({ components }));
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();

  const response = await leadgenPublicRouter.request("https://shell-test.example/lg/legacy", {}, env);
  expect(response.status).toBe(200);
  const cached = [...store].filter(([key]) => key.startsWith("lg-shell:"));
  expect(cached).toHaveLength(1);
  return { document: miniDocument(await response.text()), pristine: cached[0]![1] };
}

async function visit(dynamic: boolean, min = 1) {
  const { document } = await shell(walkQuestions(dynamic, min));
  const config: LeadgenPublicConfig = JSON.parse(document.getElementById("lg-config")!.textContent);
  const script = document.querySelector("head script[src]")!.getAttribute("src");
  if (dynamic) expect(script).toMatch(/^\/lg\/runtime\/dyn\/engine\./);
  else expect(script).toBe(classicScript);
  const root = document.getElementById("lg-funnel-root")!;
  document.readyState = "loading";
  Object.assign(root, { contains: (child: MiniNode) => child === root || root.all().includes(child) });
  for (const el of root.all()) Object.assign(el, { ownerDocument: document, dataset: {} });
  const window = Object.assign(new EventTarget(), {
    __LG_ATTEMPT_P__: { vid: config.funnel_variant_id, p: Promise.resolve({ funnel_attempt_id: "walk" }) },
  });
  const sandbox = createContext({
    window, document, location: new URL("https://shell-test.example/lg/legacy"), navigator: { language: "en" },
    CSS: { escape: String }, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    crypto, URLSearchParams, CustomEvent, addEventListener: vi.fn(), dispatchEvent: vi.fn(),
    setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  runInContext(dynamic ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const pack of packsFor(config).first) runInContext(assets.packs[pack]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(root.getAttribute("data-lg-ready")).toBe("1");
  const group = root.querySelector('[data-lg-field="stress"]')!;
  const error = root.querySelector('[data-lg-error-for="stress"]')!;
  return {
    group, error, detail: root.querySelector('[data-lg-error-for="detail"]')!,
    next: root.querySelector("[data-lg-continue]")!, pick: group.querySelector('[data-lg-choice="work"]')!,
    second: group.querySelector('[data-lg-choice="sleep"]')!,
  };
}

it.each([true, false])("handles an empty Continue followed by a selection (dynamic = %s)", async dynamic => {
  const { group, error, detail, next, pick } = await visit(dynamic);
  expect(error.hidden).toBe(true);
  next.click();
  expect(error.textContent).toBe(required);
  expect(error.hidden).toBe(false);
  expect(group.classList.contains("lg-error")).toBe(true);
  pick.click();
  expect(pick.getAttribute("aria-checked")).toBe("true");
  expect(error.hidden).toBe(dynamic);
  expect(error.textContent).toBe(dynamic ? "" : required);
  expect(group.classList.contains("lg-error")).toBe(!dynamic);
  expect(detail.hidden).toBe(false);
  expect(detail.textContent).toBe(dynamic ? "Add a detail." : required);
  pick.click();
  expect(pick.getAttribute("aria-checked")).toBe("false");
  expect(error.hidden).toBe(dynamic);
  expect(group.classList.contains("lg-error")).toBe(!dynamic);
  next.click();
  expect(error.hidden).toBe(false);
  expect(error.textContent).toBe(required);
  expect(group.classList.contains("lg-error")).toBe(true);
});

it("clears a selection-count error only when the selection meets the authored minimum", async () => {
  const { error, group, next, pick, second } = await visit(true, 2);
  pick.click();
  next.click();
  expect(error.textContent).toBe("Select at least 2 options.");
  pick.click();
  pick.click();
  expect(error.hidden).toBe(false);
  expect(group.classList.contains("lg-error")).toBe(true);
  second.click();
  expect(error.hidden).toBe(true);
  expect(group.classList.contains("lg-error")).toBe(false);
});

it.each([
  { name: "unframed dynamic", dynamic: true, pageColor: undefined },
  { name: "dynamic with a light inline theme", dynamic: true, pageColor: "#E5F1FA" },
  { name: "followTheme alone", dynamic: false, pageColor: "#182438" },
])("paints the body edge to edge for $name", async ({ dynamic, pageColor }) => {
  const { document } = await shell(walkQuestions(dynamic), pageColor);
  const script = document.querySelector("head script[src]")!.getAttribute("src");
  if (dynamic) expect(script).toMatch(/^\/lg\/runtime\/dyn\/engine\./);
  else expect(script).toBe(classicScript);
  const style = document.body!.getAttribute("style") ?? "";
  expect(style).toMatch(/(?:^|;)\s*margin:\s*0(?:px)?\s*(?:;|$)/);
  const background = style.match(/(?:^|;)\s*background(?:-color)?:\s*([^;]+)/)?.[1];
  expect(background?.trim()).toBe(pageColor ?? getFunnelDesign().page.backgroundColor);
});

it("keeps the bare body for a light inline theme on the classic engine", async () => {
  const { document } = await shell([classicQuestion], "#E5F1FA");
  expect(document.querySelector("head script[src]")!.getAttribute("src")).toBe(classicScript);
  expect(document.body!.attrs.size).toBe(0);
});

it("matches the pinned classic shell and rebuilds the served 25.js byte for byte", async () => {
  const { pristine } = await shell([classicQuestion]);
  const pinned = readFileSync(new URL("./fixtures/dyn-f-shell-golden/legacy.html", import.meta.url));
  expect(Buffer.from(beforeFrameAndColumnChanges(pristine)).equals(pinned)).toBe(true);
  expect((await buildRuntimeBundle()).js === LEADGEN_RUNTIME_JS).toBe(true);
});
