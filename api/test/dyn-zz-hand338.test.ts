// T338, use by hand: the ways of an operator with Alignment, pressed with the mouse (1280), the finger (390) and the keyboard. It prints, it judges nothing.
import { afterAll, beforeAll, describe, it } from "vitest";
import { editor } from "./helpers/t41-stage";
import { phone, world, type Obj, type World } from "./helpers/dyn-t226-page";
import { settle } from "./helpers/dyn-t247-pieces";
import { setup, type Setting } from "./helpers/dyn-t309-table";
import { AlignRow } from "./helpers/dyn-t338-table";
import { aligns, body, CASES, openWith, Placed, show, stands, WIDTHS, type Stand } from "./helpers/dyn-t338-row";

const own = (q: string) => `[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`;
const flat = (s: unknown) => String(s).replace(/\s+/g, " ").replace(/\|/g, "/").trim();
const fingers = new WeakSet<object>();
/** At 390 every press of the helpers is a tap of the finger. */
function finger(p: any) {
  fingers.add(p);
  const proto = Object.getPrototypeOf(p.locator("html"));
  if (proto.byHand) return;
  const click = proto.click; proto.byHand = true;
  proto.click = function (o: any) { return fingers.has(this.page()) ? this.tap(o) : click.call(this, o); };
}

