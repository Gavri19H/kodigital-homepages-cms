import { expect } from "vitest";
import type { Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding } from "./cms-design";
import { heads, open, see, shown, startRig, words, type Rig, type Site } from "./dyn-t234-rig";
import { byName, check, gone, line, lineCount, notWhole, settle, stands, toTop, withoutMessages } from "./dyn-t243-pieces";

const N = JSON.stringify;
export function verify(ok: unknown, what: string, observed: unknown) {
  expect.soft(Boolean(ok), what + " — saw " + N(observed)).toBe(true);
}
export async function trial(width: number, work: (r: Rig) => Promise<void>) {
  const r = await startRig(width);
  try { await work(r); } finally { await r.close(); }
}
export const state = (r: Rig, site: Site) => [r.stored(site).on, r.stored(site).address];
export async function press(p: Page, site: Site, button: string) {
  const found = await see(p, `T234.mark(T234.button("${site}", "${button}"), "press")`);
  check(found, site + " has " + button, await words(p));
  const at = p.locator("[data-t234-press]");
  check(await at.isEnabled(), site + " can press " + button, await words(p));
  await at.click();
}
export const questions = (p: Page) => p.getByRole("button", { name: /^(Publish anyway|Turn off)$/ }).filter({ visible: true });
export async function turnOff(r: Rig, site: Site) {
  const { page } = r, at = r.sent.length;
  await press(page, site, "Deactivate");
  const turn = line(page, "Turn off");
  for (const end = Date.now() + 4000; Date.now() < end && !await turn.count(); ) await page.waitForTimeout(80);
  const asked = await turn.count();
  verify(asked, site + " Deactivate asks Turn off", { page: await words(page), sent: r.sent.slice(at), stored: state(r, site) });
  if (!asked) return false;
  await (await byName(page, "Turn off")).click();
  for (const end = Date.now() + 8000; Date.now() < end && !r.sent.slice(at).some(s => s.status); ) await page.waitForTimeout(80);
  await page.waitForTimeout(600);
  await page.waitForLoadState("load");
  await settle(page);
  const sent = r.sent.slice(at);
  verify(sent.some(s => s.method === "DELETE" && s.status >= 200 && s.status < 300), site + " Turn off succeeded", sent);
  return true;
}
export async function reloadAndRead(r: Rig, site: Site, on: boolean, address: string, warning: string) {
  await r.reload();
  const head = (await heads(r.page))[site], boxes = await shown(r.page, site);
  verify(head?.state === (on ? "On" : "Off") && boxes.on === on && boxes.address === address,
    site + " after reload " + N({ on, address }), { head, boxes });
  const left = await gone(line(r.page, warning));
  verify(!left, "no " + warning + " after reload", left);
}

// Relative to the buttons even when a person has scrolled the page. For the blocked
// press use exactly the viewport left by the click, before any design scrolling.
async function message(p: Page, site: Site, text: string, inView: boolean): Promise<Finding[]> {
  const at = line(p, text), count = await at.count(), findings: Finding[] = [];
  const add = (rule: string, says: string) => findings.push({ rule, says: site + " " + says });
  if (count !== 1) {
    add("Words", `expected "${text}" once, saw ${count}. ${await words(p)}`); return findings;
  }
  const info = await at.evaluate((e: any, s) => {
    const w = globalThis as any, t = w.T234, c = w.getComputedStyle(e);
    const rect = (x: any) => {
      if (!x) return null;
      const { left, right, top, bottom } = x.getBoundingClientRect();
      return { left: Number(left), right: Number(right), top: Number(top), bottom: Number(bottom) };
    };
    return { owner: t.siteOf(e), msg: rect(e)!, buttons: ["Save", "Deactivate"].map(k => rect(t.button(s, k))).filter(x => x !== null),
      style: [c.color, c.fontSize, c.fontWeight, c.backgroundColor], scroll: [w.scrollX, w.scrollY] };
  }, site);
  const n = await lineCount(at), small = p.viewportSize()!.width === 390;
  if (N(info.style) !== N(["rgb(192, 57, 43)", "11.5px", "600", "rgba(0, 0, 0, 0)"])) add("Look", "warning style " + N(info.style));
  const b = info.buttons[0], a = info.msg;
  if (info.owner !== site || !b || !n || n > (small ? 2 : 1) || (small
    ? a.top < b.bottom - 1 || a.top - b.bottom > 16
    : Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < 1 ||
      info.buttons.some(x => Math.min(x.right, a.right) - Math.max(x.left, a.left) >= 1)))
    add("Phone and computer", "warning at buttons, saw " + N({ n, ...info }));
  if (inView) {
    const cut = await notWhole(at);
    if (cut) add("Phone and computer", "warning outside view " + cut + " scrolled " + N(info.scroll));
  }
  return findings;
}
export async function warning(p: Page, site: Site, text: string, when: string, inView = false) {
  const heard = await stands(line(p, text), 1300);
  const findings = await message(p, site, text, inView);
  verify(!heard && !findings.length, when + " " + site + " " + text, findings.length ? findings : heard);
}

