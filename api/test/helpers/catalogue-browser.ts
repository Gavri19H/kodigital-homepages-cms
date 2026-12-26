import { LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { drive } from "./catalogue-drive";
import { scenario, type Scenario } from "./catalogue-scenario";
import { build } from "esbuild";
import { chromium } from "playwright";
import { browserArgs } from "./browser-args";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { type LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { packsFor } from "../../src/public/leadgen/dynamic/registry";
import type { visitor } from "./catalogue-page";
import type { Data } from "./catalogue-edits";

// A projected option can reach the visitor without being drawn on the
// server. Boot the real registry and generated packs against the server
// markup. Isolate windows so event subscriptions and clocks never carry over.
export async function openVisitorBrowser() {
  const registry = (await build({ entryPoints: ["src/public/leadgen/dynamic/client/registry.ts"],
    bundle: true, write: false, format: "iife", platform: "browser", target: "es2019" })).outputFiles[0]!.text;
  const browser = await chromium.launch({ args: browserArgs });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route("**/*", route => route.abort());
  const interactive = await context.newPage();
  await interactive.route("**/*", route => route.request().url() === "https://catalogue.invalid/"
    ? route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }) : route.abort());
  await interactive.goto("https://catalogue.invalid/");
  for (const tab of [page, interactive]) await tab.evaluate(scripts => { (globalThis as Data).scripts = scripts; },
    { registry, engine: LG_DYN_ENGINE_JS, ...Object.fromEntries(Object.entries(LG_DYN_PACKS).map(([k, pack]) => [k, pack.js])) });
  function prepare(view: ReturnType<typeof visitor>) {
    const section = { section_public_id: "lgs_01M99E5Y84CB1G8T114X6MBKRE", headline: "Sample",
      ...(view.progress ? { components: [] } : Array.isArray(view.data) ? { components: view.data } : view.data as Data) };
    const config = { quote_id: "quote", funnel_variant_id: "version", sections: [section] } as LeadgenPublicConfig;
    if (view.progress) {
      config.dyn = { quote: { progress: view.data } };
      config.sections.push({ ...config.sections[0]!, section_public_id: "lgs_01M99E1RJ2A2A406MGG7TPTZ4Z" });
    }
    if (config.sections[0]!.components.some(part => part.type === "Timer")) {
      config.dyn = { quote: { variables: { timers: [
        { id: "t1", start: section.section_public_id, seconds: 59 }, { id: "t2", start: section.section_public_id, seconds: 150 },
      ] } } };
    }
    const packs = packsFor(config, undefined);
    return { html: view.html, config, names: ["registry", ...packs.first, ...packs.later] };
  }
  async function draws(a: ReturnType<typeof visitor>, b: ReturnType<typeof visitor>) {
    return page.evaluate(async ([original, edited]) => {
      const document = (globalThis as Data).document;
      async function mount(input: typeof original) {
        const iframe = document.createElement("iframe");
        document.body.append(iframe);
        try {
          const doc = iframe.contentDocument!;
          const child = iframe.contentWindow as unknown as Data;
          const microtasks: Array<() => void> = [];
          child.queueMicrotask = (job: () => void) => microtasks.push(job);
          const callbacks: Array<(timestamp: number) => void> = [];
          child.requestAnimationFrame = (f: (timestamp: number) => void) => callbacks.push(f);
          const current = input.config.sections[0]!;
          const checkout = current.components.find(c => c.type === "Checkout");
          if (checkout) {
            const props = (checkout as Data).props;
            const names = new Set<string>([...(props.products ?? []), "weekly", "monthly"]);
            const offer = {
              offer: { id: "demo", name: "Membership", mode: "test", provider: "stripe", wallets: {} },
              currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
              products: [...names].map((key, i) => ({ key, name: key, id: "plan" + i, regular_cents: 1300 + i * 400, first_cents: 500,
                addon: props.mode === "one_tap", kind: "subscription", interval: { unit: "week", count: 1 } })),
              price_lists: [], applied: {}, arm: "fixed", ticket: "local",
            };
            child.fetch = async (url: string) => ({
              ok: url === "/lg/dyn/l8/offer", status: 200, json: async () => offer,
            });
          }
          Object.defineProperty(child.performance, "now", { value: () => 0 });
          child.Date.now = () => 1700000000000;
          child.Math.random = () => 0.42;
          doc.body.innerHTML = '<div id="lg-funnel-root"><section data-lg-section data-lg-index="0" data-lg-section-id="' +
            current.section_public_id + '">' + input.html + '</section></div>';
          const el = doc.querySelector("section");
          for (const key of input.names) {
            const script = doc.createElement("script");
            script.textContent = (globalThis as Data).scripts[key];
            doc.head.append(script);
          }
          child.__LG_DYN__.c("boot", {
            config: input.config, current: () => 0, answers: () => ({}), sectionEl: (index: number) => index ? null : el,
            goTo() {}, next() {}, back() {},
          });
          // Settle the local offer read and subscriptions before sampling.
          if (checkout) for (let i = 0; i < 16; i++) await Promise.resolve();
          const popupCss = doc.getElementById("lg-r6-p09")?.textContent ?? "";
          const initial = doc.body.innerHTML + popupCss;
          const answer = current.components.find(comp => comp.internal_field || comp.question_key);
          if (answer) {
            const option = (answer as Data).choices?.[0]?.value ?? true;
            child.__LG_DYN__.c("answer", answer.question_key ?? answer.internal_field, option);
          }
          for (const job of microtasks.splice(0)) job();
          const answered = doc.body.innerHTML;
          for (const time of [0, 750, 3500]) {
            for (const tick of callbacks.splice(0)) tick(time);
          }
          return initial + answered + doc.body.innerHTML;
        } finally { iframe.remove(); }
      }
      return await mount(original) !== await mount(edited);
    }, [prepare(a), prepare(b)] as const);
  }
  async function compare(test: Scenario) {
    return interactive.evaluate(drive, [scenario(test, true), scenario(test, false)]);
  }
  return { draws, compare, close: () => browser.close() };
}
