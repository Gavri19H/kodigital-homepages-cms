// Reviewer 3 of T337. Never committed. Steps taken from dyn-t136-lost-answer.test.ts row 3 (Pond, Bus, Tram).
// A stored write loses its answer, the other window stores Bus, Save is pressed again, and while the reading or the
// second PATCH runs the person types Tram or picks a size.
import { describe, it } from "vitest";
import { API, editSection, go, openStage, seen, type Obj, type Page, type Stage, type Locator } from "./helpers/t39-stage";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
const N = JSON.stringify, LOST = "Save not confirmed. Try again.", TOLD = "Changed in another window. Copy your change, reload, then save again.";
const out = (s: string) => { process.stdout.write(("T337 | REV3 | " + s).replace(/\s+/g, " ").slice(0, 900) + "\n"); };
const panel = ".studio-cell-inspector";
const at = (p: Page | Locator, css: string) => p.locator(css).filter({ visible: true }).first();
const name = (p: Page) => at(p, "#lg-section-name");
const save = (p: Page) => at(p, "#lg-section-save").click();
const dirty = (p: Page) => at(p, "[data-studio-topbar] .studio-unsaved").isVisible();
const frames = (p: Page) => p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const entry = (p: Page) => at(p, panel + " [data-insp-entry]");
type Gate = { reached: boolean; wait: Promise<void>; release: () => void };
const gate = (): Gate => { let release!: () => void; const wait = new Promise<void>(r => { release = r; }); return { reached: false, wait, release }; };
/** One held or broken request. before: the server hasn't seen it yet; after: the server has answered, the page doesn't know. */
type Way = { before?: Gate; after?: Gate; lose?: boolean; drop?: boolean };
type L = { s: Stage; p: Page; id: string; url: string; next: Record<string, Way | undefined>; log: string[]; told: string[]; t0: number; bad: string[]; tag: string };

async function until(what: string, ok: () => Promise<boolean> | boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await ok()) return; await new Promise(r => setTimeout(r, 60)); }
  throw Error("never: " + what);
}
async function open(s: Stage, url: string, width: number) {
  const p = await s.open(width, width === 390 ? 844 : 900);
  p.setDefaultTimeout(6000); p.setDefaultNavigationTimeout(15_000);
  await go(p, url); await name(p).waitFor(); await at(p, "[data-outline-current-section]").waitFor();
  return p;
}
async function choicePart(p: Page, tab: string) {
  const mine = at(p, panel + ' [data-insp-entry="part-choice"]');
  if (!await mine.isVisible()) { await at(p, '[data-outline-qid="choice"] > [data-outline-row]').click(); await mine.waitFor(); }
  const t = at(p, `${panel} [data-insp-tab-btn="${tab}"]`);
  if (await t.getAttribute("aria-selected") !== "true") await t.click();
  await frames(p);
}
async function show(p: Page, target: Locator) {
  await target.first().waitFor({ state: "attached" });
  for (let i = 0; i < 6; i++) {
    const fold = target.first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
    if (!await fold.isVisible()) break;
    await fold.click(); await frames(p);
  }
}
const labels = (p: Page) => entry(p).locator('[data-choice-field="label"]');
const sizeBar = (p: Page) => entry(p).locator('[data-insp-control="part-choice/style/answer-text-size"]');
async function type(p: Page, i: number, to: string) {
  await choicePart(p, "Content"); await show(p, labels(p));
  await labels(p).filter({ visible: true }).nth(i).fill(to); await frames(p);
}
async function pick(p: Page, word: string) {
  await choicePart(p, "Style"); await show(p, sizeBar(p));
  await sizeBar(p).getByRole("button", { name: word, exact: true }).first().click(); await frames(p);
}
const store = (l: L) => {
  const row = l.s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(l.id), parts: Obj[] = JSON.parse(row.content_json).components;
  const c = parts.find(x => x.question_id === "choice")!;
  return { name: row.section_name as string, car: c.choices[0].label as string, train: c.choices[1].label as string, size: N([c.props?.choice_text ?? null, c.look ?? null]) };
};
const EMPTY = N([null, null]);

