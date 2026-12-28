// T327R.R14: an Archive that never reached the server, then Headline stored with its answer lost, then Headline saved again: nothing stays open.
// One page of a lead offer, 390 and 1280. Written from the order alone.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear } from "./helpers/dyn-t312";
import { atDesk, headline, LINE, lines, offer, press, T, WIDTHS, type Desk, type Width } from "./helpers/dyn-t327-offers";

const N = JSON.stringify, API = "/api/admin/leadgen", nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/* ---------- one line per check; the trial fails after all of them ---------- */
type That = (what: string, wanted: string, saw: unknown, ok: boolean) => void;
async function trial(id: string, width: Width, body: (that: That) => Promise<void>) {
  const bad: string[] = [];
  const that: That = (what, wanted, saw, ok) => {
    const s = `${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").replace(/\s+/g, " ").slice(0, 480)}`;
    process.stdout.write(`T327R | ${id} | ${s} | ${ok ? "ok" : "WRONG"}\n`); if (!ok) bad.push(s);
  };
  try { await body(that); } catch (e) { that("the trial runs to its end", "no stop", String((e as Error).message).split("\n")[0], false); }
  if (bad.length) throw new Error(bad.join("\n"));
}

/** The next request of this kind gets no answer. "cut": the server never has it. "lost": the server stores it. */
async function noAnswer(d: Desk, method: "PATCH" | "DELETE", how: "cut" | "lost") {
  const met = { cut: 0, stored: 0, says: [] as string[] }; let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback();
    left = 0;
    if (how === "cut") met.cut++;
    else {
      const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
      await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers).then(() => { met.stored++; }, e => { met.says.push(String((e as Error).message).split("\n")[0]!.slice(0, 160)); });
    }
    return route.abort("internetdisconnected").catch(() => {});
  });
  return met;
}

/* ---------- the controls, reached as an operator does ---------- */
/** A control on its tab: in the row of tabs or, on a phone, in the menu of the head; then the closed folds one by one. */
async function reach(d: Desk, css: string, name: string) {
  const { p } = d, it = p.locator(css).filter({ visible: true }).first(); if (await it.count()) return it;
  const words = new RegExp(`^\\s*${name}\\s*$`), tab = p.locator("[data-insp-tab-btn]").filter({ hasText: words, visible: true }).first();
  if (await tab.count()) await tab.click({ timeout: 4000 });
  else {
    const menu = p.locator(".offer-head .builder-menu"), entry = menu.locator(".builder-pop button").filter({ hasText: words, visible: true }).first();
    if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
    await entry.click({ timeout: 4000 });
  }
  await p.waitForTimeout(250);
  const fold = p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
  for (let i = 0; i < 12 && !await it.count() && await fold.count(); i++) { await fold.first().click({ timeout: 4000 }); await p.waitForTimeout(200); }
  if (!await it.count()) throw new Error(`SET-UP: no ${css} on the tab ${name}`);
  return it;
}
const chosen = async (d: Desk) => (await reach(d, '[data-insp-control="scr-lead-offer/partner/status"]', "Partner")).evaluate((e: any) => {
  const list = e.querySelector("select"); if (list) return String(list.selectedOptions[0]?.textContent ?? "").trim();
  return [...e.querySelectorAll('[aria-pressed="true"]')].map((x: any) => x.innerText.trim()).join("+") || "none";
}) as Promise<string>;
const theHeadline = (d: Desk) => reach(d, '[data-insp-control$="/headline"] input', "Card");
/** Offer ⋯, Archive; the browser's question is answered with yes by the desk. */
async function archive(d: Desk) {
  const menu = d.p.locator(".offer-head .builder-context"), entry = menu.locator(".builder-pop").locator("button, a, [role=menuitem]").filter({ hasText: /^\s*Archive\s*$/, visible: true }).first();
  if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
  const from = d.log.length; await entry.click({ timeout: 4000 });
  for (const end = Date.now() + 9000; Date.now() < end && !d.log.slice(from).some(e => e.done);) await nap(50);
  if (!d.log.slice(from).some(e => e.method === "DELETE")) throw new Error("SET-UP: Archive in the menu sends nothing");
  await nap(500);
}

/* ---------- what the page says, and what is stored ---------- */
const says = async (d: Desk) => ({ line: await lines(d, LINE), ...await d.p.evaluate(`(() => { const s = document.querySelector(".offer-head .offer-state"), u = document.querySelector(".offer-head .studio-unsaved"), b = [...document.querySelectorAll("[data-insp-host-save]")].find(e => e.checkVisibility());
  return { state: (s ? s.innerText : "no state").trim().toLowerCase(), unsaved: !!u && u.checkVisibility(), saveOn: !!b && !b.disabled }; })()`) as { state: string; unsaved: boolean; saveOn: boolean }, says: (await hear(d, "", "Save")).said });
const stored = (d: Desk) => ({ status: String(offer(d.w).status), headline: headline(d) });
/** Active and Mine on both sides, no sentence, nothing open. */
async function atRest(that: That, d: Desk, what: string) {
  const store = stored(d), s = await says(d), page = { headline: await (await theHeadline(d)).inputValue(), status: await chosen(d), state: s.state };
  that(`${what}: the store`, "active, Mine", store, store.status === "active" && store.headline === "Mine");
  that(`${what}: the page`, "Active, Mine", page, page.status === "Active" && page.state === "active" && page.headline === "Mine");
  that(`${what}: the sentence`, "never comes", { line: s.line, says: s.says }, !s.line);
  that(`${what}: nothing is open`, "nothing unsaved, Save is off", { unsaved: s.unsaved, saveOn: s.saveOn, says: s.says }, !s.unsaved && !s.saveOn);
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  it(`T327R.R14 an Archive that was not stored leaves nothing unsaved ${width}`, { timeout: T }, () => trial("R14", width, that => atDesk(width, { static_headline: "Old", status: "active" }, async d => {
    const cut = await noAnswer(d, "DELETE", "cut"); await archive(d);
    that("Archive cut before the server", "sent once, still active in the store", { cut: cut.cut, ...stored(d), ...await says(d) }, cut.cut === 1 && stored(d).status === "active");

    const lost = await noAnswer(d, "PATCH", "lost"), it = await theHeadline(d); await it.fill("Mine"); await it.blur(); await d.p.waitForTimeout(300);
    const sent = await press(d, "Save"), a = await says(d);
    that("Headline, its answer lost", "Mine stored, still active, no sentence, Save is on", { stored: lost.stored, refused: lost.says, sent, store: stored(d), ...a }, lost.stored === 1 && stored(d).headline === "Mine" && stored(d).status === "active" && !a.line && a.saveOn);

    const again = await press(d, "Save");
    // After a lost answer the page may be refused once, read what is stored and send again (decision 2): the last answer counts.
    that("Save again", "the last request answered well, before it at most one refused (412), Mine stored", { again, headline: headline(d) },
      / 2\d\d$/.test(again.at(-1) ?? "") && again.length <= 2 && again.slice(0, -1).every(s => / 412$/.test(s)) && headline(d) === "Mine");
    await atRest(that, d, "after Save again"); await d.go(); await atRest(that, d, "after a reload");
  })));
});
