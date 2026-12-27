// @ts-nocheck
import { mkdirSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "vitest";
import { editSection, go, openStage, words, type Obj, type Stage } from "./helpers/t39-stage";
let s: Stage;
const OUT = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(OUT, { recursive: true });
const btn = (id: string, label: string, action?: Obj): Obj => ({ type: "ContinueButton", question_id: id, props: { label, ...(action && { dyn: { button_action: action } }) } });
beforeEach(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false }); }, 60_000);
afterEach(async () => { await (s as any)?.close?.(); });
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
  await action.selectOption({ label: "Open scratch card" }, { timeout: 8000, force: true });
  await p.getByText("Scratch card made").first().waitFor({ timeout: 15_000 }).catch(async e => { say("made", e.message.slice(0, 120), await p.locator("[data-l4-new-popup]").allInnerTexts()); await p.screenshot({ path: `${OUT}/made-${width}.png` }); });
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

  const wrow = await s.send("GET", `/sections/${welcome}`);
  const wc = wrow.content_json ?? wrow.section?.content_json, base = (typeof wc === "string" ? JSON.parse(wc) : wc).components as Obj[];
  const lines = Array.from({ length: 45 }, (_, i) => words("Line " + (i + 1), 100 + i));
  const giftAt = base.findIndex(c => JSON.stringify(c).includes("b_gift")), gift = JSON.parse(JSON.stringify(base[giftAt]).replace(/"button_action":\{[^}]*\}/, `"button_action":{"do":"popup_open","popup":"${card}"}`)) as Obj, rest = base.filter((_, i) => i !== giftAt);
  base[giftAt] = gift; say("gift", gift);
  const variants: [string, Obj[], string][] = [["short", base, "sheet"], ["top", [...base, ...lines], "sheet"], ["topcard", [...base, ...lines], "card"], ["last", [...rest, ...lines, gift], "sheet"], ["none", [...rest, ...lines], "sheet"]];
  const ov = p.locator("[data-preview-overlay]");
  for (const [name, components, shape] of variants) try {
    await s.send("PATCH", `/sections/${welcome}`, { content_json: { components } });
    await s.send("PUT", `/dyn/l7/settings?quote=${q.id}`, { rules: l7.rules.map((r: Obj) => r.popup === card ? { ...r, shape } : r) });
    await go(p, editSection(welcome, q.id));
    await p.getByRole("button", { name: "Preview", exact: true }).filter({ visible: true }).first().click();
    await p.locator("[data-overlay-page] iframe").nth(1).waitFor(); await p.waitForTimeout(1500);
    const sizes = () => ov.evaluate((o: any) => [...o.querySelectorAll("iframe")].map((f: any) => [f.style.width, f.style.height, f.style.transform, f.inert, Math.round(f.getBoundingClientRect().height)]));
    say(name, "frames", await sizes());
    for (const key of ["phone", "desktop"]) {
      const el = p.locator(`[data-overlay-page=${key}] iframe`), f = p.frameLocator(`[data-overlay-page=${key}] iframe`), body = f.locator("body");
      const at = () => body.evaluate((b: any) => { const w = window as any, d = document as any, e = d.scrollingElement; const r = (x: any) => { if (!x) return null; const c = x.getBoundingClientRect(); return [c.left, c.top, c.right, c.bottom].map(Math.round); };
        const vis = [...d.querySelectorAll("body *")].filter((x: any) => !x.children.length && /^Line \d+$/.test(x.textContent.trim())).filter((x: any) => { const c = x.getBoundingClientRect(); return c.top >= 0 && c.bottom <= w.innerHeight; }).map((x: any) => x.textContent.trim());
        return { inner: [w.innerWidth, w.innerHeight], client: e.clientWidth, sw: e.scrollWidth, sh: e.scrollHeight, y: Math.round(w.scrollY), lines: [vis[0], vis.at(-1)], pop: r([...d.querySelectorAll(".lg-dyn-popup-host>[data-lg-section]")].find((x: any) => x.getBoundingClientRect().height)), close: r([...d.querySelectorAll(".lg-dyn-popup-host button")].find((x: any) => /close/i.test(x.getAttribute("aria-label") || x.textContent))) }; });
      await el.evaluate((x: any) => x.scrollIntoView({ block: "start" })); await p.waitForTimeout(200);
      say(name, key, "start", await at());
      if (name === "none") { await p.screenshot({ path: `${OUT}/${name}-${key}-${width}.png` }); continue; }
      const outer = () => ov.evaluate((o: any) => Math.round(o.scrollTop));
      const box = (await el.boundingBox())!, x = box.x + box.width / 2, y = Math.min(Math.max(box.y + 60, 150), 850);
      const wheel = async (dy: number, n: number) => { await p.mouse.move(x, y); for (let i = 0; i < n; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(60); } await p.waitForTimeout(400); };
      if (name === "top") {
        await ov.evaluate((o: any) => { o.scrollTop = 0; }); await el.evaluate((e: any) => { const o = e.closest("[data-preview-overlay]"); o.scrollTop = Math.max(0, e.getBoundingClientRect().top - 140); });
        const b2 = (await el.boundingBox())!, o0 = await outer(); const yy = Math.max(b2.y + 40, 20);
        const w2 = async (dy: number, n: number) => { await p.mouse.move(x, yy); for (let i = 0; i < n; i++) { await p.mouse.wheel(0, dy); await p.waitForTimeout(60); } await p.waitForTimeout(500); };
        await w2(300, 12); say(key, "wheel down", await at(), "overlay", o0, await outer()); await p.screenshot({ path: `${OUT}/end-${key}-${width}.png` });
        await w2(120, 3); say(key, "wheel on at the end: overlay", await outer(), "max", await ov.evaluate((o: any) => o.scrollHeight - o.clientHeight));
        await p.mouse.wheel(0, -9000); await p.waitForTimeout(500); await body.evaluate(() => scrollTo(0, 0));
      }
      if (name === "last") { await wheel(300, 14); say(key, "gift by wheel", await at()); }
      const g = f.getByText("Gift", { exact: true }).first();
      for (const turn of name === "last" ? [1, 2] : [1]) {
        await g.click({ timeout: 5000 }).catch((e: Error) => say(name, key, "press", e.message.slice(0, 300))); await p.waitForTimeout(1000);
        say(name, key, "open", turn, await at());
        if (turn === 1) await p.screenshot({ path: `${OUT}/${name}-${key}-${width}.png` });
        await f.getByRole("button", { name: "Close", exact: true }).click({ timeout: 4000 }).catch((e: Error) => say(name, key, "close", e.message.slice(0, 200)));
        await p.waitForTimeout(600); say(name, key, "closed", await at());
      }
    }
    if (name === "top") {
      for (const b of ["phone", "desktop", "both"]) { await p.locator(`[data-overlay-show=${b}]`).click(); await p.waitForTimeout(400); say("only", b, await sizes()); }
      await p.locator("[data-overlay-replay]").click(); await p.waitForTimeout(1500); say("replay", await sizes());
      await ov.locator("select").first().selectOption({ index: 1 }); await p.waitForTimeout(2500); say("theme", await sizes());
    }
  } catch (e: any) { say(name, "FAILED", e.message.slice(0, 400)); }
  await p.context().close();
}, 170_000); });
