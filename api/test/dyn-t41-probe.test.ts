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

const panel = (p: Page) => p.evaluate(() => { const d = (globalThis as any).document; return [...d.querySelectorAll("[data-look-panel]")].map((x: any) => { if (x.checkVisibility()) return "SEEN"; let e = x; while (e && !(e.hidden || getComputedStyle(e).display === "none" || (e.tagName === "DETAILS" && !e.open))) e = e.parentElement; return e ? e.cloneNode(false).outerHTML.slice(0, 200) : "?"; }); });
const shot = (p: Page, sel: string, n = 3500) => p.locator(sel).filter({ visible: true }).first().evaluate((e: any) => { const c = e.cloneNode(true); c.querySelectorAll("style,script,option:nth-child(n+4),svg").forEach((x: any) => x.remove()); return c.outerHTML.replace(/\s+/g, " "); }).then(x => x.slice(0, n), e => "none: " + String(e).slice(0, 80));
const writes = (p: Page) => p.sent.filter(x => !/preview|plan$|double/.test(x.path)).map(x => [x.method, x.path.slice(-60), x.status, x.body.slice(0, 700)]);
const dlg = async (p: Page) => [p.asked, await p.locator("[role=dialog]:visible,[role=alertdialog]:visible,dialog[open]").allInnerTexts()];
const own = { ...row, props: { ...row.props, dyn: { after_answer: { then: "message_stay", messages: { Red: { text: "Thanks" }, Blue: { text: "Thanks" } } } } } };
it("panels", async () => {
  const first = await s.section("Welcome", [text("w", "Welcome"), go("w_b")]);
  const sec = await s.section("Question", [own, text("t", "Sample"), { type: "QuestionHeadline", question_id: "h", props: { text: "Title" } }, go("b"), { type: "Stack", question_id: "st", props: { dyn: { stick: { to: "top" } } }, children: [text("in", "Pinned")] }]);
  const f = await s.funnel("A", first, [sec]); s.link("one", f.id, "a");
  const p = await s.open(1280, 1000); const edit = `${EDITOR}/admin/leadgen/sections/${sec}/edit?quote_id=${f.id}`;
  await p.goto(edit); await p.waitForTimeout(2000);
  for (const q of ["h", "st"]) { await click(p, `[data-outline-qid="${q}"] [data-outline-row]`); await p.waitForTimeout(400);
    for (const n of ["Content", "Style", "Animation"]) { await click(p, `[data-insp-tab-btn="${n}"]`); say(`panel ${q} ${n}`, await panel(p)); } }
  await click(p, '[data-insp-tab-btn="Style"]'); say("look html st", await shot(p, "[data-look-panel]"));
  await click(p, '[data-outline-qid="h"] [data-outline-row]'); await p.waitForTimeout(300); await click(p, '[data-insp-tab-btn="Style"]'); say("look html h", await shot(p, "[data-look-panel]", 6000));
  // toast of its own
  await click(p, '[data-outline-qid="q_c"] [data-outline-row]'); await click(p, '[data-insp-tab-btn="Content"]'); await p.waitForTimeout(300);
  for (const [c, o] of [["message-look", "Soft"], ["corners", "Rounded"], ["where-it-shows", "Under the answers"]]) await click(p, `[data-insp-control="part-choice/action/message-after-an-answer/${c}"] [data-insp-option="${o}"]`);
  say("message box", await shot(p, 'details:has([data-insp-control*="message-look"]), [data-insp-section]:has([data-insp-control*="message-look"])', 300)); say("follow", await find(p, "[Ff]ollow the theme"));
  p.sent.length = 0; await p.locator("#lg-section-save").click(); await p.waitForTimeout(500); say("save dlg", await dlg(p)); await p.locator("[data-insp-save-all]:visible").first().click().catch(() => {}); await p.waitForTimeout(3000); say("save writes", writes(p));
  await click(p, '[data-outline-qid="q_c"] [data-outline-row]'); await click(p, '[data-insp-tab-btn="Content"]'); await p.waitForTimeout(300); say("follow after save", await find(p, "[Ff]ollow the theme"));
  const fb = p.locator("button:visible").filter({ hasText: /Follow the theme/ }).first(); p.sent.length = 0; if (await fb.count()) { await fb.click(); await p.waitForTimeout(600); say("follow asks", await dlg(p)); say("follow around", await shot(p, "[data-insp-control*='message-look'] ~ *, div:has(> button:text('Follow the theme'))", 1500)); say("follow writes", writes(p)); }
  // whole funnel
  await p.goto(edit); await p.waitForTimeout(1500); await click(p, '[data-outline-view="part-answer-toast"]'); await click(p, '[data-insp-tab-btn="Style"]'); await click(p, '[data-insp-control="part-answer-toast/style/look"] button:text-is("Outline")'); await click(p, '[data-insp-control="part-answer-toast/style/corners"] [data-insp-option="Square"]');
  p.sent.length = 0; await click(p, 'button:text-is("Use for whole funnel")'); for (let i = 0; i < 4; i++) { await p.waitForTimeout(700); say("whole " + i, [await dlg(p), writes(p)]); } say("whole html", await shot(p, '[data-insp-control="part-answer-toast/style/look-for-the-whole-funnel"]', 2500));
  // text reset
  await p.goto(edit); await p.waitForTimeout(1500); await click(p, '[data-outline-qid="t"] [data-outline-row]'); await click(p, '[data-insp-tab-btn="Style"]'); const col = p.locator('[data-insp-control="part-text/style/text-colour"] select:visible'); say("colours", await col.evaluate((e: any) => [...e.options].map((o: any) => o.value + "=" + o.text)));
  await col.selectOption({ label: "Muted text" }).catch(e => say("no muted", String(e).slice(0, 100))); await p.waitForTimeout(300); await click(p, 'button:text-is("Reset to theme")'); await p.waitForTimeout(900); say("reset dlg", await dlg(p)); say("reset says", await shot(p, '[data-insp-control="part-text/style/look-for-the-whole-funnel"]', 1800)); say("follows", await find(p, "[Ff]ollows"));
  // theme pages
  await p.goto(f.edit); await p.waitForTimeout(1500); await click(p, "[data-tab=templates]"); await click(p, "[data-template-view=settings]");
  for (const sc of await p.locator("[data-insp-screen]:visible").evaluateAll(l => l.map((e: any) => e.dataset.inspScreen))) { await click(p, `[data-insp-screen="${sc}"]`).catch(() => {}); await p.waitForTimeout(200); for (const n of await p.locator("[data-insp-tab-btn]:visible").evaluateAll(l => l.map((e: any) => e.dataset.inspTabBtn))) { await click(p, `[data-insp-tab-btn="${n}"]`).catch(() => {}); await p.waitForTimeout(100); const v = await panel(p); if (v.includes("SEEN")) say("SEEN at", `${sc} / ${n}`); } }
  say("board panel", await panel(p)); say("board look", await shot(p, "[data-look-panel]", 1500)); say("kinds", await p.locator("[data-look-kind-toggle]").evaluateAll(l => l.map((e: any) => e.dataset.lookKindToggle + "=" + e.textContent.trim())));
  const sb = p.locator('[data-look-kind-toggle="pinned_bar"]:visible').first(); if (await sb.count()) { await sb.click(); await p.waitForTimeout(500); say("pinned kind", await shot(p, '[data-look-kind="pinned_bar"]', 6000)); }
  await click(p, '[data-insp-screen="theme-frame"]'); await click(p, '[data-insp-tab-btn="Footer"]'); await click(p, 'button:text-is("Add a footer block")'); await p.waitForTimeout(400); say("footer block", await shot(p, '[data-insp-control="theme-frame/footer/footer-blocks-drag-to-reorder"]', 2500));
}, 300_000);
