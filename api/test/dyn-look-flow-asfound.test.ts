// The proof of the action table: each line that names a bench fault is red on the commit where a tester met that fault, whatever
// was repaired since. The older admin is bundled whole from its own commit.
import { describe, expect, it } from "vitest";
import { productOf } from "./helpers/dyn-look-flow-asfound";
import { report, run, statesOf, type State } from "./helpers/dyn-look-flow-engine";
import { TABLE } from "./helpers/dyn-look-flow-table";

/** Bench number → the line, the state that shows it, and the commit that has it. */
const FOUND: [string, string, State, string][] = [
  ["B002", "publish-no-way-on", "done", "794bfe80"], ["B044", "duplicate-screen", "done", "adc461aa"], ["B045", "rename-save-name", "done", "adc461aa"], ["B046", "delete-answer", "done", "adc461aa"],
  ["B050", "theme-as-new", "done", "adc461aa"], ["B052", "delete-template-in-use", "done", "adc461aa"],
  ["B041", "look-typed-then-save", "done", "adc461aa"], ["B128", "theme-look-save", "during", "adc461aa"],
  ["B016", "move-into-foldout", "done", "794bfe80"], ["B147", "add-product", "done", "794bfe80"], ["B142", "progress-in-new-funnel", "done", "794bfe80"], ["B133", "delete-asked-field", "done", "adc461aa"],
];
describe("red where the fault was", () => {
  it.each(FOUND)("%s · %s · %s on %s", async (_, id, state, commit) => {
    const line = TABLE.find(l => l.id === id)!;
    expect(statesOf(line)).toContain(state);
    const faults = await run(line, state, await productOf(commit));
    console.log(faults.map(report).join("\n\n") || "no fault");
    expect(faults.length, "faults named").toBeGreaterThan(0);
  }, 240_000);
});
