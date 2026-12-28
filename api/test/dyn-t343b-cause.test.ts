// @ts-nocheck
// T343.3: the locks of every question panel, and the sizes of Button, Email and Plan cards beside the finished panels. Written from the page of the order alone.
import { describe, expect, it } from "vitest";
import { QUESTIONS, area, eachTab, live, lockFaults, note, offerSection, openFolds, otherWords, plant, ready, selectPart, wordsBack, readLocks, savesTo, sizeFaults, wrappedGap, sizes, steps, visible, type Sizes, type Tab } from "./helpers/dyn-t343d";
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

  it("cause", async () => { for (const tab of ["Show when", "Content"]) { const p = await room.pick(width, "part-email"); await eachTab(p, async () => { await openFolds(p); const name = await wrappedGap(p, 18), says = async () => JSON.stringify((await sizes(p))["gap name to box"]); note(`${width} CAUSE ${tab} ${name} exact ${await says()}`);
    await area(p).evaluate((root: any) => { for (const e of root.querySelectorAll("label")) e.style.removeProperty("line-height"); }); note(`${width} CAUSE ${tab} ${name} as the page has it ${await says()} ${(await rawGap(p)).slice(0, 420)}`); }, [tab]); await p.context().close(); } expect(1).toBe(1); }, 170_000);
});

import type { Page } from "playwright";
/** TRIAL */
export const rawGap = (p: Page): Promise<string> => area(p).evaluate((root: any) => { const w = root.ownerDocument.defaultView; return JSON.stringify([...root.querySelectorAll("label")].filter((e: any) => e.checkVisibility() && e.querySelector("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea")).slice(0, 2).map((e: any) => { const f = e.querySelector("input, select, textarea"), t = [...e.childNodes].find((n: any) => n.nodeType === 3 && n.data.trim()) as any, b = (x: any) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(n => Math.round(n * 100) / 100); }, c = w.getComputedStyle(e), d = w.getComputedStyle(f), g = root.ownerDocument.createRange(); if (t) g.selectNodeContents(t);
  return { label: b(e), kids: [...e.childNodes].map((n: any) => n.nodeName), text: t ? [...g.getClientRects()].map((r: any) => [r.left, r.top, r.right, r.bottom]) : "", line: c.lineHeight, font: c.fontSize + " " + c.fontFamily.slice(0, 30), disp: c.display, field: b(f), margin: d.margin, fd: d.display, pos: d.position, trans: d.transition, before: w.getComputedStyle(e, "::before").content, root: w.getComputedStyle(root).display }; })); });
