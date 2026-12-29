// T323. The Save of Screen settings ('Header' goes to the funnel, 'Sheet slides up' to the section, one press stores both) and of Section ('Subtitle').
// Written blind, before the build. RUN (from api): npx vitest run -t "390" test/dyn-t323-4-save.test.ts; smaller: -t "save-screen-1", "save-panel" and so on.
import { afterAll, beforeAll, describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { openKit, VISITOR, type Obj } from "./helpers/t02-nothing-lost";
import { HEADER, N, REFUSED, SHOW, SLIDES, SUBTITLE, trial, UNSURE, vis, type Fault, type Kit, type Lines, type SaveStage, type Setting } from "./helpers/dyn-t323-save";

const TOLD = /not saved|not confirmed|another window|changed (in|by|else)|reload|try again/i;
const each = async (list: Setting[], read: (x: Setting) => Promise<string>) => { const out: string[] = []; for (const x of list) out.push(`${x.name}: ${await read(x)}`); return out.join(", "); };
const want = (list: Setting[], v: (x: Setting) => string) => list.map(x => `${x.name}: ${v(x)}`).join(", ");
const values = (list: Setting[], v: "start" | "ours") => want(list, x => x[v]);
async function pick(s: SaveStage) { for (const x of s.settings) await s.choose(x, x.ours); }
async function all(s: SaveStage, t: Lines, what: string, v: "start" | "ours", t337 = false) {
  t.is(`${what}: stored`, values(s.settings, v), await each(s.settings, x => s.stored(x)), undefined, t337);
  await s.load(); t.is(`${what}: reloaded, the panel shows`, values(s.settings, v), await each(s.settings, x => s.shown(x)), undefined, t337);
}
const noServer = (t: Lines, what: string, s: SaveStage) => t.is(`${what}: no word of the server`, "none", [...s.heard], ![...s.heard].some(x => /words of the server/.test(x)));
const has = (list: Iterable<string>, words: string) => [...list].some(x => x.includes(words));

describe.skipIf(!hasSqlite)("T323 the Save", () => {
  for (const width of [390, 1280]) describe(`${width}`, () => {
    let kit: Kit;
    beforeAll(async () => { kit = await openKit({ hasTouch: width === 390 }); }, 60_000);
    afterAll(async () => { await kit?.close(); });
    for (const [kind, settings] of [["screen", [HEADER, SLIDES]], ["panel", [SUBTITLE]]] as [string, Setting[]][]) {
      const popup = kind === "screen";
      const row = (n: number, what: string, run: (s: SaveStage, t: Lines) => Promise<void>, list = settings, pop = popup) =>
        it(`T323-save-${kind}-${n} ${what} ${width}`, () => trial(kit, `T323-save-${kind}-${n}`, width, list, pop, run), 220_000);

      for (const fault of ["400", "500", "no connection"] as Fault[]) row(1, `refused, ${fault}`, async (s, t) => {
        const sentence = fault === "400" ? REFUSED : UNSURE; await pick(s); s.fault = fault;
        const sent = await s.hit(), said = await s.standing();
        t.is(`${fault}: the sentence stands`, sentence, `${N(said)}; ${sent}`, has(said, sentence)); noServer(t, fault, s);
        t.is(`${fault}: nothing says it is saved`, "no 'Saved.'", [...s.heard], ![...s.heard].some(x => /^Saved\b/.test(x)));
        t.is(`${fault}: what was picked stays`, values(settings, "ours"), await each(settings, x => s.shown(x)));
        t.is(`${fault}: the store`, values(settings, "start"), await each(settings, x => s.stored(x)));
        s.fault = ""; const from = s.log.length, again = await s.hit(), next = s.log.slice(from).filter(x => x.half === "section");
        if (fault !== "400") t.is(`${fault}: the next press reads first, then sends`, "read section > WRITE section", again, !!next[0] && !next[0].write && next.some(x => x.write), true);
        const after = await s.standing(); t.is(`${fault}: the sentence is gone after it`, "no line", after, !has(after, sentence));
        await all(s, t, `${fault}, pressed again`, "ours");
      });

      if (kind === "screen") for (const [half, other] of [[HEADER, SLIDES], [SLIDES, HEADER]] as const) for (const fault of ["400", "500"] as Fault[])
        row(1, `one Save of two, only ${half.name} refused, ${fault}`, async (s, t) => {
          const what = `only ${half.name} refused, ${fault}`; await pick(s); s.fault = fault; s.at = half.half;
          const sent = await s.hit(), said = await s.standing(), sentence = fault === "400" ? REFUSED : UNSURE;
          t.is(`${what}: it says so`, sentence, `${N(said)}; ${sent}`, has(said, sentence)); noServer(t, what, s);
          t.is(`${what}: the refused one stays picked`, half.ours, await s.shown(half));
          t.is(`${what}: the refused one is not stored`, half.start, await s.stored(half));
          t.is(`${what}: the other one, stored and shown, or nothing stored of both`, other.ours, `stored ${await s.stored(other)}, shown ${await s.shown(other)}`, await s.shown(other) === other.ours);
          const before = await s.stored(other); s.fault = ""; const from = s.log.length, again = await s.hit();
          if (before === other.ours) t.is(`${what}: pressed again, the stored one is not sent again`, `no write of ${other.name}`, again, !s.writes(other.half, from).length);
          const after = await s.standing(); t.is(`${what}: the sentence is gone after it`, "no line", after, !has(after, sentence));
          await all(s, t, `${what}, pressed again`, "ours");
        });

      for (const at of settings) row(2, `the answer of ${at.name} is lost, then Save again`, async (s, t) => {
        const t337 = at.half === "section", what = `${at.name} lost`; await pick(s); s.fault = "lost"; s.at = at.half; const from = s.log.length, sent = await s.hit(); s.fault = "";
        t.is(`${what}: the server stored it`, at.ours, await s.stored(at)); t.is(`${what}: what was picked stays`, values(settings, "ours"), await each(settings, x => s.shown(x)));
        const said = await s.standing(), open = has(said, UNSURE);
        t.is(`${what}: the sentence, or already read again and saved`, UNSURE, `${N(said)}; ${sent}`, open || has(s.heard, "Saved") || new RegExp(`WRITE ${at.half} \\d+ > .*read ${at.half} 200`).test(sent), t337);
        const again = open ? await s.hit() : "not pressed", list = s.log.slice(from).filter(x => x.half === at.half), first = list.findIndex(x => x.write);
        t.is(`${what}: sent once`, "one write", s.order(from), s.writes(at.half, from).length === 1, t337);
        t.is(`${what}: read after it`, "a reading after the write", `${again}`, list.slice(first + 1).some(x => !x.write && x.status === 200), t337);
        const after = await s.standing(); t.is(`${what}: the line is gone`, "no line", after, !has(after, UNSURE), t337);
        await all(s, t, what, "ours");
      });

      row(3, "another window saved in between", async (s, t) => {
        await pick(s); // they change something else
        await kit.send("PATCH", `/sections/${s.section}`, { headline_text: "Their headline" });
        const [first, , last] = s.quote.sections;
        if (kind === "screen") await s.putFlow({ v: 1, screens: [{ section: first, header: "hide" }, { section: s.section, logo: "hide" }] });
        const sent = await s.hit(), said = await s.standing(), told = [...s.heard].some(x => TOLD.test(x));
        t.is("they changed the headline: theirs is kept", "Their headline", (kit.database.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id=?").get(s.section) as Obj).headline_text);
        if (kind === "screen") {
          const rows = (s.flow().screens ?? []) as Obj[];
          t.is("they hid the header of the first screen and the logo here: theirs is kept", "hide, hide", `${rows.find(x => x.section === first)?.header}, ${rows.find(x => x.section === s.section)?.logo}; ${sent}`, rows.find(x => x.section === first)?.header === "hide" && rows.find(x => x.section === s.section)?.logo === "hide");
          t.is("the last screen stays as it was", undefined, rows.find(x => x.section === last));
        }
        for (const x of s.settings) { const kept = await s.stored(x), shown = await s.shown(x);
          t.is(`${x.name}: ours is stored, or still picked and the page says so`, x.ours, `stored ${kept}, shown ${shown}, says ${N(said)}`, shown === x.ours && (kept === x.ours || told)); }
      });
      const same = settings.at(-1)!;
      row(3, `another window saved the same setting, ${same.name}`, async (s, t) => {
        await s.choose(same, same.ours);
        await kit.send("PATCH", `/sections/${s.section}`, same === SUBTITLE ? { subheadline_text: same.theirs } : { dyn: { popup_sheet: { enter_ms: Number(same.theirs) } } });
        const sent = await s.hit(), told = [...s.heard].some(x => TOLD.test(x));
        t.is("the same setting: theirs is kept", same.theirs, `${await s.stored(same)}; ${sent}`, await s.stored(same) === same.theirs);
        t.is("the same setting: the page says so", "a sentence", [...s.heard], told); t.is("the same setting: ours stays picked", same.ours, await s.shown(same));
      });

      row(4, "pressed twice, also while one runs", async (s, t) => {
        const twice = async (what: string, how: Parameters<SaveStage["hit"]>[0]) => {
          const from = s.log.length, sent = await s.hit(how);
          for (const half of [...new Set(settings.map(x => x.half))]) t.is(`${what}: the ${half} is sent once`, 1, s.writes(half, from).length);
          t.is(`${what}: no red line`, "none", `${N([...s.heard])}; ${sent}`, !has(s.heard, REFUSED) && !has(s.heard, UNSURE));
        };
        await pick(s); await twice("two quick presses", async b => { const r = (await b.boundingBox())!, x = r.x + r.width / 2, y = r.y + r.height / 2; for (let i = 0; i < 2; i++) await (width === 390 ? s.p.touchscreen.tap(x, y) : s.p.mouse.click(x, y)); });
        await all(s, t, "two quick presses", "ours");
        for (const x of settings) await s.choose(x, x.start);
        s.hold = 1500; await twice("pressed while one runs", async b => { await s.press(b); for (let i = 0; i < 2; i++) { await s.p.waitForTimeout(500); const r = await b.boundingBox().catch(() => null); if (r) await (width === 390 ? s.p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2) : s.p.mouse.click(r.x + r.width / 2, r.y + r.height / 2)); } });
        s.hold = 0; await all(s, t, "pressed while one runs", "start");
      });

      for (const at of settings) row(5, `left with ${at.name} unsaved`, async (s, t) => {
        const { p } = s, asked: string[] = []; let stay = true; p.removeAllListeners("dialog");
        p.on("dialog", d => { asked.push(`${d.type()} ${d.message()}`); (stay ? d.dismiss() : d.accept()).catch(() => {}); });
        const leave = async () => {
          await s.press(vis(p, ".studio-back").first()).catch(() => {}); await p.waitForTimeout(1200);
          const own = vis(p, "[role=dialog],[role=alertdialog],dialog");
          if (!asked.length && await own.count()) { asked.push("own " + await own.first().innerText()); await s.press(own.first().getByRole("button", { name: stay ? /stay|cancel|keep/i : /leave|discard|without/i }).first()); await p.waitForTimeout(1200); }
        };
        const url = p.url(); await s.choose(at, at.ours); await leave();
        t.is("the page asks", "one question", asked, asked.length === 1);
        if (t.is("stay: the page stands", url, p.url())) { t.is("stay: the choice is kept", at.ours, await s.shown(at)); stay = false; asked.length = 0; await leave(); }
        t.is("leave: asked and gone", "one question, another page", `${N(asked)} ${p.url()}`, asked.length === 1 && p.url() !== url);
        t.is("nothing stored", at.start, await s.stored(at)); await s.load(); t.is("opened again: the old choice", at.start, await s.shown(at));
      });

      /** A copy of a part, then a version B with all visitors: the settings stay, on the canvas and for the visitor. */
      const keeps = (list: Setting[], pop: boolean, name: string) => row(6, `a copied part and a version B keep ${name}`, async (s, t) => {
        const { p } = s, db = kit.database; await pick(s); await s.hit(); await all(s, t, "saved", "ours");
        const line = vis(p, '[data-outline-qid="words"]').first(), item = p.getByText(/^(Duplicate|Copy|Make a copy)$/).filter({ visible: true });
        const more = line.locator("button,summary").filter({ visible: true }); if (width === 1280) await line.hover();
        for (let i = 0; i < await more.count() && !await item.count(); i++) { await s.press(more.nth(i)); await p.waitForTimeout(300); }
        if (await item.count()) {
          await s.press(item.first()); await s.rest(); await s.hit();
          t.is("a part copied", 5, kit.stored(s.section).length); await all(s, t, "a part copied", "ours");
        } else t.is("Duplicate in the part's menu", "Duplicate", "no such line", false);
        // What the page in the phone and the visitor's page say of it.
        const facts = `(()=>{const w=[...document.querySelectorAll("*")],a=k=>w.flatMap(e=>[...e.attributes].filter(x=>k.test(x.name)).map(x=>x.name+"="+x.value)),h=[...document.querySelectorAll("header,[class*=frame-header],[data-lg-header]")].some(e=>e.checkVisibility()&&e.getBoundingClientRect().height>1);
          return{hidden:[...new Set(a(/^data-lg-screen-hidden$/))].join(" "),header:h,up:[...new Set(a(/enter-ms$/))].join(" "),subtitle:document.body.innerText.includes(${N(SUBTITLE.ours)})}})()`;
        const canvas = async () => (await (await p.locator("#lg-studio-canvas-frame,iframe[name=lg-studio-canvas-frame]").first().elementHandle())!.contentFrame())!.evaluate(facts) as Promise<Obj>;
        const visitor = async () => { kit.live(s.quote); const v = await kit.open(width, 844); try {
          await v.goto(`${VISITOR}/lg`); await v.waitForTimeout(1500); const go = v.getByRole("button", { name: "Continue" }).filter({ visible: true }).first();
          if (await go.count()) { await (width === 390 ? go.tap() : go.click()); await v.waitForTimeout(1500); }
          const got = await v.evaluate(facts) as Obj; if (process.env.D2_PICS) await v.screenshot({ path: `${process.env.D2_PICS}/visitor-${kind}-6-${name.replace(/\W+/g, "-")}-${width}.png` }); return got; } finally { await v.context().close(); } };
        const right = (f: Obj) => list.every(x => x === HEADER ? /header/.test(f.hidden) || !f.header : x === SLIDES ? /700/.test(f.up) : x === SUBTITLE ? f.subtitle : true);
        const old = await canvas(), seen = await visitor();
        if (list.includes(SLIDES)) t.note("the visitor's page and the canvas name the 700 ms", `${N(seen)}; ${N(old)}`, right(seen) ? "SEEN" : "NOT SEEN HERE: a pop-up opens by a press, test B");
        else { t.is("the canvas shows it", name, old, right(old)); t.is("the visitor sees it", name, seen, right(seen)); }
        const had = (db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=(SELECT id FROM leadgen_funnels WHERE public_id=?)").all(s.quote.funnel) as Obj[]).map(x => x.public_id);
        await kit.send("POST", `/variants/${s.quote.variant}/fork`, { arm: { start: true, share_bp: 5000 } });
        const id = (db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=(SELECT id FROM leadgen_funnels WHERE public_id=?)").all(s.quote.funnel) as Obj[]).map(x => x.public_id).find(x => !had.includes(x));
        if (!t.is("version B is made", "one more", id, !!id)) return;
        db.prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp=0 WHERE public_id=?").run(s.quote.variant);
        db.prepare("UPDATE leadgen_funnel_variants SET status='active', traffic_allocation_bp=10000 WHERE public_id=?").run(id);
        t.is("version B: the visitor gets the same", seen, await visitor());
        await s.load(`?variant=${id}`); t.is("version B: the panel shows", values(list, "ours"), await each(list, x => s.shown(x))); t.is("version B: the canvas draws it", old, await canvas());
      }, list, pop);
      if (kind === "screen") { keeps([HEADER], false, "Header"); keeps([SLIDES], true, "Sheet slides up"); } else { keeps([SUBTITLE], false, "Subtitle"); keeps([SHOW], false, "Show as"); }
    }
  });
});
