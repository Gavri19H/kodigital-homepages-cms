import { judgeData } from "./helpers/dyn-look-design-orders";
import { beforeAll, describe, it } from "vitest";
import { isDeepStrictEqual as equal } from "node:util";
import { EDITOR, openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
import type { ElementHandle, Locator, Page } from "playwright";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

// T145: the window "Copy plan" of the Event plan, and one name of the older page.
const widths = [390, 1280] as const;
const rules = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = typeof rules[number];
const LONG = "W".repeat(60);
const longEvent = "V".repeat(60);

function check(ok: unknown, message: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(message + " — " + JSON.stringify(seen));
}
async function once(item: Locator, what: string) {
  const count = await item.count();
  check(count === 1, "Expected one visible " + what, {count, texts: await item.allInnerTexts()});
}
const shown = (area: Page | Locator, css: string) => area.locator(css).filter({visible:true});
const button = (area: Page | Locator, text: string | RegExp) =>
  shown(area, "button, a, [role=button], summary, [role=tab]").filter({
    hasText:typeof text==="string"?new RegExp("^\\s*"+text.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$"):text,
  });
const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

for (const width of widths) describe(width + "px", () => {
  describe("rows", () => {
    const row = (name: string, run: (s: Session) => Promise<void>) =>
      it(name, async () => {
        const s = await fresh(width);
        try { await run(s); } finally { await s.close(); }
      }, 60_000);

    row("T145.1 row 1 — Copy plan opens with Saved funnel, its list, Cancel on, Copy off, no empty table", async ({p}) => {
      await openCopy(p);
      const first = async () => {
        const w = await win(p), bad: string[] = [];
        const own = plain(w);
        if (own.filter(t => is(t, "Copy plan")).length !== 1) bad.push("title Copy plan once");
        if (own.filter(t => is(t, "Saved funnel")).length !== 1) bad.push("Saved funnel once");
        if (w.lists.length !== 1 || !w.lists[0]!.options.some(o => /^Summer\b/.test(o))) bad.push("one list that offers Summer");
        if (one(w, "Cancel")?.off !== false) bad.push("Cancel on");
        if (one(w, "Copy")?.off !== true) bad.push("Copy off");
        if (w.tables.length) bad.push("no table yet");
        check(!bad.length, "The opened window needs: " + bad.join(", "), brief(w));
      };
      await first();
      const w = await win(p);
      await fault(p, "Controls", "Copy on before a funnel is picked", first, [one(w, "Copy")!.n], {}, "disabled");
      await planted(p, "Minimal", "an empty table before a funnel is picked",
        "<table><thead><tr><th>Moment</th></tr></thead><tbody></tbody></table>", first);
    });

    row("T145.1 row 1 — with Summer: Connections, Screens, Events, the line, Cancel and Copy", async ({p}) => {
      await openCopy(p);
      await pickFunnel(p);
      const second = async () => {
        const w = await win(p), bad = summerFaults(w);
        check(!bad.length, "With Summer the window needs: " + bad.join(", "), brief(w));
      };
      await second();
      const w = await win(p);
      await fault(p, "Controls", "Copy on before the matches", second, [one(w, "Copy")!.n], {}, "disabled");
      await fault(p, "Words", "the line Choose the matches. is missing", second,
        [plain(w).find(t => is(t, "Choose the matches."))!.n], {display: "none"});
      await fault(p, "One place", "the screen Address is missing", second, [nameOf(w, "Address")!.n], {display: "none"});
      await fault(p, "Minimal", "the last event is missing", second, w.tables[0]!.rows[2]!.map(c => c.n), {display: "none"});
    });

    row("T145.1 row 1 — nothing new shows outside the window", async ({p}) => {
      const before = await outside(p, false);
      await openCopy(p);
      const same = async () => {
        const w = await win(p);
        const left = [...before], added = (await outside(p, true)).filter(t => {
          const i = left.indexOf(t);
          if (i >= 0) left.splice(i, 1);
          return i < 0;
        });
        check(!added.length, "New outside the window", {added, window: brief(w)});
      };
      await same();
      await pickFunnel(p);
      const w = await win(p);
      check(w.tables.length === 1 && w.lists.length === 4, "Summer's matches and events must stand in the window", brief(w));
      await same();
      await p.evaluate("document.body.insertAdjacentHTML('beforeend','<p data-t145-added>Choose the matches.</p>')");
      try { await redOnFault(p, "One place", "the line stands outside the window too", same); }
      finally { await p.evaluate("document.querySelector('[data-t145-added]').remove()"); }
    });

    row("T145.1 row 2 — matched, 3 events, double click on Copy adds each once, nothing saved", async s => {
      const {p} = s;
      await openCopy(p);
      await pickFunnel(p);
      await matchAll(p);
      const ready = async () => {
        const w = await win(p);
        check(plain(w).filter(t => is(t, "3 events will be added.")).length === 1 && one(w, "Copy")?.off === false,
          "Before the click: 3 events will be added. and Copy on", brief(w));
      };
      await ready();
      const w = await win(p);
      await fault(p, "Words", "another number of events", ready,
        [plain(w).find(t => is(t, "3 events will be added."))!.n], {}, undefined, "6 events will be added.");
      await p.locator(at(one(w, "Copy")!.n)).dblclick();
      await closed(p);
      const twiceEach = async () => {
        const table = await readTable(p), bad = table.rows.filter(r => r.cells.length !== 2 || r.cells.some((c, i) => {
          const want = isMoment(r, "Funnel started") && table.heads[i + 1] === "pine" ? ["Start", "Start"] :
            isMoment(r, "Purchase") && table.heads[i + 1] === "shop" ? ["Blue", "Blue", "Red", "Red"] : [];
          return !equal([...c.events].sort(), want);
        }));
        check(!bad.length && ["Funnel started", "Purchase"].every(m => table.rows.some(r => isMoment(r, m))),
          "Start twice at Funnel started x Pine, Red and Blue twice at Purchase x Shop",
          {bad, heads: table.heads, sending: table.rows.filter(r => r.cells.some(c => c.events.length))});
      };
      await twiceEach();
      const extra = starts(p).first();
      await extra.evaluate((e: any) => { const c = e.cloneNode(true); c.setAttribute("data-t145-added", ""); e.after(c); });
      try { await redOnFault(p, "One place", "a third Start", twiceEach); }
      finally { await p.evaluate("document.querySelector('[data-t145-added]').remove()"); }
      const screens: {name: string; on: boolean}[][] = [];
      for (const i of [0, 1]) {
        await starts(p).nth(i).click();
        await nameBox(p).waitFor();
        screens.push(await screensOf(editor(p)));
        await button(editor(p), "Cancel").click();
        await nameBox(p).waitFor({state: "hidden"});
      }
      const on = screens.map(list => list.filter(x => x.on).map(x => x.name));
      check(equal([...on].sort((a, b) => a.length - b.length), [[], ["Details"]]),
        "Of the two Start only the copied one has a screen, Details", {on, screens});
      const now = await s.read();
      check(equal(now, s.stored), "Nothing is saved before Save: stored is each once", {stored: s.stored, now, writes: s.writes});
    });

    row("T145.2 row 1 — Payment form failed here, Payment form failed to load on the older page", async s => {
      const {p} = s, old = await s.legacy();
      const compare = async () => {
        const now = (await readTable(p)).rows;
        const about = (rows: Moment[]) => rows.filter(r => /payment form failed/i.test(r.name)).map(r => r.name);
        check(equal(about(now), ["Payment form failed"]) && equal(about(old), ["Payment form failed to load"]),
          "The newer page says Payment form failed, the older one Payment form failed to load",
          {newer: about(now), older: about(old), all: now.map(r => r.name)});
      };
      await compare();
      const cell = momentTable(p).getByText("Payment form failed", {exact: true}).filter({visible: true});
      const handle = await cell.first().elementHandle();
      check(handle, "Missing the newer name", await cell.count());
      await handle.evaluate((e: any) => { e.textContent = "Payment form failed to load"; });
      try { await redOnFault(p, "Words", "the older name on the newer page", compare); }
      finally { await handle.evaluate((e: any) => { e.textContent = "Payment form failed"; }); }
    });
  });

  // The screens the page calls "used": one picture each, judged by their own batches.
  it("Pictures of the used screens " + width, async () => {
    const s = await fresh(width), {p} = s;
    try {
      const place = (name: string) => shown(p, '[data-insp-screen="' + name + '"]').click();
      const connection = async (name: string) => {
        await place("scr-connections");
        await shown(p, "[data-l11-edit]").filter({hasText: name}).click();
        await shown(p, "[data-l11-editor]").waitFor();
        await frame(p);
      };
      await p.goto(s.edit, {waitUntil: "load"});
      await shown(p, ".lg-qgroups > [role=tab]").first().waitFor();
      await frame(p);
      await picture(p, "screens-funnel");
      await shown(p, ".lg-qgroups > [role=tab]").filter({hasText: /^\s*Data\s*$/}).click();
      await frame(p);
      await picture(p, "top-data");
      await data(p);
      await place("scr-connections");
      await shown(p, "[data-l11-add]").waitFor();
      await frame(p);
      await picture(p, "data-connections");
      await shown(p, "[data-l11-add]").click();
      await shown(p, "[data-l11-picker]").waitFor();
      await frame(p);
      await picture(p, "connections-add");
      for (const [name, file] of [["Pine", "data-amplitude"], ["Shop", "data-ads"]] as const) {
        await p.reload({waitUntil: "load"});
        await data(p);
        await connection(name);
        await picture(p, file);
      }
      await reload(p);
      await starts(p).first().click();
      await nameBox(p).waitFor();
      await frame(p);
      await picture(p, "data-cell");
    } finally { await s.close(); }
  }, 75_000);

  for (const screen of ["data-grid", "data-copy", "data-copy-list"] as const) describe(screen, () => {
    const findings: Finding[] = [];
    beforeAll(async () => {
      let s: Session | undefined;
      try {
        s = await fresh(width);
        await (screen === "data-grid" ? gridStates : screen === "data-copy" ? openedStates : listStates)(s, findings);
      } catch (error) {
        // A visit that ends early proves no rule at all: every rule of this screen says so.
        for (const rule of rules) findings.push({rule, says: "the visit ended early: " + String(error).slice(0, 900)});
      } finally { await s?.close().catch(e => { findings.push({rule: "Controls", says: String(e)}); }); }
    }, 100_000);
    for (const rule of rules) it("Design " + rule + " " + screen + " " + width, () => {
      const red = findings.filter(f => f.rule === rule);
      check(!red.length, rule + " " + screen, red);
    });
  });
});

// ---------------------------------------------------------------- the window
type Box = {left: number; right: number; top: number; bottom: number; width: number; height: number};
type Text = {n: number; t: string; title: string; box: Box; ink: Box; size: number; weight: string; colour: string; caps: boolean;
  spacing: number; cut: boolean; dots: boolean; inTable: boolean; inButton: boolean};
type Cell = Text & {inner: number; seen: Box; padding: string; line: string; lineWidth: number};
type Win = {root: Box; ground: string; line: string; lineWidth: number; corner: string; view: {w: number; h: number};
  texts: Text[]; lists: {n: number; box: Box; picked: string; options: string[]}[];
  buttons: {n: number; t: string; box: Box; off: boolean; ground: string; opacity: string}[];
  saves: {off: boolean; ground: string; opacity: string}[]; // under the table, on the page behind the window
  tables: {box: Box; heads: Cell[]; rows: Cell[][]; scroller: null | {n: number; box: Box; inner: number; outer: number}}[]};

const is = (t: Text, text: string) => t.t.toLowerCase() === text.toLowerCase() || t.title === text;
const plain = (w: Win) => w.texts.filter(t => !t.inTable && !t.inButton);
const one = (w: Win, text: string) => { const all = w.buttons.filter(b => b.t === text); return all.length === 1 ? all[0] : undefined; };
const nameOf = (w: Win, text: string) => { const all = plain(w).filter(t => is(t, text)); return all.length === 1 ? all[0] : undefined; };
const middle = (b: Box) => (b.top + b.bottom) / 2;
const beside = (w: Win, t: Text) => w.lists.filter(l => l.box.top < middle(t.ink) && l.box.bottom > middle(t.ink));
const at = (n: number) => '[data-t145-n="' + n + '"]';
const brief = (w: Win) => ({texts: plain(w).map(t => t.t), lists: w.lists.map(l => ({picked: l.picked, options: l.options})),
  tables: w.tables.map(t => ({heads: t.heads.map(c => c.t), rows: t.rows.slice(0, 6).map(r => r.map(c => c.t))})),
  buttons: w.buttons.map(b => b.t + (b.off ? " (off)" : ""))});

/** Reads the open window once: everything painted in it, numbered so that a fault can be put into exactly that element. */
async function look(p: Page): Promise<Win | null> {
  return p.evaluate<Win | null>(String.raw`(() => {
    for(const a of document.getAnimations()) if(a instanceof CSSTransition) a.finish(); // as the common measure: never read in the middle of a fade
    const visible = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1 && e.getBoundingClientRect().height>1;
    const all = (r,s) => [...r.querySelectorAll(s)].filter(visible);
    const css = e => getComputedStyle(e), box = e => e.getBoundingClientRect().toJSON();
    const text = e => (e.innerText||'').trim().replace(/\s+/g,' ');
    // Its own words without what a list in it offers: a name and its list may share one label.
    const pieces = e => { const w=document.createTreeWalker(e,4), out=[]; for(let t;t=w.nextNode();) if(!t.parentElement.closest('select,textarea,svg,script,style')) out.push(t); return out; };
    const words = e => pieces(e).map(t=>t.data).join('').trim().replace(/\s+/g,' ');
    // What can be seen of a text ends sideways at each box in the window that cuts it; with "…" that is where the words may stand, without it the box's inner edge.
    // The window itself is left out: a text it cuts is a fault and keeps its whole length.
    const seenOf = (t,r) => { let left=r.left, right=r.right;
      for(let a=t.parentElement;a && a!==root && root.contains(a);a=a.parentElement) { const s=css(a);
        if(s.display==='inline'||s.display==='contents'||!/hidden|clip/.test(s.overflowX)) continue;
        const b=a.getBoundingClientRect(), dots=s.textOverflow==='ellipsis';
        left=Math.max(left,b.left+parseFloat(s.borderLeftWidth)+(dots?parseFloat(s.paddingLeft):0));
        right=Math.min(right,b.right-parseFloat(s.borderRightWidth)-(dots?parseFloat(s.paddingRight):0)); }
      return {left,right,top:r.top,bottom:r.bottom}; };
    const inkOf = e => { const range=document.createRange(), rects=pieces(e).filter(t=>t.data.trim()).flatMap(t=>{ range.selectNodeContents(t);
        return [...range.getClientRects()].map(r=>seenOf(t,r)).filter(r=>r.right>r.left); });
      if(!rects.length) return box(e);
      const left=Math.min(...rects.map(r=>r.left)), right=Math.max(...rects.map(r=>r.right)), top=Math.min(...rects.map(r=>r.top)), bottom=Math.max(...rects.map(r=>r.bottom));
      return {left,right,top,bottom,width:right-left,height:bottom-top}; };
    document.querySelectorAll('[data-t145-n],[data-t145-root],[data-t145-own]').forEach(e=>{
      e.removeAttribute('data-t145-n'); e.removeAttribute('data-t145-root'); e.removeAttribute('data-t145-own'); });
    const about = e => /Copy plan|Saved funnel|Copy/i.test(words(e));
    let root = all(document,'dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[data-l11-copy]').filter(e=>!e.matches('button,a') && about(e))[0];
    if(!root) {
      const label = all(document,'*').find(e=>/^Saved funnel$/i.test(words(e)));
      for(let e=label;e && e!==document.body;e=e.parentElement) if(all(e,'button').some(b=>/^Cancel$/.test(text(b)))) { root=e; break; }
    }
    if(!root) return null;
    // A see-through cover around the window is not the window: take the painted box that holds all the buttons.
    const count = all(root,'button').length;
    const painted = [root,...all(root,'*')].find(e=>css(e).backgroundColor==='rgb(255, 255, 255)' && all(e,'button').length===count &&
      about(e) && !(box(e).width>=innerWidth && box(e).height>=innerHeight));
    root = painted || root;
    root.setAttribute('data-t145-root','');
    let n=0; const mark = e => { if(!e.hasAttribute('data-t145-n')) e.setAttribute('data-t145-n',String(n++)); return Number(e.getAttribute('data-t145-n')); };
    const paint = e => {
      const s=css(e), own=words(e);
      return {n:mark(e),t:own,title:(e.closest('[title]') && root.contains(e.closest('[title]')) ? e.closest('[title]').title : '').trim(),box:box(e),
        ink:inkOf(e),size:parseFloat(s.fontSize),weight:s.fontWeight,colour:s.color,
        caps:s.textTransform==='uppercase'||(own===own.toUpperCase()&&/[A-Z]{3}/.test(own)&&!/^W+$/.test(own)),spacing:parseFloat(s.letterSpacing)||0,
        cut:[e,e.parentElement].some(a=>root.contains(a)&&css(a).overflowX!=='visible'&&a.scrollWidth>a.clientWidth+1),
        dots:[e,e.parentElement].some(a=>css(a).textOverflow==='ellipsis'&&css(a).overflowX!=='visible'&&css(a).whiteSpace.includes('nowrap')),
        inTable:!!e.closest('thead,tbody,tr,[role=row]'),inButton:!!e.closest('button,a,[role=button],[role=combobox]')};
    };
    const texts = all(root,'*').filter(e=>!e.closest('svg,select,option,script,style') &&
      [...e.childNodes].some(c=>c.nodeType===3 && /[\p{L}\p{N}]/u.test(c.data))).map(paint);
    const cell = e => { const inner=[e,...all(e,'*')].find(x=>[...x.childNodes].some(c=>c.nodeType===3&&c.data.trim())) || e, s=css(e), r=css(e.parentElement);
      const a=paint(inner), own=parseFloat(s.borderBottomWidth)>0;
      return {...a,t:words(e),n:mark(e),box:box(e),inner:a.n,seen:inkOf(e),padding:s.padding,line:own?s.borderBottomColor:r.borderBottomColor,
        lineWidth:own?parseFloat(s.borderBottomWidth):parseFloat(r.borderBottomWidth)||0,
        cut:a.cut||css(e).overflowX!=='visible'&&e.scrollWidth>e.clientWidth+1,
        dots:a.dots||css(e).textOverflow==='ellipsis'&&css(e).overflowX!=='visible'}; };
    const tables = all(root,'table,[role=table]').map(t=>{
      const rows=all(t,'tr,[role=row]'), head=rows.filter(r=>r.closest('thead')||r.querySelector('th[scope=col],[role=columnheader]'))[0];
      const cells=r=>all(r,':scope > :is(th,td,[role=cell],[role=rowheader],[role=columnheader])');
      let scroller=null;
      for(let e=t;e && root.contains(e);e=e.parentElement) if(/auto|scroll/.test(css(e).overflowY) && e.scrollHeight>e.clientHeight+1) {
        scroller={n:mark(e),box:box(e),inner:e.scrollHeight,outer:e.clientHeight,root:e===root}; break; }
      return {box:box(t),heads:head?cells(head).map(cell):[],rows:rows.filter(r=>r!==head).map(r=>cells(r).map(cell)),scroller};
    });
    const off = e => e.disabled===true || e.getAttribute('aria-disabled')==='true';
    const s=css(root);
    for(const t of texts) if(/^(W{60}|V{60}|Shop|Address|Start|Red|Blue|Visit \d+)$/.test(t.t)) root.querySelector('[data-t145-n="'+t.n+'"]').setAttribute('data-t145-own','');
    return {root:box(root),ground:s.backgroundColor,line:s.borderTopColor,lineWidth:parseFloat(s.borderTopWidth),corner:s.borderTopLeftRadius,
      view:{w:innerWidth,h:innerHeight},texts,tables,
      lists:all(root,'select,[role=combobox],button[aria-haspopup=listbox]').map(e=>({n:mark(e),box:box(e),
        picked:e.matches('select')?(e.selectedOptions[0]?.text||'').trim():text(e),
        options:e.matches('select')?[...e.options].filter(o=>!o.hidden).map(o=>o.text.trim()):[]})),
      buttons:all(root,'button,[role=button]').filter(e=>e.getAttribute('aria-haspopup')!=='listbox').map(e=>({n:mark(e),t:text(e),box:box(e),off:off(e),ground:css(e).backgroundColor,opacity:css(e).opacity})),
      saves:all(document,'${areaSelector} [data-l11-save]').filter(e=>!root.contains(e)).map(e=>({off:off(e),ground:css(e).backgroundColor,opacity:css(e).opacity}))};
  })()`);
}
async function win(p: Page): Promise<Win> {
  const w = await look(p);
  check(w, "The window Copy plan is not open", (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300));
  return w;
}
/** Waits until the window is as wanted, at most `ms`. What stands there then is judged by the case itself. */
async function until(p: Page, want: (w: Win | null) => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (!want(await look(p)) && Date.now() < end) await pause(100);
  await frame(p);
}
async function openCopy(p: Page) {
  await once(button(plan(p), "Copy plan"), "Copy plan button");
  await button(plan(p), "Copy plan").click();
  await until(p, w => !!w && w.lists.some(l => l.options.some(o => /^Summer\b/.test(o))));
}
async function choose(p: Page, n: number, option: RegExp) {
  const list = p.locator(at(n));
  if (await list.evaluate((e: any) => e.matches("select"))) {
    const index = await list.evaluate((e: any, source) => [...e.options].findIndex((o: any) => new RegExp(source).test(o.text.trim())), option.source);
    check(index >= 0, "The list offers no " + option, await list.locator("option").allTextContents());
    await list.selectOption({index});
  } else {
    await list.click();
    await shown(p, "[role=option]").filter({hasText: option}).first().click();
  }
  await frame(p);
}
async function pickFunnel(p: Page) {
  const w = await win(p), list = w.lists.find(l => l.options.some(o => /^Summer\b/.test(o))) ?? w.lists[0];
  check(list, "No list of saved funnels in the window", brief(w));
  await choose(p, list.n, /^Summer\b/);
  await until(p, x => !!x && x.lists.length >= 4 && x.tables.some(t => t.rows.length > 0));
}
async function matchAll(p: Page) {
  for (const [from, to] of [[LONG, /^Pine\b/], ["Shop", /^Shop\b/], ["Address", /^Details\b/]] as const) {
    const w = await win(p), name = nameOf(w, from), lists = name ? beside(w, name) : [];
    check(name && lists.length === 1, "No single list beside " + from, brief(w));
    await choose(p, lists[0]!.n, to);
  }
  await until(p, w => !!w && one(w, "Copy")?.off === false);
}
async function closed(p: Page) {
  await until(p, w => w === null, 5000);
  const w = await look(p);
  check(!w, "The window must close after Copy", w && brief(w));
}
function summerFaults(w: Win): string[] {
  const bad: string[] = [], own = plain(w);
  const single = (text: string) => {
    const found = own.filter(t => is(t, text));
    if (found.length !== 1) bad.push(text.slice(0, 24) + " once (seen " + found.length + ")");
    return found[0];
  };
  const parts = ["Copy plan", "Saved funnel", "Connections", LONG, "Shop", "Screens", "Address"].map(single);
  const events = w.texts.filter(t => !t.inButton && is(t, "Events"))[0];
  if (!events) bad.push("the name Events over the table");
  const [title, funnel, connections, long, shop, screens, address] = parts;
  const line = single("Choose the matches."), cancel = one(w, "Cancel"), copy = one(w, "Copy"), table = w.tables[0];
  const above = (a: {box: Box} | undefined, b: {box: Box} | undefined, what: string) => { if (a && b && a.box.top >= b.box.top) bad.push(what); };
  above(title, funnel, "title above Saved funnel"); above(funnel, connections, "Saved funnel above Connections");
  above(connections, long, "LONG under Connections"); above(connections, shop, "Shop under Connections");
  above(long, screens, "LONG above Screens"); above(shop, screens, "Shop above Screens");
  above(screens, address, "Address under Screens"); above(address, events, "Address above Events");
  for (const name of [long, shop, address]) if (name) {
    const lists = beside(w, name);
    if (lists.length !== 1) bad.push("one list beside " + name.t.slice(0, 10) + " (seen " + lists.length + ")");
    else if (/^(Pine|Shop|Welcome|Details)\b/.test(lists[0]!.picked)) bad.push("nothing picked yet for " + name.t.slice(0, 10));
  }
  if (own.some(t => is(t, "Hello"))) bad.push("no Hello, no event needs it");
  if (w.tables.length !== 1 || !table) bad.push("one table");
  else {
    const value = (c: Cell) => c.title === LONG ? LONG : c.t;
    if (!equal(table.heads.map(c => c.t.toLowerCase()), ["moment", "connection", "event", "screens"])) bad.push("heads Moment, Connection, Event, Screens");
    if (!equal(table.rows.map(r => r.map(value)), [["Funnel started", LONG, "Start", "Address"], ["Purchase", "Shop", "Red", "Any"], ["Purchase", "Shop", "Blue", "Any"]]))
      bad.push("the three events");
    if (events && middle(events.box) > (table.heads[0]?.box.top ?? 0) + 1) bad.push("Events above its table");
    if (line && line.box.top < table.box.bottom - 1) bad.push("the line under the table");
  }
  if (!cancel || cancel.off) bad.push("Cancel on");
  if (!copy || !copy.off) bad.push("Copy off");
  if (cancel && copy && (Math.abs(middle(cancel.box) - middle(copy.box)) > 2 || cancel.box.right > copy.box.left || w.root.right - copy.box.right > 24))
    bad.push("Cancel, Copy in one row at the right");
  return bad;
}
/** Every painted word and control outside the window. */
async function outside(p: Page, open: boolean): Promise<string[]> {
  if (open) await win(p);
  return p.evaluate<string[]>(String.raw`(() => {
    const root=${open ? "document.querySelector('[data-t145-root]')" : "null"};
    return [...document.body.querySelectorAll('*')].filter(e=>!(root && (root.contains(e)||e.contains(root))) && !e.closest('svg,option,script,style') &&
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1).flatMap(e=>{
        const t=[...e.childNodes].filter(c=>c.nodeType===3).map(c=>c.data).join(' ').trim().replace(/\s+/g,' ');
        return e.matches('input,select,textarea,table') ? [e.tagName+' '+(e.name||'')] : t ? [t] : [];
      });
  })()`);
}
const starts = (p: Page) => shown(grid(p), "button,a,[role=button]").filter({hasText: /^\s*Start\s*(when)?\s*$/i});
/** The switches under "Only when", each by its own name: the hidden list that holds all the names at once is not read. */
async function screensOf(cell: Locator) {
  const names = ["Welcome", "Details"], own = (name: string) => new RegExp("^\\s*" + name + "\\s*$");
  const named = (name: string) => shown(cell, "label,[role=switch]").filter({hasText: own(name)});
  if (!await named("Details").count()) {
    await onlyWhen(cell).click();
    await named("Details").first().waitFor();
  }
  const list: {name: string; on: boolean}[] = [];
  for (const name of names) {
    const box = cell.locator("label").filter({hasText: own(name)}).locator("input[type=checkbox]").or(cell.getByRole("switch", {name, exact: true}));
    check(await box.count() === 1, "Only when must list the screens Welcome and Details, each once", {name, count: await box.count()});
    list.push({name, on: await box.evaluate((e: any) => e.checked === true || e.getAttribute("aria-checked") === "true")});
  }
  return list;
}

// ---------------------------------------------------------------- faults
async function redOnFault(p: Page, rule: Rule, what: string, measure: () => Promise<unknown>) {
  try { await measure(); }
  catch (error) {
    if (!(error instanceof Error) || !error.message.includes(" — ")) throw error;
    noteBreak(rule, "T145 " + p.viewportSize()!.width + " " + what, error.message.slice(0, 600));
    return;
  }
  throw new Error(rule + " missed planted fault — " + JSON.stringify(what));
}
/** Puts styles on the numbered elements (or takes one attribute, or changes the words), gives back what undoes it. */
async function put(p: Page, numbers: number[], styles: Record<string, string>, attribute?: string, text?: string) {
  const undo: (() => Promise<unknown>)[] = [];
  for (const n of numbers) {
    const h = await p.locator(at(n)).elementHandle() as ElementHandle | null;
    check(h, "Missing fault target", n);
    const key = attribute ?? "style", old = await h.getAttribute(key), words = text === undefined ? null : await h.textContent();
    if (attribute) await h.evaluate((e: any, k) => { e.removeAttribute(k); if (k === "disabled") e.removeAttribute("aria-disabled"); }, key);
    else await h.evaluate((e: any, v) => {
      e.style.setProperty("transition", "none", "important");
      for (const [k, x] of Object.entries(v)) e.style.setProperty(k, x, "important");
    }, styles);
    if (text !== undefined) await h.evaluate((e: any, t) => { e.textContent = t; }, text);
    undo.push(async () => {
      await h.evaluate((e: any, {key, old, words}) => {
        if (words !== null) e.textContent = words;
        if (old === null) e.removeAttribute(key); else e.setAttribute(key, old);
      }, {key, old, words});
      await h.dispose();
    });
  }
  await frame(p);
  // Backwards: an element named twice gets its own look back, not the fault's.
  return async () => { for (const u of undo.reverse()) await u(); await frame(p); };
}
async function fault(p: Page, rule: Rule, what: string, measure: () => Promise<unknown>, numbers: number[],
  styles: Record<string, string>, attribute?: string, text?: string) {
  const undo = await put(p, numbers, styles, attribute, text);
  try { await redOnFault(p, rule, what, measure); } finally { await undo(); }
}
async function planted(p: Page, rule: Rule, what: string, html: string, measure: () => Promise<unknown>) {
  await p.evaluate("document.querySelector('[data-t145-root]').insertAdjacentHTML('beforeend'," + JSON.stringify("<div data-t145-added>" + html + "</div>") + ")");
  try { await redOnFault(p, rule, what, measure); }
  finally { await p.evaluate("document.querySelector('[data-t145-added]').remove()"); }
}

// ---------------------------------------------------------------- design
/** What this batch's page and DESIGN.md say about the window. Each finding begins with a key, its fault is in windowFaults. */
function windowDesign(w: Win, screen: "data-copy" | "data-copy-list", suffix: string): Finding[] {
  const out: Finding[] = [], own = plain(w);
  const say = (rule: Rule, key: string, seen: unknown) => { out.push({rule, says: key + ": " + JSON.stringify(seen)}); };
  const near = (a: number, b: number, by = 1) => Math.abs(a - b) <= by;
  const inside = (b: Box, r: Box) => b.left >= r.left - 1 && b.right <= r.right + 1 && b.top >= r.top - 1 && b.bottom <= r.bottom + 1;
  const title = nameOf(w, "Copy plan"), funnel = nameOf(w, "Saved funnel"), cancel = one(w, "Cancel"), copy = one(w, "Copy");
  const view = {left: 0, top: 0, right: w.view.w, bottom: w.view.h, width: w.view.w, height: w.view.h};
  if (w.ground !== "rgb(255, 255, 255)" || w.line !== "rgb(214, 221, 232)" || !near(w.lineWidth, 1, .3) || w.corner !== "9px")
    say("Look", "window white, line #D6DDE8, corner 9", [w.ground, w.line, w.lineWidth, w.corner]);
  if (title && !near(title.ink.left - w.root.left, 16.5, 1.5) || copy && (!near(w.root.right - copy.box.right, 16.5, 1.5) || !near(w.root.bottom - copy.box.bottom, 16.5, 1.5)))
    say("Look", "window inside 16", {root: w.root, title: title?.ink, copy: copy?.box});
  if (title && (title.size !== 13 || title.weight !== "700")) say("Look", "title 13 bold", [title.size, title.weight]);
  if (!title || !funnel || !cancel || !copy || !w.lists.length) say("Minimal", "title, Saved funnel, its list, Cancel and Copy", brief(w));
  if (!inside(w.root, view)) say("Phone and computer", "window inside the screen", [w.root, w.view]);
  for (const b of [title?.ink, cancel?.box, copy?.box]) if (b && (!inside(b, w.root) || !inside(b, view))) { say("Minimal", "title and buttons in sight", [b, w.root]); break; }
  if (cancel && copy && (!near(middle(cancel.box), middle(copy.box), 2) || !near(cancel.box.height, copy.box.height) || cancel.box.right > copy.box.left))
    say("Phone and computer", "Cancel and Copy in one row", [cancel.box, copy.box]);
  if (own.filter(t => is(t, "Copy plan")).length > 1 || own.filter(t => is(t, "Saved funnel")).length > 1) say("One place", "a name stands twice", own.map(t => t.t));
  const blank = w.lists.filter(l => !l.picked);
  if (blank.length) say("Controls", "a list opens blank", w.lists.map(l => l.picked));
  if (cancel && cancel.ground !== "rgb(255, 255, 255)" || copy && !copy.off && copy.ground !== "rgb(27, 58, 92)")
    say("Controls", "Copy navy, Cancel white", [copy?.ground, cancel?.ground]);
  // No number of its own: the Save under the table that is off on the same page says how off looks.
  const save = w.saves.find(b => b.off);
  if (copy && (copy.off ? !save || copy.opacity !== save.opacity || copy.ground !== save.ground : copy.opacity !== "1"))
    say("Controls", "a Copy that is off looks off", {copy: [copy.off ? "off" : "on", copy.opacity, copy.ground], saves: w.saves});
  if (screen === "data-copy") return out;

  const groups = ["Connections", "Screens"].map(g => nameOf(w, g)).concat(w.texts.find(t => !t.inButton && is(t, "Events")));
  if (groups.some(g => !g)) say("Words", "group names Connections, Screens, Events", brief(w));
  for (const g of groups) if (g && (!g.caps || g.size !== 9.5 || g.weight !== "700")) { say("Look", "group name in small capitals 9.5 / 700", [g.t, g.caps, g.size, g.weight]); break; }
  const names = [LONG, "Shop", "Address"].map(n => ({n, text: nameOf(w, n)}));
  if (names.some(x => !x.text)) say("One place", "each name once", brief(w));
  const rows = names.flatMap(({n, text}) => {
    if (!text) return [];
    if (text.size !== 11.5) say("Look", "name 11.5 px", [n.slice(0, 10), text.size]);
    const lists = w.lists.filter(l => l.box.top < text.box.bottom && l.box.bottom > text.box.top);
    const list = lists[0];
    if (lists.length !== 1 || !list || !near(middle(list.box), middle(text.ink), 3) || text.box.right > list.box.left + 1 && text.ink.right > list.box.left + 1)
      say("Phone and computer", "name left, list right in one row", [n.slice(0, 10), text.box, lists.map(l => l.box)]);
    // DESIGN.md: two painted neighbours never touch (under 3 px).
    if (list && list.box.left - text.ink.right < 3) say("Phone and computer", "a name and its list never touch", [n.slice(0, 10), list.box.left - text.ink.right]);
    return list ? [{n, top: Math.min(list.box.top, text.box.top), bottom: Math.max(list.box.bottom, text.box.bottom)}] : [];
  });
  const pair = rows.filter(r => r.n !== "Address").sort((a, b) => a.top - b.top);
  if (pair.length === 2 && !near(pair[1]!.top - pair[0]!.bottom, 6)) say("Look", "6 px between rows", pair);
  const long = names[0]!.text;
  if (long && (long.ink.height > 11.5 * 2 || long.title !== LONG || long.cut && !long.dots || !long.cut && !inside(long.ink, w.root)))
    say("Phone and computer", "LONG in one line with …, whole in its title", [long.ink, long.title.length, long.cut, long.dots]);
  const line = own.find(t => /^(Choose the matches\.|\d+ events will be added\.)$/.test(t.t));
  if (!line) say("Words", "the line left of the buttons", own.map(t => t.t));
  else {
    if (line.size !== 10.5 || line.colour !== "rgb(138, 147, 163)") say("Look", "line 10.5 faint", [line.size, line.colour]);
    if (cancel && (!near(middle(line.ink), middle(cancel.box), 4) || line.ink.right > cancel.box.left)) say("Phone and computer", "line left of the buttons in their row", [line.ink, cancel.box]);
  }
  const table = w.tables[0];
  if (w.tables.length !== 1 || !table || !table.rows.length) { say("Minimal", "one table of events", brief(w)); return out; }
  for (const h of table.heads) if (h.size !== 9.5 || h.weight !== "700" || !h.caps || !near(h.spacing, .665, .05) || h.colour !== "rgb(138, 147, 163)" || h.padding !== "5px 6px" || !h.lineWidth) {
    say("Look", "table head", [h.t, h.size, h.weight, h.caps, h.spacing, h.colour, h.padding, h.lineWidth]); break; }
  for (const [i, r] of table.rows.entries()) { const c = r.find((c, j) => c.size !== 11.5 || !(j ? ["400"] : ["400", "600"]).includes(c.weight) || c.colour !== "rgb(26, 31, 54)" || c.padding !== "6px" ||
    i < table.rows.length - 1 && (c.line !== "rgb(238, 241, 246)" || !c.lineWidth));
    if (c) { say("Look", "table cell", [c.t.slice(0, 20), c.size, c.weight, c.colour, c.padding, c.line, c.lineWidth]); break; } }
  const cut = table.rows.flat().find(c => c.ink.height > 11.5 * 2 || c.cut && (!c.dots || c.title !== c.t));
  if (cut) say("Phone and computer", "a cell too long ends in …", [cut.t.slice(0, 20), cut.ink.height, cut.cut, cut.dots, cut.title.length]);
  // As the common measure asks: at least 8 px between two columns, here between the words that can be seen.
  for (const r of [table.heads, ...table.rows]) { const i = r.findIndex((c, i) => i && c.seen.left - r[i - 1]!.seen.right < 7.5);
    if (i > 0) { say("Phone and computer", "words of two columns 8 px apart", [r[i - 1]!.t.slice(0, 20), r[i]!.t.slice(0, 20), r[i]!.seen.left - r[i - 1]!.seen.right]); break; } }
  if (suffix === "-long" && (!table.scroller || (table.scroller as any).root || !inside(table.scroller.box, w.root) ||
    line && table.scroller.box.bottom > line.ink.top + 1 || title && table.scroller.box.top < title.ink.bottom - 1))
    say("Phone and computer", "the table scrolls by itself", [table.box, table.scroller, w.root]);
  return out;
}
type Fault = {rule: Rule; key: string; what: string; on: number[]; styles: Record<string, string>; attribute?: string; text?: string};
function windowFaults(w: Win, screen: "data-copy" | "data-copy-list", suffix: string): Fault[] {
  const out: Fault[] = [], n = (x: {n: number} | undefined) => x ? [x.n] : [];
  const add = (rule: Rule, key: string, what: string, on: number[], styles: Record<string, string>, attribute?: string, text?: string) => {
    if (on.length) out.push({rule, key, what, on, styles, attribute, text}); };
  const title = nameOf(w, "Copy plan"), cancel = one(w, "Cancel"), copy = one(w, "Copy"), funnel = nameOf(w, "Saved funnel");
  if (!suffix) {
    add("Look", "window white, line #D6DDE8, corner 9", "a grey ground", [-1], {"background-color": "#F7F9FC"});
    add("Look", "window white, line #D6DDE8, corner 9", "another line", [-1], {"border-color": "#1B3A5C"});
    add("Look", "window white, line #D6DDE8, corner 9", "round corners", [-1], {"border-radius": "20px"});
    add("Look", "window inside 16", "the title moved right", n(title), {position: "relative", left: "10px"});
    add("Look", "title 13 bold", "a large title", n(title), {"font-size": "18px"});
    add("Minimal", "title, Saved funnel", "no Saved funnel", n(funnel), {display: "none"});
    add("Minimal", "title and buttons in sight", "the buttons under the window", [...n(cancel), ...n(copy)], {position: "relative", top: "900px"});
    add("Phone and computer", "window inside the screen", "the window left of the screen", [-1], {transform: "translateX(-1300px)"});
    add("Phone and computer", "Cancel and Copy in one row", "Copy lower than Cancel", n(copy), {position: "relative", top: "9px"});
    add("Controls", "Copy navy, Cancel white", "a navy Cancel", n(cancel), {"background-color": "#1B3A5C"});
    if (copy?.off) add("Controls", "a Copy that is off looks off", "an off Copy hardly paler than one that is on", n(copy), {opacity: ".82"});
    if (funnel) add("One place", "a name stands twice", "Saved funnel twice", n(title), {}, undefined, "Saved funnel");
  }
  if (screen === "data-copy") return out;
  const long = nameOf(w, LONG), shop = nameOf(w, "Shop"), lists = shop ? beside(w, shop) : [];
  const line = plain(w).find(t => /^(Choose the matches\.|\d+ events will be added\.)$/.test(t.t)), table = w.tables[0];
  if (suffix === "-long") {
    const s = table?.scroller;
    add("Phone and computer", "the table scrolls by itself", "the table without its own scrolling", n(s ?? undefined), {overflow: "visible", "max-height": "none"});
    return out;
  }
  if (suffix) { add("Controls", "Copy navy, Cancel white", "a white Copy", n(copy), {"background-color": "#FFFFFF"}); return out; }
  add("Look", "group name in small capitals", "a group name in body text", n(nameOf(w, "Connections")), {"font-size": "12px", "text-transform": "none"});
  add("Words", "group names Connections, Screens, Events", "a group without a name", n(nameOf(w, "Screens")), {display: "none"});
  add("One place", "each name once", "the screen Address without a name", n(nameOf(w, "Address")), {display: "none"});
  add("Look", "name 11.5 px", "a large name", n(shop), {"font-size": "15px"});
  add("Phone and computer", "name left, list right in one row", "the list under its name", n(lists[0]), {position: "relative", top: "14px"});
  const longList = long && beside(w, long)[0];
  if (long && longList) add("Phone and computer", "a name and its list never touch", "a list pushed against its name", [longList.n], {position: "relative", left: long.ink.right + 1 - longList.box.left + "px"});
  // Both rows of Connections stand close: move the lower one, name and list together.
  const lower = [long, shop].filter(x => !!x).sort((a, b) => b!.box.top - a!.box.top)[0];
  if (lower) add("Look", "6 px between rows", "a wide gap between the rows", [lower.n, ...beside(w, lower).map(l => l.n)], {position: "relative", top: "7px"});
  add("Phone and computer", "LONG in one line", "LONG in several lines", n(long), {"white-space": "normal", "overflow-wrap": "anywhere", width: "90px", display: "block"});
  add("Words", "the line left of the buttons", "no line", n(line), {display: "none"});
  add("Look", "line 10.5 faint", "a dark line", n(line), {color: "#1A1F36"});
  add("Phone and computer", "line left of the buttons", "the line above the buttons", n(line), {position: "relative", top: "-22px"});
  if (table?.rows.length) {
    const inner = (c: Cell | undefined) => c ? [c.inner] : [];
    add("Look", "table head", "a large head", inner(table.heads[0]), {"font-size": "12px"});
    add("Look", "table cell", "a grey cell", inner(table.rows[0]![2]), {color: "#8A93A3"});
    const connection = table.rows[0]!.find(c => c.title === LONG || c.t === LONG);
    if (connection) add("Phone and computer", "a cell too long ends in …", "a long cell without …", [connection.n, ...inner(connection)], {"text-overflow": "clip"});
    if (connection) add("Phone and computer", "words of two columns 8 px apart", "a long cell that reaches the next column", n(table.rows[0]![table.rows[0]!.indexOf(connection) + 1]), {position: "relative", left: "-20px"});
    add("Minimal", "one table of events", "no events", table.rows.flat().map(c => c.n), {display: "none"});
  }
  return out;
}
const windowRegion: Region = {root: "[data-t145-root]", content: "[data-t145-own]", tables: true};
/** One look at a state: the picture first, then every rule, then each fault with the same measurement. */
async function see(p: Page, screen: "data-copy" | "data-copy-list", suffix: string, file: string, out: Finding[]) {
  try { await picture(p, file); } catch (error) { out.push({rule: "Look", says: file + " " + String(error)}); }
  if (!await look(p)) { for (const rule of rules) out.push({rule, says: file + ": the window Copy plan is not open"}); return; }
  await markBar(p);
  const measure = async () => {
    const w = await win(p), heads = w.tables[0]?.heads.map(h => h.t.toLowerCase()) ?? [];
    // Only between the columns of Events: the common measure takes a text cut with "…" at its whole length. windowDesign measures
    // that gap by what can be seen. A gap before anything else stays the common measure's.
    const found = (await judge(p, windowRegion)).filter(f => { const before = /^gap before (.*) is \S+px, need /s.exec(f.says)?.[1];
      return !(f.rule === "Phone and computer" && before !== undefined && heads.includes(before.trim().replace(/\s+/g, " ").toLowerCase())); });
    // The open window lies over the page by its nature: a tab that only the window covers is no fault. Anything else over it is.
    const behind = await p.evaluate<string[]>(String.raw`(() => { const root=document.querySelector('[data-t145-root]');
      return [...document.querySelectorAll('${tabs.tabsAt}')].filter(e=>{ const b=e.getBoundingClientRect(), top=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
        return top && !top.contains(e) && !e.contains(top) && (top.contains(root)||root.contains(top)); }).map(e=>e.innerText.trim()); })()`);
    found.push(...(await judge(p, {root: ".lg-qtabs", ...tabs})).filter(f => !(f.says.startsWith("covered by ") && behind.some(t => f.says.endsWith(": " + t)))), ...twice(await labels(p, windowRegion.root)));
    return found.concat(windowDesign(w, screen, suffix));
  };
  const base = await measure();
  out.push(...base.map(f => ({...f, says: file + " " + f.says})));
  for (const rule of rules) if (!await plant(p, windowRegion, rule, file + " " + p.viewportSize()!.width, measure, base,
    async () => (await p.locator(at((one(await win(p), "Cancel") ?? (await win(p)).buttons[0]!).n)).elementHandle())))
    out.push({rule, says: file + " missed its planted fault"});
  const w = await win(p);
  for (const f of windowFaults(w, screen, suffix)) {
    if (base.some(b => b.rule === f.rule && b.says.startsWith(f.key))) continue; // red already: nothing to prove here
    await win(p); // numbers the elements again, in the same order
    let undo: () => Promise<unknown>;
    if (f.on[0] === -1) {
      await p.evaluate("document.querySelector('[data-t145-root]').setAttribute('data-t145-n','99999')");
      undo = await put(p, [99999], f.styles);
    } else undo = await put(p, f.on, f.styles, f.attribute, f.text);
    try {
      const red = (await measure()).find(b => b.rule === f.rule && b.says.startsWith(f.key));
      if (red) noteBreak(f.rule, file + " " + p.viewportSize()!.width + " " + f.what, red.says.slice(0, 500));
      else out.push({rule: f.rule, says: file + " missed the planted fault: " + f.what});
    } finally { await undo(); }
  }
}
const tabs = {tabs: ["Screens", "Look", "Logic", "Data", "Launch"], tabsAt: ".lg-qgroups > [role=tab]"} as const;
async function markBar(p: Page) {
  await shown(p, ".lg-editor-head").evaluate((e: any) => e.setAttribute("data-t145-bar", ""));
}
/** One general fault per rule, seen by the same measurement. */
async function plant(p: Page, region: Region, rule: Rule, key: string, measure: () => Promise<Finding[]>, base: Finding[],
  common: () => Promise<ElementHandle | null>): Promise<boolean> {
  const add = (html: string) => "document.querySelector(" + JSON.stringify(region.root) + ").insertAdjacentHTML('afterbegin'," + JSON.stringify("<div data-t145-fault>" + html + "</div>") + ")";
  const undo = "document.querySelector('[data-t145-fault]').remove()";
  if (rule === "Words") return breakIt(p, region, rule, key + " long label", add("<label>A label with five words</label>"), undo);
  if (rule === "Controls") return breakIt(p, region, rule, key + " range slider", add("<input type=range>"), undo);
  if (rule === "Look") return breakIt(p, region, rule, key + " wrong ink", add("<div style='color:#ff00ff!important'>Ink</div>"), undo);
  if (rule === "Phone and computer") return breakIt(p, region, rule, key + " page wider than window",
    "document.body.insertAdjacentHTML('beforeend', '<div data-t145-fault style=\"position:absolute!important;left:0!important;top:0!important;width:300vw!important;height:4px!important\">Wide</div>')", undo);
  const what = rule === "One place" ? "duplicate setting" : rule === "Funnel editor" ? "sixth tab" : "hide a common setting";
  const target = rule === "Minimal" ? await common() : null, style = await target?.getAttribute("style") ?? null;
  if (rule === "One place") await p.evaluate(add("<label>Event source</label><label>Event source</label>"));
  else if (rule === "Funnel editor") await p.evaluate("document.querySelector(" + JSON.stringify(tabs.tabsAt) + ").insertAdjacentHTML('afterend','<div role=tab data-t145-fault>Extra</div>')");
  else await target?.evaluate((e: any) => e.style.setProperty("display", "none", "important"));
  try {
    await frame(p);
    const red = (await measure()).find(f => f.rule === rule && !base.some(b => b.rule === rule && b.says === f.says));
    if (red) noteBreak(rule, key + " " + what, red.says.slice(0, 500));
    return !!red;
  } finally {
    if (target) {
      await target.evaluate((e: any, old) => { if (old === null) e.removeAttribute("style"); else e.setAttribute("style", old); }, style);
      await target.dispose();
    } else if (rule !== "Minimal") await p.evaluate(undo);
    await frame(p);
  }
}

async function openedStates({p}: Session, out: Finding[]) {
  await openCopy(p);
  await see(p, "data-copy", "", "data-copy", out);
}
async function listStates(s: Session, out: Finding[]) {
  const {p} = s;
  await openCopy(p);
  await pickFunnel(p);
  await see(p, "data-copy-list", "", "data-copy-list", out);
  try {
    await matchAll(p);
    await see(p, "data-copy-list", "-matched", "state-copy-matched", out);
  } catch (error) { out.push({rule: "Controls", says: "state-copy-matched not reached: " + String(error).slice(0, 700)}); }
  await manyEvents(s);
  await reload(p);
  await openCopy(p);
  await pickFunnel(p);
  await see(p, "data-copy-list", "-long", "state-copy-long", out);
  // The table goes to its end by itself; title and buttons stay where they are.
  const before = await win(p), scroller = before.tables[0]?.scroller;
  if (!scroller) return; // said above
  await p.locator(at(scroller.n)).evaluate((e: any) => { e.scrollTop = e.scrollHeight; });
  await frame(p);
  const after = await win(p), last = after.tables[0]!.rows.at(-1)![0]!.box;
  const places = (w: Win) => [nameOf(w, "Copy plan")?.ink.top, one(w, "Cancel")?.box.top, one(w, "Copy")?.box.top];
  if (!equal(places(before), places(after)) || last.bottom > scroller.box.bottom + 2 || last.top < scroller.box.top - 1)
    out.push({rule: "Phone and computer", says: "state-copy-long scrolled to its end: " + JSON.stringify([places(before), places(after), last, scroller.box])});
}
async function gridStates(s: Session, out: Finding[]) {
  const {p} = s;
  const judged = async (file: string, suffix: string) => {
    try { await picture(p, file); } catch (error) { out.push({rule: "Look", says: file + " " + String(error)}); }
    // The picture shows the row further down; what must be in sight on opening is measured from the top.
    await momentTable(p).evaluate((e: any) => { for (let a = e; a; a = a.parentElement) a.scrollTop = 0; });
    await p.evaluate("scrollTo(0,0)");
    await frame(p);
    await plan(p).evaluate((e: any) => {
      e.setAttribute("data-t145-region", "");
      for (const x of e.querySelectorAll("th,button,strong,span")) if (x.checkVisibility() && /^(?:Pine|Shop|Start|Red|Blue)$/.test(x.textContent.trim())) x.setAttribute("data-t145-own", "");
    });
    await markBar(p);
    const region: Region = {root: "[data-t145-region]", ...tabs, tables: true, content: "[data-t145-own]", ownList: "[name=screens]"};
    const measure = async () => (await gridDesign(p, region, suffix)).concat(await copyAbove(p));
    const base = await measure();
    out.push(...base.map(f => ({...f, says: file + " " + f.says})));
    for (const rule of rules) if (!await plant(p, region, rule, file + " " + p.viewportSize()!.width, measure, base,
      () => button(plan(p), "Copy plan").elementHandle())) out.push({rule, says: file + " missed its planted fault"});
  };
  // The row whose name this batch changes stands in the picture.
  const name = momentTable(p).getByText(/^\s*Payment form failed/i).filter({visible: true}).first();
  await name.scrollIntoViewIfNeeded();
  await frame(p);
  await judged("data-grid", "");
  try {
    await openCopy(p);
    await pickFunnel(p);
    await matchAll(p);
    await p.locator(at(one(await win(p), "Copy")!.n)).click();
    await closed(p);
    await judged("state-copy-done", "-done");
  } catch (error) { out.push({rule: "Controls", says: "state-copy-done not reached: " + String(error).slice(0, 700)}); }
}
async function copyAbove(p: Page): Promise<Finding[]> {
  const copy = await button(plan(p), "Copy plan").first().boundingBox({timeout: 1000}).catch(() => null), table = await momentTable(p).boundingBox(), area = await plan(p).boundingBox();
  return copy && table && area && copy.y + copy.height <= table.y + 1 && copy.x + copy.width >= area.x + area.width - 40 ? [] :
    [{rule: "Minimal", says: "Copy plan at the right above the table: " + JSON.stringify([copy, table, area])}];
}

// ---------------------------------------------------------------- the made-up funnels
/** Only for its look: many events and one long name, put into the test's own database. */
async function manyEvents(s: Session) {
  const got = await s.readSummer(), plan = structuredClone(got) as any[];
  const cells = plan.flatMap(r => r.cells), red = cells.find(c => c.event === "Red");
  plan.find(r => r.cells.includes(red)).cells.push(...Array.from({length: 40}, (_, i) => ({...structuredClone(red), key: crypto.randomUUID(), event: i ? "Visit " + i : longEvent})));
  s.stage.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=json_set(json,'$.plan',json(?)) WHERE area='connectors' AND quote_id=?")
    .run(JSON.stringify(plan), s.stage.rowId("leadgen_quotes", s.summer));
  const now = await s.readSummer();
  check(now.flatMap(r => r.cells).length === 43, "Set-up: Summer needs 43 events", now.length);
}
type Session = {
  stage: Stage; p: Tab; edit: string; summer: string; stored: Plan; read(): Promise<Plan>; readSummer(): Promise<Plan>; readonly writes: string[];
  legacy(): Promise<Moment[]>; close(): Promise<void>;
};
async function fresh(width: number): Promise<Session> {
  const stage = await openStage({runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true});
  const open = () => stage.open(width, width === 390 ? 844 : 900);
  try {
    const section = (name: string) => stage.section(name, [
      {type: "QuestionHeadline", question_id: "title", props: {text: name}},
      {type: "TextBlock", question_id: "line", props: {role: "body", text: name + " text"}},
      {type: "ContinueButton", question_id: "go", props: {label: "Continue"}},
    ], {vertical: "life"});
    const make = async (name: string, first: string, own: string) => {
      const quote = await stage.send("POST", "/quotes", {quote_name: name, activity: "quote_funnel", verticals: ["life"], status: "draft"});
      const id = String(quote.public_id), shared = "/quotes/" + id + "/shared-page";
      if (!(await stage.send("GET", shared)).shared_page) await stage.send("POST", shared, {});
      await stage.send("PUT", shared, {slots: [{kind: "fixed", section_id: await section(first)}]});
      const ownId = await section(own);
      await stage.pages(quote.funnels[0].variants[0].public_id, [ownId]);
      return {id, own: ownId, path: "/dyn/l11/quotes/" + id + "/connectors"};
    };
    const spring = await make("Spring", "Welcome", "Details"), summer = await make("Summer", "Hello", "Address");
    const edit = list + "/" + spring.id + "/edit";
    const read = async (): Promise<Plan> => (await stage.send("GET", spring.path)).plan;
    const readSummer = async (): Promise<Plan> => (await stage.send("GET", summer.path)).plan;
    const p = await open();
    await p.goto(edit);
    await data(p);
    await addConnection(p, "Amplitude", "Pine");
    await addConnection(p, "Google Ads", "Shop");
    await showGrid(p);
    check(!(await read()).some(r => r.cells.length), "Unexpected default events", await read());
    for (const name of ["Start", "Red", "Blue"]) await addEvent(p, name);
    const stored = await read(), cells = stored.flatMap(r => r.cells);
    check(cells.length === 3 && ["Start", "Red", "Blue"].every(e => cells.filter(c => c.event === e).length === 1), "Unexpected stored fixture", stored);

    // Summer: what the editor itself sent for Spring, with ids of its own.
    const sent = writesIn(p).filter(w => w.method === "PUT" && connectors.test(w.path)).map(w => JSON.parse(w.body) as Record<string, unknown>);
    const theirs = await stage.send("GET", summer.path) as Record<string, unknown>;
    let text = JSON.stringify(Object.assign({}, ...sent, {plan: stored}));
    for (const id of new Set(cells.map(c => c.connector_id))) {
      check(sent.some(b => JSON.stringify({...b, plan: null}).includes(id)), "Set-up: connection id not among what was sent", {id, sent});
      text = text.replaceAll(id, crypto.randomUUID());
    }
    const body = JSON.parse(text.replaceAll('"Pine"', JSON.stringify(LONG))) as Record<string, unknown> & {plan: Plan};
    for (const k of Object.keys(body)) if (typeof body[k] !== "object" && k in theirs) body[k] = theirs[k];
    const start = body.plan.flatMap(r => r.cells).find(c => c.event === "Start")!;
    start.rules = {...start.rules, screens: [summer.own]};
    await stage.send("PUT", summer.path, body);
    const now = await stage.send("GET", summer.path);
    const got = (now.plan as Plan).flatMap(r => r.cells);
    check(got.length === 3 && JSON.stringify(now).includes(LONG) && equal(got.find(c => c.event === "Start")?.rules?.screens, [summer.own]) &&
      !got.some(c => cells.some(o => o.connector_id === c.connector_id)), "Set-up: Summer is not stored as wanted", {now, body});

    p.sent.length = 0;
    await reload(p);
    const everything = button(plan(p), /^\s*All moments\s*$/i);
    if (await everything.count()) await everything.first().click();
    await frame(p);
    return {stage, p, edit, summer: summer.id, stored, read, readSummer,
      get writes() { return writesIn(p).map(w => w.method + " " + w.path + " " + w.body.slice(0, 300)); },
      async legacy() {
        const old = await open();
        try {
          await old.goto(edit + "?inspector=1#tab=dyn-connectors");
          await grid(old).waitFor();
          return (await readTable(old)).rows;
        } finally { await old.context().close(); }
      },
      async close() {
        await stage.close();
        check(!stage.partner.length, "Unexpected partner request", stage.partner.map(line => line.split(" ")[0]));
      }
    };
  } catch (e) { await stage.close(); throw e; }
}

// ---------------------------------------------------------------- from dyn-t140-event-plan: the way through the screen, and its table
async function momentNames(p:Page) {
  return plan(p).evaluate((root:any)=>{
    const names=new Set<string>(), other=new Set<string>();
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    const first=new Set<any>();
    for(const table of root.querySelectorAll("table,[role=table]")){
      if(!visible(table)||!/^Moment\b/i.test(table.querySelector("thead th,th[scope=col],[role=columnheader]")?.innerText.trim())) continue;
      for(const row of table.querySelectorAll("tbody tr,[role=row]")) {
        if(!visible(row)||row.children.length<2)continue;
        const cell=row.firstElementChild;
        const label=[cell,...cell.querySelectorAll("*")].find(e=>visible(e) &&
          !e.closest("button,select,svg,.hint,.form-hint,[data-design=hint]") &&
          [...e.childNodes].some(n=>n.nodeType===3 && /[\p{L}\p{N}]/u.test(n.data)));
        if(label)first.add(label);
      }
    }
    for(const e of root.querySelectorAll("*")) {
      if(!visible(e))continue;
      const text=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").trim().replace(/\s+/g," ");
      if(text) (first.has(e)?names:other).add(text);
    }
    return [...names].filter(t=>!other.has(t));
  });
}
async function gridDesign(p: Page, region: Region, suffix: string) {
  const found = await judgeData(p, region);
  {
    // Decision 23 applies only to the row name itself. Keep the helper's
    // typography, paragraph and hint checks, including hints in the same cell.
    const names=await momentNames(p);
    for(let i=found.length-1;i>=0;i--) {
      const finding=found[i]!;
      const hint=/^a hint on \d+ lines: (.+)$/.exec(finding.says);
      if(finding.rule==="Words" && hint && names.includes(hint[1]!)) found.splice(i,1);
    }
  }
  found.push(...await judge(p, {root:"[data-t145-bar]"}));
  found.push(...await judge(p, {root:".lg-qtabs"}));
  const scope = region.root;
  const names = await labels(p, scope);
  found.push(...twice(names));
  // Two differently labelled controls writing one field are still a duplicate.
  const owners = await shown(p,scope+" :is(input,select,textarea)[name]").evaluateAll(es=>
    es.map((e:any)=>e.type==="checkbox" ? e.name+" "+e.value : e.name));
  found.push(...twice(owners));
  const more = await p.evaluate<Finding[]>(String.raw`(() => {
    const root = document.querySelector('${scope}');
    const bar = document.querySelector('[data-t145-bar]');
    const out = [], say = (rule,says,seen) => out.push({rule,says:says+' '+JSON.stringify(seen)});
    const visible = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const all = (r,s) => [...r.querySelectorAll(s)].filter(visible);
    const text = e => (e.innerText || "").trim().replace(/\s+/g,' ');
    const box = e => e.getBoundingClientRect();
    const style = e => getComputedStyle(e);
    const actions = all(bar,'a,button,[role=button]').map(e=>[text(e),e.getAttribute('aria-label'),e.title].filter(Boolean).join(' '));
    for(const word of [/Back|‹|Quotes|Funnels/i,/Preview/i,/Publish/i,/Save/i])
      if(!actions.some(t=>word.test(t))) say('Funnel editor','missing '+word,actions);
    const tops = all(bar,'a,button,[role=button],summary').map(e=>box(e).top+box(e).height/2);
    if(Math.max(...tops)-Math.min(...tops)>4) say('Phone and computer','bar splits',tops);
    const primary=all(root,'button').filter(e=>style(e).backgroundColor==='rgb(27, 58, 92)' &&
      !e.matches('[aria-pressed=true],[aria-checked=true],[role=tab]'));
    for(const e of primary) {
      if(/^(Remove|Cancel|Reset|[▸▾])/.test(text(e)) || primary.some(other=>other!==e && e.parentNode===other.parentNode))
        say('Controls','unexpected main action',primary.map(text));
    }
    const identify = (e) => [text(e),e.getAttribute('aria-label')].join(' ').trim();
    const controls = all(root,'input,select,textarea,button,[role=switch],summary');
    const fits = e => {
      const b=box(e);
      if(b.top < -1 || b.bottom>innerHeight+1 || b.left < -1 || b.right>innerWidth+1) return false;
      for(let a=e.parentElement;a;a=a.parentElement) {
        const r=box(a);
        if(/auto|scroll|hidden|clip/.test(style(a).overflowY) && (b.top<r.top-1 || b.bottom>r.bottom+1)) return false;
      }
      return true;
    };
    const one = (pattern) => {
      const items=controls.filter(e=>pattern.test(text(e)));
      if(items.length!==1 || !fits(items[0])) say('Minimal','need '+pattern+' in sight',items.map(box));
      return items[0];
    };
    const folded = (name) => {
      const f = controls.find(e=>text(e).startsWith(name));
      if(!f || (f.closest('details') ? f.closest('details').open : f.getAttribute('aria-expanded')!=='false'))
        say('Minimal','need closed '+name, f && text(f));
      return f;
    };
    const state='${suffix}';
    for(const e of all(root,'select')) if(!e.selectedOptions[0]?.text.trim()) say('Controls','blank list',e.name);
    {
      const headers='thead th,th[scope=col],[role=columnheader]';
      const tables=all(root,'table,[role=table]').filter(t=>{
        const first=all(t,headers)[0];
        return first && /^Moment\b/i.test(text(first));
      });
      const heads=tables.flatMap(t=>all(t,headers));
      const rows=tables.flatMap(t=>all(t,'tbody tr,[role=row]')).filter(e=>all(e,':scope > td,:scope > [role=cell]').length>=2);
      if(tables.length!==1 || heads.length<3 || !rows.length || !fits(heads[0]) || !fits(rows[0].children[0]))
        say('Minimal','moments and connections on opening', {tables:tables.length,heads:heads.map(text),first:rows[0]&&box(rows[0])});
      const fold=state==='-reports'?controls.find(e=>text(e).startsWith('Names in reports')):folded('Names in reports');
      if(state==='-reports' && !fold?.closest('details')?.open && fold?.getAttribute('aria-expanded')!=='true')
        say('Controls','Names in reports did not open',fold && text(fold));
      if(fold && tables[0] && !(tables[0].compareDocumentPosition(fold)&4)) say('Minimal','Names in reports must follow the table',text(fold));
      const points=rows.map(e=>text(e.children[0]));
      for(const e of all(root,"[data-t145-own]")) {
        const owner=e.closest('[title]');
        const title=e.closest(headers)?.contains(owner) ? owner.title : e.title;
        if(e.scrollWidth>e.clientWidth+1 && (style(e).textOverflow!=="ellipsis" || title.trim()!==e.textContent.trim()))
          say("Phone and computer","long name must end with … and have full title",[text(e),title]);
      }
      if(new Set(points).size!==points.length) say('One place','repeated moments',points);
      const action=controls.filter(e=>text(e)==='Copy plan');
      if(action.length!==1) say('Controls','Copy plan buttons',action.map(identify));
      if(tables.length===1) {
        let card=tables[0];
        while(card && !(style(card).backgroundColor==='rgb(255, 255, 255)' &&
          style(card).borderTopColor==='rgb(225, 230, 238)' && style(card).borderTopWidth==='1px' &&
          style(card).borderTopLeftRadius==='9px' && style(card).padding==='10px 12px')) card=card.parentElement;
        if(!card) say('Look','missing white table card',tables[0].className);
        for(const e of [...heads,...rows.flatMap(r=>all(r,':scope > td,:scope > th,:scope > [role=cell]'))]) {
          const h=heads.includes(e), s=style(e);
          // T227: one-table paints the header line and the inset row rules with shadows; over the first row stands the header line alone.
          if(h ? (s.fontSize!=='9.5px'||s.fontWeight!=='700'||s.textTransform!=='uppercase'||Math.abs(parseFloat(s.letterSpacing)-.665)>.05||
            s.color!=='rgb(138, 147, 163)'||s.padding!=='5px 6px'||s.boxShadow!=='rgb(228, 232, 239) 0px 1px 0px 0px') :
            (s.fontSize!=='11.5px'||!['400','600'].includes(s.fontWeight)||s.padding!=='6px'||
             s.color!=='rgb(26, 31, 54)'||s.boxShadow!==(rows[0]?.contains(e) ? 'none' : 'rgb(238, 241, 246) 0px 1px 0px 0px inset'))) {
            say('Look','table '+(h?'head':'cell'),[text(e),s.fontSize,s.fontWeight,s.color,s.padding,s.boxShadow,s.letterSpacing]);break;
          }
        }
      }
    }
    return out;
  })()`);
  return found.concat(more);
}
const list = EDITOR + "/admin/leadgen/quotes";
const connectors = /\/dyn\/l11\/quotes\/[^/]+\/connectors$/;
const areaSelector = '.lg-qpanel[data-panel="dyn-connectors"]';
const plan = (p: Page) => shown(p, areaSelector);
const momentTable=(p:Page)=>shown(plan(p),"table,[role=table]").filter({
  has:shown(p,"thead th,th[scope=col],[role=columnheader]").filter({hasText:/^\s*Moment\b/i})
});
const save = (p: Page) => shown(p, "[data-l11-save]");
const status = (p: Page) => shown(p, "[data-l11-status]");
const grid = (p:Page) => shown(plan(p), "table,[role=table]").filter({has:p.locator("tbody tr > *:nth-child(2), [role=row] > [role=cell]:nth-child(2)")});
const event = (p:Page, name:string) => button(grid(p), name);
const editor = (p:Page) => button(p,"Save cell").locator(
  'xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"] or .//label[contains(.,"Event name")]][1]');
const nameBox = (p:Page) => shown(p, 'input[name=event]').or(p.getByRole("textbox",{name:/^Event name$/i})).filter({visible:true});
const onlyWhen = (cell: Locator) => shown(cell,"summary,button,[aria-expanded]").filter({hasText:/^Only when\b/i});
const fieldNames = (cell: Locator) => shown(cell,'[name=field_name]').or(cell.getByRole("textbox",{name:/^Field$/i})).filter({visible:true});
const saved = (p:Page) => status(p).filter({hasText:/^\s*Saved\.?\s*$/i});
const putReply = (p:Page) => p.waitForResponse(r=>connectors.test(new URL(r.url()).pathname) && r.request().method()==="PUT",{timeout:10_000});
async function data(p:Page) {
  const tab = shown(p,'[data-insp-screen="scr-event-plan"]');
  for(let i=0;i<4 && !await tab.count();i++) {
    await openPlace(p,"dyn-connectors");
    await tab.waitFor({timeout:600}).catch(()=>{});
  }
  await tab.waitFor();
  await p.evaluate("document.fonts.ready");
  await frame(p);
}
async function showGrid(p:Page) {
  // A two-column list on the Connections screen isn't the Moment table.
  if (!await momentTable(p).count()) await shown(p,'[data-insp-screen="scr-event-plan"]').click();
  await momentTable(p).waitFor();
  await grid(p).waitFor();
  await frame(p);
}
async function reload(p:Page) {
  await p.reload({waitUntil:"load"});
  await data(p);
  await showGrid(p);
}
function writesIn(p:Tab) {
  return p.sent.filter(w=>!/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
}
async function commitPlan(p:Tab, start:number) {
  await frame(p);
  check(writesIn(p).length===start, "Done or Save cell wrote before Save", writesIn(p));
  const [answer] = await Promise.all([putReply(p),save(p).click()]);
  check(answer.ok(), "Connectors Save failed", [answer.status(),await answer.text()]);
  await saved(p).waitFor();
  await frame(p);
  check(writesIn(p).length===start+1, "Expected just one Save", writesIn(p));
}
async function addConnection(p:Tab, kind:string, name:string) {
  const n = writesIn(p).length;
  await shown(p,"[data-l11-add]").click();
  await button(shown(p,"[data-l11-picker]"),kind).click();
  const settings = shown(p,"[data-l11-editor]");
  await settings.locator("input[name=name]").fill(name);
  if (kind==="Google Ads") await settings.locator("input[name=tag_id]").fill("AW-123456");
  await button(settings,"Done").click();
  await settings.waitFor({state:"hidden"});
  await commitPlan(p,n);
}
async function choice(cell:Locator, name:RegExp) {
  const pick = button(cell,name);
  if (await pick.count()) return pick.click();
  const opts = shown(cell,"select").filter({has:cell.page().locator("option").filter({hasText:name})});
  await once(opts,"list offering "+name);
  const opt = opts.locator("option").filter({hasText:name});
  await opts.selectOption({index:await opt.evaluate((e:any)=>e.index)});
}
async function addEvent(p:Tab, name:string) {
  const n = writesIn(p).length, pine = name==="Start";
  const table=await readTable(p);
  const row=table.rows.find(r=>isMoment(r,pine?"Funnel started":"Purchase"));
  const column=table.heads.indexOf(pine?"pine":"shop");
  check(row && column>0,"Set-up crossing missing",table);
  await button(crossing(p,row,column),"+").click();
  const cell=editor(p);
  await nameBox(p).fill(name);
  if(pine) await choice(cell,/^Event$/i);
  await button(cell,/^\+?\s*Add field$/i).click();
  if(pine) await fieldNames(cell).fill("Colour");
  else await choice(cell,/^transaction[ _]id$/i);
  if (!await shown(cell,'select[name=source_kind],button').filter({hasText:/Fixed value/i}).count())
    await openFieldOptions(cell);
  await choice(cell,/^Fixed value$/i);
  await shown(cell,"input[name=fixed]").or(cell.getByRole("textbox",{name:/^Fixed value$/i})).fill(pine?"Gold":"Order1");
  await button(cell,"Save cell").click();
  await event(p,name).waitFor();
  await commitPlan(p,n);
}
async function openFieldOptions(cell:Locator) {
  const more=shown(cell,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
  for(let i=0;i<6 && await more.count();i++) await more.first().click();
}
type Plan = {moment:string; cells: {event:string;rules?:{screens?:string[]};fields:{name:string;source:{const?:string}}[];op?:string;connector_id:string}[]}[];
type Moment = {id:string;name:string;index:number;cells:{events:string[];plus:number}[]};
type Matrix = {heads:string[];rows:Moment[];white:boolean;wide:number;blocked:string[]};
const isMoment = (r:Moment, label:string) => r.name.toLowerCase()===label.toLowerCase();
const crossing=(p:Page,row:Moment,col:number)=>shown(grid(p),"tr,[role=row]").nth(row.index)
  .locator(":scope > :is(th,td,[role=cell],[role=rowheader])").filter({visible:true}).nth(col);
async function readTable(p:Page, reach=false):Promise<Matrix> {
  return grid(p).evaluate((table:any,probe)=>{
    const win=globalThis as any, doc=win.document;
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1;
    const all=(e:any,s:string):any[]=>[...e.querySelectorAll(s)].filter(visible);
    const cells=(r:any)=>all(r,":scope > :is(th,td,[role=columnheader],[role=rowheader],[role=cell])");
    const rows=all(table,"tr,[role=row]");
    const head=rows.find(r=>r.closest("thead") || r.querySelector("[role=columnheader]")) ?? rows[0];
    const label=(e:any)=>{
      const walker=doc.createTreeWalker(e,4), texts:string[]=[];
      for(let t;t=walker.nextNode();) {
        if(!visible(t.parentElement)||t.parentElement.closest("input,select,svg,[role=switch]")) continue;
        const v=t.textContent.trim();
        if (/[\p{L}\p{N}]/u.test(v) && !/^(Row|Column) (on|off)$/i.test(v)) texts.push(v);
      }
      return texts[0]??"";
    };
    const blocked:string[]=[];
    const test=(e:any,where:string)=>{
      if(!probe)return;
      e.scrollIntoView({block:"center",inline:"center",behavior:"instant"});
      const b=e.getBoundingClientRect(), x=b.left+b.width/2, y=b.top+b.height/2;
      const top=doc.elementFromPoint(x,y);
      if(!e.contains(top)||e.disabled||e.getAttribute("aria-disabled")==="true")
        blocked.push(where+" covered or disabled: "+(top?.outerHTML??"outside").slice(0,140));
    };
    const heads=cells(head).map(e=>{test(e,label(e));return label(e).toLowerCase();});
    const moments:Moment[]=[];
    rows.forEach((r,index)=>{
      const entries=cells(r);
      if(r===head || entries.length<2 || entries[0].colSpan>1)return;
      const name=label(entries[0]);
      test(entries[0],name);
      moments.push({index,name,id:r.getAttribute("data-l11-moment")||r.getAttribute("data-moment")||"",
        cells:entries.slice(1).map((td,i)=>{
          const buttons=all(td,"button,a,[role=button]").filter(e=>!e.closest("[role=menu]"));
          const names=buttons.map(e=>String(e.innerText).trim().replace(/\s*when$/i,""));
          buttons.forEach((e,j)=>test(e,[name,heads[i+1],names[j]].join(" / ")));
          return {plus:names.filter(x=>x==="+").length,events:names.filter(t=>/^(Start|Red|Blue)$/.test(t))};
        })});
    });
    let white=false;
    for(let e=table;e;e=e.parentElement){
      const bg=win.getComputedStyle(e).backgroundColor;
      if(bg!=="rgba(0, 0, 0, 0)") {white=bg==="rgb(255, 255, 255)";break;}
    }
    return {heads,rows:moments,white,wide:doc.documentElement.scrollWidth-win.innerWidth,blocked};
  },reach);
}
