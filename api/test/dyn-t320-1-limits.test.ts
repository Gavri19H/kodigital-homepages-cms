// T320.1: change one setting, Save, reload: only that one differs in the store, even beside an old number outside today's
// limits. A new number outside them stays refused, also in the place of another one. LIMITS_LIST=<file> writes the numbers covered.
// RUN (from api): npx vitest run test/dyn-t320-1-limits.test.ts
import { writeFileSync } from "node:fs";
import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec/index";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

interface Case { id: string; path: string; part: Obj; bad: number; worse: number; says: string }
/** The part with this number; undefined when it has no such place. */
function having(part: Obj, path: string, number: number): Obj | undefined {
  const out = structuredClone(part), keys = path.replace(/\[(\d*)\]/g, (_, n) => `.${n || 0}`).split("."), last = keys.pop()!;
  let at: any = out;
  for (const key of keys) { at = at[key] ??= {}; if (typeof at !== "object") return undefined; }
  at[last] = number;
  return out;
}
const errorsOf = (part: Obj) => validateSectionContent({ components: [part] }).errors;
const partsIn = (v: any): Obj[] => !v || typeof v !== "object" ? [] :
  [...(typeof v.type === "string" && v.question_id ? [v] : []), ...Object.values(v).flatMap(partsIn)];
/** An offer the fixture names by a stand-in; the real one is put in before the part is stored. */
const OFFER = `lgpo_${"0".repeat(26)}`;
const PARTS = partsIn(JSON.parse(JSON.stringify(fixture()).replaceAll("@offer:plans", OFFER))).filter(part => !errorsOf(part).length);
/** Each number box of a part: a part that has it, and two numbers the server refuses at that very place. */
function cases(): { found: Case[]; none: string[] } {
  const found: Case[] = [], none: string[] = [];
  for (const [id, b] of SPEC_FILES.flatMap(file => Object.entries(file.bindings))) {
    if (!id.startsWith("part-") || b.kind !== "scalar" || !b.number || b.owner !== "part") continue;
    const max = b.number.max ?? 1e6, min = b.number.min ?? 0;
    let mine: Case | undefined;
    for (const base of PARTS) {
      if (mine || b.forTypes && !b.forTypes.includes(base.type)) continue;
      const path = b.typePaths?.[base.type] ?? b.path, part = structuredClone(base);
      if (path === "props.dyn.show_as.autoplay_s") { part.props ??= {}; (part.props.dyn ??= {}).show_as = { mode: "slides" }; }
      for (const [bad, worse] of [[max * 50 + 1, max * 50 + 2], [min - 7, min - 8]] as const) {
        const [a, z] = [bad, worse].map(n => { const p = having(part, path, n); return p ? errorsOf(p) : []; });
        const place = `components[0].${path.replace(/\[\]/g, "[0]")}`;
        if (a!.length === 1 && a![0]!.path === place && z!.length) { mine = { id, path, part, bad, worse, says: a![0]!.message }; break; }
      }
    }
    if (mine) found.push(mine); else none.push(`${id} ${b.path}`);
  }
  return { found, none };
}
const { found, none } = cases();
// The same kind of number in a part's own look.
const title = PARTS.find(part => part.type === "QuestionHeadline")!;
found.push({ id: "look/headline/text.size", path: "", part: title, bad: 4000, worse: 4001, says: "" });
const make = (c: Case, n: number): Obj => c.path ? having(c.part, c.path, n)! : { ...structuredClone(c.part), look: { headline: { "text.size": n } } };

describe.skipIf(!hasSqlite)("an old number outside today's limits", () => {
  let editor: Editor;
  const HOME = "part-headline";
  beforeAll(async () => { editor = await startEditor(); }, 300_000);
  afterAll(async () => { await editor?.stop(); });
  const content = (): Obj => JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(editor.ids.sections[HOME]!) as Obj).content_json);
  const send = (body: Obj) => editor.call("PATCH", `/sections/${editor.ids.sections[HOME]}`, { content_json: JSON.stringify(body) });

  it("knows the numbers", () => {
    if (process.env.LIMITS_LIST) writeFileSync(process.env.LIMITS_LIST, [...found.map(c => `${c.id} | ${c.path} | ${c.part.type} | ${c.bad} | ${c.says}`), ...none.map(n => `NOT COVERED ${n}`)].join("\n") + "\n");
    expect(none).toEqual([]);
    expect(found.length).toBeGreaterThan(130);
  });

  it.each(found.map(c => [c.id, c] as const))("server: %s", async (_id, c) => {
    const first = content(), qid = first.components[1].question_id;
    const put = (n: number | null) => { const all = structuredClone(first); const part: Obj = { ...(n === null ? structuredClone(c.part) : make(c, n)), question_id: qid };
      if (part.bind && part.bind !== first.components[1].bind) { delete part.bind; (part.props ??= {}).text ??= "Line"; } // the screen has its own bound line
      if (part.props?.source?.offer === OFFER) part.props.source = editor.part("part-addon-offer").props.source;
      all.components[1] = part; return all; };
    try {
      editor.setPart(HOME, put(c.bad).components[1]);
      const next = put(c.bad); ((next.components[1].props ??= {}).dyn ??= {}).name = "Another name";
      const kept = await send(next);
      expect.soft(kept.status, `unchanged ${c.bad}: ${kept.text.slice(0, 300)}`).toBe(200);
      if (kept.status === 200) expect.soft(content(), "only the name differs").toEqual(next);
      const other = await send(put(c.worse));
      expect.soft(other.status, `${c.bad} to ${c.worse}`).toBe(400);
      editor.setPart(HOME, put(null).components[1]);
      const fresh = await send(put(c.bad));
      expect.soft(fresh.status, `a new ${c.bad}`).toBe(400);
    } finally { editor.setPart(HOME, first.components[1]); }
  }, 30_000);

  it("editor: Title, Weight beside Exact size 400", async () => {
    const part = editor.part(HOME);
    ((part.props ??= {}).dyn ??= {}).title_appearance = { size_px: 400 };
    editor.setPart(HOME, part);
    const before = editor.part(HOME);
    await editor.open(HOME, 1280);
    const row = editor.page.locator(`[data-insp-control="part-headline/style/weight"]`).first();
    await row.waitFor({ state: "attached" });
    await row.evaluate((e: any) => {
      const pick = e.querySelector("select"), want = "Black";
      if (pick) { pick.value = [...pick.options].find((o: any) => o.text.trim() === want).value; for (const t of ["input", "change"]) pick.dispatchEvent(new (globalThis as any).Event(t, { bubbles: true })); }
      else [...e.querySelectorAll("button, label, [role=radio]")].find((b: any) => b.textContent.trim() === want).click();
    });
    await editor.save();
    const after = editor.part(HOME);
    const want = structuredClone(before);
    delete want.props.dyn.text_look.weight; // the older place of the weight
    want.look = { headline: { "text.weight": 900 } };
    expect(after, "only the weight differs").toEqual(want);
    await editor.open(HOME, 1280);
    expect(await editor.page.locator(`[data-insp-control="part-headline/style/exact-size"] input`).first().inputValue()).toBe("400");
  }, 90_000);
});
