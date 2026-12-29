import { describe, it } from "vitest";
import { API, editSection, next, seen, words, type Stage, type Tab } from "./helpers/t39-stage";
import { picture } from "./helpers/cms-design";
import {
  answers, answerBox, at, byName, check, choices, dot, edit, entry, fixture, line, lost, mark, name,
  openAt, otherWindow, part as pick, ready, same, save, saved, settle, show, stands, textField
} from "./helpers/dyn-t359-a";
import { answer, CLASH, edit as changeText, part, question, stage, textBox } from "./helpers/dyn-t359-b";
import { mapping, offer } from "./helpers/dyn-t359-c";

const N = JSON.stringify;
async function history(p: Tab, action: "Undo" | "Redo") {
  const button = p.getByRole("button", { name: new RegExp("^" + action + "\\b", "i") }).filter({ visible: true });
  if (!await button.count()) await at(p, "[data-studio-topbar] .builder-context > summary").click();
  check(await button.count() === 1, action + " available", await at(p, "[data-studio-topbar]").ariaSnapshot());
  check(await button.isEnabled(), action + " disabled", await button.evaluate((e: any) => e.outerHTML));
  await button.click();
  await settle(p);
}

async function live(s: Stage) {
  const card = { type: "CardPanel", question_id: "card", children: [words("Safe", 2)] };
  const q = await s.quote("Lake", [{ headline: "Lake", parts: [words("Water"), card, next()] }]);
  s.link("lake", q.id, null);
  const id = q.sections[0]!;
  return { id, url: editSection(id, q.id) + "&funnel=" + q.funnel };
}

async function open(s: Stage, width: number, no: number) {
  const alpha = no === 14 ? await offer(s) : undefined;
  const { id, url } = no === 13 ? await live(s) : await fixture(s);
  const path = API + "/sections/" + id;
  const mine = (m: string, u: string) => m === "PATCH" && (no === 13 ? u.startsWith(API + "/sections/") : u === path);
  let a!: Awaited<ReturnType<typeof answers>>;
  const log: unknown[] = [];
  const watch = (p: Tab, who: string) => p.on("response", r => {
    const u = new URL(r.url()).pathname;
    if (u.startsWith(API + "/") && !/preview|check-save|compare|double-count|\/plan\b/.test(u)
      && (u === path || r.request().method() !== "GET" || no === 13 && u.startsWith(API + "/sections/")))
      log.push([who, r.request().method(), u.replace(path, "original").replace(API + "/sections/", "copy/"), r.status()].join(" "));
  });
  const p = await openAt(s, url, width, ready, async p => { a = await answers(s, p, mine); });
  watch(p, "here");
  const section = (key = id) => s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(key);
  const component = (qid: string) => s.stored(id).find(x => x.question_id === qid)!;
  const other = async (change: (q: Tab) => Promise<void>) => {
    await otherWindow(s, url, width, ready, mine, async q => { watch(q, "other"); await change(q); await mark(q); },
      q => answer(q, mine));
    log.push("other " + saved);
  };
  const press = async (msg = saved) => {
    await mark(p); await answer(p, mine, msg); log.push(msg);
  };
  return { p, s, url, a, log, section, component, other, press, width, alpha, started: false };
}
type Trial = Awaited<ReturnType<typeof open>>;
async function reload(p: Tab) {
  await p.reload(); await at(p, ready).waitFor(); await settle(p);
}

