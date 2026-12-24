// Trial only: the own-save proof for half of the 54 "Width in its row" controls (contract X83). The results go to the log.
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const state = mkdtempSync(join(tmpdir(), "p05-"));
copyFileSync(new URL("./fixtures/dyn-look-p05-oldside.json", import.meta.url), join(state, "oldside-fixture.json"));
Object.assign(process.env, { P05_PROOFS: "1", P05_STATE: state, P05_RUN: "widths-0", P05_OWN: "^part-(addon-offer|amount|beforeafter|car|checkout|columns|cycle|divider|email|free-text|grid|headline|iconlist|legal|loading-steps|name|phone|picture|plan-stages|rating|ring-loader|scratch|slides|subheadline|text|timer|yes-no)/style/more-(style|placement)/width-in-its-row$" });
afterAll(() => {
  const file = join(state, "asold-own-widths-0.json");
  if (existsSync(file)) for (const r of JSON.parse(readFileSync(file, "utf8"))) console.log("OWNJSON " + JSON.stringify(r));
});
await import("./dyn-look-p05-asold.test");
