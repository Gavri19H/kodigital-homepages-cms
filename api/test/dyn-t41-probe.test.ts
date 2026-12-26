import { afterAll, beforeAll, it } from "vitest";
import { EDITOR, openStage, type Obj, type Page } from "./helpers/t39-stage";
let s: Awaited<ReturnType<typeof openStage>>;
const say = (w: string, x: unknown) => { const t = typeof x === "string" ? x : JSON.stringify(x); for (let i = 0; i < t.length; i += 6000) console.log(`P|${w}|${t.slice(i, i + 6000)}`); };
beforeAll(async () => { s = await openStage(); }, 120_000);
afterAll(async () => { await s?.close?.(); });
const text = (id: string, w: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: w } });
const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const dump = (p: Page) => p.evaluate(() => { const d = (globalThis as any).document, vis = (e: any) => e.checkVisibility();
  return [...d.querySelectorAll("[data-insp-control]")].filter(vis).map((e: any) => e.dataset.inspControl + " «" + (e.querySelector(".form-label,label,summary")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50) + "»" +
    ([...e.querySelectorAll("[data-insp-option]")].map((o: any) => (o.getAttribute("aria-pressed") === "true" ? "*" : "") + o.dataset.inspOption).join(",") || [...e.querySelectorAll("input,select,textarea,button")].map((o: any) => o.tagName[0] + ":" + (o.type || "") + ":" + String(o.value || o.textContent).slice(0, 25)).join(","))); });
const tabs = async (p: Page, w: string) => { const names = await p.locator("[data-insp-tab-btn]:visible").evaluateAll(l => l.map((e: any) => e.dataset.inspTabBtn));
  say(w + " tabs", names);
  for (const n of names) { await p.locator(`[data-insp-tab-btn="${n}"]:visible`).first().click().catch(() => {}); await p.waitForTimeout(150); say(`${w} [${n}]`, (await dump(p)).join("\n")); } };
