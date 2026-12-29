import { describe, expect, it } from "vitest";
import { button, type Tab } from "./helpers/t39-stage";
import { at, check, edit, entry, fixture, name, part, same, settle, show, textField } from "./helpers/dyn-t359-a";
import { visible } from "./helpers/dyn-t359-b";
import { addText, history } from "./helpers/dyn-t359-e";
import { add, design, mapped, refresh, row, type Trial } from "./helpers/dyn-t371-a";
import * as bar from "./helpers/dyn-t359-b";
import { picture } from "./helpers/cms-design";

async function offerValues(p: Tab, change?: [number,string]) {
  await part(p, "choice");
  const link = button(entry(p), /Answers table/i);
  if (await link.isVisible()) await link.click();
  else await at(p, '[data-outline-view="part-answers-table"]').click();
  const table = at(p, '[data-insp-entry="part-answers-table"]');
  await table.waitFor();
  const values = [];
  for (const [i,label] of ["Car","Train"].entries()) {
    const row = visible(table, "[data-choice-row]").nth(i);
    const field = at(row, '[data-choice-field="label"]');
    same("answer", await field.inputValue(), label);
    await field.click(); await settle(p);
    const value = table.locator("[data-p02-offer-value]");
    await show(p, value);
    const box = at(table, "[data-p02-offer-value]");
    if (change?.[0] === i) { await box.fill(change[1]); await box.blur(); await settle(p); }
    // An empty override sends the answer's own saved value.
    values.push(await box.inputValue() || label.toLowerCase());
  }
  return values;
}

async function saveName(t: Trial) {
  await edit(t.p, { name: "Pond" }); await t.confirm();
  same("saved name", [await name(t.p).inputValue(), t.section().section_name], ["Pond","Pond"]);
}

