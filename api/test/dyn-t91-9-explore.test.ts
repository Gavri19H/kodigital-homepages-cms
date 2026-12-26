import { afterAll, beforeAll, it } from "vitest";
import type { Page } from "playwright";
import { EDITOR, VISITOR, openKit } from "./helpers/t02-nothing-lost";
let kit: Awaited<ReturnType<typeof openKit>>;
beforeAll(async () => { kit = await openKit({ ordinaryBrowser: true }); }, 60_000);
afterAll(async () => { await kit?.close(); });
const parts = () => [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "TextBlock", question_id: "q_text", props: { role: "body", text: "Hello" } }, { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } }];
const dump = async (p: Page, what: string) => {
  const d = await p.evaluate(() => {
    const D = (globalThis as any).document, vis = (e: any) => e.checkVisibility(), t = (e: any) => e.textContent.replace(/\s+/g, " ").trim().slice(0, 60);
    const L = (s: string, f: any) => [...D.querySelectorAll(s)].filter(vis).map(f);
    return { screens: L("[data-insp-screen]", (e: any) => e.dataset.inspScreen + "=" + t(e)), views: L("[data-template-view],[data-tab]", (e: any) => (e.dataset.templateView ?? "tab:" + e.dataset.tab) + "=" + t(e)), tabs: L("[data-insp-tab-btn]", (e: any) => e.dataset.inspTabBtn + (e.getAttribute("aria-selected") === "true" ? "*" : "")),
      controls: L("[data-insp-control]", (e: any) => e.dataset.inspControl + " «" + t(e).slice(0, 34) + "» " + [...e.querySelectorAll("input,select,textarea,button,[data-insp-option],[role=switch]")].slice(0, 9).map((i: any) => i.tagName[0] + (i.type ? ":" + i.type : "") + (i.dataset.inspOption ? "~" + i.dataset.inspOption : "") + (i.tagName !== "BUTTON" ? "=" + String(i.value).slice(0, 20) : "")).join(",")),
      summaries: L("summary", t), buttons: L("button,a[role=button]", (e: any) => (e.id ? "#" + e.id : "") + t(e)).filter((x: string) => x.length > 1 && x.length < 60).slice(0, 90) };
  });
  console.log("@@ " + what + "\n" + Object.entries(d).map(([k, v]) => k + ": " + (v as string[]).join(k === "controls" ? "\n   " : " | ")).join("\n"));
};
const click = async (p: Page, s: string, words?: RegExp) => { try { await p.locator(s + ":visible").filter(words ? { hasText: words } : {}).first().click({ timeout: 3000 }); await p.waitForTimeout(900); } catch (e) { console.log("!! no " + s + " " + words + " " + String(e).slice(0, 120)); } };
it("looks around", async () => {
  const q = await kit.quote("Look", ["Start", "Roof", "End"].map(headline => ({ headline, parts: parts() })));
  kit.live(q);
  kit.database.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('sample','site_logo_url','/media/hero.webp')").run();
  const p = await kit.open(1280, 1000);
  await p.goto(`${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`); await p.waitForTimeout(2500);
  await dump(p, "funnel page");
  await click(p, "[data-tab=connectors]"); await dump(p, "connectors");
  await click(p, "[data-insp-screen]", /connections/i); await dump(p, "connections");
  await click(p, '[data-insp-tab-btn]', /Web address/); await dump(p, "web address tab");
  await click(p, "button", /^\s*\+ Connector/); await dump(p, "+ connector");
  await click(p, "[data-tab=templates]"); await dump(p, "templates");
  await click(p, "[data-template-view=settings]"); await dump(p, "settings");
  await click(p, "[data-insp-screen]", /header/i); await dump(p, "header");
  for (const t of await p.locator("[data-insp-tab-btn]:visible").allInnerTexts()) { await click(p, "[data-insp-tab-btn]", new RegExp("^\\s*" + t.trim() + "\\s*$")); await dump(p, "header › " + t); }
  await click(p, "[data-insp-screen]", /progress/i); await dump(p, "progress");
  await click(p, "[data-insp-option='Counter + bar']"); 
  for (const t of await p.locator("[data-insp-tab-btn]:visible").allInnerTexts()) { await click(p, "[data-insp-tab-btn]", new RegExp("^\\s*" + t.trim() + "\\s*$")); await dump(p, "progress › " + t); }
  await click(p, "[data-tab=builder]"); await click(p, "[data-insp-tab-btn]", /Name and activity/); await dump(p, "board");
}, 240_000);
it("looks at the section", async () => {
  const q = await kit.quote("Sect", ["Start", "Roof", "End"].map(headline => ({ headline, parts: parts() })));
  const second = await kit.send("POST", `/quotes/${q.id}/funnels`, { funnel_name: "Second" });
  await kit.send("PUT", `/variants/${second.variants[0].public_id}`, { pages: q.sections.map((section_id, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id }] })) });
  kit.live(q);
  const p = await kit.open(1280, 1000);
  await p.goto(`${EDITOR}/admin/leadgen/sections/${q.sections[1]}/edit?quote_id=${q.id}&funnel=${q.funnel}`); await p.waitForTimeout(3000);
  await click(p, "[data-outline-current-section]"); await dump(p, "section");
  for (const t of await p.locator("[data-insp-tab-btn]:visible").allInnerTexts()) { await click(p, "[data-insp-tab-btn]", new RegExp("^\\s*" + t.trim() + "\\s*$")); await dump(p, "section › " + t); }
  await click(p, "[data-insp-edit-copy]"); await dump(p, "edit a copy");
  console.log("tables", JSON.stringify(kit.database.prepare("SELECT sql FROM sqlite_master WHERE name IN ('leadgen_dyn_quote_settings','leadgen_funnels','site_settings','leadgen_funnel_variants')").all()));
  const v = await kit.open(390); await v.goto(VISITOR + "/lg"); await v.waitForTimeout(1500); console.log("VISITOR", (await v.content()).length, await v.locator("body").innerText());
}, 240_000);
