import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { answers, dot, gone, line, pressAndHear } from "./helpers/dyn-t303-pieces";
import { broken, choice, closed, closeMenu, entry, filled, FIVE, FOUR, headFaults, LONG, menuFaults, nameBox, NINE, offerPath, open, openMenu, opener, placeFaults, plant, pressEntry, pressTab, q, read, saveAt, say, SHORT, step, stored, tabFaults, until, whole } from "./helpers/dyn-t303";

// T303: the head, the tabs and the menu 'Offer ⋯' of a saved lead offer. One case per After line, then what the decisions add.
let s: Stage;
beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true }); }, 120_000);
afterAll(async () => { await s?.close?.(); });
const LIMIT = 170_000, heard = (text: string) => text ? [text] : [];

for (const width of [390, 1280]) describe(`${width}px`, () => {
  const row = (name: string, body: (bad: string[]) => Promise<Tab | void>) => it(`${name} ${width}`, async () => {
    const bad: string[] = []; let p: Tab | void = undefined;
    try { p = await body(bad); } finally { for (const f of bad) say("ROWS.md", `${name} ${width} | ${f}`); await p?.context().close(); }
    expect(bad.length, bad.join("\n")).toBe(0);
  }, LIMIT);
  const rest = { name: SHORT, dot: false, state: "Active" }, changed = { name: LONG, dot: true, state: "Active" };
  const change = async (p: Tab) => { await nameBox(p).fill(LONG); await choice(p, "Paused").click(); };
  const mine = (id: string) => (m: string, path: string) => m === "PATCH" && path === offerPath(id);
  const same = (saw: unknown, want: unknown, what: string) => q(saw) === q(want) ? [] : [`${what}: ${q(saw)} instead of ${q(want)}`];

  row("T303.1 After 1 the head in one row, no strip, the way back", async bad => {
    const { p } = await open(s, width), measure = async () => headFaults(await read(p), rest);
    await step(bad, "the head", measure);
    await step(bad, "seen whole", async () => { const r = await read(p); return whole(p, r.head); });
    bad.push(...await plant(p, "T303.1 After 1", "lead-offer-partner", measure, "hard(save,{position:'relative',top:'-9px'})", /^not in one row with Save/));
    for (const tab of ["Card", "Test"]) await step(bad, `the head on ${tab}`, async () => { await pressTab(p, tab); return measure(); });
    await step(bad, "‹ leads to the list", async () => { await p.locator("button:visible, a:visible").filter({ hasText: /^\s*‹\s*$/ }).first().click();
      await p.waitForURL(u => u.pathname === "/admin/leadgen/offers"); await p.getByText(SHORT).filter({ visible: true }).first().waitFor(); });
    return p;
  });

  row("T303.1 After 2 the tabs in one row", async bad => {
    const { p } = await open(s, width), measure = async (on = "Partner", extra = "") => tabFaults(await read(p), on, extra);
    await step(bad, "the tabs", () => measure());
    await step(bad, "seen whole", async () => whole(p, (await read(p)).tabs));
    bad.push(...await plant(p, "T303.1 After 2", "lead-offer-partner", () => measure(), "hard(inTabs('Test'),{position:'relative',top:'30px'})", /^the tabs stand on 2 rows/));
    for (const name of [...width === 390 ? FOUR : NINE].reverse()) await step(bad, `${name} pressed`, async () => { const before = (await read(p)).under; await pressTab(p, name);
      const r = await until(p, r => r.under !== before, 2500); return [...tabFaults(r, name), ...r.under === before ? ["what stands under the tabs stays the same"] : []]; });
    if (width === 390) {
      await step(bad, "Used by beside the four", async () => { await openMenu(p); await pressEntry(p, "Used by"); await closed(p); return measure("Used by", "Used by"); });
      await step(bad, "Card opened, Used by goes", async () => { await pressTab(p, "Card"); return measure("Card"); });
      await step(bad, "after a reload", async () => { await openMenu(p); await pressEntry(p, "Reports"); await closed(p); await p.reload(); await saveAt(p).waitFor(); const r = await read(p), on = r.tabs.find(t => t.on)?.text ?? "";
        return tabFaults(r, on, FOUR.includes(on) ? "" : on); });
    }
    return p;
  });

  row("T303.1 After 3 a long name and Paused, not saved", async bad => {
    const { p, id } = await open(s, width), measure = async () => headFaults(await read(p), changed);
    await step(bad, "typed name", async () => { await nameBox(p).fill(LONG); const r = await until(p, r => r.head.some(i => i.text === LONG), 1000); return r.head.some(i => i.text === LONG) ? [] : ["the head doesn't follow the typing"]; });
    await step(bad, "the dot", async () => { await choice(p, "Paused").click(); return heard(await dot(p, true)); });
    await step(bad, "the head", measure);
    if (width === 390) await step(bad, "the long name", async () => { const it = (await read(p)).head.find(i => i.text === LONG); return it?.cut && it.dots ? [] : [`not cut with …: ${q(it ?? "no such name")}`]; });
    await step(bad, "seen whole", async () => { const r = await read(p); return [...await whole(p, r.head), ...r.wide > width + 1 ? [`the page is ${r.wide} px wide`] : []]; });
    // where the state isn't shown yet, there is nothing to plant on: the case is red for that already
    if ((await read(p)).head.some(i => i.text === "Active")) bad.push(...await plant(p, "T303.1 After 3", "lead-offer-changed", measure, "reword(things(common(save,card)).find(e=>words(e)==='Active'&&Math.abs(rect(e).top-rect(save).top)<20),'Paused')", /^the head reads .*"Paused"/));
    if ((await read(p)).head.some(i => i.text === "DOT")) bad.push(...await plant(p, "T303.1 After 3", "lead-offer-changed", measure, "hard(all.find(e=>isDot(e)&&Math.abs(rect(e).top-rect(save).top)<20),{display:'none'})", /^the head reads \["‹","Winter[^"]*","Active"/));
    await step(bad, "nothing stored yet", async () => same(await stored(s, id), { name: SHORT, status: "active" }, "stored"));
    await step(bad, "an emptied name", async () => { await nameBox(p).fill(""); await until(p, r => r.head.some(i => i.text === SHORT), 1000); return headFaults(await read(p), { ...changed, name: SHORT }); });
    await step(bad, "put back by hand", async () => { await nameBox(p).fill(SHORT); await choice(p, "Active").click(); return [...heard(await dot(p, false)), ...headFaults(await read(p), rest)]; });
    return p;
  });

  row("T303.1 After 4 saved and reloaded", async bad => {
    const { p, id } = await open(s, width), saved = { name: LONG, dot: false, state: "Paused" }, measure = async () => headFaults(await read(p), saved);
    await change(p);
    await step(bad, "Save", async () => heard(await pressAndHear(p, saveAt(p), mine(id), line(p, "Saved."))));
    await step(bad, "no dot after Save", async () => heard(await dot(p, false)));
    await step(bad, "the head after Save", measure);
    await step(bad, "stored", async () => same(await stored(s, id), { name: LONG, status: "paused" }, "stored"));
    await step(bad, "one write", async () => same(p.sent.filter(w => mine(id)(w.method, w.path)).map(w => w.status), [200], "writes"));
    await step(bad, "after the reload", async () => { await p.reload(); await saveAt(p).waitFor(); await filled(p); return [...await measure(), ...same(await nameBox(p).inputValue(), LONG, "the box Offer name")]; });
    bad.push(...await plant(p, "T303.1 After 4", "lead-offer-saved", measure, "add([...things(common(save,card))].find(e=>e!==save&&Math.abs((rect(e).top+rect(e).bottom-rect(save).top-rect(save).bottom)/2)<6),'','position:fixed;width:6px;height:6px;border-radius:3px;background:rgb(196, 122, 0);left:'+(rect(save).left-12)+'px;top:'+(rect(save).top+10)+'px')", /^the head reads .*"DOT"/));
    return p;
  });

  row("T303.1 a refused Save: an empty name", async bad => {
    const { p, id } = await open(s, width); let words: string[] = [];
    await step(bad, "the refusal", async () => { await nameBox(p).fill(""); await choice(p, "Paused").click(); await dot(p, true); await saveAt(p).click(); const r = await until(p, r => r.said.length > 0, 6000); words = r.said;
      say("SAID.md", `refused ${width} | ${q(words)}`); return [...words.length ? [] : ["no line says it"], ...words.includes("Saved.") ? ["it says Saved."] : []]; });
    await step(bad, "the head stays", async () => [...heard(await dot(p, true)), ...headFaults(await read(p), { ...rest, dot: true })]);
    await step(bad, "nothing stored", async () => same(await stored(s, id), { name: SHORT, status: "active" }, "stored"));
    await step(bad, "repaired and saved", async () => { await nameBox(p).fill("Pond"); return [...heard(await pressAndHear(p, saveAt(p), mine(id), line(p, "Saved."))), ...heard(await dot(p, false)), ...headFaults(await read(p), { name: "Pond", dot: false, state: "Paused" }), ...words[0] ? heard(await gone(line(p, words[0]))) : []]; });
    return p;
  });

  row("T303.1 a broken request", async bad => {
    const { p, id } = await open(s, width), words = "Could not save: Failed to fetch"; await change(p); const wire = await broken(p, mine(id));
    await step(bad, "after the broken request", async () => { await saveAt(p).click(); const r = await until(p, r => r.said.length > 0, 9000); say("SAID.md", `broken ${width} | ${q(r.said)}`);
      return [...same(wire.cut, 1, "broken writes"), ...same(r.said, [words], "the page says"), ...same(await nameBox(p).inputValue(), LONG, "the box Offer name"), ...heard(await dot(p, true)), ...headFaults(await read(p), changed), ...same(await stored(s, id), { name: SHORT, status: "active" }, "stored")]; });
    await step(bad, "saved again", async () => [...heard(await pressAndHear(p, saveAt(p), mine(id), line(p, "Saved."))), ...heard(await dot(p, false)), ...headFaults(await read(p), { name: LONG, dot: false, state: "Paused" }), ...heard(await gone(line(p, words))), ...same(await stored(s, id), { name: LONG, status: "paused" }, "stored")]);
    return p;
  });

  row("T303.1 a second press on Save while the first runs", async bad => {
    let a!: Awaited<ReturnType<typeof answers>>; const { p, id } = await open(s, width, { before: async (p, id) => { a = await answers(s, p, mine(id)); } });
    await change(p); a.way = "late"; const box = (await saveAt(p).boundingBox())!, press = () => p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await step(bad, "while it runs", async () => { await press(); for (const end = Date.now() + 5000; !a.asked.length && Date.now() < end;) await p.waitForTimeout(40); await press(); await p.waitForTimeout(700);
      const state = await p.evaluate(`[...document.querySelectorAll('body *')].filter(e => e.checkVisibility() && !e.children.length && Math.abs(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2 - ${box.y + box.height / 2}) < 6).map(e => (e.innerText || '').trim())`) as string[];
      return [...same(a.asked.length, 1, "writes"), ...state.includes("Active") ? [] : [`the head doesn't say Active before the answer: ${q(state)}`]]; });
    // which line the page says after it isn't asked, only told; a second write held back by the first would come in the wait
    await step(bad, "after the answer", async () => { a.release(); await p.waitForTimeout(1500); const want = { name: LONG, dot: false, state: "Paused" }, r = await until(p, r => !headFaults(r, want).length, 6000); say("SAID.md", `second press ${width} | ${q(r.said)}`);
      return [...same(a.asked.map(w => w.status), [200], "writes"), ...same(await stored(s, id), { name: LONG, status: "paused" }, "stored"), ...heard(await dot(p, false)), ...r.said.filter(t => /could not/i.test(t)).map(t => `the page says ${t}`), ...headFaults(r, want).map(f => `${f}, while the page says ${q(r.said)}`)]; });
    return p;
  });

  row("T303.1 the widths between", async bad => {
    const { p } = await open(s, width);
    for (const wide of width === 390 ? [360, 600, 760] : [820, 900, 901, 1030]) await step(bad, `${wide} px`, async () => { await p.setViewportSize({ width: wide, height: 900 }); const r = await until(p, r => !tabFaults(r, "Partner").length, 1500); say("SAID.md", `${wide} px | asked ${r.phone ? "four tabs" : "all nine"}, seen ${r.tabs.length}`);
      const found = [...headFaults(r, rest), ...tabFaults(r, "Partner")]; const m = await openMenu(p); found.push(...menuFaults(m, SHORT)); await closeMenu(p); return found; });
    return p;
  });

  row("T303.2 After 1 the menu stands under its button", async bad => {
    const { p } = await open(s, width), before = (await read(p)).opener!, measure = async () => placeFaults(await read(p), before);
    await step(bad, "the menu", async () => { await openMenu(p); return measure(); });
    await step(bad, "the button seen whole", async () => whole(p, [(await read(p)).opener!]));
    bad.push(...await plant(p, "T303.2 After 1", "lead-offer-menu", measure, "hard(area('menu'),{translate:'0 23px'})", /^the menu stands -?\d+ px under/));
    return p;
  });

  row(`T303.2 After ${width === 390 ? "3 the name, five tabs and three actions" : "2 three actions, no way back"}`, async bad => {
    const { p } = await open(s, width, { name: LONG }), measure = async () => menuFaults(await read(p), LONG);
    await step(bad, "the menu", async () => { await openMenu(p); return measure(); });
    await step(bad, "each seen whole", async () => { const r = await read(p); return whole(p, r.menu!, LONG); });
    bad.push(...await plant(p, `T303.2 After ${width === 390 ? 3 : 2}`, "lead-offer-menu", measure, "add(inMenu('Delete…'),'‹ Offers','display:block')", /^the menu reads .*"Delete…","‹ Offers"/));
    return p;
  });

  row("T303.2 After 4 a press closes the menu and opens the tab", async bad => {
    const { p } = await open(s, width);
    for (const name of FIVE) await step(bad, name, async () => {
      await pressTab(p, "Card"); const before = await until(p, r => !tabFaults(r, "Card").length, 1500); if (width === 390) { await openMenu(p); await pressEntry(p, name); } else await pressTab(p, name);
      const shut = await closed(p), r = await until(p, r => r.under !== before.under, 3000); return [...tabFaults(before, "Card").map(f => `Card pressed first: ${f}`), ...shut, ...tabFaults(r, name, name), ...r.under === before.under ? ["what stands under the tabs stays the same"] : []]; });
    await read(p); const last = (await read(p)).tabs.find(t => t.on)?.text ?? "Partner", extra = FOUR.includes(last) ? "" : last;
    bad.push(...await plant(p, "T303.2 After 4", "lead-offer-tab", async () => tabFaults(await read(p), last, extra), `hard(press.find(e=>area('tabs').contains(e)&&e.getAttribute('aria-selected')==='true'),{background:'transparent'})`, /^chosen looks \[\]/));
    return p;
  });

  row("T303.2 closing and the keyboard", async bad => {
    const { p } = await open(s, width), key = async () => { await opener(p).focus(); await p.keyboard.press("Enter"); };
    await step(bad, "Escape", async () => { await openMenu(p); await p.keyboard.press("Escape"); return closed(p); }); await closeMenu(p);
    await step(bad, "a press beside it", async () => { const r = await openMenu(p); await p.mouse.click(width - 40, r.panel!.b + 60); return closed(p); }); await closeMenu(p);
    await step(bad, "a press on the button", async () => { await openMenu(p); await opener(p).click({ timeout: 2500 }); return closed(p); }); await closeMenu(p);
    await step(bad, "opened, walked and closed by the keyboard", async () => { const r = await openMenu(p, key), want = r.menu!.filter(i => i.press).map(i => i.text); let got = new Set<string>();
      for (const k of ["ArrowDown", "Tab"]) { got = new Set(); if (!(await read(p)).panel) await openMenu(p, key); for (let n = 0; n <= want.length; n++) { got.add(await p.evaluate("(document.activeElement?.innerText||'').replace(/\\s+/g,' ').trim()") as string); await p.keyboard.press(k); } if (want.every(t => got.has(t))) break; }
      const missed = want.filter(t => !got.has(t)); if (!(await read(p)).panel) await openMenu(p, key); await p.keyboard.press("Escape"); return [...missed.length ? [`the keys don't reach ${missed.join(", ")}`] : [], ...await closed(p)]; }); await closeMenu(p);
    if (width === 390) await step(bad, "an entry by the keyboard", async () => { await openMenu(p, key); await entry(p, "Request").focus(); await p.keyboard.press("Enter"); return [...await closed(p), ...tabFaults(await read(p), "Request", "Request")]; });
    return p;
  });

  row("T303.2 an archived offer, and what the three actions do", async bad => {
    const one = await open(s, width, { status: "archived" });
    await step(bad, "archived", async () => { const r = await openMenu(one.p); say("SAID.md", `archived ${width} | the menu reads ${q(r.menu!.map(i => i.text))}`); await closeMenu(one.p); return headFaults(await read(one.p), { ...rest, state: "Archived" }); });
    await one.p.context().close();
    const { p, id } = await open(s, width);
    for (const name of ["Duplicate…", "Delete…", "Archive"]) await step(bad, name, async () => { const asked = p.asked.length, sent = p.sent.length, url = p.url(); await openMenu(p); await entry(p, name).click(); await p.waitForTimeout(1200);
      const box = await p.locator("[role=dialog]:visible, dialog:visible").allInnerTexts(); say("SAID.md", `${name} ${width} | window ${q(box.map(t => t.replace(/\s+/g, " ").slice(0, 160)))} | asked ${q(p.asked.slice(asked))} | sent ${q(p.sent.slice(sent).filter(w => w.method !== "GET").map(w => w.method + " " + w.body.slice(0, 80)))} | ${p.url() === url ? "same page" : p.url()} | stored ${q((await stored(s, id)).status)}`);
      const done = box.length || p.asked.length > asked || p.sent.slice(sent).some(w => w.method !== "GET") || p.url() !== url; if (box.length) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); } if (await p.locator("[role=dialog]:visible, dialog:visible").count()) { await p.reload(); await filled(p); }
      return [...done ? [] : ["nothing happens"], ...await closed(p)]; });
    return p;
  });
});
