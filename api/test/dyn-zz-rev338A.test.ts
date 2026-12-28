// T338, reviewer 1: what only a browser can settle. Every line begins "T338 | REV1 |". Nothing here is part of the build.
import { openWith, register, show, stands, WIDTHS, type Job, type Placed } from "./helpers/dyn-t338-row";
import { settle } from "./helpers/dyn-t247-pieces";
import type { Obj } from "./helpers/dyn-t226-page";

const jobs: Job[] = [];
const out = (r: Placed, what: string) => void process.stdout.write(`T338 | REV1 | ${r.part} | ${what.replace(/\s+/g, " ").slice(0, 1100)}\n`);
const seeded = (r: Placed, change: (c: Obj) => void) => { const b = structuredClone(r.f.clean), c = b.content_json.components[1]; delete c.layout; delete c.look; change(c); return b; };
/** The part as the open editor holds it, once nothing waits for the server. */
async function draft(r: Placed) {
  const read = () => r.p.evaluate((q: string) => {
    const s = (globalThis as any).__LG_INSPECTOR__.studio, all: any[] = [];
    const walk = (l: any[]) => l.forEach(c => { all.push(c); if (c.children) walk(c.children); });
    walk(s.draftSection().content.components);
    const c = all.find(c => c.question_id === q);
    return { waits: s.waiting().length, text: JSON.stringify({ layout: c.layout ?? null, size: c.design_overrides?.size ?? null, look: c.look ?? null }) };
  }, r.f.q);
  let now = await read();
  for (const end = Date.now() + 6000; now.waits && Date.now() < end;) { await r.p.waitForTimeout(200); now = await read(); }
  return now.text + (now.waits ? " STILL WAITS " + now.waits : "");
}
const back = async (r: Placed) => { if (!r.seenAt || !await r.control.count()) await r.open(); };
const picked = async (r: Placed) => { await back(r); return (await r.picked()).join(",") || "none"; };
const undoOff = (r: Placed) => r.p.evaluate(() => { const all = [...(globalThis as any).document.querySelectorAll("[data-studio-act=undo]")]; return all.length ? all.map((b: any) => b.disabled).join() : "no button"; });
const undo = async (r: Placed) => { await r.p.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo()); await settle(r.p); await r.p.waitForTimeout(800); };
const both = async (r: Placed) => { const t: string[] = []; for (const w of WIDTHS) { const s = await r.page(w); t.push(`${w} ${stands(s).join("/") || "nowhere"} (${show(s)})`); } return t.join("; "); };
const step = async (r: Placed, name: string, run: () => Promise<void>) => { try { await run(); } catch (e: any) { out(r, `${name} | STOPPED ${String(e.message).split("\n").slice(0, 3).join(" ")}`); } };

// 1. Undo after a pick that also takes an older look value away.
for (const [pick, layout] of [["Centre", null], ["Not set", null], ["Left", null], ["Not set", "end"]] as const)
  jobs.push({ name: `REV1 undo ${pick} ${layout}`, part: "choice", address: "style/more-style/alignment", async run(r) {
    await openWith(r, seeded(r, c => { c.look = { answer_card: { "place.align": "end" } }; if (layout) c.layout = { align: layout }; }));
    const name = `undo: old look end, layout ${layout}, pick ${pick}`;
    await step(r, name + ", first edit", async () => {
      out(r, `${name}, first edit | before: picked ${await picked(r)}, ${await draft(r)}, undo off ${await undoOff(r)}`);
      await r.pick(pick);
      out(r, `${name}, first edit | after: picked ${await picked(r)}, ${await draft(r)}, undo off ${await undoOff(r)}, save off ${await r.saveButton.isDisabled()}`);
      await undo(r);
      out(r, `${name}, first edit | after ONE undo: picked ${await picked(r)}, ${await draft(r)}, undo off ${await undoOff(r)}`);
    });
    await openWith(r, r.body);
    await step(r, name + ", after another edit", async () => {
      const id = "part-choice/style/width";
      if (!await r.show(id)) { out(r, name + ", after another edit | TEST GAP no Width"); return; }
      await r.at(id).filter({ visible: true }).getByText("Small", { exact: true }).filter({ visible: true }).first().click();
      await settle(r.p);
      out(r, `${name}, after Width Small | ${await draft(r)}`);
      await picked(r); await r.pick(pick);
      out(r, `${name}, after Width Small | then the pick: ${await draft(r)}`);
      await undo(r);
      out(r, `${name}, after Width Small | after ONE undo (Width Small must still be there): picked ${await picked(r)}, ${await draft(r)}`);
    });
  } });

