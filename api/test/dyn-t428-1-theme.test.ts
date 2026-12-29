import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { projectPopups, type PopupShape } from "../src/public/leadgen/dynamic/l7/popups-model";
import { todayRenderer } from "./helpers/dyn-look-base";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

const widths = [390, 1280];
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
import { go, inWorld, js, openFolds, openTab, pick, press, put, scan, type World } from "./helpers/dyn-t127-page";
import { inWorld as templates, openMenu } from "./helpers/dyn-t125-page";
import { breakIt } from "./helpers/cms-design";
import { design, report } from "./helpers/dyn-t428-screen";

describe("piece 1", () => {
  for (const width of widths) it(`T428.1-1 P06:ST-140 ${width}`, async () => {
    const issues: string[] = [];
    for (const [name, theme, rule, want] of [
      ["stored variant", { looks: { popup: { "place.variant": "side_drawer" } } }, undefined, "side_drawer"],
      ["explicit rule", { looks: { popup: { "place.variant": "side_drawer" } } }, "card", "card"],
      ["legacy theme", { dyn: { popups: { shape: "side_drawer" } } }, undefined, "side_drawer"],
      ["legacy default", {}, undefined, "card"],
    ] as const) {
      const { panels } = await visit(await shell(theme, rule), current, width);
      const responsive = width < 640 ? "sheet" : "card";
      for (const [i, shape] of [want, responsive, want, responsive, want].entries()) {
        const panel = panels[i]!, size = Math.min(width - 48, 420);
        if (!panel.host.split(" ").includes("lg-dyn-popup--" + shape) ||
          shape === "side_drawer" && (panel.x !== width - size || panel.width !== size ||
            panel.y !== 0 || panel.height !== 800 || panel.animation !== "lg-dyn-l7-drawer-in"))
          issues.push(`${name} open ${i + 1} saw ${JSON.stringify(panel)} expected ${shape}`);
      }
    }
    report("Open popup, answer and return", issues);
  }, 30_000);
});
const LONG = "Which of these many and very different plans would suit your household best";
const BRAND = LONG.slice(0, 30);
async function longest(w: World) { const { page } = w; await openFolds(page); for (let i = 0; i < 12; i++) { const c = (await scan(page)).find(c => c.kind === "switch" && !c.on); if (!c) break; await press(w, c); await page.waitForTimeout(200); await openFolds(page); } for (const c of await scan(page)) if (c.kind === "text") await put(w, c, /^Phone number$/.test(c.name) ? "+44 (0) 20 7946 0018 0018" : /^Link$/.test(c.name) ? "https://pictures.example/" + "a-very-long-address/".repeat(6) : c.name === "Own brand name" ? BRAND : LONG).catch(() => {}); else if (c.name === "Brand name") await pick(w, c, /^Show$/); else if (c.kind === "number") await put(w, c, "120").catch(() => {}); await page.waitForTimeout(400); }

