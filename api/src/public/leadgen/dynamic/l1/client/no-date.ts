// The tick "No specific date" as a rule reads it (l1/no-date.ts): "yes", "no", or nothing at all while its date question was not asked
// or is skipped. The date answer itself stays empty. The ticks are kept like the visit's answers: in this tab, and with "Remember
// progress" for the days it names.
import { isConditionGroup, type LgConditionGroup } from "../../../runtime/dependencies";
import type { LgComponentConfig, LgConditional } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { readEnv, safeStorage, writeEnv } from "../../l12/client/store";
import { matchShowWhen } from "../cond";
import { NO_DATE_PREFIX } from "../no-date";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type DatePart = LgComponentConfig & { dyn?: { date_look?: { add_no_specific?: boolean } } };
type Kept = { k: string; v: Record<string, boolean> };

let engine: LgDynEngineApi | undefined;
/** Only questions that were asked have an entry. */
let ticks: Record<string, boolean> = {};
const reading = new Set<string>();

const shapeOf = ({ config }: LgDynEngineApi) => config.section_order_hash + ":" + config.content_version;
const daysOf = ({ config }: LgDynEngineApi) =>
  (config as { dyn?: { quote?: { flow?: { remember?: { days?: number } } } } }).dyn?.quote?.flow?.remember;
const keyOf = ({ config }: LgDynEngineApi) => "lgd:nd:" + config.quote_id;
/** A preview keeps no answers either (engine.ts, persist). */
const previewed = () => !!document.getElementById("lg-funnel-root")?.hasAttribute("data-lg-preview");

export function noDateBoot(api: LgDynEngineApi): void {
  ticks = {};
  engine = api;
  // Only a page that has such a question reads or keeps anything.
  if (!api.config?.sections?.some((_section, i) => dates(i).length)) engine = undefined;
  if (!engine || previewed()) return;
  const now = Date.now();
  const kept = readEnv<Kept>(safeStorage("sessionStorage"), keyOf(api), now)
    ?? (daysOf(api) ? readEnv<Kept>(safeStorage("localStorage"), keyOf(api), now) : undefined);
  if (kept?.k === shapeOf(api) && kept.v && typeof kept.v === "object") ticks = { ...kept.v };
}

function keep(field: string, ticked: boolean): void {
  if (!engine || ticks[field] === ticked) return;
  ticks[field] = ticked;
  if (previewed()) return;
  const kept: Kept = { k: shapeOf(engine), v: ticks }, remember = daysOf(engine), day = 86_400_000;
  writeEnv(safeStorage("sessionStorage"), keyOf(engine), kept, Date.now() + 365 * day);
  if (remember) writeEnv(safeStorage("localStorage"), keyOf(engine), kept, Date.now() + (remember.days ?? 30) * day);
}

/** The tick was set or taken away, or a date was given. */
export function keepNoDate(field: string | undefined, ticked: boolean): void {
  if (field) keep(field, ticked);
}

const dated = (field: string) => {
  const answer = engine!.answers()[field];
  return answer !== undefined && answer !== null && answer !== "";
};
export function wasNoDate(field: string | undefined): boolean {
  return !!engine && !!field && ticks[field] === true && !dated(field);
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

/** The date questions on the screen now have been asked. `entered`: the screen that is just being shown. */
export function noDateAsked(entered?: number): void {
  engine?.config.sections.forEach((_section, i) => {
    if (i !== entered && engine!.sectionEl(i)?.hidden !== false) return;
    for (const part of dates(i)) {
      if (ticks[part.internal_field!] === undefined && shown(part)) keep(part.internal_field!, false);
    }
  });
}

export function noDateValue(id: string): "yes" | "no" | undefined {
  if (!engine || !id.startsWith(NO_DATE_PREFIX)) return undefined;
  const field = id.slice(NO_DATE_PREFIX.length);
  // A date question whose own rule reads its own tick has no answer to give.
  if (ticks[field] === undefined || reading.has(field)) return undefined;
  reading.add(field);
  try {
    if (!engine.config.sections.some((_section, i) => dates(i).some(part => part.internal_field === field && shown(part)))) return undefined;
  } finally {
    reading.delete(field);
  }
  return ticks[field] && !dated(field) ? "yes" : "no";
}
