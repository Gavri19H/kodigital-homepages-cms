// T247.1: a Checkout's side panel says what its picked offer says, one short row each. From the page tasks/T247-tester.md
// alone. Rows 1, 2 and 3, in the real editor at 390 and 1280; every section is a case of its own, every reading is printed.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeBrowser, EDITOR, picture, wait } from "./helpers/dyn-t74-shop";
import { AMBER, asked, clockWrong, fail, FAILS, faults, hold, later, LOADING, LOST, offerFrom, openSection, pageClock, panel, pickCheckout, readIn, release, rows, rowsWhen, said, SECTIONS, startPay, WHITE, type Name, type Offer, type Pay, type Row } from "./helpers/dyn-t247-page";
import { control } from "./helpers/dyn-t247-readers";

const GROUP = ["From the offer", "Layout"];
const tell = (what: string, read: Row[], wrong: string[]) => console.log(`READ ${what}: ${JSON.stringify(said(read))}\n  first ${JSON.stringify(read[0])}\n  wrong ${wrong.length ? wrong.join(" | ").slice(0, 900) : "nothing"}`);
/** Waits for these rows, reads once more, prints, answers what is wrong. */
async function judge(w: Pay, what: string, wanted: string[], ms?: number, names?: string[]) {
  const read = await rowsWhen(w, wanted, ms, names), wrong = faults(read, wanted);
  tell(`${what} ${w.width}`, read, wrong);
  return { read, wrong, seen: `read ${JSON.stringify(said(read)).slice(0, 230)}` };
}
/** The one row of an offer that didn't come: its amber words, its white button at the right. */
const lostWrong = (one?: Row) => !one ? ["no row"] : [one.nameColour !== AMBER && "words " + one.nameColour, one.button !== WHITE && `button "${one.button}"`,
  !(one.valueLeft > one.nameRight && one.edge - one.right <= 30) && `button's words at ${one.valueLeft} to ${one.right} of ${one.edge}`].filter(Boolean);

/* ---------- faults planted by hand: each must be seen, for its own reason ---------- */
const HANDS = `window.__plant = { undo: [], css(e, all) { const was = e.getAttribute("style"); this.undo.push(() => was === null ? e.removeAttribute("style") : e.setAttribute("style", was));
  for (const [k, v] of Object.entries(all)) e.style.setProperty(k, v, "important"); }, back() { while (this.undo.length) this.undo.pop()(); } };`;
