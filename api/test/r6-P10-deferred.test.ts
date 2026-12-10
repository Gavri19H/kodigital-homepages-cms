import { buildSync } from "esbuild";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const script = (name: string) => buildSync({
  entryPoints: ["src/public/leadgen/dynamic/" + name + "/client/pack.ts"], bundle: true, write: false,
  format: "iife", platform: "browser", target: "es2019",
}).outputFiles[0]!.text;
describe("deferred chart registration", () => {
  it.each(["first", "later"])("hydrates each Visual once when the optional pack arrives %s", order => {
    const base = script("l6"), optional = script("r6-p10");
    const hooks: { renderComponent?(comp: object, host: object): boolean }[] = [];
    const context = { window: { __LG_DYN__: {
      register: (_name: string, h: typeof hooks[number]) => hooks.push(h),
    } } };
    const component = { type: "Visual", question_id: "q_mxdxbxtn_48sk", props: { kind: "bars" }, dyn: { chart: { bar_seconds: 1 } } };
    if (order === "first") runInNewContext(optional, context);
    runInNewContext(base, context);
    const count = (part: object) => hooks.filter(h => h.renderComponent?.(part, {})).length;
    if (order === "later") {
      expect(count(component)).toBe(0);
      runInNewContext(optional, context);
    }
    expect(count(component)).toBe(1);
    expect(count({ ...component, dyn: undefined })).toBe(1);
  });
});
