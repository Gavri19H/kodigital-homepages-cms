// T267, the design of the refusal on What it sends at 390 and 1280: red only for LINE and its place. What the page's old look
// breaks is printed (T267 MARK) and noted in BROKEN.md, never expected, so that the order that repairs it doesn't turn this red.
import type { Page } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { drawn, heard, inWorld, look, NAME, OFFER, plantLine, PRESS, settle, T, told, WIDTHS, type Here, type Place } from "./helpers/dyn-t253";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const RULES = ["Layout", "Minimal", "One place", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
const PICTURES = [["lead-offer-sends", "b"], ["state-top", "a"], ["state-edge", "b"]] as const satisfies readonly (readonly [string, Place])[];

/** What the shared reader doesn't know: the order of the top bar, where Save stands, the CMS's five lists on top (after T259's `more`). */
const more = (p: Page) => p.evaluate(`(() => {
  const out = [], root = document.querySelector("[data-builder]"); if (!root) return [{ rule: "SET-UP", says: "no [data-builder]" }];
  const seen = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim();
  const all = [...root.querySelectorAll("*")].filter(seen), at = e => e.getBoundingClientRect(), px = n => Math.round(n);
  const name = all.find(e => own(e).includes(${JSON.stringify(OFFER)}) && !e.matches("option,td") && !e.closest("table,select")), back = all.find(e => e.matches("a,button") && /^[‹←]/.test(e.innerText.trim())), save = all.find(e => e.matches("[data-insp-host-save]"));
  if (!name) out.push({ rule: "Layout", says: "the offer's name isn't on the page" }); if (!back) out.push({ rule: "Layout", says: "no ‹ on the page" });
  if (name && back && at(back).left > at(name).left) out.push({ rule: "Layout", says: "‹ starts at " + px(at(back).left) + " px, behind the name at " + px(at(name).left) + " px" });
  if (!save) out.push({ rule: "Layout", says: "no Save on the page" });
  else if (name && Math.abs(at(save).top - at(name).top) > 60) out.push({ rule: "Layout", says: "Save stands " + px(at(save).top - at(name).top) + " px from the name, not in the same bar" });
  if (save && scrollY === 0 && at(save).top > innerHeight) out.push({ rule: "Clear", says: "Save starts at " + px(at(save).top) + " px in a window of " + innerHeight + ": it must be searched" });
  const tabs = all.filter(e => e.matches("a") && ["Offers", "Sections", "Funnels", "Auction", "Product offers"].includes(e.innerText.trim())), rows = new Set(tabs.map(e => px(at(e).top))).size;
  if (rows > 1) out.push({ rule: "Phone and computer", says: "the CMS's lists on top stand in " + rows + " rows" });
  return out; })()`) as Promise<Finding[]>;
const read = async (p: Page): Promise<Finding[]> => [...await more(p), ...twice(await labels(p, "[data-builder]")), ...await judge(p, { root: "[data-builder]", tables: true, panelSpacing: true, fits: true })];

/** The window's height so that Save a new version stands at its lower edge before the press. */
async function toEdge(h: Here): Promise<string> {
  const p = h.p, width = p.viewportSize()!.width, b = p.locator(PRESS.b).filter({ visible: true }).first(); let gap = NaN;
  await b.scrollIntoViewIfNeeded();
  for (let i = 0; i < 6; i++) {
    const at = (await b.boundingBox())!, high = p.viewportSize()!.height; gap = high - at.y - at.height;
    if (gap >= 0 && gap <= 4) return "";
    await p.setViewportSize({ width, height: Math.max(260, Math.ceil(high - gap + 2)) }); await settle(p);
  }
  return `Save a new version ends ${gap} px above the window's lower edge`;
}

const PLANT: Record<typeof RULES[number], string> = {
  "Layout": `document.querySelectorAll("[data-insp-host-save]").forEach(e => e.remove())`,
  "Minimal": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", '<div style="height:1800px">.</div>')`,
  "One place": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", "<label>Planted twice</label><label>Planted twice</label>")`,
  "Words": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", "<p>This is a planted sentence with far more than twelve words, so that the reader has to say something about it</p>")`,
  "Controls": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", '<input type="file">')`,
  "Look": `document.querySelector("[data-insp-host-save]").style.cssText = "background:#ff69b4;font-size:17px"`,
  "Clear": `scrollTo(0, 0); document.querySelector("[data-insp-host-save]").style.cssText = "position:relative;top:3000px"`,
  "Phone and computer": `document.querySelector("[data-builder]").insertAdjacentHTML("beforeend", '<div style="width:2000px">wide</div>')`,
};

describe.skipIf(!hasSqlite)("T267 the refusal's design", () => {
  const real = new Set<string>();
  afterEach(() => { vi.restoreAllMocks(); });

  for (const width of WIDTHS) for (const [name, place] of PICTURES) it(`design ${name} at ${width}`, async () => {
    let found: Finding[] = [];
    try {
      await run(`T267 design ${name}, ${NAME[place]} at ${width}`, async c => {
        await inWorld(width, async (w, h) => {
          const high = h.p.viewportSize()!.height;
          await h.type("Here"); await w.there(); const before = (await look(h.p)).said;
          if (name === "state-edge") c.is("set-up: the lower edge", await toEdge(h), "");
          const got = await h.press(PRESS[place]), l = await look(h.p);
          c.note(`${got.says}; window ${l.height}; ${told(l)}; ${l.font.slice(0, 30)} ${l.size} ${l.weight} ${l.colour}; ground ${l.ground || "none"}`);
          c.is("LINE", heard(l, place, before), []); c.is("LINE as drawn", await drawn(h.p, l, place, width), []);
          if (name === "state-edge") { await h.p.setViewportSize({ width, height: high }); await h.p.locator(PRESS.b).filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "center" })); await settle(h.p); }
          c.is("the picture", await picture(h.p, name).then(() => "", e => String(e.message)), "");
          found = await read(h.p);
        });
      });
    } finally { // printed after the shop has closed: before that, a page's console is shut
      for (const rule of [...RULES, "SET-UP"]) {
        const says = [...new Set(found.filter(f => f.rule === rule).map(f => f.says.replace(/\s+/g, " ")))];
        if (rule !== "SET-UP" || says.length) console.log(`T267 MARK | ${name} | ${width} | ${rule} | ${says.length} | ${says.slice(0, 4).join(" ;; ").slice(0, 420)}`);
        if (says.length && !real.has(rule)) { real.add(rule); noteBreak(rule, `${name} at ${width}, the real page, nothing planted`, says[0]!.slice(0, 200)); }
      }
      const rest = [...new Set(found.map(f => f.rule))].filter(r => r !== "SET-UP" && !(RULES as readonly string[]).includes(r));
      if (rest.length) console.log(`T267 MARK other rules: ${rest.join(", ")}`);
    }
  }, T);

  it("design planted: LINE pink, 17 px, lower, with a ground, past the window, covered", () => run("T267 design planted LINE", async c => {
    await inWorld(1280, async (_w, h) => {
      await plantLine(h.p); await settle(h.p);
      const red = async () => drawn(h.p, await look(h.p), "b", 1280), good = await red();
      c.note(`a right LINE: ${told(await look(h.p))}`); c.is("a right LINE put there", good, []);
      // !important: the CMS's own rule for alerts is stronger than a plain style, so a plain plant would change nothing.
      for (const [what, css, says] of [["pink", "color:#ff69b4!important", /^colour/], ["17 px", "font-size:17px!important", /17px/], ["30 px lower", "margin-top:30px!important", /not under/], ["a ground", "background:#fdecea!important", /^a ground/],
        ["past the window", "left:1100px", /whole/], ["covered", "", /whole.*covered/]] as const) {
        await h.p.evaluate(`(() => { const e = document.getElementById("planted"); e.dataset.was = e.style.cssText; e.style.cssText += ";" + ${JSON.stringify(css)};
          if (${JSON.stringify(what)} === "covered") { const r = e.getBoundingClientRect(); document.body.insertAdjacentHTML("beforeend", '<div id="cover" style="position:fixed;z-index:99999;background:#fff;left:' + (r.left - 5) + 'px;top:' + (r.top - 5) + 'px;width:' + (r.width + 10) + 'px;height:' + (r.height + 10) + 'px"></div>'); } })()`);
        const got = await red(); c.note(`${what}: ${(got.find(t => says.test(t)) ?? "not heard").slice(0, 120)}`); c.ok(`${what} isn't heard`, got.some(t => says.test(t)), got);
        await h.p.evaluate(`(() => { const e = document.getElementById("planted"); e.style.cssText = e.dataset.was; document.getElementById("cover")?.remove(); })()`);
        c.is(`${what} taken out again`, await red(), []);
      }
    });
  }), T);

  it("design marks planted where the real page shows none", async () => {
    const print: string[] = [], deaf: string[] = [];
    await inWorld(1280, async (_w, h) => {
      const before = await read(h.p);
      for (const rule of [...RULES].reverse()) if (!real.has(rule)) { // Layout last: its plant takes Save away
        await h.p.evaluate(PLANT[rule]);
        const red = (await read(h.p)).find(f => f.rule === rule && !before.some(b => b.rule === rule && b.says === f.says));
        if (red) { noteBreak(rule, "PLANTED on What it sends at 1280, the real pages show no red", red.says); print.push(`${rule}: ${red.says.slice(0, 100)}`); } else deaf.push(rule);
      }
    });
    console.log("T267 MARK planted | " + (print.join(" ;; ") || "none needed") + (deaf.length ? " | NOT HEARD " + deaf.join(", ") : ""));
    expect(deaf).toEqual([]);
  }, T);
});
