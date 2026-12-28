// T337: the panel's Save, on a setting of words and on a number. Written blind, from the page and its cases.
import { setup, Row, type Setting } from "./dyn-t309-table";
import { picsDir, world, type Obj, type Tab, type World } from "./dyn-t226-page";
import { editor } from "./t41-stage";
import { API } from "./t39-stage";
import { byName, line, settle } from "./dyn-t247-pieces";

export interface Size { part: string; name: string; control: string; kind: "words" | "number" }
export const SIZES: Record<string, Size> = {
  cycle: { part: "cycle", name: "Size", control: "part-cycle/style/size", kind: "words" },
  slider: { part: "slider", name: "Number size", control: "part-slider/style/number-size", kind: "number" },
  yes: { part: "yes-no", name: "Yes button Size", control: "part-yes-no/style/yes-button/size", kind: "words" },
  no: { part: "yes-no", name: "No button Size", control: "part-yes-no/style/no-button/size", kind: "words" }
};

/** T309's row knows the address of two folds only; here it is the one of rows.csv. */
export class SizeRow extends Row {
  constructor(w: World, readonly at: Size, f: Awaited<ReturnType<typeof setup>>, p: Tab) {
    super(w, at.part, { task: "T337", name: at.name, slug: at.control.split("/").at(-1)!, parts: [at.part], async run() {} } as Setting, f, p);
  }
  get controlId() { return this.at.control; }
}
export const N = JSON.stringify;
export const say = (s: string) => { process.stdout.write(s.replace(/\s+/g, " ").slice(0, 900) + "\n"); };
export const START: Record<string, string> = { words: "Large", number: "22" };
export const PICKS: Record<string, string[]> = { words: ["Small", "Medium", "Small"], number: ["31", "35", "27"] };
export const REFUSED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
export type Fault = "" | "400" | "500" | "no connection" | "lost";

/** One line per step; the red ones come together at the end. */
export class Lines {
  bad: string[] = [];
  constructor(readonly id: string, readonly at: Size, readonly width: number) {}
  is(what: string, wanted: unknown, saw: unknown, ok = N(wanted) === N(saw)) {
    const s = `T337 | ${this.id} | ${this.at.part} ${this.at.name} | ${what} ${this.width} | wanted ${typeof wanted === "string" ? wanted : N(wanted)} | saw ${typeof saw === "string" ? saw : N(saw)} | ${ok ? "ok" : "WRONG: " + what}`;
    say(s); if (!ok) this.bad.push(s);
    return ok;
  }
  end() { if (this.bad.length) throw new Error(this.bad.join("\n")); }
}