async function preserve(t: Trial) {
  const { s, p, url, width, log, section, component, other, press } = t;
  const stored = () => [section().section_name, component("choice").choices[0].label, component("body").props.text];
  await edit(p, { car: "Bus" });
  await press(); same("first save", stored(), ["Lake", "Bus", "Water"]);
  await other(q => edit(q, { text: "River" }));
  same("other save", stored(), ["Lake", "Bus", "River"]);
  t.started = true;
  await edit(p, { name: "Pond" }); await name(p).press("Tab"); await press();
  log.push({ merged: stored() }); same("merged", stored(), ["Pond", "Bus", "River"]);
  const results = [];
  for (const action of ["Undo", "Redo"] as const) {
    await history(p, action); await choices(p);
    if (action === "Undo" && await answerBox(p, 0).inputValue() === "Bus") {
      await history(p, action); await choices(p);
    }
    log.push([action, await answerBox(p, 0).inputValue()]);
    await press();
    // Keep this editor's history alive while a second tab verifies the reload.
    const q = await openAt(s, url, width, ready);
    try {
      await reload(q); await choices(q);
      const label = await answerBox(q, 0).inputValue();
      await pick(q, "body");
      const text = await textField(q).inputValue();
      log.push({ action, stored: stored(), reloaded: [label, text] });
      if (text !== "River" && action === "Undo") await picture(q, "T359.1-11-undo");
      results.push([stored().slice(1), [label, text]]);
    } finally { await q.context().close(); }
  }
  same("stored and reloaded", results, ["Car", "Bus"].map(label => [[label, "River"], [label, "River"]]));
}

async function help(p: Tab) {
  await pick(p, "choice");
  const input = entry(p).locator('[data-insp-control$="/help-line-under-the-answers"] input[data-insp-input]');
  await show(p, input);
  return input.filter({ visible: true });
}
async function newSetting(t: Trial) {
  // T366.1 After 2: report the other window's help alongside the confirmed label.
  const beside = "Saved. Another window made changes.";
  const outcomes = [];
  for (const compete of [true, false]) {
    const trial = compete ? t : await open(t.s, t.width, 12);
    const { p, a, component, press, other, log } = trial;
    if (!compete) t.log.push({ untouched: log });
    const props = () => component("choice").props;
    await pick(p, "choice");
    const label = entry(p).locator('[data-insp-control$="/question-label"] input[data-insp-input]');
    await show(p, label); await label.filter({ visible: true }).fill("Journey");
    a.way = "lost"; await press(lost);
    log.push({ lost: props() });
    check(a.asked[0]?.match && a.asked[0].status === 200 && props().label === "Journey", "stored label with If-Match", a.asked);
    await other(async q => {
      const field = await help(q); same("initial help", await field.inputValue(), "");
      await field.fill("By rail");
    });
    log.push({ other: props() });
    same("other stored help", props().helper, "By rail");
    if (compete) {
      const field = await help(p); await field.fill("By road");
      same("local help", await field.inputValue(), "By road");
    }
    t.started = true;
    await save(p).click();
    const problem = await stands(line(p, CLASH).or(line(p, beside)), 15000);
    const message = problem || await at(p, "[data-section-feedback]").innerText();
    log.push({ message, stored: props() });
    outcomes.push([message, props().label, props().helper]);
    if (!compete && message !== beside) await picture(p, "T359.1-12-untouched");
  }
  same("competing and untouched help", outcomes, [[CLASH, "Journey", "By rail"], [beside, "Journey", "By rail"]]);
}

async function copy(t: Trial) {
  const { p, s, a, log, section } = t;
  const before = N(section());
  const ids = (): string[] => s.db.prepare("SELECT public_id FROM leadgen_sections").all().map((r: {public_id: string}) => r.public_id);
  const old = new Set(ids());
  const report = () => ({ originalUnchanged: N(section()) === before, url: new URL(p.url()).pathname,
    copies: ids().filter(key => !old.has(key)).map(key => [key, s.stored(key).find(x => x.question_id === "t_words1")?.props.text]) });
  await changeText(p, "River"); await save(p).click(); await line(p, "Save for all").waitFor();
  await (await byName(question(p), "Edit a copy")).click();
  a.way = "lost";
  await Promise.all([p.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname.startsWith(API + "/sections/")),
    line(p, "Lake · A").click()]);
  const feedback = at(p, "[data-section-feedback]");
  const warning = line(p, "Copy created. Check your changes and save again.");
  await warning.or(line(p, lost)).or(line(p, saved)).first().waitFor();
  log.push({ loss: await feedback.innerText(), ...report(), patches: a.asked.map(x => [x.path, x.status, x.way]) });
  same("copy write cut after storage", a.asked.map(x => [x.status, x.way, x.path]),
    [[200, "lost", API + "/sections/" + report().copies[0]?.[0]]]);
  t.started = true;
  for (let i = 0; i < 3 && !await line(p, saved).count(); i++) {
    await save(p).click();
    const all = line(p, "Save for all");
    await all.or(line(p, saved)).or(line(p, lost)).or(line(p, CLASH)).first().waitFor({ timeout: 15000 });
    if (await all.count()) { log.push("Save for all"); await all.click(); }
    const problem = await stands(line(p, saved), 10000);
    if (!problem) break;
    log.push({ retry: problem, ...report() });
    if (!await line(p, lost).count() && !await warning.count()) break;
  }
  const result = await stands(line(p, saved), 2000);
  log.push({ retry: result || saved, ...report() });
  await p.waitForLoadState("load");
  await reload(p); await part(p);
  const after = report(), shown = await textBox(p).inputValue();
  log.push({ ...after, shown });
  const key = after.copies[0]?.[0];
  check(!result && after.originalUnchanged && after.copies.length === 1 && after.copies[0]?.[1] === "River"
    && new URL(p.url()).pathname.endsWith("/sections/" + key + "/edit") && shown === "River", "copy after reload", after);
}

