import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { projectPopups, type PopupShape } from "../src/public/leadgen/dynamic/l7/popups-model";
import { baseTree, todayRenderer } from "./helpers/dyn-look-base";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

const widths = [375, 390, 1280];
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ channel: existsSync(chromium.executablePath()) ? undefined : "chrome" });
});
afterAll(() => browser?.close());

// Bundle each tree's own registry and L7 sources, including the rule trigger path.
function client(tree: string) {
  return buildSync({
    stdin: {
      resolveDir: join(tree, "api/src/public/leadgen/dynamic"),
      contents: 'import "./client/registry"; import "./l7/client/pack"; import "./l7/client/pack-triggers";',
    },
    platform: "browser", bundle: true, write: false, define: { __LG_DYN__: "true" },
  }).outputFiles[0]!.text;
}
const current = client(join(import.meta.dirname, "../.."));

async function shell(theme?: object, shape?: PopupShape) {
  const input = makeResolved(["1", "2", "3", "4"].map(n => ({ public_id: "lgs_" + n.repeat(26), content_version: 1 })));
  const id = "0".repeat(26);
  input.funnel.public_id = "lgf_" + id;
  input.variant.public_id = "lgn_" + id;
  input.quote.public_id = "lgq_" + id;
  if (theme) input.funnel.theme_json = JSON.stringify(theme);
  for (const [i, { section }] of input.sections.entries()) {
    const key = ["start", "more", "details", "info"][i];
    const part = i === 1 || i === 2
      ? { type: "TwoButtonYesNo", question_id: key, question_key: key, internal_field: key, answer_type: "boolean" }
      : { type: "TextBlock", question_id: key, props: { text: "Details" } };
    section.headline_text = "Details";
    section.content_json = JSON.stringify({ components: [part] });
  }
  input.popups = input.sections.splice(3);
  input.popups[0]!.section.display_mode = "popup";
  const popup = input.popups[0]!.section.public_id;
  // Only the direct rule case supplies a shape for the button and second answer.
  // The first answer always has its own responsive override on this same panel.
  input.dyn = { quote: { popups: projectPopups({ rules: [
    { id: "responsive", popup, trigger: { kind: "after_answer", question: "more" }, once: false, shape: "sheet_card" },
    { id: "button", popup, trigger: { kind: "manual" }, shape },
    { id: "details", popup, trigger: { kind: "after_answer", question: "details" }, once: false, shape },
  ] }) } };
  return (await todayRenderer()).page(input, null);
}

async function visit(html: string, code: string, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "no-preference" });
  try {
    await page.route("**/*", route => route.abort());
    await page.setContent(html);
    await page.evaluate(code);
    return await page.evaluate(`(() => {
      const runtime = window.__LG_DYN__;
      const config = JSON.parse(document.getElementById("lg-config").textContent);
      const nodes = Array.from(document.querySelectorAll("[data-lg-section]"));
      const popup = config.sections.find(section => section.display_mode === "popup");
      let index = 0;
      runtime.c("boot", { config, current: () => index, sectionEl: i => nodes[i], answers: () => ({}) });
      const bytes = () => document.documentElement.outerHTML;
      const states = [bytes()], panels = [];
      for (index of [0, 1, 2, 1, 0]) {
        const screen = nodes[index];
        if (screen.hidden) {
          screen.hidden = false;
          screen.lgShow(true);
        }
        states.push(bytes());
        if (index === 0) runtime.actions.open_popup({ section: popup.section_public_id });
        else runtime.c("answer", config.sections[index].components[0].question_key, true);
        const panel = document.querySelector("[data-lg-dyn-popup-open] > [data-lg-section]");
        const animation = getComputedStyle(panel).animationName;
        for (const effect of panel.getAnimations()) effect.finish();
        const { x, y, width, height } = panel.getBoundingClientRect();
        panels.push({ host: panel.parentElement.className, animation, x, y, width, height });
        states.push(bytes());
        screen.lgShow(false);
        screen.hidden = true;
        states.push(bytes());
      }
      return { states, panels };
    })()`) as { states: string[]; panels: { host: string; animation: string; x: number; y: number; width: number; height: number }[] };
  } finally { await page.close(); }
}

it("matches the 84d8e4667 popup client on every no-look screen through open, navigation and Back", async () => {
  const base = client(await baseTree("84d8e4667"));
  const html = await shell();
  for (const width of widths) {
    const original = await visit(html, base, width);
    const actual = await visit(html, current, width);
    expect(actual).toEqual(original);
    const responsive = width < 640 ? "sheet" : "card";
    expect(actual.panels.map(p => p.host)).toEqual(["card", responsive, "card", responsive, "card"]
      .map(shape => "lg-dyn-popup-host lg-dyn-popup--" + shape));
  }
}, 30_000);

for (const [source, theme, shape] of [
  ["selected rule", undefined, "side_drawer"],
  ["theme shape", { dyn: { popups: { shape: "side_drawer" } } }, undefined],
  ["theme shape despite a refused popup variant", {
    dyn: { popups: { shape: "side_drawer" } }, looks: { popup: { "place.variant": "unknown_shape" } },
  }, undefined],
] as const) {
  it.each(widths)(`draws the drawer from the ${source} at %i px and preserves the rule override`, async width => {
    const { panels } = await visit(await shell(theme, shape), current, width);
    const panelWidth = Math.min(width - 48, 420);
    const drawer = {
      host: "lg-dyn-popup-host lg-dyn-popup--side_drawer", animation: "lg-dyn-l7-drawer-in",
      x: width - panelWidth, y: 0, width: panelWidth, height: 800,
    };
    const override = expect.objectContaining({ host: "lg-dyn-popup-host lg-dyn-popup--" + (width < 640 ? "sheet" : "card") });
    expect(panels).toEqual([drawer, override, drawer, override, drawer]);
  });
}
