import { isDeepStrictEqual } from "node:util";
import { editor } from "./t41-stage";
import { world, type Obj } from "./dyn-t226-page";
import { settle } from "./dyn-t247-pieces";
import { carrier, setup } from "./dyn-t309-table";
import { node } from "./dyn-t333";
import { ColourRow, Report as BaseReport } from "./dyn-t336-save";
import { studioControl } from "./part-style";

export const sizes = [157, 103] as const;
export const fields = ["exact-card-width", "exact-tile-width"] as const;
const part = "picture-answers";

function show(value: unknown) {
  const s = value instanceof Error ? value.message : typeof value === "string" ? value : JSON.stringify(value);
  return (s ?? "undefined").replace(/\s+/g, " ").replaceAll("|", "/").trim() || "(empty)";
}

export class Report extends BaseReport {
  constructor(id: string, width: number, wrong: string[], readonly variant: string) {
    super(id, width, wrong);
  }
  override check(step: string, where: string, wanted: unknown, saw: unknown, ok = isDeepStrictEqual(wanted, saw), why = step) {
    const row = ["T362", this.id, [this.width, this.variant, step].filter(Boolean).join(" "), where, wanted, saw, ok ? "ok" : "WRONG: " + why].map(show).join(" | ");
    process.stdout.write(row + "\n");
    if (!ok) this.wrong.push(row);
  }
}

export class SizeRow extends ColourRow {
  field(slug: string) {
    return this.entryBox.locator(`[data-insp-control="part-${this.part}/style/${slug}"]`);
  }
  number(slug: string) { return studioControl(this.field(slug).locator("input[type=number]")); }
  async type(slug: string, value: number) {
    await this.number(slug).fill(String(value));
    await settle(this.p);
  }
  widths(c: Obj) {
    return [c.props.dyn?.choice_look?.card_width, c.props.dyn?.answer_media?.tile_width];
  }
}

export async function both(id: string, run: (r: SizeRow, log: Report) => Promise<void>, variant = "") {
  const wrong: string[] = [];
  for (const width of [390, 1280]) {
    const log = new Report(id, width, wrong, variant);
    await log.tryStep("open Style and run case", "panel", async () => {
      const w = await world([carrier(part)]);
      try {
        const f = await setup(w, part);
        const dyn = node(f.clean).props.dyn;
        dyn.choice_look = { phone_cols: 2, show_label: true };
        dyn.answer_media = { place: "left", size: "m" };
        const p = await editor(w.s, width);
        await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        const r = new SizeRow(w, part, { task: "T362", name: "Exact card width", slug: fields[0], parts: [part], async run() {} }, f, p);
        await r.start();
        log.check("open Style", "panel", r.controlId, await r.control.getAttribute("data-insp-control"));
        await run(r, log);
      } finally { await w.close(); }
    });
  }
  if (wrong.length) throw new Error(wrong.join("\n"));
}

const closed = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])';
export const off = 'input[type=checkbox]:enabled:not(:checked),button[role=switch]:enabled[aria-checked=false],' +
  '[aria-multiselectable=true] button:enabled[aria-pressed=false]';

// Open real disclosures and let switches reveal any dependent fields before
// measuring. A redraw can add a new fold, so look from the root each time.
export async function expand(r: SizeRow) {
  const style = r.entryBox.locator('[data-insp-tab="Style"]');
  for (let i = 0; i < 100; i++) {
    const changed = await style.evaluate((root: any, selector) => {
      // Normally exclusive. Show all groups for this stress test, including
      // their nested folds and switches, even after a change redraws them.
      for (const toggle of root.querySelectorAll("[data-look-tab-toggle]")) {
        toggle.setAttribute("aria-expanded", "true");
        toggle.closest("[data-look-tab]").querySelector("[data-look-tab-body]").hidden = false;
      }
      const next = [...root.querySelectorAll(selector)].find(e => e.checkVisibility() && e.offsetHeight &&
        !e.closest("[role=menu],.builder-menu,.lg-choice-emoji-palette"));
      if (next) next.click();
      return !!next;
    }, closed + "," + off);
    if (!changed) return;
    await settle(r.p);
  }
  throw new Error("folds or switches would not stay open");
}

