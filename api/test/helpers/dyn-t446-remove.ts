import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright";
import { expect } from "vitest";
import "../../src/admin/leadgen/inspector/binder";
import { API, VISITOR, openKit, type Obj } from "./t02-nothing-lost";


type Kit = Awaited<ReturnType<typeof openKit>>;
const emoji = (emoji: string) => ({ kind: "emoji", emoji });
const kept = { calm: emoji("🍎"), tired: emoji("🍐") };
const gone = "mood_swings";
const text = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });

async function make(kit: Kit, name: "Ready" | "Mood") {
  const screen = (title: string, parts: Obj[]) => kit.send("POST", "/sections", {
    section_name: title, headline_text: title, activity: "quote_funnel", vertical: "life", status: "active",
    continue_mode: "button", content_json: { components: [...parts,
      { type: "ContinueButton", question_id: "go_" + title.toLowerCase(), props: { label: "Continue" } }] },
  });
  const welcome = await screen("Welcome", [text("intro", "Welcome")]);
  const own = await screen(name, [text("line", "A question"), ...(name === "Ready" ? [
    { type: "TwoButtonYesNo", question_id: "q_ready", question_key: "ready", internal_field: "ready",
      answer_type: "boolean", required: true, props: { label: "Ready?", yesLabel: "Yes", noLabel: "No", auto_advance: false } },
    text("details", "Details"),
  ] : [
    { type: "MultiChoiceCardGroup", question_id: "q_mood", question_key: "mood", internal_field: "mood",
      answer_type: "array", required: false, choices: Object.keys(kept).map(value => ({ label: value, value, analytics_id: value })),
      props: { label: "Mood", dyn: { answer_media: { place: "left", size: "s", items: kept } } } },
  ])]);
  const q = await kit.send("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["life"], status: "active" });
  const shared = `/quotes/${q.public_id}/shared-page`, f = q.funnels[0];
  await kit.send((await kit.send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await kit.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [{ name, slots: [{ kind: "fixed", section_id: own.public_id }] }] });
  const move = `/dyn/looks-move/${f.public_id}`;
  await kit.send("POST", move, { token: (await kit.send("GET", move + "/compare")).token });
  if (name === "Mood") {
    kit.database.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json," +
      "'$.components[1].props.dyn.answer_media.items.mood_swings',json(?)) WHERE public_id=?")
      .run(JSON.stringify(emoji("😡")), own.public_id);
  }
  return { section: String(own.public_id), quote: q.public_id };
}

type Call = { start: number; method: string; path: string; body: Obj; end?: number; status?: number; reply?: string };

// Keep the start even if the request never gets its reply. Use the same in-memory
// router as openKit. Delay delivery of every preview in row 2, including repeats.
async function observe(p: Page, kit: Kit, section: string) {
  const previews: Call[] = [], writes: Call[] = [], saveChecks: Call[] = [], publishChecks: Call[] = [];
  // Checks also run before Save and on 'saved'. Only judge the reloaded document.
  p.on("response", res => {
    if (res.request().isNavigationRequest() && res.frame() === p.mainFrame()) saveChecks.length = publishChecks.length = 0;
  });
  let hold = false;
  await p.route(VISITOR + API + "/**", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    const path = url.pathname.slice(API.length);
    const list = path === "/sections/preview" && method === "POST" ? previews
      : path === `/sections/${section}/check-save` || path === "/sections/check-save" ? saveChecks
      : path === `/dyn/check/section/${section}` ? publishChecks
      : /^\/sections(?:\/[^/]+)?$/.test(path) && ["POST", "PATCH", "PUT", "DELETE"].includes(method) ? writes : null;
    if (!list) return route.fallback();
    const call: Call = { start: Date.now(), method, path, body: req.postDataJSON() ?? {} };
    list.push(call);
    const slow = hold && list === previews;
    const res = await kit.ask(url.pathname + url.search, { method, body: req.postData(), headers: req.headers() });
    call.reply = await res.text();
    if (slow) await delay(2000);
    // Reload or teardown can cancel a pending response. It must not count as delivered.
    try { await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: call.reply }); }
    catch { return; }
    call.status = res.status;
    call.end = Date.now();
  });
  return { previews, writes, saveChecks, publishChecks, stored: () => kit.stored(section), hold: () => { hold = true; } };
}
const layer = (p: Page, name: string) => p.locator('[data-outline-row="part"] [data-outline-words]').filter({ hasText: name });
async function openLayer(p: Page, name: string) {
  const words = layer(p, name);
  await words.waitFor({ state: "attached" });
  if (!await words.isVisible()) await p.locator('[data-rail-tab="layers"]').click();
  await words.click();
}
const entry = (p: Page, kind: string) => p.locator(`[data-insp-entry="part-${kind}"]:visible`);
const checks = (p: Page) => p.locator("[data-studio-validation-chip]");
const drawer = (p: Page) => p.locator("[data-studio-drawer]");
const panel = (p: Page) => p.locator("[data-studio-check-panel]");
const block = (p: Page) => panel(p).locator('li[data-level="block"]').filter({ hasText: gone });
const style = (p: Page) => entry(p, "multi-select").locator('[data-insp-tab-btn="Style"]');
const group = (p: Page) => entry(p, "multi-select").locator('[data-insp-group$="/pictures-and-icons-on-the-answers"]');
const note = (p: Page) => group(p).locator("[data-media-left]");

async function openChecks(p: Page) {
  await checks(p).click();
  await panel(p).waitFor();
  await block(p).first().waitFor();
  // The publish reply rebuilds the list, including the keyboard target.
  await expect.poll(() => panel(p).locator("[data-check-status]").textContent(), { timeout: 8000 }).toBe("");
}
async function fix(p: Page, keyboard = false) {
  const button = block(p).first().locator("[data-check-fix]");
  if (keyboard) {
    await button.focus();
    await p.keyboard.press("Enter");
  } else await button.click();
  await drawer(p).waitFor({ state: "hidden" });
  await note(p).waitFor();
  expect(await note(p).innerText()).toMatch(/Kept for an answer that is gone.*mood_swings/);
  expect(await style(p).getAttribute("aria-selected")).toBe("true");
  expect(await group(p).getAttribute("open")).not.toBeNull();
  expect(await group(p).locator("summary").first().innerText()).toContain("Pictures and icons on the answers");
}

export async function removeLeftover(width:number){
  const kit=await openKit({seedOffers:false});
  try {
    const {section,quote}=await make(kit,"Mood");
    const p=await kit.open(width,844,VISITOR);
    const log=await observe(p,kit,section);
    await p.goto(`/admin/leadgen/sections/${section}/edit?quote_id=${quote}`);
    const phone=p.locator('[data-canvas-switch="mobile"]');
    if(await phone.getAttribute("aria-pressed")!=="true") await phone.click();
    await p.locator('#lg-studio-canvas-frame[data-canvas-frame-viewport="mobile"]').waitFor();
    await openLayer(p,"Mood");
    await entry(p,"multi-select").waitFor();
    await openChecks(p);
    await fix(p,true);
    const before=await checks(p).innerText(), n=log.saveChecks.length;
    await note(p).getByRole("button",{name:"Remove"}).click();
    await expect.poll(async()=>[await checks(p).innerText(),log.saveChecks.length>n],
      {message:"Checks → Fix → Remove from "+before+" expected Checks without count and a new save check"}).toEqual(["Checks",true]);
  }finally{await kit.close();}
}
