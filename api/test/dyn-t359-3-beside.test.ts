import { describe, it } from "vitest";
import { seen, type Stage, type Tab } from "./helpers/t39-stage";
import { picture } from "./helpers/cms-design";
import {
  answers, answerBox, at, check, choices, dot, edit, fixture, line, lost, mark, name,
  openAt, otherWindow, part, ready, same, save, saved, settle, stands, textField
} from "./helpers/dyn-t359-a";
import { answer, CLASH, stage } from "./helpers/dyn-t359-b";
import { mapping, offer } from "./helpers/dyn-t359-c";
import { addText, duplicate, goal, highlight, history, order, style } from "./helpers/dyn-t359-e";

async function open(s: Stage, width: number, no: number, move = false) {
  const alpha = no === 17 ? await offer(s) : undefined;
  const { id, url, path } = no === 18 ? await highlight(s) : await fixture(s);
  const mine = (m: string, u: string) => m === "PATCH" && u === path;
  let a!: Awaited<ReturnType<typeof answers>>;
  const p = await openAt(s, url, width, ready, async page => { a = await answers(s, page, mine); });
  const log: unknown[] = [], messages: string[] = [];
  const watch = (page: Tab, who: string) => page.on("response", r => {
    if (new URL(r.url()).pathname === path) log.push([who, r.request().method(), r.status()]);
  });
  watch(p, "here");
  await p.exposeFunction("recordSectionLine", (text: string) => messages.push(text));
  await p.evaluate(`(() => {
    const root = document.querySelector("[data-section-feedback]");
    new MutationObserver(() => {
      const text = root.innerText.trim();
      if (text) window.recordSectionLine(text);
    }).observe(root, {attributes:true,childList:true,subtree:true,characterData:true});
  })()`);
  const section = () => s.db.prepare("SELECT id,section_name FROM leadgen_sections WHERE public_id=?").get(id);
  const parts = () => s.stored(id);
  const other = async (change: (q: Tab) => Promise<void>) => {
    await otherWindow(s, url, width, ready, mine, async q => {
      log.push("other opened"); watch(q, "other"); await change(q); await mark(q);
    }, q => answer(q, mine));
    log.push("other " + saved);
  };
  const press = async (msg = saved) => {
    await mark(p); await answer(p, mine, msg); log.push(msg);
    if (msg === lost) check(a.asked[0]?.match && a.asked[0].status === 200, "conditional write", a.asked);
  };
  const trial = { s, p, a, parts, section, log, width, alpha, other, press, judged: false };
  // Only a demonstrated difference from the requested outcome counts as RED.
  const judge = (label: string, got: unknown, want: unknown) => {
    log.push({ label, got }); trial.judged = true; same(label, got, want); trial.judged = false;
  };
  const cycle = async (read: (q: Tab, undo: boolean) => Promise<[unknown, unknown]>) => {
    const got = [], want = [];
    for (const action of ["Undo", "Redo"] as const) {
      await history(p, action);
      log.push(action);
      await press();
      // Reload in a second editor so Redo still belongs to the original one.
      const q = action === "Undo" ? await openAt(s, url, width, ready) : p;
      try {
        await reload(q);
        const [actual, expected] = await read(q, action === "Undo");
        log.push({ action, actual }); got.push(actual); want.push(expected);
        if (JSON.stringify(actual) !== JSON.stringify(expected)) await picture(q, "T359.1-" + no + (move ? "-move-" : "-") + action);
      } finally { if (q !== p) await q.context().close(); }
    }
    return { got, want };
  };
  const retry = async (expected = saved) => {
    await mark(p); await save(p).click();
    const problem = await stands(line(p, CLASH).or(line(p, expected)), 15000);
    const message = problem || await at(p, "[data-section-feedback]").innerText();
    const clean = await dot(p, false, 5000);
    const conflicts = [...messages, ...p.asked].filter(x => x !== expected && /another window/i.test(x));
    log.push({ message, messages: [...messages], dialogs: [...p.asked], clean });
    await picture(p, "T359.1-" + no + "-retry");
    return [message, clean, conflicts];
  };
  return { trial, judge, cycle, retry };
}
type Test = Awaited<ReturnType<typeof open>>;
async function reload(p: Tab) {
  await p.reload(); await at(p, ready).waitFor(); await settle(p);
}

async function duplicateThenChange({ trial: t, cycle }: Test, move: boolean) {
  const { p, parts, section, log, press, other } = t;
  const stored = () => parts().map(x => [x.question_id, x.type === "TextBlock" ? x.props.text : ""]);
  const before = stored();
  await duplicate(p); await press();
  const copied = stored();
  const added = copied.filter(([id]) => !before.some(([old]) => old === id));
  same("one duplicate", added.map(x => x[1]), ["Water"]);
  const copy = added[0]![0];
  await other(async q => {
    same("fresh editor", await order(q), copied);
    if (!move) return addText(q);
    await part(q, "choice");
    await at(q, '[data-studio-act="move-up"]').click(); await settle(q);
  });
  const both = stored();
  log.push({ copied, both });
  if (move) {
    const swapped = copied.slice();
    const index = copied.findIndex(([id]) => id === "choice");
    same("Address before Choice", copied[index - 1]?.[0], "address");
    swapped.splice(index - 1, 2, copied[index]!, copied[index - 1]!);
    same("Choice moved above Address", both, swapped);
  } else {
    same("one new part", both.filter(x => x[1] === "Forest").length, 1);
    same("other kept the duplicate", both.filter(x => x[1] !== "Forest"), copied);
  }
  await edit(p, { name: "Pond" }); await name(p).press("Tab"); await press();
  const merged = [section().section_name, stored()];
  log.push({ merged });
  const result = await cycle(async (q, undo) => {
    const expected = undo ? both.filter(([id]) => id !== copy) : both;
    return [[section().section_name, stored(), await name(q).inputValue(), await order(q)], ["Pond", expected, "Pond", expected]];
  });
  return { got: [merged, ...result.got], want: [["Pond", both], ...result.want] };
}