const PLANTS: [what: string, seen: RegExp, script: string][] = [
  ["a value of the other offer", /^rows: /, `{ const e = R[1].value, n = [...e.childNodes].find(x => x.nodeType === 3 && x.data.trim()), was = n.data; n.data = "On"; P.undo.push(() => { n.data = was; }); }`],
  ["a seventh row", /^rows: .*Bank/, `{ const c = R[1].name.closest("[data-insp-control]"), d = document.createElement("div"); d.innerHTML = "<span>Bank</span><span>Off</span>";
    d.style.cssText = "display:flex!important;justify-content:space-between!important;font-size:11.5px!important;font-weight:400!important"; c.append(d); P.undo.push(() => d.remove()); }`],
  ["a value on a second line", /lines [2-9]|^rows: /, `P.css(R[4].value, { display: "block", width: "min-content", "min-width": "0", "max-width": "min-content", "white-space": "normal", flex: "none" });`],
  ["the value's colour", /colour of the value/, `P.css(R[2].value, { color: "#1A1F36" });`],
  ["the line gone", /line below/, `for (const e of R[2].rules) P.css(e, { "border-top-color": "transparent", "border-bottom-color": "transparent", "box-shadow": "none", ...(e.getBoundingClientRect().height <= 2 && { "background-color": "transparent" }) });`],
  ["a row 6 px off", /edge|not at the right/, `P.css(R[3].value, { position: "relative", left: "-6px" });`],
];
async function plants(w: Pay, wanted: string[]) {
  const read = async () => { await w.page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))"); return faults(await readIn(panel(w), GROUP), wanted); };
  expect(await read(), "before the first plant").toEqual([]);
  await w.page.evaluate(HANDS);
  for (const [what, seen, script] of PLANTS) {
    await w.page.evaluate(`{ const R = window.__t247Rows, P = window.__plant; ${script} }`);
    const wrong = await read();
    console.log(`PLANT ${w.width} ${what}: ${wrong.length ? "RED " + wrong.join(" | ").slice(0, 260) : "NOT SEEN"}`);
    expect.soft(wrong.some(one => seen.test(one)), `planted and seen: ${what} — ${wrong.join(" | ")}`).toBe(true);
    await w.page.evaluate("window.__plant.back()");
    expect(await read(), "taken back: " + what).toEqual([]);
  }
}
/** Rows drawn as the order words them: proves the reader and the plants where the page doesn't draw them yet. */
const drawn = (wanted: string[]) => { const row = (one: string, last = false) => { const [name, value] = one.split(": ");
  return `<div style="display:flex;justify-content:space-between;padding:6px 0;color:#1A1F36;${last ? "" : "border-bottom:1px solid #EEF1F6"}"><span>${name}</span><span style="color:#6B7486">${value}</span></div>`; };
  return `<body style="margin:0"><div data-insp-entry="x" style="width:300px;font:400 11.5px/16px Arial"><div data-insp-control="x/from-the-offer"><b>From the offer</b>${wanted.slice(0, 5).map(one => row(one)).join("")}</div>
    <div data-insp-control="x/layout">${row(wanted[5]!, true)}</div><a href="#">Edit on the offer ›</a></div></body>`; };
const drawnLost = `<body style="margin:0"><div data-insp-entry="x" style="width:300px;font:400 11.5px/16px Arial"><div data-insp-control="x/from-the-offer"><b>From the offer</b>
  <div style="display:flex;justify-content:space-between;align-items:center"><span style="color:#8A5A00">Offer not loaded</span><button style="font:400 11.5px Arial;background:#fff;border:1px solid #D9DEE8;padding:4px 10px">Try again</button></div></div></div></body>`;

