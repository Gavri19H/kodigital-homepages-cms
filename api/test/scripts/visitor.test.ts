import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { closePages, measureDocs, WIDTHS } from "../helpers/dyn-look-p05-draw";
import { list, mine, share } from "./list";
import { draw, groups, halves, jobOf, judge, judgeRow, open, readParts, rootsOf, RULE_COUNT, settings, split, type Job } from "./rules";
import { cases } from "./table";

beforeAll(open, 200_000);
afterAll(closePages);

/** P2 (28.B): every design setting of the parts, every choice, on the visitor page at both widths. */
it("the visitor page shows what each design setting says", async () => {
  const out = list("visitor"), looks = settings.filter(r => r.kind === "look"), notes: string[] = [];
  const miss = (setting: string, why: string, value: unknown = null, width: number | null = null, start: unknown = null) => out.add({ setting, start, value, width, place: "page", expected: null, got: null, line: "28.B P2", answer: "NOT CHECKED", why });
  try {
    const jobs: Job[] = [];
    for (const r of mine(looks)) { const j = jobOf(r); if (typeof j === "string") miss(r.control, j); else jobs.push(j); }
    // The table's own cases: the start value, then the value, as they stand.
    for (const row of mine(cases("page"))) {
      const r = settings.find(s => s.control === row.setting);
      const j = r ? jobOf(r, () => [{ name: "case", look: { ...(row.with ?? {}), ...(row.start as object ?? {}), ...(row.value as object) } }]) : "no such setting in the map";
      if (typeof j === "string") miss(row.setting, j, row.value, row.width ?? null, row.start); else jobs.push({ ...j, row });
    }
    // What is no design value: one line per kind, with its number (in the first part only).
    if (share().part === 1) {
      const kinds: Record<string, number> = {};
      for (const r of settings) if (r.kind !== "look") { const k = `${r.kind || "no kind in the map"}, stored as ${r.binding.kind || "nothing"}`; kinds[k] = (kinds[k] ?? 0) + 1; }
      for (const [k, n] of Object.entries(kinds)) miss(`${n} settings: ${k}`, "no design value: the editor and action scripts");
    }
    for (const batch of groups(jobs)) {
      await halves(batch, async batch => {
        const { page } = (await draw(batch)).docs;
        const drawn = await measureDocs(rootsOf(batch), { page }, readParts as never);
        for (const width of WIDTHS) split(batch, drawn[`page ${width}`]!).forEach((d, k) => {
          const j = batch[k]!; if (j.row?.width && j.row.width !== width) return;
          if (j.row) { // `see` must be `expected` on one of the setting's elements
            const seen = judgeRow(j, d);
            out.add({ setting: j.r.control, start: j.row.start ?? null, value: j.row.value, width, place: "page", expected: j.row.expected, got: seen, line: j.row.line, answer: seen.includes(String(j.row.expected)) ? "RIGHT" : "WRONG", why: seen.includes(String(j.row.expected)) ? "" : `case: ${j.row.see}` });
          } else judge(j, d, width).forEach((v, n) => out.add({ setting: j.r.control, start: null, value: j.values[n]!.name, width, place: "page", ...v }));
        });
      }, (j, why) => { notes.push(why); miss(j.r.control, "the screen could not be drawn: " + why); });
    }
  } finally {
    const others = settings.length - looks.length;
    out.end([`${RULE_COUNT} rules, ${looks.length} design settings; ${others} settings of the parts are no design value (editor and action scripts)`, ...notes].join(" | "));
  }
  expect(out.found.length).toBeGreaterThan(0);
}, 600_000);
