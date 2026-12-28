// T338. The Save of the panel, on 'Alignment' of a Slider and of a Trust. Written blind, before the build. Taken over from dyn-t337-2-save.
import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { bodyOf, drawn, ELSEWHERE, kept, N, put, REFUSED, SIZES, sizeOf, UNSURE, withSave, type Lines, type SaveRow } from "./helpers/dyn-t338-save";
import { byName, settle } from "./helpers/dyn-t247-pieces";
import { phone } from "./helpers/dyn-t226-page";
import { visitor } from "./helpers/t41-stage";

/** Not live: no site shows it, so Save doesn't ask 'Save for all' and stays under the hand. */
async function offline(r: SaveRow) { (r.w.s.db as any).prepare("UPDATE leadgen_site_quotes SET enabled=0").run(); await r.reload(); }
async function reloaded(r: SaveRow, t: Lines, what: string, want: string) {
  await r.reload(); t.is(what + ", reloaded: the panel shows", want, await r.shown());
}
const canvasOf = async (r: SaveRow, q: string): Promise<string> => {
  for (let i = 0; ; i++) try { return await drawn(await (await r.p.locator(phone).elementHandle())!.contentFrame(), q, r.part); }
  catch (e) { if (i > 2 || !/context was destroyed|detached/i.test(String(e))) throw e; await r.p.waitForTimeout(1000); } // the canvas draws itself anew
};

/** Cases 1 and 2 ask for what T337 repaired in the studio's script: they wait until that repair is in this version, then run and count. */
const studio = readFileSync(new URL("../src/admin/leadgen/ui-section-studio.ts", import.meta.url), "utf8");
const hasT337 = /\b(storedAlready|focusSaveAgain)\b/.test(studio);