class Hand extends Placed {
  way = ""; seen = ""; width = 1280; notes: string[] = [];
  openMenu = (AlignRow.prototype as any).openMenu;
  undo(way: "undo" | "redo"): Promise<string> { return (AlignRow.prototype as any).step.call(this, way); }
  note(t: string) { process.stdout.write(`HAND | ${this.way} | ${this.width} | NOTE | ${flat(t).slice(0, 600)}\n`); }
  async frame() { return (await (await this.p.locator(phone).elementHandle())!.contentFrame())!; }
  /** The part is chosen by a press on it in the canvas; else in the list of parts; else (said) by the helper. */
  override async open() {
    const { p } = this, entry = p.locator(`[data-insp-entry="part-${this.part}"]`).filter({ visible: true });
    await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await settle(p);
    if (!await entry.count()) {
      const how: string[] = [];
      const row = p.locator(`[data-outline-qid="${this.f.q}"] [data-outline-row]`).filter({ visible: true }).first();
      const tries: [string, () => Promise<unknown>][] = [
        ["the part in the canvas", async () => { const f = await this.frame(); await f.locator(own(this.f.q)).filter({ visible: true }).first().click({ timeout: 4000, position: { x: 12, y: 8 } }); }],
        ["its line in the list of parts", async () => { if (!await row.count()) throw new Error("not in sight"); await row.click({ timeout: 3000 }); }],
      ];
      for (const [name, press] of tries) {
        const e = await press().then(() => "", e => flat(e.message).slice(0, 90)); await settle(p); await p.waitForTimeout(300);
        if (await entry.count()) { how.push(name + ": opens the panel"); break; }
        how.push(name + ": " + (e || "no panel"));
      }
      if (!await entry.count()) how.push("opened by the helper, not by a press");
      const t = how.join("; "); if (!this.notes.includes(t)) { this.notes.push(t); this.note(t); }
    }
    await super.open();
  }
  async ready(b: Obj) {
    await openWith(this, b);
    const which = this.p.locator(`[data-canvas-switch="${this.width === 1280 ? "desktop" : "mobile"}"]`), seen = which.filter({ visible: true });
    if (await seen.count()) await seen.first().click(); else { this.note("the switch of the canvas is not in sight"); await which.first().evaluate((e: any) => e.click()); }
    await settle(this.p); await this.p.waitForTimeout(500);
    if (!await this.control.count()) await this.open();
    await this.tell("opened, nothing pressed");
  }
  async canvasNow(right?: string) {
    let s: Stand | undefined;
    for (const end = Date.now() + 3000; ;) {
      s = await this.measure(await this.frame(), "canvas") as unknown as Stand;
      if (!right || stands(s).includes(right) || Date.now() > end) break;
      await this.p.waitForTimeout(250);
    }
    const seen = await this.p.locator(phone).first().evaluate((e: any) => { const b = e.getBoundingClientRect(), d = e.ownerDocument, w = d.defaultView;
      const x0 = Math.max(0, b.left), x1 = Math.min(w.innerWidth, b.right), y0 = Math.max(0, b.top), y1 = Math.min(w.innerHeight, b.bottom); let n = 0;
      if (x1 > x0 && y1 > y0) for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) if (d.elementFromPoint(x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * j / 10) === e) n++;
      return Math.round(n / 0.81); });
    return `${stands(s).join("+") || "none of the three"} (${show(s)}); canvas free to see ${seen} %`;
  }
  async panel() {
    if (!await this.control.count()) await this.open();
    if (!await this.control.count()) return "no Alignment in the panel";
    const list = this.control.locator("select").filter({ visible: true }), one = this.control.first();
    const words = await one.evaluate((e: any) => { const c = e.cloneNode(true); for (const x of c.querySelectorAll("option,style,script")) x.remove(); return c.textContent; });
    const says = await this.p.locator('[role=status],[role=alert],[data-studio-status],[aria-live]').filter({ visible: true }).allInnerTexts();
    return `picked ${(await this.picked()).join("+") || "nothing"} of ${(await this.choices()).join("/")} (${await list.count() ? "a list" : "buttons"}); says "${flat(words).slice(0, 110)}"; line "${flat(says.filter(Boolean).join(" ; ")).slice(0, 110)}"; Save ${await this.saveButton.isDisabled() ? "off" : "on"}`;
  }
  async stored(q = this.f.q) {
    const c = ((await this.f.read()).content_json.components as Obj[]).find(c => c.question_id === q);
    if (!c) return "the part is not stored";
    const look = Object.fromEntries(Object.entries((c.look ?? {}) as Obj).map(([r, v]) => [r, Object.fromEntries(Object.entries(v as Obj).filter(([k]) => /^(place|size)\./.test(k)))]));
    return JSON.stringify({ align: aligns(c), layout: c.layout ?? null, look });
  }
  async tell(pressed: string, right?: string, both = false) {
    // The panel before the canvas: measuring scrolls only inside the canvas.
    const safe = (f: () => Promise<string>) => f().catch(e => "ERROR " + flat(e.message).slice(0, 160));
    const panel = await safe(() => this.panel()), canvas = await safe(() => this.canvasNow(right)), stored = await safe(() => this.stored());
    // Only a Save or a loading changes what a visitor gets: between them the page is not opened again, and the line says so.
    const old = this.seen && !/^(Save|after|opened|the |version)/.test(pressed) ? this.seen : null;
    const seen = old ? ["not opened again, nothing saved since: " + old] : await Promise.all((both ? [...WIDTHS] : [this.width]).map(w => safe(async () => { const s = await this.page(w); return `${w}: ${stands(s).join("+") || "none of the three"} (${show(s)})`; })));
    this.seen = old ?? seen.join("; ");
    process.stdout.write(`HAND | ${this.way} | ${this.width} | ${flat(pressed)} | ${flat(panel)} | ${flat(canvas)} | ${flat(stored)} | ${flat(seen.join("; "))}\n`);
  }
  async choose(name: string, both = false) {
    const no = await this.pick(name).then(() => "", e => " NOT PRESSED: " + flat(e.message).slice(0, 140));
    await this.tell("Alignment " + name + no, STAND.includes(name) ? name : undefined, both);
  }
  async keep(both = false) {
    if (await this.saveButton.isDisabled()) return this.tell("Save (it is off, nothing to press)", undefined, both);
    const e = await this.save(false).then(() => "", e => " FAILED: " + flat(e.message).slice(0, 200));
    await this.tell("Save" + e, undefined, both);
  }
  async again(both = false) { await this.reload(); await this.tell("after a reload", undefined, both); }
  /** A field of the panel by the word on it; its folds are opened by pressing them. */
  async field(label: string) {
    const read = () => this.entryBox.evaluate((e: any, label: string) => {
      const f = [...e.querySelectorAll("[data-insp-control],[data-look-key]")].filter((f: any) => f.checkVisibility() && f.getBoundingClientRect().height)
        .find((f: any) => [...f.querySelectorAll("label,legend,span,div,b,strong,h4,h5")].some((t: any) => !t.children.length && t.textContent.trim() === label));
      return f ? f.dataset.lookKey ? `[data-look-key="${f.dataset.lookKey}"]` : `[data-insp-control="${f.dataset.inspControl}"]` : "";
    }, label) as Promise<string>;
    await this.folds(async () => !!await read());
    const css = await read(); return css ? this.entryBox.locator(css).filter({ visible: true }).first() : null;
  }
  /** Width or Left space: at its listed address, in the fold a person looks in first, else through all folds. */
  async place(label: string, address: string, fold: string, key: string) {
    const id = `part-${this.part}/style/${address}`;
    if (await this.show(id)) return this.at(id).filter({ visible: true }).first();
    await this.fold(fold); if (await this.look(key).count()) return this.look(key);
    return this.field(label);
  }
  /** What the panel holds under such a word, open or folded: for "not here". */
  holds(word: string) { return this.entryBox.evaluate((e: any, word: string) => [...e.querySelectorAll("[data-insp-control],[data-look-key]")].filter((f: any) => new RegExp(word, "i").test((f.dataset.lookKey ?? "") + " " + (f.dataset.inspControl ?? "").split("/").at(-1)))
    .map((f: any) => (f.dataset.lookKey ?? f.dataset.inspControl) + (f.checkVisibility() ? "" : " (hidden)")).join(", ").slice(0, 250) || "nothing", word); }
  async wide(word: string) {
    const at = await this.place("Width", "width", "Size", "size.width"); let no = "";
    if (!at) no = " NOT HERE: no field Width; the panel holds " + await this.holds("width");
    else {
      const list = at.locator("select").filter({ visible: true }), b = at.getByText(word, { exact: true }).filter({ visible: true });
      if (await list.count()) no = await list.first().selectOption({ label: word }).then(() => "", async () => ` NOT HERE: the list has ${(await list.first().locator("option").allTextContents()).join("/")}`);
      else if (await b.count()) await b.first().click();
      else no = ` NOT HERE: Width shows ${flat(await at.innerText()).slice(0, 120)}`;
      await settle(this.p);
    }
    await this.tell("Width " + word + no);
  }
}
const STAND = ["Left", "Centre", "Right"];