// A native input can scroll its own value. Its border and the words around it
// must fit, even inside a horizontally scrolling ancestor. Compare actual text
// fragments, including adjacent spans where a hit at the centre misses a clash.
export async function panelFit(r: SizeRow) {
  return r.entryBox.evaluate((root: any) => {
    const d = root.ownerDocument, w = d.defaultView, bad = new Set<string>();
    const panel = root.closest(".studio-cell-inspector"), edge = panel.getBoundingClientRect();
    const runs: { text: string; rect: any }[] = [];
    const rects = (e: any) => e.getBoundingClientRect();
    const seen = (e: any) => {
      if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest("svg,option,script,style")) return false;
      for (let up = e; up && up !== panel; up = up.parentElement) {
        const css = w.getComputedStyle(up);
        if (css.clipPath === "inset(50%)" || css.clip === "rect(0px, 0px, 0px, 0px)") return false;
      }
      return true;
    };
    const name = (e: any) => e.closest("[data-insp-control]")?.dataset.inspControl || e.innerText?.trim().slice(0,40) || e.tagName;
    const past = (b: any) => b.left < edge.left - 1 || b.right > edge.right + 1;
    for (const e of [panel,...root.querySelectorAll("*")]) {
      if (!seen(e)) continue;
      const b = rects(e);
      if (!b.width || !b.height) continue;
      if (past(b)) bad.add(name(e) + " outside panel " + [b.left, b.right]);
      if (!e.matches("input, textarea") && e.clientWidth && e.scrollWidth > e.clientWidth + 1 &&
          /auto|scroll/.test(w.getComputedStyle(e).overflowX)) bad.add(name(e) + " scrolls sideways");
      if (e.matches("[role=group],.studio-tabs,[data-choice-bar],.lg-insp-buttons,[data-look-tabs],.lg-insp-chips")) {
        const items = [...e.children].filter(c => seen(c) && c.matches("button,a,label,[role=radio],[role=tab]")).map(rects);
        if (items.length > 1 && Math.min(...items.map(b => b.bottom)) <= Math.max(...items.map(b => b.top)))
          bad.add(name(e) + " buttons on separate rows");
      }
    }
    const walker = d.createTreeWalker(root, 4), range = d.createRange();
    for (let n; (n = walker.nextNode());) {
      const e = n.parentElement, text = n.data.trim().slice(0,60);
      if (!text || !seen(e) || e.closest("select,textarea,[contenteditable=true]")) continue;
      range.selectNodeContents(n);
      for (const b of range.getClientRects()) {
        if (b.width <= 1 || b.height <= 1) continue;
        if (past(b)) bad.add(text + " text outside panel");
        for (let up = e; up && up !== panel; up = up.parentElement) {
          const c = w.getComputedStyle(up), v = rects(up);
          if (c.display === "contents") continue;
          if (/hidden|clip/.test(c.overflowX) && (b.left < v.left - 1 || b.right > v.right + 1) ||
              /hidden|clip/.test(c.overflowY) && (b.top < v.top - 1 || b.bottom > v.bottom + 1))
            bad.add(text + " clipped by " + name(up));
        }
        for (const a of runs) if (Math.min(b.right, a.rect.right) - Math.max(b.left, a.rect.left) > 1 &&
          Math.min(b.bottom, a.rect.bottom) - Math.max(b.top, a.rect.top) > 1)
          bad.add(text + " overlaps " + a.text);
        runs.push({ text, rect: b });
      }
    }
    if (!runs.length) bad.add("no panel text measured");
    return [...bad];
  });
}
