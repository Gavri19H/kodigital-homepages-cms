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

const panel = (p: Page) => p.evaluate(() => { const d = (globalThis as any).document; return [...d.querySelectorAll("[data-look-key]")].slice(0, 1).map((x: any) => { if (x.checkVisibility()) return "SEEN"; let e = x; while (e && !(e.hidden || getComputedStyle(e).display === "none" || (e.tagName === "DETAILS" && !e.open))) e = e.parentElement; return e ? e.cloneNode(false).outerHTML.slice(0, 200) : "?"; }); });
const shot = (p: Page, sel: string, n = 3500) => p.locator(sel).filter({ visible: true }).first().evaluate((e: any) => { const c = e.cloneNode(true); c.querySelectorAll("style,script,option:nth-child(n+4),svg").forEach((x: any) => x.remove()); return c.outerHTML.replace(/\s+/g, " "); }).then(x => x.slice(0, n), e => "none: " + String(e).slice(0, 80));
const writes = (p: Page) => p.sent.filter(x => !/preview|plan$|double/.test(x.path)).map(x => [x.method, x.path.slice(-60), x.status, x.body.slice(0, 700)]);
const dlg = async (p: Page) => [p.asked, await p.locator("[role=dialog]:visible,[role=alertdialog]:visible,dialog[open]").allInnerTexts()];
const own = { ...row, props: { ...row.props, dyn: { after_answer: { then: "message_stay", messages: { Red: { text: "Thanks" }, Blue: { text: "Thanks" } } } } } };


it("looks", async () => {
  const step = async (n: string, fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { say("STEP " + n, String(e).slice(0, 260)); } };
  const first = await s.section("Welcome", [text("w", "Welcome"), go("w_b")]);
  const sec = await s.section("Question", [{ type: "QuestionHeadline", question_id: "h", props: { text: "Title" } }, go("b"), { type: "Stack", question_id: "st", props: { dyn: { stick: { to: "top" } } }, children: [text("in", "Pinned")] }]);
  const f = await s.funnel("A", first, [sec]); s.link("one", f.id, "a");
  const p = await s.open(1280, 1000); p.setDefaultTimeout(5000); const edit = `${EDITOR}/admin/leadgen/sections/${sec}/edit?quote_id=${f.id}`;
  await p.goto(edit); await p.waitForTimeout(2000);
  await step("different here", async () => { await click(p, '[data-outline-qid="h"] [data-outline-row]'); await p.waitForTimeout(500); await click(p, '[data-insp-tab-btn="Style"]'); await p.waitForTimeout(300);
    const m = p.locator('[data-studio-module="different-here"]'); say("dh text", (await m.innerText()).slice(0, 500)); say("dh html", await shot(p, '[data-studio-module="different-here"]', 1500));
    const o = m.locator("summary:visible,button:visible"); say("dh buttons", await o.allInnerTexts()); await o.first().click(); await p.waitForTimeout(500); say("dh ui", await m.evaluate((e: any) => [...e.querySelectorAll("button,summary,input,select,[data-look-tab]")].map((x: any) => `${x.checkVisibility() ? "+" : "-"}${x.tagName} ${x.textContent.trim().slice(0, 30)} ${[...x.attributes].filter((a: any) => /^data|aria/.test(a.name)).map((a: any) => a.name + "=" + a.value).join(" ").slice(0, 100)}`).slice(0, 60).join("\n"))); });
  await step("board", async () => { await p.goto(f.edit); await p.waitForTimeout(1500); await click(p, "[data-tab=templates]"); await click(p, "[data-template-view=settings]"); await click(p, '[data-insp-screen="part-defaults"]'); await click(p, '[data-insp-tab-btn="Answers"]'); await p.waitForTimeout(500);
    await click(p, '[data-look-kind-toggle="pinned_bar"]'); await p.waitForTimeout(700); const k = p.locator('[data-look-kind="pinned_bar"]');
    say("pinned ui", await k.evaluate((e: any) => [...e.querySelectorAll("button,summary,input,select,[data-look-key]")].map((x: any) => `${x.checkVisibility() ? "+" : "-"}${x.tagName} ${x.textContent.trim().slice(0, 34)} ${[...x.attributes].filter((a: any) => /^data|aria/.test(a.name)).map((a: any) => a.name + "=" + a.value).join(" ").slice(0, 90)}`).filter((x: string) => /stuck|border|tab|save|SUMMARY|BUTTON/i.test(x)).slice(0, 90).join("\n")));
    say("stuck html", await k.evaluate((e: any) => [...e.querySelectorAll('[data-look-key*="stuck"]')].map((x: any) => { const c = x.cloneNode(true); c.querySelectorAll("option:nth-child(n+5)").forEach((o: any) => o.remove()); return c.outerHTML; }).join("\n").slice(0, 3500))); });
  await step("theme page", async () => { await p.goto(`${EDITOR}/admin/leadgen/themes`); say("t", p.url()); });
}, 300_000);
