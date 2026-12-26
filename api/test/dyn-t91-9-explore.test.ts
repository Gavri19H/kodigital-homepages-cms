import { afterAll, beforeAll, it } from "vitest";
import type { Page } from "playwright";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { control, parts, picture, startKit, tap, until, settings, choose, type Kit } from "./helpers/dyn-t91-hands";
import { mkdirSync } from "node:fs";
let kit: Kit;
beforeAll(async () => { if (process.env.HAND_PICTURES) mkdirSync(process.env.HAND_PICTURES, { recursive: true }); kit = await startKit(); }, 60_000);
afterAll(async () => { await kit?.close(); });
const list = async (p: Page) => (await p.locator("[data-insp-control]:visible").evaluateAll((all: any[]) => all.map(e => e.dataset.inspControl.split("/").pop() + ([...e.querySelectorAll("input[type=checkbox]")].map((i: any) => i.checked ? "=ON" : "=off").join(""))))).join(", ");
const H = "theme-header/header/";
for (const framed of [false, true]) it("probe " + framed, async () => {
  const q = await kit.quote("Probe" + framed, ["Start", "Roof", "End"].map(h => ({ headline: h, parts: parts("x") })));
  if (framed) await kit.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  kit.live(q);
  const p = await kit.open(1280, 1000);
  await p.goto(`${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`);
  await settings(p, "theme-header", "Header", H + "show-the-header");
  await p.waitForTimeout(1500);
  console.log("PROBE", framed, "first:", await list(p)); await picture(p, "probe-1-" + framed);
  await control(p, H + "show-the-header").locator("label, input").first().click(); await p.waitForTimeout(800);
  console.log("PROBE", framed, "pressed:", await list(p));
  console.log("PROBE", framed, "html:", (await control(p, H + "show-the-header").evaluate((e: any) => e.outerHTML)).slice(0, 900));
  await p.goto(`${EDITOR}/admin/leadgen/sections/${q.sections[1]}/edit?quote_id=${q.id}&funnel=${q.funnel}`); await p.waitForTimeout(3500);
  const f = p.frameLocator("#lg-studio-canvas-frame");
  console.log("PROBE", framed, "canvas:", await f.locator("body").evaluate((b: any) => [...b.querySelectorAll("*")].filter((e: any) => e.checkVisibility() && [...e.attributes].some((a: any) => /^data-/.test(a.name))).map((e: any) => e.tagName + "." + String(e.className).split(" ")[0] + "[" + [...e.attributes].filter((a: any) => /^data-/.test(a.name)).map((a: any) => a.name).join(",") + "]").slice(0, 60).join(" ")));
  await picture(p, "probe-2-" + framed);
  for (const s of ["[data-lg-back]", "header", "[data-lg-progress]", ".lg-frame-header", "body"]) {
    const e = f.locator(s).first(); if (!await e.isVisible().catch(() => false)) { console.log("PROBE", framed, s, "isn't there"); continue; }
    await e.click({ position: { x: 5, y: 5 }, timeout: 2000 }).catch(() => {}); await p.waitForTimeout(900);
    console.log("PROBE", framed, "after a press on", s, ":", await p.locator("[data-insp-entry]:visible").evaluateAll((a: any[]) => a.map(x => x.dataset.inspEntry).join()), "|", await p.locator("[data-insp-tab-btn]:visible").allInnerTexts(), "|", await list(p));
  }
}, 120_000);
