// T320, the reviews' list (items 3 to 7): an old number outside the limits, a size for the computer only, an own inner space,
// Car's two height boxes and the older engine. RUN (from api), one group at a time, each under 240 s:
// npx vitest run test/dyn-t320-4-list.test.ts -t group.A   (A: item 3; B: item 4; C: items 5, 7, 9; D: items 6, 8, 10)
import { afterAll, beforeAll, describe, it } from "vitest";
import { openEditor, panel, phone, style, visit } from "./helpers/dyn-t308-page";
import { onCanvas as drawnCanvas, onPage as drawnPage, press, px, row as rowOf } from "./helpers/dyn-t320-picks";
import { both, isNumber, js, leaves, N, near, onCanvas, oneOwner, open, owners, pairOf, part, pick, read, row, saveSection, screen, start, turn, type, visitors, WIDTHS, type Ed, type Mine, type Pair, type World } from "./helpers/dyn-t320-2-size";
import type { Obj } from "./helpers/t41-stage";
import { VEHICLE_LIVE_KEY, vehicleMakesKey } from "../src/leadgen/vehicles/format";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";

const T = 200_000;
/** Written past the server, which refuses these numbers today: an operator stored them before the limits. */
function older(w: World, one: Mine, change: (c: Obj) => void) {
  const db = w.s.db as any, all = JSON.parse(db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(one.id).content_json);
  change(all.components.find((c: Obj) => c.question_id === one.q)); db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(all), one.id);
}
const dyn = (c: Obj, group: string, more: Obj) => { const d = (c.props.dyn ??= {}); d[group] = { ...d[group], ...more }; };
const host = (entry: string): Pair => ({ ...pairOf("Email box height"), name: entry, entry });
async function at(w: World, one: Mine, width: number) { const p = await openEditor(w.s, one, width); await style(p, one.q); return p; }

