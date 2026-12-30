import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { miniDocument } from "./helpers/mini-dom";

// Vitest transforms modules itself. Use the same loader as the standalone Studio import.
function runTsx(source: string): string {
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
    stdio: "pipe",
    // The full-editor inspector script is ~1.7 MB; the 1 MB default buffer cut it off (ENOBUFS).
    maxBuffer: 16 * 1024 * 1024,
  });
}

it("imports the settings engine directly under tsx", () => {
  expect(() => runTsx('import "./src/admin/leadgen/inspector/engine.ts"')).not.toThrow();
});

it("runs the tsx-emitted inspector and collects an edit without global compiler helpers", () => {
  const script = runTsx(`
    import { inspectorClientScript } from "./src/admin/leadgen/inspector/engine.ts";
    process.stdout.write(inspectorClientScript());
  `);
  const label = "part-button/content/label";
  const bootstrap = {
    typeMap: { ContinueButton: "part-button" },
    bindings: { [label]: { kind: "scalar", path: "props.label" } },
  };
  const document = miniDocument(`
    <div data-insp-root><div data-insp-entry="part-button">
      <label data-insp-control="${label}" data-insp-type="text"><input data-insp-input></label>
    </div></div>
    <script id="lg-inspector-bootstrap" type="application/json">${JSON.stringify(bootstrap)}</script>
  `);
  const inspector = runInNewContext(script + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } });
  const part = { type: "ContinueButton", props: { label: "Continue" } };
  inspector.select(part);
  const input = document.querySelector("[data-insp-input]")!;
  expect(input.value).toBe("Continue");
  input.value = "Next";
  input.fire("input");
  expect(inspector.collect(part)).toEqual({
    record: { type: "ContinueButton", props: { label: "Next" } }, changed: true,
  });
});
