import { afterEach, describe, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { board, enter, hit, js, openMenu, startWorld, there, type World } from "./helpers/dyn-t133-page";
let w: World;
afterEach(async () => { await w?.close(); });
const say = (...a: unknown[]) => process.stdout.write("SEE " + a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" ") + "\n");
for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`first look ${width}`, { timeout: 120_000 }, async () => {
    w = await startWorld(width); const before = w.store(); await enter(w); await picture(w.page, "screens-funnel");
    say("columns", await board(w), "stored nothing", w.store() === before, "writes", w.writes, "page", await there(w.page));
    say("quote", w.quoteRow(), "version", w.version("West")); await openMenu(w); say("menu", await js(w.page, "T133.lines()")); await picture(w.page, "screens-actions");
    await enter(w); say("head", await js(w.page, "T133.head('West').innerText"));
    for (const what of ["Default|Custom", "Template", "A/B.*", "Preview"]) { await enter(w); const opened: string[] = [], on = (p: any) => opened.push(p.url()); w.page.context().on("page", on);
      try { await hit(w.page, `T133.press(/^(${what.replace("/", "\\/")})/, T133.head('West'))[0]`, what); await w.page.waitForTimeout(2500); say(what, w.page.url(), "tabs", w.page.context().pages().map(p => p.url()), "chosen", await js(w.page, "T133.chosen()"), "reads", (await there(w.page)).slice(0, 700)); await picture(w.page, "look-" + what.slice(0, 1).toLowerCase()).catch(() => {});
        if (opened.length) { const p = w.page.context().pages().at(-1)!; await p.waitForTimeout(2000); for (const f of p.frames()) say("frame", f.url(), (await f.evaluate("document.body.innerText") as string).slice(0, 300)); await p.close(); } } catch (e) { say(what, (e as Error).message.slice(0, 500)); }
      w.page.context().off("page", on); }
  });
});
