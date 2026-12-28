// T343.3: the locks of every question panel, and the sizes of Button, Email and Plan cards beside the finished panels. Written from the page of the order alone.
import { describe, expect, it } from "vitest";
import { QUESTIONS, area, eachTab, live, lockFaults, note, offerSection, openFolds, otherWords, plant, ready, selectPart, wordsBack, readLocks, savesTo, sizeFaults, rawGap, wrappedGap, sizes, steps, visible, type Sizes, type Tab } from "./helpers/dyn-t343d";
import { openAt, settle } from "./helpers/dyn-t239-pieces";
import { button } from "./helpers/t39-stage";

const { room } = live();
/** Everything the page shows after ‘Unlock…’: a window of the page or of the browser. */
async function asks(p: Tab): Promise<string> {
  const before = (await area(p).innerText()).split("\n"), browser: string[] = []; p.once("dialog", d => { browser.push(d.message()); void d.dismiss().catch(() => {}); });
  await area(p).locator("button").filter({ hasText: /^\W*Unlock…\s*$/, visible: true }).first().click(); await p.waitForTimeout(700); await settle(p);
  const windows = await visible(p, "dialog, [role=dialog], [role=alertdialog]").allInnerTexts(), now = (await area(p).innerText()).split("\n").filter(l => l.trim() && !before.includes(l));
  return [...browser, ...windows, ...now].join(" | ").replace(/\s+/g, " ").trim();
}
for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const [n, group] of [QUESTIONS.slice(0, 7), QUESTIONS.slice(7, 13), QUESTIONS.slice(13)].entries()) it(`T343.3 After 1: locks, group ${n + 1}: ${group.join(", ")}`, async () => {
    const { wrong, step } = steps(); let p: Tab | undefined, count = 0, planted = false;
    for (const part of group) await step(part, async () => {
      const q = p = await room.pick(width, part, undefined, p), bad: string[] = []; let locks = 0;
      await eachTab(q, async tab => {
        await openFolds(q); const saw = await readLocks(q); locks += saw.locks.length; bad.push(...lockFaults(`${part} ${tab}`, saw));
        if (tab === "Content") { const more = (await savesTo(q)).filter(Boolean); if (more.length) bad.push(`${part}: under ‘Saves to’ stands ${more.join(" / ")}`); }
        if (saw.locks.length) note(`${width} ${part} ${tab}: ${saw.locks.length} locks, ${JSON.stringify(saw.locks[0])}, signs ${saw.signs.join(" / ")}`);
        if (saw.locks.length && !planted) { planted = true;
          await area(q).evaluate((root: any) => { const b = [...root.querySelectorAll("button")].find((b: any) => b.checkVisibility() && /^\W*Unlock…\s*$/.test(b.innerText));
            const sign = b.ownerDocument.createElement("span"); sign.id = "t343-lock"; sign.textContent = "🔒"; sign.style.cssText = "margin-right:14px"; b.before(sign); });
          const red = lockFaults(part, await readLocks(q)); if (red.some(r => /emoji/.test(r)) && red.some(r => /px between/.test(r))) plant("T343.3 After 1 (emoji, gap)", width, red.join("; ")); else bad.push("the planted emoji lock wasn't seen: " + red.join("; "));
          await q.evaluate(`document.querySelector("#t343-lock").remove()`);
          // the page's own sign pushed down and spoken otherwise
          const was = lockFaults(part, await readLocks(q)), own = area(q).locator("[data-t343-sign]").first(); if (!await own.count()) bad.push("no sign before ‘Unlock…’ to plant a fault on"); else { await own.evaluate((e: any) => { const named = e.closest("[aria-label], [title], [role=img]") ?? e; e.ownerDocument.defaultView.__t343l = [e, e.getAttribute("style"), named, named.getAttribute("aria-label")]; e.style.setProperty("position", "relative", "important"); e.style.setProperty("top", "9px", "important"); named.setAttribute("aria-label", "Open"); });
            const off = lockFaults(part, await readLocks(q)).filter(r => !was.includes(r)); for (const [name, r] of [["the lock's middle", /middle stands/], ["‘Locked’", /spoken ‘Open’/]] as const) { const hit = off.find(x => r.test(x)); if (hit) plant(`T343.3 After 1 (${name})`, width, hit); else bad.push(`the planted fault for ${name} wasn't seen: ${off.join("; ")}`); }
            await q.evaluate(`{ const [e, style, named, label] = window.__t343l, put = (x, a, v) => v === null ? x.removeAttribute(a) : x.setAttribute(a, v); put(e, "style", style); put(named, "aria-label", label); }`); }
          await area(q).evaluate((root: any) => { const n = [...root.querySelectorAll("*")].find((e: any) => e.checkVisibility() && [...e.childNodes].some((x: any) => x.nodeType === 3 && x.data.trim() === "Saves to"));
            if (n) { const d = n.ownerDocument.createElement("div"); d.id = "t343-line"; d.textContent = "planted line"; n.after(d); } });
          const line = (await savesTo(q)).join(" "); if (line.includes("planted line")) plant("T343.3 After 1 (line under ‘Saves to’)", width, "under ‘Saves to’ stands " + line); else bad.push("the planted line under ‘Saves to’ wasn't seen");
          await q.evaluate(`document.querySelector("#t343-line")?.remove()`); } });
      count += locks; if (!locks) bad.push(`${part}: no ‘Unlock…’ in any tab, the start version has one`);
      return bad.join("\n");
    });
    if (!count) wrong.push("no ‘Unlock…’ in the whole group: the section isn't live");
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, 170_000);

  it("T343.3 After 1: ‘Unlock…’ asks as on the start version; the Add list", async () => {
    const { wrong, step } = steps();
    await step("Unlock…", async () => { for (const part of ["part-email", "part-number", "part-choice"]) {
      const p = await room.pick(width, part); await openFolds(p); const said = await asks(p); note(`${width} ${part} Unlock… asks: ${said}`); const lacks = (t: string) => ["Unlock this field?", "Used in 1 live funnel.", "Keep locked"].filter(word => !t.includes(word)); for (const word of lacks(said)) wrong.push(`${part}: ‘Unlock…’ doesn't say ‘${word}’: ${said.slice(0, 200)}`);
      if (part === "part-email") { const read = async () => [...await visible(p, "dialog, [role=dialog], [role=alertdialog]").allInnerTexts(), await area(p).innerText()].join(" ").replace(/\s+/g, " "), before = lacks(await read()); await otherWords(p, "body", "Unlock this field?", "Open it?"); const red = lacks(await read()).filter(x => !before.includes(x)); if (red.length) plant("T343.3 After 1 (words of ‘Unlock…’)", width, "‘Unlock…’ doesn't say " + red.join(", ")); else wrong.push("the planted other words of ‘Unlock…’ weren't seen"); await wordsBack(p); }
      await p.context().close(); } });
    await step("Add list", async () => { const p = await room.pick(width, "part-email"); await button(p, "Add").click(); await settle(p);
      note(`${width} Add list: ${(await visible(p, ".studio-cell-library").first().innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 900)}`); });
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, 170_000);

  it("T343.3 After 1: the lock at offers", async () => {
    const p = await openAt(room.s, await offerSection(room, "o" + width), width, ready), bad: string[] = []; let at = 0; await selectPart(p, "part-choice", "goal");
    await eachTab(p, async tab => { await openFolds(p); const saw = await readLocks(p); bad.push(...lockFaults(`offers ${tab}`, saw));
      const offers = await area(p).evaluate((root: any) => [...root.querySelectorAll("button, a, [role=button]")].filter((b: any) => b.checkVisibility() && /^\W*Unlock…$/.test(b.innerText.trim())).map((b: any) => { let up = b; while (up !== root && !/offer|partner|lead\.goal/i.test(up.innerText)) up = up.parentElement; return up === root ? "" : up.innerText.replace(/\s+/g, " ").slice(0, 100); }).filter(Boolean)) as string[];
      at += offers.length; note(`${width} offers ${tab}: ${saw.locks.length} locks, at offers ${offers.join(" // ") || "none"}; ${(await area(p).innerText()).replace(/\s+/g, " ").slice(0, 700)}`); });
    if (!at) bad.push("SET-UP or build: no ‘Unlock…’ stands at offers in a live section whose question fills an offer's field");
    expect(bad, bad.join("\n")).toEqual([]);
  }, 170_000);

  it("T343.3 After 2: names, boxes, folds and gaps of Button, Email and Plan cards", async () => {
    const { wrong, step } = steps(), good: Record<string, Sizes> = {};
    const read = async (part: string, take: (tab: string, saw: Sizes) => void) => { const p = await room.pick(width, part);
      await eachTab(p, async tab => { const shut = await sizes(p); await openFolds(p); const open = await sizes(p); for (const [k, v] of Object.entries(shut)) open[k] = { ...v, ...open[k] }; take(tab, open); }); return p; };
    for (const part of ["part-checkout", "part-choice"]) await step("finished " + part, async () => { const p = await read(part, (tab, saw) => { const all = good[tab] ??= {}; for (const [k, v] of Object.entries(saw)) { all[k] = { ...v, ...all[k] }; note(`${width} finished ${part} ${tab} ${k}: ${Object.keys(v).join(" ; ")}`); } }); await p.context().close(); });
    for (const part of ["part-button", "part-email", "part-plan-cards"]) await step(part, async () => {
      const bad: string[] = [], p = await read(part, (tab, saw) => { note(`${width} ${part} ${tab}: ${Object.entries(saw).map(([k, v]) => `${k} ${Object.keys(v).join(" ; ")}`).join(" || ")}`);
        if (!good[tab]) bad.push(`${part}: no finished panel has the tab ${tab}`); else bad.push(...sizeFaults(`${part} ${tab}`, saw, good[tab]!)); });
      if (part === "part-email") { await eachTab(p, async () => { await openFolds(p); }, ["Content"]);
        const was = sizeFaults("Email", await sizes(p), good["Content"]!); // the fault goes into the page, the same measure must hear it
        const name = await wrappedGap(p, 18), far = sizeFaults("Email", await sizes(p), good["Content"]!).filter(r => !was.includes(r) && r.includes(`gap name to box 18 (${name})`));
        if (far.length) plant("T343.3 After 2 (gap of a wrapped name)", width, far.join("; ")); else bad.push(`the planted 18 px under the wrapped name ‘${name}’ weren't seen`);
        note(`${width} TRIAL own ${name} ${await rawGap(p)}`); for (const tab of ["Show when", "Content"]) await eachTab(p, async () => { note(`${width} TRIAL ${tab} before ${await rawGap(p)}`); const name = await wrappedGap(p, 18, true); note(`${width} TRIAL ${tab} ${name} after ${await rawGap(p)} says ${JSON.stringify((await sizes(p))["gap name to box"])}`); }, [tab]);
        await area(p).evaluate((root: any) => { for (const e of root.querySelectorAll("label, legend, .form-label")) e.style.setProperty("font-size", "17px", "important"); for (const e of root.querySelectorAll("input, select")) e.style.setProperty("height", "51px", "important"); });
        const last = (await visible(p, ".studio-cell-inspector [data-insp-tab-btn][aria-selected=true]").innerText()).trim(), red = sizeFaults(`Email ${last}`, await sizes(p), good[last]!).filter(r => !was.includes(r));
        if (red.some(r => /17px/.test(r))) plant("T343.3 After 2 (sizes)", width, red.slice(0, 2).join("; ")); else { bad.push("the planted sizes weren't seen on " + last); } }
      await p.context().close(); return bad.join("\n"); });
    expect(wrong, wrong.join("\n")).toEqual([]);
  }, 170_000);
});
