import * as S941 from "./helpers/s941";
// T335.4. One press saves once: Row width of Button. Counted on the wire: every PATCH of this section the page sends.
import { afterAll, describe, it } from "vitest";
import { exactWait } from "./helpers/page-ready";
import { answers, dot, gone, line, pressAndHear } from "./helpers/dyn-t308-pieces";
import { changes, choose, closeAll, look, mine, N, near, open, part, press, readRow, reload, save, seen, stored, tell, toStyle, type Ed, type One, type Width, type World } from "./helpers/dyn-t335-late";

const LOST = "Save not confirmed. Try again.", REFUSED = "Not saved. Try again.", W = /\.(?:width|width_in_row|row_width|basis)$/;
type Wire = Awaited<ReturnType<typeof answers>>;
afterAll(closeAll, 60_000);
for (const width of [390, 1280] as Width[]) describe(width + "px", () => {
  const row = (n: string, body: (at: { w: World; one: One; p: Ed; a: Wire; picks: string[] }, red: string[]) => Promise<void>) => it(`T335.4 ${n} button ${width}`, () => tell(`T335.4 ${n} button ${width}`, async red => {
    const { w, one } = await part("part-button"); let a!: Wire;
    const p = await open(w, one, width, async t => { a = await answers(w.s, t, mine(one)); });
    try { const now = (await readRow(p, "w")).picked; await body({ w, one, p, a, picks: ["Small", "Medium", "Large"].filter(x => x !== now) }, red); }
    finally { a?.release(); await p.context().close(); }
  }), 190_000);
  const say = (red: string[], what: string, s: string) => { if (s) red.push(what + ": " + s); };
  const wire = (a: Wire) => N(a.asked.map(x => [x.way, x.status, x.match]));
  const hear = (p: Ed, one: One, words: string) => pressAndHear(p, p.locator("#lg-section-save"), mine(one), line(p, words));

  row("line 0", async ({ w, one, p }) => { // the way: row, canvas, Save, visitor
    console.log("row", width, N(await readRow(p, "w")), "save", await p.locator("#lg-section-save").filter({ visible: true }).count(), "visitor", (await seen(w, one, width)).width);
  });
  for (const way of ["right", "late"] as const) row("line 1 " + (way === "right" ? "quick" : "late"), async ({ one, p, a, picks }, red) => {
    await choose(p, "w", picks[0]!); say(red, "dot after the pick", await dot(p, true));
    if (way === "right") say(red, "Saved.", await hear(p, one, "Saved."));
    else {
      // Arm before the click (including Save for all). Stop in the page only
      // when the held PATCH reaches it, so releasing the route leaves no gap.
      await p.evaluate(id => {
        const w = globalThis as any, send = w.fetch;
        const watch = new w.MutationObserver(() => {
          const status = w.document.querySelector("[data-insp-save-status]");
          if (status?.textContent.trim() === "Saved." && status.checkVisibility({ checkVisibilityCSS: true }))
            w.sessionStorage.setItem("earlySaved", "yes");
        });
        watch.observe(w.document.body, { subtree: true, attributes: true, childList: true, characterData: true });
        w.fetch = (url: string, init: any) => {
          const answer = send.call(w, url, init);
          if (init?.method !== "PATCH" || !new w.URL(url, w.location.href).pathname.endsWith("/sections/" + id)) return answer;
          return answer.then((reply: any) => {
            watch.disconnect();
            w.fetch = send;
            return reply;
          });
        };
      }, one.id);
      a.way = "late"; await press(p, () => a.asked.length);
      for (let i = 0; i < 150 && !a.asked[0]?.status; i++) await exactWait(p, 40);
      if (a.asked[0]?.status !== 200) throw Error("no stored PATCH to hold");
      await exactWait(p, 1500); // Cover the full first second even on a fast store, independent of network rest.
      if (await line(p, "Saved.").count()) red.push("Saved. stands before the answer");
      await S941.slow("late"); S941.said("late");
      a.alive(); a.release(); await line(p, "Saved.").waitFor({ timeout: 8000 }).catch(() => red.push("no Saved."));
      if (await p.evaluate("sessionStorage.getItem('earlySaved')")) red.push("Saved. appeared while the answer was held");
    }
    say(red, "dot after Saved.", await dot(p, false)); await p.waitForTimeout(1500);
    if (a.asked.length !== 1 || a.asked[0]!.status !== 200) red.push("one press sent " + wire(a));
  });
  row("line 2", async ({ w, one, p, a, picks }, red) => {
    const was = await stored(w, one); await choose(p, "w", picks[0]!); a.way = "lost"; say(red, "lost", await hear(p, one, LOST)); say(red, "dot", await dot(p, true));
    const lost = a.asked.length; if (lost !== 1) red.push("the lost press sent " + wire(a));
    const kept = await stored(w, one); if (!changes(was, kept).length) throw Error("the lost save was not stored");
    // 0e457cae7e confirms the lost write by reading its stored revision before the next PATCH.
    const previous = a.asked[0]!;
    const sequence: string[] = [];
    p.on("response", response => {
      const url = new URL(response.url());
      if (url.pathname !== previous.path) return;
      const method = response.request().method();
      if (method === "GET" && url.search === "?look_view=1" || method === "PATCH")
        sequence.push(method + " " + response.status());
    });
    await toStyle(p, one); await choose(p, "w", picks[1]!); await press(p, () => a.asked.length);
    await line(p, "Saved.").waitFor({ timeout: 10_000 }).catch(() => red.push("no Saved.")); await p.waitForTimeout(1500);
    const next = a.asked[1];
    if (a.asked.length !== 2 || sequence.slice(0, 2).join() !== "GET 200,PATCH 200" ||
        !next?.match || next.match === previous.match || next.body === previous.body)
      red.push("expected a read-back and one new revision, saw " + N(sequence) + wire(a));
    say(red, "dot after Saved.", await dot(p, false));
    const d = changes(kept, await stored(w, one)); if (d.length !== 1 || !W.test(d[0]!.split(" ")[0]!)) red.push("stored " + N(d));
  });
  row("line 3", async ({ w, one, p, a, picks }, red) => {
    const was = await stored(w, one);
    await choose(p, "w", picks[0]!); a.way = "lost"; say(red, "lost", await hear(p, one, LOST));
    await toStyle(p, one); await choose(p, "w", picks[1]!); await press(p, () => a.asked.length); await line(p, "Saved.").waitFor({ timeout: 10_000 });
    await reload(p); await toStyle(p, one); const r = await readRow(p, "w"); if (r.picked !== picks[1]) red.push(picks[1] + " saved, after the reload " + r.picked);
    const own = changes(was, await stored(w, one)).filter(x => !x.endsWith("→undefined"));
    if (own.length !== 1 || !W.test(own[0]!.split(" ")[0]!)) red.push("not stored once " + N(own));
    for (const at of [390, 1280] as Width[]) { const c = await look(p, one, at), v = await seen(w, one, at); if (!near(c.width, v.width)) red.push(`${at}: canvas ${c.width}, visitor ${v.width}`); }
  });
  row("leave alone refused", async ({ w, one, p, a, picks }, red) => {
    const was = N(await stored(w, one)); await choose(p, "w", picks[0]!); a.way = "refused"; say(red, "refused", await hear(p, one, REFUSED));
    if ((await readRow(p, "w")).picked !== picks[0]) red.push("the pick is lost"); say(red, "dot", await dot(p, true));
    if (N(await stored(w, one)) !== was) red.push("stored though refused"); if (a.asked.length !== 1) red.push("sent " + wire(a));
    say(red, "second press", await hear(p, one, "Saved.")); await p.waitForTimeout(1200); if (a.asked.length !== 2) red.push("second press sent " + wire(a));
  });
  row("leave alone no connection", async ({ w, one, p, a, picks }, red) => {
    const was = N(await stored(w, one)); let cut = 0; await choose(p, "w", picks[0]!);
    const at = (u: URL) => u.pathname.endsWith("/sections/" + one.id), off = (r: any) => { if (r.request().method() === "PATCH") cut++; return r.abort("internetdisconnected"); };
    await p.route(at, off); await press(p, () => cut); await line(p, LOST).waitFor({ timeout: 10_000 }).catch(() => red.push("not said: " + LOST));
    await p.waitForTimeout(1500); if (cut !== 1) red.push("one press tried " + cut + " saves"); if (!await line(p, LOST).count()) red.push("the line went by itself");
    if ((await readRow(p, "w")).picked !== picks[0]) red.push("the pick is lost"); say(red, "dot", await dot(p, true)); if (N(await stored(w, one)) !== was) red.push("stored without a connection");
    await p.unroute(at, off); say(red, "with the connection back", await hear(p, one, "Saved.")); say(red, "line gone", await gone(line(p, LOST))); await p.waitForTimeout(1200);
    if (a.asked.length !== 1) red.push("with the connection back sent " + wire(a));
  });
  row("leave alone second window", async ({ w, one, p, a, picks }, red) => {
    await choose(p, "w", picks[0]!); a.way = "lost"; say(red, "lost", await hear(p, one, LOST));
    const other = await open(w, one); try { await choose(other, "w", "Full"); await save(other); } finally { await other.context().close(); }
    const theirs = await stored(w, one); await toStyle(p, one); await choose(p, "w", picks[1]!); await press(p, () => a.asked.length); await p.waitForTimeout(3000);
    const d = changes(theirs, await stored(w, one)); if (d.length) red.push("the other window's section was overwritten " + N(d) + " " + wire(a));
    if (await line(p, "Saved.").count()) red.push("Saved. stands though nothing of this window was stored"); say(red, "dot", await dot(p, true));
    console.log("second window", width, wire(a), N(await p.locator("[data-insp-save-status],[role=alert]").filter({ visible: true }).allInnerTexts()).slice(0, 300));
  });
});