const root = "[data-t243-row]", bar = "[data-t243-bar]", tabs = "[data-t243-tabs]";
const mark = (p: Page, site: Site) => see(p, `
  const rowHead = T234.head("${site}"), save = T234.button("${site}", "Save");
  const containing = (e, test) => { for (; e; e=e.parentElement) if (test(e)) return e; };
  const controls = e => [...e.querySelectorAll("button,a,[role=tab],[role=button]")].filter(T234.seen);
  const named = (e, name) => controls(e).find(x => x.innerText.trim() === name);
  const tabs = containing(named(document, "Screens"), e => named(e, "Launch"));
  const top = containing(named(document, "Publish"), e => named(e,"Save"));
  const row = containing(save, e => e.contains(rowHead));
  for (const [key, e] of Object.entries({row,bar:top,tabs})) {
    document.querySelectorAll("[data-t243-"+key+"]").forEach(x=>x.removeAttribute("data-t243-"+key));
    e?.setAttribute("data-t243-"+key, "");
  }
  return { row: !!row, top: !!top, tabs: !!tabs, lines: T234.lines("${site}") };`);

async function funnel(p: Page): Promise<Finding[]> {
  const seen = await see(p, `
    const buttons = css => [...(document.querySelector(css)?.querySelectorAll("a,button,[role=tab],[role=button]") || [])].filter(T234.seen);
    const names = buttons("${tabs}").map(e=>e.innerText.trim());
    const actions = buttons("${bar}").map(e=>[e.innerText.trim(),e.getAttribute("aria-label"),e.title].filter(Boolean).join(" "));
    return {names,actions};`);
  return N(seen.names) === N(["Screens", "Look", "Logic", "Data", "Launch"]) &&
    [/Back|Quotes|‹/i, /Preview/i, /Publish/, /Save/].every(re => seen.actions.some((x: string) => re.test(x)))
    ? [] : [{ rule: "Funnel editor", says: "expected five tabs and four actions, saw " + N(seen) }];
}

async function fields(p: Page, site: Site, stored: boolean, on: boolean): Promise<Finding[]> {
  const data = await see(p, `
    const row = document.querySelector("${root}"), s = "${site}", b = row.getBoundingClientRect();
    const inputs = [...row.querySelectorAll("input,textarea,select,[role=switch]")].filter(T234.seen);
    const names = inputs.map(e => e === T234.toggle(s) ? "switch" : e === T234.field(s,"Address") ? "Address" :
      e === T234.field(s,"Analytics ID") ? "Analytics ID" : e.name || e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.type);
    const buttons = ["Save","Deactivate"].filter(k => T234.button(s,k));
    // Minimal applies to one newly opened site. Subtract the other open
    // site's settings only, leaving its closed heading in the calculation.
    const other = s === "West" ? "East" : "West", h = T234.head(other), save = T234.button(other,"Save");
    let prior = save;
    while (prior && !prior.contains(h)) prior = prior.parentElement;
    const above = prior && prior.getBoundingClientRect().bottom <= b.top + 1;
    let heading = h;
    if (above) while (heading.parentElement !== prior && !heading.parentElement.contains(save)) heading = heading.parentElement;
    const extra = above ? Math.max(0, prior.getBoundingClientRect().height - heading.getBoundingClientRect().height) : 0;
    return { names, buttons, words: row.innerText, links: [...row.querySelectorAll("a,[role=link]")].filter(T234.seen).map(e => e.innerText + " " + (e.href || "")), height: b.height, bottom:b.bottom, extra, window:innerHeight, scroll:scrollY };`);
  const out = twice(data.names);
  if (!["switch", "Address", "Analytics ID"].every(x => data.names.includes(x)) ||
    N(data.buttons) !== N(on ? ["Save","Deactivate"] : ["Save"]) ||
    // T291, by the word in the row's head (after a lost answer the store can say something else): On ‘Visitors open’; Off ‘Address when On’ over the address as plain words, no link to it.
    !(/^\s*\w+\s+On\b/.test(data.words) ? /Visitors open/.test(data.words) : /Address when On/.test(data.words) && !/Visitors open/.test(data.words) && data.words.includes("https://" + site.toLowerCase() + ".example/lg") && !data.links.some((x: string) => /\.example\b/.test(x))) ||
    (stored && !["Site name","Icon","Brand colour","Logo"].every(k => data.words.split("\n").includes(k))) ||
    data.height > data.window || (p.viewportSize()!.width === 1280 && data.bottom - data.extra > data.window + 1))
    out.push({ rule: "Minimal", says: "common site settings, " + (on ? "Save and Deactivate" : "Save without Deactivate") + " and fit, saw " + N(data) });
  return out;
}

