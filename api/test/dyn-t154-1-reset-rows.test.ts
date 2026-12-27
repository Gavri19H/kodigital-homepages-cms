// T154.1: Reset to inherited on a version with its own colours takes back only what that version changed.
import { afterEach, describe, it } from "vitest";
import { js, quiet, shot } from "./helpers/dyn-t121-themes";
import { FUNNEL, OWN, RESETS, add, changed, clickReset, clickSave, closeBox, dot, dotComes, off, on, openMenu, plant, reads, startVersion, stored, style, take, undoStyle, verdict, type World } from "./helpers/dyn-t154-version";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 300_000 };
const spotOf = (name: string, where: string) => `(() => { const [c, l] = T121.find("^${name}$", "${where}", "colour")[0], R = T121.rowBox(c, l); return [R, ...R.querySelectorAll("*")].filter(e => { const r = e.getBoundingClientRect(); return T121.seen(e) && !T121.text(e) && r.width >= 6 && r.width <= 40 && r.height >= 6 && r.height <= 40 && T121.hex(getComputedStyle(e).backgroundColor); }); })()`;

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const [name, says] of [["Accent", "is #a05234"], ["Soft fill", "is Base design"]] as const) it(`T154.1 row 1 ${width} ${name} without an own value: Reset is off`, T, async () => {
    w = await startVersion(width); const page = w.page, row = `T154.1 row 1 ${width} ${name}`, F: string[] = [], was = stored(w), from = w.writes.length;
    const value = () => name === "Accent" ? reads(page, "Accent", FUNNEL.accent, null) : reads(page, "Soft fill", null, /base design/i);
    const kept = async () => [...(await value()), ...changed(w, was)];
    const sent = async () => w.writes.slice(from).map(x => `sent: ${x.method} ${x.path} ${JSON.stringify(x.body)?.slice(0, 300)}`);
    const lit = async () => await dot(page) ? ["the orange dot is on"] : [];
    F.push(...(await kept()).map(x => `as it opens: ${x}`), ...(await lit()).map(x => `as it opens: ${x}`));
    // The readings notice what they are for.
    F.push(...await plant(row, "an orange dot in the top bar", () => add(page, "document.body", `<i style="position:absolute;left:200px;top:20px;width:7px;height:7px;border-radius:9px;background:#e8832a;z-index:99999"></i>`), () => take(page), lit));
    if (name === "Accent") F.push(...await plant(row, "another colour in Accent's spot", () => style(page, spotOf("Accent", "top"), { "background-color": "#123456" }), () => undoStyle(page), value));
    else F.push(...await plant(row, "Soft fill's box says Brand", () => js(page, `(() => { const [c, l] = T121.find("^Soft fill$", "more", "colour")[0], R = T121.rowBox(c, l), t = document.createTreeWalker(R, 4); window.T154 = []; for (let n; (n = t.nextNode());) if (/base design/i.test(n.data)) { T154.push([n, n.data]); n.data = "Brand"; } for (const e of [R, ...R.querySelectorAll("*")]) for (const a of ["aria-label", "title"]) if (/base design/i.test(e.getAttribute(a) || "")) { const v = e.getAttribute(a); T154.push([{ set data(x) { e.setAttribute(a, x); } }, v]); e.setAttribute(a, "Brand"); } })()`), () => js(page, "T154.forEach(([n, v]) => { n.data = v; })"), value));

    await openMenu(page, name); await shot(page, `t154-row1-${name.replace(" ", "-")}-open`); F.push(...(await off(page)).map(x => `Reset in ${name}: ${x}`));
    F.push(...await plant(row, "Reset's words in red", () => style(page, RESETS, { color: "#c0392b" }), () => undoStyle(page), () => off(page)));
    F.push(...await plant(row, "a yellow ground under Reset", () => style(page, RESETS, { "background-color": "#fbf1dc" }), () => undoStyle(page), () => off(page)));
    F.push(...await plant(row, "a hand over Reset", () => style(page, `${RESETS}.map(e => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); })`, { cursor: "grab" }), () => undoStyle(page), () => off(page)));
    for (const n of [1, 2]) { // a menu that closed at the first click is opened again: the second click belongs to Reset too
      if (!await js<boolean>(page, `${RESETS}.length > 0`)) { await closeBox(page); await openMenu(page, name); }
      if (!await clickReset(page)) F.push(`click ${n}: no words Reset to inherited`); }
    if (await dotComes(page, 1800)) F.push("after two clicks the orange dot is on");
    await closeBox(page); F.push(...(await kept()).map(x => `after two clicks: ${x}`)); await shot(page, `t154-row1-${name.replace(" ", "-")}-clicked`);
    await quiet(w); F.push(...(await sent()).map(x => `before Save ${x}`)); const n = w.writes.length;
    await clickSave(page); await quiet(w); F.push(...(await sent()).slice(n - from).map(x => `at Save ${x}`), ...(await kept()).map(x => `after Save: ${x}`), ...(await lit()).map(x => `after Save: ${x}`)); await shot(page, `t154-row1-${name.replace(" ", "-")}-saved`);
    F.push(...await plant(row, "a write to the CMS", () => js(page, `fetch("/admin/api/leadgen/t154-planted", { method: "PUT", body: "{}" }).then(r => r.status, () => 0)`), async () => {}, sent));
    F.push(...await plant(row, "A's main version gets a colour of its own", async () => w.kit.database.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = '{\"theme\":{\"palette\":{\"error\":\"accent\"}}}' WHERE public_id = ?").run(w.mainA), async () => {}, async () => changed(w, was)));
    verdict(F);
  });

  it(`T154.1 row 1 ${width} control: Save with nothing touched sends nothing`, T, async () => {
    w = await startVersion(width); const was = stored(w), from = w.writes.length; await clickSave(w.page); await quiet(w);
    verdict([...w.writes.slice(from).map(x => `sent: ${x.method} ${x.path} ${JSON.stringify(x.body)?.slice(0, 300)}`), ...changed(w, was), ...(await dot(w.page) ? ["the orange dot is on"] : [])]);
  });

  it(`T154.1 row 2 ${width} Page of this version: Reset takes back Page alone`, T, async () => {
    w = await startVersion(width); const page = w.page, row = `T154.1 row 2 ${width}`, F: string[] = [], was = stored(w), from = w.writes.length;
    const border = () => reads(page, "Border", null, /success/i), sent = async () => [...w.writes.slice(from).map(x => `sent: ${x.method} ${x.path} ${JSON.stringify(x.body)?.slice(0, 300)}`), ...changed(w, was)];
    F.push(...[...await reads(page, "Page", OWN.page, null), ...await border(), ...(await dot(page) ? ["the orange dot is on"] : [])].map(x => `as it opens: ${x}`));
    F.push(...await plant(row, "another colour in Page's spot", () => style(page, spotOf("Page", "top"), { "background-color": "#123456" }), () => undoStyle(page), () => reads(page, "Page", OWN.page, null)));
    await openMenu(page, "Page"); await shot(page, "t154-row2-open"); F.push(...(await on(page)).map(x => `Reset in Page: ${x}`));
    F.push(...await plant(row, "Reset's words faint", () => style(page, RESETS, { color: "#8a93a4" }), () => undoStyle(page), () => on(page)));
    if (!await clickReset(page)) F.push("no words Reset to inherited in Page");
    if (!await dotComes(page, 4000)) F.push("after Reset the orange dot doesn't come on");
    await closeBox(page); F.push(...[...await reads(page, "Page", FUNNEL.page, null), ...await border()].map(x => `after Reset: ${x}`)); await shot(page, "t154-row2-reset");
    await quiet(w); F.push(...(await sent()).map(x => `after Reset ${x}`)); if (!await dot(page)) F.push("a moment later the orange dot is off again");
    await openMenu(page, "Page"); F.push(...(await off(page)).map(x => `Page opened again, Reset: ${x}`)); await shot(page, "t154-row2-again");
    F.push(...await plant(row, "Reset's words in red, opened again", () => style(page, RESETS, { color: "#c0392b" }), () => undoStyle(page), () => off(page)));
    await closeBox(page); F.push(...await plant(row, "Border's box says nothing of Success", () => style(page, `(() => { const [c, l] = T121.find("^Border$", "top", "colour")[0]; return T121.rowBox(c, l); })()`, { display: "none" }), () => undoStyle(page), border));
    F.push(...await plant(row, "a write to the CMS", () => js(page, `fetch("/admin/api/leadgen/t154-planted", { method: "PUT", body: "{}" }).then(r => r.status, () => 0)`), async () => {}, sent));
    verdict(F);
  });
});
