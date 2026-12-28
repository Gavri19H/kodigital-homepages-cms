// T320, the Save of a part's style, on Choice's exact card height: refused, lost, another window, pressed twice, left unsaved, copied.
import { afterAll, beforeAll, describe, it } from "vitest";
import { again, answers, both, isNumber, js, N, near, onCanvas, onPage, oneOwner, open, other, owners, pairOf, part, patchOf, pick, picsDir, pressSave, quiet, read, row, saveSection, says, screen, start, sure, turn, type, visitors, whole, type Ed, type World } from "./helpers/dyn-t320-2-size";
import type { One } from "./helpers/dyn-t308-page";
const T = 240_000, x = pairOf("Choice card height"), n = x.px[0], id = (k: number) => "T320-save-panel-" + k;
describe("T320 Save of a size", () => {
  let w: World; beforeAll(async () => { w = await start(["part-choice"]); }, 90_000); afterAll(async () => { await w?.close(); }, 15_000);
  const change = async (p: Ed) => { await pick(p, x, x.names[0]); await type(p, x, n); };
  const holds = (p: Ed) => sure(p, async () => isNumber(await read(p, x), n));
  /** The typed number is still in its box; a name picked beside it is said for itself. */
  const stays = async (p: Ed, red: (s: string) => void, when: string) => { const s = await holds(p); if (!s) return true; const r = await read(p, x), there = r.number === String(n); red(there ? `${when}: ${s}` : `the change is gone from the panel ${when}: ${s}`); return there; };
  /** Only words that were not on the page before Save count as an answer. */
  const fresh = (before: string, after: string) => { const had = new Set(before.split(" / ")); return after.split(" / ").filter(z => z && !had.has(z)).join(" / "); };
  const end = async (p: Ed, one: One, red: (s: string) => void) => { const why = oneOwner(await part(w, one), x); if (why) red("at the end " + why); else if (!owners(await part(w, one), x)[0]!.match(new RegExp("=" + n + "(px)?$"))) red("at the end stored " + owners(await part(w, one), x));
    await again(p, one); const s = await holds(p); if (s) red("after a reload: " + s); const v = await visitors(w, one, x); if (!near(v, [n, n])) red(`the visitor sees ${N(v)}, not ${n}`); };
  const settled = async (p: Ed, done: () => boolean) => { for (let i = 0; i < 80 && !done(); i++) await p.waitForTimeout(100); await p.waitForTimeout(1500); await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await quiet(p); };
  for (const [k, way, name] of [[1, "refused", "refused by the server"], [2, "lost", "the answer is lost, then Save again"]] as const)
    it.concurrent(`${id(k)} ${name}, at 390 and 1280`, () => turn(() => row(id(k), async (red, note) => {
      const one = await screen(w, x, "clean"); let a!: Awaited<ReturnType<typeof answers>>;
      const p = await open(w, one, async q => { a = await answers(w.s, q, patchOf(one)); }); try {
        await change(p); const words = await says(p); a.way = way; await pressSave(p); await settled(p, () => a.asked.length > 0); const said = fresh(words, await says(p)); note(`the page says "${said}"`);
        if (!said) red("nothing is said"); await stays(p, red, "after the answer");
        const kept = owners(await part(w, one), x); if (way === "refused" && kept.length) red("refused, yet stored " + kept);
        await pressSave(p); await settled(p, () => a.asked.length > 1); note(`then "${await says(p)}"`); if (a.asked.length < 2) red("Save again sent nothing"); note("answers " + a.asked.map(z => z.status)); await end(p, one, red);
      } finally { await p.context().close(); }
    })), T);
  it.concurrent(`${id(3)} another window saved in between, at 390 and 1280`, () => turn(() => row(id(3), async (red, note) => {
    const one = await screen(w, x, "clean"), p = await open(w, one), q = await open(w, one); try {
      const flat = async () => Object.fromEntries((JSON.parse(N(Object.entries(await part(w, one)))) as [string, unknown][]).map(([k, v]) => [k, N(v)])), before = await flat();
      const did = await other(q); await saveSection(q, one); const theirs = await part(w, one), keys = Object.entries(await flat()).filter(([k, v]) => before[k] !== v).map(([k]) => k); if (!keys.length) red("the other window saved nothing");
      await change(p); const words = await says(p); await pressSave(p); await settled(p, () => p.sent.some(z => patchOf(one)(z.method, z.path))); const said = fresh(words, await says(p)), now = await part(w, one), stored = owners(now, x);
      const weight = (c: any) => N([c.props?.choice_text?.emphasis, c.props?.choice_text?.weight, c.look]), lost = weight(now) !== weight(theirs) && !N(now.look ?? "").includes("weight"), panelHolds = await stays(p, red, "after Save"); if (picsDir()) await p.screenshot({ path: `${picsDir()}/save-panel-3.png` });
      note(`the other window: ${did} (${keys}); the page says "${said}"; stored ${stored.join(" + ") || "no size"}; answers ${p.sent.filter(z => patchOf(one)(z.method, z.path)).map(z => z.status)}`);
      if (lost) red("the other window's change is lost"); if (!stored.length && !said) red("not saved and nothing said"); if (!stored.length && !panelHolds) red("not saved and gone from the panel, lost"); if (stored.length > 1) red("stored " + stored);
    } finally { await q.context().close(); await p.context().close(); }
  })), T);
  it.concurrent(`${id(4)} pressed twice, at 390 and 1280`, () => turn(() => row(id(4), async (red, note) => {
    const one = await screen(w, x, "clean"), p = await open(w, one); try { await change(p); const mine = () => p.sent.filter(z => patchOf(one)(z.method, z.path)); await pressSave(p, true); await settled(p, () => mine().some(z => z.status > 0));
      note(`${mine().length} sent, answers ${mine().map(z => z.status)}, the page says "${await says(p)}"`); if (mine().some(z => z.status >= 400)) red("the second press was refused"); await end(p, one, red);
    } finally { await p.context().close(); }
  })), T);
  it.concurrent(`${id(5)} left with something unsaved, at 390 and 1280`, () => turn(() => row(id(5), async (red, note) => {
    const one = await screen(w, x, "clean"), p = await open(w, one); try { const asked: string[] = []; p.removeAllListeners("dialog"); p.on("dialog", d => { asked.push(d.type()); d.dismiss().catch(() => {}); });
      await change(p); const url = p.url(); await p.locator("a,button").filter({ hasText: /Sections$/ }).filter({ visible: true }).first().click({ noWaitAfter: true }); await p.waitForTimeout(2000);
      const said = await says(p); note(`asked ${asked.join() || "nothing"}, the page says "${said}"`); if (p.url() !== url) { red("left without a question"); return; } if (!asked.length && !/unsaved|leave|discard|save/i.test(said)) red("no question");
      await p.keyboard.press("Escape"); const s = await holds(p); if (s) red("stayed, but: " + s); const c = await both(z => onCanvas(p, one, x, z)); if (!near(c, [n, n])) red(`stayed, but the canvas draws ${N(c)}`); if (owners(await part(w, one), x).length) red("stored without Save"); await saveSection(p, one); await end(p, one, red);
    } finally { await p.context().close(); }
  })), T);
  it.concurrent(`${id(6)} a copied part and an A/B version keep it, at 390 and 1280`, () => turn(() => row(id(6), async (red, note) => {
    const one = await screen(w, x, "clean"), p = await open(w, one); try { await change(p);
      if (!await js<boolean>(p, `(()=>{const b=document.querySelector('[data-outline-qid="${one.q}"] [data-outline-act="duplicate"]')||document.querySelector('[data-outline-act="duplicate"]');b?.click();return !!b})()`)) throw Error("no Duplicate"); await quiet(p); await saveSection(p, one);
      const all = (await whole(w, one.id)).filter(c => c.type === "ButtonAnswerGroup"); if (all.length !== 2) red(`${all.length} Choice parts after Duplicate`); for (const c of all) { const why = oneOwner(c, x); if (why) red(`${c.question_id === one.q ? "first" : "copy"}: ${why}`); } note("stored " + all.map(c => owners(c, x)).join(" | "));
      const fork = await w.s.send("POST", `/variants/${one.variant}/fork`, { arm: { share_bp: 5000, start: true } }), text = N(fork); note(`A/B version made, ${text.includes(one.id) ? "with the same screen" : "its answer names no screen"}`);
      const copy = all.find(c => c.question_id !== one.q); await end(p, one, red); if (copy) { const v = await both(z => onPage(w, { ...one, q: String(copy.question_id) }, x, z)); if (!near(v, [n, n])) red(`the copy draws ${N(v)} for a visitor`); }
    } finally { await p.context().close(); }
  })), T);
});
