import { it } from "vitest";
import { picture } from "./helpers/cms-design";
import { PLACES, SECOND, FIRST, all, byEdit, field, nameIs, press, say, settings, settle, startWorld } from "./helpers/dyn-t117-editor";
for (const width of [390, 1280]) it(`probe ${width}`, { timeout: 280_000 }, async () => {
  const w = await startWorld(width, { second: true }), p = w.page, tell = async (what: string, n = 900) => say(`${width} ${what}`, [p.url().slice(-40), (await all(p)).slice(0, n), "PRESS", JSON.stringify(await p.evaluate("T117.clicks('body')")).slice(0, 1500), "CHOSEN", await p.evaluate("T117.chosen()")]);
  const safe = async (what: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { say(`${width} ${what} FAILED`, String(e).slice(0, 500)); } };
  await p.goto(w.list); await settle(p); await tell("list", 400);
  await byEdit(w); await tell("edit", 1500); await picture(p, "old-edit");
  for (const x of ["theme", "template", "A/B"]) say(`${width} second ${x}`, await p.evaluate(`T117.ofFunnel("${SECOND}", "${FIRST}", "${x}")`));
  for (const label of ["Pages", "First page", "Settings", "Name"]) await safe(label, async () => { await press(p, label); await settle(p); await tell("panel " + label, 700); say("settings", [await settings(p, "Name"), await settings(p, "Activity")]); });
  await picture(p, "old-name");
  await safe("name", async () => { await field(p, "Name").then(f => f.inputValue()).then(v => say(`${width} name field`, v)); });
  for (const o of PLACES) await safe(o.old, async () => { const q = await w.fresh("#tab=" + o.old); say(`${width} bookmark ${o.old}`, [(await all(q)).slice(0, 500), await q.evaluate("T117.chosen()")]); await q.context().close(); });
  for (const x of ["theme", "template", "A/B"]) await safe("open second " + x, async () => { await byEdit(w); if (await p.evaluate(`T117.ofFunnel("${SECOND}", "${FIRST}", "${x}")`) === "ok") { await p.locator("[data-t117-press]").click(); await settle(p); await tell("second " + x, 500); } });
  for (const b of ["⋯", "Settings menu", "/^Checks/", "/^Preview/", "/^More/"]) await safe(b, async () => { await byEdit(w); const n = new Set(await p.evaluate("T117.words()") as string[]); await press(p, b); await settle(p); say(`${width} opened ${b}`, [(await p.evaluate("T117.words()") as string[]).filter(t => !n.has(t)).slice(0, 60), JSON.stringify(await p.evaluate("T117.clicks('body')")).slice(0, 1200)]); await picture(p, "old-" + b.replace(/\W/g, "") + "x"); });
  await safe("save", async () => { await p.goto(w.edit); await settle(p); await press(p, "Name"); await (await field(p, "Name")).fill("Summer"); await press(p, "/^Save/"); await settle(p); say(`${width} after save`, [w.stored(), w.writes.slice(-2), (await all(p)).slice(0, 400)]); });
  await w.close();
});
