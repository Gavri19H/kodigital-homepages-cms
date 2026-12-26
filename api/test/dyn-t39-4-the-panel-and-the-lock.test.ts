// T39.4: the settings of a lead quote and the versions that lock a name. Written from the page alone, before product code was read.
// Every case has a store of its own with row 3's state in it. Readings: "Settings beside the status" = the entry stands in the
// same bar as the status, with its panel or menu open; the panel's heading is a heading for a screen reader too.
import { afterEach, describe, it } from "vitest";
import { EDITOR, button, editSection, field, go, next, openStage, press, put, run, seen, until, yesNo, SECTIONS, type Case, type Locator, type Page, type Stage, type Tab } from "./helpers/t39-stage";

let s: Stage;
const T = 180_000, NAMES = ["Door", "Red", "Blue"] as const;
type Name = typeof NAMES[number];
interface Lead { id: string; funnel: string; variant: string; edit: string; b: string; sections: Record<Name, string> }

/** Car & home: Door shared, A with Red, B with Blue, 50 % each. `stop`: the test has been stopped. */
async function lead(stop = true): Promise<Lead> {
  s = await openStage();
  const make = (n: Name) => s.section(n, [yesNo(n, n.toLowerCase()), next(1)], { activity: "Insurance" });
  const sections = { Door: await make("Door"), Red: await make("Red"), Blue: await make("Blue") };
  const q = await s.funnel("Car & home", sections.Door, [sections.Red], "Insurance");
  s.link("cars", q.id, null);
  const p = await s.open();
  await go(p, q.edit);
  await press(p, "A/B");
  await press(p, "Create A/B test"); await p.waitForTimeout(1500);
  await until(p, button(p, "Start A/B test"), () => press(p, "A/B"));
  await press(p, "Start A/B test"); await p.waitForTimeout(1500);
  await until(p, button(p, /^\+? ?Add variant$/), () => press(p, "A/B"));
  await button(p, /^\+? ?Add variant$/).click(); await p.waitForTimeout(1500);
  const versions = s.db.prepare("SELECT public_id, id FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY id").all(s.rowId("leadgen_funnels", q.funnel)) as Array<{ public_id: string }>;
  if (versions.length !== 2) throw new Error(`set-up: ${versions.length} versions`);
  await s.pages(versions[1]!.public_id, [sections.Blue]);
  await shares(p, q.edit);
  if (stop) await stopTest(p, q.edit);
  await p.context().close();
  return { ...q, b: versions[1]!.public_id, sections };
}
async function shares(p: Page, url: string) {
  await go(p, url);
  await until(p, p.getByText("Traffic allocation").filter({ visible: true }), () => press(p, "A/B"));
  const all = p.locator("input[type=number]").filter({ visible: true }), got = await all.evaluateAll((l: any[]) => l.map(e => e.value));
  if (got.slice(0, 2).join() === "50,50") return;
  await all.nth(0).fill("50"); await all.nth(1).fill("50"); await p.keyboard.press("Tab");
  await button(p, /save|apply/i).click(); await p.waitForTimeout(1200);
}
async function stopTest(p: Page, url: string) {
  await go(p, url);
  await until(p, button(p, "Stop A/B test"), () => press(p, "A/B"));
  await press(p, "Stop A/B test");
  await sure(p);
}
async function sure(p: Page) {
  await p.waitForTimeout(500);
  const d = p.locator("dialog[open], [role=dialog]").filter({ visible: true }).last();
  if (await d.count()) await button(d, /stop|start|yes|continue|save/i).click();
  await p.waitForTimeout(1500);
}
/** A new visitor goes past Door: what stands behind it. */
async function visitor(host = "cars.test") {
  const v = await s.open(390, 800);
  await v.goto(`https://${host}/lg`);
  await v.getByText("Door", { exact: true }).first().waitFor();
  await press(v, "Yes");
  await press(v, "Continue");
  const next = v.getByText("Red", { exact: true }).or(v.getByText("Blue", { exact: true })).filter({ visible: true }).first();
  await next.waitFor();
  const word = await next.textContent();
  await v.context().close();
  return word!.trim();
}
interface Lock { state: "locked" | "open" | "neither"; says: string }
/** The section opened afresh from Sections, its question picked: is the saved name locked? */
async function lock(c: Case, name: Name): Promise<Lock> {
  const p = await s.open(); c.look(p);
  await go(p, SECTIONS);
  await p.getByRole("link", { name: new RegExp(`^(${name}|Edit)$`) }).and(p.locator(`[href*="${sectionIds[name]}"]`)).first().click();
  await p.waitForLoadState("load"); await p.waitForTimeout(700);
  const f = field(p, "Save the answer as");
  await until(p, f, async () => {
    await p.locator(`[data-outline-qid="q_${name.toLowerCase()}"] [data-outline-row]`).first().click({ timeout: 2000 });
    for (const t of ["Action", "Content"]) { if (await f.isVisible()) break; await p.locator(`[data-insp-tab-btn="${t}"]`).filter({ visible: true }).first().click({ timeout: 1000 }).catch(() => {}); await p.waitForTimeout(150); }
  });
  const editable = await f.isEditable() && await f.isEnabled(), unlock = await button(p, "Unlock").count() > 0, says = (await seen(p)).replace(/\s+/g, " ").match(/Used in \d+ live funnels?/i)?.[0] ?? "";
  c.is(`${name}: the name in the field`, await f.inputValue(), name.toLowerCase());
  await p.context().close();
  return { state: !editable && unlock ? "locked" : editable && !unlock ? "open" : "neither", says };
}
let sectionIds: Record<Name, string>;
async function locks(c: Case, l: Lead, want: Record<Name, boolean>) {
  sectionIds = l.sections;
  for (const n of NAMES) {
    const got = await lock(c, n);
    c.note(`${n} ${got.state} "${got.says}"`);
    c.is(n, [got.state, got.says], want[n] ? ["locked", "Used in 1 live funnel"] : ["open", ""]);
  }
}
/** The bar's entry and what it opens. */
async function openPanel(p: Page, name: string) {
  const settings = button(p, "Settings");
  if (!await settings.count()) await button(p.locator("header, [data-quote-bar], .page-header, main").filter({ has: p.getByText(name, { exact: true }) }).first(), /more|menu|options|settings|⋯|…|\.\.\./i).click();
  await p.waitForTimeout(400);
}

