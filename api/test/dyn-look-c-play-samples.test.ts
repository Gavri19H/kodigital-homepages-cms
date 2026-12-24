// R8-009: Play with sample answers fills the charts and texts that read an answer, also when the question stands on the played screen.
// Expected values: the sample saved under Values, else the example the editor shows for that question (l1/samples.ts). The visitor's page
// never starts with one.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { L1_AREA } from "../src/public/leadgen/dynamic/l1/area";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";

const reads = (id: string) => ({ var: "answer:q_" + id });
const number = (id: string, min: number, max: number, more: Obj = {}): Obj => ({ type: "NumberInputQuestion", question_id: id, internal_field: id + "_value", required: false, answer_type: "number", props: { label: "How many?", min, max }, ...more });
const slider = (id: string, min: number, max: number): Obj => ({ ...number(id, min, max), type: "NumberRangeQuestion", props: { label: "Slide", min, max, step: 1 } });
const line = (id: string, ref: string): Obj => ({ type: "Visual", question_id: id, props: { kind: "line", fill: { mode: "value", seconds: 1, show: "none" }, start: { num: 0 }, end: reads(ref), line: { shape: "ease_out", points: 4, labels: "ends", area: false, gradient: false } } });
const scale = (id: string, ref: string, max: number): Obj => ({ type: "Visual", question_id: id, props: { kind: "scale", fill: { mode: "value", seconds: 1, show: "none" }, start: reads(ref), min: { num: 0 }, max: { num: max }, scale: { zones: [{ upto: max / 2, label: "Low" }, { upto: max, label: "High" }], you_label: "You" } } });
const spoken = (id: string, ref: string): Obj => text(id, "You said {{v:a}}", { dyn: { vars: { spans: { a: reads(ref) } } } });
const pick: Obj = { type: "ButtonAnswerGroup", question_id: "q_pick", internal_field: "pick", required: false, answer_type: "enum",
  choices: [{ label: "First", value: "first", analytics_id: "first" }, { label: "Second", value: "second", analytics_id: "second" }],
  props: { label: "Pick one", dyn: { after_answer: { then: "message_move", delay_ms: 300, messages: { first: { text: "Moving on." }, second: { text: "Moving on." } } } } } };
/** The words the charts and texts draw, the values the questions hold, and what is picked, on the open screen. */
const read = () => {
  const w = globalThis as any, d = w.document, seen = (e: any) => e.getClientRects().length > 0, screen = [...d.querySelectorAll("[data-lg-section]")].find((e: any) => seen(e) && !e.hidden) as any;
  if (!screen || !d.querySelector('#lg-funnel-root[data-lg-ready="1"]')) return null;
  if ([...screen.querySelectorAll('[data-lg-dyn="Visual"] text[visibility="hidden"]')].length) return null; // a chart still filling
  const words = (e: any) => e.innerText.replace(/\s+/g, " ").trim();
  return { screen: screen.getAttribute("data-lg-section-id"), charts: [...screen.querySelectorAll('[data-lg-dyn="Visual"]')].filter(seen).map(words),
    texts: words([...screen.querySelectorAll("p,.lg-text")].find((e: any) => seen(e) && /You said/.test(e.innerText)) ?? { innerText: "" }),
    boxes: Object.fromEntries([...screen.querySelectorAll("[data-lg-question] input")].filter(seen).map((e: any) => [e.closest("[data-lg-question]").getAttribute("data-lg-question"), e.value])), slider: words(screen.querySelector(".lg-range-value") ?? { innerText: "" }),
    picked: [...screen.querySelectorAll('[data-lg-choice][aria-checked="true"],[data-lg-choice].lg-selected')].map(words),
    messages: [...d.querySelectorAll("[data-l2-toast]")].filter((e: any) => e.checkVisibility()).map(words) };
};
type Seen = NonNullable<ReturnType<typeof read>>;

describe("Play with sample answers", () => {
  let both: Both;
  beforeAll(async () => {
    both = await startBoth();
    await both.show([slider("steps", 1000, 20000), pick, scale("q_same", "steps", 20000), next()]);
    for (const [id, components] of [[SEC.b, [line("q_line", "steps"), scale("q_scale", "steps", 20000), spoken("q_said", "steps"), next("q_on_b")]],
      [SEC.c, [number("goal", 40, 200), line("q_goal_line", "goal"), scale("q_goal_scale", "goal", 200), next("q_on_c")]]] as const) {
      const res = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + id, { content_json: { components } });
      expect(res.status, JSON.stringify(res.json)).toBe(200);
    }
    const samples = { "answer:q_steps": 8000, "answer:q_q_pick": "second" };
    both.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, ?, ?)").run(L1_AREA, JSON.stringify({ v: 1, calcs: [], timers: [], samples }));
  }, 120_000);
  afterAll(async () => { await both?.stop(); });
  const play = async (width: (typeof WIDTHS)[number], open: string) => {
    const seen = await both.measure("play", width, read, undefined, false, open) as Seen;
    console.log("C samples", width, JSON.stringify(seen));
    expect(seen.screen).toBe(open);
    return seen;
  };

  it.each(WIDTHS)("a later screen: line chart, scale and text show the sample of the earlier question, %s", async width => {
    const seen = await play(width, SEC.b);
    expect(seen.charts).toHaveLength(2);
    for (const words of seen.charts) expect(words).toMatch(/8,?000/);
    expect(seen.texts).toMatch(/You said 8,?000/);
  }, 120_000);
  it.each(WIDTHS)("question and chart on one screen: the slider holds the sample, the pick is shown, and nothing moves on by itself, %s", async width => {
    const seen = await play(width, SEC.a);
    expect(seen.boxes.steps).toBe("8000");
    expect(seen.slider).toBe("8,000");
    expect(seen.picked).toEqual(["Second"]);
    expect(seen.charts[0]).toMatch(/8,?000/);
    expect(seen.messages).toEqual([]);
  }, 120_000);
  it.each(WIDTHS)("no sample saved: the example the editor shows, in the box and in both charts, %s", async width => {
    const seen = await play(width, SEC.c);
    expect(seen.boxes.goal).toBe("40");
    expect(seen.charts).toHaveLength(2);
    for (const words of seen.charts) expect(words).toMatch(/\b40\b/);
  }, 120_000);
  it("Ask me: nothing is filled in", async () => {
    await both.measure("canvas", 390, () => true, undefined);
    await both.editor.evaluate(() => (globalThis as any).localStorage.setItem("lg-studio-play-answers", "ask"));
    try {
      const seen = await play(390, SEC.c);
      expect(seen.boxes.goal).toBe("");
      for (const words of seen.charts) expect(words).not.toMatch(/\b40\b/);
    } finally { await both.editor.evaluate(() => (globalThis as any).localStorage.removeItem("lg-studio-play-answers")); }
  }, 120_000);
  it.each(WIDTHS)("the visitor's page and Preview start without an answer, %s", async width => {
    for (const where of ["page", "preview"] as const) {
      const seen = await both.measure(where, width, read, undefined) as Seen;
      console.log("C samples", where, width, JSON.stringify(seen));
      expect(seen.picked, where).toEqual([]);
      expect(seen.charts.join(" "), where).not.toMatch(/8,?000/);
    }
    expect(await both.page.evaluate(() => (globalThis as any).document.getElementById("lg-config").textContent)).not.toContain("default_applied");
  }, 120_000);
});
