import { expect, it } from "vitest";
import { breakIt, labels, noteBreak, twice } from "./helpers/cms-design";
import { mouseAway, only, open, withWorld } from "./helpers/dyn-t238-shop";

// The measurements behind the Design rows see a fault that is put in on purpose, rule by rule.
const probes: [string, string, string][] = [
  ["Words", "a five word label", "<label>Choose another name right here</label>"],
  ["Controls", "a native slider", "<input type=range>"],
  ["Look", "magenta words", "<div style='color:#ff00ff!important'>Lake</div>"],
  ["Minimal", "a common setting below the window", ""],
  ["Phone and computer", "one choice in two rows", "<div><button aria-pressed='false' style='display:block!important'>Up</button><button aria-pressed='true' style='display:block!important'>Down</button></div>"],
  ["Side panel", "a tab too many", "<button role=tab data-insp-tab-btn='Extra'>Extra</button>"],
];
for (const width of [390, 1280] as const) it(`${width}px Design breaks: every rule sees its planted fault [DESIGN.md]`, () => withWorld(async w => {
  const p = await open(w, "BUY", width); await only(p, ["More"]); await mouseAway(p);
  await p.evaluate(`[...document.querySelectorAll("[data-insp-root]")].find(e => e.checkVisibility()).setAttribute("data-t238", "")`);
  const root = "[data-t238]", at = `checkout-more ${width}`, missed: string[] = [];
  const region = { root, tabs: ["Content", "Style", "Animation", "Show when"], fits: ["Offer from", "Mode", "Show"] };
  for (const [rule, what, html] of probes) {
    const put = rule === "Minimal" ? `document.querySelector(${JSON.stringify(root)}).style.setProperty("margin-top", "2000px", "important")`
      : `{ const e = document.createElement("div"); e.id = "t238"; e.style.cssText = "position:fixed!important;left:0!important;top:0!important;width:210px!important;z-index:99999!important"; e.innerHTML = ${JSON.stringify(html)}; document.querySelector(${JSON.stringify(root)}).append(e); }`;
    const undo = rule === "Minimal" ? `document.querySelector(${JSON.stringify(root)}).style.removeProperty("margin-top")` : `document.querySelector("#t238")?.remove()`;
    if (!await breakIt(p, region, rule, `${at} ${what}`, put, undo)) missed.push(rule);
  }
  const own = async (rule: string, what: string, read: () => Promise<string[]>, put: string, undo: string) => {
    const old = await read(); await p.evaluate(put); const red = (await read()).find(one => !old.includes(one)); await p.evaluate(undo);
    if (red) noteBreak(rule, `${at} ${what}`, red); else missed.push(rule);
  };
  await own("One place", "a second Offer from", async () => twice(await labels(p, root)).map(f => f.says),
    `document.querySelector(${JSON.stringify(root)}).insertAdjacentHTML("beforeend", "<div id=t238><label>Twice here</label><label>Twice here</label></div>")`, `document.querySelector("#t238").remove()`);
  await own("Layout", "Save hidden", async () => await p.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).count() ? [] : ["no visible Save"],
    `[...document.querySelectorAll("button")].filter(e => e.textContent.trim() === "Save" && e.checkVisibility()).forEach(e => { e.dataset.t238Save = ""; e.style.setProperty("display", "none", "important"); })`,
    `document.querySelectorAll("[data-t238-save]").forEach(e => e.style.removeProperty("display"))`);
  // Canvas: nothing lies over the words of the part in the phone.
  const covers = () => p.evaluate(`(() => { const f = [...document.querySelectorAll("iframe")].find(e => e.checkVisibility() && e.contentDocument?.body.innerText.includes("Order summary")); if (!f) return ["no phone"];
    const d = f.contentDocument, e = [...d.querySelectorAll("*")].find(x => !x.children.length && x.textContent.trim() === "Order summary" && x.checkVisibility()); e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(), top = d.elementFromPoint(b.left + 5, b.top + b.height / 2);
    return top?.id === "t238-cover" ? ["Cover over Order summary"] : []; })()`) as Promise<string[]>;
  const phone = (js: string) => `(() => { const f = [...document.querySelectorAll("iframe")].find(e => e.checkVisibility() && e.contentDocument?.body.innerText.includes("Order summary")), d = f.contentDocument; ${js} })()`;
  expect(await covers()).toEqual([]);
  await own("Canvas", "a name over the part's words", covers, phone(`d.body.insertAdjacentHTML("beforeend", "<div id=t238-cover style='position:fixed;inset:0;z-index:2147483647;background:#fff'>Checkout</div>")`), phone(`d.querySelector("#t238-cover").remove()`));
  expect(missed).toEqual([]);
}), 120000);
