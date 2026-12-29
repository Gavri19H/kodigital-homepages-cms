import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { API, editSection, type Stage, type Tab } from "./helpers/t39-stage";
import { go_on, stored, text, type Obj } from "./helpers/t41-stage";
import { answers, at, line, lost, mark, name, openAt, otherWindow, panel, ready,
  same, save, saved, settle, tab, textField } from "./helpers/dyn-t359-a";
import { CLASH, NO, stage, visible } from "./helpers/dyn-t359-b";
import { picture } from "./helpers/cms-design";

const sample = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")
  .replaceAll("option_1", "short").replaceAll("option_2", "long").replaceAll("field_allparts_", "answer")
  .replaceAll("q_allparts_next_", "continue").replaceAll("q_allparts_", "prompt"));
const all = (p: Tab) => visible(p, "[data-insp-save-all]");
const label = "Other window", draft = "Evening shore";

// T115 makeLive(false), with a separate database per row.
async function live(s: Stage, width: number, table: boolean) {
  const title = "Morning plan 1", tags = { activity: "Sample", vertical: "Sample" };
  const card = (id: string, props: Obj) => ({ type: "CardPanel", question_id: id, props, children: [text(id + "_text", "Safe")] });
  const first = card("first_card", { background: "wash", radius: "md", shadow: "sm", padding: "s", dyn: { card_border: "accent" } });
  const id = await s.section(title, [text("line", "A short line"), first, card("second_card", {}),
    { ...go_on("next"), design_overrides: { corners: "pill" } }], tags);
  const last = await s.section("Finish 1", [text("done", "Done"), go_on("finish")], tags);
  const made = await s.send("POST", "/quotes", { quote_name:title, funnel_name:title, activity:tags.activity, verticals:[tags.vertical], status:"active" });
  const quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id, variant = made.funnels[0].variants[0].public_id;
  await s.pages(variant, [id, last]);
  const move = "/dyn/looks-move/" + funnel;
  const { token } = await s.send("GET", move + "/compare");
  await s.send("POST", move, { token });
  const theme = await s.send("POST", "/themes", { ...sample.theme, name:title, looks:{ info_card:{ "box.border.width":2 } } });
  await s.send("PUT", "/funnels/" + funnel + "/theme", { theme_json: { theme_id: theme.item.id } });
  s.link("one", quote, "morning-1");
  const entry = "part-answers-table";
  if (table) {
    const choice = structuredClone(sample.screens.find((x: Obj) => x.entry === entry).section.content_json.components[1]);
    for (let i = 3; i <= 20; i++) {
      const value = "length_" + i;
      choice.choices.push({ label:i + " m", value, analytics_id:value });
      choice.props.dyn.choice_units.labels[value] = i * 100 + " cm";
    }
    s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[2]',json(?)) WHERE public_id=?")
      .run(JSON.stringify(choice), id);
  } else {
    const second = await s.send("POST", "/quotes", { quote_name:"Lake", funnel_name:"Lake", activity:tags.activity, verticals:[tags.vertical], status:"active" });
    const f = second.funnels[0];
    await s.pages(f.variants[0].public_id, [id]);
    const change = "/dyn/looks-move/" + f.public_id;
    await s.send("POST", change, {token:(await s.send("GET", change + "/compare")).token});
    s.link("two", second.public_id ?? second.quote.public_id, "lake");
  }
  const url = editSection(id, quote), path = API + "/sections/" + id;
  const mine = (m: string, u: string) => m === "PATCH" && u === path;
  let a!: Awaited<ReturnType<typeof answers>>;
  const p = await openAt(s, url, width, ready, async q => {
    a = await answers(s, q, mine, () => Response.json({ error:"private error" }, { status:500 }));
  });
  p.setDefaultTimeout(15000);
  const sectionName = () => (s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(id) as Obj).section_name;
  return { s, width, p, title, id, url, path, mine, a, entry, sectionName };
}
type Trial = Awaited<ReturnType<typeof live>>;

function row(width: number, key: string, title: string, run: (t: Trial) => Promise<void>, table = false) {
  it(key + " " + title, async () => {
    const s = await stage();
    let t: Trial | undefined;
    try {
      t = await live(s, width, table);
      await run(t);
      console.log("CASE", key, width, "RIGHT", title);
    } catch (e) {
      if (t) {
        await picture(t.p, key + "-failure").catch(error => console.log("failure picture", String(error)));
        console.log(key, width, JSON.stringify({ errors:t.p.said, writes:t.a.asked.map(w => w.status) }));
      }
      throw e;
    } finally {
      if (t) {
        await t.p.unrouteAll({behavior:"wait"});
        await t.p.context().unrouteAll({behavior:"wait"});
      }
      await s.close();
    }
  }, 120000);
}

