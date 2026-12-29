import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

const api = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(api, path), "utf8");
const workflow = () => read("../.github/workflows/tests-shards.yml");

describe("piece 1", () => {
  // The subject here is the other test's finder. The actual reloads are in T147.1.
  for (const width of [390, 1280]) it(`T457.1-1 S0:T147-SHADOW-FINDER reload Shadow Medium ${width}`, () => {
    const src = read("test/dyn-t147-save-after.test.ts");
    const reload = src.split("function reloaded(")[1]?.split("\n}")[0] ?? "";
    expect(reload, "Reload card → no Shadow read, expected the saved preset").toMatch(/shadow/i);
    expect(reload, "Reload card → waits only for hidden buttons, expected visible list or buttons showing Medium")
      .not.toMatch(/show\(p, shadow\.locator\(["']button["']\)\);\s*same\(/);
    expect(reload, "Reload card → lost Medium check").toContain('"Medium"');
  });

  it("T457.1-3 S0:TEST-FILES-UNDEFINED release tree", () => {
    const tree = spawnSync("git", ["ls-files", "--", "undefined/"], { cwd: api, encoding: "utf8" });
    expect(tree.status, tree.stderr).toBe(0);
    expect(tree.stdout.split("\n")[0], "Release index → generated report, expected no api/undefined files").toBe("");
  });

  it("T457.6-17 P01:OL-22 shard header agrees with deploy", () => {
    expect(read("../.github/workflows/deploy.yml")).toContain("uses: ./.github/workflows/tests-shards.yml");
    expect(workflow().split("\non:")[0], "Read shard header → claims future reuse, expected current deploy caller")
      .not.toMatch(/deploy\.yml is untouched|reuse .* later/i);
  });


  it("T457.1-2 S0:TESTUI-23JS served script in every browser spec", async () => {
    const { LEADGEN_TEMPLATE_VERSION: version } = await import("../src/cache/cache-keys");
    const stale: string[] = [];
    for (const name of readdirSync(join(api, "test-ui"), { recursive: true, encoding: "utf8" })) {
      if (!name.endsWith(".ts")) continue;
      const body = read("test-ui/" + name);
      for (const hit of body.matchAll(/\/lg\/runtime\/(\d+)\.js/g))
        if (Number(hit[1]) !== version) stale.push(name + " → " + hit[0]);
    }
    expect(stale.join(", "), "Load visitor → expected served /lg/runtime/" + version + ".js").toBe("");
  });

  it("T457.5-13 P01:R8-097 PAY-01 attaches the same auction before signing", () => {
    const pay = read("test-ui/dyn-l8.spec.ts").split('test("PAY-01')[1]?.split("\ntest(")[0] ?? "";
    const first = pay.indexOf("/test-link");
    expect(first, "PAY-01 → missing signed POST").toBeGreaterThan(0);
    const setup = pay.slice(0, first).replace(/^[ \t]*\/\/.*$/gm, "");
    expect(setup.includes("auction.public_id") && /await\s+attachCheckout\(\s*request,\s*quote,\s*(?:source|\{\s*auction:\s*auction.public_id)/.test(setup),
      "Make a test link → auction Checkout absent before POST, expected attached to this quote").toBe(true);
  });

  it("T457.6-16 P01:R7-232 W0 copy required during shard run", () => {
    const job = workflow().split(/name: Tests \(shard /);
    const guard = /(?:^|\s)REQUIRE_LIVE_COPY(?:=|:\s*)["']?1["']?(?:\s|$)/m;
    const beforeRun = job.join("").split(/(?:pnpm|npx).*vitest.*--shard/)[0]!.replace(/^\s*#.*$/gm, "");
    expect(guard.test(beforeRun), "Run shards without W0 → suites may skip, expected REQUIRE_LIVE_COPY=1").toBe(true);
    for (const file of ["inspector-engine-ext-conformance", "fbc-1-w0f-6-live-lock"]) {
      const code = read("test/" + file + ".test.ts");
      if (code.includes("skipIf")) expect(code).toContain("REQUIRE_LIVE_COPY");
    }
  });

  it("T457.6-15 P01:R6A-27 committed CI inputs", () => {
    const files = spawnSync("git", ["ls-files"], { cwd: api, encoding: "utf8" });
    expect(files.status, files.stderr).toBe(0);
    const paths = files.stdout.split("\n");
    const missing = ["sections.json", "MANIFEST.json"].filter(name =>
      !paths.some(path => /fixture|redacted|live-copy|corpus/i.test(path) && path.endsWith("/" + name) && read(path).length > 2));
    const listed = read("test/known-skip.txt").split("\n").filter(line =>
      /^test\//.test(line) && /corpus missing|live-copy|copy of interface|missing .*folder/i.test(line));
    expect([...missing, ...listed].join(" | "), "Clean checkout → missing fixtures or listed local skips, expected redacted W0 and corpus inputs").toBe("");
  });

  it("T457.7-21 P01:R7-322 checkout helper boundaries", () => {
    const bad = ["offer", "pack-memory"].flatMap(file =>
      read("src/public/leadgen/dynamic/l9/client/" + file + ".ts").split("\n")
        .filter(line => /^import .*\/l12\//.test(line)).map(line => file + ": " + line));
    const rulings = readdirSync(join(api, "../docs"), { recursive: true, encoding: "utf8" })
      .filter(name => name.endsWith(".md")).some(name =>
        /(?:R7-322|L9.{1,40}L12).{0,120}(?:ratified|approved by conductor|conductor approved)/i.test(read("../docs/" + name)));
    expect(rulings ? "" : bad.join(" | "), "Open checkout → direct L12 imports, expected shared helpers or recorded approval").toBe("");
  });


  it("T457.6-14 P01:OM2-08 listed look skip must close the gate", () => {
    const root = mkdtempSync(join(api, ".t457-"));
    try {
      for (const dir of ["test", ".vitest-reports", "scripts/ci"]) mkdirSync(join(root, dir), { recursive: true });
      const write = (path: string, body: string) => writeFileSync(join(root, path), body);
      write("scripts/ci/test-pieces.json", '{"split":{}}');
      write("test/known-red.txt", "");
      const script = "scripts/ci/known-red.mjs";
      const count = Number(/shardCount = (\d+)/.exec(read(script))![1]);
      // As in ci-known-red, report through Vitest so both fixture passes use its actual blob format.
      write("report.mjs", `
        import { join } from "node:path";
        import { startTests } from "@vitest/runner";
        import { ReportersMap, version } from "vitest/node";
        const root = import.meta.dirname;
        const config = { root, setupFiles: [], tags: [], sequence: { hooks: "stack" },
          testTimeout: 5000, hookTimeout: 10000, maxConcurrency: 1, retry: 0 };
        const files = await startTests(Array.from({length:${count}}, (_,i) => join(root, "test/dyn-look-" + (i+1) + ".test.ts")),
          { config, importFile: path => import(path) });
        for (const [i,task] of files.entries()) {
          const reporter = new ReportersMap.blob({ outputFile: ".vitest-reports/blob-"+(i+1)+"-${count}.json" });
          reporter.onInit({ config, version, projects: [], logger: { log() {} } });
          await reporter.onTestRunEnd([{task}], []);
        }
      `);
      for (const skip of [false, true]) {
        write("test/known-skip.txt", skip ? "test/dyn-look-1.test.ts > Chromium missing\n" : "");
        for (let i = 1; i <= count; i++) {
          const file = "test/dyn-look-" + i + ".test.ts", blob = ".vitest-reports/blob-" + i + "-" + count;
          write(file, 'import {it} from "@vitest/runner"; it("ok",()=>{});' + (i === 1 && skip ? 'it.skip("Chromium missing",()=>{});' : ""));
          write(blob + ".files", file + "\n");
          write(blob + ".exit", "0\n");
        }
        const run = (file: string) => spawnSync(process.execPath, [file], { cwd: root, encoding: "utf8" });
        const report = run("report.mjs");
        expect(report.status, report.stderr).toBe(0);
        const gate = run(join(api, script));
        expect(gate.status, "Merge " + (skip ? "listed look skip → expected failure" : "all green → expected success") +
          ", saw " + (gate.stdout + gate.stderr).replace(/\s+/g, " ").slice(0, 240)).toBe(skip ? 1 : 0);
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  // Check the shared runner, not a route in an individual payment test.
  function runner() {
    const sources = ["playwright.config.ts", ...["scripts", "test-ui"].flatMap(dir =>
      readdirSync(join(api, dir), { recursive: true, encoding: "utf8" })
        .filter(f => /(?:playwright|closed.browser|isolation|preflight|payment.gate|provider.gate|key.spec|global.setup)/i.test(f)
          && /\.[cm]?[jt]s$/.test(f) && !f.endsWith(".spec.ts")).map(f => dir + "/" + f))];
    return sources.map(read).join("\n").replace(/^\s*\/\/.*$/gm, "");
  }
  it("T457.5-11 order:106 closed browser proof before eight specs", () => {
    const code = runner();
    const requirements: [string, boolean][] = [
      ["loopback only", /localhost|127\.0\.0\.1/.test(code)],
      ["request interception", /\.route\([\s\S]*?\.abort\(/.test(code)],
      ["outbound probe", /(?:goto|fetch)\([\s\S]{0,140}(?:invalid|example\.|probe)/i.test(code)],
      ["failed probe stops run", /(?:probe|outbound)[\s\S]{0,400}(?:throw |expect\(|exit\()/i.test(code)],
      ["eight guarded specs", new Set(code.match(/[\w-]+\.spec\.ts/g)).size >= 8 && /(?:dependencies|globalSetup|beforeEach|beforeAll|base\.extend|test\.extend)/.test(code)],
    ];
    expect(requirements.filter(([, ok]) => !ok).map(([label]) => label).join(", "),
      "Start key specs → missing safeguards, expected fail-closed proof in same run").toBe("");
  });
  it("T457.5-12 P01:R8-033 provider host preflight in gate header", () => {
    const code = runner();
    const missing = [/stripe/i, /paypro/i, /(?:localhost|127\.0\.0\.1)/, /\.hostname?\b/, /(?:throw |assert\(|expect\()/,
      /(?:console\.(?:log|info)|stdout.write)\([\s\S]{0,160}(?:mock|provider|host)/i].filter(check => !check.test(code));
    expect(missing.map(String).join(" "), "Start payment gate → missing mock host validation or provider log header").toBe("");
  });
});