async function sendAs(t: Trial) {
  const { p, s, url, log, press, width, section, alpha } = t;
  const maps = () => s.db.prepare("SELECT offer_id,offer_payload_field_path FROM leadgen_section_answer_maps WHERE section_id=? AND internal_field='home_city'")
    .all(section().id);
  const before = await mapping(p), after = await mapping(p, true);
  log.push({ before, after });
  check(before.value !== after.value && after.value === "data.city", "picked City", after);
  await press();
  const target = [{ offer_id: alpha, offer_payload_field_path: "data.city" }];
  log.push({ stored: maps() }); same("first map", maps(), target);
  t.started = true;
  const results = [];
  for (const action of ["Undo", "Redo"] as const) {
    await history(p, action);
    const shown = await mapping(p);
    const indicator = await dot(p, true, 5000);
    const enabled = await save(p).isEnabled();
    log.push({ action, shown, indicator: indicator || "dot", enabled, stored: maps() });
    if (indicator && action === "Undo") { await save(p).scrollIntoViewIfNeeded(); await picture(p, "T359.1-14-undo"); }
    if (enabled) {
      const n = t.a.asked.length;
      await save(p).click();
      // The previous Saved. can still be on screen when Undo failed to mark the change.
      for (const end = Date.now() + 10000; !t.a.asked[n]?.status && Date.now() < end;) await p.waitForTimeout(50);
      const result = t.a.asked[n]?.status ? await stands(line(p, saved), 5000) || saved
        : "No write. " + (await p.locator("[data-section-feedback]:visible").allInnerTexts()).join(" ");
      log.push({ result, writes: t.a.asked.slice(n).map(x => x.status), stored: maps() });
    }
    const q = action === "Undo" ? await openAt(s, url, width, ready) : p;
    try {
      await reload(q);
      const reloaded = await mapping(q);
      log.push({ action, reloaded, stored: maps() });
      results.push([shown, indicator, maps(), reloaded]);
    } finally { if (q !== p) await q.context().close(); }
  }
  same("mapping shown, dot, stored and reloaded", results, [[before, "", [], before], [after, "", target, after]]);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  function row(no: number, run: (t: Trial) => Promise<void>) {
    const id = "T359.1-" + no;
    it(id + " " + width, async () => {
      const s = await stage();
      let t: Trial | undefined;
      const prefix = "CASE " + id + " " + width;
      try {
        t = await open(s, width, no); await run(t);
        console.log(prefix + " RIGHT: " + N(t.log));
      } catch (e) {
        if (t) {
          await picture(t.p, id);
          t.log.push({ words: await seen(t.p), errors: t.p.said });
        }
        console.log(prefix + (t?.started ? " RED: " : " NOT HERE: ") + N([t?.log, String(e)]));
        throw e;
      } finally { await s.close(); }
    }, 240000);
  }
  row(11, preserve);
  row(12, newSetting);
  row(13, copy);
  row(14, sendAs);
});
