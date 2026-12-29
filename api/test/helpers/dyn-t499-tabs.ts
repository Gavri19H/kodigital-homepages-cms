import type { Page } from "playwright";
import { byName, check, lineCount, notWhole, openTab, settle, toTop } from "./dyn-t499-pieces";

const N = JSON.stringify;
export const tabNames = ["General", "Logo", "SEO", "Ads", "Social", "Newsletter", "Advanced"];
export const tabs = ".settings-tablist [role=tab]";
export const bar = (p: Page) => p.locator(".settings-tablist").filter({ visible: true });
const items = (p: Page) => p.locator(tabs).filter({ visible: true });
const fields = ["#setting-site_name", "label[for=logoFileInput]", "#setting-robots_txt_content", "#setting-ad_provider",
  "#setting-social_twitter_url", "#newsletter_provider", "#setting-custom_head_html"];

// Use the words, not the (possibly shrunken) flex boxes, to decide whether the row fits.
export async function measure(p: Page) {
  return bar(p).evaluate((row: any) => {
    const d = row.ownerDocument, w = d.defaultView, css = w.getComputedStyle(row), box = row.getBoundingClientRect();
    const px = (v: string) => parseFloat(v) || 0;
    const left = box.left + px(css.borderLeftWidth), right = box.right - px(css.borderRightWidth);
    const room = right - left - px(css.paddingLeft) - px(css.paddingRight);
    const buttons = [...row.querySelectorAll("[role=tab]")].filter(e => e.checkVisibility()).map(e => {
      const c = w.getComputedStyle(e), r = e.getBoundingClientRect(), range = d.createRange();
      range.selectNodeContents(e);
      const word = Number(range.getBoundingClientRect().width);
      const padding = [px(c.paddingLeft), px(c.paddingRight)];
      const natural = word + 16 + px(c.borderLeftWidth) + px(c.borderRightWidth);
      return { name: String(e.innerText), selected: e.getAttribute("aria-selected") === "true", focus: e === d.activeElement,
        word, padding, spacing: px(c.letterSpacing), natural, margin: px(c.marginLeft) + px(c.marginRight),
        width: Number(r.width), left: Number(r.left), right: Number(r.right), top: Number(r.top), bottom: Number(r.bottom) };
    });
    const natural = buttons.reduce((total, b) => total + b.natural + b.margin, 0) + (buttons.length - 1) * px(css.columnGap);
    const y: number[] = [];
    for (let e = row; e; e = e.parentElement) y.push(e.scrollTop);
    y.push(w.scrollY);
    return { buttons, natural, room, left: Number(left), right: Number(right), y, x: Number(w.scrollX),
      page: Number(d.scrollingElement.scrollWidth), window: Number(w.innerWidth), scroll: Number(row.scrollLeft),
      extent: Number(row.scrollWidth - row.clientWidth), overflow: String(css.overflowX), touch: String(css.touchAction),
      wrap: css.display.includes("flex") ? String(css.flexWrap) : "" };
  });
}
type Row = Awaited<ReturnType<typeof measure>>;
const summary = ({buttons, ...row}: Row) => ({...row, widths: buttons.map(t => [t.name, t.word, t.width])});

export async function widen(p: Page, percent: number) {
  const before = await measure(p);
  const css = before.buttons.map((b,i) => tabs + ":nth-child(" + (i+1) + "){letter-spacing:" +
    (b.spacing + b.word * percent / 100 / b.name.length) + "px!important}").join("\n");
  await p.addStyleTag({ content: css });
  await settle(p);
  const after = await measure(p);
  const growth = after.buttons.map((b,i) => 100 * (b.word / before.buttons[i]!.word - 1));
  check(growth.length === 7 && growth.every(n => Math.abs(n - percent) < 0.25),
    "word growth " + percent + "%", {growth, before:summary(before), after:summary(after)});
  return { css, growth, before:before.natural, after:after.natural, room:after.room };
}

// Install the same CSS as soon as the new document has a head, before its tab restoration runs.
export async function repeatSpacingOnReload(p: Page) {
  await p.addInitScript(() => {
    const w = globalThis as any, d = w.document;
    if (w !== w.top) return;
    const css = w.sessionStorage.getItem("t499-spacing");
    if (!css) return;
    w.sessionStorage.removeItem("t499-spacing");
    const install = () => {
      if (!d.head) return;
      observer.disconnect();
      const el = d.createElement("style");
      el.textContent = css;
      el.dataset.wider = "";
      d.head.append(el);
    };
    const observer = new w.MutationObserver(install);
    observer.observe(d,{childList:true,subtree:true});
    install();
  });
}

export async function tabRow(p: Page, sample?: Row) {
  const row = sample ?? await measure(p);
  const a = row.buttons, bad: string[] = [];
  if (N(a.map(b => b.name)) !== N(tabNames) || Math.min(...a.map(b=>b.bottom)) <= Math.max(...a.map(b=>b.top)))
    bad.push("expected seven tabs in one row "+N(a.map(t=>[t.name,t.top,t.bottom])));
  if (row.natural > row.room && row.wrap && row.wrap !== "nowrap") bad.push("row allows wrapping "+row.wrap);
  for (const [i,b] of a.entries()) {
    if (await lineCount(items(p).nth(i)) !== 1) bad.push("wrapped tab "+b.name);
    if (b.padding.some(v => v !== 8)) bad.push("expected 8px tab padding "+N(b));
    if (b.width < b.natural - 0.1) bad.push("shrunken tab "+N(b));
    const previous = a[i-1];
    if (previous && b.left < previous.right - 1 && Math.min(previous.bottom,b.bottom) > Math.max(previous.top,b.top))
      bad.push("overlapping tabs "+N([previous,b]));
  }
  return bad;
}

