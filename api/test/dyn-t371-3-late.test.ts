import { describe, expect, it } from "vitest";
import { API, editSection, next, put, SECTIONS, type Tab } from "./helpers/t39-stage";
import { answerBox, answers, at, check, choices, edit, fixture, lost, mark, name, openAt,
  otherWindow, ready, same, save, saved, settle, tab } from "./helpers/dyn-t359-a";
import { answer, CLASH, stage } from "./helpers/dyn-t359-b";
import { addText, order } from "./helpers/dyn-t359-e";
import { add, refresh, retry, row, watchFeedback } from "./helpers/dyn-t371-a";
import { picture } from "./helpers/cms-design";

for (const width of [390, 1280]) describe(width + "px", () => {
  row("T371.1-7", width, "restore Car after a lost reply and a new part", fixture, async t => {
    const { p, parts } = t;
    const store = () => ({
      label: parts().find(x => x.question_id === "choice")!.choices[0].label,
      added: parts().filter(x => x.type === "TextBlock" && x.props.text === "Forest").length
    });
    const shown = async () => {
      await choices(p);
      return { label: await answerBox(p, 0).inputValue(), added: (await order(p)).filter(x => x[1] === "Forest").length };
    };
    await edit(p, { car: "Bus" }); await t.lose("after");
    same("first Save reached storage", store(), { label: "Bus", added: 0 });
    await t.other(async q => {
      await choices(q); same("fresh answer", await answerBox(q, 0).inputValue(), "Bus");
      await addText(q);
    });
    const theirs = { label: "Bus", added: 1 }, both = { label: "Car", added: 1 };
    same("other window added Forest", store(), theirs);
    await edit(p, { car: "Car" }); await mark(p);
    const message = await retry(p), local = await shown(), stored = store();
    await picture(p, "T371.1-7");
    await refresh(p);
    const seen = { message, local, stored, reload: await shown(), after: store() };
    const want = message === saved ? both : theirs;
    same("retry beside new part", seen, {
      message: message === saved ? saved : CLASH, local: message === saved ? both : { ...local, label: "Car" },
      stored: want, reload: want, after: want
    });
  });

  it("T371.1-8 " + width + " first create arrives between retry read and create", async () => {
    const s = await stage(), path = API + "/sections";
    const create = (m: string, u: string) => m === "POST" && u === path;
    let p!: Tab, a!: Awaited<ReturnType<typeof answers>>;
    try {
      const existing = await s.section("Existing", [next()]);
      const rows = () => s.db.prepare("SELECT public_id, section_name FROM leadgen_sections WHERE public_id <> ?").all(existing);
      const cut = () => new Response("{", { status: 200, headers: {
        "content-type": "application/json", "content-length": "256", "x-test-cut": "1"
      } });
      p = await openAt(s, SECTIONS + "/new", width, "#lg-section-save", async q => { a = await answers(s, q, create, cut); });
      await name(p).fill("Lake");
      await p.getByRole("textbox", { name: "Title", exact: true }).filter({ visible: true }).first().fill("Travel");
      await put(p, "Activity", "quote_funnel"); await put(p, "Vertical", "finance"); await add(p, "button");
      const field = (q: Tab) => at(q, '[data-insp-control="part-button/content/label"] :is(input,textarea)');
      await tab(p, "Content"); await field(p).fill("Next"); await mark(p);
      const first = p.waitForRequest(r => create(r.method(), new URL(r.url()).pathname));
      a.way = "refused"; await answer(p, create, lost);
      const held = await first, headers = await held.allHeaders();
      same("first create still in flight", rows(), []);

      // Stop only this tab's second POST, after its real read and before the store sees it.
      const reads: [string, number][] = [];
      p.on("response", r => {
        const u = new URL(r.url());
        if (r.request().method() === "GET" && u.pathname.startsWith(path + "/")) reads.push([u.pathname, r.status()]);
      });
      let release!: () => void;
      const gate = new Promise<void>(done => { release = done; });
      await p.route(u => u.pathname === path, async route => {
        if (route.request().method() === "POST") await gate;
        await route.fallback();
      });
      const messages = await watchFeedback(p), dialogs = p.asked.length;
      const second = p.waitForRequest(r => create(r.method(), new URL(r.url()).pathname), { timeout: 15000 });
      await save(p).click(); await second;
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
      try {
        check(reads.some(([u, status]) => u === url && status === 404), "retry read found nothing", reads);
        await otherWindow(s, editSection(id), width, ready, patch, async q => {
          same("fresh button", await select(q), "Next"); await field(q).fill("Go ahead"); await mark(q);
        }, q => answer(q, patch));
        same("second window saved", store(), ["Go ahead"]);
      } finally { release(); }
      await expect.poll(() => a.asked[1]?.status, { timeout: 15000 }).toBeGreaterThan(0);
      await expect.poll(() => p.asked.length > dialogs || messages.some(m => !/(…|\.\.\.)$/.test(m)),
        { timeout: 15000 }).toBe(true);
      await p.waitForLoadState("load"); await at(p, ready).waitFor(); await settle(p);
      const afterRetry = store();
      await name(p).fill("Lake view"); await mark(p);
      const message = await retry(p), stored = store(), sections = rows();
      await picture(p, "T371.1-8");
      if (!p.url().includes(id)) await p.goto(editSection(id));
      await refresh(p);
      const seen = { message, afterRetry, stored, sections, label: await select(p), name: await name(p).inputValue(),
        after: store(), rows: rows() };
      const title = message === saved ? "Lake view" : "Lake", one = [{ public_id: id, section_name: title }];
      console.log("T371.1-8 " + width, JSON.stringify({ reads, messages, dialogs: p.asked, seen }));
      same("retry and rename preserve their button", seen, {
        message: message === saved ? saved : CLASH, afterRetry: ["Go ahead"], stored: ["Go ahead"], sections: one,
        label: "Go ahead", name: title, after: ["Go ahead"], rows: one
      });
      console.log("CASE T371.1-8 " + width + " RIGHT: " + message);
    } catch (error) {
      if (p) await picture(p, "T371.1-8-failure");
      console.log("CASE T371.1-8 " + width + " RED: " + String(error)); throw error;
    } finally { await s.close(); }
  }, 120000);
});
