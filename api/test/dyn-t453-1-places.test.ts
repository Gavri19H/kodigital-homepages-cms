import { describe, it, beforeAll, afterAll } from "vitest";
import { world, headline, go, press, note, type World } from "./dyn-t230-page";
import * as board from "./helpers/dyn-t133-page";
import { design } from "./helpers/dyn-t229-design";
import { answer, noteWindows } from "./helpers/dyn-t229-question";
import { check, measure } from "./helpers/dyn-t453-screen";
import { EDITOR } from "./helpers/t02-nothing-lost";

const T = {timeout:120_000};
describe("piece 7", () => {
  for (const width of [390,1280]) {
    for (const [key, path, attr] of [
      ["T453.1-1 S0:ASK-AUCTIONS","auction","auction"],
      ["T453.1-7 S0:ASK-LISTS","quotes","quote"]
    ] as const) it(key + " " + width,T, () => check(path + " › Archive", async bad => {
      const w = await board.startWorld(width);
      try {
        const p = w.page;
        noteWindows(p);
        await p.goto(EDITOR + "/admin/leadgen/" + path);
        const id = attr === "auction" ? w.ids.Amber : w.quote;
        const archive = p.locator('[data-' + attr + '-archive="' + id + '"]').first();
        await archive.waitFor({state:"attached",timeout:4000});
        const menu = archive.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," lg-kebab ") or self::tr or self::details][1]');
        await menu.locator('.lg-kebab-btn:visible,summary:visible,button[aria-haspopup]:visible,button[aria-expanded]:visible').first().click({timeout:4000});
        await archive.click({timeout:4000});
        if (await measure(p,attr,width,bad)) {
          const buttons = await p.locator("dialog.studio-confirm[open] button").allInnerTexts();
          if (!buttons.includes("Archive")) bad.push("saw " + buttons + ", expected Archive");
          bad.push(await answer(p,"Cancel"));
          if (w.writes.length) bad.push("Cancel sent " + w.writes.map(x => x.path));
        }
      } finally { await w.close(); }
    }));

    it("T453.2-17 S0:NOTE-MAPS-FOLD " + width,T, () => check("Maps · Choose a task › Fix ›", async bad => {
      const zip = { type:"ZIPInputQuestion", question_id:"zip", question_key:"zip", internal_field:"zip", answer_type:"string", required:true,
        props:{label:"ZIP code",maps:{enabled:true,jobs:{}}} };
      const w = await world(width,{headline:"Tell us about you", parts:[headline({bind:"section_headline"}),go(),zip],pick:"title",straight:true});
      try {
        const {p} = w;
        await note(p,["Maps offline · Manual entry","Maps · Choose a task","Fix ›"]);
        await press(p,"Fix ›");
        const banner = p.locator("[data-maps-zero-job-banner]:visible").first();
        await banner.waitFor({timeout:4000});
        const seen = await p.evaluate(`(() => {
          const el = document.querySelector('[data-maps-zero-job-banner]'), box = el.getBoundingClientRect();
          const fold = el.closest('details') || el.parentElement;
          fold.setAttribute('data-t453-maps','');
          const s = getComputedStyle(el);
          return {shared:!!el.closest('.studio-note.is-warning'), text:el.innerText, color:s.color, bg:s.backgroundColor, size:s.fontSize,
            visible:box.top>=0 && box.bottom<=innerHeight && box.width>0, cut:el.scrollWidth>el.clientWidth+1,
            enabled:!!document.querySelector('[data-maps-enabled-toggle]:checked')};
        })()`) as {shared:boolean;text:string;color:string;bg:string;size:string;visible:boolean;cut:boolean;enabled:boolean};
        if (!seen.shared || !seen.enabled || !seen.visible || seen.cut || seen.size!=="11.5px" || seen.bg!=="rgb(251, 241, 220)" ||
            seen.color!=="rgb(138, 90, 0)" || !seen.text.trim() || seen.text.split(/\s+/).length>8)
          bad.push(JSON.stringify(seen) + ", expected ZIP's open Maps fold with a short T230 warning");
        bad.push(...await design(p,"t453-maps",width,{root:"[data-t453-maps]",fits:false}));
      } finally { await w.close(); }
    }));
  }
});

describe("piece 8", () => {
  for (const width of [390,1280]) describe(String(width), () => {
    let w: World;
    beforeAll(async () => {
      w = await world(width, { headline:"Tell us about you", parts:[headline({bind:"section_headline"}),go()],pick:"go",straight:true });
      noteWindows(w.p);
    },T.timeout);
    afterAll(async () => { await w?.close(); });
    it("T453.1-8 S0:ASK-LOOKS " + width,T, () => check("Continue › Style › Save this look › Soft twice",async bad => {
      const p = w.p;
      await press(p,"Style");
      const save = p.locator("[data-m01-save]").first();
      await save.waitFor({state:"attached",timeout:4000});
      for (let depth=0; depth<4 && !await save.isVisible(); depth++) {
        const fold = save.locator("xpath=ancestor::details[not(@open)]/summary").filter({visible:true}).first();
        await fold.click({timeout:3000});
      }
      async function name() {
        if (!await p.locator("[data-m01-name]:visible").count()) await save.click({timeout:4000});
        await p.locator("[data-m01-name]:visible").fill("Soft");
        await p.locator("[data-m01-save-confirm]:visible").click();
      }
      const writes: number[] = [];
      p.on("response", r => { if (r.request().method()==="POST" && /look/.test(r.url())) writes.push(r.status()); });
      await name();
      if (!await board.until(p, () => Promise.resolve(writes.includes(201)), Boolean,4000)) throw new Error("Soft not created, expected 201, saw " + writes);
      writes.length=0;
      await name();
      if (await measure(p,"soft",width,bad,{title:"Replace the saved look “Soft”?",line:"The old one is gone for good.",action:"Replace"})) {
        if (writes.length) bad.push("saved before confirmation");
        bad.push(await answer(p,"twice"));
        await board.until(p, () => Promise.resolve(writes.length), Boolean,4000);
        await p.waitForTimeout(500);
        if (String(writes)!=="201") bad.push("Replace twice sent " + writes + ", expected one 201");
        await w.reopen();
        await press(p,"Style");
        await p.locator("[data-m01-apply]").first().evaluate((el:any) => el.click());
        const options = p.locator("[data-m01-looks] option").filter({hasText:/^Soft$/});
        if (!await board.until(p, () => options.count(), n => n===1,4000)) bad.push("expected one Soft after reload");
      }
    }));
  });
});
