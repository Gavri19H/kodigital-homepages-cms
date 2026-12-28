// @ts-nocheck
// T229.1 The window: Delete of the routing rule Night, Remove of the connection Pine. Both are THE QUESTION, and nothing but its action does anything.
import { afterEach, describe, expect, it } from "vitest";
import { judge, picture } from "./helpers/cms-design";
import { breakDesign, breakQuestion, funnelTabs, WINDOW } from "./helpers/dyn-t229-breaks";
import { answer, browserWindows, focusBack, noteWindows, openQuestion, question, type Ask } from "./helpers/dyn-t229-question";
import * as board from "./helpers/dyn-t133-page";
import * as data from "./helpers/dyn-t129-page";

const T = { timeout: 200_000 }; let w: any; afterEach(async () => { await w?.close(); w = null; });
interface Place { name: string; screen: string; ask: Ask; start(width: number): Promise<void>; open(): Promise<void>; menu?: () => Promise<void>; back: string[]; stored(): string; there(): Promise<boolean> }
// The row of a rule has no ⋯: pressing the rule itself opens its menu (dyn-t128-page, openMenu).
const NIGHT = `(e => e?.closest(T133.CLICK + ", [tabindex]") || e)(T133.q("*").find(e => T133.own(e) === "Night"))`;
const PLACES: Place[] = [
  { name: "Night", screen: "screens-ask-rule", ask: { title: "Delete “Night”?", action: "Delete" }, back: [NIGHT, "T133.press(/^Delete$/)[0]"],
    async start(width) { w = await board.startWorld(width, { rule: "Night" }); noteWindows(w.page); await board.enter(w); },
    async menu() { await board.js(w.page, `(${NIGHT})?.scrollIntoView({ block: "center", inline: "center" })`); if (!await board.js(w.page, "T133.press(/^Delete$/).length > 0")) await board.hit(w.page, NIGHT, "the rule Night"); },
    async open() { await this.menu!(); await board.press(w.page, /^Delete$/); },
    stored: () => w.store(), there: async () => w.rules().some((r: any) => r.rule_name === "Night") && await board.js(w.page, `!!${NIGHT}`) as boolean },
  { name: "Pine", screen: "connections-remove", ask: { title: "Remove “Pine”?", line: "Its event plan entries go with the next Save.", action: "Remove" }, back: ["T129.pressable(/^remove$/i, T129.box())[0]"],
    async start(width) { w = await data.startWorld(width, { have: ["Pine"] }); noteWindows(w.page); await data.enter(w); },
    async open() { await data.opened(w, "Pine"); await data.press(w.page, "Remove", {}, "T129.box()"); },
    stored: () => w.raw(), there: async () => w.stored().connectors.some((c: any) => c.name === "Pine") && await data.isOpen(w.page) },
];
const MODEL = (o: Ask, red: boolean) => `<!doctype html><style>*{box-sizing:border-box}dialog{font-family:Inter,sans-serif;color:#1A1F36;background:#fff;border:1px solid #E4E8EF;border-radius:9px;padding:16px;width:min(360px,calc(100vw - 32px));max-width:none}dialog::backdrop{background:rgba(26,31,54,.35)}
  h2{font-size:13px;font-weight:700;margin:0;overflow-wrap:anywhere}p{font-size:11.5px;font-weight:400;margin:4px 0 0}div{display:flex;gap:6px;margin-top:12px;justify-content:flex-end}button{font:600 11.5px Inter,sans-serif;padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;background:#fff;color:#1B3A5C}button:focus{outline:2px solid #1B3A5C}
  .a{${red ? "color:#C0392B" : "background:#1B3A5C;color:#fff"}}</style><body><button id=asker>Ask</button><dialog><h2>${o.title}</h2>${o.line ? `<p>${o.line}</p>` : ""}<div><button autofocus onclick="this.closest('dialog').close()">Cancel</button><button class=a onclick="window.n=(window.n||0)+1;this.closest('dialog').close()">${o.action}</button></div></dialog>
  <script>asker.onclick=()=>document.querySelector('dialog').showModal()</script>`;

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T229 the measuring helper ${width}: right on a window built from the order, red on every planted fault`, T, async () => {
    w = await board.startWorld(width); const page = w.page, wrong: string[] = []; noteWindows(page);
    for (const o of [{ title: "Delete “Night”?", action: "Delete" }, { title: "Turn off on Harbour site, which has a really long name of its own here?", line: "Visitors there no longer get it.", action: "Turn off" }]) { await page.setContent(MODEL(o, /^Delete/.test(o.title))); await page.evaluate("void (window.n = 0)"); // setContent keeps the window and its counter
     
      for (const how of ["Cancel", "Escape", "Enter"] as const) { await page.locator("#asker").click(); wrong.push(await question(page, o), await answer(page, how), await focusBack(page, page.locator("#asker"))); if (await page.evaluate("window.n")) wrong.push(how + " counted as the action"); }
      await page.locator("#asker").click(); wrong.push(...await breakQuestion(page, o, "model")); wrong.push(await question(page, o)); wrong.push(await answer(page, "action")); if (await page.evaluate("window.n") !== 1) wrong.push("the action didn't count once"); }
    await page.evaluate("void setTimeout(() => confirm('zebra'), 0)"); if (!/browser's own window.*zebra/.test(await question(page, { title: "x", action: "y" }))) wrong.push("a browser window stayed unnoticed");
    board.clean("the helper", wrong.filter(Boolean));
  });
  for (const p of PLACES) {
    it(`T229.1 row 1 ${width} ${p.name}: asked three times; Escape, Cancel and Enter at once do nothing`, T, async () => {
      await p.start(width); const wrong: string[] = [], before = p.stored(), n = w.writes.length, say = (how: string, t: string) => { if (t) wrong.push(`${how}: ${t}`); };
      for (const how of ["Escape", "Cancel", "Enter"] as const) {
        browserWindows(w.page).length = 0; await p.open();
        if (how === "Enter") { await board.until(w.page, async () => browserWindows(w.page).length || await openQuestion(w.page), Boolean, 4000); if (browserWindows(w.page).length) say(how, "the browser's own window opened: " + JSON.stringify(browserWindows(w.page))); } // at once: nothing is measured before the key
        else say(how, await question(w.page, p.ask));
        say(how, await answer(w.page, how)); say(how, await focusBack(w.page, p.back)); await w.page.waitForTimeout(500);
        if (w.writes.length !== n) say(how, "written: " + JSON.stringify(w.writes.slice(n))); if (p.stored() !== before) say(how, `the store changed: ${p.stored()}`); if (!await p.there()) say(how, p.name + " isn't there any more");
      }
      console.log(`T229.1 ${p.name} ${width} store: ${p.stored() === before ? "as before" : p.stored()}; writes ${JSON.stringify(w.writes.slice(n))}`); board.clean(`T229.1 ${p.name}`, wrong);
    });
    it(`Design ${p.screen} ${width}: the window by every rule that is measured, and its planted faults`, T, async () => {
      await p.start(width); const wrong: string[] = [];
      if (p.menu) { await p.menu(); await picture(w.page, "screens-rule-menu").catch(e => wrong.push("picture of the menu: " + e.message)); }
      else { await data.opened(w, "Pine"); await picture(w.page, "data-amplitude").catch(e => wrong.push("picture of Amplitude: " + e.message)); }
      await p.open(); const first = await question(w.page, p.ask); await picture(w.page, p.screen).catch(e => wrong.push("picture: " + e.message)); if (first) wrong.push("Look: " + first);
      const tabs = await funnelTabs(w.page); if (tabs) wrong.push("Funnel editor: " + tabs);
      if (await openQuestion(w.page)) { wrong.push(...(await judge(w.page, WINDOW)).map(f => `${f.rule}: ${f.says}`)); const over = await w.page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"); if (over > 0) wrong.push(`Phone and computer: the page scrolls sideways by ${over} px`);
        wrong.push(...await breakQuestion(w.page, p.ask, `${p.screen} ${width}`), ...await breakDesign(w.page, `${p.screen} ${width}`)); }
      board.clean(p.screen, wrong);
    });
  }
});
