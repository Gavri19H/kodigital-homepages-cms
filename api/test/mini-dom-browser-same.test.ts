// The small test page (helpers/mini-dom.ts) against Chrome: 9,000 random selectors on 60 random pages, from the document,
// from one element, and closest(). A difference means that tests on the small page can be green or red for nothing.
import { chromium } from "playwright-core";
import { expect, it } from "vitest";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
it("finds what Chrome finds", async () => {
  let seed = 7;
  const r = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed * n / 2 ** 32); };
  const pick = <T>(a: T[]) => a[r(a.length)]!;
  const tree = (d: number): string => Array.from({ length: 2 + r(3) }, () => {
    const t = pick(["div", "b", "span", "section"]);
    return `<${t} n${pick(["", ' class="x"', ' class="x y"', ' id="k"'])}${pick(["", ' data-v="one"', ' data-v="one two"', ' data-v="on-e"', " hidden"])}>${d ? tree(d - 1) : pick(["", "t"])}</${t}>`;
  }).join("");
  const simple = () => pick(["div", "b", "*", ".x", ".y", "#k", "[data-v]", '[data-v="one"]', "[data-v~=one]", "[data-v^=on]", "[data-v$='o']", "[data-v*='e t']", "[data-v|=on]", "span.x",
    ":not(.x)", ":not(b, [hidden])", ":is(b,section)", ":first-child", ":last-child", ":nth-child(2)", ":nth-child(1 of :not(b))", ":empty", "div:has(> b)", ":has(.y)", "section:not(:empty)", ":scope"]);
  const chain = () => { let s = simple(); for (let i = r(3); i > 0; i--) s += pick([" ", " > ", " + ", " ~ ", ">"]) + simple(); return s; };
  const browser = await chromium.launch(); const page = await browser.newPage();
  let bad = 0, hits = 0, asked = 0;
  for (let k = 0; k < 60; k++) {
    const html = `<html><head></head><body>${tree(3)}</body></html>`.replace(/ n(?=[ >])/g, () => ` data-n="${asked++}"`);
    const sels = Array.from({ length: 150 }, () => [chain(), ...(r(4) ? [] : [chain()])].join(", "));
    await page.setContent(html);
    const read = `(sels, at) => { const all = [...document.querySelectorAll("[data-n]")], from = all[at]; return sels.map(s => [
      [...document.querySelectorAll(s)].map(n => n.getAttribute("data-n")).join(), [...from.querySelectorAll(s)].map(n => n.getAttribute("data-n")).join(), from.closest(s) ? from.closest(s).getAttribute("data-n") || "" : "none"]); }`;
    const doc = miniDocument(html); const all = doc.querySelectorAll("[data-n]"), at = r(all.length);
    const want = await page.evaluate(`(${read})(${JSON.stringify(sels)}, ${at})`) as string[][];
    const n = (x: MiniNode) => x.getAttribute("data-n") ?? "";
    sels.forEach((s, i) => {
      const from = all[at]!, c = from.closest(s);
      const got = [doc.querySelectorAll(s).map(n).join(), from.querySelectorAll(s).map(n).join(), c ? n(c) : "none"];
      if (want[i]![0]) hits++;
      if (JSON.stringify(got) !== JSON.stringify(want[i]) && bad++ < 12) console.log("DIFF", s, "\n want", want[i], "\n got ", got);
    });
  }
  await browser.close();
  expect(hits).toBeGreaterThan(5000);
  expect(bad).toBe(0);
}, 90000);

