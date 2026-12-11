// Step 17: Play › "Use sample answers" must feed the live answers. The played document starts with no answers, so
// parts that read answers (line chart, scale) stayed empty until real taps. seedPlayAnswers runs inside the played
// document, embedded by source exactly as Play's assemble() does (embedFn), and records each sample answer through
// the engine's recordAnswer. Real data: the walk s18 screen (line chart + its questions) and the samples the Step 17
// drive used (currentWeightKg 92 / goalWeightKg 74); the ref names come from the real l1 answerRefNames.
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { embedFn } from "../src/admin/leadgen/embed-fn";
import { seedPlayAnswers, type PlayRefQuestion } from "../src/admin/leadgen/studio/play";
import { answerRefNames } from "../src/public/leadgen/dynamic/l1/answer-key";
import screens from "./fixtures/dyn-g-t10-walk-screens.json";

type Hooks = { boot(api: unknown): void; screenEnter(index: number, section: unknown, el: unknown): void };
type Recorded = [string, unknown, string, unknown];

// The played screen: walk s18 (its line chart reads the weight answers asked on earlier screens).
const played = { section_public_id: "s18", components: structuredClone(screens.s18.components) };
// Questions on the funnel's other (unplayed) screens, as Play collects them from the funnel preview.
const others: PlayRefQuestion[] = [
  { question_id: "mxdwpvs3_d4dk", internal_field: "currentWeightKg" },
  { question_key: "goal", question_id: "q mxdwpvrh", internal_field: "goalWeightKg" },
];
const samples = { currentWeightKg: "92", goalWeightKg: "74" };

function play(opts: { refNames?: boolean; recordAnswer?: boolean; have?: Record<string, unknown>; components?: unknown[] } = {}) {
  const registered: [string, Hooks][] = [];
  const runtime = { register: (lane: string, hooks: Hooks) => registered.push([lane, hooks]),
    ...(opts.refNames !== false && { answerRefNames }) };
  // The played document's global object (window) carries the runtime.
  const window = { __LG_DYN__: runtime };
  const seed = runInNewContext(embedFn(seedPlayAnswers), window) as typeof seedPlayAnswers;
  const recorded: Recorded[] = [];
  const answers: Record<string, unknown> = { ...opts.have };
  const api = {
    config: { sections: [{ ...played, components: opts.components ?? played.components }] },
    answers: () => answers,
    ...(opts.recordAnswer !== false && { recordAnswer: (field: string, value: unknown, questionId: string, host: unknown) => {
      recorded.push([field, value, questionId, host]);
      answers[field] = value;
    } }),
  };
  return { seed, registered, recorded, api, window };
}

it("records each sample answer and its ref names once the first screen enters, through the engine's recordAnswer", () => {
  const ui = play();
  ui.seed(samples, others);
  expect(ui.registered.map(([lane]) => lane)).toEqual(["play-samples"]);
  const hooks = ui.registered[0]![1];
  hooks.boot(ui.api);
  expect(ui.recorded).toEqual([]);
  const el = { screen: 0 };
  hooks.screenEnter(0, played, el);
  expect(ui.recorded).toEqual([
    ["currentWeightKg", "92", "", el], ...answerRefNames(others[0]!).map(name => [name, "92", "", el]),
    ["goalWeightKg", "74", "", el], ...answerRefNames(others[1]!).map(name => [name, "74", "", el]),
  ]);
  expect(answerRefNames(others[0]!)).toEqual(["q_mxdwpvs3_d4dk"]);
  hooks.screenEnter(1, played, el);
  expect(ui.recorded).toHaveLength(5);
  hooks.boot(ui.api); // a replay of the frame seeds again
  hooks.screenEnter(0, played, el);
  expect(ui.recorded).toHaveLength(5); // every answer is now present: nothing is recorded twice
});

it("leaves the questions on the played screens to the person playing, and keeps answers already present", () => {
  const ui = play({ have: { goalWeightKg: "80" },
    components: [...played.components, { type: "NumberRangeQuestion", question_id: "w", internal_field: "currentWeightKg" }] });
  ui.seed(samples, others);
  const hooks = ui.registered[0]![1];
  hooks.boot(ui.api);
  hooks.screenEnter(0, played, {});
  expect(ui.recorded).toEqual([]);
});

it("names a plain question id without the account pack, and does nothing without a runtime or recordAnswer", () => {
  const ui = play({ refNames: false });
  ui.seed(samples, others);
  const hooks = ui.registered[0]![1];
  hooks.boot(ui.api);
  hooks.screenEnter(0, played, {});
  expect(ui.recorded.map(([field]) => field)).toEqual(["currentWeightKg", "q_mxdwpvs3_d4dk", "goalWeightKg", "goal"]);
  const none = play({ recordAnswer: false });
  none.seed(samples, others);
  none.registered[0]![1].boot(none.api);
  expect(() => none.registered[0]![1].screenEnter(0, played, {})).not.toThrow();
  const bare = runInNewContext(embedFn(seedPlayAnswers), {}) as typeof seedPlayAnswers;
  expect(() => bare(samples, others)).not.toThrow();
  vi.restoreAllMocks();
});