type Way = [name: string, part: string, run: (h: Hand) => Promise<void>];
/** The keyboard: Tab until the place of the keyboard is where `at` says. */
async function tab(h: Hand, what: string, at: string, most = 260) {
  for (let i = 0; i <= most; i++) {
    const s = await h.p.evaluate(`(()=>{const e=document.activeElement;if(!e||e===document.body)return "";const s=getComputedStyle(e);return (${at})(e)?"yes "+(e.textContent||e.getAttribute("aria-label")||e.id).trim().slice(0,40)+" ("+e.tagName.toLowerCase()+", ring "+(s.outlineStyle!=="none"&&parseFloat(s.outlineWidth)>0||s.boxShadow!=="none"?"to see":"not seen")+")":""})()`) as string;
    if (s) { h.note(`${what}: reached after ${i} Tabs, ${s.slice(4)}`); return true; }
    await h.p.keyboard.press("Tab");
  }
  h.note(`${what}: NOT reached with ${most} Tabs`); return false;
}
async function keys(h: Hand) {
  const { p } = h, id = `[data-insp-entry="part-${h.part}"]`, entry = p.locator(id).filter({ visible: true });
  h.body = body(h.part, "alone", h.f.clean, { width: "s" }); await h.ready(h.body);
  await p.reload({ waitUntil: "domcontentloaded" }); await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await settle(p);
  if (!await entry.count()) {
    if (await tab(h, "the part in the list of parts", `e=>!!e.closest('[data-outline-qid="${h.f.q}"]')`)) { await p.keyboard.press("Enter"); await settle(p); await p.waitForTimeout(300); }
    h.note("Enter there: " + (await entry.count() ? "the panel is open" : "no panel"));
  }
  if (!await entry.count()) { h.note("the panel opened by a press, the keyboard goes on from there"); await h.open(); await p.evaluate(() => (globalThis as any).document.activeElement?.blur()); }
  const css = `[data-look-key="${h.key}"],[data-insp-control="${h.controlId}"]`, style = entry.locator('[data-insp-tab-btn="Style"]').first();
  if (await style.getAttribute("aria-selected") !== "true" && await tab(h, "the tabs of the panel", `e=>!!e.closest('${id}')&&e.hasAttribute("data-insp-tab-btn")`)) {
    for (let i = 0; i < 5 && await style.getAttribute("aria-selected") !== "true"; i++) { await p.keyboard.press("ArrowRight"); await p.waitForTimeout(120); if (await style.evaluate((e: any) => e === e.ownerDocument.activeElement)) await p.keyboard.press("Enter"); }
    await settle(p); h.note("arrow keys on the tabs: Style " + (await style.getAttribute("aria-selected") === "true" ? "is open" : "is not open"));
  }
  const field = `!!e.closest('${css}')&&!!e.closest('${id}')&&(e.tagName==="SELECT"||e.hasAttribute("data-insp-option")||e.getAttribute("role")==="radio")`;
  for (let i = 0; i < 6; i++) {
    const got = await tab(h, "Alignment, or a closed fold that holds it", `e=>${field}||e.tagName==="SUMMARY"&&!e.parentElement.open&&[...e.parentElement.querySelectorAll('${css}')].length>0&&!!e.closest('${id}')`);
    if (!got) return;
    if (!await p.evaluate(() => (globalThis as any).document.activeElement.tagName === "SUMMARY")) break;
    await p.keyboard.press("Enter"); await settle(p);
  }
  await h.tell("keyboard on Alignment, nothing changed");
  for (const key of ["ArrowDown", "ArrowRight", "ArrowLeft"]) {
    const on = () => p.evaluate(() => { const e = (globalThis as any).document.activeElement; return `${e.tagName.toLowerCase()} ${e.tagName === "SELECT" ? e.selectedOptions[0]?.text : e.textContent.trim().slice(0, 30)}`; });
    const from = await on(); await p.keyboard.press(key); await settle(p); await p.waitForTimeout(250);
    await h.tell(`${key} (keyboard from "${from}" to "${await on()}")`);
  }
  if ((await h.stored()).includes('"align":{}') && await h.saveButton.isDisabled()) { await p.keyboard.press("Enter"); await settle(p); await h.tell("Enter, as the arrows alone changed nothing"); }
  if (!await tab(h, "Save", `e=>e.id==="lg-section-save"`)) return;
  await p.keyboard.press("Enter"); await p.waitForTimeout(500);
  const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
  if (await all.count()) { if (await tab(h, "Save for all", `e=>e.textContent.trim()==="Save for all"`, 20)) await p.keyboard.press("Enter"); }
  await p.waitForTimeout(1500); await h.tell("Save with Enter"); await h.again();
}