describe.skipIf(!hasSqlite)("T338 the panel's Save", () => {
  for (const width of [390, 1280]) for (const kind of ["slider", "trust"] as const) {
    const row = (n: number | string, what: string, test: (r: SaveRow, t: Lines) => Promise<void>) => {
      const name = `T338-save-panel-${n} ${what} ${kind} ${width}`, waits = (n === 1 || n === 2) && !hasT337;
      if (waits) process.stdout.write(`T338 | ${name} | waits for T337: its repair is not in this version\n`);
      it.skipIf(waits)(name, () => withSave("T338-save-panel-" + n, kind, width, test), 150_000);
    };
    const at = SIZES[kind]!, [a, b, c] = at.picks, first = at.start ?? "nothing";

    row(1, "refused by the server", async (r, t) => {
      let before = first;
      for (const [fault, sentence, want] of [["400", REFUSED, a], ["500", UNSURE, b], ["no connection", UNSURE, c]] as const) {
        await r.choose(want); r.fault = fault;
        const sent = await r.hit(), said = await r.said();
        t.is(fault + ": the sentence", sentence, N(said), await r.has(sentence));
        t.is(fault + ": no word of the server", "none", N(said), !said.some(s => /words of the server/.test(s)));
        t.is(fault + ": what was picked stays", want, await r.shown());
        t.is(fault + ": the store", before, await r.stored());
        r.fault = ""; const again = await r.hit();
        t.is(fault + ": pressed again it is stored", kept(at, want), await r.stored());
        if (fault !== "400") t.is(fault + ": the next press reads first, then sends", "GET of the section, then PATCH", `${r.before.says}; ${sent}, then ${again}`, r.before.read, true);
        t.is(fault + ": the sentence is gone after it", "no line", N(await r.said()), !await r.has(sentence));
        before = kept(at, want);
      }
      await reloaded(r, t, "after all three", c);
    });

    /** Picks v and presses Save; the server stores it, its answer is lost. */
    const lose = async (r: SaveRow, v: string) => {
      await r.choose(v); r.fault = "lost"; const from = r.log.length, sent = await r.hit(); r.fault = "";
      return { from, sent };
    };

    row(2, "the answer is lost", async (r, t) => {
      t.t337 = true;
      const { from, sent } = await lose(r, a);
      t.is("the server stored it", a, await r.stored());
      t.is("what was picked stays", a, await r.shown());
      const open = await r.has(UNSURE), said = N(await r.said());
      t.is("the sentence, or already read again and saved", UNSURE + " or a reading after it", `${sent}; ${said}`, open || /PATCH \d+ .*> GET \d/.test(sent));
      const again = open ? await r.hit() : "not pressed, already read";
      // Decision 11: the page reads first; what the reading shows as stored is not sent again.
      let n = r.patches(from).length, order = r.order(from);
      t.is("it is stored already: read, not sent again", "one PATCH in all, then a GET", `${n} PATCH; ${order}; ${again}`, n === 1 && /^PATCH > GET/.test(order));
      t.is("the page says it is saved", "Saved.", N(await r.said()), r.saved);
      t.is("the line is gone after the reading", "no line", `${again}; ${N(await r.said())}`, !await r.has(UNSURE));
      t.is("the panel shows it", a, await r.shown());
      t.is("stored once", a, await r.stored());
      await reloaded(r, t, "lost answer", a);
    });

    row(2, "the answer is lost, then another pick", async (r, t) => {
      let n = 0, order = ""; t.t337 = true;
      // Slider: nothing stored before, so both picks are new. Trust has two choices: the second pick is what was stored before.
      const plan: [string | undefined, string, string][] = kind === "slider" ? [[undefined, "Left", "Right"], [undefined, "Right", "Left"]] : [[undefined, "Left", "Centre"], ["Left", "Centre", "Left"]];
      for (const [from, lost, pick] of plan) {
        const what = `stored ${from ?? "nothing"}, ${lost} lost, then ${pick}`, body = structuredClone(r.body);
        put(bodyOf(body), from); await r.seed(body); await r.reload();
        const next = await lose(r, lost);
        t.is(what + ": the server stored the first one", kept(at, lost), await r.stored());
        await r.choose(pick); const last = await r.hit(), rest = await r.rest();
        n = r.patches(next.from).length; order = r.order(next.from);
        t.is(what + ": read, then only the new pick is sent", "PATCH > GET > PATCH", `${n} PATCH; ${order}; ${last}`, /^PATCH > (GET > )+PATCH( > GET)*$/.test(order));
        const stored = await r.stored(), shown = await r.shown();
        t.is(what + ": stored, shown, said to be saved", `${kept(at, pick)}, ${pick}, Saved.`, `${stored}, ${shown}; ${rest.says}`, stored === kept(at, pick) && shown === pick && rest.ok);
      }
    });

    row(2, "the answer is lost, another window saved meanwhile", async (r, t) => {
      t.t337 = true;
      const headline = async () => String((await r.w.s.send("GET", r.section)).headline_text);
      const one = await lose(r, a); t.is("the server stored it", a, await r.stored());
      await r.seed({ headline_text: "Their headline" });
      let sent = await r.hit(); const n = r.patches(one.from).length;
      t.is("they changed the headline: theirs is kept, ours is stored", `Their headline, ${a}`, `${await headline()}, ${await r.stored()}`);
      t.is("they changed the headline: ours is not sent again", "one PATCH in all", `${n} PATCH; ${r.order(one.from)}; ${sent}`, n === 1);
      t.is("they changed the headline: the page says it is saved and shows ours", "Saved., " + a, `${N(await r.said())}, ${await r.shown()}`, r.saved && await r.shown() === a);

      await r.seed(r.body); await r.reload(); await lose(r, a); t.is("the server stored it, second time", a, await r.stored());
      const x = await r.f.read(); put(bodyOf(x), at.theirs); await r.seed({ content_json: x.content_json });
      sent = await r.hit();
      t.is("they changed the same setting: theirs is kept", at.theirs, `${await r.stored()}; ${sent}`, await r.stored() === at.theirs);
      t.is("they changed the same setting: the page says so", ELSEWHERE, `${N(await r.said())}, shown ${await r.shown()}`, await r.has(ELSEWHERE));
    });

    row(3, "another window saved in between", async (r, t) => {
      for (const same of [false, true]) {
        const what = same ? "they changed the same setting" : "they changed the headline";
        await r.seed(r.body); await r.reload(); await r.choose(a);
        const theirs = same ? await r.f.read() : { headline_text: "Their headline" } as any;
        if (same) { const x = bodyOf(theirs); put(x, at.theirs); }
        await r.seed(theirs);
        const sent = await r.hit(), said = N(await r.said()), now = await r.f.read(), size = sizeOf(bodyOf(now), r.at), shown = await r.shown();
        const told = !/"Saved\."/.test(said) && /again|another|changed|newer|reload|not saved/i.test(said);
        if (!same) t.is(what + ": theirs is kept", "Their headline", String((await r.w.s.send("GET", r.section)).headline_text));
        t.is(what + ": ours is stored, or still picked and the page says so", a + (same ? " told" : ""), `stored ${size}, shown ${shown}, ${sent}, says ${said}`,
          same ? told && shown === a && size === at.theirs : size === a || told && shown === a);
      }
    });

    row(4, "pressed twice", async (r, t) => {
      t.t337 = true;
      await offline(r); await r.choose(a); const from = r.log.length, sent = await r.hit(x => x.dblclick());
      t.is("sent once", 1, r.patches(from).length); t.is("the section is not live", "no question", sent, !sent.includes("Save for all"));
      t.is("stored", a, await r.stored());
      t.is("no red line", "none", `${sent}; ${N(await r.said())}`, !await r.has(REFUSED) && !await r.has(UNSURE));
      await reloaded(r, t, "pressed twice", a);
    });

    row(5, "left with something unsaved", async (r, t) => {
      const { p } = r, asked: string[] = []; let stay = true;
      p.removeAllListeners("dialog");
      p.on("dialog", d => { asked.push(d.type() + " " + d.message()); (stay ? d.dismiss() : d.accept()).catch(() => {}); });
      const leave = async () => {
        await p.locator(".studio-back").filter({ visible: true }).first().click({ noWaitAfter: true }); await p.waitForTimeout(1200);
        const own = p.locator("[role=dialog],[role=alertdialog],dialog").filter({ visible: true });
        if (!asked.length && await own.count()) {
          asked.push("own " + await own.first().innerText());
          await own.first().getByRole("button", { name: stay ? /stay|cancel|keep/i : /leave|discard|without/i }).first().click(); await p.waitForTimeout(1200);
        }
      };
      const url = p.url(); await r.choose(a); await leave();
      t.is("the page asks", "one question", asked, asked.length === 1);
      t.is("stay: the page stands", url, p.url());
      t.is("stay: the choice is kept", a, await r.shown());
      t.is("stay: nothing stored", first, await r.stored());
      stay = false; asked.length = 0; await leave(); await p.waitForTimeout(1000);
      t.is("leave: asked and gone", "one question, another page", `${N(asked)} ${p.url()}`, asked.length === 1 && p.url() !== url);
      t.is("leave: nothing stored", first, await r.stored());
      await p.goto(r.f.edit, { waitUntil: "domcontentloaded" }); await r.open();
      t.is("opened again: the old choice", r.began, await r.shown());
    });

    row(6, "a copied part and a version B keep it", async (r, t) => {
      const { p, w, f } = r, old = await canvasOf(r, f.q);
      // Room to move: the Slider narrower than its place, through its own Width.
      if (kind === "slider") {
        const done = await r.narrow(); t.note("the Slider made narrower", done || "the panel has no Width", done ? "SEEN" : "NOT HERE");
      }
      const stands = (what: string, saw: string) => saw.startsWith("no room") ? t.note(what, saw + ": as wide as its place", "NO ROOM") : t.is(what, a, saw, saw.startsWith(a));
      await r.choose(a); await r.hit(); t.is("stored", a, await r.stored());
      const now = await canvasOf(r, f.q);
      t.note("the canvas before", old, "SEEN"); stands("the canvas draws it", now);
      const db = w.s.db as any, versions = () => db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=(SELECT id FROM leadgen_funnels WHERE public_id=?)").all([...w.parts.values()][0]!.funnel).map((x: any) => x.public_id) as string[];
      let which = "";
      const seen = async () => { const v = await visitor(w.s, f.slug, width, { still: true }); try {
        const page = String(await v.evaluate(`document.documentElement.outerHTML+performance.getEntriesByType("resource").map(e=>e.name).join(" ")`));
        which = versions().filter(x => page.includes(x)).join("+") || "not named on the page"; return await drawn(v, f.q, r.part); } finally { await v.context().close(); } };
      const live = await seen(); stands("the visitor sees it", live);
      // The version: its own funnel row, all visitors to it.
      const [old1] = versions(), had = versions();
      await w.s.send("POST", `/variants/${old1}/fork`, { arm: { start: true, share_bp: 5000 } });
      const id = versions().find(x => !had.includes(x))!;
      db.prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp=0 WHERE public_id=?").run(old1);
      db.prepare("UPDATE leadgen_funnel_variants SET status='active', traffic_allocation_bp=10000 WHERE public_id=?").run(id);
      t.is("version B: the visitor gets the same place", live, await seen());
      t.is("version B: the only one with visitors", `${id} 10000`, (db.prepare("SELECT public_id, traffic_allocation_bp AS bp FROM leadgen_funnel_variants WHERE traffic_allocation_bp>0 AND public_id IN (?,?)").all(old1, id) as any[]).map(x => x.public_id + " " + x.bp).join());
      if (which === "not named on the page") t.note("version B: the visitor's page is of B", which + "; the old version has no share", "NOT SEEN"); else t.is("version B: the visitor's page is of B", id, which);
      await p.goto(f.edit + "&variant=" + id, { waitUntil: "domcontentloaded" }); await r.open();
      t.is("version B: the panel shows", a, await r.shown());
      t.is("version B: the canvas draws it", now, await canvasOf(r, f.q));
      // The copy, from the menu of the part in the outline.
      const line = p.locator(`[data-outline-qid="${f.q}"]`), more = line.locator("button,summary").filter({ visible: true });
      await line.first().hover(); let item = p.getByText(/^(Duplicate|Copy|Make a copy)$/).filter({ visible: true });
      for (let i = 0; i < await more.count() && !await item.count(); i++) { await more.nth(i).click(); await p.waitForTimeout(300); }
      if (!await item.count()) { t.is("the copy: Duplicate in the part's menu", "Duplicate", N(await p.locator("[role=menuitem],[role=menu] button").filter({ visible: true }).allInnerTexts()) + " of " + N(await more.evaluateAll((es: any[]) => es.map(e => e.outerHTML.slice(0, 110)))), false); return; }
      await item.first().click(); await settle(p); await p.waitForTimeout(500); const sent = await r.hit();
      const parts = (await f.read()).content_json.components.filter((x: any) => x.question_id === f.q || !r.body.content_json.components.some((y: any) => y.question_id === x.question_id));
      t.is("the copy is stored with the choice, the first one keeps it", [a, a], parts.map((x: any) => sizeOf(x, r.at)));
      const copy = parts.find((x: any) => x.question_id !== f.q); t.is("the copy has a name of its own", "another id", `${copy?.question_id}; ${sent}`, !!copy);
      if (copy) t.is("the copy is drawn as the first", await canvasOf(r, f.q), await canvasOf(r, copy.question_id));
    });

    // The choice shown with nothing stored: picked, it takes the setting out of the store and is drawn all the same.
    if (kind === "slider") row(6, "'Centre' takes the setting out of the store", async (r, t) => {
      const done = await r.narrow(); t.note("the Slider made narrower", done || "the panel has no Width", done ? "SEEN" : "NOT HERE");
      const look = async (when: string) => {
        t.is(when + ": nothing is stored", "nothing", await r.stored());
        t.is(when + ": the panel shows", "Centre", await r.shown());
        const canvas = await canvasOf(r, r.f.q), v = await visitor(r.w.s, r.f.slug, width, { still: true });
        try {
          const live = await drawn(v, r.f.q, r.part);
          for (const [where, saw] of [["the canvas", canvas], ["the visitor's page", live]] as const)
            if (saw.startsWith("no room")) t.note(`${when}: ${where}`, saw + ": as wide as its place", "NO ROOM"); else t.is(`${when}: ${where} draws it in the middle`, "Centre", saw, saw.startsWith("Centre"));
        } finally { await v.context().close(); }
      };
      t.is("before: 'Left' is stored", "Left", await r.stored());
      await r.choose("Centre"); const sent = await r.hit(); t.is("sent once", "one PATCH", sent, r.patches().length === 1);
      await look("saved"); await r.reload(); await look("reloaded");
    });

    row(4, "pressed again while one runs", async (r, t) => {
      t.t337 = true;
      const { p } = r, all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
      await offline(r);
      await r.choose(a); r.fault = "400";
      /** Save by Space; the refusal comes after 1.2 s, and never before `second` is done. A second that goes elsewhere stays there. */
      const again = async (what: string, second: () => Promise<string | void>, leaves = false) => {
        for (let i = 0; i < 60 && await r.saveButton.isDisabled(); i++) await p.waitForTimeout(50);
        let free = () => {}; const done = new Promise<void>(x => { free = x; }), from = r.log.length;
        r.hold = () => Promise.all([done, new Promise(x => setTimeout(x, 1200))]);
        let went = "", did: string | void = "", live = false;
        try {
          await r.saveButton.focus(); await p.keyboard.press("Space");
          for (let i = 0; i < 60 && !r.patches(from).length; i++) {
            if (await all.count()) { live = true; await all.first().focus(); await p.keyboard.press("Space"); await p.waitForTimeout(100); }
            await p.waitForTimeout(50);
          }
          await p.waitForTimeout(200);
          t.is(what + ": the Save runs", "one PATCH, no answer yet", r.patches(from).map(x => "PATCH " + x.status).join(" > ") || "nothing sent", r.patches(from).length === 1 && !r.patches(from)[0]!.status);
          t.is(what + ": the section is not live", "no question", live ? "'Save for all' asked" : "no question");
          did = await second(); await p.waitForTimeout(100); went = await r.focus();
        } finally { free(); }
        for (let i = 0; i < 100 && r.patches(from).some(x => !x.status); i++) await p.waitForTimeout(50);
        await p.waitForTimeout(1500); await settle(p);
        const f = await r.focus(), more = `${did ? did + "; " : ""}while it ran ${went}; Save ${await r.saveButton.isDisabled() ? "off" : "on"}; ${r.patches(from).map(x => "PATCH " + x.status).join(" > ")}; ${N(await r.said())}`;
        if (!leaves) return void t.is(what, "Save", `${f}; ${more}`, f === "Save");
        if (t.is(what + ": the keyboard is elsewhere", "another field", went, went !== "nothing" && went !== "Save")) t.is(what + ": it stays there", went, `${f}; ${more}`, f === went);
      };
      await again("Space once more", () => p.keyboard.press("Space"));
      await again("Shift alone", () => p.keyboard.press("Shift"));
      await again("the mouse once more on Save", async () => {
        const at = (await r.saveButton.boundingBox())!, x = at.x + at.width / 2, y = at.y + at.height / 2;
        const under = await p.evaluate(`(()=>{const e=document.elementFromPoint(${x},${y});return e?.closest("#lg-section-save")?"Save":e?.tagName??"nothing"})()`);
        await p.mouse.click(x, y); return "under the mouse " + under;
      });
      await again("Tab", async () => { await p.keyboard.press("Tab"); if (await r.focus() === "nothing") { await p.keyboard.press("Shift+Tab"); return "Tab, then Shift+Tab"; } }, true);
      await again("a click into another field", async () => {
        const fields = p.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]), textarea").filter({ visible: true });
        for (const field of (await fields.all()).slice(0, 6)) if (await field.isEnabled() && await field.click({ timeout: 1000 }).then(() => true, () => false)) return "clicked a field";
        await (await byName(r.control, a)).click({ timeout: 1000 }).catch(() => {}); return "no field in reach, clicked the choice " + a;
      }, true);
      t.is("refused each time: nothing stored", first, await r.stored());
      r.hold = null; r.fault = ""; await r.hit(); t.is("then stored once", a, await r.stored());
    });
  }
});
