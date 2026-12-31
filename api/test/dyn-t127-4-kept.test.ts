// T127: what is typed is saved by ONE press on the top Save and stands there when the page opens again; what moved keeps its values.
import { describe, expect, it } from "vitest";
import { clean, dot, enter, find, go, inWorld, js, openFolds, openStep, openTab, pick, press, progressStyle, put, reads, save, says, scan, stored, until, type Control, type World } from "./helpers/dyn-t127-page";

const T = { timeout: 150_000 };
const BACK = ["Layout Back button", "Settings Page frame / Background"], GROUND = ["Layout Background", "Settings Page frame / Background"], PROGRESS = ["Layout Progress", "Settings Progress / Style"], BUTTONS = ["Layout Phone / URL", "Settings Page frame / Buttons"], FOOT = ["Layout Footer", "Settings Page frame / Footer"], LOGOS = ["Layout Brand logos", "Settings Page frame / Logos"], REDIRECT = ["Layout Redirect", "Settings Page frame / Redirect"];
/** Where Settings holds more than Layout did, Settings is asked first. */
const BUTTONS_FIRST = [...BUTTONS].reverse(), FOOT_FIRST = [...FOOT].reverse();
const COLOURS = ["Brand", "Second brand", "Accent", "Success", "Error", "Page", "Card", "Soft fill", "Border", "Text", "Muted text", "Button", "Button text", "Second button"];
const has = (w: World, value: string) => Object.entries(stored(w)).filter(([, v]) => v.includes(value)).map(([k]) => k);
const label = (w: World) => find(w, BACK, /label/i, /text/), style = (w: World) => find(w, GROUND, /./, /choice|list/, /^Brand gradient$/);
const underStart = async (w: World): Promise<Control> => { for (const p of PROGRESS) { await go(w, p); await openFolds(w.page); await openStep(w, "Start"); const c = (await scan(w.page)).find(c => c.kind === "switch" && c.name === "Details"); if (c) return c; } throw new Error("no switch Details in the progress"); };
/** The dot follows a Save within 300 ms; a slow machine gets three seconds. */
const dotOff = (w: World) => until(w.page, () => dot(w), d => !d, 3000);
const on = async (w: World, places: string[], name: RegExp) => { const c = await find(w, places, name, /switch/); if (!c.on) { await press(w, c); await w.page.waitForTimeout(250); } };
const add = async (w: World, places: string[], name: RegExp) => { await press(w, await find(w, places, name, /button/)); await w.page.waitForTimeout(300); await openFolds(w.page); };

