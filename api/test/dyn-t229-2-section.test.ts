import { saveSection } from "./helpers/dyn-look-section-save";
// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T229.2 (S0:ONE-SET-OF-PARTS): the section editor's three questions, S1 to S3: Cancel, Escape, the action twice fast. The store is read, never the page's word.
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { js, press, startWorld, there, until, type World } from "./helpers/dyn-t133-page";
import { answer, browserWindows, focusBack, noteWindows, question } from "./helpers/dyn-t229-question";
import { settle } from "./helpers/dyn-t229-pieces";
import { design } from "./helpers/dyn-t229-design";
import { editSection } from "./helpers/t39-stage";
for (const [n, x] of Object.entries({ js, press, startWorld, there, until, answer, browserWindows, focusBack, noteWindows, question, settle, design, editSection })) if (typeof x !== "function") throw new Error(`dyn-t229-2-section: ${n} is ${typeof x}`);

const N = JSON.stringify, T = { timeout: 120_000 }, SCREEN2 = "Harvest and garden 2";
let w: World, wrong: string[];
afterEach(async () => { await w?.close(); w = null; });

const all = (sql: string, ...a: unknown[]) => w.kit.database.prepare(sql).all(...a) as any[];
const TABLES = ["leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages", "leadgen_funnel_variant_sections", "leadgen_quote_routing_rules", "leadgen_auctions", "leadgen_sections"];
/** The funnel's looks for whole kinds of parts (S1) stand apart from the tables above: read as the editor reads them. */
const looks = async () => { const r = await w.kit.ask(`/api/admin/leadgen/dyn/r6-m02/part-looks?quote=${w.quote}`, { method: "GET" }); return `${r.status} ${await r.text()}`; };
const snap = async () => ({ ...Object.fromEntries(TABLES.flatMap(t => all(`SELECT * FROM ${t} ORDER BY id`).map(r => [`${t.replace("leadgen_", "")} ${r.id}`, { ...r }]))), "part-looks of": { Cover: await looks() } });
const diff = (a: any, b: any) => [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => !b[k] ? [k + " is gone"] : !a[k] ? [k + " is new"] : Object.keys(b[k]).filter(f => N(a[k][f]) !== N(b[k][f])).map(f => `${k} ${f}: ${N(a[k][f])} → ${N(b[k][f])}`));
/** The two fields every save moves say nothing. */
const real = (d: string[]) => d.filter(x => !/ (updated_at|content_version): /.test(x));
const sent = () => w.writes.filter(x => !/plan\b/.test(x.path)).map(x => `${x.method} ${x.path}`);
const step = async (what: string, go: () => Promise<unknown>) => { try { const s = await go(); if (typeof s === "string" && s) wrong.push(what + ": " + s); return true; } catch (e) { wrong.push(what + ": " + (e as Error).message.slice(0, 900)); return false; } };
const photo = async (name: string) => { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await w.page.screenshot({ path: `${dir}/t229-2-${name}-${w.page.viewportSize()!.width}.png` }).catch(() => {}); } };

