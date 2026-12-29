// REQUESTS 3384, 3409: a named choice and an exact number of a part that are one stored value. After any steps the size
// given last is stored, and the box and the names show it. The steps are crew C's list (STEPS-named-and-exact.md). The
// real editor in Chromium, the real routes and database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 600_000, OTHER = 27, ODD = 23;
const data = JSON.parse(inspectorBootstrapJson()) as Obj;
const PAIRS = data.pairs as { name: string; exact: string; role: string; key: string; px: Record<string, number> }[];
const at = (part: Obj, path: string) => path.split(".").reduce<any>((o, k) => o?.[k], part);
/** first, last: the first and the last named choice; opened: the number it was opened with, typed; reset: the theme's. */
type Step = "first" | "last" | "opened" | "other" | "empty" | "reset" | "leave";
const STEPS: Step[][] = [
  ["first"], ["last"], ["other"], ["empty"], ["reset"],
  ["first", "opened"], ["last", "opened"], ["reset", "opened"], ["empty", "opened"], ["other", "opened"],
  ["reset", "first"], ["reset", "last"], ["empty", "last"], ["other", "first"], ["first", "other"], ["last", "first"],
  ["first", "reset"], ["other", "reset"], ["last", "empty"],
  ["last", "leave", "opened"], ["reset", "leave", "last"], ["other", "leave", "first"], ["first", "leave", "empty"], ["last", "leave"],
];
// Every pair, start and step list takes half an hour: LOOKS_ALL_STEPS=1. Otherwise one pair has them all, the others these.
const SHORT = ["last > opened", "reset > opened", "other > first", "first > other", "other > reset", "last > leave > opened"];
const all = (entry: string) => entry === "part-headline" || process.env.LOOKS_ALL_STEPS === "1";
describe.skipIf(!hasSqlite)("a named choice and an exact number that are one value", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });
  const control = (id: string) => editor.page.locator(`[data-insp-control="${id}"]`).first();
  const go = async (qid: string) => {
    await editor.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().evaluate(el => (el as any).click());
    await editor.page.waitForTimeout(100);
  };

  it("knows the pairs", () => {
    expect(PAIRS.map(pair => pair.name).sort()).toEqual([
      "part-choice/style/corners", "part-headline/style/size", "part-multi-select/style/corners", "part-picture-answers/style/corners",
      "part-picture/style/corners", "part-email/style/corners", "part-subheadline/style/size", "part-trust/style/size",
      "part-email/style/border", "part-free-text/style/border", // a name and its exact colour
    ].sort());
  });

  // The two pairs with a colour are pressed in dyn-look-b5-theme-then-colour.test.ts: a colour is picked from a list, not typed.
  describe.each(PAIRS.filter(pair => Object.values(pair.px).every(px => typeof px === "number")).map(pair => [pair.name, pair] as const))("%s", (_name, pair) => {
    const entry = pair.name.split("/")[0]!, names = Object.keys(pair.px), name = data.bindings[pair.name] as Obj, exact = data.bindings[pair.exact] as Obj;
    const LAST = pair.px[names.at(-1)!]!;
    const put = (part: Obj, path: string, value: unknown) => { const keys = path.split("."), leaf = keys.pop()!; keys.reduce<Obj>((o, k) => (o[k] ??= {}) as Obj, part)[leaf] = value; };
    /** The part with `value` stored as its look (or nothing), without the two older fields; "old": in those two. */
    const start = (whole: Obj, value: number | undefined, old: boolean) => {
      const part = structuredClone(whole);
      for (const path of [name.path, exact.path] as string[]) { const keys = path.split("."), leaf = keys.pop()!, home = at(part, keys.join(".")); if (home) delete home[leaf]; }
      delete part.look;
      if (old) {
        put(part, name.path, (name.valueMap as Obj[]).find(o => o.option === names.at(-1))!.stored);
        put(part, exact.path, value);
      } else if (value !== undefined) part.look = { [pair.role]: { [pair.key]: value } };
      return part;
    };
    /** What is drawn: the look, else the exact number, else the named one. */
    const stored = (part: Obj) => (part.look?.[pair.role]?.[pair.key] ?? at(part, exact.path)
      ?? pair.px[(name.valueMap as Obj[]).find(o => o.stored === at(part, name.path))?.option]) as number | undefined;
    async function run(value: number | undefined, steps: Step[], old: boolean) {
      // An emptied box leaves the name that is on; stored as a look there is only one value, so nothing is left.
      const look = value !== undefined && !old;
      let want = value, named = old ? LAST : undefined;
      await editor.open(entry, 1280);
      const qid = editor.part(entry).question_id as string;
      for (const step of steps) {
        if (step === "leave") {
          const next = await editor.page.locator('[data-outline-qid^="q_allparts_next"]').first().getAttribute("data-outline-qid");
          await go(next!); await go(qid);
          continue;
        }
        const option = step === "first" ? names[0]! : step === "last" ? names.at(-1)! : step === "reset" ? name.absentOption as string : undefined;
        if (option !== undefined) await control(pair.name).locator(`[data-insp-option="${option}"]`).first().evaluate(el => (el as any).click());
        else await control(pair.exact).locator("[data-insp-input]").first().evaluate((el: any, v) => {
          el.value = v;
          for (const n of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(n, { bubbles: true }));
        }, step === "opened" ? String(value ?? "") : step === "other" ? String(OTHER) : "");
        if (option !== undefined) named = pair.px[option];
        want = step === "opened" ? value : step === "other" ? OTHER : step === "empty" ? look ? undefined : named : named;
        await editor.page.waitForTimeout(20);
      }
      const marked = control(pair.name).locator('[data-insp-option][aria-pressed="true"]').first();
      const shown = { box: await control(pair.exact).locator("[data-insp-input]").first().inputValue(),
        name: await marked.getAttribute("data-insp-option", { timeout: process.env.GITHUB_ACTIONS === "true" ? 1000 : 200 }).catch(async cause => {
          if (cause.name === "TimeoutError" && !await marked.count()) return null;
          throw cause;
        }) };
      if (await editor.page.locator("#lg-section-save").isEnabled()) {
        try { await editor.save(); }
        catch (cause) {
          throw new Error(`expected Save to store ${want}, saw ${JSON.stringify(shown)}. ${cause}`, { cause });
        }
      }
      return { want, got: stored(editor.part(entry)), shown };
    }
    it.each(([["an odd number", ODD], ["the last name's number", pair.px[names.at(-1)!]!], ["the first name's number", pair.px[names[0]!]!], ["nothing", undefined],
      ["the older fields, a name and a number", ODD]] as [string, number | undefined][])
      .filter(([, value]) => all(entry) || value === ODD))(
      "opened with %s", { timeout: TIMEOUT }, async (from, value) => {
        const kept = editor.part(entry), wrong: string[] = [], old = from.startsWith("the older"), look = value !== undefined && !old;
        // Badges and logos have no text size; a line of trust text has.
        const whole = entry === "part-trust" ? { type: "TextBlock", question_id: kept.question_id, props: { text: "Details checked", role: "reassurance" } } : kept;
        try {
          for (const steps of all(entry) ? STEPS : STEPS.filter(one => SHORT.includes(one.join(" > ")))) {
            if (value === undefined && steps.includes("opened")) continue;
            editor.setPart(entry, start(whole, value, old));
            const label = `${pair.name} opened with ${from}, ${steps.join(" > ")}`;
            const { want, got, shown } = await run(value, steps, old).catch(cause => {
              throw new Error(wrong[0] ?? `${label}: expected the controls and saved value, saw ${cause}`, { cause });
            });
            if (got !== want) wrong.push(`${label}: stored ${got}, wanted ${want}`);
            if (look && shown.box !== String(want ?? "")) wrong.push(`${label}: the box shows "${shown.box}", wanted "${want ?? ""}"`);
            const on = want === undefined ? name.absentOption : names.find(n => pair.px[n] === want) ?? null;
            if (look && shown.name !== on) wrong.push(`${label}: "${shown.name}" is marked, wanted "${on}"`);
          }
        } finally { editor.setPart(entry, kept); }
        if (wrong.length) throw new Error(wrong[0]);
      });
  });
});
