import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { editor } from "./t41-stage";
import { world, type Obj } from "./dyn-t226-page";
import { settle } from "./dyn-t247-pieces";
import { carrier, setup } from "./dyn-t309-table";
import { TimedRow } from "./dyn-t336-waits";
import { node } from "./dyn-t333";
import { studioControl } from "./part-style";

export const screens = ["panel", "checkout"] as const;

function show(value: unknown) {
  const s = value instanceof Error ? value.message : typeof value === "string" ? value : JSON.stringify(value);
  return (s ?? "undefined").replace(/\s+/g, " ").replaceAll("|", "/").trim() || "(empty)";
}

export class Report {
  constructor(readonly id: string, readonly width: number, readonly wrong: string[]) {}
  check(step: string, where: string, wanted: unknown, saw: unknown, ok = isDeepStrictEqual(wanted, saw), why = step) {
    const row = ["T336", this.id, this.width + " " + step, where, wanted, saw, ok ? "ok" : "WRONG: " + why].map(show).join(" | ");
    process.stdout.write(row + "\n");
    if (!ok) this.wrong.push(row);
  }
  async tryStep(step: string, where: string, run: () => Promise<void>) {
    try { await run(); }
    catch (error) { this.check(step, where, "completed", error, false, step + " failed"); }
  }
}

export async function both(id: string, screen: typeof screens[number], run: (r: ColourRow, log: Report) => Promise<void>) {
  const wrong: string[] = [];
  for (const width of [390, 1280]) {
    const log = new Report(id, width, wrong);
    await log.tryStep("open Style and run case", "panel", async () => {
      const part = screen === "checkout" ? "checkout" : "number";
      const w = await world([carrier(part)]);
      try {
        const f = await setup(w, part);
        const sample = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8"));
        const props = node(f.clean).props ??= {};
        if (part === "number") {
          // world() drops Number's units. Restore the visible suffix and its position.
          const dyn = sample.screens.find((s: Obj) => s.entry === carrier(part)).section.content_json.components[1].props.dyn;
          props.dyn = { units: dyn.units, field_appearance: dyn.field_appearance, live_value: true };
          props.dyn.units.switch_look = "segmented";
          delete props.dyn.field_appearance.unit_colour;
        } else {
          // An active sale on both plans. Stripe intro comparisons require a live price read.
          const offer = sample.offers.plans;
          offer.name = "Sale plans";
          offer.status = "active";
          offer.price_lists = [{ key: "summer", name: "Summer", kind: "sale",
            items: ["plan_a", "plan_b"].map(product => ({ product, price_cents: 700, provider_ref: "coupon_" + product })) }];
          props.source = { offer: (await w.s.send("POST", "/dyn/l8/offers", offer)).id };
          // With payment hidden the editor maps this same Checkout node to Plan cards.
          Object.assign(props.show, { summary: true, payment: true });
          props.show_save_line = true;
          delete props.summary_look.discount_save_colour;
        }
        const slug = part === "number" ? "unit-label-colour" : "discount-and-save-colour";
        const p = await editor(w.s, width);
        await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        const r = new ColourRow(w, part, { task: "T336", name: slug, slug, parts: [part], async run() {} }, f, p);
        await r.start();
        await r.control.waitFor({ state: "visible" });
        log.check("open Style", "panel", r.controlId, await r.control.getAttribute("data-insp-control"));
        await run(r, log);
      } finally { await w.close(); }
    });
  }
  if (wrong.length) throw new Error(wrong.join("\n"));
}

export class ColourRow extends TimedRow {
  override get controlId() { return `part-${this.part}/style/${this.setting.slug}`; }
  get isNumber() { return this.part === "number"; }
  async spacing(change = false) {
    const id = "part-number/style/more-style/space-above-and-below-overrides-the-section-gap";
    const preset = this.entryBox.locator(`[data-look-preset="${id}"]`);
    const space = studioControl(await preset.count() ? preset.first() : this.entryBox.locator(`[data-insp-control="${id}"]`));
    if (change) {
      await space.pick("Medium");
      await settle(this.p);
    }
    return space.selected();
  }
  async outlineRow() {
    const row = this.p.locator(`[data-outline-qid="${this.f.q}"] [data-outline-row="part"]`);
    await row.waitFor({ state: "attached" });
    const layers = this.p.locator('[data-rail-tab="layers"]:visible').first();
    if (this.size === 390 || !await row.isVisible()) await layers.click();
    await row.waitFor({ state: "visible" });
    await settle(this.p);
    return row;
  }
  override async open() {
    if (this.part === "checkout") {
      const row = await this.outlineRow();
      await row.click();
      await this.entryBox.waitFor({ state: "visible" });
    }
    await super.open();
  }
  get key() { return this.isNumber ? "unit_colour" : "discount_save_colour"; }
  ink(c: Obj) { return (this.isNumber ? c.props?.dyn?.field_appearance : c.props?.summary_look)?.[this.key]; }
  record() {
    return this.w.s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(this.f.id) as Obj;
  }
  stored() { return JSON.parse(this.record().content_json) as Obj; }
  // Count real writes even if they replace an identical document.
  countWrites() {
    const db = this.w.s.db;
    db.exec(`CREATE TEMP TABLE colour_writes(section TEXT);
      CREATE TEMP TRIGGER colour_patch AFTER UPDATE OF content_json ON leadgen_sections
      BEGIN INSERT INTO colour_writes VALUES(NEW.public_id); END;`);
    return () => (db.prepare("SELECT count(*) AS n FROM colour_writes WHERE section = ?").get(this.f.id) as Obj).n as number;
  }
}