const outline = (p: Page) => p.locator("[data-outline-row]:visible").evaluateAll(l => l.map((e: any) => (e.closest("[data-outline-qid]")?.dataset.outlineQid ?? "-") + ":" + (e.dataset.outlineView ?? "") + ":" + e.textContent.replace(/\s+/g, " ").trim().slice(0, 40)));
it("section", async () => {
  const parts: Obj[] = [{ type: "ButtonAnswerGroup", question_id: "q_c", question_key: "c", internal_field: "c", answer_type: "enum", required: true, props: { label: "Choice", auto_advance: false }, choices: ["Red", "Blue"].map(l => ({ label: l, value: l, analytics_id: "c_" + l })) }, text("t", "Sample"), go("b")];
  const first = await s.section("Welcome", [text("w", "Welcome"), go("w_b")]), sec = await s.section("Question", parts);
  const f = await s.funnel("A", first, [sec]); s.link("one", f.id, "a");
  const p = await s.open(1280, 1000);
  await p.goto(`${EDITOR}/admin/leadgen/sections/${sec}/edit?quote_id=${f.id}`); await p.waitForTimeout(2500);
  say("outline", await outline(p));
  say("add", await p.locator("[data-part-id]").evaluateAll(l => l.map((e: any) => e.dataset.partId + "=" + e.textContent.replace(/\s+/g, " ").trim().slice(0, 40))));
  for (const q of ["q_c", "t", "b"]) { await p.locator(`[data-outline-qid="${q}"] [data-outline-row]`).first().click(); await p.waitForTimeout(400); await tabs(p, q); }
  say("views", await p.locator("[data-outline-view]").evaluateAll(l => l.map((e: any) => e.dataset.outlineView + ":" + e.textContent.trim().slice(0, 30))));
  const v = p.locator('[data-outline-view="part-answer-toast"]').first(); if (await v.count()) { await v.evaluate((e: any) => e.click()); await p.waitForTimeout(400); await tabs(p, "toast"); }
  await p.locator('[data-rail-tab="add"]').click(); await p.waitForTimeout(400);
  const ids = await p.locator("[data-part-id]").evaluateAll(l => l.map((e: any) => [e.dataset.partId, e.textContent.replace(/\s+/g, " ").trim()]));
  for (const [id, name] of ids) if (/yes|picture (answ|card)|loading|sticky|bar|progress|title|headline|company/i.test(id + name)) {
    await p.locator('[data-rail-tab="add"]').click(); await p.locator(`[data-part-id="${id}"]:visible`).first().click({ timeout: 3000 }).catch(e => say("no add " + id, String(e).slice(0, 100))); await p.waitForTimeout(500);
    say("added " + id, await p.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry").catch(() => "?")); await tabs(p, id!);
  }
  const wait = p.waitForResponse(r => r.request().method() === "PATCH", { timeout: 5000 }).catch(() => null);
  await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]"); await all.waitFor({ timeout: 3000 }).then(() => all.click(), () => {}); const res = await wait;
  say("save", [res?.status(), (await res?.text().catch(() => "gone"))?.slice(0, 600), p.asked, p.said]);
  say("stored", (s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(sec) as Obj).content_json);
}, 300_000);
it("board", async () => {
  const first = await s.section("Welcome2", [text("w", "Welcome"), go("w_b")]), sec = await s.section("Next", [text("t", "Sample"), go("b")]), f = await s.funnel("B", first, [sec]);
  const p = await s.open(1280, 1000); await p.goto(f.edit); await p.waitForTimeout(2500);
  const vis = (sel: string, a: string) => p.locator(sel + ":visible").evaluateAll((l, a) => l.map((e: any) => e.getAttribute(a) + "=" + e.textContent.replace(/\s+/g, " ").trim().slice(0, 40)), a);
  say("tabs", await vis("[data-tab]", "data-tab"));
  await p.locator("[data-tab=templates]").click(); await p.waitForTimeout(500); const views = await vis("[data-template-view]", "data-template-view"); say("template views", views);
  for (const w of views) { const id = w.split("=")[0]; await p.locator(`[data-template-view=${id}]`).first().click(); await p.waitForTimeout(700);
    say("view " + id, [await vis("[data-insp-screen]", "data-insp-screen"), await vis("[data-tplbox-pick]", "data-tplbox-pick"), await p.locator("main button:visible").evaluateAll(l => l.map((e: any) => e.textContent.trim().slice(0, 30)).filter(Boolean).slice(0, 80))]);
    for (const b of ["footer", "progress", "header"]) { const k = p.locator(`[data-tplbox-pick=${b}]:visible`).first(); if (await k.count()) { await k.click(); await p.waitForTimeout(400); say(`${id} ${b}`, await p.locator("[data-frame-key]:visible").evaluateAll(l => l.map((e: any) => e.dataset.frameKey + ":" + e.tagName + ":" + (e.type ?? "") + ":" + (e.closest("label,.form-group")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60)))); await tabs(p, `${id}/${b}`); } }
    for (const sc of (await vis("[data-insp-screen]", "data-insp-screen")).map(x => x.split("=")[0]!)) if (/progress|frame|popup|look|button|answer/i.test(sc)) { await p.locator(`[data-insp-screen="${sc}"]:visible`).first().click(); await p.waitForTimeout(300); await tabs(p, `${id}/${sc}`); } }
  say("frame", (s.db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id=?").get(f.funnel)));
  await p.goto(`${EDITOR}/admin/leadgen/themes`); await p.waitForTimeout(1500); say("themes page", (await p.locator("body").innerText()).slice(0, 1500)); say("themes links", await p.locator("a[href*=theme]:visible,button:visible").evaluateAll(l => l.map((e: any) => e.textContent.trim().slice(0, 30) + ">" + (e.getAttribute("href") ?? "") + [...e.attributes].filter((a: any) => a.name.startsWith("data-")).map((a: any) => a.name + "=" + a.value).join(",").slice(0, 80)).slice(0, 60)));
}, 300_000);