const tap = async (find: string, what: string) => { if (!await until(w.page, () => js<boolean>(w.page, `T133.hit(${find})`), Boolean, 5000)) throw new Error(`no ${what}; there stands: ${await there(w.page)}`); await w.page.locator("[data-t133-hit]").first().click({ timeout: 5000 }); await w.page.waitForTimeout(250); };
/** A button that may lie in closed folds: the folds around it are opened from the outside, by their own line. */
async function reveal(find: RegExp, what: string) {
  const shown = `T133.press(${find}).length > 0`, FOLD = `(() => { for (const b of document.querySelectorAll("button, [role=button], a")) { if (!${find}.test((b.textContent || "").trim()) && !${find}.test(b.getAttribute("aria-label") || "")) continue; const shut = []; for (let p = b.parentElement; p; p = p.parentElement) if (p.matches("details:not([open])")) shut.unshift(p); const s = shut[0]?.querySelector("summary"); if (s && T133.seen(s)) return s; } return null; })()`;
  for (let i = 0; i < 4 && !await js<boolean>(w.page, shown); i++) { if (!await js<boolean>(w.page, `T133.hit(${FOLD})`)) break; await w.page.locator("[data-t133-hit]").first().click({ timeout: 5000 }); await w.page.waitForTimeout(300); }
  if (!await until(w.page, () => js<boolean>(w.page, shown), Boolean, 3000)) throw new Error(`no ${what}; there stands: ${await there(w.page)}`);
}
/** The section Finish, by the link the funnel's own page has for it; without one, by the address with the funnel in it. */
async function openFinish() {
  const { page } = w; await page.goto(w.url, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1500);
  const link = await page.evaluate(`[...document.querySelectorAll("a[href*='/sections/']")].map(a => a.href).find(h => h.includes(${N(w.ids.Finish)}) && /edit/.test(h)) || ""`), url = link || editSection(w.ids.Finish, w.quote);
  console.log(`T229.2 Finish opened by ${link ? "the funnel's link" : "address"}: ${url}`);
  await page.goto(url, { waitUntil: "domcontentloaded" }); await page.locator('[data-outline-qid="go_finish"]').first().waitFor({ state: "attached", timeout: 15_000 }); await page.waitForTimeout(800); await settle(page);
}
async function pickPart(qid: string) {
  const row = w.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).filter({ visible: true }).first();
  if (!await row.count()) await tap(`T133.press(/^Layers$/)[0]`, "Layers"); await row.click({ timeout: 5000 }); await w.page.waitForTimeout(300);
}
const USE = /^Use for (whole )?funnel$/, DELETE = /^Delete screen$/;
async function styled(qid: string, option: string) {
  await pickPart(qid); await tap(`T133.press(/^Style$/)[0]`, "tab Style"); await tap(`T133.press(/^${option}$/)[0]`, `option ${option}`);
  if (qid === "t_finish") {
    // T334 uses the saved section. Finish the local edit before the question's snapshot.
    await saveSection(w.page);
    await settle(w.page);
    await pickPart(qid);
    await tap(`T133.press(/^Style$/)[0]`, "saved Style");
  }
  await reveal(USE, "Use for funnel");
  // The panel reads the funnel only once this row is really on the screen: scrolled to as a person does, then waited for.
  await js(w.page, `T133.hit(T133.press(${USE})[0])`); await w.page.locator("[data-t133-hit]").first().scrollIntoViewIfNeeded({ timeout: 5000 });
  if (!await until(w.page, () => js<boolean>(w.page, `T133.press(${USE})[0]?.disabled === false`), Boolean, 10_000)) throw new Error("Use for funnel stays disabled: " + await js(w.page, `T133.press(${USE})[0]?.title`));
  await settle(w.page);
}
/** What is set, typed, picked and open in the page behind the question. */
const behind = () => js<string>(w.page, `(() => { const s = T133.seen, t = e => (e.innerText || e.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim().slice(0, 60);
  return JSON.stringify({ typed: [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(s).map(e => /checkbox|radio/.test(e.type) ? e.checked : e.value), set: [...document.querySelectorAll("[aria-pressed=true], [aria-checked=true], [aria-selected=true], [data-outline-selected]")].filter(s).map(t), open: [...document.querySelectorAll("details[open] > summary")].filter(s).map(t), at: location.pathname + location.search }); })()`);

