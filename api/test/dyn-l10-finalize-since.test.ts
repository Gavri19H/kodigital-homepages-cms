import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { finalizeSince } from "../src/public/leadgen/dynamic/l10/server/finalize";

// S0-0357: the release sets the value. Red until then, on purpose: without it the job that finishes purchases does nothing.
it("wrangler.toml [vars] says from when the minute job finishes purchases", () => {
  const vars = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8").split(/^\[vars\][^\n]*$/m)[1]?.split(/^\[/m)[0] ?? "";
  const value = /^DYN_FINALIZE_SINCE\s*=\s*"([^"]*)"/m.exec(vars)?.[1];
  expect(finalizeSince(value), "DYN_FINALIZE_SINCE is missing or not an ISO time with its zone").toBeInstanceOf(Date);
});
