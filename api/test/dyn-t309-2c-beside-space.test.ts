import { vi } from "vitest";
import { shard } from "./helpers/dyn-t309-table";
// One editor and its two visitor pages at a time within the 110 s limit.
vi.setConfig({ maxConcurrency: 1 });
shard.index = 2;
await import("./dyn-t309-2-beside-space.test");
