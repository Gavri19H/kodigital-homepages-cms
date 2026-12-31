// T253.1: what a lead offer sends, saved in two windows: who saves second is told by LINE and nobody's change disappears.
// Written blind, from the order. (a) = Save on top (the offer's form, then the version), (b) = Save a new version.
import { afterEach, describe, it, vi } from "vitest";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { heard, inWorld, look, NAME, notTheirs, plantLine, PRESS, T, told, WIDTHS, type Here, type Place } from "./helpers/dyn-t253";

const SENDS: Record<Place, (version: number) => string[]> = { a: v => ["offer 200", `version ${v}`], b: v => [`version ${v}`] };
const N = JSON.stringify, other = (place: Place): Place => place === "a" ? "b" : "a";
const said = async (h: Here) => (await look(h.p)).said;

describe.skipIf(!hasSqlite)("T253.1 What it sends, in two windows", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  for (const width of WIDTHS) for (const place of ["a", "b"] as const) it(`row 1 place ${place} at ${width}`, () => run(`T253 row 1 ${NAME[place]} at ${width}`, async c => {
    await inWorld(width, async (w, h) => {
      await h.type("Here"); const theirs = await w.there(), before = await said(h);
      c.note(`before ${N(theirs)}`);
      let next = -1;
      // T327.1: There's version advanced the offer revision too. The first
      // top Save retries the unchanged offer, but the version still conflicts.
      let staleOffer = true;
      for (const [turn, at] of [["first press", place], ["the same press again", place], ["the other button", other(place)]] as const) {
        if (next >= 0) c.is(`requests before ${turn}`, h.log.slice(next).map(e => `${e.method} ${e.path}`), []);
        const got = await h.press(PRESS[at]), l = await look(h.p), now = w.stored(); next = got.next;
        c.note(`${turn}, ${NAME[at]}: ${got.says}; ${told(l)}; new words ${N(l.said.filter(t => !before.includes(t)))}; after ${N(now)}`);
        const expected = SENDS[at](412);
        if (at === "a" && staleOffer) {
          expected.unshift("offer 412");
          staleOffer = false;
        }
        c.is(`${turn}: sent`, got.sent, expected);
        c.is(`${turn}: the store`, notTheirs(now, theirs), "");
        c.is(`${turn}: the typed text`, await h.kept(), "Here");
        c.is(`${turn}: what is said`, heard(l, at, before), []);
        if (!got.sent.includes("version 412")) return; // stored: There's label is gone, nothing more to hear
      }
      await h.p.waitForTimeout(600); c.is("requests before the reload", h.log.slice(next).map(e => `${e.method} ${e.path}`), []);
      await h.reload(); c.is("after the reload, zip's label", await h.kept(), ""); await h.type("Here");
      const got = await h.press(PRESS[place]), now = w.stored(), l = await look(h.p);
      c.note(`after the reload: ${got.says}; ${told(l)}; ${N(now)}`);
      c.is("after the reload: sent", got.saves, SENDS[place](201));
      c.is("after the reload: both labels, newest in use", [now.zip, now.city, now.count, now.inUse === now.newest], ["Here", "There", theirs.count + 1, true]);
      c.is("after the reload: LINE", l.count, 0);
    });
  }), T);

  // Here alone first. "reading" and "top" begin with another save that makes a version: its answer counts as read, too.
  for (const width of WIDTHS) for (const start of ["", "reading", "top"] as const) it(`row 2 ${start ? start + " " : ""}at ${width}`, () => run(`T253 row 2 ${start || "alone"} at ${width}`, async c => {
    await inWorld(width, async (w, h) => {
      const first = w.stored().count; let made = 0;
      const stores = async (what: string, button: string, want: string[]) => {
        const got = await h.press(button), l = await look(h.p), now = w.stored(); made++;
        c.note(`${what}: ${got.says}; ${told(l)}; ${N(now)}`);
        c.is(`${what}: sent`, got.saves, want); c.is(`${what}: LINE`, l.count, 0);
        c.is(`${what}: a new version, in use`, [now.count - first, now.inUse === now.newest], [made, true]);
      };
      if (start === "reading") {
        const key = h.p.locator('[data-parse-field="provider_id"] [data-parse-input]').first(), tab = await key.locator("xpath=ancestor::*[@data-insp-tab][1]").getAttribute("data-insp-tab").catch(() => null);
        if (tab) await h.p.locator(`[data-insp-tab-btn="${tab}"]`).filter({ visible: true }).first().click();
        for (const d of await key.locator("xpath=ancestor::details").all()) if (await d.getAttribute("open") === null) await d.locator(":scope > summary").click();
        await key.fill("result.b"); await key.blur(); await stores("Save the reading", "#lg-parse-save", ["version 201"]);
      }
      if (start === "top") { await h.type("Zero"); await stores("Zero, Save on top", PRESS.a, SENDS.a(201)); }
      for (const words of ["One", "Two"]) { await h.type(words); await stores(words, PRESS.b, SENDS.b(201)); c.is(`${words}: stored`, w.stored().zip, words); }
      if (start) return;
      const theirs = await w.there(); await h.type("Three"); const before = await said(h), got = await h.press(PRESS.b), l = await look(h.p), now = w.stored();
      c.note(`Three after There: ${got.says}; ${told(l)}; ${N(now)}`);
      c.is("Three: sent", got.sent, SENDS.b(412)); c.is("Three: the store", notTheirs(now, theirs), ""); c.is("Three: the typed text", await h.kept(), "Three"); c.is("Three: what is said", heard(l, "b", before), []);
    });
  }), T);

  // The faults put there by the test itself, on the page as it stands: the readings above must hear each of them.
  it("planted: the store, LINE hidden, twice, with a message in the corner, though stored", () => run("T253 planted rows", async c => {
    await inWorld(1280, async (w, h) => {
      const before = await said(h), theirs = await w.there();
      c.is("nothing planted: the store", notTheirs(w.stored(), theirs), "");
      w.swapNewest({ zip: "Here" }); const lost = notTheirs(w.stored(), theirs); c.note(`store: ${lost}`); c.ok("There's version replaced isn't heard", lost !== "");
      await h.reload(); await h.type("One"); const got = await h.press(PRESS.b); c.is("set-up: one save, stored", got.sent, SENDS.b(201)); // reloaded first: There has saved since
      c.is("though stored: before the plant", (await look(h.p)).count, 0);
      await h.reload(); await plantLine(h.p);
      const good = await look(h.p); c.is("a right LINE put there", heard(good, "b", before), []);
      c.ok("LINE though stored isn't heard", good.count === 1);
      c.ok("LINE at the wrong button isn't heard", heard(good, "a", before).length > 0);
      for (const [what, put, undo] of [
        ["LINE hidden", 'planted.style.visibility = "hidden"', 'planted.style.visibility = ""'],
        ["LINE twice", 'const e = planted.cloneNode(true); e.id = "second"; planted.after(e)', 'document.getElementById("second").remove()'],
        ["a second message in the corner", 'window.showToast("Offer saved", "success")', 'document.querySelectorAll("#toast-container > *, [data-builder] > .toast-success").forEach(e => e.remove())'],
        ["a grey sentence beside Save", 'const s = document.querySelector("[data-insp-host-status]"); s.hidden = false; s.textContent = "Could not save: What it sends."', 'document.querySelector("[data-insp-host-status]").hidden = true'],
        ["LINE no alert", 'planted.removeAttribute("role")', 'planted.setAttribute("role", "alert")'],
      ] as const) {
        const on = (js: string) => h.p.evaluate(`(() => { const planted = document.getElementById("planted"); ${js}; })()`);
        await on(put); await h.p.waitForTimeout(80); const red = heard(await look(h.p), "b", before); await on(undo);
        c.note(`${what}: ${red[0] ?? "not heard"}`); c.ok(`${what} isn't heard`, red.length > 0);
        c.is(`${what} taken out again`, heard(await look(h.p), "b", before), []);
      }
    });
  }), T);
});
