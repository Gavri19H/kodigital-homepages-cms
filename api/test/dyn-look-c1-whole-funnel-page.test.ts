// Trial only: U015 and U346 pressed in the editor and measured on the visitor's page (test/helpers/p05-own/views.ts wholeFunnel).
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const state = mkdtempSync(join(tmpdir(), "p05-"));
copyFileSync(new URL("./fixtures/dyn-look-p05-oldside.json", import.meta.url), join(state, "oldside-fixture.json"));
Object.assign(process.env, { P05_PROOFS: "1", P05_STATE: state, P05_RUN: "whole-funnel", P05_OWN: "^part-(popup|answer-toast)/style/(look-for-the-whole-funnel|more-placement/pull-up-over-the-part-above)$" });
await import("./dyn-look-p05-asold.test");
