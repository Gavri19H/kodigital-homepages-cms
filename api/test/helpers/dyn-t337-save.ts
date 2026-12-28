// T337: the panel's Save, on a setting of words and on a number. Written blind, from the page and its cases.
import { setup, Row, type Setting } from "./dyn-t309-table";
import { world, type Obj, type Tab, type World } from "./dyn-t226-page";
import { editor } from "./t41-stage";
import { API } from "./t39-stage";

export interface Size { part: string; name: string; control: string; kind: "words" | "number" }
export const SIZES: Record<string, Size> = {
  cycle: { part: "cycle", name: "Size", control: "part-cycle/style/size", kind: "words" },
  slider: { part: "slider", name: "Number size", control: "part-slider/style/number-size", kind: "number" },
  yes: { part: "yes-no", name: "Yes button Size", control: "part-yes-no/style/yes-button/size", kind: "words" },
  no: { part: "yes-no", name: "No button Size", control: "part-yes-no/style/no-button/size", kind: "words" }
};
export const say = (s: string) => { process.stdout.write(s.replace(/\s+/g, " ").slice(0, 700) + "\n"); };

/** T309's row knows the address of two folds only; here it is the one of rows.csv. */
export class SizeRow extends Row {
  constructor(w: World, readonly at: Size, f: Awaited<ReturnType<typeof setup>>, p: Tab) {
    super(w, at.part, { task: "T337", name: at.name, slug: at.control.split("/").at(-1)!, parts: [at.part], async run() {} } as Setting, f, p);
  }
  get controlId() { return this.at.control; }
}
export async function withSize(at: Size, width: number, test: (r: SizeRow) => Promise<void>) {
  const w = await world(["part-" + at.part]);
  try {
    const r = new SizeRow(w, at, await setup(w, at.part), await editor(w.s, width));
    await r.start(); await test(r);
  } finally { await w.close(); }
}
export const section = (r: Row) => API + r.section;
export const bodyOf = (o: Obj) => o.content_json.components[1] as Obj;
