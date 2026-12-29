// T325.2, After 1 and 2: what Save on top and the Saves below say.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { addConnection, calm, changeCell, changeOne, chosen, goTo, hear, inventory, isWrite, lines, list, ONE, openLine, openStage, ownSave, picture, plantPine, planted, press, row, say, settingsPart, stored, topSave, unsaved, wordsOf, world, type Stage, type Tab } from "./helpers/dyn-t325b";
import { gone, lineCount, notWhole, openAt, stands } from "./helpers/dyn-t325-pieces-b";

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath())).each([390, 1280])("%ipx", width => {
  let stage: Stage;
  beforeAll(async () => { stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true }); }, 60_000);
  afterAll(async () => { await stage?.close(); });

  it("0 every place opens", async () => {
    const w = await world(stage), bad: string[] = [];
    const p = await openAt(stage, w.url, width, "text=Launch");
    for (const over of ["Screens", "Look", "Logic", "Data", "Launch"]) {
      try {
        await goTo(p, over);
        const row: string[] = await p.locator(".lg-qrow .lg-qtab").filter({ visible: true }).allInnerTexts();
        for (const under of row.length ? row.map(r => r.trim()) : [""]) {
          if (under) await goTo(p, over, under);
          await picture(p, `place-${width}-${over}-${under}`.replace(/[^\w-]+/g, "_"));
          say(`places-${width}.txt`, `\n== ${over} / ${under}\n` + (await inventory(p)).join("\n"));
        }
      } catch (e) { bad.push(`${over}: ${String(e).slice(0, 300)}`); }
    }
    expect(bad).toEqual([]);
  }, 170_000);

  it("1 Save on top with a changed connection", async () => {
    const w = await world(stage), r = row("1", width), p = await openAt(stage, w.url, width, "text=Launch"), NAME = "Funnel connections";
    const lower = () => press(p, "Save").last();
    const says = async () => (await lines(p)).filter(l => /saved|own save/i.test(l) && !/^Unsaved changes @/.test(l));
    const check = async () => { const all = await says(), bad: string[] = [];
      if (!all.some(l => l.includes(NAME))) bad.push(`no line names ${NAME}: ${JSON.stringify(all)}`);
      if (all.some(l => /^Saved\.? @/.test(l))) bad.push(`'Saved.' stands alone: ${JSON.stringify(all)}`);
      if (/Connectors/.test(await p.locator("body").innerText())) bad.push("the word Connectors stands on the page");
      if (!(await wordsOf(p)).includes(ONE(NAME))) bad.push("one open place: its sentence isn't there"); const l = openLine(p);
      if (await l.count()) { const cut = await notWhole(l); if (cut) bad.push("the line isn't whole: " + cut); }
      const low = await notWhole(lower()); if (low) bad.push("the lower Save isn't whole: " + low); return bad; };
    await r.step("Progress and a connection", async () => { await goTo(p, "Look", "Templates"); await list(p, "Style").selectOption({ label: "Dots" }); await p.waitForTimeout(400);
      await goTo(p, "Data"); r.is("the tab row reads", await press(p, NAME).count(), 1); await press(p, "+ Connection").click(); await press(p, "Google Ads").click(); await p.locator("input[name=name]").filter({ visible: true }).fill("Harbour tag");
      await p.locator("input[name=tag_id]").filter({ visible: true }).fill("AW-123456"); await press(p, "Done").click(); await p.waitForTimeout(500); });
    await r.step("Save on top", async () => { await topSave(p).click(); await calm(p); await picture(p, `after1-${width}`); r.bad.push(...await check()); });
    await r.step("the same over Event plan", async () => { await press(p, "Event plan").click(); await p.waitForTimeout(500); await picture(p, `after1-plan-${width}`); r.bad.push(...(await check()).filter(b => /whole/.test(b)).map(b => "Event plan: " + b)); });
    await r.step("plant", async () => { const css = (v: string) => lower().evaluate((e: any, x: string) => { e.style.translate = x; }, v);
      const m = await planted("After 1", width, check, () => css("0 2000px"), () => css("")); if (m) r.bad.push(m); });
    const read = async () => { const q = await openAt(stage, w.url, width, "text=Launch"); try { await goTo(q, "Look", "Templates"); const style = await chosen(list(q, "Style")); await goTo(q, "Data"); await q.waitForTimeout(500); return { style, tag: await q.getByText("Harbour tag").filter({ visible: true }).count() }; } finally { await q.context().close(); } };
    await r.step("stored", async () => r.is("Progress is stored, the connection isn't", await read(), { style: "Dots", tag: 0 }));
    await r.step("its own Save", async () => { await press(p, NAME).click(); await lower().click(); await calm(p); r.is("no line names it any more", (await says()).filter(l => /connections|Connectors/i.test(l)), []); r.is("then it is stored", (await read()).tag > 0, true); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  /** The bar's line is whole and has at most two rows. */
  const whole = async (p: Tab, r: ReturnType<typeof row>) => { const line = openLine(p); if (!await line.count()) { r.bad.push("no line names an open place"); return; }
    r.is("the line is whole", await notWhole(line), ""); const rows = await lineCount(line); if (rows > 2) r.bad.push(`the line has ${rows} rows`); };

  it("1e a refusal together with an open connection", async () => {
    const w = await world(stage), r = row("1e", width), CONN = "Funnel connections"; let a!: Awaited<ReturnType<typeof hear>>;
    const p = await openAt(stage, w.url, width, "text=Launch", async t => { a = await hear(stage, t, isWrite); }), layout = async (label: string) => { await list(p, "Style").selectOption({ label }); await p.waitForTimeout(450); };
    await r.step("refused", async () => { await addConnection(p, "Harbour tag"); await goTo(p, "Look", "Templates"); await layout("Dots"); a.way = "refused"; await topSave(p).click(); await calm(p); await picture(p, `after1-refused-${width}`);
      say(`rows-${width}.txt`, `1e: ${JSON.stringify(a.asked.map(x => [x.path.split("/").pop(), x.way, x.status]))} lines ${JSON.stringify((await lines(p)).map(l => l.slice(0, 200)))}`);
      const all = await wordsOf(p); r.is("the line's words", /Not saved\. Try again\. ?Unsaved: [^.]*\./.exec(all)?.[0], `Not saved. Try again. Unsaved: ${CONN}.`); r.is("the server's word", /x{20}/.test(all), false); r.is("'Saved.'", (await lines(p)).filter(l => /^Saved\.? @/.test(l)), []); await whole(p, r); });
    await r.step("the next change", async () => { await layout("Numbered"); const all = await wordsOf(p); r.is("the refusal is gone", /Not saved/.test(all), false); r.is("the name stays", (await lines(p)).some(l => /unsaved/i.test(l) && l.includes(CONN)), true); });
    await r.step("a good Save", async () => { await topSave(p).click(); await calm(p); r.is("the sentence of one place", (await wordsOf(p)).includes(ONE(CONN)), true); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("1c a changed Event plan cell, then both names", async () => {
    const w = await world(stage), r = row("1c", width); plantPine(stage, w.id); r.corrected("a stored connection: Pine (Amplitude) planted before the page opens, was Harbour tag (Google Ads) by hand; a changed cell: Funnel started and Pine, event Start, Amplitude op Event, was the first free cell, event Harbour, no op");
    const p = await openAt(stage, w.url, width, "text=Launch"), PLAN = "Event plan", CONN = "Funnel connections";
    const names = async () => { const all = (await lines(p)).filter(l => /unsaved changes in|unsaved: |own save/i.test(l)).join(" "); return [CONN, PLAN].filter(n => all.includes(n)); };
    const alone = async () => (await lines(p)).filter(l => /^Saved\.? @/.test(l));
    await r.step("a changed cell", async () => { await changeCell(p); await picture(p, `after1-cell-open-${width}`); await goTo(p, "Look", "Templates"); await list(p, "Style").selectOption({ label: "Dots" }); await p.waitForTimeout(400);
      await topSave(p).click(); await calm(p); await picture(p, `after1-cell-${width}`); r.is("the line names", await names(), [PLAN]); r.is("the sentence of one place", (await wordsOf(p)).includes(ONE(PLAN)), true); r.is("'Saved.' alone", await alone(), []); });
    await r.step("a changed connection too", async () => { await addConnection(p, "Quay tag"); await goTo(p, "Look", "Templates"); await list(p, "Style").selectOption({ label: "Numbered" }); await p.waitForTimeout(400);
      await topSave(p).click(); await calm(p); await picture(p, `after1-both-${width}`); r.is("the line names both", await names(), [CONN, PLAN]); r.is("the words of two places", /Unsaved: [^.]*\./.exec(await wordsOf(p))?.[0], `Unsaved: ${CONN}, ${PLAN}.`); r.is("'Saved.' alone", await alone(), []);
      await whole(p, r);
      r.is("the word Connectors", /Connectors/.test(await p.locator("body").innerText()), false); });
    await r.step("one Save of their own for both", async () => { await goTo(p, "Data"); await press(p, "Save").last().click(); await calm(p); r.is("no name stands any more", await names(), []); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("1d a theme Save answered with 503", async () => {
    const w = await world(stage), r = row("1d", width), theme = (m: string, path: string) => m === "PUT" && /\/theme$/.test(path); let a!: Awaited<ReturnType<typeof hear>>;
    const p = await openAt(stage, w.url, width, "text=Launch", async t => { a = await hear(stage, t, theme, () => Response.json({ error: "x".repeat(200) }, { status: 503 })); });
    const said = p.getByText(/Save not confirmed\. Try again\./).filter({ visible: true }), was = stored(stage, w.east).theme_json;
    await r.step("the press", async () => { await goTo(p, "Look", "Themes"); await list(p, "Body text size").selectOption({ label: "Large" }); a.way = "refused"; await topSave(p).click(); const stood = await stands(said);
      // The Themes list stores a choice by itself as well: once that write is through, nothing is unsaved and the line goes.
      r.is("the line stands once", a.asked.some(x => x.status === 200) ? stood.replace(/^the line stood 1 times[^]*$/, "") : stood, ""); await picture(p, `after2-503-${width}`);
      r.is("the server's word", (await lines(p)).filter(l => /x{20}/.test(l)), []); r.is("'Saved.' beside it", (await lines(p)).filter(l => /^Saved\.? @/.test(l)), []); r.is("the choice stays", await chosen(list(p, "Body text size")), "Large");
      say(`rows-${width}.txt`, `1d: theme writes ${JSON.stringify(a.asked.map(x => [x.way, x.status]))}`); if (a.asked.length === 1) r.is("nothing is stored yet", stored(stage, w.east).theme_json, was); });
    await r.step("the next press", async () => { await topSave(p).click(); await calm(p); r.is("the line is gone", await gone(said), ""); r.is("the choice is stored", stored(stage, w.east).theme_json !== was, true); r.is("nothing unsaved", await unsaved(p), false); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  it("2a the shares' line stands with the shares", async () => {
    const w = await world(stage), r = row("2a", width); let a!: Awaited<ReturnType<typeof hear>>;
    await r.step("a running test of two versions", async () => { const v = String((stage.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ?").get(w.east) as any).public_id);
      const t = await stage.send("POST", `/funnels/${w.east}/experiments`, { name: "Two" }); await stage.send("POST", `/experiments/${t.public_id}/start`); await stage.send("POST", `/variants/${v}/fork`); });
    const p = await openAt(stage, w.url, width, "text=Launch", async t => { a = await hear(stage, t, isWrite); });
    await goTo(p, "Launch", "A/B"); const boxes = p.locator("input[type=number]").filter({ visible: true }), save = press(p, "Save allocations"), bare = (l: string) => l.replace(/ @y.*/, ""), start = (await lines(p)).map(bare);
    const fresh = async () => (await lines(p)).filter(l => !start.includes(bare(l)) && !/^[A-Z] · |^Unsaved changes @|must equal 100 % to start/.test(l));
    const check = async () => { const bad: string[] = [], all = await fresh(), y = (await save.boundingBox())!.y, tabs = (await p.locator("button, [role=tab]").filter({ visible: true, hasText: /^\s*Split\s*$/ }).first().boundingBox())!.y;
      if (!all.length) bad.push("no line at all"); for (const l of all) { const at = Number(l.split("@y")[1]); if (at < tabs) bad.push("in the bar on top: " + l); else if (Math.abs(at - y) > 160) bad.push("far from Save allocations: " + l); } return bad; };
    r.is("two versions", await boxes.count(), 2);
    for (const [what, first, second, way] of [["not 100 %", "60", "30", "right"], ["no number", "", "40", "right"], ["a lost answer", "60", "40", "lost"]] as const) await r.step(what, async () => {
      await goTo(p, "Launch", "A/B"); await boxes.nth(0).fill(first); await boxes.nth(1).fill(second); await boxes.nth(1).press("Tab"); a.way = way; await save.click(); await p.waitForTimeout(1200); await calm(p);
      await picture(p, `after2-shares-${width}-${what.replace(/\W+/g, "_")}`); const said = (await fresh()).map(bare);
      if (what === "no number") { r.is("the box is empty", await boxes.nth(0).evaluate((e: any) => [e.value, e.validity.badInput]), ["", false]); r.is("its sentence", said, ["Enter a number between 0 and 100."]); } r.bad.push(...(await check()).map(b => `${what}: ${b}`));
      if (what === "not 100 %") { const m = await planted("After 2", width, check, () => save.evaluate((e: any) => { const d = e.ownerDocument.createElement("p"); d.id = "planted"; d.textContent = "Not saved. Planted 100 %."; d.style.cssText = "position:fixed;top:40px;left:40px"; e.ownerDocument.body.append(d); }), () => p.evaluate("document.getElementById('planted').remove()")); if (m) r.bad.push(m); }
      await goTo(p, "Screens"); r.is(`${what}: under Screens`, (await lines(p)).map(bare).filter(l => said.includes(l)), []); a.way = "right"; });
    expect(r.end(p)).toEqual([]);
  }, 170_000);

  for (const part of ["Colours", "Fonts and text sizes", "Page templates", "Pop-up frame", "Chart colours", "Part and motion defaults", "Progress ›", "Page frame ›", "Screens, Settings"]) it(`2b ${part}`, async () => {
    const w = await world(stage), r = row(`2b ${part}`, width); let a!: Awaited<ReturnType<typeof hear>>;
    const p = await openAt(stage, w.url, width, "text=Launch", async t => { a = await hear(stage, t, isWrite); });
    if (part === "Screens, Settings") await goTo(p, "Screens", "Settings"); else await settingsPart(p, part);
    const save = async () => part === "Screens, Settings" ? press(p, "Save").last() : ownSave(p), word = (re: RegExp) => lines(p).then(ls => ls.filter(l => re.test(l)));
    const NOT = /not saved|not confirmed|x{20}/i, SAVED = /^Saved\.? @/, ruled = ["Page templates", "Progress ›", "Page frame ›"].includes(part);
    const refusal = async () => { const all = await word(NOT); say(`rows-${width}.txt`, `2b ${part}: after the refusal ${JSON.stringify(all.map(l => l.slice(0, 160)))}`); r.is("a refusal stands once", all.length, 1);
      if (ruled) { r.is("its words", all.every(l => l.includes("Not saved. Try again.")), true); r.is("the server's word", all.filter(l => /x{20}/.test(l)).length, 0); } };
    const over = async () => await word(NOT);
    const plant = async () => { const m = await planted("After 2", width, over, () => p.evaluate(`{ const d = document.createElement("p"); d.id = "planted"; d.textContent = "Not saved. Try again."; d.style.cssText = "position:fixed;top:300px;left:40px"; document.body.append(d); }`), () => p.evaluate("document.getElementById('planted').remove()")); if (m) r.bad.push(m); };
    if (part === "Page templates") { // a choice here is stored by itself (run j1): so the answer is held while the page is read
      const t0 = Date.now(), log: string[] = []; let presses = 0; // which press sent which: printed, not judged
      p.on("request", q => { if (/apply-template/.test(q.url())) log.push(`  after press ${presses}: sent at ${Date.now() - t0} ms, If-Match ${q.headers()["if-match"] ?? "none"}, ${q.postData()}`); });
      const choose = async (turn: number) => { log.push(`press ${++presses} at ${Date.now() - t0} ms: choice ${turn}, answer ${a.way}`); return await changeOne(p, turn); };
      const until = async (n: number) => { for (let i = 0; i < 100 && a.asked.length < n; i++) await p.waitForTimeout(50); r.is("the choice was sent", a.asked.length, n); };
      await r.step("a choice that stores itself", async () => { a.way = "refused"; const what = await choose(1); if (!what) throw new Error("no setting found"); await until(1); await p.waitForTimeout(900); await picture(p, `after2-${width}-page-templates`); await refusal();
        a.way = "late"; await choose(2); await until(2); r.is("the refusal goes with the next change", await word(NOT), []); await plant(); log.push(`the held answer let go at ${Date.now() - t0} ms`); a.release(); await calm(p); r.is("'Saved.' once", (await word(SAVED)).length, 1); r.is("no refusal after a good one", await word(NOT), []);
        // isWrite counts the dry-run POST too. First pick refused, second checked and applied, third check held.
        a.way = "late"; await choose(1); await until(4); r.is("'Saved.' goes with the next change", await word(SAVED), []); log.push(`the held answer let go at ${Date.now() - t0} ms`); a.release(); await calm(p); });
      log.push(`end at ${Date.now() - t0} ms`); say(`rows-${width}.txt`, `2b Page templates, presses and requests:\n${log.join("\n")}\nanswers ${JSON.stringify(a.asked.map(x => [x.way, x.status]))}`);
      a.release(); expect(r.end(p)).toEqual([]); return; }
    const what = await changeOne(p, 1); if (!what) { r.end(p); say(`rows-${width}.txt`, `2b ${part}: no setting of the three kinds here, not tested`); return; }
    await r.step(what, async () => { a.way = "refused"; await (await save()).click(); await p.waitForTimeout(900); if (ruled) await picture(p, `after2-${width}-${part.replace(/\W+/g, "_")}`); await refusal();
      await changeOne(p, 2); r.is("the refusal goes with the next change", await word(NOT), []); if (part === "Progress ›") await plant();
      a.way = "right"; await (await save()).click(); await calm(p); r.is("'Saved.' once", (await word(SAVED)).length, 1);
      await changeOne(p, 1); r.is("'Saved.' goes with the next change", await word(SAVED), []); });
    expect(r.end(p)).toEqual([]);
  }, 170_000);
});
