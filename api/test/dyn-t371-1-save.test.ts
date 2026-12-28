import { describe, expect, it } from "vitest";
import { API, editSection, next, put, SECTIONS, type Tab } from "./helpers/t39-stage";
import { answers, at, check, choices, dot, edit, entry, fixture, line, lost, mark, name, openAt, otherWindow,
  panelValues, part, ready, reload, same, save, saved, settle, show, tab } from "./helpers/dyn-t359-a";
import { answer, CLASH, stage, visible } from "./helpers/dyn-t359-b";
import { order } from "./helpers/dyn-t359-e";
import { add, refresh, retry, row, travel, watchFeedback, type Trial } from "./helpers/dyn-t371-a";
import { picture } from "./helpers/cms-design";

const labels = (p: Tab) => visible(entry(p), '[data-choice-field="label"]').evaluateAll((es: any[]) => es.map(e => e.value));
const question = (t: Trial) => t.parts().find(x => x.question_id === "choice")!;
const storedLabels = (t: Trial) => question(t).choices.map((x: {label: string}) => x.label);

async function conflict(t: Trial, key: string, read: (p: Tab) => Promise<unknown>, store: () => unknown, here: unknown, there: unknown) {
  const { p } = t;
  const message = await retry(p), dirty = await dot(p, true), local = await read(p), persisted = store();
  await picture(p, key);
  await refresh(p);
  same("retry, local edit, storage and reload", { message, dirty, local, persisted, reloaded: await read(p), store: store() },
    { message: CLASH, dirty: "", local: here, persisted: there, reloaded: there, store: there });
}

async function pair(p: Tab, set?: string[]) {
  await choices(p);
  const result = [await labels(p)];
  for (const [i, key] of ["value", "analytics_id"].entries()) {
    const box = entry(p).locator('[data-choice-field="' + key + '"]');
    await show(p, box);
    const field = box.filter({ visible: true }).first();
    if (set) { await field.fill(set[i]!); await field.blur(); await settle(p); }
    result.push([await field.inputValue()]);
  }
  return result;
}

const styleKeys = ["answers-per-row", "gap-between-answers"];
async function layout(p: Tab, set = -1) {
  await part(p, "choice"); await tab(p, "Style");
  const state: string[] = [];
  for (const [i, key] of styleKeys.entries()) {
    const id = "part-choice/style/" + key;
    const group = entry(p).locator('[data-insp-control="' + id + '"], [data-look-preset="' + id + '"]');
    await show(p, group.locator("button,select"));
    const list = at(group, "select"), pick = i ? "None" : "2";
    if (set === i) {
      if (await list.isVisible()) await list.selectOption({ label: pick });
      else await group.getByRole("button", { name: pick, exact: true }).filter({ visible: true }).first().click();
      await settle(p);
    }
    state.push(await list.isVisible() ? await list.evaluate((e: any) => e.selectedOptions[0].text.trim()) :
      (await visible(group, '[aria-pressed=true],[aria-checked=true]').allInnerTexts()).join(" ").trim());
  }
  return state;
}

