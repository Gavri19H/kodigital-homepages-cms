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



it("answers", async () => {
  const p = await s.open(1280, 1000); p.setDefaultTimeout(5000);
  for (const l of ["card", "list", "grid"]) for (const body of [{ controls: { field_height: "medium", button_size: "m", corners: "rounded", answer_layout: l } }]) { const r = await s.ask("/api/admin/leadgen/themes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "L " + l, roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" }, typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, ...body }) }); say("layout " + l, (await r.text()).slice(0, 700)); }
  await p.goto(`${EDITOR}/admin/leadgen/themes?theme=thm_l-list`); await p.waitForTimeout(1200); await click(p, '[data-insp-screen="part-defaults"]'); await click(p, '[data-insp-tab-btn="Answers"]'); say("answers tab", (await p.locator('[data-insp-entry="part-defaults"]').innerText()).slice(0, 900));
  say("stored html", await shot(p, '[data-insp-control*="stored-values-parts"]', 1500)); say("layout words", await find(p, "[Aa]nswer layout"));
}, 100_000);
