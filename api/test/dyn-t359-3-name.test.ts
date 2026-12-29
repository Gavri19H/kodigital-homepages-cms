import { describe, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { seen, type Tab } from "./helpers/t39-stage";
import {
  answerBox, answers, at, check, dot, edit, fixture, line, lost, mark, name, openAt,
  otherWindow, ready, reload, same, save, saved, stands
} from "./helpers/dyn-t359-a";
import { answer, CLASH, stage } from "./helpers/dyn-t359-b";

for (const width of [390, 1280]) describe(width + "px", () => {
  for (const kind of ["same", "other"]) {
    const label = "T359.1-15 " + kind;
    it(label + " " + width, async () => {
      const prefix = "CASE " + label + " " + width;
      const log: unknown[] = [], messages: string[] = [];
      let p: Tab | undefined, started = false;
      const s = await stage();
      try {
        const { id, url, path } = await fixture(s);
        const mine = (m: string, u: string) => m === "PATCH" && u === path;
        let a!: Awaited<ReturnType<typeof answers>>;
        p = await openAt(s, url, width, ready, async page => { a = await answers(s, page, mine); });
        p.on("request", r => {
          if (new URL(r.url()).pathname !== path) return;
          const body = r.postDataJSON();
          log.push(body ? ["here", r.method(), Object.keys(body), body.section_name] : ["here", r.method()]);
        });
        await p.exposeFunction("recordSectionLine", (text: string) => messages.push(text));
        await p.evaluate(`(() => {
          const root = document.querySelector("[data-section-feedback]");
          new MutationObserver(() => {
            const text = root.innerText.trim();
            if (text) window.recordSectionLine(text);
          }).observe(root, {attributes:true,childList:true,subtree:true,characterData:true});
        })()`);
        await edit(p, { name: "Pond" }); await mark(p);
        a.way = "lost"; await answer(p, mine, lost);
        const first = s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(id);
        log.push({ message: lost, stored: first.section_name });
        same("stored before losing the response", first.section_name, "Pond");
        check(a.asked[0]?.match && a.asked[0].status === 200, "conditional write", a.asked);
        await otherWindow(s, url, width, ready, mine, async q => {
          same("other window read the saved name", await name(q).inputValue(), "Pond");
          log.push(["other", "GET", "Pond"]);
          await edit(q, { car: "Bus" }); await mark(q);
        }, q => answer(q, mine));
        const bus = s.stored(id).find(x => x.question_id === "choice")!.choices[0].label;
        log.push(["other", "PATCH", saved, bus]);
        same("other window stored the answer", bus, "Bus");
        if (kind === "same") {
          await edit(p, { car: "Van" });
          same("local answer", await answerBox(p, 0).inputValue(), "Van");
        }
        await save(p).click();
        started = true;
        // T366.1 After 2: a confirmed name beside their answer reports both.
        const expected = kind === "same" ? CLASH : "Saved. Another window made changes.";
        const problem = await stands(line(p, expected), 15000);
        const message = problem || await at(p, "[data-section-feedback]").innerText();
        const row = s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(id);
        const stored = { name: row.section_name, car: s.stored(id).find(x => x.question_id === "choice")!.choices[0].label };
        const clean = kind === "other" ? await dot(p, false, 5000) : undefined;
        const unexpected = messages.filter(m => m !== lost && m !== message);
        log.push({ message, unexpected, dialogs: p.asked, clean, stored });
        await picture(p, "T359.1-15-" + kind);
        if (kind === "other") {
          await reload(p, { name: "Pond", car: "Bus" });
          log.push("reloaded Pond / Bus");
        }
        const writes = a.asked.map(r => ({ status: r.status, name: JSON.parse(r.body).section_name }));
        log.push({ writes });
        same("stored after retry", stored, { name: "Pond", car: "Bus" });
        same("feedback", message, expected);
        same("name sent only once", writes.filter(w => w.name !== undefined), [{ status: 200, name: "Pond" }]);
        if (kind === "other") {
          same("no further write", writes.length, 1);
          same("no conflict", [...messages, ...p.asked].filter(x => x !== expected && /another window/i.test(x)), []);
          same("no dot", clean, "");
        }
        console.log(prefix + " RIGHT: " + JSON.stringify(log));
      } catch (e) {
        if (p) {
          await picture(p, "T359.1-15-" + kind + "-failure");
          log.push({ words: await seen(p), errors: p.said });
        }
        console.log(prefix + (started ? " RED: " : " NOT HERE: ") + JSON.stringify([log, String(e)]));
        throw e;
      } finally { await s.close(); }
    }, 240000);
  }
});