async function beside(test: Test) {
  const add = await duplicateThenChange(test, false);
  const { s, width, log } = test.trial;
  const second = await open(s, width, 16, true);
  log.push({ move: second.trial.log });
  const move = await duplicateThenChange(second, true);
  test.judge("Undo and Redo beside Add and Move", [add.got, move.got], [add.want, move.want]);
}

async function sendAs({ trial: t, judge, cycle }: Test) {
  const { s, p, parts, section, log, alpha, press, other } = t;
  const maps = () => s.db.prepare("SELECT offer_id,offer_payload_field_path FROM leadgen_section_answer_maps WHERE section_id=? AND internal_field='home_city'")
    .all(section().id);
  const stored = () => [parts().find(x => x.question_id === "body")!.props.text, maps()];
  const city = [{ offer_id: alpha, offer_payload_field_path: "data.city" }];
  await edit(p, { text: "River" }); await mark(p);
  await other(async q => {
    const before = await mapping(q), after = await mapping(q, true);
    log.push({ before, after });
    check(before.value !== after.value && after.value === "data.city", "picked City", after);
  });
  log.push({ other: stored() }); same("other mapped City", stored(), ["Water", city]);
  await press(); judge("merged", stored(), ["River", city]);
  const result = await cycle(async (q, undo) => {
    const text = undo ? "Water" : "River";
    await part(q, "body");
    const field = await textField(q).inputValue(), shown = await mapping(q);
    await at(q, '[data-inspector-map-key="home_city"]').scrollIntoViewIfNeeded();
    return [[stored(), field, shown.value], [[text, city], text, "data.city"]];
  });
  judge("Send as after Undo and Redo", result.got, result.want);
}

async function layout({ trial: t, judge, retry }: Test) {
  const { p, a, parts, log, press, other } = t;
  const stat = () => parts().find(x => x.question_id === "goal")!;
  const stored = () => [stat().props.label, stat().layout?.width, stat().layout?.align];
  same("empty layout", Object.keys(stat().layout ?? {}), []);
  await (await goal(p)).fill("Points"); a.way = "lost"; await press(lost);
  log.push({ first: stat() }); same("stored label only", stored(), ["Points", null, null]);
  await other(async q => {
    same("fresh label", await (await goal(q)).inputValue(), "Points");
    await style(q, "width", "Small");
  });
  log.push({ other: stat() }); same("other stored width", stored(), ["Points", "s", null]);
  same("local alignment", await style(p, "alignment", "Right"), "Right");
  const result = await retry(), after = stored();
  log.push({ after, part: stat() });
  await reload(p);
  const fields = [await (await goal(p)).inputValue(), await style(p, "width"), await style(p, "alignment")];
  judge("retry and reload", [result, after, fields], [[saved, "", []], ["Points", "s", "end"], ["Points", "Small", "Right"]]);
}

async function labels({ trial: t, judge, retry }: Test) {
  const { p, a, parts, log, press, other } = t;
  const stored = () => parts().find(x => x.question_id === "choice")!.choices.map((c: { label: string }) => c.label);
  await edit(p, { car: "Bus" }); a.way = "lost"; await press(lost);
  log.push({ first: stored() }); same("stored first label", stored(), ["Bus", "Train"]);
  await other(async q => {
    await choices(q); same("fresh label", await answerBox(q, 0).inputValue(), "Bus");
    await edit(q, { train: "Tram" });
  });
  const both = ["Bus", "Tram"];
  log.push({ other: stored() }); same("other label", stored(), both);
  // T366.1 After 2: the read confirms Bus and reports their Tram.
  const beside = "Saved. Another window made changes.";
  const result = await retry(beside);
  const after = stored(), writes = a.asked.map(r => r.status);
  log.push({ after, writes });
  await reload(p); await choices(p);
  const fields = await Promise.all([0, 1].map(i => answerBox(p, i).inputValue()));
  judge("retry and reload", [result, after, fields, writes], [[beside, "", []], both, both, [200]]);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  function row(no: number, run: (t: Test) => Promise<void>) {
    const id = "T359.1-" + no;
    it(id + " " + width, async () => {
      const prefix = "CASE " + id + " " + width;
      let s: Stage | undefined, t: Test | undefined;
      try {
        s = await stage(); t = await open(s, width, no); await run(t);
        console.log(prefix + " RIGHT: " + JSON.stringify(t.trial.log));
      } catch (e) {
        if (t) {
          const { p, log } = t.trial;
          await picture(p, id);
          log.push({ words: await seen(p), errors: p.said });
        }
        console.log(prefix + (t?.trial.judged ? " RED: " : " NOT HERE: ") + JSON.stringify([t?.trial.log, String(e)]));
        throw e;
      } finally { await s?.close(); }
    }, 240000);
  }
  row(16, beside);
  row(17, sendAs);
  row(18, layout);
  row(19, labels);
});
