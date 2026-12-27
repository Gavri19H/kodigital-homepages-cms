// @ts-nocheck
import { mkdirSync } from "node:fs";
import { afterAll, beforeAll, describe, it } from "vitest";
import { editSection, go, openStage, words, type Obj, type Stage } from "./helpers/t39-stage";
let s: Stage;
const OUT = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(OUT, { recursive: true });
const btn = (id: string, label: string, action?: Obj): Obj => ({ type: "ContinueButton", question_id: id, props: { label, ...(action && { dyn: { button_action: action } }) } });
beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false }); }, 60_000);
afterAll(async () => { await (s as any)?.close?.(); });
describe("look", () => { for (const width of [1280, 390]) it("gift " + width, async () => {
  const say = (...a: unknown[]) => console.log("SEE", width, ...a.map(x => typeof x === "string" ? x : JSON.stringify(x)));
  const welcome = await s.section("Welcome", [words("Welcome", 1), btn("b_next", "Continue", { do: "continue" }), { type: "Stack", container_id: "g", question_id: "g", props: {}, children: [btn("b_gift", "Gift", { do: "skip" })] }]);
  const nxt = await s.section("Next", [words("Next", 2), btn("b_n2", "Continue", { do: "continue" })]);
  const q = await s.funnel("Gifts " + width, welcome, [nxt]);
  await s.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const p = await s.open(width, 900);
  p.on("console", m => { if (!/DevTools/.test(m.text())) say("console", m.type(), m.text().slice(0, 300)); });
  p.on("response", r => { if (r.status() >= 400) say("http", r.status(), r.url().slice(-90)); });
  await go(p, editSection(welcome, q.id));
  const row1 = p.locator('[data-outline-qid="b_gift"] [data-outline-row]').first();
  if (!await row1.isVisible()) await p.getByText("Layers", { exact: true }).filter({ visible: true }).first().click({ timeout: 3000 }).catch(e => say("layers", e.message.slice(0, 150)));
  await row1.click({ timeout: 8000 }).catch(e => say("pick", e.message.slice(0, 300)));
  await p.waitForTimeout(1000);
  const action = p.locator('[data-insp-control$="/action/on-tap"] select').first();
  for (const t of ["Content", "Action"]) if (!await action.isVisible()) await p.locator(`[data-insp-tab-btn="${t}"]`).filter({ visible: true }).first().click({ timeout: 2000 }).catch(() => {});
  await p.screenshot({ path: `${OUT}/studio-${width}.png` });
  say("options", await p.locator('select[data-l4="action"]').evaluateAll(l => l.map(e => [e.closest("[data-insp-control]")?.dataset.inspControl, e.textContent.slice(0, 300)])));
  await action.selectOption({ label: "Open scratch card" }, { timeout: 8000, force: true });
  await p.getByText("Scratch card made").first().waitFor({ timeout: 15_000 });
  const l7 = await s.send("GET", `/dyn/l7/settings?quote=${q.id}`);
  say("rules", l7.rules);
  const card = l7.rules.at(-1).popup, row = await s.send("GET", `/sections/${card}`);
  const content = typeof row.content_json === "string" ? JSON.parse(row.content_json) : row.content_json ?? row.section?.content_json;
  say("card", content);
  const cover = content.components[0];
  (cover.children ??= []).push(words("Your prize", 9));
  await s.send("PATCH", `/sections/${card}`, { content_json: { components: content.components } });
  const tag = l7.rules.map((r: Obj) => r.popup === card ? { ...r, shape: "sheet" } : r);
  await s.send("PUT", `/dyn/l7/settings?quote=${q.id}`, { rules: tag }).catch((e: Error) => say("rule", e.message.slice(0, 300)));
  await p.getByRole("button", { name: "Preview", exact: true }).filter({ visible: true }).first().click();
  await p.locator("[data-overlay-page] iframe").nth(1).waitFor(); await p.waitForTimeout(2500);
  await p.screenshot({ path: `${OUT}/both-${width}.png` });
  for (const key of ["phone", "desktop"]) {
    const el = p.locator(`[data-overlay-page=${key}] iframe`), f = p.frameLocator(`[data-overlay-page=${key}] iframe`), body = f.locator("body");
    const dump = () => body.evaluate((b: any) => { const w = window as any, d = document as any, c = JSON.parse(d.getElementById("lg-config").textContent);
      return { opens: d.documentElement.hasAttribute("data-preview-opens"), quote: c.dyn?.quote?.popups, secs: c.sections.map((x: any) => [x.section_public_id, x.display_mode, JSON.stringify(x.components).slice(0, 260)]),
        els: [...d.querySelectorAll("[data-lg-section]")].map((x: any) => [x.getAttribute("data-lg-section-id"), x.hidden, x.innerText.slice(0, 60)]), packs: [...d.querySelectorAll("script")].map((x: any) => x.getAttribute("data-lg-dyn-pack") ?? x.textContent.length),
        actions: Object.keys(w.__LG_DYN__?.actions ?? {}), host: d.querySelector(".lg-dyn-popup-host")?.outerHTML.slice(0, 500), rect: d.querySelector(".lg-dyn-popup-host>[data-lg-section]")?.getBoundingClientRect(), inner: [w.innerWidth, w.innerHeight] }; });
    say(key, "before", await dump());
    await body.evaluate((b: any) => { addEventListener("click", (e: any) => { (window as any).hit = [e.target.outerHTML.slice(0, 250), e.detail]; }, true); });
    const gift = f.getByText("Gift", { exact: true }).first();
    const press = async (n = 1) => gift.click({ clickCount: n, timeout: 5000 }).catch(e => say(key, "press", e.message.slice(0, 300)));
    await f.getByText("Continue", { exact: true }).first().click({ timeout: 5000 }).catch(e => say("continue", e.message.slice(0, 200))); await p.waitForTimeout(500);
    say(key, "after Continue", await body.innerText());
    await press(2); await p.waitForTimeout(1500);
    say(key, "after Gift", await dump(), await body.evaluate(() => (window as any).hit ?? null));
    await p.screenshot({ path: `${OUT}/gift-${key}-${width}.png` });
    await f.getByRole("button", { name: "Close", exact: true }).click({ timeout: 4000 }).catch(e => say(key, "close", e.message.slice(0, 200)));
    await p.waitForTimeout(700); say(key, "after Close", await body.innerText());
  }
  await p.context().close();
}, 60_000); });