describe("T320 list", () => {
  let w: World; beforeAll(async () => { w = await start(["part-number", "part-button", "part-choice", "part-multi-select", "part-email", "part-car", "part-slider", "part-foldout"]);
    // The list of cars, as the car service stores it: the stage's own MEDIA.get answers nothing, and without a list a Car draws a text box in place of its makes.
    const cars = "2026-01-01", files: Obj = { [VEHICLE_LIVE_KEY]: { snapshot: cars }, [vehicleMakesKey(cars)]: { snapshot: cars, makes: [{ make_id: 1, name: "Make A", slug: "make-a" }, { make_id: 2, name: "Make B", slug: "make-b" }] } };
    (w.s.env.MEDIA as any).get = async (key: string) => files[key] ? { text: async () => N(files[key]), httpEtag: '"1"' } : null; resetVehicleStoreMemo(); }, 90_000); afterAll(async () => { await w?.close(); }, 15_000);
  const group = (id: string) => ({ 3: "A", 4: "B", 5: "C", 7: "C", 9: "C" } as Record<string, string>)[/^T320 list (\d+)/.exec(id)![1]!] ?? "D";
  const one = (id: string, body: Parameters<typeof row>[1], widths: readonly number[] = WIDTHS) => it.concurrent(`${id} (group ${group(id)})`, () => turn(() => row(id, body, widths)), T);

  /* ---------- 3 ---------- */
  /** The label's size stands behind ‘Button text’; the ‘Text size’ first in sight is the button's own. */
  const labelSize = async (p: Ed) => {
    await js(p, `(()=>{const s=[...document.querySelectorAll('${panel} select')].find(e=>[...e.options].some(o=>o.value==="button_text"));s.value="button_text";s.dispatchEvent(new Event("change",{bubbles:true}))})()`);
    const box = `[...document.querySelectorAll('${panel} [data-look-key="text.size"]')].find(e=>e.checkVisibility()&&/Label size/.test(e.innerText))`;
    await p.waitForFunction(box, undefined, { timeout: 15_000 }); return js<string>(p, `${box}.querySelector("input[type=number]").value`);
  };
  const OLD: [string, string, (c: Obj) => void, [label: string, shows: string][]][] = [
    ["Number, unit label size 90 and number size 400", "part-number", c => { c.props.unit = "kg"; dyn(c, "field_appearance", { unit_size: 90, number_size: 400 }); }, [["Unit label size", "90"], ["Number size", "400"]]],
    ["Button, label size 200", "part-button", c => dyn(c, "button_look", { label_px: 200 }), [["Label size", "200"]]],
    ["Choice, circle size 90", "part-choice", c => dyn(c, "choice_look", { circle_size: 90 }), [["Circle size", "90"]]],
    ["Choice, card height 5000 shows an empty box", "part-choice", c => dyn(c, "choice_look", { card_height: 5000 }), [["Exact card height", ""]]],
  ];
  for (const [name, entry, seed, boxes] of OLD) for (const width of WIDTHS) one(`T320 list 3 ${name}, at ${width}`, async (red, note) => {
    const m = await screen(w, host(entry), "clean"); older(w, m, seed); const p = await at(w, m, width);
    try { for (const [label, shows] of boxes) { const box = await (label === "Label size" ? labelSize(p) : label === "Exact card height" ? read(p, pairOf("Choice card height")).then(r => r.place ? r.number : "no box") : px(p, m, label)).catch(e => String(e).slice(0, 160)); note(`${label}: box ‘${box}’`); if (box !== shows) red(`‘${label}’ shows ‘${box}’, stored is ${shows || "5000, which is not drawn: the box should be empty"}`); } }
    finally { await p.context().close(); }
  }, [width]);

  /* ---------- 4 ---------- */
  for (const width of WIDTHS) one(`T320 list 4 Choice card size 29, computer 40: 31 typed at ${width}`, async (red, note) => {
    const x = pairOf("Choice answer text size"), m = await screen(w, x, { look: { "text.size": 29, "text.size@desktop": 40 } }), v0 = await visitors(w, m, x);
    if (!near(v0, [29, 40])) red(`start: the visitor sees ${N(v0)}, not [29,40]`);
    const p = await at(w, m, width); try {
      const cv = () => both(v => onCanvas(p, m, x, v)); await onCanvas(p, m, x, width);
      const desk = () => js<string>(p, `[...document.querySelectorAll('${panel} [data-look-key="text.size"]')].filter(e=>e.checkVisibility()).map(e=>{const b=e.querySelector("[data-look-desktop]");return (e.innerText||"").replace(/\\s+/g," ").trim().slice(0,60)+" | computer switch "+(b?b.getAttribute("aria-pressed")+(b.checkVisibility()?"":" hidden"):"none")}).join(" / ")`);
      note(`before: box ‘${(await read(p, x)).number}’, ${await desk()}`);
      await type(p, x, 31); const typed = await cv(); await onCanvas(p, m, x, width); note(`typed: box ‘${(await read(p, x)).number}’, canvas ${N(typed)}`);
      await saveSection(p, m); const c = await part(w, m), o = owners(c, x), v = await visitors(w, m, x), again = await cv(); await onCanvas(p, m, x, width); const r = await read(p, x);
      // Seen: at 1280 the box holds 29 and its computer switch is off, so it sets all screens there too.
      const wants = [[31, 40]], want = wants.find(y => near(y, v)); note(`stored ${o.join(" + ")}, visitor ${N(v)}, box ‘${r.number}’`);
      const say = wants.map(y => N(y)).join(" or "); for (const [where, d] of [["canvas before Save", typed], ["visitor", v], ["canvas after a reload", again]] as const) if (!(want ? [want] : wants).some(y => near(y, d))) red(`${where} draws ${N(d)}, not ${say}`);
      const roles = [...new Set(o.map(k => k.replace(/\.?text\.(size|scale).*$/, "")))]; if (roles.length !== 1) red(`stored at ${roles.length} places: ${o.join(" + ") || "none"}`);
      if (r.picked.length) red(`${r.picked.join()} picked beside ${r.number}`);
    } finally { await p.context().close(); }
  });

  /* ---------- 5 ---------- */
  one("T320 list 5 Email, older named height and own inner space 7: 90 typed, the 7 stays, at 390 and 1280", async (red, note) => {
    const x = pairOf("Email box height"), m = await screen(w, x, "clean"); older(w, m, c => { c.design_overrides = { ...c.design_overrides, size: { height: "large" } }; c.look = { ...c.look, input: { "box.pad.top": 7, "box.pad.bottom": 7 } }; });
    const v0 = await visitors(w, m, x), p = await open(w, m); try {
      const pads = (c: Obj) => Object.entries(leaves(c)).filter(([k]) => /box\.pad\.(top|bottom)/.test(k)).map(([k, v]) => k + "=" + v).join(" + ");
      note(`start draws ${N(v0)}`); await type(p, x, 90); await saveSection(p, m); const c = await part(w, m), v = await visitors(w, m, x), r = await read(p, x), cv = await both(y => onCanvas(p, m, x, y));
      note(`panel box ‘${r.number}’, stored ${owners(c, x).join(" + ")}, inner space ${pads(c) || "none"}, canvas ${N(cv)}, visitor ${N(v)}`);
      if (pads(c) !== "look.input.box.pad.top=7 + look.input.box.pad.bottom=7" && pads(c) !== "look.input.box.pad.bottom=7 + look.input.box.pad.top=7") red(`the inner space 7 is now ${pads(c) || "gone"}`);
      for (const why of [oneOwner(c, x), isNumber(r, 90)]) if (why) red(why); if (!near(v, [90, 90]) || !near(cv, [90, 90])) red(`drawn: canvas ${N(cv)}, visitor ${N(v)}, not [90,90]`);
    } finally { await p.context().close(); }
  });

  /* ---------- 6 ---------- */
  const boxes = (p: Ed) => js<string[]>(p, `[...document.querySelectorAll('${panel} [data-insp-control],${panel} [data-look-key],${panel} [data-look-preset]')].filter(e=>e.checkVisibility()&&/height/i.test(e.innerText)&&[...e.querySelectorAll("input,select,button")].some(i=>i.checkVisibility())).map(e=>[(e.innerText||"").replace(/\\s+/g," ").trim().slice(0,50),e.getAttribute("data-insp-control"),e.getAttribute("data-look-key"),e.getAttribute("data-look-preset"),e.closest("[data-look-role]")?.getAttribute("data-look-role")].map(v=>v??"-").join(" | "))`);
  // A moved Car has no ‘Exact card height’: ‘Different here’ says whose ‘Element height’ is seen, and the answer cards' own is the pair of ‘Large’.
  const parts = (p: Ed, want = "") => js<string[]>(p, `(()=>{const s=[...document.querySelectorAll('${panel} select')].find(e=>e.checkVisibility()&&/Different here/.test(e.parentElement.parentElement.textContent));if(!s)return [];
    if(${N(want)}){s.selectedIndex=[...s.options].findIndex(o=>o.text===${N(want)});s.dispatchEvent(new Event("change",{bubbles:true}))}return [s.selectedOptions[0]?.text??"",...[...s.options].map(o=>o.text)]})()`);
  // The piece's Car is a drop-down list, which draws no answer card (the 55 px measured there was the list's own box): two named makes as buttons draw them.
  const asCards = (c: Obj) => { c.type = "ButtonAnswerGroup"; c.props.vehicle_featured_makes = [1, 2]; delete c.props.dyn?.field_appearance; delete c.design_overrides?.columns; };
  const cardsIn = (m: Mine, doc: string) => `[...${doc}.querySelectorAll('[data-question-id="${m.q}"] [data-lg-choice],[data-lg-dyn-id="${m.q}"] [data-lg-choice]')].filter(e=>e.checkVisibility()).map(e=>Math.round(e.getBoundingClientRect().height*2)/2)`;
  const cardsOnPage = async (m: Mine, v: number) => { const p = await w.s.open(v, 844); try { await visit(p, m, v); await p.waitForTimeout(1500); return await js<number[]>(p, cardsIn(m, "document")); } finally { await p.context().close(); } };
  one("T320 list 6 Car: ‘Large’, then 150 in the answer cards' own ‘Element height’ (the box seen first is another setting), at 390 and 1280", async (red, note) => {
    const key = { id: "part-car/style/answer-height", look: ["size.min_height"] }, x: Pair = { ...host("part-car"), exact: "/exact-card-height" }, m = await screen(w, x, "clean"); older(w, m, asCards); const p = await open(w, m); try {
      const [first, ...all] = await parts(p), cards = all.find(o => o === "Answer card"); note(`‘Different here’ stands at ‘${first}’ of ${N(all)}`); if (!cards) return red("no answer cards under ‘Different here’");
      await rowOf(p, m, key); await press(p, key, "Large"); const large = (await rowOf(p, m, key)).picked; if (large !== "Large") red(`Large pressed, the panel shows ‘${large}’`);
      const go = async () => { await style(p, m.q); await parts(p, cards); await p.waitForTimeout(400); }; await go(); note(`height rows at ‘${cards}’: ${N((await boxes(p)).map(s => s.slice(0, 45)))}`); await type(p, x, 150);
      const now = async () => { await go(); const box = (await read(p, x)).number; return { box, picked: (await rowOf(p, m, key)).picked }; }, a = await now(); await saveSection(p, m); const b = await now(), c = await part(w, m);
      const o = Object.entries(leaves(c)).filter(([k, v]) => /size\.(min_)?height|(card|min|box)_height/.test(k) && v != null && !/^0(px)?$/.test(String(v))).map(([k, v]) => k + "=" + v);
      const d = [...await both(async v => { await drawnCanvas(p, m, v); return js<number[]>(p, cardsIn(m, `document.querySelector("${phone}").contentDocument`)); }), ...await Promise.all(WIDTHS.map(v => cardsOnPage(m, v)))];
      note(`before Save ${N(a)}, after a reload ${N(b)}, stored ${o.join(" + ")}, drawn at canvas 390, 1280, visitor 390, 1280: ${N(d)}`);
      for (const [when, r] of [["before Save", a], ["after a reload", b]] as const) { if (/Large|Medium|Small/.test(r.picked)) red(`${when}: ${r.picked} still picked`); if (r.box !== "150") red(`${when}: the box shows ‘${r.box}’`); }
      if (o.length !== 1) red(`stored ${o.length} values: ${o.join(" + ")}`); if (!d.every(y => y.length && y.every(h => Math.abs(h - 150) <= 1))) red(`the answer cards are not drawn 150 everywhere: ${N(d)}`);
    } finally { await p.context().close(); }
  });

  /* ---------- 12 ---------- */
  one("T320 list 12 Multi-select, older card height 120, least 56 and ‘large’ together: the box says 120, no name is on, at 390 and 1280", async (red, note) => {
    const x = pairOf("Multi-select card height"), m = await screen(w, x, "clean");
    older(w, m, c => { dyn(c, "choice_look", { card_height: 120, min_height: 56 }); c.design_overrides = { ...c.design_overrides, size: { ...c.design_overrides?.size, height: "large" } }; });
    const was = N(await part(w, m)), drawn = await visitors(w, m, x); note(`visitor ${N(drawn)}`); if (!near(drawn, [120, 120])) red(`the visitor's card is ${N(drawn)}, not 120`);
    await both(async v => { const p = await openEditor(w.s, m, v); try {
      await style(p, m.q, false); await p.waitForTimeout(400); // the tab as it opens: read() opens every fold
      await js(p, `document.querySelectorAll('${panel} [data-insp-live-notice]').forEach(e=>{e.style.display="none"})`); // T115.4 measures 844 without this notice
      const tall = await js<number>(p, `Math.max(...[...document.querySelectorAll('${panel},${panel} *')].filter(e=>e.checkVisibility()).map(e=>e.scrollHeight))`), r = await read(p, x), bad = isNumber(r, 120);
      note(`${v}: ${N(r)}, tab ${tall}`); if (bad) red(`${v}: ${bad}`); if (v === 390 && tall > 844) red(`the tab is ${tall} high at 390`);
      if (process.env.DESIGN_PICS) await p.locator(`${panel} [data-look-key="size.height"]`).filter({ visible: true }).first().scrollIntoViewIfNeeded(), await p.screenshot({ path: `${process.env.DESIGN_PICS}/list12-${v}.png` });
    } finally { await p.context().close(); } });
    if (N(await part(w, m)) !== was) red("opening alone stored something");
  });

  /* ---------- 7 ---------- */
  // Email has no named heights on the older engine.
  for (const name of ["Choice answer text size", "Choice card height"]) one(`T320 list 7 older engine, ${name}: a name, then a number before Save, at 390 and 1280`, async (red, note) => {
    const x = pairOf(name), n = x.px[0], m = await screen(w, x, "clean", true);
    if ((await w.s.send("GET", `/funnels/${m.funnel}/engine`)).dyn_engine) return red("the funnel is not on the older engine");
    const p = await open(w, m); try {
      note(`opened: ${N(await read(p, x))}`); await pick(p, x, "Large"); note(`Large: ${N(await read(p, x))}`); await type(p, x, n); const a = await read(p, x);
      // An exact card height needs the newer engine: Save says so, as before T320. The number stays in its box and nothing is stored.
      if (name === "Choice card height") {
        const before = N(await part(w, m)), told = await saveSection(p, m).then(() => "", String), r = await read(p, x), says = await p.locator("body").innerText();
        note(`Save: ${told.slice(0, 160)} | box ‘${r.number}’`); if (!/409/.test(told)) red(`Save was not refused: ${told.slice(0, 200)}`); if (r.number !== String(n)) red(`after the refusal the box shows ‘${r.number}’`);
        if (!says.includes("Move this funnel to the new engine first")) red("the page doesn't say what to do"); if (N(await part(w, m)) !== before) red("something was stored"); return;
      }
      await saveSection(p, m);
      const r = await read(p, x), c = await part(w, m), cv = await both(v => onCanvas(p, m, x, v)), v = await visitors(w, m, x);
      note(`before Save ${N([a.picked, a.number])}, after a reload ${N([r.picked, r.number])}, stored ${owners(c, x).join(" + ") || "none"}, canvas ${N(cv)}, visitor ${N(v)}`);
      for (const [when, why] of [["before Save", isNumber(a, n)], ["after a reload", isNumber(r, n)], ["stored", oneOwner(c, x)]]) if (why) red(`${when}: ${why}`);
      if (!near(cv, [n, n]) || !near(v, [n, n])) red(`drawn: canvas ${N(cv)}, visitor ${N(v)}, not ${n}`);
    } finally { await p.context().close(); }
  });

  /* ---------- 8 ---------- */
  one("T320 list 8 Slider ‘Thick’, then ‘Thin’: the canvas draws it before Save, at 390 and 1280", async (red, note) => {
    const key = { id: "part-slider/style/track-thickness", look: [] }, m = await screen(w, host("part-slider"), "clean"), p = await open(w, m), ends: string[] = []; try {
      const rail = () => both(async v => N((await drawnCanvas(p, m, v)).rail ?? "no track")), start = await rail(); note(`start ${N(start)}`);
      for (const name of ["Thick", "Thin"]) { await rowOf(p, m, key); await press(p, key, name); const now = await rail(); await saveSection(p, m); const picked = (await rowOf(p, m, key)).picked, after = await rail(), v = await Promise.all(WIDTHS.map(async y => N((await drawnPage(w, m, y)).rail ?? "no track")));
        note(`${name}: canvas before Save ${N(now)}, after a reload ${N(after)}, visitor ${N(v)}, panel ‘${picked}’, stored ${N(Object.entries(leaves(await part(w, m))).filter(([k]) => /thick/.test(k)))}`); ends.push(N(v));
        if (N(now) !== N(v)) red(`${name}: before Save the canvas draws ${N(now)}, the visitor gets ${N(v)}`); if (N(after) !== N(v)) red(`${name}: after a reload the canvas draws ${N(after)}, the visitor gets ${N(v)}`); if (picked !== name) red(`${name}: the panel shows ‘${picked}’`); }
      if (ends[0] === ends[1]) red(`Thick and Thin draw the same: ${ends[0]}`);
    } finally { await p.context().close(); }
  });

  /* ---------- 9 ---------- */
  one("T320 list 9 Choice holding card height 5000: the box a person sees is empty, and 120 typed is drawn and stored, at 390 and 1280", async (red, note) => {
    const x = pairOf("Choice card height"), m = await screen(w, x, "clean"); older(w, m, c => dyn(c, "choice_look", { card_height: 5000 })); const p = await open(w, m); try {
      const r = await read(p, x), c0 = await both(v => onCanvas(p, m, x, v)); note(`opened: box ‘${r.number}’, canvas ${N(c0)}, rows ${N((await boxes(p)).map(s => s.slice(0, 80)))}`); if (r.number !== "") red(`the box shows ‘${r.number}’ while ${N(c0)} is drawn`);
      await type(p, x, 120); await saveSection(p, m); const c = await part(w, m), b = await read(p, x), cv = await both(v => onCanvas(p, m, x, v)), v = await visitors(w, m, x);
      note(`120 typed: box ‘${b.number}’, stored ${owners(c, x).join(" + ")}, canvas ${N(cv)}, visitor ${N(v)}`); for (const why of [oneOwner(c, x), isNumber(b, 120)]) if (why) red(why); if (!near(cv, [120, 120]) || !near(v, [120, 120])) red(`drawn: canvas ${N(cv)}, visitor ${N(v)}, not 120`);
    } finally { await p.context().close(); }
  });

  /* ---------- 10 ---------- */
  one("T320 list 10 Fold-out title Medium and 22 stored: ‘Large’ takes the number out, 25 typed takes the name out, at 390 and 1280", async (red, note) => {
    const key = { id: "part-foldout/style/title-size", look: [] }, m = await screen(w, host("part-foldout"), "clean");
    const seed = (more: Obj) => older(w, m, c => { const d = c.props.dyn.display_details ??= {}; delete d.title_size; delete d.title_size_px; Object.assign(d, more); });
    const page = async () => N((await Promise.all(WIDTHS.map(v => drawnPage(w, m, v)))).map(y => y.title?.join() ?? "no title")); seed({ title_size: "large" }); const large = await page(); seed({ title_size: "medium", title_size_px: 22 }); note(`‘Large’ alone draws ${large}, both stored draw ${await page()}`);
    const p = await open(w, m); try {
      const canvasNow = async () => N(await both(async v => (await drawnCanvas(p, m, v)).title?.join() ?? "no title")), held = async () => Object.entries(leaves(await part(w, m))).filter(([k, v]) => /title_size|text\.(size|scale)/.test(k) && v != null).map(([k, v]) => k + "=" + v);
      for (const [what, want, act] of [["Large", large, async () => { await rowOf(p, m, key); await press(p, key, "Large"); }], ["25", N(["25px", "25px"]), async () => { await px(p, m, "Exact title size", "25"); }]] as const) {
        await act(); const before = await canvasNow(); await saveSection(p, m); const picked = (await rowOf(p, m, key)).picked, box = await px(p, m, "Exact title size"), o = await held(), cv = await canvasNow(), v = await page();
        note(`${what}: panel ‘${picked}’ and box ‘${box}’, stored ${o.join(" + ")}, canvas before Save ${before}, after ${cv}, visitor ${v}`);
        for (const [where, d] of [["canvas before Save", before], ["canvas after a reload", cv], ["visitor", v]]) if (d !== want) red(`${what}: ${where} draws ${d}, not ${want}`);
        if (o.length !== 1) red(`${what}: stored ${o.length} values: ${o.join(" + ") || "none"}`); if (what === "Large" ? picked !== "Large" || box === "22" : /Small|Medium|Large/.test(picked) || box !== "25") red(`${what}: panel ‘${picked}’ beside ‘${box}’`); }
    } finally { await p.context().close(); }
  });
});