describe("T39.4: the settings of a lead quote and the versions that lock a name", () => {
  afterEach(async () => { await s?.close(); });

  it("row 1: the menu beside Car & home", () => run("4.1", async c => {
    const l = await lead(), p = await s.open(); c.look(p);
    await go(p, l.edit);
    await openPanel(p, "Car & home");
    const settings = button(p, "Settings");
    c.ok("no Settings", await settings.count() > 0);
    if (!await p.getByRole("heading", { name: /Car & home/ }).filter({ visible: true }).nth(1).isVisible()) await settings.click();
    await p.waitForTimeout(500);
    const heads = await p.getByRole("heading").filter({ visible: true }).allInnerTexts(), mine = heads.filter(h => /Car & home/.test(h) && !/^Car & home$/.test(h.trim()));
    const st = await p.getByText(/^(active|live|published)$/i).filter({ visible: true }).first().boundingBox(), bt = await settings.boundingBox();
    c.note(`headings ${JSON.stringify(heads)}; status at ${JSON.stringify(st)}, Settings at ${JSON.stringify(bt)}`);
    c.ok("no heading of the panel that names Car & home", mine.length === 1, heads);
    c.ok("called a funnel", !mine.some(h => /funnel/i.test(h)), mine);
    c.ok("Settings isn't beside the status", !!st && !!bt && Math.abs(st.y + st.height / 2 - bt.y - bt.height / 2) < 30, [st, bt]);
    await p.context().close();
  }), T);
  it("row 2: Rename funnel", () => run("4.2", async c => {
    const l = await lead(), p = await s.open(); c.look(p);
    await go(p, l.edit);
    await openPanel(p, "Car & home");
    if (!await button(p, "Rename funnel").count()) await press(p, "Settings");
    await press(p, "Rename funnel");
    await field(p, "Funnel name").fill("Boat");
    await press(p, "Save name");
    await p.waitForTimeout(1200);
    const heads = () => p.getByRole("heading").filter({ visible: true }).allInnerTexts();
    const now = await heads();
    c.ok("not Boat straight away", now.some(h => /\bBoat\b/.test(h)) && !now.some(h => /Car & home/.test(h)), now);
    await go(p, l.edit);
    const later = await heads();
    c.ok("not Boat after a reload", later.some(h => /\bBoat\b/.test(h)) && !later.some(h => /Car & home/.test(h)), later);
    c.note(`headings ${JSON.stringify(now)}, after a reload ${JSON.stringify(later)}`);
    await p.context().close();
  }), T);
  it("row 3: CHECK after Stop", () => run("4.3", async c => {
    const l = await lead();
    c.is("visitors get", [await visitor(), await visitor(), await visitor()], ["Red", "Red", "Red"]);
    await locks(c, l, { Door: true, Red: true, Blue: false });
  }), T);
  it("row 4: the test started again at equal shares", () => run("4.4", async c => {
    const l = await lead(), p = await s.open(); c.look(p);
    await go(p, l.edit);
    await until(p, button(p, "Start A/B test"), () => press(p, "A/B"));
    await press(p, "Start A/B test");
    await sure(p);
    c.note(`shares ${JSON.stringify(await p.locator("input[type=number]").filter({ visible: true }).evaluateAll((x: any[]) => x.map(e => e.value)))}`);
    await p.context().close();
    await locks(c, l, { Door: true, Red: true, Blue: true });
  }), T);
  it("row 5: Blue also on another live funnel's only version", () => run("4.5", async c => {
    const l = await lead(), hall = await s.section("Hall", [yesNo("Hall", "hall"), next(1)], { activity: "Insurance" });
    const o = await s.funnel("Second house", hall, [l.sections.Blue], "Insurance");
    s.link("house", o.id, null);
    await locks(c, l, { Door: true, Red: true, Blue: true });
  }), T);
  it("row 6: the only site link switched off", () => run("4.6", async c => {
    const l = await lead();
    s.db.prepare("UPDATE leadgen_site_quotes SET enabled = 0 WHERE quote_id = ?").run(s.rowId("leadgen_quotes", l.id));
    await locks(c, l, { Door: false, Red: false, Blue: false });
  }), T);
});