describe("1280px", () => {
  it("T127.1 row 2, kept: Back label Earlier, Background Brand, Details to Start: one press on Save, and all three stand after a reload", T, () => inWorld(1280, {}, async w => {
    await put(w, await label(w), "Earlier"); await pick(w, await style(w), /^Brand$/); await press(w, await underStart(w)); await w.page.waitForTimeout(200); expect(await dot(w), "the orange dot").toBe(true);
    await save(w); expect(await dotOff(w), "the dot after Save").toBe(false); await enter(w);
    expect([reads(await label(w)), reads(await style(w)), (await underStart(w)).on]).toEqual(["Earlier", "Brand", 1]); expect(has(w, '"Earlier"').length, "stored in one place").toBe(1);
  }));
  it("T127.1 row 2, kept: a button that calls 2025550123 on phones and a button to /terms", T, () => inWorld(1280, {}, async w => {
    const field = async (name: RegExp, last = false) => { await openFolds(w.page); const all = (await scan(w.page)).filter(c => c.kind === "text" && name.test(c.name)), c = last ? all[all.length - 1] : all[0]; if (!c) throw new Error(`no box ${name}: ${(await scan(w.page)).map(c => c.kind + " " + c.name).join(", ").slice(0, 500)}`); return c; };
    await add(w, BUTTONS_FIRST, /^\+? ?Add( a)? (button|CTA)/i); await put(w, await field(/label|^text$/i), "Call us"); await put(w, await field(/phone|number/i), "2025550123");
    await press(w, await find(w, BUTTONS_FIRST, /^\+? ?Add( a)? condition/i, /button/)); await w.page.waitForTimeout(300); await openFolds(w.page); const what = (await scan(w.page)).find(c => /list|choice/.test(c.kind) && c.opts.some(o => /^Device/i.test(o))); expect(what, "a condition on the device").toBeDefined(); await pick(w, what!, /^Device/i);
    const value = (await scan(w.page)).find(c => c.opts.some(o => /^(mobile|phone)s?$/i.test(o)) || c.kind === "text" && /value/i.test(c.name)); expect(value, "the device's value").toBeDefined(); await (value!.kind === "text" ? put(w, value!, "mobile") : pick(w, value!, /^(mobile|phone)s?$/i));
    await save(w); await add(w, BUTTONS_FIRST, /^\+? ?Add( a)? (button|CTA)/i); await put(w, await field(/label|^text$/i, true), "Read terms"); await put(w, await field(/link|address|url|goes to/i, true), "/terms"); await save(w);
    const now = stored(w); expect([now["cta_slots.0.tel"], now["cta_slots.0.condition.when"] ?? now["cta_slots.0.condition.conditions.0.when"], now["cta_slots.1.href"]].map(String), JSON.stringify(Object.entries(now).filter(([k]) => /cta_slots/.test(k)))).toEqual(['"2025550123"', expect.stringMatching(/device/i), '"/terms"']);
    await enter(w); await find(w, BUTTONS_FIRST, /^\+? ?Add( a)? (button|CTA)/i, /button/); await openFolds(w.page); const seen = JSON.stringify((await scan(w.page)).map(reads)) + (await says(w.page)).join(" "); clean("after a reload", ["Call us", "Read terms"].filter(x => !seen.includes(x)));
  }));
  it("T127.1 row 2, kept: Terms picked for the footer's links", T, () => inWorld(1280, {}, async w => {
    await on(w, FOOT_FIRST, /footer|show/i); await add(w, FOOT_FIRST, /^\+? ?Add( a)?( footer)? ?(block)?$/i); const type = (await scan(w.page)).find(c => c.kind === "list" && c.opts.some(o => /link/i.test(o)) && c.opts.length > 4)!; expect(type, "the kind of the block").toBeDefined(); await pick(w, type, /link/i); await openFolds(w.page);
    const from = (await scan(w.page)).find(c => c.opts.some(o => /^Picked pages/i.test(o))); expect(from, "where the links come from").toBeDefined(); await pick(w, from!, /^Picked pages/i); await openFolds(w.page); const load = (await scan(w.page)).find(c => c.kind === "button" && /load pages/i.test(c.name)); if (load) { await press(w, load); await w.page.waitForTimeout(800); }
    await js(w.page, `(() => { for (const s of document.querySelectorAll("select")) { const o = [...s.options].find(o => /^Example\\b/.test(o.text)); if (o && s.value !== o.value) { s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); } } })()`); /* the preview site */ await w.page.waitForTimeout(500); const terms = async () => (await scan(w.page)).find(c => c.kind === "switch" && /^Terms/.test(c.name)); const t = await until(w.page, terms, Boolean, 4000); expect(t, "the page Terms: " + (await scan(w.page)).map(c => c.name).join(", ").slice(0, 400)).toBeDefined(); if (!t!.on) await press(w, t!); await save(w); expect(has(w, "erms").filter(k => /blocks/.test(k)).length, "stored").toBeGreaterThan(0);
  }));
  it("T127.1 row 2, kept: the three colours of the footer, each on its own", T, () => inWorld(1280, {}, async w => {
    await on(w, FOOT, /footer|show/i); const three = async () => { await find(w, FOOT, /./, /colour/); await openFolds(w.page); return (await scan(w.page)).filter(c => c.kind === "colour" && /background|text|link/i.test(c.name)).slice(0, 3); }; expect((await three()).length, "colours").toBe(3);
    for (const [i, n] of [/^Success$/, /^Error$/, /^Accent$/].entries()) await pick(w, (await three())[i]!, n); await save(w); await enter(w); expect((await three()).map(c => reads(c).replace(/^(Theme: |follows )/, ""))).toEqual(["Success", "Error", "Accent"]);
  }));
  it("T127.1 row 2, kept: a step with a variable", T, () => inWorld(1280, {}, async w => {
    const was = stored(w); await underStart(w); await press(w, (await scan(w.page)).find(c => c.kind === "button" && /variable/i.test(c.name)) ?? { sig: "+ Variable" }); await w.page.waitForTimeout(400);
    const one = `T125.q("[role=option], [role=menuitem], [data-dyn-var], dialog button, [role=dialog] button, .menu button").filter(e => /[a-z]/i.test(T125.text(e)) && !/^(cancel|close|variable|save|done)$/i.test(T125.text(e)))[0]`; expect(await js<boolean>(w.page, `T125.hit(${one})`), "a list of variables; the page reads " + (await says(w.page)).join(" | ").slice(-400)).toBe(true); await w.page.locator("[data-t125-hit]").click();
    await w.page.waitForTimeout(300); if (await js<boolean>(w.page, `T125.hit(T125.press(/^(insert|add|done|use)/i, T125.dialog() || null)[0])`)) await w.page.locator("[data-t125-hit]").click(); await save(w); const now = stored(w), keys = Object.keys(now).filter(k => /segments\.0\.(label|spans|dyn|variables?)/.test(k) && now[k] !== was[k]); expect(keys.length, "the step stores the variable").toBeGreaterThan(0);
  }));
  it("T127.1 row 2, kept: Question card: nothing stored shows Template, Card is stored, Template takes it away again", T, () => inWorld(1280, {}, async w => {
    const card = () => find(w, GROUND, /card/i, /choice|list/, /^Template$/), value = () => stored(w)["section_slot.card"]; expect(value(), "nothing stored").toBeUndefined(); let c = await card(); expect([c.opts, reads(c)]).toEqual([["Template", "None", "Card"], "Template"]);
    await pick(w, c, /^Card$/); await save(w); expect(value()).toBe('"card"'); await enter(w); c = await card(); expect(reads(c), "after a reload").toBe("Card"); await pick(w, c, /^Template$/); await save(w); expect(value(), "Template takes it away").toBeUndefined(); await enter(w); expect(reads(await card())).toBe("Template");
  }));
  for (const [name, words] of [["banner", /We found an offer/], ["animation", /Taking you to/]] as const) it(`T127.1 row 2: Redirect, Preview ${name} shows it`, T, () => inWorld(1280, {}, async (w, page) => {
    const re = new RegExp(`^(preview )?(the )?${name}`, "i"), b = await find(w, REDIRECT, re, /button/).catch(() => find(w, REDIRECT, /./, /choice/, re)), before = (await says(page)).filter(t => words.test(t)).length; await press(w, b, Math.max(0, b.opts.findIndex(o => re.test(o))));
    const see = async () => { const out = (await says(page)).filter(t => words.test(t)); for (const f of page.frames()) if (f !== page.mainFrame()) out.push(...await f.evaluate(`[document.body.innerText]`).then(t => (t as string[]).filter(t => words.test(t))).catch(() => [])); return out.length; }; expect(await until(page, see, n => n > before, 5000), "the preview's words").toBeGreaterThan(before);
  }));
  // The final review: the server names a field "frame.redirect…", and no field was ever marked.
  const red = (w: World) => js<string[]>(w.page, `T125.q("[role=alert]", T127.root()).filter(e => getComputedStyle(e).color === "rgb(192, 57, 43)").map(e => T125.text(e) + " / " + (e.closest(".form-group")?.querySelector(".form-label")?.textContent ?? "") + " / " + T125.own(T125.q("h3", T127.root())[0] ?? e))`);
  it("T127.1 a refused setting: the red line stands under its box, its fold and its element are open, the bar names the element", T, () => inWorld(1280, {}, async w => {
    await put(w, await find(w, REDIRECT, /countdown/i, /text/), "Soon there"); await go(w, "Layout Footer"); await save(w); await w.page.waitForTimeout(300);
    expect([await red(w), (await says(w.page)).filter(t => /^Not saved/.test(t))]).toEqual([["Keep {n} in this line. / Countdown line / Redirect"], ["Not saved. Check Redirect."]]);
  }));
  it("T127.1 row 2, kept: the header's call button: no number is refused at the number; label, number and link are stored and stand after a reload", T, () => inWorld(1280, {}, async w => {
    const HEAD = ["Settings Header and logo / Header", "Layout Logo"], cta = () => Object.fromEntries(Object.entries(stored(w)).filter(([k]) => /header\.cta\./.test(k)).map(([k, v]) => [k.replace(/.*header\.cta\./, ""), v]));
    const show = await find(w, HEAD, /^(header call button|show button)$/i, /switch/); if (!show.on) await press(w, show); await openFolds(w.page); const box = async (name: RegExp) => (await scan(w.page)).filter(c => c.kind === "text" && name.test(c.name)).pop()!;
    await put(w, await box(/^button label$/i), "Call us"); await save(w); await w.page.waitForTimeout(300); expect(await red(w)).toEqual(["Enter a phone number. / Phone number / Logo"]);
    await put(w, await box(/^phone number$/i), "2025550123"); await put(w, await box(/^link$/i), "/terms"); await save(w); expect(cta()).toEqual({ enabled: "true", label: '"Call us"', tel: '"2025550123"', href: '"/terms"' });
    await enter(w); await find(w, HEAD, /^(header call button|show button)$/i, /switch/); await openFolds(w.page); expect([(await box(/^button label$/i)).value, (await box(/^phone number$/i)).value, (await box(/^link$/i)).value]).toEqual(["Call us", "2025550123", "/terms"]);
  }));
  it("T127.1 a refused setting of the second item in a list is marked in that item", T, () => inWorld(1280, {}, async w => {
    const label = async (n: number) => (await scan(w.page)).filter(c => c.kind === "text" && /^label$/i.test(c.name))[n]!, tel = async (n: number) => (await scan(w.page)).filter(c => c.kind === "text" && /^phone number$/i.test(c.name))[n]!;
    await add(w, ["Layout Phone / URL"], /^\+? ?Add button/i); await put(w, await label(0), "Call us"); await put(w, await tel(0), "2025550123");
    await add(w, ["Layout Phone / URL"], /^\+? ?Add button/i); await openFolds(w.page); await put(w, await label(1), "Call them"); await put(w, await tel(1), "nobody"); await save(w); await w.page.waitForTimeout(300);
    const rows = await js<number[]>(w.page, `[...T127.root().querySelectorAll("[data-cta-row], .lg-el-entry")].flatMap((r, i) => T125.q("[role=alert]", r).length ? [i] : [])`); expect([rows, (await red(w)).length]).toEqual([[1], 1]);
  }));
  it("T127.1 Reset steps, then a setting of the steps before Save: the setting is stored", T, () => inWorld(1280, {}, async w => {
    await go(w, "Layout Progress"); await openFolds(w.page); await press(w, (await scan(w.page)).find(c => c.kind === "button" && /^Reset steps/.test(c.name))!); await w.page.waitForTimeout(200); await openFolds(w.page);
    await press(w, (await scan(w.page)).find(c => c.kind === "switch" && /^Hide outside steps/.test(c.name))!); await save(w); expect(Object.entries(stored(w)).filter(([k]) => /sections\.hide_unmapped$/.test(k)).map(([, v]) => v)).toEqual(["true"]);
  }));
  it("T127.1 pair 5: a switch off and on again keeps what stands under it", T, () => inWorld(1280, {}, async w => {
    const strip = /logos|show/i, grid = () => find(w, LOGOS, /./, /choice|list/, /^Grid$/); await on(w, LOGOS, strip); await pick(w, await grid(), /^Grid$/); await save(w); await press(w, await find(w, LOGOS, strip, /switch/)); await save(w); expect(has(w, '"grid"').length, "hidden, not deleted").toBeGreaterThan(0); await on(w, LOGOS, strip); await save(w); await enter(w); expect(reads(await grid())).toBe("Grid");
  }));
  it("T127.1 pair 6: another element picked with something unsaved: the dot stays and the word stands there again", T, () => inWorld(1280, {}, async w => {
    await put(w, await label(w), "Earlier"); await w.page.waitForTimeout(200); await go(w, "Layout Footer"); expect(await dot(w), "the dot on another element").toBe(true); await go(w, "Layout Progress"); expect(reads(await label(w))).toBe("Earlier"); expect(w.writes, "nothing was sent").toEqual([]);
  }));
  it("T127.1 pair 3: a stored font the list doesn't offer is shown and stays when something else is saved", T, () => inWorld(1280, {}, async w => {
    const db = w.kit.database, r = db.prepare("SELECT frame_config_json AS f FROM leadgen_funnels WHERE public_id = ?").get(w.funnel), f = JSON.parse(r.f); f.footer = { ...f.footer, enabled: true, typography_scope: { ...f.footer?.typography_scope, font_family: "Zilla Slab" } }; db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(f), w.funnel); await enter(w);
    const font = await find(w, FOOT, /font/i, /list/); expect(reads(font), "the list shows the stored font").toMatch(/Zilla Slab/); await put(w, await label(w), "Earlier"); await save(w); expect(stored(w)["footer.typography_scope.font_family"]).toBe('"Zilla Slab"');
  }));
  // The last review: two boxes said "Theme: Labels" beside two colours, and one switch stood 3 px off the line of the others.
  it("T127.1 colour boxes: every name is one of the 14, and one name is one colour", T, () => inWorld(1280, {}, async w => {
    const out: string[] = []; for (const place of ["Layout Progress", "Layout Footer", "Layout Redirect", "Layout Background", "Layout Logo"]) {
      await go(w, place); await openFolds(w.page); if (place === "Layout Progress") { await openTab(w.page, "Look"); await openFolds(w.page); }
      const boxes = await js<[string, string][]>(w.page, `T125.q('select, [data-insp-control^="tpl/redirect."] > .lg-pick > summary', T127.root()).flatMap(s => { const spot = (s.matches("summary") ? s.parentElement.parentElement : s.parentElement).querySelector("[data-el-spot]"); return spot && T125.seen(spot) ? [[(s.matches("summary") ? s : s.options[s.selectedIndex]).textContent.trim().replace(/^Theme: /, ""), getComputedStyle(spot).backgroundColor]] : []; })`);
      if (!boxes.length) out.push(`${place}: no colour box`); const seen = new Map<string, string>();
      for (const [name, colour] of boxes) { if (!COLOURS.includes(name)) out.push(`${place}: "${name}" is no colour name`); if (seen.has(name) && seen.get(name) !== colour) out.push(`${place}: "${name}" is two colours`); seen.set(name, colour); }
    } expect(out).toEqual([]);
  }));
  for (const width of [1280, 390]) it(`T127.1 Progress ${width}: all switches end on one line`, T, () => inWorld(width, {}, async w => {
    await go(w, "Layout Progress"); await openFolds(w.page); await openStep(w, "Start");
    const ends = await js<number[]>(w.page, `T125.q("input[type=checkbox], [role=switch]", T127.root()).filter(T125.seen).map(e => Math.round(T125.box(e).right))`); expect(ends.length).toBeGreaterThan(3); expect(Math.max(...ends) - Math.min(...ends), ends.join(" ")).toBeLessThanOrEqual(1);
  }));
});
