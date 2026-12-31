import { describe, expect, it } from "vitest";
import { API, editSection, next, put, SECTIONS, type Tab } from "./helpers/t39-stage";
import { answerBox, answers, at, check, choices, edit, entry, line, lost, mark, name, openAt, otherWindow,
  ready, same, save, saved, settle, show, stands, tab } from "./helpers/dyn-t359-a";
import { answer, CLASH, NO, stage, visible } from "./helpers/dyn-t359-b";
import { history } from "./helpers/dyn-t359-e";
import { add, refresh, retry, row, travel, watchFeedback, type Trial } from "./helpers/dyn-t371-a";
import { picture } from "./helpers/cms-design";

const stored = (t: Trial) => t.parts().find(x => x.question_id === "choice")!.choices;
async function labels(p: Tab) {
  await choices(p);
  return visible(entry(p), '[data-choice-field="label"]').evaluateAll((es: any[]) => es.map(e => String(e.value)));
}
async function firstValue(p: Tab, set?: string) {
  await answerBox(p, 0).click(); await settle(p);
  const box = entry(p).locator('[data-choice-field="value"]').first();
  await show(p, box);
  if (set) { await box.fill(set); await box.blur(); await settle(p); }
  return box.inputValue();
}
async function changeCount(p: Tab, adding: boolean) {
  const area = adding ? entry(p) : visible(entry(p), "[data-choice-row]").first();
  const action = area.getByRole("button", { name: adding ? /^(?:\+\s*)?Add choice$/ : "Remove", exact: true }).filter({ visible: true });
  await action.click(); await settle(p);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  row("T371.1-10", width, "restore Car beside a new answer", s => travel(s, 2), async t => {
    const { p } = t, store = () => stored(t).map((x: { label: string }) => x.label);
    const original = ["Car", "Train"], mine = ["Bus", "Train"], theirs = [...mine, "Boat"], both = [...original, "Boat"];
    same("initial", [await labels(p), store()], [original, original]);
    await edit(p, { car: "Bus" }); await t.lose("after");
    same("first Save reached storage", store(), mine);
    await t.other(async q => {
      same("other window sees Bus", await labels(q), mine);
      await changeCount(q, true); await answerBox(q, 2).fill("Boat"); await answerBox(q, 2).blur();
    });
    same("other window added Boat", store(), theirs);
    const answersThere = stored(t);
    await edit(p, { car: "Car" }); await mark(p);
    same("typed back before Save", await answerBox(p, 0).inputValue(), "Car");
    const message = await retry(p), shown = await labels(p), after = store();
    if (message === CLASH) same("no answer overwritten", stored(t), answersThere);
    await picture(p, "T371.1-10"); await refresh(p);
    const seen = { message, shown, after, reload: await labels(p), stored: store() };
    console.log("T371.1-10", width, JSON.stringify(seen));
    const ok = message === saved, want = ok ? both : theirs;
    same("restore Car or warn", seen, { message: ok ? saved : CLASH, shown: ok ? both : ["Car", ...shown.slice(1)],
      after: want, reload: want, stored: want });
  });

  it("T371.1-11 " + width + " late create followed by 429 and Save", async () => {
    const s = await stage(), path = API + "/sections";
    const create = (m: string, u: string) => m === "POST" && u === path;
    let p!: Tab, a!: Awaited<ReturnType<typeof answers>>, release!: () => void;
    const gate = new Promise<void>(done => { release = done; });
    try {
      const existing = await s.section("Existing", [next()]);
      const rows = () => s.db.prepare("SELECT public_id, section_name FROM leadgen_sections WHERE public_id <> ?").all(existing);
      const fault = () => a.asked.length === 1 ? new Response("{", { status: 200, headers: {
        "content-type": "application/json", "content-length": "256", "x-test-cut": "1"
      } }) : Response.json({ error: "rate_limited" }, { status: 429 });
      p = await openAt(s, SECTIONS + "/new", width, "#lg-section-save", async q => { a = await answers(s, q, create, fault); });
      await name(p).fill("Lake");
      await p.getByRole("textbox", { name: "Title", exact: true }).filter({ visible: true }).first().fill("Travel");
      await put(p, "Activity", "Quote funnel"); await put(p, "Vertical", "finance"); await add(p, "button");
      const field = (q: Tab) => at(q, '[data-insp-control="part-button/content/label"] :is(input,textarea)');
      await tab(p, "Content"); await field(p).fill("Next"); await mark(p);
      const first = p.waitForRequest(r => create(r.method(), new URL(r.url()).pathname));
      a.way = "refused"; await answer(p, create, lost);
      const held = await first, headers = await held.allHeaders();
      same("first create still in flight", rows(), []);
      const reads: [string, number][] = [];
      p.on("response", r => {
        const u = new URL(r.url());
        if (r.request().method() === "GET" && u.pathname.startsWith(path + "/")) reads.push([u.pathname, r.status()]);
      });
      await p.route(u => u.pathname === path, async route => {
        if (route.request().method() === "POST") await gate;
        await route.fallback();
      });
      const second = p.waitForRequest(r => create(r.method(), new URL(r.url()).pathname), { timeout: 15000 });
      a.way = "refused"; await save(p).click(); await second;
      const created = await s.ask(path, { method: "POST", headers, body: held.postData() });
      check(created.ok && rows().length === 1, "late create", [created.status, await created.text(), rows()]);
      const id = rows()[0]!.public_id, url = path + "/" + id;
      const store = () => s.stored(id).filter(x => x.type === "ContinueButton").map(x => x.props.label);
      const select = async (q: Tab) => {
        const key = s.stored(id).find(x => x.type === "ContinueButton")!.question_id;
        await at(q, '[data-outline-qid="' + key + '"] > [data-outline-row]').click();
        await tab(q, "Content"); return field(q).inputValue();
      };
      const patch = (m: string, u: string) => m === "PATCH" && u === url;
      check(reads.some(([u, status]) => u === url && status === 404), "retry read found nothing", reads);
      same("late Save stored Next", store(), ["Next"]);
      await otherWindow(s, editSection(id), width, ready, patch, async q => {
        same("fresh button", await select(q), "Next"); await field(q).fill("Go ahead"); await mark(q);
      }, q => answer(q, patch));
      same("second window saved", store(), ["Go ahead"]);
      release();
      await expect.poll(() => a.asked[1]?.status).toBe(429);
      same("retry refused", await stands(line(p, NO)), "");
      same("429 left their button", store(), ["Go ahead"]);
      const messages = await watchFeedback(p);
      await save(p).click();
      await expect.poll(() => messages.some(m => !/(…|\.\.\.)$/.test(m)), { timeout: 15000 }).toBe(true);
      await p.waitForLoadState("load"); await at(p, ready).waitFor(); await settle(p);
      const message = messages.at(-1), shown = message === saved ? await select(p) : undefined;
      const seen = { message, shown, stored: store(), rows: rows() };
      console.log("T371.1-11", width, JSON.stringify({ reads, messages, seen }));
      await picture(p, "T371.1-11");
      same("one section keeps their button", seen, { message: message === saved ? saved : CLASH,
        shown: message === saved ? "Go ahead" : undefined, stored: ["Go ahead"], rows: [{ public_id: id, section_name: "Lake" }] });
      console.log("CASE T371.1-11 " + width + " RIGHT: " + message);
    } catch (error) {
      if (p) await picture(p, "T371.1-11-failure");
      console.log("CASE T371.1-11 " + width + " RED: " + String(error)); throw error;
    } finally { release(); await s.close(); }
  }, 120000);

  row("T371.2-6", width, "Undo respects Train reusing deleted Car's value", s => travel(s, 2), async t => {
    const { p } = t, store = () => stored(t).map((x: { label: string; value: string }) => [x.label, x.value]);
    const mine = [["Car", "road"], ["Train", "train"]], theirs = [["Train", "road"]];
    const state = async () => [await labels(p), await firstValue(p), store()];
    const want = [["Train"], "road", theirs];
    same("initial", await state(), [["Car", "Train"], "car", [["Car", "car"], ["Train", "train"]]]);
    await firstValue(p, "road"); await t.confirm();
    same("Car saved here", store(), mine);
    await t.other(async q => {
      same("other window sees road", [await labels(q), await firstValue(q)], [["Car", "Train"], "road"]);
      await changeCount(q, false); same("Train remains", await labels(q), ["Train"]);
      await firstValue(q, "road");
    });
    same("other window saved Train alone", store(), theirs);
    await edit(p, { name: "Pond" }); await t.confirm();
    same("after name Save", [t.section().section_name, await state()], ["Pond", want]);
    await history(p, "Undo");
    const undo = await state(); await picture(p, "T371.2-6");
    if (await save(p).isEnabled()) {
      const before = t.a.asked.length;
      await save(p).click(); await mark(p, false);
      if (t.a.asked.length > before) same("Save after Undo", await stands(line(p, saved)), "");
    }
    const after = await state(); await refresh(p);
    const seen = { undo, after, reload: await state() };
    console.log("T371.2-6", width, JSON.stringify(seen));
    same("Train keeps road", seen, { undo: want, after: want, reload: want });
  });
});