// One script for both: it changes the page and lists what it finds.
const FORM = `<html><head></head><body><main><form id="f"><input type="radio" name="r" id="r1" value="a" checked><input type="radio" name="r" id="r2" value="b"><input type="checkbox" id="c1" checked><input type="TEXT" id="t1" DATA-Up="Q">
  <select id="s"><option value="v" id="o1">v</option><option value="w" id="o2">w</option></select><select id="s2"><option id="o3">x</option><option id="o4" selected>y</option></select><button id="b1" disabled>x</button><p id="p1" class="cold\u00a0hot">x</p></form>
  <input type="radio" name="r" id="r3" checked><fieldset id="fs" disabled><legend id="l"><button id="b2">x</button></legend><button id="b3">x</button><input id="t2"></fieldset><svg id="g" viewBox="0 0 1 1"><path id="pa"></path></svg><i id="1a" data-v="1" class="a:b"></i></main></body></html>`;
const STEPS = ["", 'el("r2").checked = true', 'el("r1").checked = true; el("c1").checked = false', 'el("s").value = "w"; el("s2").value = "x"', 'el("b1").disabled = false; el("t1").disabled = true', 'el("fs").disabled = false',
  'el("b2").focus()', 'el("t2").focus()', 'el("t2").setAttribute("disabled", ""); el("p1").className = "hot\\u00a0cold"', 'el("b3").removeAttribute("disabled"); el("p1").classList.add("hot")', 'el("s").value = "none"',
  'el("p1").innerHTML = "<b id=n CLASS=hot>1</b>"', 'el("1a").setAttribute("data-v", "2 1")', 'el("p1").className = "hot\\tcold"', 'el("o1").selected = true', 'el("s").selectedIndex = 1; el("s2").selectedIndex = 0', 'el("g").innerHTML = "<path id=pb pathLength=1>"; el("c1").checked = true',
  'const c = el("c1").cloneNode(true); c.setAttribute("id", "c2"); el("p1").appendChild(c); el("fs").disabled = true'];
const ASK = ["[name=r]:checked", ":checked", "option:checked", "select option:not(:checked)", ":disabled", ":enabled", "[disabled]", "main :not(:disabled)", ":focus", ".hot", ".cold", "[type=text]", "[TYPE=Text]", "[type^=te]", "[data-up]", "[DATA-UP=Q]", "[data-up=q]",
  "svg[viewBox]", "[viewBox] path", "#\\31 a", "[data-v='1']", ".a\\:b", "[data-v~='1']", "form input:enabled", "#b1:enabled, #b3:enabled", "fieldset:disabled button:enabled", "[pathLength]", "#b1, p::after", "form:has(#b1) ~ p::before , #b3"];
const REFUSED = ["p:not(> b)", ":constructor", ":toString", "[data-v=1]", "#1a", ".1a", "p >", "> p", "p,", "", "p::nothing(", "p[", ":nth-child(1 of > b)", "p..x", "[a:b]", "p::after b", "p:not(::after)", "p:has(::before)", "p::after.x", "p::nothing"];
it("follows the state of a page as Chrome does, and takes no selector that Chrome refuses", async () => {
  const run = `const el = id => document.getElementById(id), ids = [];
    for (const step of steps) { new Function("el", step)(el); ids.push(ask.map(s => s + " = " + [...document.querySelectorAll(s)].map(n => n.id || n.getAttribute("id")).join())); }
    const taken = refused.filter(s => { try { document.querySelector(s); return true; } catch { return false; } });
    return { ids, taken };`;
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.setContent(FORM);
  const want = await page.evaluate(`new Function("document", "steps", "ask", "refused", ${JSON.stringify(run)})(document, ${JSON.stringify(STEPS)}, ${JSON.stringify(ASK)}, ${JSON.stringify(REFUSED)})`) as { ids: string[][]; taken: string[] };
  await browser.close();
  const got = new Function("document", "steps", "ask", "refused", run)(miniDocument(FORM), STEPS, ASK, REFUSED);
  expect(want.taken).toEqual([]);
  expect(got).toEqual(want);
  for (const [i, s] of ASK.entries()) if (s !== "[data-up=q]") expect(want.ids.some(step => !step[i]!.endsWith(" = ")), s + " finds something").toBe(true);
}, 60000);
