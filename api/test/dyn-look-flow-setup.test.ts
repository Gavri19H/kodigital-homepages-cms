import { expect, it } from "vitest";
import { TABLE } from "./helpers/dyn-look-flow-table";
import { startWorld } from "./helpers/dyn-look-flow-world";
// Without a browser: each line's own start stands, and the promised value is not there yet.
// (The lines that look at the visitor page need the browser for their start.)
it.each(TABLE.filter(l => !l.id.startsWith("add-")))("$id: the start stands", async line => {
  const w = await startWorld();
  try {
    await line.before?.(w);
    if (line.sends && !line.says && !line.afterType) expect(line.read(w)).not.toEqual(line.want(w));
    else expect(line.read(w)).toEqual(line.want(w));
  } finally { await w.stop(); }
}, 60_000);
