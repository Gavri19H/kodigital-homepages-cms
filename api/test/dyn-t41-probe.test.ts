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

const find = (p: Page, re: string) => p.evaluate(re => { const r = new RegExp(re); return [...(globalThis as any).document.querySelectorAll("body *")].filter((e: any) => !/SCRIPT|STYLE|OPTION/.test(e.tagName) && !e.children.length && r.test(e.textContent)).map((e: any) => `${e.checkVisibility() ? "seen" : "hidden"} ${e.parentElement.outerHTML.slice(0, 260)}`).slice(0, 12); }, re);
const click = (p: Page, sel: string) => p.locator(sel + ":visible").first().click({ timeout: 4000 });
it("theme", async () => {
  const first = await s.section("Welcome", [text("w", "Welcome"), go("w_b")]);
  const sec = await s.section("Question", [{ ...row, props: { ...row.props, dyn: { after_answer: { then: "message_stay", messages: { Red: { text: "Thanks" }, Blue: { text: "Thanks" } } } } } }, text("t", "Sample"), { type: "QuestionHeadline", question_id: "h", props: { text: "Title" } }, go("b")]);
  const f = await s.funnel("A", first, [sec]); s.link("one", f.id, "a");
  const p = await s.open(1280, 1000);
  await p.goto(`${EDITOR}/admin/leadgen/themes`); await p.waitForTimeout(1200); await p.locator("button:visible,a:visible").filter({ hasText: "New theme" }).first().click(); await p.waitForTimeout(1200);
  await click(p, '[data-insp-screen="part-defaults"]'); await click(p, '[data-insp-tab-btn="Short messages"]');
  for (const [c, o] of [["style", "Solid"], ["corners", "Pill"], ["position", "Top of the screen"]]) await click(p, `[data-insp-control="part-defaults/short-messages/${c}"] [data-insp-option="${o}"]`);
  await click(p, "[data-insp-host-save]"); await p.waitForTimeout(1500); say("theme saved", [p.url(), p.asked, p.sent.filter(x => !/preview/.test(x.path)).map(x => [x.method, x.path, x.status, x.body.slice(0, 900)])]);
  say("Looks on theme page", await find(p, "\\bLooks\\b|Pinned bar|Entrance")); say("theme ui", (await ui(p)).split("\n").slice(13, 60).join("\n"));
  p.sent.length = 0;
  await p.goto(f.edit); await p.waitForTimeout(2000); await click(p, "[data-tab=templates]"); await click(p, "[data-template-view=settings]"); await click(p, '[data-insp-screen="theme-library"]');
  const pick = p.locator('[data-insp-control="theme-library/this-funnel/theme"] select:visible'); say("theme options", await pick.evaluate((e: any) => [...e.options].map((o: any) => o.value + "=" + o.text)));
  await pick.selectOption({ index: 1 }); await p.waitForTimeout(800); say("after pick", p.sent.filter(x => !/preview/.test(x.path)).map(x => [x.method, x.path, x.status, x.body.slice(0, 500)])); await click(p, "#lg-variant-save"); await p.waitForTimeout(1500);
  say("after save", p.sent.filter(x => !/preview/.test(x.path)).map(x => [x.method, x.path, x.status, x.body.slice(0, 500)])); say("row", s.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id=?").get(f.funnel));
  say("Looks in board settings", await find(p, "\\bLooks\\b|Pinned bar|Entrance")); await click(p, "[data-tab=themes]"); await p.waitForTimeout(800); say("Looks on themes tab", await find(p, "\\bLooks\\b|Pinned bar|Entrance"));
  say("themes tab rest", (await ui(p)).split("\n").filter(x => !/lg-theme-(card|filter)/.test(x)).join("\n"));
  await p.goto(`${EDITOR}/admin/leadgen/sections/${sec}/edit?quote_id=${f.id}`); await p.waitForTimeout(2000);
  say("Looks in section", await find(p, "\\bLooks\\b|Pinned bar|Entrance")); await click(p, '[data-outline-view="part-answer-toast"]'); await p.waitForTimeout(500); await tabs(p, "toast"); say("ui toast", (await ui(p)).split("\n").slice(20).join("\n"));
  await click(p, '[data-outline-qid="h"] [data-outline-row]'); await p.waitForTimeout(500); say("Looks with headline", await find(p, "\\bLooks\\b|Pinned bar|Entrance")); 
  p.sent.length = 0; await click(p, '[data-outline-view="part-answer-toast"]'); await p.waitForTimeout(300); for (const n of await p.locator("[data-insp-tab-btn]:visible").evaluateAll(l => l.map((e: any) => e.dataset.inspTabBtn))) { await click(p, `[data-insp-tab-btn="${n}"]`); const b = p.locator('button:visible').filter({ hasText: "Use for whole funnel" }).first(); if (await b.count()) { await b.click(); await p.waitForTimeout(700); say("whole funnel asked", [p.asked, p.sent.map(x => [x.method, x.path, x.status, x.body.slice(0, 700)]), await p.locator("[role=dialog]:visible,dialog[open]").allInnerTexts()]); break; } }
  for (const u of [`/admin/leadgen/developer?section=${sec}&quote_id=${f.id}`]) { await p.goto(EDITOR + u); await p.waitForTimeout(1500); say("Looks on dev", await find(p, "\\bLooks\\b|Pinned bar|Entrance")); say("ui dev", (await ui(p)).split("\n").filter(x => !/theme-card/.test(x)).slice(0, 45).join("\n")); }
  say("nav", await p.locator("a[href*='/admin/leadgen']").evaluateAll(l => [...new Set(l.map((e: any) => e.getAttribute("href") + "=" + e.textContent.trim().slice(0, 20)))].slice(0, 40)));
}, 300_000);