// A retry can finish in this document or replace it. Arm the load listener before the press.
async function outcome(p: Tab, press: () => Promise<void>, mode: "question" | "retry" | "write" = "write") {
  let loaded = false;
  const onLoad = () => { loaded = true; };
  p.on("load", onLoad);
  try {
    await press();
    const messages = mode === "write" ? [CLASH, saved, NO, lost] : [CLASH, saved];
    let result = "";
    await expect.poll(async () => {
      if (loaded) return result = "load";
      if (mode === "question" && await all(p).count()) return result = "question";
      for (const words of messages) if (await line(p, words).count()) return result = words;
      if (mode === "retry" && await save(p).isEnabled()) return result = "ready";
      return "";
    }, { timeout:15000 }).not.toBe("");
    if (result === "load") await at(p, ready).waitFor();
    await settle(p);
    if (mode === "retry" && await line(p, CLASH).count()) return CLASH;
    return result;
  } finally { p.off("load", onLoad); }
}

function openFolds(root:any) {
    const selector = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])'
    let looks = false
    for (let i=0; i<100; i++) {
      const next = [...root.querySelectorAll(selector)].find(e=>e.checkVisibility() && e.offsetHeight &&
        !e.closest("[role=menu],.builder-menu,.lg-choice-emoji-palette") &&
        !/^(?:choose )?emoji$/i.test((e.title || e.ariaLabel || e.innerText).trim()) &&
        !e.parentElement.querySelector(":scope > .lg-choice-emoji-palette,:scope > [data-emoji-picker],:scope > [data-l2=media-palette]"))
      if (!next) return looks
      looks ||= /Different here/i.test(next.innerText)
      next.click()
      if (next.isConnected && next.matches(selector)) throw Error("stuck fold "+next.innerText)
    }
    throw Error("folds still closed")
}
async function reading(t: Trial) {
  const { s, p, path, id, a, width, url, mine, entry, sectionName } = t;
  const choice = () => stored(s, id).components[2];
  const read = () => choice().choices[0].label;
  const openTable = async () => {
    const parent = at(p, '[data-outline-qid="' + choice().question_id + '"] [data-outline-row]');
    await parent.click();
    await at(p, panel + ' [data-insp-entry="part-choice"]').waitFor();
    if (await parent.getAttribute("aria-expanded") === "false") await parent.locator("..").locator("[data-outline-toggle]").click();
    await at(p, '[data-outline-view="' + entry + '"]').click();
    const nested = at(p, panel + ' [data-insp-entry="' + entry + '"]');
    await nested.waitFor();
    await tab(p, "Content");
    await at(p, panel).evaluate(openFolds);
    const field = at(nested, '[data-choice-field="label"]');
    await field.click();
    await settle(p);
    return field;
  };
  const original = read();
  await name(p).fill("Morning lake 1");
  await mark(p);
  a.way = "lost";
  await save(p).click();
  await all(p).click();
  await line(p, lost).waitFor();
  same("stored before loss", sectionName(), "Morning lake 1");
  same("only a conditional name write", a.asked.map(w => [w.status, !!w.match, JSON.parse(w.body)]), [[200, true, {section_name:"Morning lake 1"}]]);
  await otherWindow(s, url, width, ready, mine, async () => {}, async q => {
    const status = await q.evaluate(async ({path, label}) => {
      const response = await fetch(path);
      const {content_json} = await response.json() as Obj;
      content_json.components[2].choices[0].label = label;
      return (await fetch(path, { method:"PATCH", headers:{"Content-Type":"application/json","If-Match":response.headers.get("etag")!},
        body:JSON.stringify({content_json}) })).status;
    }, {path, label});
    same("other window", status, 200);
  });
  const before = read();
  same("before retry", before, label);
  let release!: () => void, held = false;
  const gate = new Promise<void>(done => { release = done; });
  await p.route(u => u.pathname === path, async route => {
    const r = route.request();
    if (r.method() !== "GET") return route.fallback();
    const reply = await s.ask(path + new URL(r.url()).search, { method:"GET", headers:r.headers() });
    held = true;
    await gate;
    await route.fulfill({status:reply.status, headers:Object.fromEntries(reply.headers), body:await reply.text()});
  });
  try {
    await save(p).click();
    await all(p).click();
    await expect.poll(() => held).toBe(true);
    await name(p).fill(draft);
    const field = await openTable();
    const shown = async () => [await name(p).inputValue(), ...await field.evaluateAll(es => es.map((e: any) => e.value))];
    const own = await shown();
    same("name edited, first label untouched", own, [draft, original]);
    const retry = await outcome(p, async () => {
      const response = p.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === "GET");
      release();
      await (await response).finished();
      await mark(p);
    }, "retry");
    const after = read(), during = await shown();
    let again = "disabled";
    if (await save(p).isEnabled()) {
      again = await outcome(p, () => save(p).click(), "question");
      if (again === "question") again = await outcome(p, () => all(p).click());
    }
    await settle(p);
    const end = await shown();
    const db = [sectionName(), read()];
    const reopened = await openTable();
    const shownAgain = [await name(p).inputValue(), await reopened.inputValue()];
    console.log("T463.2-m4", width, JSON.stringify({before, own, retry, after, during, again, end, db, shownAgain}));
    await picture(p, "T463.2-m4-reopened");
    same("after retry and Save", {original, after, db, shownAgain, writes:a.asked.map(w => w.status)},
      {original:"1 m", after:label, db:[draft, label], shownAgain:[draft, label], writes:[200,200]});
  } finally { release(); }
}

