// A look around for batch T108's set-up: thrown away afterwards.
import { appendFileSync, mkdirSync } from "node:fs";
import { it } from "vitest";
import { go_on, openStage, text } from "./helpers/t41-stage";
import { editSection, go } from "./helpers/t39-stage";
declare const document: any; // eslint-disable-line @typescript-eslint/no-explicit-any

it("looks around", async () => {
  const dir = process.env.HAND_PICTURES ?? "/tmp/t108"; mkdirSync(dir, { recursive: true });
  const log = (what: string, v: unknown) => appendFileSync(`${dir}/look.txt`, `\n## ${what}\n${typeof v === "string" ? v : JSON.stringify(v)}\n`);
  const s = await openStage({ usVisitor: true, runtimeAssets: true });
  try {
    const [start, result, end] = [await s.section("Start", [text("t_a", "Welcome."), go_on("b_a")]), await s.section("Result", [text("t_b", "Your result."), go_on("b_b")]), await s.section("End", [text("t_c", "Bye."), go_on("b_c")])];
    const f = await s.funnel("Scales", start!, [result!, end!]);
    await s.send("PUT", `/funnels/${f.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" } } });
    s.link("one", f.id, "scales");
    const p = await s.open(1280, 1000);
    await go(p, editSection(result!, f.id));
    const buttons = () => p.evaluate(() => [...document.querySelectorAll("button,summary,[role=switch],input[type=checkbox]")].filter((e: any) => e.checkVisibility()).map((e: any) => `${e.tagName} ${[...e.attributes].filter((a: any) => /^(data-|id|aria-(label|pressed|checked))/.test(a.name)).map((a: any) => `${a.name}=${a.value}`).join(" ").slice(0, 120)} "${e.textContent.replace(/\s+/g, " ").trim().slice(0, 50)}"`).join("\n"));
    log("buttons", await buttons());
    for (let i = 0; i < 20 && !await p.locator("[data-part-id]:visible").count(); i++) { await p.locator('[data-rail-tab="add"]').click().catch(() => {}); await p.waitForTimeout(250); }
    log("parts", await p.evaluate(() => [...document.querySelectorAll("[data-part-id]")].map((e: any) => `${e.dataset.partId}=${e.textContent.replace(/\s+/g, " ").trim().slice(0, 30)}`).join("; ")));
    const scale = p.locator("[data-part-id]").filter({ hasText: /^\s*Scale/ }).first();
    log("scale piece", await scale.evaluate((e: any) => e.outerHTML.slice(0, 500)).catch(String));
    await scale.click({ timeout: 5000 }).catch(e => log("no click", String(e)));
    await p.waitForTimeout(1500);
    const panel = () => p.evaluate(() => [...document.querySelectorAll("[data-insp-control]")].map((e: any) => `${e.checkVisibility() ? "+" : "-"} ${e.dataset.inspControl} | ${e.innerText.replace(/\s+/g, " ").slice(0, 110)} | ${[...e.querySelectorAll("input,select,textarea")].map((i: any) => `${i.tagName}:${i.type}:${i.getAttribute("aria-label") ?? ""}=${i.type === "checkbox" ? i.checked : i.value}`).join(", ").slice(0, 200)}`).join("\n"));
    for (const tab of await p.locator("[data-insp-tab-btn]:visible").evaluateAll((l: any[]) => l.map(e => e.dataset.inspTabBtn))) {
      await p.locator(`[data-insp-tab-btn="${tab}"]:visible`).first().click(); await p.waitForTimeout(400);
      log(`tab ${tab}`, await panel());
      await p.screenshot({ path: `${dir}/tab-${tab}.png` });
    }
    const outline = await p.evaluate(() => [...document.querySelectorAll("[data-outline-qid]")].map((e: any) => `${e.dataset.outlineQid}=${e.textContent.replace(/\s+/g, " ").trim().slice(0, 40)}`).join("; "));
    log("outline", outline);
    const frame = await (await p.locator("#lg-studio-canvas-frame").elementHandle())!.contentFrame();
    log("canvas", await frame!.evaluate(() => document.body.innerHTML.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, "").slice(0, 9000)));
    log("buttons after", await buttons());
  } finally { await s.close(); }
}, 240_000);
