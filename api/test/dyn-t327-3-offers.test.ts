// T327.1-5 to -8 and the Save rows of a lead offer's What it sends: an old or late Save never overwrites what was stored after it.
import { exactWait } from "./helpers/page-ready";
import { afterEach, describe, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWorld } from "./helpers/dyn-t253";
import { hear, kept, own, type as typeAt } from "./helpers/dyn-t312";
import { atDesk, box, EDITS, fill, headline, leadFair, LINE, lines, LOST, offer, openBoth, partFair, PAYLOAD_NUMBER, PAYLOAD_WRITE, payloadMoment, placement, press, REFUSED, sameMoment, saveProduct,
  storeCity, storeHeadline, storeLabel, T, trial, WIDTHS, type Book, type Desk } from "./helpers/dyn-t327-offers";

// The stage's database asks the gate before each statement and each batch (helpers/dyn-t327-offers.ts, hold).
vi.mock("./helpers/x06-a2-sqlite", async original => {
  const real = await original<typeof import("./helpers/x06-a2-sqlite")>();
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const ask = async (sql: string) => { await (globalThis as any).__t327gate?.(sql); };
  const gated = (db: any) => {
    const inner = new WeakMap<object, { stmt: any; sql: string }>();
    const wrap = (stmt: any, sql: string): any => {
      const mine: any = { bind: (...a: unknown[]) => wrap(stmt.bind(...a), sql) };
      for (const way of ["first", "all", "run", "raw"]) if (stmt[way]) mine[way] = async (...a: unknown[]) => { await ask(sql); return stmt[way](...a); };
      inner.set(mine, { stmt, sql }); return mine;
    };
    return new Proxy(db, { get(at, key) {
      if (key === "prepare") return (sql: string) => wrap(at.prepare(sql), sql);
      if (key === "batch") return async (all: any[]) => { const got = all.map(s => inner.get(s) ?? { stmt: s, sql: "" }); await ask(got.map(s => s.sql).join(";\n")); return at.batch(got.map(s => s.stmt)); };
      const it = at[key]; return typeof it === "function" ? it.bind(at) : it;
    } });
  };
  return { ...real, env: (...a: Parameters<typeof real.env>) => { const e = real.env(...a) as any; return { ...e, DB: gated(e.DB) }; } };
});

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { (globalThis as Record<string, unknown>).__t327gate = null; vi.restoreAllMocks(); });
  const one = (name: string, body: (b: Book) => Promise<void>) => it(`${name} ${width}`, () => trial(name, width, body), T);
  const desk = (name: string, body: (b: Book, d: Desk) => Promise<void>) => one(name, b => atDesk(width, null, d => body(b, d)));

  /* ---------- 5: the lead offer's whole form ---------- */
  desk("T327.1-5 the older window's Placement label", async (b, d) => {
    await storeLabel(d); await fill(d, "Placement label", "Here"); const sent = await press(d, "Save");
    await leadFair(b, d, "both windows changed the Placement label", sent, placement(d.w) === "Here", "Here", true);
    b.that("the store", "There", placement(d.w), placement(d.w) === "There");
    const again = await press(d, "Save");
    b.that("Save once more without a reload", "still There", { again, label: placement(d.w) }, placement(d.w) === "There");
  });
  desk("T327.1-5 a Placement label beside the other window's Headline", async (b, d) => {
    await storeHeadline(d); await fill(d, "Placement label", "Here"); const sent = await press(d, "Save");
    b.that("the other window's Headline", "There", headline(d), headline(d) === "There");
    await leadFair(b, d, "the Placement label", sent, placement(d.w) === "Here", "Here");
    if (placement(d.w) === "Here") { await d.go(); const now = await (await box(d, "Placement label")).inputValue(); b.that("after a reload", "Here", now, now === "Here"); }
  });
  desk("T327.1-5 after a single setting was saved in between", async (b, d) => {
    await storeHeadline(d);
    await fill(d, "Offer name", "Own name"); const single = await press(d, "Save");
    b.that("the Headline after the single setting", "There", { single, headline: headline(d) }, headline(d) === "There");
    await fill(d, "Placement label", "Here"); const sent = await press(d, "Save");
    b.that("the Headline after the whole form", "There", headline(d), headline(d) === "There");
    await leadFair(b, d, "the Placement label", sent, placement(d.w) === "Here", "Here");
  });
  desk("T327.1-5 fields made from an example", async (b, d) => {
    await typeAt(d, "Save a new version", "Here"); await d.go(); // the tab is known, nothing is unsaved
    const theirs = await storeCity(d.w, width), p = d.p, example = '{"state":"NY"}';
    await p.locator('[data-insp-tab-btn="What it sends"]').filter({ visible: true }).first().click();
    const text = p.locator("#lg-example-input"), go = p.locator("#lg-example-generate");
    await text.evaluate((e: any) => { for (let up = e.parentElement; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; });
    await text.fill(example); await go.click(); await p.waitForTimeout(2500);
    const saw = d.w.stored(), line = await lines(d, LINE), left = await text.inputValue().catch(() => "no box");
    b.that("the other window's payload", "still the newest and in use", { theirs, saw }, JSON.stringify(saw) === JSON.stringify(theirs));
    b.that("the older window", "LINE, the example still typed", { line, left, says: (await hear(d, "", "Save")).said }, line >= 1 && left === example);
  });
  for (const part of ["header", "region rule"] as const) desk(`T327.1-5 a ${part} beside the other window's ${part}`, (b, d) => partFair(b, d, part));
  desk("T327.1-5 the whole form together with payload fields", async (b, d) => {
    await storeHeadline(d); await fill(d, "Placement label", "Here"); await typeAt(d, "Save a new version", "Here"); const sent = await press(d, "Save");
    b.that("the other window's Headline", "There", headline(d), headline(d) === "There");
    await leadFair(b, d, "the Placement label", sent, placement(d.w) === "Here", "Here");
    const zip = kept(d.w).zip === "Here", line = await lines(d, LINE), left = zip ? "Here" : await (await own(d, "Save a new version")).inputValue().catch(() => "no box");
    b.that("zip's Field label", "stored, or refused with LINE and what was typed kept", { zip, line, left }, zip || line === 1 && left === "Here");
  });
  desk("T327.1-5 two own Saves in a row", async (b, d) => {
    for (const words of ["One", "Two"]) {
      await fill(d, "Placement label", words); const sent = await press(d, "Save"), line = await lines(d, LINE);
      b.that(`own Save '${words}'`, "stored, no LINE", { sent, label: placement(d.w), line }, placement(d.w) === words && !line);
    }
    await fill(d, "Offer name", "Own name"); await press(d, "Save");
    b.that("then the Offer name", "Own name beside Two", [offer(d.w).offer_name, placement(d.w)], offer(d.w).offer_name === "Own name" && placement(d.w) === "Two");
  });

  /* ---------- 6: two payloads in the same moment ---------- */
  // Held at its write: both have the same number. Held before it reads its number: the number is free again, so only a look at the version in use can stop it.
  for (const [first, place, how, at] of [["zip", "b", "zip held", PAYLOAD_WRITE], ["city", "b", "city held", PAYLOAD_WRITE], ["zip", "a", "zip held at Save on top", PAYLOAD_WRITE],
    ["zip", "b", "zip held before its number", PAYLOAD_NUMBER], ["city", "b", "city held before its number", PAYLOAD_NUMBER]] as const)
    one(`T327.1-6 same moment, ${how}`, b => inWorld(width, async (w, h) => { await payloadMoment(b, w, h, await w.here(width), first, place, at); }));
  desk("T327.1-6 two own payloads in a row", async (b, d) => {
    for (const words of ["One", "Two"]) {
      await typeAt(d, "Save a new version", words); const sent = await press(d, "Save a new version"), line = await lines(d, LINE);
      b.that(`own payload '${words}'`, "stored, no LINE", { sent, zip: kept(d.w).zip, line }, kept(d.w).zip === words && !line);
    }
  });

  /* ---------- 7 and 8: the product offer ---------- */
  for (const [a, z] of [["name", "plan"], ["plan", "name"], ["list", "price"], ["price", "list"]] as const)
    one(`T327.1-7 same moment, ${a} held, ${z} stored`, b => sameMoment(b, width, EDITS[a], EDITS[z]));
  one("T327.1-7 two own Saves in a row", async b => {
    const two = await openBoth(width);
    try {
      for (const e of [EDITS.name, EDITS.price]) { await e.type(two.page); const s = await saveProduct(two, two.page), o = await two.stored(); b.that(`own Save: ${e.what}`, "stored, no LINE", { line: s.count, says: s.says }, e.stored(o) && !s.count); }
      const o = await two.stored(); b.that("both", "stored", [o.name, o.products[0].regular_cents], EDITS.name.stored(o) && EDITS.price.stored(o));
    } finally { await two.close(); }
  });
  for (const [a, z] of [["price", "name"], ["name", "price"], ["list", "name"]] as const)
    one(`T327.1-8 ${z} stored between read and write of ${a}`, b => sameMoment(b, width, EDITS[a], EDITS[z]));

  /* ---------- the Save rows of What it sends ---------- */
  const V = "Save a new version" as const;
  const stands = async (b: Book, d: Desk, what: string, words: string, typed: string) => {
    const n = (await hear(d, words, V)).hits.length, t = await d.p.locator('[data-pb-field="label"]').filter({ visible: true }).first().inputValue().catch(() => "no box");
    b.that(what, `'${words}', '${typed}' still typed`, { stands: n, box: t, says: (await hear(d, "", V)).said }, n === 1 && t === typed);
  };
  desk("T327-save-lead-1", async (b, d) => {
    const count = kept(d.w).count; await typeAt(d, V, "Here");
    for (const [how, words] of [["400", REFUSED], ["500", LOST], ["no connection", LOST]] as const) {
      const at = (u: URL) => /\/payload-schemas(\/|$)/.test(u.pathname);
      await d.p.route(at, r => how === "no connection" ? r.abort() : r.request().method() === "GET" ? r.fallback() : r.fulfill({ status: Number(how), json: { error: "zebra" } }));
      await press(d, V); await stands(b, d, `the answer ${how}`, words, "Here");
      const word = /zebra/.test(await d.p.locator("body").innerText()); b.that(`no word of the server at ${how}`, "none", word ? "zebra" : "none", !word);
      b.that(`stored at ${how}`, "nothing", kept(d.w).count - count, kept(d.w).count === count); await d.p.unroute(at);
    }
    const sent = await press(d, V), left = await lines(d, LOST) + await lines(d, REFUSED);
    b.that("the next press", "stored once, the line gone", { sent, zip: kept(d.w).zip, more: kept(d.w).count - count, left }, kept(d.w).zip === "Here" && kept(d.w).count === count + 1 && !left);
  });
  desk("T327-save-lead-2", async (b, d) => {
    const count = kept(d.w).count; await typeAt(d, V, "Here"); d.fate.version = "stored"; const lost = await press(d, V);
    b.that("the lost answer", "stored once", { lost, more: kept(d.w).count - count }, kept(d.w).count === count + 1 && kept(d.w).zip === "Here");
    const sent = await press(d, V), left = await lines(d, LOST) + await lines(d, LINE);
    b.that("Save again", "stored once in all, no line left", { sent, more: kept(d.w).count - count, left }, kept(d.w).count === count + 1 && kept(d.w).zip === "Here" && !left);
  });
  desk("T327-save-lead-3", async (b, d) => {
    await typeAt(d, V, "Here"); const theirs = JSON.stringify(await storeCity(d.w, width));
    for (const button of [V, "Save"] as const) {
      const sent = await press(d, button); await stands(b, d, `${button} from the older window`, LINE, "Here");
      b.that(`the store after ${button}`, "the other window's payload", { sent, saw: d.w.stored() }, JSON.stringify(d.w.stored()) === theirs);
    }
  });
  desk("T327-save-lead-4", async (b, d) => {
    let count = kept(d.w).count; const button = d.p.locator(`button:text-is("${V}")`).filter({ visible: true }).first();
    await typeAt(d, V, "Twice"); await button.dblclick(); await d.p.waitForTimeout(3500);
    b.that("pressed twice", "stored once, no LINE", { ...kept(d.w), line: await lines(d, LINE) }, kept(d.w).count === count + 1 && kept(d.w).zip === "Twice" && !await lines(d, LINE));
    count = kept(d.w).count; await typeAt(d, V, "Slow"); d.fate.hold = 1500; await button.click(); await exactWait(d.p, 400);
    await button.click({ timeout: 800, force: true }).catch(() => {}); await d.p.waitForTimeout(5000); d.fate.hold = 0;
    b.that("pressed while one runs", "stored once, no LINE", { ...kept(d.w), line: await lines(d, LINE) }, kept(d.w).count === count + 1 && kept(d.w).zip === "Slow" && !await lines(d, LINE));
  });
  desk("T327-save-lead-5", async (b, d) => {
    const clean = await d.asks(); b.that("left with nothing unsaved", "no question", clean, !clean); await d.go();
    await typeAt(d, V, "Here"); const asked = await d.asks(); b.that("left with something unsaved", "the browser asks", asked, asked);
    const box = await d.p.locator('[data-pb-field="label"]').filter({ visible: true }).first().inputValue().catch(() => "no box"); b.that("the person stays", "Here", box, box === "Here");
  });
  desk("T327-save-lead-6", async (b, d) => {
    await typeAt(d, V, "Here"); await press(d, V); const p = d.p, id = d.w.id, sql = d.w.kit.database;
    await p.goto(new URL("/admin/leadgen/offers", p.url()).href);
    const item = p.locator(`[data-offer-duplicate="${id}"]`).first(); await item.waitFor({ state: "attached" });
    if (!await item.isVisible()) await item.locator("xpath=ancestor::*[.//button[not(@role='menuitem')]][1]//button[not(@role='menuitem')]").first().click();
    await item.click(); const go = p.locator("#lg-dup-submit"); await go.waitFor();
    for (const e of await p.locator("form:has(#lg-dup-submit) input[type=text]").all()) if (await e.isVisible() && !await e.inputValue()) await e.fill("p2");
    await go.click(); await p.waitForTimeout(3000);
    const copy = sql.prepare("SELECT s.schema_json AS j FROM leadgen_offers o JOIN leadgen_offer_payload_schemas s ON s.id = o.active_payload_schema_id WHERE o.public_id <> ? ORDER BY o.id DESC").get(id) as { j: string } | undefined;
    b.that("the copied offer's payload", "zip's label Here", copy?.j ?? "no copy with a payload", !!copy?.j.includes('"label":"Here"'));
    b.that("the first offer", "unchanged", kept(d.w).zip, kept(d.w).zip === "Here");
    const versions = await p.getByText(/A\/B|Add version|New version of this offer/).filter({ visible: true }).count();
    b.notHere(`a lead offer's page has no A/B versions (${versions} such words on the page)`);
  });
});