for (const width of [390, 1280]) describe(width + "px", () => {
  row("T371.1-1", width, "two names, ordinary Save", fixture, async t => {
    const { p, section } = t;
    await edit(p, { name: "Pond" }); await mark(p);
    await t.other(q => edit(q, { name: "River" }));
    same("other name", section().section_name, "River");
    await conflict(t, "T371.1-1", q => name(q).inputValue(), () => section().section_name, "Pond", "River");
    check(t.a.asked[0]?.match, "conditional save", t.a.asked);
  });

  for (const answersOnly of [false, true]) {
    const key = answersOnly ? "T371.1-2b" : "T371.1-2a";
    row(key, width, "opposite moves of " + (answersOnly ? "Train" : "Choice"), travel, async t => {
      const before = answersOnly ? ["Car", "Train", "Boat"] : ["t_words1", "choice", "b_next1"];
      const [a,b,c] = before, here = [b,a,c], there = [a,c,b];
      const store = () => answersOnly ? storedLabels(t) : t.parts().map(x => x.question_id);
      const read = async (p: Tab) => {
        if (!answersOnly) return (await order(p)).map(x => x[0]);
        await choices(p); return labels(p);
      };
      const move = async (p: Tab, dir: "up" | "down") => {
        same("fresh order", await read(p), before);
        if (answersOnly) {
          const arrow = visible(entry(p), "[data-choice-row]").nth(1).locator('[data-choice-row-move="' + dir + '"]');
          await show(p, arrow); await arrow.click();
        } else {
          await part(p, "choice"); await at(p, '[data-studio-act="move-' + dir + '"]').click();
        }
        await settle(p); await mark(p);
        same("local move " + dir, await read(p), dir === "up" ? here : there);
      };
      await move(t.p, "up"); await t.lose("before"); same("lost before storage", store(), before);
      await t.other(q => move(q, "down")); same("other move saved", store(), there);
      await conflict(t, key, read, store, here, there);
    });
  }

  row("T371.1-3", width, "one answer, two identities", s => travel(s, 1), async t => {
    const store = () => {
      const xs = question(t).choices;
      return [storedLabels(t), ...["value","analytics_id"].map(k => xs.map((x: Record<string,string>) => x[k]))];
    };
    const here = [["Car"], ["road"], ["road_id"]], there = [["Car"], ["rail"], ["rail_id"]];
    same("local pair", await pair(t.p, ["road","road_id"]), here);
    await t.lose("before"); same("before storage", store(), [["Car"],["car"],["car"]]);
    await t.other(q => pair(q, ["rail","rail_id"]), async q => same("other panel", await pair(q), there));
    same("only the other pair", store(), there);
    await conflict(t, "T371.1-3", pair, store, here, there);
  });

  row("T371.1-4a", width, "inherited Columns and Gap", travel, async t => {
    const { p } = t;
    const store = (id = t.id) => {
      const choice = t.s.stored(id).find(x => x.question_id === "choice")!;
      return [choice.design_overrides?.columns, choice.look?.answer_list?.["place.gap"]];
    };
    const inherited = store();
    same("inherited Columns and Gap", inherited, [null,null]);
    const initial = await layout(p), local = await layout(p, 0);
    same("Columns only", local, ["2", initial[1]]);
    await t.lose("before"); same("still inherited", store(), inherited);
    await t.other(async q => same("Gap only", await layout(q, 1), [initial[0],"None"]),
      async q => same("Gap after Save", await layout(q), [initial[0],"None"]));
    same("only Gap stored", store(), [null,0]);
    // Compare the merged settings with the same two choices saved together in one window.
    const ref = await travel(t.s,3,"Reference"), mine = (m:string,u:string) => m==="PATCH" && u===ref.path;
    await otherWindow(t.s,ref.url,width,ready,mine,async q => {
      await layout(q,0); await layout(q,1); await mark(q);
    }, q => answer(q,mine));
    const both = store(ref.id);
    same("ordinary Save of both",both,[2,0]);
    const message = await retry(p), shown = await layout(p), stored = store(), clean = await dot(p,false);
    await picture(p, "T371.1-4a"); await refresh(p);
    same("combined", [message, shown, stored, clean, await layout(p), store()],
      [saved, ["2","None"], both, "", ["2","None"], both]);
  });

  row("T371.1-4b", width, "restore old name after stored reply lost", fixture, async t => {
    const { p, section } = t, want = { name: "Lake", car: "Bus" };
    await edit(p, { name: "Pond" }); await t.lose("after");
    same("name reached storage", section().section_name, "Pond");
    await t.other(async q => { same("fresh name", await name(q).inputValue(), "Pond"); await edit(q, { car: "Bus" }); });
    await edit(p, { name: "Lake" }); await mark(p);
    const message = await retry(p), stored = [section().section_name, storedLabels(t)];
    await choices(p);
    const shown = [await name(p).inputValue(), await labels(p)];
    await picture(p, "T371.1-4b");
    await refresh(p); await choices(p);
    const after = [await name(p).inputValue(), await labels(p)];
    const both = ["Lake",["Bus","Train"]];
    same("restored beside Bus", [message,shown,stored,after], [saved,both,both,both]);
    await panelValues(p,want);
  });

  row("T371.1-5", width, "Tram typed during Save, three warnings", fixture, async t => {
    const { p, a, mine } = t;
    await t.other(q => edit(q, { car: "Bus" }));
    await edit(p, { name: "Pond" }); await mark(p); a.way = "late";
    const heard = p.waitForResponse(r => mine(r.request().method(),new URL(r.url()).pathname));
    try {
      await save(p).click();
      await expect.poll(() => a.asked[0]?.status, {timeout:15000}).toBe(200);
      same("held reply", [t.section().section_name,storedLabels(t)], ["Pond",["Bus","Train"]]);
      await edit(p, { train: "Tram" });
    } finally { a.release(); await heard; }
    await at(p, "#lg-section-save:enabled").waitFor(); await mark(p);
    for (let i = 1; i <= 3; i++) {
      const previous = await line(p, CLASH).count();
      if (previous) await p.evaluate(`(() => {
        window.answered = false;
        new MutationObserver(() => window.answered = true).observe(document.querySelector("[data-section-feedback]"),
          { attributes:true, childList:true, subtree:true, characterData:true });
      })()`);
      const message = await retry(p);
      await choices(p);
      same("press " + i, [message, await labels(p), storedLabels(t), !previous || await p.evaluate("window.answered")],
        [CLASH, ["Car","Tram"], ["Bus","Train"], true]);
      await mark(p);
    }
    await picture(p, "T371.1-5"); await reload(p, { name: "Pond", car: "Bus" });
  });

  it("T371.1-6 " + width + " retry a new section after its reply was lost", async () => {
    const s = await stage(), create = (m: string, path: string) => m === "POST" && path === API + "/sections";
    let p!: Tab, a!: Awaited<ReturnType<typeof answers>>;
    try {
      await s.section("Existing",[next()]); // Supplies the Activity and Vertical options.
      p = await openAt(s, SECTIONS + "/new", width, "#lg-section-save", async q => { a = await answers(s,q,create); });
      await name(p).fill("Lake");
      await p.getByRole("textbox", {name:"Title", exact:true}).filter({ visible:true }).first().fill("Travel");
      await put(p,"Activity","quote_funnel"); await put(p,"Vertical","finance"); await add(p,"button");
      const field = (q: Tab) => at(q, '[data-insp-control="part-button/content/label"] :is(input,textarea)');
      await tab(p,"Content"); await field(p).fill("Next"); await mark(p);
      a.way = "lost"; await answer(p,create,lost);
      const ids = () => s.db.prepare("SELECT public_id, section_name FROM leadgen_sections WHERE section_name IN ('Lake', 'Lake view')").all();
      same("created once",ids().length,1);
      const id = ids()[0]!.public_id, path = API + "/sections/" + id;
      const store = () => s.stored(id).filter(x => x.type==="ContinueButton").map(x => x.props.label);
      same("new button",store(),["Next"]);
      const patch = (m:string,u:string) => m==="PATCH" && u===path;
      const select = async (q:Tab) => {
        const key = s.stored(id).find(x => x.type==="ContinueButton")!.question_id;
        await at(q,'[data-outline-qid="'+key+'"] > [data-outline-row]').click(); await tab(q,"Content"); return field(q).inputValue();
      };
      await otherWindow(s,editSection(id),width,ready,patch,async q => {
        same("fresh button",await select(q),"Next"); await field(q).fill("Go ahead"); await mark(q);
      }, q => answer(q,patch));
      same("second window",store(),["Go ahead"]);
      const feedback = async () => (await visible(p,"[data-section-feedback]").allInnerTexts()).join(" ").trim();
      const messages = await watchFeedback(p), dialogs = p.asked.length;
      let loaded = false, savedHere = false;
      p.on("load", () => { if (p.url().includes(id)) loaded = true; });
      await save(p).click();
      // The address can change before a reload, or the editor can finish in place.
      await expect.poll(async () => {
        if (loaded || p.asked.length > dialogs) return true;
        const last = messages.at(-1);
        if (last !== saved) return !!last && !/(…|\.\.\.)$/.test(last);
        savedHere = await dot(p,false,0) === "" && await feedback() === saved;
        return loaded || savedHere;
      }, {timeout:15000}).toBe(true);
      await p.waitForLoadState("load"); await at(p,ready).waitFor(); await settle(p);
      const message = await feedback() || p.asked.slice(dialogs).join(" ") || messages.at(-1) || "(no message after navigation)";
      console.log("T371.1-6 " + width, JSON.stringify({message, messages, dialogs:p.asked, address:p.url(), stored:store()}));
      await picture(p,"T371.1-6");
      same("other window survives retry " + message,store(),["Go ahead"]);
      same("only the original section after retry",ids(),[{public_id:id,section_name:"Lake"}]);
      // Exercise the recovered editor before a reload can give it the right ID.
      const renamed = savedHere || await feedback() === saved;
      if (renamed) {
        await name(p).fill("Lake view"); await mark(p);
        await answer(p,patch);
        same("renamed the same section once",ids(),[{public_id:id,section_name:"Lake view"}]);
        same("other window survives rename",store(),["Go ahead"]);
      }
      if (!p.url().includes(id)) await p.goto(editSection(id));
      await refresh(p);
      if (renamed) same("renamed section after reload",await name(p).inputValue(),"Lake view");
      same("other window survives reload " + message,[ids().length,await select(p),store()],[1,"Go ahead",["Go ahead"]]);
      console.log("CASE T371.1-6 " + width + " RIGHT: " + message);
    } catch (error) {
      if (p) await picture(p,"T371.1-6-failure");
      console.log("CASE T371.1-6 " + width + " RED: " + String(error)); throw error;
    } finally { await s.close(); }
  },120000);
});