const WAYS: Way[] = [
  ["1 Card", "card", async h => { await h.ready(body("card", "alone", h.f.clean)); await h.wide("Small"); await h.choose("Left"); await h.keep(); await h.choose("Right"); await h.keep(); await h.choose("Not set"); await h.keep(); await h.again(); }],
  ["2 Headline", "headline", async h => { await h.ready(body("headline", "alone", h.f.clean)); await h.choose("Left"); await h.keep(); await h.wide("Small"); await h.keep(); await h.wide("Full"); await h.keep(); await h.again(); }],
  ["3 Yes/No", "yes-no", async h => {
    await h.ready(body("yes-no", "alone", h.f.clean)); await h.wide("Small"); await h.choose("Right");
    // Saved here too: it tells a canvas that is late from a part that really stands in the middle.
    await h.keep();
    const at = await h.place("Left space", "left-space", "Position", "place.left"), box = at?.locator("input:not([type=hidden]):not([type=range]):not([type=checkbox])").filter({ visible: true }).first(); let no = "";
    if (!box || !await box.count()) no = " NOT HERE: " + (at ? flat(await at.innerText()).slice(0, 100) : "no field with this name; the panel holds " + await h.holds("left"));
    else { await box.click(); await h.p.keyboard.press("Control+a"); await h.p.keyboard.type("20"); await h.p.keyboard.press("Tab"); await settle(h.p); }
    await h.tell("Left space 20" + no); if (!no) h.note("Left space shows " + await box!.inputValue() + "; the panel is set to " + (await h.entryBox.locator("[data-here-role] option:checked").allTextContents()).join("+"));
    await h.keep(); await h.choose("Centre"); await h.keep(); await h.again();
    const after = await h.place("Left space", "left-space", "Position", "place.left"); h.note("Left space after the reload: " + (after ? await after.locator("input").filter({ visible: true }).first().inputValue().catch(() => "no box") : "no field"));
  }],
  ["4 Slider", "slider", async h => {
    await h.ready(body("slider", "alone", h.f.clean)); await h.wide("Small"); await h.choose("Right");
    for (const s of ["undo", "redo"] as const) { const no = await h.undo(s); await h.tell(s + (no ? " NOT DONE: " + no : ""), s === "redo" ? "Right" : undefined); }
    await h.keep();
    const reset = h.control.getByRole("button", { name: /reset/i }).filter({ visible: true });
    if (await reset.count()) { await reset.first().click(); await settle(h.p); await h.tell("Reset"); await h.keep(); } else h.note("NOT HERE: no Reset at Alignment");
    await h.again();
  }],
  ["5 Choice", "choice", async h => {
    const b = body("choice", "alone", h.f.clean, { width: "s" }), c = b.content_json.components.find((c: Obj) => c.question_id === h.f.q);
    c.look = { answer_list: { "place.align": "start" } };
    await h.ready(b); await h.choose("Right");
    const no = await h.undo("undo"); await h.tell("Undo once" + (no ? " NOT DONE: " + no : ""));
    await h.choose("Right"); await h.keep(); await h.again(); await h.choose("Not set"); await h.keep(); await h.again();
  }],
  ["6 Beside", "card", async h => {
    const b = body("card", "row", h.f.clean), cs = b.content_json.components as Obj[], first = h.f.q, i = cs.findIndex(c => c.question_id === "neighbour");
    cs[i] = { ...structuredClone(cs.find(c => c.question_id === first)!), question_id: "neighbour" };
    const at = async (q: string) => { h.f.q = q; h.note(q === first ? "now the first Card" : "now the second Card"); await h.p.keyboard.press("Escape"); await h.p.reload({ waitUntil: "domcontentloaded" }); await h.open(); };
    try {
      await h.ready(b); await h.wide("Small"); await h.choose("Left"); await h.keep();
      await at("neighbour"); await h.wide("Small"); await h.choose("Right"); await h.keep(); await h.again();
      await at(first); await h.tell("the first Card after the second was saved");
      const out = h.entryBox.getByRole("button", { name: "Take out of the row" }).filter({ visible: true }); await h.folds(async () => await out.count() > 0);
      if (!await out.count()) h.note("NOT HERE: Take out of the row"); else { await out.first().click(); await settle(h.p); await h.p.waitForTimeout(400); await h.tell("Take out of the row"); await h.keep(); await h.again(); }
      await at("neighbour"); await h.tell("the second Card after the row was taken apart");
    } finally { h.f.q = first; }
  }],
  ["7 Computer", "card", async h => {
    await h.ready(body("card", "alone", h.f.clean)); await h.wide("Small"); await h.choose("Left", true); await h.keep(true);
    const d = h.control.locator("[data-look-desktop]").filter({ visible: true }).first();
    if (!await d.count()) { h.note("NOT HERE: no switch for the computer; the row holds " + flat(await h.control.first().innerText())); return; }
    await d.click(); await settle(h.p); await h.tell(`the computer's switch "${flat(await d.innerText().catch(() => ""))}" pressed`, undefined, true);
    await h.choose("Right", true); await h.keep(true); await h.again(true);
  }],
  ["8 Copy", "card", async h => {
    const { p, w, f } = h, first = f.q, db = w.s.db as any;
    const versions = () => db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=(SELECT id FROM leadgen_funnels WHERE public_id=?)").all((f as any).funnel).map((x: any) => x.public_id) as string[];
    try {
      await h.ready(body("card", "alone", f.clean)); await h.wide("Small"); await h.choose("Right"); await h.keep();
      const line = p.locator(`[data-outline-qid="${first}"]`), more = line.locator("button,summary").filter({ visible: true }), item = p.getByText(/^(Duplicate|Copy|Make a copy)$/).filter({ visible: true });
      if (await line.filter({ visible: true }).count()) await line.first().hover();
      for (let i = 0; i < await more.count() && !await item.count(); i++) { await more.nth(i).click(); await p.waitForTimeout(300); }
      if (!await item.count()) h.note("NOT HERE: no Duplicate in sight for the part at this width");
      else {
        const had = ((await f.read()).content_json.components as Obj[]).map(c => c.question_id);
        await item.first().click(); await settle(p); await p.waitForTimeout(500); await h.keep();
        const copy = ((await f.read()).content_json.components as Obj[]).find(c => !had.includes(c.question_id))?.question_id;
        if (!copy) h.note("the copy is not stored"); else { f.q = copy; await p.reload({ waitUntil: "domcontentloaded" }); await h.open(); await h.tell("the copy, after a reload"); f.q = first; }
      }
      const had = versions();
      await w.s.send("POST", `/variants/${had[0]}/fork`, { arm: { start: true, share_bp: 5000 } });
      const id = versions().find(x => !had.includes(x))!;
      h.note("version B is made by the request the funnel's page sends, all visitors are given to it in the store: not pressed here");
      db.prepare("UPDATE leadgen_funnel_variants SET traffic_allocation_bp=0 WHERE public_id=?").run(had[0]);
      db.prepare("UPDATE leadgen_funnel_variants SET status='active', traffic_allocation_bp=10000 WHERE public_id=?").run(id);
      await p.goto(f.edit + "&variant=" + id, { waitUntil: "domcontentloaded" }); await h.open(); await h.tell("version B opened in the editor");
    } finally { f.q = first; }
  }],
  ["9 Keys Card", "card", keys],
  ["9 Keys Headline", "headline", keys],
];

