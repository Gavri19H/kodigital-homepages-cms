import type { LgComponentConfig } from "../../../runtime/state";
import type { VarScope } from "../../client/hooks";
import { GLOBAL_TEXT } from "../../shared/actions";
import type { FieldSource } from "../shared/model";
import { pickTemplate, UNIT_VALUE_FORMAT, visitorUnitValue, type PickFormatContext } from "../shared/picks";

declare const window: Window & {
  [GLOBAL_TEXT]?: { format(value: unknown, formatId: string, ref: string): string };
};

export type Question = LgComponentConfig & { dyn?: { units?: Omit<NonNullable<PickFormatContext["unit"]>, "chosen"> } };

export function pickBrowserTemplate(
  source: Extract<FieldSource, { template: string }>, read: VarScope, question?: (ref: string) => Question | undefined,
): unknown {
  return pickTemplate(source, ({ var: ref, format }) => {
    const value = read(ref);
    if (format === UNIT_VALUE_FORMAT) return visitorUnitValue(value, unitContext(read, question?.(ref)));
    return format && value !== undefined ? window[GLOBAL_TEXT]?.format(value, format, ref) : value;
  });
}

function unitContext(read: VarScope, question?: Question): PickFormatContext["unit"] {
  const unit = question?.dyn?.units;
  if (!unit) return;
  const { base, alt, factor, pair } = unit;
  const field = question.internal_field ?? question.question_key;
  return { base, alt, factor, pair, chosen: read("ready:unit_" + field) === "alt" ? "alt" : "base" };
}

// The Worker has the saved mappings. Capture the visitor's formatting inputs
// alongside the raw pick so different spans can format it independently.
export function serverFormatContext(value: unknown, read: VarScope, question?: Question): PickFormatContext {
  const context: PickFormatContext = { locale: document.documentElement.lang || globalThis.navigator?.language || "en-US" };
  const currency = read("ready:currency");
  if (typeof currency === "string") context.currency = currency;
  if (question?.choices) {
    const selected = new Set(Array.isArray(value) ? value : [value]);
    context.choices = question.choices.filter(choice => selected.has(choice.value)).map(({ value, label }) => ({ value, label }));
  }
  const unit = question?.dyn?.units;
  if (unit) {
    const { base, alt, factor, pair } = unit;
    const field = question.internal_field ?? question.question_key;
    context.unit = { base, alt, factor, pair, chosen: read("ready:unit_" + field) === "alt" ? "alt" : "base" };
  }
  return context;
}
