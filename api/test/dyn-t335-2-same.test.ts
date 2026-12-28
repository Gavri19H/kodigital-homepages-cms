// T335.2. Height on Add-on offer, Bar chart, Before / after, Story slides and Plan cards: the canvas follows the visitor's page.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, it, vi } from "vitest";
import { N, phone, picsDir, readRow, reload, js, style } from "./helpers/dyn-t308-page";
import { alone, amounts, apart, checkout, cut, inTurn, onCanvas, onPage, openPart, openVisitor, PARTS5, pick, restOf, sameAsBefore, save, served, SIZES, steps, stepsSeen, still, wordsOf, type Before, type Width } from "./helpers/dyn-t335-same";

vi.setConfig({ maxConcurrency: 2 }); // most of a trial is waiting for a page to stand still
const WIDTHS: Width[] = [390, 1280], short = (entry: string) => entry.slice(5);
const verdict = (red: string[]) => { if (red.length) throw Error(red.join("\n")); };
function keepBroken(line: string, width: Width) {
  const dir = picsDir(); if (!dir) return;
  const path = dir + "/BROKEN-2.md", old = existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(l => l && !l.includes(`| ${width} |`)) : [];
  writeFileSync(path, [...old, line].sort().join("\n") + "\n");
}

describe.concurrent("T335.2", () => {
  for (const entry of PARTS5) for (const width of WIDTHS) {
    it(`T335.2 line 1 ${short(entry)} ${width}: each size, canvas and visitor's page the same height`, () => alone(entry, async (w, one) => {
      const red: string[] = [], p = await openPart(w, one), v = await openVisitor(w, width);
      for (const size of await inTurn(p)) {
        await pick(p, one, size);
        const c = await onCanvas(p, one, width);
        const box = (await save(p, () => onPage(v, one, width)))!, why = apart(c, box);
        if (why) red.push(`${size} ${why}`);
        if (entry === "part-plan-cards" && size === "Large") {
          // The planted fault: the canvas part as high as the visitor's is right, 6 px lower is not.
          const set = (px: number) => js(p, `(()=>{const d=document.querySelector("${phone}").contentDocument,e=d.querySelector('[data-question-id="${one.q}"]');
            for(const x of [e,e.closest(".lg-el")??e])for(const k of ["height","min-height","max-height"])x.style.setProperty(k,"${px}px","important")})()`);
          await onCanvas(p, one, width);
          await set(box.height); const right = apart(await still(p, one, true), box);
          await set(box.height - 6); const says = apart(await still(p, one, true), box);
          if (right || !says) red.push(`the planted fault wasn't seen: same height "${right}", 6 px lower "${says}"`);
          else keepBroken(`T335.2 line 1 | ${width} | canvas part of Plan cards 6 px lower | red: ${says}`, width);
        }
      }
      verdict(red);
    }), 200_000);

    it(`T335.2 line 4 ${short(entry)} ${width}: after Save and reload the same choice, the canvas as high as before`, () => alone(entry, async (w, one) => {
      const red: string[] = [], p = await openPart(w, one);
      for (const size of ["Small", "Large"]) {
        await pick(p, one, size);
        const before = await onCanvas(p, one, width);
        await save(p); await reload(p); await style(p, one.q);
        const { picked } = await readRow(p, "h"), after = await onCanvas(p, one, width);
        if (picked !== size) red.push(`${size} saved, after the reload ${picked} is picked`);
        if (Math.abs(after.height - before.height) > 1) red.push(`${size} canvas ${before.height} before Save, ${after.height} after the reload`);
      }
      verdict(red);
    }), 200_000);
  }

  for (const width of WIDTHS) {
    it(`T335.2 line 2 addon-offer ${width}: Steps on top, Hidden and Shown, on canvas and visitor's page`, () => alone("part-addon-offer", async (w, one) => {
      const red: string[] = [], p = await openPart(w, one), v = await openVisitor(w, width), dir = picsDir();
      for (const name of ["Hidden", "Shown"] as const) {
        await steps(p, one, name);
        await onCanvas(p, one, width);
        const c = await stepsSeen(p, one, true, name === "Shown");
        if (dir && name === "Shown") await p.locator(phone).screenshot({ path: `${dir}/addon-canvas-${width}.png` });
        await save(p, () => onPage(v, one, width));
        const page = await stepsSeen(v, one, false, name === "Shown");
        if (dir && name === "Shown") await v.screenshot({ path: `${dir}/addon-visitor-${width}.png` });
        if (c) red.push(`${name}, canvas: ${c}`);
        if (page) red.push(`${name}, visitor: ${page}`);
      }
      verdict(red);
    }), 200_000);

    it(`T335.2 line 3 plan-cards ${width}: on Small every plan whole, the next part below`, () => alone("part-plan-cards", async (w, one) => {
      const red: string[] = [], p = await openPart(w, one), v = await openVisitor(w, width);
      await pick(p, one, "Small");
      const c = await onCanvas(p, one, width), onC = await cut(p, one, true);
      const box = (await save(p, () => onPage(v, one, width)))!, onV = await cut(v, one, false);
      if (onC) red.push(`canvas (${c.height}): ${onC}`);
      if (onV) red.push(`visitor (${box.height}): ${onV}`);
      if (picsDir()) console.log(`LINE3 ${width} canvas ${c.height} visitor ${box.height}`);
      verdict(red);
    }), 200_000);
  }

  for (const entry of PARTS5) {
    it(`T335.2 leave alone stored ${short(entry)} 390: the visitor's page of a part saved before, its slides, prices and amounts`, () => alone(entry, async (w, one) => {
      const v = await openVisitor(w, 390); let offer = "";
      const answer = checkout(one) ? v.waitForResponse(r => /\/l8\/offer$/.test(new URL(r.url()).pathname)).then(async r => { offer = amounts(await r.json()); }) : null;
      await Promise.all([answer, onPage(v, one, 390)]);
      const red = checkout(one) && !/=\d+/.test(offer) ? ["no amount in the offer's answer: " + offer] : [];
      const { raw, html, length } = await served(v, one);
      verdict([...red, ...sameAsBefore(entry, { html, length, words: await wordsOf(v, one), offer }, raw)]);
    }), 200_000);

    it(`T335.2 leave alone sizes ${short(entry)} 390 1280: the visitor's heights, content whole on Small, only the Height stored`, () => alone(entry, async (w, one) => {
      const red: string[] = [], tabs = await Promise.all(WIDTHS.map(x => openVisitor(w, x))), sizes: Before["sizes"] = {};
      const rest = await restOf(w, one), p = await openPart(w, one); let words = "";
      for (const size of await inTurn(p)) {
        await pick(p, one, size);
        const boxes = (await save(p, () => Promise.all(WIDTHS.map((x, i) => onPage(tabs[i]!, one, x)))))!;
        sizes[size] = [boxes[0]!.height, boxes[1]!.height];
        // Before / after keeps its picture at the height; the others grow with their content.
        if (size === "Small" && entry !== "part-beforeafter") for (const [i, x] of WIDTHS.entries()) { const why = await cut(tabs[i]!, one, false); if (why) red.push(`Small ${x} ${why}`); }
        const now = await wordsOf(tabs[0]!, one); words ||= now; if (words !== now) red.push(`${size}: the words are ${now}`);
      }
      if (N(Object.keys(sizes).sort()) !== N([...SIZES].sort())) red.push("sizes " + N(sizes));
      if (await restOf(w, one) !== rest) red.push("more than the Height was stored");
      verdict([...red, ...sameAsBefore(entry, { sizes })]);
    }), 200_000);
  }
});
