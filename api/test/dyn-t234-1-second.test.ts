// T234.1: a site changed in two windows. Written from the page of the order alone, without the product's code.
// ONE loop over PLACES, each with each timing: a later order only adds a place.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright";
import { afterEach, describe, expect, it } from "vitest";
import { EYES, LINE, UNSURE, open, photo, save, see, set, shown, startRig, words, type Change, type Rig, type Sent, type Site, type Stored } from "./helpers/dyn-t234-rig";

const OLD = { on: true, address: "join", id: "G-OLD" }, NEVER = { on: false, address: "", id: "" };
interface Place { name: string; site: Site; here: Change; there: Change; /** What is stored after the third SAVE. */ end: Required<Change> }
const PLACES: Place[] = [
  { name: "(a) East: Address next / Off", site: "East", here: { address: "next" }, there: { on: false }, end: { on: false, address: "next", id: "G-OLD" } },
  { name: "(b) East: Analytics ID G-NEW / Off", site: "East", here: { id: "G-NEW" }, there: { on: false }, end: { on: false, address: "join", id: "G-NEW" } },
  { name: "(c) East: switch off / Address other", site: "East", here: { on: false }, there: { address: "other" }, end: { on: false, address: "other", id: "G-OLD" } },
  { name: "(d) East: switch off / Analytics ID G-X", site: "East", here: { on: false }, there: { id: "G-X" }, end: { on: false, address: "join", id: "G-X" } },
  { name: "(e) West: switch on, Address west1 / On at other", site: "West", here: { on: true, address: "west1" }, there: { on: true, address: "other" }, end: { on: true, address: "west1", id: "" } },
];
const TIMINGS = ["FIRST", "MEANWHILE"] as const;

let r: Rig;
afterEach(async () => { await r?.close(); });
const plain = (s: Stored) => ({ on: s.on, address: s.address, id: s.id });
const brief = (L: Sent[]) => L.map(s => `${s.method} ${s.path.replace(/lgq_\w+/, "…")} ${s.body.slice(0, 300)} [tag ${s.tag}] -> ${s.status}`);
const print = (what: string, x: unknown) => process.stdout.write(`\n[T234 ${what}] ${JSON.stringify(x)}\n`);

