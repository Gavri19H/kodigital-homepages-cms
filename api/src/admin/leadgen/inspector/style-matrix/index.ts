import * as actions from "./buttons";
import * as copy from "./text";
import * as answers from "./answers-fields";
import * as screens from "./screen-theme";
import * as charts from "./dynamic-charts";
export * from "./model";

export const FAMILIES = [
  { name: "buttons", rows: actions.buttons, done: actions.DONE },
  { name: "text", rows: copy.text, done: copy.DONE },
  { name: "answers-fields", rows: answers.answersFields, done: answers.DONE },
  { name: "screen-theme", rows: screens.screenTheme, done: screens.DONE },
  { name: "dynamic-charts", rows: charts.dynamicCharts, done: charts.DONE },
] as const;
export const STYLE_MATRIX = FAMILIES.flatMap(family => family.rows);
export const DONE = FAMILIES.filter(family => family.done).map(family => family.name);