describe.each([390, 1280])("%ipx", width => {
  let w: Pay;
  beforeAll(async () => { w = await startPay(width); console.log(`SET-UP ${width}: TWO stored by ${w.twoBy}`); }, 120_000);
  afterAll(async () => { await w?.close(); await closeBrowser(); }, 60_000);
  beforeEach(() => { for (const offer of Object.keys(w.offers) as Offer[]) release(w, offer); });

  it(`T247.1 reader ${width} sees each planted fault on rows drawn by the test`, async () => {
    await w.page.setContent(drawn(SECTIONS.BUY.rows));
    await plants(w, SECTIONS.BUY.rows);
  });

  for (const name of Object.keys(SECTIONS) as Name[]) it(`T247.1 row 1 ${width} ${name} says what its offer says`, async () => {
    const { rows: wanted, second } = SECTIONS[name];
    await openSection(w, name);
    await pickCheckout(w);
    const first = await judge(w, name, wanted);
    await picture(w.page, "t247-row1-" + name);
    expect.soft(first.wrong, `${name} ${first.seen}`).toEqual([]);
    if (second) {
      await pickCheckout(w, 2);
      const other = await judge(w, name + " second", second);
      expect.soft(other.wrong, `${name}, the second Checkout ${other.seen}`).toEqual([]);
      await pickCheckout(w, 1);
      const back = await judge(w, name + " first again", wanted);
      expect.soft(back.wrong, `${name}, the first again ${back.seen}`).toEqual([]);
    }
    if (name === "BUY" && !first.wrong.length) await plants(w, wanted);
  });

  it(`T247.1 row 1 ${width} BUY, If payment fails`, async () => {
    await openSection(w, "BUY");
    await pickCheckout(w);
    await control(panel(w), "If payment fails", "After");
    const { read, wrong, seen } = await judge(w, "If payment fails", FAILS, undefined, ["If payment fails"]);
    await picture(w.page, "t247-row1-fails");
    expect.soft(wrong, `If payment fails ${seen}`).toEqual([]);
    expect.soft(read.map(one => one.box), "no box").toEqual([""]);
  });

  it(`T247.1 row 2 ${width} a late answer of the offer before changes nothing`, async () => {
    const askedBefore = asked(w, "CLUB"), before = w.answered.filter(one => one.offer === "CLUB").length;
    hold(w, "CLUB");
    await openSection(w, "BUY");
    await pickCheckout(w);
    const held = await judge(w, "row 2, Club held back", LOADING);
    expect.soft(held.wrong, `Club held back ${held.seen}`).toEqual([]);
    await offerFrom(w, "LONG");
    const long = await judge(w, "row 2, the long one picked", SECTIONS.LONGBUY.rows), waiting = asked(w, "CLUB") - askedBefore;
    expect.soft(long.wrong, `the long offer ${long.seen}`).toEqual([]);
    expect.soft(w.answered.filter(one => one.offer === "CLUB").length - before, "Club's answers were held all the while").toBe(0);
    release(w, "CLUB");
    for (const end = Date.now() + 5000; Date.now() < end && w.answered.filter(one => one.offer === "CLUB").length < before + waiting;) await wait(50);
    const through = w.answered.filter(one => one.offer === "CLUB").length - before;
    console.log(`row 2 ${width}: Club asked ${waiting} times while held, ${through} answers let through`);
    expect.soft(waiting, "Club was asked for and held").toBeGreaterThan(0);
    expect.soft(through, "every held answer let through").toBeGreaterThanOrEqual(waiting);
    await wait(1000);
    const after = await rows(w), wrong = faults(after, SECTIONS.LONGBUY.rows);
    tell(`row 2, 1 s after Club's answers ${width}`, after, wrong);
    expect.soft(wrong, `1 second after Club's ${through} answers read ${JSON.stringify(said(after)).slice(0, 230)}`).toEqual([]);
    await offerFrom(w, "CLUB");
    const club = await judge(w, "row 2, Club again", SECTIONS.BUY.rows);
    expect.soft(club.wrong, `Club again ${club.seen}`).toEqual([]);
  });

  const again = () => panel(w).locator('[data-insp-control$="/from-the-offer"], [data-insp-control$="/layout"]').locator("button:visible").filter({ hasText: /^\s*Try again\s*$/ }).first();
  /** A real mouse, twice on the same spot; answers how many requests for Club went out until the rows had long stood. */
  async function pressTwice() {
    const button = again();
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!, before = asked(w, "CLUB");
    later(w, "CLUB", 1000);
    await w.page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    return async () => { await wait(1500); return asked(w, "CLUB") - before; };
  }
  it(`T247.1 reader ${width} the lost row and the count of a double press, drawn by the test`, async () => {
    for (const times of [1, 2]) {
      await w.page.goto("about:blank");
      await w.page.setContent(drawnLost);
      const { read, wrong } = await judge(w, "drawn, lost", LOST);
      expect(wrong.concat(lostWrong(read[0]) as string[]), "the drawn row").toEqual([]);
      if (times === 1) for (const [what, script] of [["colour of the words", `R.name.style.color = "#6B7486"`], ["colour of the button", `R.value.style.background = "#EEF1F6"`]] as const) {
        const was = await w.page.evaluate(`{ const R = window.__t247Rows[0], e = ${what.endsWith("words") ? "R.name" : "R.value"}, was = e.getAttribute("style"); ${script}; window.__back = () => e.setAttribute("style", was); was }`);
        const seen = lostWrong((await rows(w))[0]);
        expect(seen, `planted and seen: ${what}, was ${was}`).toHaveLength(1);
        await w.page.evaluate("window.__back()");
      }
      // The drawn button asks once however often it is pressed; the planted one asks twice.
      await w.page.evaluate(`{ let sent = 0; document.querySelector("button").addEventListener("click", () => { if (sent++) return;
        for (let i = 0; i < ${times}; i++) fetch(${JSON.stringify(EDITOR + "/api/admin/leadgen/dyn/l8/offers/" + w.offers.CLUB)}, { mode: "no-cors" }).then(() => { document.body.innerHTML = ${JSON.stringify(drawn(SECTIONS.BUY.rows))}; }); }); }`);
      const count = await pressTwice(), pressed = Date.now();
      expect((await judge(w, "drawn, after Try again", SECTIONS.BUY.rows)).wrong, "the drawn six").toEqual([]);
      expect(Date.now() - pressed, "answered after 1 second").toBeGreaterThanOrEqual(1000);
      expect(await count(), "requests counted").toBe(times);
    }
  });

  it(`T247.1 reader ${width} the page's clock, a request given up after 1 second, drawn by the test`, async () => {
    fail(w, "CLUB", "never");
    await w.page.goto("about:blank");
    await w.page.setContent(drawn(LOADING.concat(SECTIONS.BUY.rows.slice(1))));
    const url = JSON.stringify(EDITOR + "/api/admin/leadgen/dyn/l8/offers/" + w.offers.CLUB);
    // An older request is still out when the one that fails begins; the line comes with the failure.
    await w.page.evaluate(`{ const ask = more => fetch(${url}, { mode: "no-cors", ...more }); ask().catch(() => {});
      setTimeout(() => ask({ signal: AbortSignal.timeout(1000) }).catch(() => { document.body.innerHTML = ${JSON.stringify(drawnLost)}; }), 500); }`);
    await wait(2500);
    const clock = await pageClock(w, "CLUB");
    console.log(`PLANT ${width} given up after 1 second: ${JSON.stringify(clock)}, ${clockWrong(clock.took) || "NOT SEEN"}`);
    expect(clock.reads, "both requests noted").toHaveLength(2);
    expect(clockWrong(clock.took, 950, 1400), "1 second read as 1 second").toBe("");
    expect(clockWrong(clock.took), "planted and seen: given up early").toMatch(/^early/);
  });

  for (const how of ["500", "never"] as const) it(`T247.1 row 3 ${width} ${how === "500" ? "a 500" : "no answer"}: Offer not loaded, Try again pressed twice asks once`, async () => {
    fail(w, "CLUB", how);
    const from = w.asks.length;
    await openSection(w, "BUY");
    await pickCheckout(w);
    const { read, wrong, seen } = await judge(w, `row 3 ${how}`, LOST, 20_000), stood = Date.now();
    const first = w.asks.slice(from).find(one => one.offer === "CLUB");
    console.log(`row 3 ${width} ${how}: Club asked ${asked(w, "CLUB")} times in all, the line read ${first ? stood - first.at : "?"} ms after the first request`);
    await picture(w.page, "t247-row3-" + how);
    expect.soft(wrong, `the one row ${seen}`).toEqual([]);
    expect.soft(lostWrong(read[0]), "amber words, a white button at the right").toEqual([]);
    const clock = await pageClock(w, "CLUB");
    console.log(`CLOCK row 3 ${width} ${how}: Club's requests by the page ${JSON.stringify(clock.reads)}, the line ${clock.turns.join(", ")}, failed ${JSON.stringify(clock.failed)}, from it to the line ${clock.took} ms\n  the rig saw Club's requests at ${JSON.stringify(w.asks.slice(from).filter(one => one.offer === "CLUB").map(one => one.at - (first?.at ?? 0)))}`);
    // By the page's own clock, never by the test's: the time a request has before it is given up.
    if (how === "never") expect.soft(clockWrong(clock.took), `15 seconds, then the line; requests ${JSON.stringify(clock.reads)}, line ${clock.line}`).toBe("");
    expect(await again().count(), "the button Try again").toBe(1);
    const count = await pressTwice();
    const came = await judge(w, `row 3 ${how}, after Try again`, SECTIONS.BUY.rows);
    expect.soft(came.wrong, `after Try again ${came.seen}`).toEqual([]);
    const went = await count();
    console.log(`row 3 ${width} ${how}: requests after the double press ${went}`);
    expect.soft(went, "one request went out").toBe(1);
    if (how === "never") return;
    // Planted: a button that asks once more by itself. The count must say so.
    fail(w, "CLUB", "500");
    await openSection(w, "BUY");
    await pickCheckout(w);
    await judge(w, "row 3 plant", LOST, 20_000);
    const url = w.asks.filter(ask => ask.offer === "CLUB").at(-1)!.url;
    await w.page.evaluate(`document.addEventListener("click", e => { if (e.target.closest("button")?.textContent.trim() === "Try again") fetch(${JSON.stringify(url)}); }, { capture: true, once: true })`);
    const twice = await (await pressTwice())();
    console.log(`PLANT ${width} Try again sends twice: ${twice === 1 ? "NOT SEEN" : "RED, " + twice + " requests"}`);
    expect.soft(twice, "planted and seen: a second request").toBeGreaterThan(1);
  });

  /* ---------- repair 1: U1 to U4 ---------- */
  /** Opens the section with Club's answer a 500 and the first Checkout picked, until the one row stands. */
  async function lostIn(name: Name, what: string) {
    fail(w, "CLUB", "500");
    await openSection(w, name);
    await pickCheckout(w);
    const { read, wrong, seen } = await judge(w, what + ", Club's read failed", LOST, 20_000);
    expect(wrong.concat(lostWrong(read[0]) as string[]), `Offer not loaded stands ${seen}`).toEqual([]);
  }
  /** Requests for Club since `before`, a second and a half after the rows stood. */
  const news = async (before: number) => { await wait(1500); return asked(w, "CLUB") - before; };

  it(`T247.1 U1 ${width} a failed read, another offer picked, then this one again: its rows`, async () => {
    await lostIn("BUY", "U1");
    release(w, "CLUB");
    const before = asked(w, "CLUB");
    await offerFrom(w, "LONG");
    const long = await judge(w, "U1, the long one", SECTIONS.LONGBUY.rows);
    expect.soft(long.wrong, `the long offer ${long.seen}`).toEqual([]);
    await offerFrom(w, "CLUB");
    const club = await judge(w, "U1, Club again", SECTIONS.BUY.rows), went = await news(before);
    await picture(w.page, "t247-U1");
    console.log(`U1 ${width}: new requests for Club ${went}`);
    expect.soft(club.wrong, `Club again ${club.seen}`).toEqual([]);
    expect.soft(went, "exactly one new request for Club").toBe(1);
    // Planted: the pick of Club asks once more by itself. The count must say one more.
    await lostIn("BUY", "U1 plant");
    release(w, "CLUB");
    const url = w.asks.filter(ask => ask.offer === "CLUB").at(-1)!.url, from = asked(w, "CLUB");
    await offerFrom(w, "LONG");
    await judge(w, "U1 plant, the long one", SECTIONS.LONGBUY.rows);
    await w.page.evaluate(`document.addEventListener("change", e => { if (e.target.id === "l9-source") fetch(${JSON.stringify(url)}); }, { capture: true, once: true })`);
    await offerFrom(w, "CLUB");
    await judge(w, "U1 plant, Club again", SECTIONS.BUY.rows);
    const planted = await news(from);
    console.log(`PLANT ${width} U1 the pick asks once more: ${planted === went + 1 ? "RED, " + planted + " requests" : "NOT SEEN, " + planted}`);
    expect.soft(planted, "planted and seen: one request more").toBe(went + 1);
  });

  it(`T247.1 U2 ${width} two Checkouts, the first's read failed: the second, then the first again has its rows`, async () => {
    await lostIn("TWO", "U2");
    release(w, "CLUB");
    const before = asked(w, "CLUB");
    await pickCheckout(w, 2);
    const second = await judge(w, "U2, the second", SECTIONS.TWO.second!);
    expect.soft(second.wrong, `the second Checkout ${second.seen}`).toEqual([]);
    await pickCheckout(w, 1);
    const first = await judge(w, "U2, the first again", SECTIONS.TWO.rows), went = await news(before);
    await picture(w.page, "t247-U2");
    console.log(`U2 ${width}: new requests for Club ${went}`);
    expect.soft(first.wrong, `the first again ${first.seen}`).toEqual([]);
    expect.soft(went, "one new request for Club").toBe(1);
  });

  it(`T247.1 U3 ${width} the failure stands, Name in reports typed: Offer not loaded stays, nothing asked`, async () => {
    await lostIn("BUY", "U3");
    const before = asked(w, "CLUB");
    await w.page.evaluate("window.__was = window.__t247Rows[0].name");
    const box = (await control(panel(w), "Name in reports", "After")).locator("input:visible").first();
    await box.fill("club_checkout");
    await box.press("Tab");
    await wait(1500);
    expect(await (await control(panel(w), "Name in reports", "After")).locator("input:visible").first().inputValue(), "the name typed").toBe("club_checkout");
    await w.op.tab("Content");
    const still = await judge(w, "U3, after the name", LOST), went = await news(before);
    await picture(w.page, "t247-U3");
    console.log(`U3 ${width}: new requests for Club ${went}; the row was ${await w.page.evaluate("window.__was.isConnected") ? "kept" : "drawn anew"}`);
    expect.soft(still.wrong.concat(lostWrong(still.read[0]) as string[]), `after the name ${still.seen}`).toEqual([]);
    expect.soft(went, "no new request for Club").toBe(0);
  });

  /** What the keyboard stands on: "" when it is the drawn Try again of the side panel, else what it is. */
  const focusWrong = async () => again().evaluateAll((all: any[]) => { const on = (globalThis as any).document.activeElement;
    return all.length === 1 && all[0] === on ? "" : `${all.length} Try again, the focus on ${on ? on.outerHTML.slice(0, 120) : "nothing"}`; });
  it(`T247.1 U4 ${width} Try again by Enter: a second 500 leaves the focus on Try again, an answer brings the rows`, async () => {
    await lostIn("BUY", "U4");
    const before = asked(w, "CLUB"), ended = w.answered.length;
    await again().focus();
    expect(await focusWrong(), "the focus before Enter").toBe("");
    await again().evaluate((e: any) => { (globalThis as any).__old = e; });
    await w.page.keyboard.press("Enter");
    for (const end = Date.now() + 5000; Date.now() < end && w.answered.length === ended;) await wait(50);
    const second = await judge(w, "U4, the second 500", LOST), focus = await focusWrong();
    console.log(`U4 ${width}: document.activeElement ${await w.page.evaluate("document.activeElement.outerHTML.slice(0, 160)")}; the pressed button is ${await w.page.evaluate("window.__old.isConnected") ? "still there" : "gone, a new one stands"}`);
    await picture(w.page, "t247-U4");
    expect.soft(second.wrong.concat(lostWrong(second.read[0]) as string[]), `the second 500 ${second.seen}`).toEqual([]);
    expect.soft(await news(before), "one request by Enter").toBe(1);
    expect.soft(focus, "the focus on the new Try again").toBe("");
    // Planted: the focus moved to the page.
    await w.page.evaluate("document.activeElement.blur()");
    const planted = await focusWrong();
    console.log(`PLANT ${width} U4 the focus moved to the page: ${planted ? "RED, " + planted.slice(0, 80) : "NOT SEEN"}`);
    expect.soft(planted, "planted and seen: the focus on the page").toMatch(/focus on <body/);
    release(w, "CLUB");
    const then = asked(w, "CLUB");
    await again().focus();
    await w.page.keyboard.press("Enter");
    const came = await judge(w, "U4, with an answer", SECTIONS.BUY.rows);
    expect.soft(came.wrong, `with an answer ${came.seen}`).toEqual([]);
    expect.soft(await news(then), "one request by the second Enter").toBe(1);
  });
});