async function inView(p: Page, row: Row, all: boolean, focus = false) {
  const bad: string[] = [];
  if (row.page > row.window + 1 || row.x) bad.push("sideways page "+N(summary(row)));
  if (row.buttons.filter(t=>t.selected).length !== 1) bad.push("selection "+N(row.buttons));
  for (const [i,t] of row.buttons.entries()) if (all || (focus ? t.focus : t.selected)) {
    const cut = await notWhole(items(p).nth(i));
    if (t.left < row.left-1 || t.right > row.right+1 || cut)
      bad.push(t.name+" cut "+N({left:t.left,right:t.right,bar:[row.left,row.right],scroll:row.scroll,cut}));
  }
  return bad;
}

export async function fit(p: Page) {
  const row = await measure(p);
  const fits = row.natural <= row.room;
  const bad = await tabRow(p,row);
  if (fits && (row.scroll || row.extent > 1)) bad.push("unnecessary scrolling "+N(summary(row)));
  if (!fits && (!/^(auto|scroll)$/.test(row.overflow) || !row.extent || /^(none|pan-y)$/.test(row.touch)))
    bad.push("no sideways scrolling on the row "+N(summary(row)));
  return bad.concat(await inView(p,row,fits));
}

export async function swipe(p: Page, row: Row) {
  const box = (await bar(p).boundingBox())!;
  const cdp = await p.context().newCDPSession(p);
  const offsets: number[] = [];
  try {
    const y = box.y + box.height/2;
    for (const direction of [1,-1,1]) {
      for (let i=0; i<=4; i++) {
        const x = box.x + box.width * (0.5 + direction * (i-2) * 0.18);
        await cdp.send("Input.dispatchTouchEvent",{type:i ? "touchMove" : "touchStart",touchPoints:[{x,y}]});
      }
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await settle(p);
      const target = direction === 1 ? 0 : row.extent;
      let at = (await measure(p)).scroll;
      for (let i=0; i<12 && Math.abs(at-target)>1; i++) {
        await settle(p);
        at = (await measure(p)).scroll;
      }
      offsets.push(at);
    }
  } finally { await cdp.detach(); }
  return offsets[0] === 0 && offsets[1]! > 0 && offsets[1]! >= row.extent-1 && offsets[2] === 0
    ? [] : ["horizontal swipe "+N({offsets, row:summary(row)})];
}

async function pressed(p: Page, name: string, y: number[]) {
  await settle(p);
  const row = await measure(p), selected = row.buttons.filter(t=>t.selected).map(t=>t.name);
  const focused = row.buttons.filter(t=>t.focus).map(t=>t.name);
  const panel = p.locator("main [role=tabpanel]").filter({ visible:true });
  const seen = await panel.evaluateAll((es:any[])=>es.map(e=>e.id));
  const field = fields[tabNames.indexOf(name)]!;
  const own = await panel.locator(field).filter({ visible:true }).count();
  const bad = await inView(p,row,false);
  if (N(selected)!==N([name]) || N(focused)!==N([name]) || seen.length!==1 || !own)
    bad.push("open "+name+" "+N({selected,seen,field,own,focused}));
  if (N(row.y)!==N(y)) bad.push(name+" moved vertically "+N({before:y,after:row.y}));
  return bad;
}

export async function walk(p: Page, wider = false) {
  await toTop(bar(p));
  const row = await measure(p), bad = await fit(p);
  if (wider || row.natural > row.room) bad.push(...await swipe(p,row));
  for (const name of tabNames) {
    const {y,buttons,left,right} = await measure(p);
    const b = buttons.find(t=>t.name===name);
    if (!b) continue; // tabRow already reported the missing name.
    // Locator.click would scroll a partly clipped tab into view for the application.
    const start = Math.max(left,b.left), end = Math.min(right,b.right);
    if (end > start+2) await p.mouse.click((start+end)/2,(b.top+b.bottom)/2);
    else await (await byName(p,name,tabs)).click();
    bad.push(...await pressed(p,name,y));
  }
  await p.locator("#clear-site-cache").filter({ visible:true }).focus();
  const seen: string[] = [];
  for (let i=0; i<tabNames.length+4 && seen.length<tabNames.length; i++) {
    await p.keyboard.press("Tab");
    await settle(p);
    const focus = await measure(p), current = focus.buttons.find(t=>t.focus);
    if (!current || seen.includes(current.name)) continue;
    seen.push(current.name);
    bad.push(...(await inView(p,focus,false,true)).map(x=>"keyboard focus "+x));
    await p.keyboard.press(i%2 ? "Space" : "Enter");
    bad.push(...await pressed(p,current.name,focus.y));
  }
  if (tabNames.some(name=>!seen.includes(name))) bad.push("reached by Tab "+N(seen));
  return bad;
}

// A design/state check leaves its original panel open for the next interaction.
export async function normalTabs(p: Page) {
  await toTop(bar(p));
  const row = await measure(p);
  if (row.natural <= row.room) return fit(p);
  const selected = row.buttons.find(t=>t.selected);
  const bad = await walk(p);
  if (selected) await openTab(p,tabs,selected.name);
  return bad;
}
