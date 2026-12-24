// Vitest runner of the full test run (pieces.config.ts). A line "test/x.test.ts#2/3" in the file that TEST_PIECES names
// means: of this file, run only piece 2 of 3. The other cases are taken out of the collected file before anything is
// reported or run, so they are not skipped cases. The hooks of a describe that is left without a case go with it, all
// others run in every piece. known-red.mjs puts the pieces together again and checks them.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { TestRunner } from "vitest";

/** A piece is a run of neighbouring cases. The cuts are shares of the case count, so a file that grows still falls apart
 *  into pieces without a gap or an overlap; only their length changes. */
export const pieceRange = (cuts, piece, cases) => [0, ...cuts, 1].slice(piece - 1, piece + 1).map(cut => Math.round(cut * cases));

function cutFile(file, piece, cuts) {
  if (!(piece >= 1 && piece <= cuts.length + 1)) throw new Error(`${file.name} has no piece ${piece}`);
  const names = [];
  // Every case, and every describe without a case (Vitest reports it as an error), belongs to one piece.
  const list = (task, parent) => {
    const name = `${parent} > ${task.name}`;
    if (task.type === "suite" && task.tasks.length) for (const child of task.tasks) list(child, name); else names.push(name);
  };
  for (const task of file.tasks) list(task, file.name);
  const [from, to] = pieceRange(cuts, piece, names.length);
  let at = 0;
  const keep = suite => {
    suite.tasks = suite.tasks.filter(task => {
      if (task.type === "suite" && task.tasks.length) return keep(task).tasks.length;
      const i = at++;
      return i >= from && i < to;
    });
    // As Vitest does it: a describe with only skipped cases is skipped, so its hooks don't run.
    const runs = task => task.mode === "run" || task.mode === "queued";
    if (runs(suite) && suite.tasks.length && !suite.tasks.some(runs)) suite.mode = "skip";
    return suite;
  };
  keep(file);
  file.meta.piece = { piece, pieces: cuts.length + 1, from, to, cases: names.length,
    names: createHash("sha256").update(JSON.stringify(names)).digest("hex") };
}

const wanted = new Map(readFileSync(process.env.TEST_PIECES, "utf8").split("\n").filter(line => line.includes("#")).map(line => line.split("#")));
const { split } = JSON.parse(readFileSync("scripts/ci/test-pieces.json", "utf8"));

export default class PieceRunner extends TestRunner {
  #report;
  get onCollected() { return this.#report; }
  // Vitest replaces this method by its own, which first reports the collected cases. So the cut has to come before that one.
  set onCollected(report) {
    this.#report = files => {
      for (const file of files) {
        const piece = wanted.get(file.name);
        if (!piece) continue;
        const [k, n] = piece.split("/").map(Number), cuts = split[file.name]?.cuts;
        if (cuts?.length !== n - 1) throw new Error(`${file.name}#${piece}: test-pieces.json has other pieces`);
        cutFile(file, k, cuts);
      }
      return report(files);
    };
  }
}
