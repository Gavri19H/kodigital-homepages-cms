// The tick "No specific date" as a rule reads it (l1/no-date.ts): "yes", "no", or nothing at all while its date question was not asked
// or is skipped. While its screen is open and untouched it is not answered yet: "no" begins with a date, or when the screen is left
// (noDateAsked is the one place that says so). The date answer itself stays empty. The ticks are notes of the visit: kept, renewed and dropped with its answers.
import { isConditionGroup, type LgConditionGroup } from "../../../runtime/dependencies";
import type { LgComponentConfig, LgConditional } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { matchShowWhen } from "../cond";
import { NO_DATE_PREFIX } from "../no-date";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type DatePart = LgComponentConfig & { dyn?: { date_look?: { add_no_specific?: boolean } } };

let engine: LgDynEngineApi | undefined;
let starting = false;
const reading = new Set<string>();
const NOTE = "no_date";

/** Only questions that were asked have an entry. */
function ticks(): Record<string, boolean> {
  const notes = engine?.notes?.() ?? {};
  const kept = notes[NOTE];
  return kept && typeof kept === "object" ? kept as Record<string, boolean> : notes[NOTE] = {} as Record<string, boolean>;
}

export function noDateBoot(api: LgDynEngineApi): void {
  engine = api;
  // Only a page that has such a question reads or keeps anything.
  if (!api.config?.sections?.some((_section, i) => dates(i).length)) engine = undefined;
  if (!engine) return;
  // The engine leaves the screen the server drew when this visit is on a later one (l11/client/pack.ts): nobody was asked there.
  starting = true;
  void Promise.resolve().then(() => { starting = false; });
}

/** The tick was set or taken away, or the date was edited. With neither a tick nor a date the question is as open as before:
 *  no answer until its screen is left (noDateAsked). */
export function keepNoDate(field: string | undefined, ticked: boolean, given: boolean): void {
  if (!engine || !field) return;
  if (ticked || given) ticks()[field] = ticked;
  else delete ticks()[field];
}
/** Taking the tick away changes no answer, so nothing else tells the rules. */
export function noDateChanged(): void {
  engine?.recheck?.();
}

const dated = (field: string) => {
  const answer = engine!.answers()[field];
  return answer !== undefined && answer !== null && answer !== "";
};
export function wasNoDate(field: string | undefined): boolean {
  return !!engine && !!field && ticks()[field] === true && !dated(field);
}

function fieldsOf(condition: LgConditional | LgConditionGroup): string[] {
  return isConditionGroup(condition) ? condition.conditions.flatMap(fieldsOf) : [String(condition.when)];
}
/** Shown by its own rule and its screen's (the page config puts a screen's rule on each of its parts). */
function shown(part: DatePart): boolean {
  if (!part.conditional) return true;
  // The page, the clock and the device are the engine's own to judge.
  if (fieldsOf(part.conditional).some(field => field.startsWith("__"))) return true;
  return matchShowWhen(part.conditional, field => field.startsWith("dyn:") ? window.__LG_DYN__.c("ruleValue", field)
    : field.startsWith("answer:") ? window.__LG_DYN__.vars(field as Parameters<LgDynRuntime["vars"]>[0]) : engine!.answers()[field]);
}
const dates = (index: number) => (engine?.config.sections[index]?.components as DatePart[] | undefined ?? [])
  .filter(part => part.type === "DateQuestion" && part.dyn?.date_look?.add_no_specific === true && part.internal_field);

/** The date question was put to the visitor and left without the tick: from now on it is "No". */
export function noDateAsked(left?: number): void {
  if (!engine || starting) return;
  const asked = ticks(), pressed: Array<[string, number]> = [];
  engine.config.sections.forEach((_section, i) => {
    // Going on leaves every screen shown together.
    if (left === undefined ? engine!.sectionEl(i)?.hidden !== false : i !== left) return;
    for (const part of dates(i)) {
      if (asked[part.internal_field!] === undefined && shown(part)) {
        asked[part.internal_field!] = false;
        if (left === undefined) pressed.push([part.internal_field!, i]);
      }
    }
  });
  // Going on may still be held back (a box that must be ticked, a slide, a pop-up, a payment): a screen that is open after the press
  // was not left, and its date is as open as before. screenLeave says the final word.
  if (pressed.length) void Promise.resolve().then(() => {
    const open = pressed.filter(([field, i]) => ticks()[field] === false && !dated(field) && engine!.sectionEl(i)?.hidden === false);
    for (const [field] of open) delete ticks()[field];
    if (open.length) noDateChanged();
  });
}

export function noDateValue(id: string): "yes" | "no" | undefined {
  if (!engine || !id.startsWith(NO_DATE_PREFIX)) return undefined;
  const field = id.slice(NO_DATE_PREFIX.length), ticked = ticks()[field];
  // A date question whose own rule reads its own tick has no answer to give.
  if (ticked === undefined || reading.has(field)) return undefined;
  reading.add(field);
  try {
    if (!engine.config.sections.some((_section, i) => dates(i).some(part => part.internal_field === field && shown(part)))) return undefined;
  } finally {
    reading.delete(field);
  }
  return ticked && !dated(field) ? "yes" : "no";
}