async function lake(id: string, width: number, run: (l: L) => Promise<void>) {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  const bad: string[] = [];
  try {
    const sec = await s.section("Lake", [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "TextBlock", question_id: "body", props: { role: "body", text: "Water" } },
      { type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel", answer_type: "enum", required: false, props: { label: "Travel" },
        choices: ["Car", "Train"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() })) },
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }
    ]);
    const q = await s.send("POST", "/quotes", { quote_name: "Lake", funnel_name: "Lake", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const f = q.funnels[0];
    await s.pages(f.variants[0].public_id, [sec]);
    await markNewerEngine(s.db as never, f.public_id);
    const url = editSection(sec, q.public_id ?? q.quote.public_id), p = await open(s, url, width);
    const l: L = { s, p, id: sec, url, next: {}, log: [], told: [], t0: 0, bad, tag: id + " " + width };
    await p.exposeFunction("rev3Line", (t: string) => { l.told.push(t); });
    await p.evaluate(`(()=>{let last="";const read=()=>{const t=[...document.querySelectorAll("[data-section-feedback],[data-insp-save-status],#lg-section-error")].filter(e=>e.checkVisibility()).map(e=>e.innerText.trim()).filter(Boolean).join(" / ");if(t!==last){last=t;if(t)window.rev3Line(t)}};new MutationObserver(read).observe(document.body,{attributes:true,childList:true,subtree:true,characterData:true})})()`);
    await p.route("**/*", async route => {
      const r = route.request(), u = new URL(r.url()), m = r.method();
      if (u.pathname !== API + "/sections/" + sec || (m !== "GET" && m !== "PATCH")) return route.fallback();
      const way = l.next[m] ?? {}; l.next[m] = undefined;
      try {
        if (way.drop) { l.log.push(m + " never arrived"); return await route.abort("connectionreset"); }
        if (way.before) { way.before.reached = true; await way.before.wait; }
        const body = r.postData(), res = await s.ask(u.pathname + u.search, { method: m, headers: await r.allHeaders(), body: m === "GET" ? undefined : body } as never);
        const bytes = Buffer.from(await res.arrayBuffer());
        l.log.push(m + " " + res.status + (m === "PATCH" ? " " + Object.keys(JSON.parse(body!)).join("+") : "") + (way.lose ? " answer lost" : ""));
        if (way.after) { way.after.reached = true; await way.after.wait; }
        if (way.lose) return await route.abort("connectionreset");
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: bytes });
      } catch (e) { l.log.push(m + " test error " + String(e).slice(0, 120)); await route.abort().catch(() => {}); }
    });
    l.t0 = await p.evaluate("performance.timeOrigin") as number;
    try { await run(l); } catch (e) {
      bad.push("stopped"); out(`${l.tag} | stopped | ${String(e).slice(0, 300)} | log ${l.log.join(" > ")} | page ${N((await seen(p).catch(() => "")).slice(0, 250))} | WRONG: stopped`);
    }
  } finally { await s.close(); }
  if (bad.length) throw Error(bad.join("\n"));
}
/** Save is pressed, the write is stored, its answer never comes. */
async function lost(l: L, how: Way = { lose: true }) {
  l.next.PATCH = how; await save(l.p);
  await until("'" + LOST + "'", async () => (await seen(l.p)).includes(LOST));
}
/** The other window, a real one. */
async function busWindow(l: L) {
  const p = await open(l.s, l.url, l.p.viewportSize()!.width);
  try { await type(p, 0, "Bus"); await save(p); await until("Bus stored", () => store(l).car === "Bus"); } finally { await p.context().close(); }
}
/** The other window's write while a request of this one is held: too short a time for a second page. */
async function busNow(l: L) {
  const row = l.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(l.id), c = JSON.parse(row.content_json);
  c.components.find((x: Obj) => x.question_id === "choice").choices[0].label = "Bus";
  await l.s.send("PATCH", "/sections/" + l.id, { content_json: c });
  if (store(l).car !== "Bus") throw Error("Bus not stored by the test");
}
async function held(l: L, method: "GET" | "PATCH", side: "before" | "after", during: () => Promise<void>) {
  const g = gate(); l.next[method] = { [side]: g }; l.told.length = 0; l.log.push("[Save]");
  try { await save(l.p); await until(method + " under way", () => g.reached); await during(); } finally { g.release(); }
}
async function judge(l: L, step: string, kind: "Tram" | "size", names: string[]) {
  const { p } = l; await p.waitForTimeout(3000);
  const anew = await p.evaluate("performance.timeOrigin") !== l.t0, words = await seen(p), unsaved = await dirty(p), st = store(l);
  let here = "";
  try {
    if (kind === "Tram") { await choicePart(p, "Content"); await show(p, labels(p)); here = await labels(p).filter({ visible: true }).nth(1).inputValue(); }
    else { await choicePart(p, "Style"); await show(p, sizeBar(p)); here = (await sizeBar(p).locator("button[aria-pressed=true]").allInnerTexts()).join("+").trim(); }
  } catch (e) { here = "not in sight: " + String(e).slice(0, 80); }
  const mine = kind === "Tram" ? "Tram" : "Small", isStored = kind === "Tram" ? st.train === "Tram" : st.size !== EMPTY;
  const said = words.split("\n").includes("Saved.") || l.told.some(t => /(^|\/ )Saved\.($| \/)/.test(t));
  const wrong = [st.car !== "Bus" && "Bus overwritten", here !== mine && mine + " gone from the page", !isStored && !unsaved && "not stored and not called unsaved",
    said && !isStored && "'Saved.' over something not stored", !names.includes(st.name) && "name " + st.name].filter(Boolean);
  const s = `${l.tag} | ${step} | wanted Bus kept, ${mine} in the page and stored or unsaved, no 'Saved.' unless stored | saw stored ${N(st)}, page ${N(here)}, ${unsaved ? "Unsaved changes" : "nothing unsaved"}, told ${words.includes(TOLD) ? "changed in another window" : "no"}, lines ${N(l.told)}, ${anew ? "loaded anew" : "same page"}, ${l.log.join(" > ")} | ${wrong.length ? "WRONG: " + wrong.join("; ") : "ok"}`;
  out(s); if (wrong.length) l.bad.push(s);
}
async function again(l: L, kind: "Tram" | "size", names: string[]) {
  if (!await at(l.p, "#lg-section-save").isEnabled() || await at(l.p, "#lg-section-save").getAttribute("aria-disabled") === "true") { out(`${l.tag} | Save once more | Save is off | SEEN`); return; }
  l.told.length = 0; l.log.push("[Save]"); await save(l.p); await judge(l, "Save once more", kind, names);
}