const worlds = new Map<number, World>(), fixtures = new Map<string, ReturnType<typeof setup>>();
beforeAll(async () => { for (const width of WIDTHS) worlds.set(width, await world([...new Set(WAYS.map(w => "part-" + w[1]))], width === 390)); }, 200_000);
afterAll(async () => { for (const w of worlds.values()) await w.close(); }, 30_000);
for (const [name, part, run] of WAYS) describe("HAND338 " + name, () => {
  for (const width of WIDTHS) it.concurrent(`HAND338 ${name} ${width}`, async () => {
    const w = worlds.get(width)!, key = part + width;
    if (!fixtures.has(key)) fixtures.set(key, setup(w, part));
    const setting: Setting = { task: "T338", name: "Alignment", slug: "alignment", parts: [part], run: async () => {}, keepToastPosition: true };
    const p = await editor(w.s, width); if (width === 390) finger(p);
    const h = new Hand(w, part, setting, await fixtures.get(key)!, p), t = Date.now();
    h.way = name; h.width = width; h.address = CASES.find(c => c[1] === part)![2];
    try { await run(h); }
    finally { h.note(`${Math.round((Date.now() - t) / 1000)} s; the page's own errors: ${[...new Set((p as any).said ?? [])].filter(e => !/serviceWorker/.test(String(e))).join(" ; ") || "none"}`); await Promise.all([h.p, ...h.visitors.values()].map(p => p.context().close())); }
  }, 110_000);
});