interface Place { row: string; screen?: string; ask: any; go(): Promise<unknown>; asker: string; write: RegExp; stored(changed: string[], before: any, after: any): string }
const harvest = () => all("SELECT p.* FROM leadgen_funnel_pages p JOIN leadgen_funnel_variants v ON v.id = p.variant_id WHERE v.public_id = ? ORDER BY p.position", w.variants.West);
const PLACES: Place[] = [
  { row: "S1", ask: { title: "Use this look for every title in West?", line: "Parts with their own look keep it.", action: "Use" }, go: () => styled("t_finish", "Large"), asker: `T133.press(${USE})[0]`, write: /part-looks/,
    stored: (changed, before, after) => {
      // Finish belongs to West. The legacy per-quote look and East must stay untouched.
      const west = all("SELECT f.id FROM leadgen_funnels f JOIN leadgen_quotes q ON f.quote_id=q.id WHERE q.public_id=? AND f.funnel_name = 'West'", w.quote)[0];
      const key = "funnels " + west.id;
      const old = JSON.parse(before[key].theme_json ?? "{}"), now = JSON.parse(after[key].theme_json);
      const title = now.part_looks?.["part-headline"];
      if (changed.length !== 1 || !changed[0]!.startsWith(key + " theme_json: ") ||
          !title || !Object.values(title).includes("large")) return "wanted West's title alone, size large";
      expect(now).toEqual({ ...old, part_looks: { ...old.part_looks, "part-headline": title } });
      return "";
    } },
  { row: "S2", screen: "panel-ask-look", ask: { title: "Use this look for every button in this funnel?", line: "Parts with their own look keep it.", action: "Use" }, go: () => styled("go_finish", "Outline"), asker: `T133.press(${USE})[0]`, write: /./,
    stored: changed => changed.length > 0 && changed.every(x => /^(funnels|quotes) \d+ theme_json: /.test(x)) && changed.some(x => /outline/i.test(x.split(" → ")[1]!)) ? "" : "wanted the funnel's theme alone, its buttons Outline" },
  { row: "S3", screen: "layers-ask-screen", ask: { title: `Delete “${SCREEN2}”?`, line: "Only from this version of the funnel.", action: "Delete" }, asker: `T133.press(${DELETE})[0]`, write: /./,
    go: async () => {
      await tap(`T133.press(/^⋯$/, document.querySelector("[data-studio-topbar]"))[0]`, "⋯ of the top bar"); await tap(`T133.press(/^Funnel screens$/)[0]`, "Funnel screens"); await w.page.waitForTimeout(500);
      await tap(`T133.q("*").find(e => T133.own(e) === ${N(SCREEN2)})`, "screen " + SCREEN2); await reveal(DELETE, "Delete screen"); await settle(w.page);
    },
    stored: (_c, before) => { const now = harvest(), was = Object.keys(before).filter(k => /^funnel_pages /.test(k)).map(k => before[k]).filter(r => r.variant_id === all("SELECT id FROM leadgen_funnel_variants WHERE public_id = ?", w.variants.West)[0].id);
      const names = (l: any[]) => l.map(r => Object.values(r).find(v => typeof v === "string" && /Winter|Harvest/.test(v)) ?? null), others = _c.filter(x => !/^(funnel_pages|funnel_variant_sections|funnel_variants) /.test(x));
      return was.length === 3 && now.length === 2 && !N(now).includes(SCREEN2) && N(now).includes("Winter") && !others.length ? "" : `wanted West with Winter and the third screen; before ${N(names(was))}, now ${N(names(now))}, elsewhere ${N(others)}`; } },
];

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const p of PLACES) for (const how of ["Cancel", "Escape", "twice"] as const)
    it(`T229.2 row 1 ${width} ${p.row}: ${how === "twice" ? "its action twice fast stores once" : how + " stores nothing, what was set stands"}`, T, async () => {
      wrong = []; w = await startWorld(width, { pages: 3, set: true }); noteWindows(w.page);
      await openFinish();
      if (await step("the way to " + p.row, p.go)) {
        const before = await snap(), n = sent().length, set = await behind(); browserWindows(w.page).length = 0; await photo(`${p.row}-${how}-before`);
        await step("the press", () => tap(p.asker, "button that asks"));
        await step("the question", () => question(w.page, p.ask));
        if (how === "Cancel" && p.screen) await step("design", async () => { wrong.push(...await design(w.page, p.screen!, width)); });
        await step(how, () => answer(w.page, how));
        if (how === "twice") { await until(w.page, () => w.replies.filter(r => !/plan\b/.test(r.path)).length, x => x > n, 5000); await w.page.waitForTimeout(1500); }
        else { await step("focus after " + how, () => focusBack(w.page, p.row === "S3" ? [p.asker, `T133.press(/^⋯$/, document.querySelector("[data-studio-topbar]"))[0]`] : [p.asker])); await w.page.waitForTimeout(500); }
        const after = await snap(), changed = real(diff(before, after)), wrote = sent().slice(n);
        console.log(`T229.2 ${p.row} ${width} ${how}: writes ${N(wrote)}; changed ${N(changed)}`);
        if (how === "twice") {
          if (wrote.length !== 1 || !p.write.test(wrote[0]!)) wrong.push("wanted one write; saw " + N(wrote));
          const s = p.stored(changed, before, after); if (s) wrong.push(`stored: ${s}; changed ${N(changed)}`);
        } else {
          if (wrote.length) wrong.push("written: " + N(wrote)); if (changed.length) wrong.push("the store changed: " + N(changed));
          const now = await behind(); if (now !== set) wrong.push(`what stands behind changed: before ${set}, now ${now}`);
          if (!await js<boolean>(w.page, `!!${p.asker}`)) wrong.push("the panel with the button that asked isn't open any more");
        }
      }
      await photo(`${p.row}-${how}-after`);
      expect(wrong, `T229.2 ${p.row} ${width} ${how}: ${N(wrong)}`).toEqual([]);
    });
});