export async function design(r: Rig, site: Site, screen: string, text?: string, stored = false) {
  // Only a site loaded from the store can show branding. A lost first
  // answer leaves the page without those details until the next read.
  const { page: p } = r, width = p.viewportSize()!.width, on = r.stored(site).on; // Deactivate only where the store says On
  await open(p, site); await settle(p);
  const found = await mark(p, site);
  check(found.row, "open " + site + " row", found);
  await picture(p, screen);
  await toTop(p.locator(root));
  const region = { root }, tag = screen + " " + width;
  const all = [...await judge(p, region), ...await funnel(p)];
  if (text) all.push(...await message(p, site, text, false));
  await withoutMessages(p, async () => {
    all.push(...await fields(p, site, stored, on));
    for (const css of [tabs, bar]) if (await p.locator(css).count()) all.push(...await judge(p, { root: css }));
  });
  for (const f of all) {
    const name = "Design " + f.rule + " " + tag;
    if (/title/i.test(f.says) && /(?:Member cover|funnel name)/i.test(f.says) || /navy.*ring.*navy/i.test(f.says)) {
      console.log(name + " old, no mark: " + f.says); continue;
    }
    verify(false, name, f.says);
  }
  // All plants live in this open row or its own editor. Undo before trying the next one.
  const frames = "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))";
  for (const [rule, what, html, style] of [
    ["Words", "a five word label", "<label>This setting has five words<input></label>", ""],
    ["Controls", "slider", '<input type="range">', ""],
    ["Look", "green Save", "<button>Save</button>", "color:#00ff00!important"],
    ["Phone and computer", "box past the right edge", "<button>Outside</button>", "position:fixed!important;left:99vw!important;top:20px!important;width:180px!important"],
  ] as const) {
    const put = `{const d=document.createElement("div");d.id="t243bad";d.innerHTML=${N(html)};d.firstChild.style.cssText=${N(style)};document.querySelector("${root}").prepend(d)};${frames}`;
    const red = await breakIt(p, region, rule, tag + " " + what, put, 'document.querySelector("#t243bad").remove();' + frames);
    verify(red, "Design " + rule + " " + tag + " missed " + what, all);
  }
  const common = () => fields(p, site, stored, on);
  const plant = async (rule: string, what: string, put: string, read: () => Promise<Finding[]>) => {
    const old = await read();
    await p.evaluate(`{const row=document.querySelector("${root}"); ${put}};${frames}`);
    try {
      const red = (await read()).find(f => f.rule === rule && !old.some(x => x.says === f.says));
      if (red) noteBreak(rule, tag + " " + what, red.says);
      verify(red, "Design " + rule + " " + tag + " missed " + what, old);
    } finally { await p.evaluate("window.undo243();" + frames); }
  };
  await plant("Funnel editor", "hide a tab", `const t=document.querySelector("${tabs}").querySelector("button,a,[role=tab]");const s=t.style.cssText;t.style.setProperty("display","none","important");window.undo243=()=>t.style.cssText=s`, () => funnel(p));
  await plant("One place", "duplicate Address", `const a=T234.field("${site}","Address"),d=a.cloneNode(true);d.name="Address";a.after(d);window.undo243=()=>d.remove()`, common);
  await plant("Minimal", "two windows tall", 'const d=document.createElement("div");d.style.setProperty("height","200vh","important");row.prepend(d);window.undo243=()=>d.remove()', common);
  if (!on) await plant("Minimal", "Deactivate at a site that is Off", `const d=document.createElement("button");d.textContent="Deactivate";T234.button("${site}","Save").after(d);window.undo243=()=>d.remove()`, common);
  if (text && await line(p, text).count() === 1) {
    await line(p, text).evaluate((e: any) => { const s = e.style.cssText; (globalThis as any).undo243 = () => e.style.cssText = s; });
    await line(p, text).evaluate((e: any) => e.setAttribute("data-t243-warning", ""));
    const warningRead = () => message(p, site, text, false);
    for (const [rule, what, style] of [
      ["Look","blue warning","color:blue!important"],
      ["Phone and computer","warning below buttons by 100px","position:relative!important;top:100px!important"],
    ] as const) await plant(rule, what, `document.querySelector("[data-t243-warning]").style.cssText+=";transition:none!important;${style}"`, warningRead);
  }
}