const start = "A short line", later = "A longer walk";
const frame = (p: Tab) => p.frameLocator("#lg-studio-canvas-frame");
const canvasLine = (p: Tab, words: string) => frame(p).getByText(words, {exact:true}).filter({visible:true}).first();

const editing = (p: Tab) => frame(p).locator('[contenteditable=true]').filter({visible:true});
async function focusedCanvas(p: Tab) {
  return editing(p).evaluateAll((es:any[]) => es.map(e => ({
    focused:e.isContentEditable && e.ownerDocument.hasFocus() && e.contains(e.ownerDocument.activeElement),
    text:e.innerText.trim()
  })));
}

async function typeOnCanvas(p: Tab, log: (step:string, seen:unknown) => void) {
  // Select first so opening the inspector cannot move the target between clicks.
  await at(p, '[data-outline-qid="line"] [data-outline-row]').click();
  await tab(p, "Content");
  await textField(p).waitFor();
  await at(p, "#lg-studio-canvas-frame").scrollIntoViewIfNeeded();
  const target = canvasLine(p, start);
  await target.scrollIntoViewIfNeeded();
  await target.evaluate(async (e:any) => { await e.ownerDocument.fonts.ready; });
  await settle(p);
  log("selected", {text:await target.innerText(), box:await target.boundingBox()});
  await target.dblclick();
  await expect.poll(() => focusedCanvas(p), {timeout:5000}).toEqual([{focused:true, text:start}]);
  log("editing while held", await focusedCanvas(p));
  await p.keyboard.press("ControlOrMeta+a");
  await p.keyboard.insertText(later);
  await expect.poll(() => focusedCanvas(p), {timeout:5000}).toEqual([{focused:true, text:later}]);
  log("typed while held", await focusedCanvas(p));
}

async function visibleText(p: Tab) {
  const boxes = "textarea, input, [contenteditable=true]";
  const values = (es:any[]) => es.map(e => (e.value ?? e.innerText).trim()).filter(Boolean);
  return {
    frame:await frame(p).locator("body").innerText(),
    inline:await frame(p).locator(boxes).filter({visible:true}).evaluateAll(values),
    overlay:await visible(p, ".studio-cell-canvas :is(" + boxes + ")").evaluateAll(values),
    panel:await textField(p).evaluateAll(values)
  };
}

