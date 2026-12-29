import type { Plugin } from "vite";

// vitest.config.ts imports this module before it reads GITHUB_ACTIONS.
// Normalize once for the config and existing per-test limits. A child process
// can then deliberately unset GITHUB_ACTIONS, as the limits test does.
export function onGitHub() {
  const env = process.env;
  if (env.LG_AS_GITHUB === "1" && !env.LG_GITHUB_NORMALIZED) {
    env.GITHUB_ACTIONS = "true";
    env.LG_GITHUB_NORMALIZED = "1";
  }
  return env.GITHUB_ACTIONS === "true";
}
onGitHub();

/** GitHub's machines are up to three times slower than a Mac now and then. There a test or a hook gets three times the time it
 *  names before it counts as hanging. What a test asks of the page, and how long it waits for one thing, stays as written. */
export const SLOWER = 3;
const TESTS = ["it", "test"], HOOKS = ["beforeAll", "beforeEach", "afterAll", "afterEach"];

const more = (args: any[]) => args.map((a, i) => i > 0 && typeof a === "number" ? a * SLOWER
  : i > 0 && a && typeof a === "object" && !Array.isArray(a) && typeof a.timeout === "number" ? { ...a, timeout: a.timeout * SLOWER } : a);

/** it, it.skip, it.each(cases)(name, run, limit) …: the limit of whatever is called in the end. */
export function slower(call: any): any {
  return new Proxy(call, {
    apply(target, self, args) {
      const named = typeof args[0] === "string" || typeof args[0] === "function", out = Reflect.apply(target, self, named ? more(args) : args);
      return typeof out === "function" ? slower(out) : out;
    },
    get(target, key) { const v = Reflect.get(target, key); return typeof v === "function" && key !== "extend" ? slower(v) : v; },
  });
}

/** `import { it } from "vitest"` of a test file hands the file the same `it` with the longer limit; no line moves. */
export function longerLimits(source: string): string {
  return source.replace(/import\s*\{([^}]*)\}\s*from\s*(["'])vitest\2;?/g, (whole, names: string) => {
    const own: string[] = [], list = names.split(",").map(part => {
      const m = /^(\s*)(\w+)(?:\s+as\s+(\w+))?(\s*)$/.exec(part);
      if (!m || ![...TESTS, ...HOOKS].includes(m[2]!)) return part;
      const name = m[3] ?? m[2]!;
      own.push(`${name} = (globalThis.__LG_SLOWER__ ?? ((x) => x))(__${name})`);
      return `${m[1]}${m[2]} as __${name}${m[4]}`;
    });
    return own.length ? `import {${list.join(",")}} from "vitest"; const ${own.join(", ")};` : whole;
  });
}

export const githubLimits: Plugin = {
  name: "github-limits", enforce: "pre",
  transform(code, id) { return /\/api\/test\/[^?]*\.ts$/.test(id) && code.includes("vitest") && !id.endsWith("/github-limits.ts") ? { code: longerLimits(code), map: null } : null; },
};
