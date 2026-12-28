// @ts-nocheck
import { it } from "vitest";
import { js, reset, row, settle, canvas } from "./helpers/dyn-t317-pieces";
import { openEditor } from "./helpers/dyn-t226-page";
import { columns, find, open, openStage, partOf, press, put, reload, save, says, skin, snapCanvas, space, visit } from "./helpers/dyn-t317-table";
const DIR = (process.env.HAND_PICTURES ?? "/tmp/hand-pictures") + "/", say = t => process.stdout.write(`H | ${t}\n`);
const SIX = ["Tile one", "Tile two", "Tile three", "Tile four", "Tile five", "Tile six"], THREE = ["First line", "Second line", "Third line"], TWO = ["Left side", "Right side"];
const brief = s => { if (s.missing) return s.missing; const k = skin(s); return `${columns(s)}col gap${space(s)} cells ${s.cells.slice(0, 4).map(c => [c.x, c.y, c.w, c.h].map(Math.round).join(",")).join(" ")} box ${Math.round(k.w)}x${Math.round(k.h)} bg ${k.bg}${k.img === "none" ? "" : "+img"} border ${k.border.join("/")} ${k.edge?.[3]} ink ${s.words[0].ink} sight ${s.words.map(w => w.sight).join("/")} seen ${s.seen.join("/")}`; };
const PARTS = {
  Grid: { words: SIX, start: { type: "GridContainer", props: {} }, pages: [390, 820, 1280], rounds: [[["Style", "Columns on phones", "2"], ["Style", "Columns on tablets", "3"], ["Style", "Columns on desktop", "4"]]], reset: [["Style", "Columns on tablets"]] },
  Group: { words: THREE, start: { type: "Stack", props: {} }, rounds: [[["Style", "Direction", "Side by side"], ["Style", "Space between parts", "*"], ["Style", "Background", "Card"], ["Style", "Card colour", "Accent"]]], reset: [["Style", "Card colour"], ["Style", "Background"], ["Style", "Space between parts"], ["Style", "Direction"]] },
  Card: { words: THREE, start: { type: "CardPanel", props: {} }, watch: 5500, rounds: [[["Animation", "Parts inside appear", "One by one"], ["Animation", "Gap between them", "1.5"], ["Style", "Border edge", "Left"]]], reset: [["Style", "Border edge"], ["Animation", "Gap between them"], ["Animation", "Parts inside appear"]] },
  Columns: { words: TWO, start: { type: "Columns", props: {} }, watch: 3000, pages: [390, 1280], rounds: [[["Style", "Split", "70 / 30"], ["Animation", "Columns appear", "Left then right"]]], reset: [["Animation", "Columns appear"], ["Style", "Split"]] } };
for (const job of ("Columns:1280,Columns:390").split(",")) it(job, async () => {
  const [name, w] = job.split(":"), width = +w, r = PARTS[name], s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true }); let p, n = 0;
  const step = async (what, run) => { const t = Date.now(); try { const got = await run(); say(`${job} | ${what} | ${got ?? ""} | ${Date.now() - t}ms`); } catch (e) { say(`${job} | ${what} | FAILED ${String(e.message ?? e).slice(0, 300)}`); } };
  const pic = async what => { await p.screenshot({ path: `${DIR}${name}-${width}-${++n}-${what.replace(/\W+/g, "_")}.jpg`, type: "jpeg", quality: 60 }); };
  const stand = async set => { const g = await says(p, set), extra = await js(p, `(() => { const e = T304.named(${JSON.stringify(set)})[0]; if (!e) return "no name"; e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return "at " + Math.round(b.x) + "," + Math.round(b.y) + " reset:" + !!T304.toolOf(${JSON.stringify(set)}, "Reset"); })()`); return `says '${g.word}' of [${g.offered.join("/")}] ${extra}`; };
  const cv = async () => { const o = []; for (const v of ["Phone", "Desktop"]) o.push(v + ": " + await snapCanvas(p, r, v).then(brief, e => "no switch " + String(e.message).slice(0, 80))); return o.join(" || "); };
  const pages = async tag => { for (const at of r.pages ?? [width]) await step(`page ${tag} ${at}`, async () => { const v = await visit(s, on.slug, r, at);
    const q = await s.open(at, at === 390 ? 844 : 900); await q.goto(`https://one.test/lg/${on.slug}`); await q.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    if (r.watch && tag === "set") { await q.waitForTimeout(1000); await q.screenshot({ path: `${DIR}${name}-${width}-page-${tag}-${at}-early.jpg`, type: "jpeg", quality: 60 }); }
    await q.waitForTimeout(r.watch ?? 900); await q.screenshot({ path: `${DIR}${name}-${width}-page-${tag}-${at}.jpg`, type: "jpeg", quality: 60 }); await q.context().close(); return brief(v); }); };
  let on; try { on = await put(s, r); await pages("before"); p = await openEditor(s, { edit: on.edit }, width); await pic("open");
    await step("canvas before", cv); let tab = "";
    const go = async t => { if (t !== tab) { await open(p, t); tab = t; } };
    for (let [t, set, word] of r.rounds.flat()) await step(`press ${set}=${word}`, async () => { await go(t); await find(p, set); const b = await stand(set); if (word === "*") { const g = await says(p, set); word = g.offered.filter(x => x !== g.word).at(-1) ?? "40"; } await press(p, set, word); const a = await stand(set); await pic(set); const c = await cv(); return `before ${b} -> pressed ${word} -> ${a} >> ${c}`; });
    await step("save", async () => { const st = await save(p, on.section); await pic("saved"); return st + " " + JSON.stringify(partOf(s, on.section).props); });
    await step("reload", async () => { await reload(p, "Style"); tab = "Style"; const o = []; for (const [t, set] of r.rounds.flat()) { await go(t); await find(p, set); o.push(set + " " + await stand(set)); } await pic("reloaded"); return o.join("; ") + " >> " + await cv(); });
    await pages("set");
    for (const [t, set] of r.reset) await step(`reset ${set}`, async () => { await go(t); await find(p, set); await reset(p, set); const a = await stand(set); await pic("reset_" + set); return a; });
    await step("save after reset", async () => { const st = await save(p, on.section); return st + " " + JSON.stringify(partOf(s, on.section).props) + " >> " + await cv(); }); await pages("reset");
    await step("reload after reset", async () => { await reload(p, r.reset[0][0]); tab = r.reset[0][0]; await find(p, r.reset[0][1]); const a = await stand(r.reset[0][1]); await pic("reset_reloaded"); return r.reset[0][1] + " " + a; });
  } finally { await p?.context().close().catch(() => {}); await s.close(); } }, 280000);