/** LINE and 'Saved' as a person reads them now: how often on the whole page, how often in this site's own row. */
async function lines(site: Site) {
  await open(r.page, site);
  return await see(r.page, `const L = T234.says(/^${LINE.replace(/\./g, "\\.")}$/); return { line: L.length, inRow: L.filter(e => T234.inside(e, "${site}")).length, saved: T234.says(/\\bSaved\\b/).map(T234.own) }`) as { line: number; inRow: number; saved: string[] };
}
/** One refused SAVE: 412, one write, there's change untouched, here's own boxes as set, LINE once in the row, no 'Saved'. */
async function refused(site: Site, press: string, want: Stored, set: Required<Change>, act: () => Promise<Sent[]>) {
  const sent = await act(), now = { sent: brief(sent), status: sent.map(s => s.status), stored: r.stored(site), shown: await shown(r.page, site), says: await lines(site), questions: r.questions.splice(0) };
  print(press, now); if (/1st/.test(press)) await photo(r.page, press); const saw = `${press}: ${JSON.stringify(now)}; the row says ${await words(r.page)}`;
  expect.soft(now.status, `${press}, answers to the writes. ${saw}`).toEqual([412]);
  expect.soft(now.stored.raw, `${press}, stored is exactly there's change. ${saw}`).toBe(want.raw);
  expect.soft(now.shown, `${press}, switch and boxes stay as set. ${saw}`).toEqual(set);
  expect.soft({ ...now.says }, `${press}, LINE once in ${site}'s row, no Saved. ${saw}`).toEqual({ line: 1, inRow: 1, saved: [] });
}
/** Row 1 from "there stores" to the second refusal. `base` = what the screen showed before here's change. */
async function twiceRefused(p: Place, timing: (typeof TIMINGS)[number], base: Required<Change>) {
  const { site, here, there } = p; let want: Stored | null = null; const mine = { ...base, ...here };
  await set(r.page, site, here); expect(await shown(r.page, site), "set-up: what here sets stands on the screen").toEqual(mine);
  let late: { done(): boolean } | null = null;
  if (timing === "FIRST") { await r.send(site, there); want = r.stored(site); } else late = r.meanwhile(site, there, s => { want = s; });
  await refused(site, `${p.name}, ${timing}, 1st SAVE`, { get raw() { return want?.raw ?? "there never stored"; } } as Stored, mine, () => save(r, site));
  if (late) expect(late.done(), "set-up: there stored during here's request").toBe(true);
  const at = want as Stored | null; print(`${p.name}, ${timing}`, { here, there, thereStored: at && plain(at) });
  expect(at && plain(at), "set-up: there's change alone is stored").toEqual({ ...(site === "East" ? base : NEVER), ...there });
  await refused(site, `${p.name}, ${timing}, 2nd SAVE`, at!, mine, () => save(r, site));
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const p of PLACES) for (const timing of TIMINGS) it(`T234.1 row 1 ${p.name}, ${timing}`, async () => {
    r = await startRig(width);
    await twiceRefused(p, timing, p.site === "East" ? OLD : NEVER);
    await r.reload(); const after = await lines(p.site); expect.soft(after.line, `after the reload no LINE; ${await words(r.page)}`).toBe(0);
    await set(r.page, p.site, p.here); const sent = await save(r, p.site), now = r.stored(p.site);
    print(`${p.name}, ${timing}, 3rd SAVE`, { sent: brief(sent), stored: now, questions: r.questions.splice(0) });
    expect.soft(plain(now), `3rd SAVE after the reload: only what here set changes; sent ${JSON.stringify(brief(sent))}; ${await words(r.page)}`).toEqual(p.end);
  });

  it("T234.1 row 2 set-up: the page can't tell the cut answer from one really cut on the line", async () => {
    // A real server: "really" gets head 200, a content-length, one byte, then the connection is closed; the other one a whole answer, cut by the rig.
    const whole = JSON.stringify({ item: "x".repeat(300) }), server = createServer((q, a) => {
      if (q.method === "GET") return void a.writeHead(200, { "content-type": "text/html" }).end("<p>here</p>");
      a.writeHead(200, { "content-type": "application/json", "content-length": String(whole.length) });
      if (q.headers["x-how"] === "really") { a.write(whole.slice(0, 1)); setTimeout(() => a.destroy(), 150); } else a.end(whole);
    });
    await new Promise<void>(go => server.listen(0, "127.0.0.1", go)); const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width, height: 800 } }); await page.addInitScript({ content: EYES }); await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
      const read = (how: string, by: string) => page.evaluate(`(async () => { if ("${how}" === "rig") window.__t234cut = true; const L = [];
        const a = await fetch("/save", { method: "PUT", body: "{}", headers: { "x-how": "${how}" } }).catch(e => { L.push("no head: " + e); }); if (!a) return L;
        L.push(a.ok, a.status, a.type, a.redirected, a.url, a.headers.get("content-type"), a.headers.get("content-length"), a.bodyUsed, a instanceof Response);
        const e = await ("${by}" === "reader" ? (async () => { const x = a.body.getReader(), one = await x.read(); L.push(one.done, [...one.value]); await x.read(); })() : ("${by}" === "clone" ? a.clone() : a)["${by}" === "clone" ? "text" : "${by}"]()).then(() => "read whole", e => [e.name, e.message, e instanceof TypeError]);
        L.push(e); return L; })()`) as Promise<unknown[]>;
      for (const by of ["json", "text", "clone", "reader"]) { const real = await read("really", by), rig = await read("rig", by); print("cut, read by " + by, { real, rig });
        expect.soft(rig, `read by ${by}: the rig's cut answer against a really cut one`).toEqual(real); expect.soft(real.at(-1), "the real one breaks while it is read").not.toBe("read whole"); }
    } finally { await browser.close(); server.closeAllConnections(); server.close(); }
  });

  const red = async () => (await see(r.page, "T234.red()") as string[]).filter(t => !/^(Off|Archived)$/.test(t));
  /** Row 2 after each of East's: still no reload, there stores Off, here's next address is refused as in row 1. */
  const thenRefused = async () => { await twiceRefused(PLACES[0]!, "FIRST", { on: true, address: "last", id: "G-OLD" }); };

  it("T234.1 row 2 here alone, East: next, then last, never reloaded", async () => {
    r = await startRig(width);
    await set(r.page, "East", { address: "next" }); const one = await save(r, "East"), mid = r.stored("East");
    await set(r.page, "East", { address: "last" }); const two = await save(r, "East"), now = r.stored("East"), bad = await red();
    const saw = JSON.stringify({ one: brief(one), mid: plain(mid), two: brief(two), now: plain(now), red: bad, questions: r.questions.splice(0), page: await words(r.page) }); print("row 2, alone", saw);
    expect.soft(plain(mid), `after next: ${saw}`).toEqual({ on: true, address: "next", id: "G-OLD" });
    expect.soft(plain(now), `after last: ${saw}`).toEqual({ on: true, address: "last", id: "G-OLD" });
    expect.soft([one, two].map(L => L.map(s => [s.status < 300, /"last"/.test(s.body) ? "last" : /"next"/.test(s.body) ? "next" : s.body])), `sent: next, last. ${saw}`).toEqual([[[true, "next"]], [[true, "last"]]]);
    expect.soft(bad, `no red words. ${saw}`).toEqual([]);
    await thenRefused();
  });

  it("T234.1 row 2 here alone, East: the answer to next is cut off after it was stored, then last", async () => {
    r = await startRig(width);
    await set(r.page, "East", { address: "next" }); await r.cutNext(); const one = await save(r, "East", { cut: true }), mid = r.stored("East"), asked = r.questions.splice(0);
    await open(r.page, "East"); const unsure = await see(r.page, `const L = T234.says(/^${UNSURE.replace(/\./g, "\\.")}$/); return [L.length, L.filter(e => T234.inside(e, "East")).length]`), said = await words(r.page);
    const first = JSON.stringify({ one: brief(one), cut: await r.wasCut(), stored: plain(mid), unsure, questions: asked, page: said }); print("row 2, cut off", first); await photo(r.page, "cut-off");
    expect(plain(mid), `set-up: next was stored although its answer was lost. ${first}`).toEqual({ on: true, address: "next", id: "G-OLD" });
    expect.soft(unsure, `'${UNSURE}' once, in East's row. ${first}`).toEqual([1, 1]);
    // The next SAVE (order T327): it reads first and finds next stored, so it sends last alone, nothing twice.
    const went: string[] = [], about = (q: { url(): string }) => /\/activation(\/|$)/.test(new URL(q.url()).pathname);
    r.page.on("response", a => { if (a.request().method() === "GET" && about(a.request()) && a.ok()) went.push("read"); }); r.page.on("request", q => { if (q.method() !== "GET" && about(q)) went.push("write"); });
    await set(r.page, "East", { address: "last" }); const two = await save(r, "East"), now = r.stored("East"), bad = await red(), questions = r.questions.splice(0);
    const saw = JSON.stringify({ first: brief(one), then: brief(two), now: plain(now), red: bad, questions, page: await words(r.page) }); print("row 2, after the cut-off", saw);
    expect.soft([two.length, two.filter(s => s.body === one[0]!.body).length], `sent: next, last; next never twice. ${saw}`).toEqual([1, 0]);
    expect.soft(went.indexOf("read") >= 0 && went.indexOf("read") < went.indexOf("write"), `a reading is answered before last goes out. ${JSON.stringify(went)} ${saw}`).toBe(true);
    expect.soft([two[0]?.method, two[0]?.path, (two[0]?.status ?? 0) >= 200 && two[0]!.status < 300], `last goes the way next went, and is taken. ${saw}`).toEqual([one[0]!.method, one[0]!.path, true]);
    expect.soft(/"last"/.test(two.at(-1)?.body ?? ""), `the last one sends last. ${saw}`).toBe(true);
    expect.soft([questions.length <= 1, questions.every(q => /\blast\b/.test(q) && !/(→|->|\bto\b) *["“‘']?\/?(lg\/)?next\b/.test(q))], `the next SAVE asks only about last. ${saw}`).toEqual([true, true]);
    expect.soft(plain(now), `after last: ${saw}`).toEqual({ on: true, address: "last", id: "G-OLD" });
    expect.soft(bad, `no red words. ${saw}`).toEqual([]);
    await thenRefused();
  });

  it("T234.1 row 2 here alone, West: switch on, Address west1", async () => {
    r = await startRig(width);
    await set(r.page, "West", { on: true, address: "west1" }); const sent = await save(r, "West"), now = r.stored("West");
    const saw = JSON.stringify({ sent: brief(sent), now, red: await red(), questions: r.questions.splice(0), page: await words(r.page) }); print("row 2, West", saw);
    expect.soft(plain(now), saw).toEqual({ on: true, address: "west1", id: "" }); expect.soft(plain(r.stored("East")), `East as it was. ${saw}`).toEqual(OLD);
  });
});