export class SaveRow extends SizeRow {
  fault: Fault = "";
  /** Every request of the editor to the section, in order; a PATCH with the status it got from the server (0 = never got there). */
  log: { method: string; status: number; body: string }[] = [];
  /** Registered after start(), so it is asked before the answers of T309's row. */
  async wire() {
    const { p } = this;
    await p.route(u => u.pathname.startsWith("/api/") || u.pathname.startsWith(API), async route => {
      const r = route.request(), own = new URL(r.url()).pathname === API + this.section, patch = own && r.method() === "PATCH";
      if (this.fault === "no connection") { if (own) this.log.push({ method: r.method(), status: 0, body: r.postData() ?? "" }); return route.abort("internetdisconnected"); }
      if (!own) return route.fallback();
      const one = { method: r.method(), status: 0, body: r.postData() ?? "" }; this.log.push(one);
      if (patch && (this.fault === "400" || this.fault === "500")) {
        one.status = Number(this.fault);
        return route.fulfill({ status: one.status, contentType: "application/json", body: N({ error: "words of the server" }) });
      }
      if (patch && this.fault === "lost") this.replies.way = "lost";
      await route.fallback();
      if (patch) { const before = this.replies.asked.length; for (let i = 0; i < 100 && !this.replies.asked.slice(Math.max(0, before - 1)).at(-1)?.status; i++) await new Promise(r => setTimeout(r, 50)); one.status = this.replies.asked.at(-1)?.status ?? 0; }
    });
  }
  patches(from = 0) { return this.log.slice(from).filter(x => x.method === "PATCH"); }
  async choose(value: string) {
    if (this.at.kind === "words") await (await byName(this.control, value)).click();
    else { const i = this.control.locator("input").first(); await i.fill(value); await i.press("Tab"); }
    await settle(this.p); await this.p.waitForTimeout(350);
  }
  async shown(): Promise<string> {
    if (!await this.control.count()) return "the control is not in sight";
    if (this.at.kind === "number") return this.control.locator("input").first().inputValue();
    return (await this.control.locator("button[aria-pressed=true]").allInnerTexts()).map(s => s.trim()).join("+");
  }
  async stored(): Promise<string> { return sizeOf(bodyOf(await this.f.read()), this.at); }
  /** Presses Save and, where the page asks, 'Save for all'; waits for the answer. */
  async hit(how: (b: any) => Promise<unknown> = b => b.click()) {
    const { p } = this, from = this.log.length;
    if (await this.saveButton.isDisabled()) return "Save can't be pressed";
    await how(this.saveButton);
    const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
    let asked = false;
    for (let i = 0; i < 120; i++) {
      if (!asked && await all.count()) { asked = true; await how(all.first()).catch(() => {}); }
      const sent = this.patches(from);
      if (sent.length && (sent.at(-1)!.status || this.fault === "no connection")) break;
      // A press that only reads and sends nothing ends here too.
      if (i > 60 && !sent.length) break;
      await p.waitForTimeout(50);
    }
    await p.waitForTimeout(1500); await settle(p);
    return this.log.slice(from).map(x => x.method + " " + x.status).join(" > ") || "nothing sent";
  }
  async said(): Promise<string[]> {
    return this.p.evaluate(`[...new Set([...document.querySelectorAll("[role=alert],[role=status],.form-error,#lg-section-error")].filter(e=>e.checkVisibility()&&e.innerText.trim()).map(e=>e.innerText.trim().replace(/\\s+/g," ")))]`) as Promise<string[]>;
  }
  has = async (words: string) => await line(this.p, words).count() > 0;
  focus = () => this.p.evaluate(`(()=>{const a=document.activeElement;return a.id==="lg-section-save"?"Save":a===document.body?"nothing":a.closest("[data-insp-control]")?.dataset.inspControl||((a.closest("[data-insp-control]")?.getAttribute("data-insp-control")??"")+" "+(a.innerText||a.getAttribute("aria-label")||a.tagName)).trim().slice(0,90)})()`) as Promise<string>;
}
export const sizeOf = (c: Obj, at: Size): string => {
  const v = at.kind === "words" ? c.props?.cycle?.size : c.props?.dyn?.field_appearance?.number_size;
  if (v === undefined) return "nothing";
  const word: Record<string, string> = { s: "Small", m: "Medium", l: "Large", small: "Small", medium: "Medium", large: "Large" };
  return at.kind === "words" ? word[v] ?? String(v) : String(v);
};
/** What is drawn of one part: the sizes of its words and the box of each drawing. Two equal parts give the same. */
export async function drawn(page: any, q: string): Promise<string> {
  const it = page.locator(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`).first();
  await it.waitFor({ state: "attached" }); await page.waitForTimeout(900);
  return it.evaluate((root: any) => {
    const w = root.ownerDocument.defaultView, fonts = new Set<string>();
    for (const e of [root, ...root.querySelectorAll("*")]) if ([...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()) && e.checkVisibility()) fonts.add(w.getComputedStyle(e).fontSize);
    const boxes = [...root.querySelectorAll("svg")].filter((e: any) => e.checkVisibility()).map((e: any) => { const b = e.getBoundingClientRect(); return Math.round(b.width) + "x" + Math.round(b.height); });
    return "words " + [...fonts].sort().join(",") + " drawings " + boxes.join(",");
  });
}
export async function withSave(id: string, key: string, width: number, test: (r: SaveRow, t: Lines) => Promise<void>) {
  const at = SIZES[key]!, t = new Lines(id, at, width), w = await world(["part-" + at.part]);
  try {
    const p = await editor(w.s, width), r = new SaveRow(w, at, await setup(w, at.part), p);
    try {
      await r.start(); await r.wire();
      t.is("the size stored before the test", START[at.kind], await r.shown());
      await test(r, t);
    } catch (e) {
      t.bad.push(`T337 | ${id} | ${at.part} ${at.name} | stopped ${width} | ${String(e).replace(/\s+/g, " ").slice(0, 500)} | the page says ${N(await r.said().catch(() => []))}`); say(t.bad.at(-1)!);
      if (picsDir()) await p.screenshot({ path: `${picsDir()}/stopped-${id}-${key}-${width}.png` }).catch(() => {});
    }
  } finally { await w.close(); }
  t.end();
}
export const bodyOf = (o: Obj) => o.content_json.components[1] as Obj;
