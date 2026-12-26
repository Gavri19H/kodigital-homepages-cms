import { mkdirSync } from "node:fs";
import type { Page } from "playwright";
import { afterAll, beforeAll, it } from "vitest";
import { API, EDITOR, VISITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
let kit: Awaited<ReturnType<typeof openKit>>;
beforeAll(async () => { kit = await openKit(); kit.database.exec("PRAGMA foreign_keys = ON"); }, 60_000);
afterAll(() => kit?.close());
const folder = process.env.HAND_PICTURES ?? "";
const pic = async (p: Page, n: string) => { if (folder) { mkdirSync(folder, { recursive: true }); await p.screenshot({ path: `${folder}/${n}.png` }); } };
const DUMP = `(() => { const t = e => (e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 70);
  const controls = [...document.querySelectorAll('[data-insp-control]')].filter(e => e.checkVisibility()).map(e => e.dataset.inspControl + ' | ' + t(e) + ' | ' + [...e.querySelectorAll('[data-insp-option]')].map(o => o.dataset.inspOption + (o.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(','));
  const nav = [...document.querySelectorAll('[data-insp-screen],[data-insp-tab-btn],[data-template-view],[data-tab],summary')].filter(e => e.checkVisibility()).map(e => (e.dataset.inspScreen || e.dataset.inspTabBtn || e.dataset.templateView || e.dataset.tab || 'summary') + ':' + t(e).slice(0, 40));
  const save = [...document.querySelectorAll('button')].filter(e => e.checkVisibility() && /save/i.test(t(e))).map(e => e.id + '|' + [...e.attributes].map(a => a.name).filter(n => n.startsWith('data')).join(',') + '|' + t(e) + '|' + e.disabled);
  return { controls, nav, save }; })()`;
const say = (n: string, v: unknown) => { const s = JSON.stringify(v); for (let i = 0; i < s.length; i += 3500) console.log(`P53 ${n} ${s.slice(i, i + 3500)}`); };
it("probe", async () => {
  const theme = String((await kit.send("POST", "/themes", { name: "Probe", roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, { "X-Look-Version": "1" })).item.id);
  const line = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } }), go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const screen = (name: string, components: Obj[]) => kit.send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", content_json: { components } });
  const welcome = await screen("Welcome", [line("t_w", "Hello."), go("b_w")]);
  const question = await screen("Question", [line("t_q", "One question."), { type: "TwoButtonYesNo", question_id: "q_ok", question_key: "ok", internal_field: "ok", answer_type: "boolean", required: true,
    props: { label: "Is that right?", auto_advance: false, dyn: { after_answer: { then: "message_stay", messages: { true: { text: "Thanks" }, false: { text: "Thanks" } } } } } }, go("b_q")]);
  const q = await kit.send("POST", "/quotes", { quote_name: "Probe", funnel_name: "Probe", activity: "quote_funnel", verticals: ["life"], status: "active" });
  const f = q.funnels[0], id = String(q.public_id), funnel = String(f.public_id), variant = String(f.variants[0].public_id);
  const there = await kit.send("GET", `/quotes/${id}/shared-page`);
  await kit.send(there.shared_page ? "PUT" : "POST", `/quotes/${id}/shared-page`, { sections: [{ section_id: welcome.id }] });
  await kit.send("PUT", `/variants/${variant}`, { pages: [{ name: "Question", slots: [{ kind: "fixed", section_id: question.public_id }] }] });
  const { token } = await kit.send("GET", `/dyn/looks-move/${funnel}/compare`); await kit.send("POST", `/dyn/looks-move/${funnel}`, { token });
  await kit.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: theme } });
  kit.live({ id });
  const step = async (n: string, run: () => Promise<unknown>) => { try { await run(); } catch (e) { say(`${n} STOPPED`, String((e as Error).message).slice(0, 400)); } };
  const sent = (n: string) => { say(n, kit.sent.splice(0).filter(s => !/preview/.test(s.path)).map(s => ({ ...s, body: JSON.stringify(s.body)?.slice(0, 900) }))); };
  const option = async (p: Page, path: string, o: string) => { await p.locator(`[data-insp-control$="${path}"]:visible [data-insp-option="${o}"]`).first().click({ timeout: 3000 }); await p.waitForTimeout(300); };
  const p = await kit.open(1280, 1000);
  await step("themes", async () => {
    await p.goto(`${EDITOR}/admin/leadgen/themes?theme=${theme}&funnel=${funnel}`); await p.waitForTimeout(2500);
    say("themes nav", await p.evaluate(DUMP));
    await p.locator("[data-insp-screen]:visible").filter({ hasText: /Part and motion/ }).first().click(); await p.waitForTimeout(500);
    say("themes parts", await p.evaluate(DUMP));
    await p.locator("summary:visible, [data-insp-tab-btn]:visible").filter({ hasText: /Short messages/ }).first().click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(400);
    say("themes short", await p.evaluate(DUMP)); await pic(p, "themes");
    await option(p, "short-messages/style", "Soft"); await option(p, "short-messages/corners", "Rounded");
    await p.locator("[data-insp-host-save]:visible").click(); await p.waitForTimeout(1500);
  });
  sent("themes sent"); say("theme record", await kit.send("GET", `/themes/${theme}`));
  await step("section", async () => {
    await p.goto(`${EDITOR}/admin/leadgen/sections/${question.public_id}/edit?quote_id=${id}`); await p.waitForTimeout(2500);
    const row = p.locator('[data-outline-qid="q_ok"] [data-outline-row]').first();
    if (!await row.isVisible()) await p.locator('[data-rail-tab="layers"]').click();
    await row.click(); await p.waitForTimeout(600); say("section part", await p.evaluate(DUMP));
    await p.locator('[data-insp-tab-btn="Content"]:visible').first().click(); await p.waitForTimeout(500); say("section content", await p.evaluate(DUMP)); await pic(p, "section");
    const after = p.locator("summary:visible").filter({ hasText: /^\s*After/ }).first();
    if (await after.count()) { await after.click(); await p.waitForTimeout(500); say("section after", await p.evaluate(DUMP)); await pic(p, "section-after"); }
    const look = p.locator("[data-insp-control]:visible").filter({ hasText: /Message look/ }).last();
    say("look html", (await look.evaluate((e: any) => e.parentElement.outerHTML)).slice(0, 5000));
    await look.locator('[data-insp-option="Solid"]').click({ timeout: 3000 }); await p.waitForTimeout(500);
    await p.locator("#lg-section-save").click(); await p.waitForTimeout(900); await pic(p, "section-ask"); say("section ask", await p.evaluate(DUMP));
    await p.locator("[data-insp-save-all]:visible").click({ timeout: 3000 }); await p.waitForTimeout(2500); await pic(p, "section-saved");
  });
  sent("section sent"); say("theme record 2", (await kit.send("GET", `/themes/${theme}`)).item?.dyn ?? null);
  await step("funnel", async () => {
    await p.goto(`${EDITOR}/admin/leadgen/quotes/${id}/edit?funnel=${funnel}`); await p.waitForTimeout(2500);
    await p.locator("[data-tab=templates]:visible").click(); await p.locator("[data-template-view=settings]:visible").click(); await p.waitForTimeout(500);
    await p.locator("[data-insp-screen]:visible").filter({ hasText: /Part and motion/ }).first().click(); await p.waitForTimeout(500);
    await p.locator("summary:visible, [data-insp-tab-btn]:visible").filter({ hasText: /Short messages/ }).first().click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(400);
    say("funnel short", await p.evaluate(DUMP)); await pic(p, "funnel");
    await option(p, "short-messages/corners", "Square"); say("funnel dirty", (await p.evaluate(DUMP) as Obj).save);
    await p.locator("button:visible").filter({ hasText: /^\s*Save\s*$/ }).first().click({ timeout: 3000 }); await p.waitForTimeout(2500); await pic(p, "funnel-saved");
  });
  sent("funnel sent"); say("funnel theme", await kit.send("GET", `/funnels/${funnel}/theme`));
  await step("visitor", async () => {
    const v = await kit.open(390, 844); await v.goto(`${VISITOR}/lg`); await v.waitForTimeout(1200);
    await v.locator("[data-lg-continue]:visible").first().click(); await v.waitForTimeout(1200);
    await v.locator("[data-lg-choice]:visible").filter({ hasText: /^\s*Yes\s*$/ }).click(); await v.waitForTimeout(700); await pic(v, "visitor");
    say("toast", await v.evaluate(`[...document.querySelectorAll('body *')].filter(e => e.checkVisibility() && e.textContent.trim() === 'Thanks').map(e => { const s = getComputedStyle(e); return [e.outerHTML.slice(0, 260), s.backgroundColor, s.borderRadius, s.border, s.color]; })`));
  });
}, 240_000);
