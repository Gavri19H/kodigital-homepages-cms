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

const ui = (p: Page) => p.evaluate(() => [...(globalThis as any).document.querySelectorAll("a,button,input,select,textarea,summary,[role=button]")].filter((e: any) => e.checkVisibility()).map((e: any) => e.tagName[0] + (e.type ? "/" + e.type : "") + " «" + String(e.textContent || e.value || e.placeholder || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 45) + "» " + [...e.attributes].filter((a: any) => /^(data-|id$|name$)/.test(a.name)).map((a: any) => a.name.replace("data-", "") + "=" + a.value.slice(0, 40)).join(" ").slice(0, 130)).join("\n"));
const row = { type: "ButtonAnswerGroup", question_id: "q_c", question_key: "c", internal_field: "c", answer_type: "enum", required: true, props: { label: "Choice", auto_advance: false }, choices: ["Red", "Blue"].map(l => ({ label: l, value: l, analytics_id: "c_" + l })) };
it("section", async () => {
  const first = await s.section("Welcome", [text("w", "Welcome"), go("w_b")]), sec = await s.section("Question", [row, text("t", "Sample"), go("b"), { type: "LoadingSteps", question_id: "ls", props: { steps: ["Checking"] } }]);
  const f = await s.funnel("A", first, [sec]); s.link("one", f.id, "a");
  const p = await s.open(1280, 1000);
  await p.goto(`${EDITOR}/admin/leadgen/sections/${sec}/edit?quote_id=${f.id}`); await p.waitForTimeout(2500);
  say("ui editor", await ui(p));
  await p.locator('[data-outline-qid="q_c"] [data-outline-row]').first().click(); await p.waitForTimeout(300);
  const act = p.locator('[data-insp-control="part-choice/action/after-an-answer"]:visible').first();
  say("after opts", await act.locator("select").first().evaluate((e: any) => [...e.options].map((o: any) => o.value + "=" + o.text))); say("after html", (await act.evaluate((e: any) => e.outerHTML)).slice(0, 2500));
  await act.locator("select").first().selectOption({ label: "Show a message and stay" }).catch(e => say("no stay", String(e).slice(0, 200)));
  const msg = p.locator('[data-insp-control="part-choice/action/message-after-an-answer/message-per-answer"]:visible').first();
  say("msg html", (await msg.evaluate((e: any) => e.outerHTML)).slice(0, 3000));
  await msg.locator("textarea").nth(0).fill("Thanks"); await msg.locator("textarea").nth(1).fill("Thanks"); await p.waitForTimeout(400);
  say("content after", (await dump(p)).filter(x => /message|after-an/.test(x)).join("\n"));
  say("outline after", await outline(p)); say("views", await p.locator("[data-outline-view]").evaluateAll(l => l.map((e: any) => e.dataset.outlineView + ":" + e.textContent.trim().slice(0, 30))));
  const v = p.locator('[data-outline-view="part-answer-toast"]').first(); if (await v.count()) { await v.evaluate((e: any) => e.click()); await p.waitForTimeout(400); await tabs(p, "toast"); say("ui toast", await ui(p)); }
  const wait = p.waitForResponse(r => r.request().method() === "PATCH", { timeout: 5000 }).catch(() => null);
  await p.locator("#lg-section-save").click(); await p.waitForTimeout(600); say("ask", await p.locator("[role=dialog]:visible,dialog[open]").allInnerTexts()); const all = p.locator("[data-insp-save-all]:visible"); if (await all.count()) await all.click(); const res = await wait; say("save", [res?.status(), res?.url(), p.asked]); await p.waitForTimeout(2500);
  say("stored", (s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(sec) as Obj).content_json);
  say("outline2", await outline(p));
  await p.locator("[data-outline-current-section]").click().catch(() => {}); await p.waitForTimeout(300); await tabs(p, "sectionrow");
  await p.locator("[data-preview-show]").first().click(); await p.waitForTimeout(2500); say("frames preview", await p.locator("iframe").evaluateAll(l => l.map((e: any) => [e.id, e.className, e.parentElement.className, JSON.stringify({ ...e.parentElement.dataset }), e.clientWidth, e.clientHeight, e.checkVisibility()]))); say("ui preview", await ui(p));
  await p.goto(`${EDITOR}/admin/leadgen/developer?section=${sec}&quote_id=${f.id}`); await p.waitForTimeout(2500); say("ui dev", (await ui(p)).slice(0, 5000)); await p.locator("[data-play-screen]").first().click(); await p.waitForTimeout(3000);
  say("frames play", await p.locator("iframe").evaluateAll(l => l.map((e: any) => [e.id, e.className, e.parentElement.className, e.clientWidth, e.checkVisibility()]))); say("play sent", p.sent.slice(-4).map(x => [x.path, x.status, x.body.slice(0, 300)]));
}, 300_000);
it("board", async () => {
  const first = await s.section("Welcome2", [text("w", "Welcome"), go("w_b")]), sec = await s.section("Next", [text("t", "Sample"), go("b")]), f = await s.funnel("B", first, [sec]);
  const pop = await s.section("Pop", [text("x", "Pop"), go("x_b")], { display_mode: "popup" });
  const p = await s.open(1280, 1000); await p.goto(f.edit); await p.waitForTimeout(2500);
  await p.locator("[data-tab=themes]").click(); await p.waitForTimeout(1500); say("ui themes tab", await ui(p)); say("sections of theme tab", await p.locator("iframe").evaluateAll(l => l.map((e: any) => [e.src, e.className, e.clientWidth])));
  await p.locator("[data-tab=templates]").click(); await p.locator("[data-template-view=settings]").click(); await p.waitForTimeout(500);
  for (const sc of ["part-defaults", "theme-library"]) { await p.locator(`[data-insp-screen="${sc}"]:visible`).first().click(); await p.waitForTimeout(500); await tabs(p, sc); }
  await p.locator("[data-tab=dyn-popups]").click(); await p.waitForTimeout(1500); say("ui popups", (await ui(p)).slice(0, 9000)); await tabs(p, "popups");
  await p.locator('[data-insp-control="fn-popups/opens/pop-ups-in-this-funnel"] button:visible').first().click().catch(e => say("no rule add", String(e).slice(0, 200))); await p.waitForTimeout(700); say("ui rule", (await ui(p)).slice(0, 12000));
  void pop;
  await p.goto(`${EDITOR}/admin/leadgen/themes`); await p.waitForTimeout(1200); await p.locator("button:visible,a:visible").filter({ hasText: "New theme" }).first().click(); await p.waitForTimeout(1500); say("ui new theme", await ui(p)); say("theme url", p.url()); say("theme sent", p.sent.slice(-3).map(x => [x.method, x.path, x.status, x.body.slice(0, 500)]));
}, 300_000);