for (const width of [390,1280]) describe(width + "px", () => {
  it("T371-longest-save-bar Design save-bar " + width, async () => {
    const s = await bar.stage();
    try {
      const t = await bar.fixture(s,width,false);
      const { p, mine, a } = t;
      const issues: unknown[] = [];
      const state = async (which: string, plant = false) => {
        for (const f of await design(p, "save-bar" + which, plant)) issues.push({which,...f});
      };
      await state("-open");
      const card = await bar.part(p,true);
      const corners = visible(card,'input[aria-label="Corners"]');
      await corners.fill("999"); await corners.press("Tab");
      await bar.line(card,"Reset").first().waitFor();
      const limit = Number(await name(p).getAttribute("maxlength")) || 120;
      const title = "Morning plan for the longest walk around the lake after sunrise ".repeat(Math.ceil(limit/63)).slice(0,limit).trimEnd();
      await bar.edit(p,title,true);
      await state("",true);
      await visible(p,bar.top+" .builder-context > summary").click();
      await state("-menu"); await p.keyboard.press("Escape");
      a.way = "refused"; await bar.answer(p,mine,bar.NO); await state("-refused");
      await bar.otherWindow(s,t.url,width,bar.ready,mine,q => bar.edit(q,"Pond",true),q => bar.answer(q,mine));
      await bar.answer(p,mine,bar.CLASH); await state("-conflict");
      same("long name stays",await name(p).inputValue(),title);
      for (const w of width===390 ? [390,641,768,900,1024] : [1280]) {
        await p.setViewportSize({width:w,height:w===390?844:900}); await bar.toTop(bar.save(p));
        const warning = bar.line(p,bar.CLASH);
        const n = await bar.lineCount(warning);
        if (n > (w<900?2:1)) issues.push({w,n});
        for (const item of [warning,bar.save(p),name(p),visible(p,".studio-unsaved")]) {
          const cut = await bar.notWhole(item);
          if (cut) issues.push({w,cut});
        }
      }
      await p.setViewportSize({width,height:width===390?844:900});
      await bar.reload(t,"Pond","Water");
      await bar.edit(p,"Stream"); a.way = "late";
      try {
        await bar.press(t); await expect.poll(() => a.asked.at(-1)?.status).toBe(200);
        await bar.edit(p,"Creek"); await state("-during");
      } finally { a.release(); }
      await at(p,"#lg-section-save:enabled").waitFor();
      a.way = "lost"; await bar.answer(p,mine,bar.LOST); await state("-lost");
      await bar.press(t); same("retry",await bar.stands(bar.line(p,bar.SAVED),15000),"");
      await bar.feedback(p,bar.SAVED); await state("-saved"); await bar.reload(t,"Pond","Creek");
      same("Design save-bar " + width,issues,[]);
      console.log("CASE T371-longest-save-bar " + width + " RIGHT: save-bar and planted faults");
    } catch (error) {
      console.log("CASE T371-longest-save-bar " + width + " RED: " + String(error)); throw error;
    } finally { await s.close(); }
  }, 180000);

  row("T371.2-1", width, "Undo Car keeps the value Train sends", mapped, async t => {
    const { p, s } = t;
    const maps = () => {
      const rows = s.db.prepare("SELECT output_value_map_json FROM leadgen_section_answer_maps WHERE section_id=? AND question_id='choice'").all(t.section().id);
      same("one mapped offer", rows.length, 1);
      return JSON.parse(rows[0]!.output_value_map_json || "null") ?? {};
    };
    const sent = () => { const map = maps(); return [map.car ?? "car", map.train ?? "train"]; };
    same("no overrides", maps(), {});
    const original = await offerValues(p);
    same("initial offer values", original, ["car","train"]);
    await offerValues(p,[0,"drive"]); await t.confirm();
    same("Car saved alone", sent(), ["drive","train"]);
    await t.other(async q => {
      same("other reads Car", (await offerValues(q))[0], "drive");
      await offerValues(q,[1,"ride"]);
    });
    const both = ["drive","ride"];
    same("both stored", sent(), both);
    await saveName(t);
    same("both after saving name", [await offerValues(p),sent()], [both,both]);
    await history(p,"Undo");
    const shown = await offerValues(p);
    await picture(p, "T371.2-1");
    same("Undo has not written yet", sent(), both);
    await t.confirm();
    const stored = sent();
    await refresh(p);
    const after = await offerValues(p);
    const expected = [original[0],"ride"], sentAfter = ["car","ride"];
    same("Undo, Save, reload", [shown,stored,after,sent()], [expected,sentAfter,expected,sentAfter]);
  });

  row("T371.2-2", width, "Undo Add keeps the other window’s text inside the card", fixture, async t => {
    const { p } = t;
    const cards = () => t.parts().filter(x => x.type === "CardPanel");
    const stored = () => cards().map(x => (x.children ?? []).map((c: { props: { text: string } }) => c.props.text));
    same("before Add", cards(), []);
    await part(p,"choice"); await add(p,"card"); await t.confirm();
    same("one added card", cards().length, 1);
    const id = cards()[0]!.question_id;
    const card = '[data-outline-qid="' + id + '"]';
    const expected = [["Forest"]];
    await t.other(async q => {
      await at(q, card + " > [data-outline-row]").waitFor();
      await addText(q);
      const forest = visible(q, "[data-outline-qid] > [data-outline-row]").filter({ hasText: "Forest" });
      await forest.hover();
      await at(forest.locator(".."), ".studio-outline-tools > details > summary").click();
      await at(q, "select[data-outline-move-into]").selectOption(id);
      await settle(q);
    }, async q => same("text inside in other editor", await shown(q), expected));
    same("other stored text inside", stored(), expected);
    async function shown(q: Tab) {
      const inside = visible(q,card + " + ul [data-outline-qid] > [data-outline-row]");
      if (await inside.count() !== 1) return { layers: await visible(q,"[data-outline-qid] > [data-outline-row]").allInnerTexts() };
      await inside.first().click(); await settle(q);
      check(await textField(q).isVisible(), "text in card", await entry(q).innerText());
      return [[await textField(q).inputValue()]];
    }
    await saveName(t);
    same("taken over after name", [await shown(p),stored()], [expected,expected]);
    await history(p,"Undo");
    const local = await shown(p);
    await picture(p, "T371.2-2");
    same("card and text visible after Undo", local, expected);
    same("Undo has not written yet", stored(), expected);
    // The card matches storage. Only the section name can still differ.
    const dirty = await name(p).inputValue() !== t.section().section_name;
    same("unsaved indicator after Undo", await bar.dot(p, dirty), "");
    if (await bar.save(p).isEnabled()) {
      if (dirty) await t.confirm();
      else {
        const before = t.a.asked.length;
        await bar.save(p).click();
        same("clean Save stays clean", await bar.dot(p, false), "");
        if (t.a.asked.length > before) {
          same("clean Save response", await bar.stands(bar.line(p, bar.SAVED)), "");
          await bar.feedback(p, bar.SAVED);
        }
      }
    }
    const saved = stored();
    await refresh(p);
    same("card after Undo, Save and reload", [local,saved,await shown(p),stored()], [expected,expected,expected,expected]);
  });
});