describe("piece 2", () => {
  for (const width of widths) {
    it(`T428.1-2 S0:TEMPLATE-CHOICE-GREY ${width}`, { timeout: 150_000 }, () => inWorld(width, {}, async (w, page) => {
      const issues: string[] = [];
      await go(w, "Layout Progress");
      await openTab(page, "Look");
      await page.waitForTimeout(300);
      await js(page, "T127.place()");
      const region = { root: "[data-t127=place]", content: "[data-t125=canvas], [data-insp-drawing]" };
      const check = async () => {
        await js(page, "T127.place()");
        issues.push(...await design(page, region));
      };
      await check();
      await openFolds(page);
      // Progress uses inspector buttons. Its longer phone choices have a visible list
      // which presses the corresponding hidden button (progress-panel.ts).
      for (const [key, text] of [["position-on-phones", "Same"], ["thickness", "Medium"], ["width", "Content width"]] as const) {
        const row = page.locator(`[data-progress-place] [data-insp-control="theme-progress/look/${key}"]`);
        const button = row.locator(`button[data-insp-option="${text}"]`);
        const list = key === "position-on-phones";
        const control = list ? row.locator("select[data-progress-list]:visible") : button.filter({ visible: true });
        if (list) await control.selectOption({ label: text });
        else await control.click();
        for (const state of ["rest", "hover", "focus"]) {
          if (state === "hover") await control.hover();
          else { await page.mouse.move(2, 2); if (state === "focus") await control.focus(); }
          const seen = await control.evaluate((e: any) => {
            const css = (node: any) => e.ownerDocument.defaultView.getComputedStyle(node);
            const ink = e.querySelector("span") || e;
            return [e.selectedOptions?.[0]?.textContent ?? ink.textContent, css(ink).color, css(e).backgroundColor];
          });
          const pressed = await button.getAttribute("aria-pressed");
          if (pressed !== "true" || seen.join("/") !== text + "/rgb(255, 255, 255)/rgb(27, 58, 92)")
            issues.push(text + " " + state + " saw " + seen.join("/") + " expected selected white on navy");
        }
      }
      await longest(w);
      await check();
      await probe(page, region.root, issues);
      report("Templates → Progress → Look", issues);
    }));
    it(`T428.1-3 S0:TEMPLATE-MENU-DESIGN ${width}`, { timeout: 90_000 }, () => templates(width, { long: true }, async (w, page) => {
      await openMenu(w);
      await js(page, 'T125.mark("menu", T125.menu())');
      const issues: string[] = [];
      // T125's saved-list popover has its own typography. Exercise the separate
      // body-level selector in the loaded builder stylesheet with the same actions.
      const sizes = await js<string[]>(page, `(() => {
        const original = T125.menu(), menu = original.cloneNode(true);
        menu.removeAttribute("data-t125"); menu.className = "lg-tpl2-tpl-menu";
        menu.removeAttribute("style"); document.body.appendChild(menu);
        try {
          return [getComputedStyle(menu).borderRadius, ...[...menu.querySelectorAll("button")].map(e => {
            const s = getComputedStyle(e); return [s.fontSize, s.fontWeight, s.padding].join("/");
          })];
        } finally { menu.remove(); }
      })()`);
      if (sizes[0] !== "8px" || sizes.length !== 5 || sizes.slice(1).some(s => s !== "11.5px/600/4px 7px"))
        issues.push("saw " + sizes.join(", ") + " expected 8px menu and four 11.5px/600/4px 7px entries");
      const root = "[data-t125=menu]";
      issues.push(...await design(page, { root, fits: true }));
      const actual = await js<string[]>(page, `[...T125.menu().querySelectorAll("button")].map(e => {
        const s = getComputedStyle(e); return [s.fontSize, s.fontWeight, s.padding].join("/");
      })`);
      if (actual.length !== 4 || actual.some(s => s !== "11.5px/600/4px 7px"))
        issues.push("saved template menu saw " + actual.join(", "));
      await probe(page, root, issues);
      report("Open saved template ⋯ and measure .lg-tpl2-tpl-menu", issues);
    }));
  }
});

// T125's four controls planted locally so existing faults cannot mask a blind measure.
async function probe(page: World["page"], root: string, issues: string[]) {
  for (const [rule, html] of [
    ["Words", "<label class=form-label>Choose here what the visitor gets first</label>"],
    ["Controls", "<input type=range>"],
    ["Look", "<button style='background:#ff8800;color:white'>Go</button>"],
    ["Phone and computer", "<div style='position:fixed;inset:0;z-index:2147483647;background:white'>Cover</div>"],
  ] as const) {
    const put = `{const d=document.createElement('div');d.innerHTML=${JSON.stringify(html)};const e=d.firstElementChild;e.id='t428-fault';document.querySelector('${root}').append(e);}`;
    const undo = "document.getElementById('t428-fault')?.remove()";
    if (!await breakIt(page, { root }, rule, html, put, undo)) issues.push("missed planted " + rule);
  }
}
