import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { closePages, measureDocs, WIDTHS } from "../helpers/dyn-look-p05-draw";
import { list, mine } from "./list";
import { alike, draw, groups, halves, jobOf, judge, keyOf, open, readParts, rootsOf, settings, shown, split, type Job } from "./rules";

beforeAll(open, 200_000);
afterAll(closePages);

/** P3 (28.B): the same setting with the same value in the editor's canvas, Play and Preview: each place by the rules, then beside the page. */
it("canvas, Play and Preview show what the page shows", async () => {
  const out = list("places"), notes: string[] = [], line = "28.A A4";
  const miss = (setting: string, place: string, why: string, value: unknown = null, width: number | null = null) => out.add({ setting, start: null, value, width, place, expected: null, got: null, line, answer: "NOT CHECKED", why });
  try {
    const jobs: Job[] = [];
    for (const r of mine(settings.filter(s => s.kind === "look"))) {
      // Every choice is judged on the page; here the first and the last one of each setting.
      const j = jobOf(r, v => v.length > 1 ? [v[0]!, v.at(-1)!] : v);
      if (typeof j === "string") miss(r.control, "all", j); else jobs.push(j);
    }
    for (const batch of groups(jobs)) {
      await halves(batch, async batch => {
        const { docs, why } = await draw(batch);
        if (why) { for (const j of batch) for (const place of ["canvas", "play", "preview"]) miss(j.r.control, place, "this place can't be drawn with the example offer: " + why); return; }
        const drawn = await measureDocs(rootsOf(batch), docs, readParts as never);
        for (const width of WIDTHS) {
          const page = split(batch, drawn[`page ${width}`]!);
          for (const place of ["canvas", "play", "preview"] as const) split(batch, drawn[`${place} ${width}`]!).forEach((d, k) => {
            const j = batch[k]!, key = keyOf(j.r), onPage = judge(j, page[k]!, width), here = judge(j, d, width);
            here.forEach((v, n) => {
              const value = j.values[n]!.name, add = (x: Partial<typeof v>) => out.add({ setting: j.r.control, start: null, value, width, place, ...v, ...x });
              if (/^state/.test(key) && place !== "play") return add({ answer: "NOT CHECKED", why: "no answer can be picked in a still drawing" });
              if (j.r.entry === "part-car") return add({ answer: "NOT CHECKED", why: "the test stand gives the car list to the visitor page only" });
              if (/^motion/.test(key) && place !== "play") return add({ answer: "NOT CHECKED", why: "nothing moves in a still drawing" });
              if (v.answer === "NOT CHECKED" || !page[k]![n + 1]) return add(v.answer === "NOT CHECKED" ? {} : { answer: "NOT CHECKED", why: "not drawn on the page, nothing to compare with" });
              // Wrong on the page too is the visitor script's flag; here only what this place does otherwise.
              const a = shown(page[k]![n + 1]!, key), b = shown(d[n + 1]!, key);
              if (v.answer === "WRONG" && onPage[n]!.answer === "RIGHT") return add({ why: `right on the page, here ${v.why}` });
              if (v.answer === "WRONG") return add({ answer: "NOT CHECKED", why: "flagged on the page too: see the visitor script" });
              if (!/^motion/.test(key) && !alike(key, page[k]![n + 1]!, d[n + 1]!)) return add({ answer: "WRONG", why: `other than the page: ${key}`, expected: a.slice(0, 4), got: b.slice(0, 4), line });
              return add({ answer: "RIGHT", why: "", line });
            });
          });
        }
      }, (j, why) => { notes.push(why); miss(j.r.control, "all", "the screen could not be drawn: " + why); });
    }
  } finally { out.end(notes.join(" | ")); }
  expect(out.found.length).toBeGreaterThan(0);
}, 600_000);
