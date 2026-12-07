import { registerDynVariableSource, type DynVariableSource } from "../registry";
import { readL1Settings } from "./area";
import { formatValue } from "./formats";

const exampleFormat = { locale: "en-US" };

export const l1VariableSource: DynVariableSource = {
  lane: "l1",
  async list({ db, quoteId }) {
    // The sample reader imports admin question fields, which in turn load the lane registry.
    const { readVariableSamples } = await import("./samples");
    const settings = await readL1Settings(db, quoteId);
    const { answers, ready, calculation } = await readVariableSamples(db, quoteId, settings, Date.now());
    const timers = settings.timers.map(timer => ({
      id: `timer:${timer.id}`,
      label: timer.label,
      group: "Timers",
      valueType: "number" as const,
      example: formatValue(timer.seconds, "mmss", exampleFormat),
    }));
    const calculations = settings.calcs.map(calc => {
      const { valueType, text } = calculation(calc.id);
      return { id: `calc:${calc.id}`, label: calc.label, group: "Calculations", valueType, example: text };
    });
    return [...answers, ...ready, ...calculations, ...timers].map(({ id, label, group, valueType, example }) => ({
      id, label, group, valueType, example,
    }));
  },
};

export function registerL1Source(): void {
  registerDynVariableSource(l1VariableSource);
}