// 2. Another element of the part picked: what does its Alignment row store and move?
for (const [part, address] of [["picture-answers", "style/more-style/alignment"], ["multi-select", "style/more-style/alignment"], ["card", "style/more-placement/alignment"]] as const)
  jobs.push({ name: "REV1 elements " + part, part, address, async run(r) {
    await openWith(r, seeded(r, () => {}));
    const picker = r.entryBox.locator("[data-here-role]").first();
    out(r, `elements | picker visible ${await picker.isVisible().catch(() => false)}, opens on ${await picker.inputValue()}, offers ${(await picker.locator("option").evaluateAll((os: any[]) => os.map(o => o.value))).join(" ")}`);
    const roles = part === "card" ? ["info_card_text"] : ["answer_text", "answer_card", "field_label"];
    for (const role of roles) await step(r, "elements " + role, async () => {
      await openWith(r, r.body);
      const p = r.entryBox.locator("[data-here-role]").first();
      await p.selectOption(role); await settle(r.p); await r.p.waitForTimeout(1500);
      for (let i = 0; i < 8 && !await r.look("place.align").count(); i++) { const head = r.entryBox.locator("details:not([open]) > summary").filter({ visible: true }).first(); if (!await head.count()) break; await head.click(); await settle(r.p); }
      if (!await r.look("place.align").count()) { out(r, `elements ${role} | no Alignment row in sight`); return; }
      r.seenAt = "look:place.align";
      const caption = await r.control.locator("[data-part-caption]").first().innerText().catch(() => "?");
      out(r, `elements ${role} | row called "${caption}", picked ${(await r.picked()).join()}, offers ${(await r.choices()).join("/")}`);
      await r.pick("Right"); await r.p.waitForTimeout(800);
      out(r, `elements ${role} | Right picked: ${await draft(r)}`);
    });
  } });

// 3. The desktop twin of the row, a pick while a Save runs, Stretch after Right.
jobs.push({ name: "REV1 desktop", part: "multi-select", address: "style/more-style/alignment", async run(r) {
  await openWith(r, seeded(r, () => {}));
  out(r, `desktop | narrowed: ${await r.narrow() || "no"}`);
  await step(r, "desktop", async () => {
    await back(r);
    const twin = r.control.locator("[data-look-desktop]").first();
    out(r, `desktop | switch in sight ${await twin.isVisible().catch(() => false)}`);
    await twin.click(); await settle(r.p); await r.pick("Right");
    out(r, `desktop | Right picked on Desktop: shown ${(await r.picked()).join()}, ${await draft(r)}`);
    await r.save(); await r.reload();
    out(r, `desktop | saved and reloaded: ${JSON.stringify((await r.component()).layout ?? null)} ${JSON.stringify((await r.component()).look ?? null)} | visitor ${await both(r)}`);
  });
  await step(r, "stretch", async () => {
    await back(r); await r.pick("Right"); await r.save(); await r.pick("Stretch"); await r.save(); await r.reload();
    out(r, `stretch after Right | picked ${await picked(r)}, ${await draft(r)} | visitor ${await both(r)}`);
  });
} });
jobs.push({ name: "REV1 during a save", part: "choice", address: "style/more-style/alignment", async run(r) {
  await openWith(r, seeded(r, () => {}));
  await step(r, "during a save", async () => {
    await r.p.route("**/*", async route => { if (route.request().method() === "PATCH") await new Promise(done => setTimeout(done, 2500)); await route.fallback(); });
    await back(r); await r.pick("Right");
    await r.saveButton.click(); await r.p.waitForTimeout(400);
    await r.pick("Left");
    out(r, `during a save | Left picked while Right is on its way: shown ${(await r.picked()).join()}`);
    await r.p.waitForTimeout(4500);
    out(r, `during a save | after the answer: shown ${await picked(r)}, ${await draft(r)}, save off ${await r.saveButton.isDisabled()}, stored ${JSON.stringify((await r.component()).layout ?? null)}`);
    if (!await r.saveButton.isDisabled()) await r.saveButton.click();
    await r.p.waitForTimeout(5000); await r.reload();
    out(r, `during a save | saved again, reloaded: shown ${await picked(r)}, stored ${JSON.stringify((await r.component()).layout ?? null)} ${JSON.stringify((await r.component()).look ?? null)}`);
  });
} });

// 4. Saved widths of other kinds with Right stored, on the visitor page. 5. The Name group with a width of its own.
const kinds: [string, string, Record<string, (c: Obj) => void>][] = [
  ["headline", "style/alignment", {
    "Width Small": c => { c.design_overrides = { ...c.design_overrides, size: { width: "s" } }; },
    "Element width 200": c => { c.look = { headline: { "size.width": 200 } }; }, "Maximum width 200": c => { c.look = { headline: { "size.max_width": 200 } }; } }],
  ["yes-no", "style/alignment", {
    "Width 200, no side margins": c => { c.look = { answer_list: { "size.width": 200 } }; },
    "Width 200 on Desktop alone": c => { c.look = { answer_list: { "size.width@desktop": 200, "place.left@desktop": "auto", "place.right@desktop": "auto" } }; } }],
  ["card", "style/more-placement/alignment", {
    "nothing else": () => {}, "Left space 24": c => { c.look = { info_card: { "place.left": 24 } }; },
    "Element width 200": c => { c.look = { info_card: { "size.width": 200 } }; } }],
  ["name", "style/more-style/alignment", {
    "Width Small": c => { c.design_overrides = { ...c.design_overrides, size: { width: "s" } }; }, "Width 200 in the look": c => { c.look = { input: { "size.width": 200 } }; } }],
];
for (const [part, address, seeds] of kinds) jobs.push({ name: "REV1 widths " + part, part, address, async run(r) {
  await openWith(r, seeded(r, () => {}));
  for (const [name, put] of Object.entries(seeds)) for (const align of ["end", "start"]) await step(r, `widths ${name} ${align}`, async () => {
    await r.seed(seeded(r, c => { put(c); c.layout = { align }; }));
    out(r, `widths ${name}, ${align} stored | visitor ${await both(r)}`);
  });
} });

register(jobs);
