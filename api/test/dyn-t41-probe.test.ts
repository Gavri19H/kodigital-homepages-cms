import { afterAll, beforeAll, it } from "vitest";
import { png } from "./helpers/media-browser";
import { EDITOR, canvas, openPart, openStage, option, play, save, stored, tab, title, type Obj, type Page } from "./helpers/t41-stage";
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






it("label", async () => {
  await s.env.MEDIA.put("square-one.png", new Blob([new Uint8Array(png(300, 300, 60))]), { httpMetadata: { contentType: "image/png" } });
  const sec = await s.section("P", [{ type: "ImageCardAnswerGrid", question_id: "q_p", question_key: "p", internal_field: "p", answer_type: "enum", required: false, props: { dyn: { answer_order: { order: "as_listed" }, answer_media: { tile_size: "fill_row" }, motion: { enter: "fade_up" }, answer_style: { look: "photo_band" } } }, choices: ["One", "Two"].map(l => ({ label: l, value: l, analytics_id: "p_" + l, imageMediaId: "square-one.png", image_alt: l })) }, go("b")]);
  const f = await s.funnel("P", await s.section("W", [text("w", "Welcome"), go("w_b")]), [sec]); const p = await s.open(1280, 1000), L = "part-picture-answers/style/";
  const facts = async (n: string) => { const c = await canvas(p, 1280); say(n, [await Promise.all(["look", "label-style", "answers-per-row", "answer-text"].map(k => p.locator(`[data-insp-control="${L}${k}"]`).first().evaluate((e: any) => [...e.querySelectorAll("button")].map((b: any) => `${b.textContent.trim()}${b.disabled ? "(off)" : ""}:${b.getAttribute("aria-pressed")}`).join(",")))),
    await c.evaluate(() => { const g = globalThis as any; return [...g.document.querySelectorAll("[data-lg-choice]")].map((b: any) => [...b.querySelectorAll("*"), b].map((x: any) => { const r = x.getBoundingClientRect(), k = g.getComputedStyle(x); return `${x.tagName}.${x.className} ${[r.left, r.top, r.width, r.height].map(Math.round)} ${k.backgroundColor} ${k.textAlign} ${x.naturalWidth ?? ""}`; })); })]); await p.screenshot({ path: `/tmp/hand-pictures/label-${n}.png` }); };
  await openPart(p, sec, f.id, "q_p"); await tab(p, "Style"); await facts("open"); await option(p, L + "label-style", "Pill"); await facts("pill with the look"); await option(p, L + "look", "Photo with label bar"); await facts("look pressed again"); await option(p, L + "label-style", "Pill"); await facts("pill pressed"); await option(p, L + "label-style", "Band"); await facts("band pressed"); say("saved", await save(p as never).then(() => stored(s, sec).components[0], e => String(e)));
}, 100_000);
