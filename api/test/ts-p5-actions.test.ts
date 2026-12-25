// P5, the action script (contract 28.B B1). SHARD=i/n runs every n-th group; TS_OUT names the file of the list.
import { afterAll, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { begin, close, flow, put, stage, type Stage } from "./ts-p5-kit";
import { partActions, runParts, wholePart } from "./ts-p5-lists";
import { features } from "./ts-p5-features";
import { records } from "./ts-p5-records";
import { leadFlow, makeFunnel, makePartner, publishFlow, twoSaves, twoWindows } from "./ts-p5-money";

const groups: Record<string, (s: Stage) => Promise<void>> = {
  money: async s => { const m = await makeFunnel(s); const p = await makePartner(s, m); await publishFlow(s, m); await leadFlow(s, m, p); },
  saves: async s => { const m = await makeFunnel(s); await twoSaves(s, m); await twoWindows(s, m); },
  features,
  records,
  lists1: s => runParts(s, 0, 3, partActions), lists2: s => runParts(s, 1, 3, partActions), lists3: s => runParts(s, 2, 3, partActions),
  parts: s => runParts(s, 0, 1, wholePart),
};
const [i, n] = (process.env.SHARD ?? "0/1").split("/").map(Number) as [number, number];
const mine = Object.keys(groups).filter((g, k) => process.env.ONLY ? process.env.ONLY.split(",").includes(g) : k % n === i);
begin();
afterAll(close);
for (const g of mine) it(g, async () => {
  let s: Stage | undefined;
  await flow(g, "28.B B1 P5", async () => { s = await stage(); await groups[g]!(s); });
  if (s?.errors.length) put(`${g}/script errors in the browser`, "NOT CHECKED", { line: "", why: [...new Set(s.errors)].slice(0, 5).join(" | ") });
  await s?.stop().catch(() => {});
}, 290_000);