async function typing(t: Trial, where: "canvas" | "escape" | "panel" | "neither") {
  const {p, a, s, id, sectionName, mine} = t;
  const canvas = where === "canvas" || where === "escape";
  const log = (step:string, seen:unknown) => {
    if (canvas) console.log("CASE", where === "canvas" ? "T463.2-m1" : "T463.2-m5", t.width, step, JSON.stringify(seen));
  };
  const database = () => [sectionName(), stored(s,id).components[0].props.text];
  same("shared section", (await s.send("GET", "/sections/" + id + "/usage")).live_funnels, 2);
  await name(p).fill(draft);
  await mark(p);
  a.way = "late";
  await save(p).click();
  await all(p).click();
  try {
    await expect.poll(() => a.asked[0]?.status, {timeout:15000}).toBe(200);
    same("stored before release", database(), [draft,start]);
    if (canvas) {
      log("answer held", {status:a.asked[0]?.status, stored:database()});
      await typeOnCanvas(p, log);
    }
    if (where === "panel") {
      await at(p, '[data-outline-qid="line"] [data-outline-row]').click();
      await tab(p, "Content");
      await textField(p).fill(later);
      await expect.poll(() => textField(p).evaluate((e:any) => [e.matches(":focus"), e.value])).toEqual([true,later]);
    }
    await picture(p, "T463.2-held-" + where);
    if (canvas) same("still editing the text", await focusedCanvas(p), [{focused:true, text:later}]);
    if (where === "escape") {
      await p.keyboard.press("Escape");
      await editing(p).waitFor({state:"hidden"});
      await canvasLine(p, start).waitFor();
      log("Escape while held", await visibleText(p));
    }
    if (where === "panel") same("still in the box", await textField(p).evaluate((e:any) => [e.matches(":focus"),e.value]), [true,later]);
  } catch (error) {
    try {
      if (canvas) log("before release failed", {error:String(error), edit:await focusedCanvas(p), seen:await visibleText(p)});
      await picture(p, "T463.2-before-release-" + where);
    }
    finally { a.release(); }
    throw error;
  }
  let loaded = false;
  const onLoad = () => { loaded = true; };
  p.on("load", onLoad);
  try {
    const reply = p.waitForResponse(r => mine(r.request().method(), new URL(r.url()).pathname));
    a.release();
    const response = await reply;
    await response.finished();
    log("released", {status:response.status()});
    await expect.poll(async () => loaded || (where !== "neither" &&
      (await save(p).isEnabled() || await line(p, saved).isVisible())), {timeout:15000}).toBe(true);
    if (!loaded) await p.waitForTimeout(750);
    await p.waitForLoadState("load");
    await at(p, ready).waitFor();
    await settle(p);
  } finally { p.off("load", onLoad); }
  if (where === "neither") {
    await canvasLine(p, start).waitFor();
    await mark(p, false);
    same("fresh document", [loaded, await name(p).inputValue(), database(), a.asked.map(w => w.status)],
      [true, draft, [draft,start], [200]]);
    return;
  }
  if (loaded && canvas) {
    await canvasLine(p, start).or(canvasLine(p, later)).first().waitFor();
    await settle(p);
  }
  if (loaded && !canvas) await canvasLine(p, "Back").waitFor();
  const seen = await visibleText(p);
  if (canvas) log("settled", {loaded, seen, stored:database(), saved:await line(p, saved).isVisible()});
  if (where === "escape") {
    await editing(p).waitFor({state:"hidden"});
    await canvasLine(p, start).waitFor();
    // Save can be disabled on a clean page. Check completion and the absence of a draft.
    if (!loaded) await line(p, saved).waitFor();
    await mark(p, false);
    const end = [await name(p).inputValue(), await canvasLine(p, start).innerText(), database(), a.asked.map(w => w.status)];
    log("Escape complete", end);
    same("Escape leaves the stored line and no pending change", end, [draft, start, [draft,start], [200]]);
    return;
  }
  const presented = where === "panel" ? seen.panel : [...seen.frame.split("\n"), ...seen.inline, ...seen.overlay];
  console.log("AFTER", t.width, where, JSON.stringify({loaded, seen, stored:database()}));
  same("typed words remain after approval " + JSON.stringify({loaded, seen}), presented.includes(later), true);
  same("only the name was saved", database(), [draft,start]);
  if (where === "canvas") {
    await name(p).click();
    await editing(p).waitFor({state:"hidden"});
    await canvasLine(p, later).waitFor();
    await mark(p);
    log("left text", await visibleText(p));
  }
  let result = await outcome(p, () => save(p).click(), "question");
  if (result === "question") result = await outcome(p, () => all(p).click());
  if (canvas) log("next Save", {result, stored:database(), writes:a.asked.map(w => w.status)});
  same("next Save", [result === "load" || result === saved, database(), a.asked.map(w => w.status)],
    [true, [draft,later], [200,200]]);
  await p.reload();
  await at(p, ready).waitFor();
  await canvasLine(p, later).waitFor();
  await mark(p, false);
  if (canvas) log("reloaded", {text:await canvasLine(p, later).innerText(), stored:database()});
}

for (const width of [390, 1280]) describe(width + "px", () => {
  row(width, "T463.2-m4", "retry keeps the new name and the other window's label when Answers reopens", reading, true);
  row(width, "T463.2-m1", "Save for all keeps unfinished canvas text for the next Save", t => typing(t, "canvas"));
  row(width, "T463.2-m5", "Escape cancels canvas text while Save for all is pending", t => typing(t, "escape"));
  row(width, "T463.2-m2", "Save for all keeps focused inspector text for the next Save", t => typing(t, "panel"));
  row(width, "T463.2-m3", "Save for all reloads when nothing else was typed", t => typing(t, "neither"));
});