const cases: Record<string, (l: L) => Promise<void>> = {
  "reading held, Tram typed": async l => {
    await name(l.p).fill("Pond"); await lost(l); await busWindow(l);
    await held(l, "GET", "before", () => type(l.p, 1, "Tram"));
    await judge(l, "after the reading", "Tram", ["Pond"]); await again(l, "Tram", ["Pond"]);
  },
  "reading held, size picked": async l => {
    await name(l.p).fill("Pond"); await lost(l); await busWindow(l);
    await held(l, "GET", "before", () => pick(l.p, "Small"));
    await judge(l, "after the reading", "size", ["Pond"]); await again(l, "size", ["Pond"]);
  },
  "second PATCH held before the server, Bus lands first, Tram typed": async l => {
    await name(l.p).fill("Pond"); await lost(l); await name(l.p).fill("Brook");
    await held(l, "PATCH", "before", async () => { await busNow(l); await type(l.p, 1, "Tram"); });
    await judge(l, "after the second PATCH", "Tram", ["Pond", "Brook"]); await again(l, "Tram", ["Pond", "Brook"]);
  },
  "second PATCH stored, its answer held, Bus lands after it, Tram typed": async l => {
    await name(l.p).fill("Pond"); await lost(l); await name(l.p).fill("Brook");
    await held(l, "PATCH", "after", async () => { await busNow(l); await type(l.p, 1, "Tram"); });
    await judge(l, "after the second PATCH", "Tram", ["Brook"]); await again(l, "Tram", ["Brook"]);
  },
  "first write never arrived, Bus, the replay held, Tram typed": async l => {
    await name(l.p).fill("Pond"); await lost(l, { drop: true }); await busWindow(l);
    await held(l, "PATCH", "before", () => type(l.p, 1, "Tram"));
    await judge(l, "after the replay", "Tram", ["Lake", "Pond"]); await again(l, "Tram", ["Lake", "Pond"]);
  },
  "same part: size lost, Bus on it, reading held, Tram typed": async l => {
    await pick(l.p, "Small"); await lost(l); await busWindow(l);
    await held(l, "GET", "before", () => type(l.p, 1, "Tram"));
    await judge(l, "after the reading", "Tram", ["Lake"]); await again(l, "Tram", ["Lake"]);
  },
  "answer lost twice, then Bus, reading held, Tram typed": async l => {
    await name(l.p).fill("Pond"); await lost(l); await name(l.p).fill("Brook"); await lost(l);
    out(`${l.tag} | after two lost answers | stored ${N(store(l))} | ${l.log.join(" > ")} | SEEN`);
    await busWindow(l); await held(l, "GET", "before", () => type(l.p, 1, "Tram"));
    await judge(l, "after the reading", "Tram", ["Pond", "Brook"]); await again(l, "Tram", ["Pond", "Brook"]);
  },
  "reading answered but held, Bus lands meanwhile, Tram typed": async l => {
    await name(l.p).fill("Pond"); await lost(l);
    await held(l, "GET", "after", async () => { await busNow(l); await type(l.p, 1, "Tram"); });
    await judge(l, "after the reading", "Tram", ["Pond"]); await again(l, "Tram", ["Pond"]);
  }
};
describe("rev337C", () => {
  for (const [i, [id, run]] of Object.entries(cases).entries()) for (const width of i < 3 ? [390, 1280] : [1280]) it(id + " " + width, () => lake(id, width, run), 75_000);
});
