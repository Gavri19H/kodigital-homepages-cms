import { describe, it } from "vitest";
import { C } from "./helpers/dyn-t129-page";
import { demand } from "./helpers/dyn-t450-cases";
import { validateConnectorsArea as read, validateConnectorsForSave as save } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { projectConnectorsArea as project } from "../src/public/leadgen/dynamic/l11/shared/project";

function custom(global = "rose", url = "https://px.example/tag") {
  const rose = structuredClone(C.Rose!);
  rose.pixel.call.global = global;
  rose.pixel.script_url = url;
  return { v: 1, connectors: [rose], secret_answers: [], plan: [
    { moment: "quote_started", cells: [{ key: "rose-start", connector_id: rose.id, event: "Start", rules: {}, fields: [] }] },
  ] };
}
describe("piece 1", () => {
  it("T450.2-21 S0:PIXEL-REFUSED-TWICE Save custom script", () => {
    const old = { ...custom("rose", "https://intranet/tag.js"), plan: [] };
    const issues = save(old), message = issues[0]?.message ?? "";
    demand("Read older script", read(old), "still readable", !read(old).length);
    demand("Save Rose with a single-label address", issues, "one refusal naming Rose and the address in one sentence of ≤12 words",
      issues.length === 1 && /Rose/i.test(message) && /address/i.test(message) &&
      message.trim().split(/\s+/).length <= 12 && !/[.!?]\s+\S/.test(message));
  });
  it("T450.2-24 S0:PIXEL-NAME-DOT Save, reopen and project", () => {
    for (const name of ["rose", "window.myPixel"]) {
      const a = custom(name), issues = save(a), stored = JSON.parse(JSON.stringify(a));
      demand("Save " + name, issues, "valid pixel", !issues.length);
      const plan = project(stored);
      demand("Reopen " + name, [read(stored), plan], "Start and the function in the visitor plan",
        !read(stored).length && JSON.stringify(plan ?? {}).includes("Start") && JSON.stringify(plan ?? {}).includes(name.split(".").pop()!));
    }
    for (const name of ["window.", "window..rose", "window.constructor", "window.__proto__"]) {
      const issues = save(custom(name));
      demand("Save " + name, issues, "invalid function refused", issues.some(i => i.path.endsWith("call.global")));
    }
  });
});
