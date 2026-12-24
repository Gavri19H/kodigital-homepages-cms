// Trial only: the own-save proof for half of the 54 "Width in its row" controls (contract X83). The results go to the log.
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const state = mkdtempSync(join(tmpdir(), "p05-"));
copyFileSync(new URL("./fixtures/dyn-look-p05-oldside.json", import.meta.url), join(state, "oldside-fixture.json"));
Object.assign(process.env, { P05_PROOFS: "1", P05_STATE: state, P05_RUN: "widths-1", P05_OWN: "^part-(address|bars-chart|button|card|choice|contact|date|dropdown|foldout|get-app|group|highlight|in-page-progress|line-chart|multi-select|number|picture-answers|plan-cards|question-group|reviews|scale|slider|story|table|tick-box|trust|zip)/style/more-(style|placement)/width-in-its-row$" });
afterAll(() => {
  const file = join(state, "asold-own-widths-1.json");
  if (existsSync(file)) for (const r of JSON.parse(readFileSync(file, "utf8"))) console.log("OWNJSON " + JSON.stringify(r));
});
await import("./dyn-look-p05-asold.test");
