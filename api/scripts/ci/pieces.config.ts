// The full test run on GitHub: the usual settings, and long files run in pieces (piece-runner.mjs). A Vitest that a test
// starts itself uses the usual settings, so it never runs a piece.
import { readFileSync } from "node:fs";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import base from "../../vitest.config";

const packed = readFileSync(process.env.TEST_PIECES!, "utf8").split("\n").map(line => line.split("#")[0]!);

/** In the order of pack.mjs, longest first. Vitest starts the biggest file first, so a long test in a tiny file ran last. */
class PackedOrder extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    const place = (file: TestSpecification) => packed.findIndex(name => file.moduleId.endsWith(`/${name}`));
    return [...files].sort((a, b) => place(a) - place(b));
  }
}

export default { ...base, test: { ...base.test, runner: "./scripts/ci/piece-runner.mjs", sequence: { sequencer: PackedOrder } } };
