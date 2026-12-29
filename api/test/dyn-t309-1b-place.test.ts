import { vi } from "vitest";
import { shard } from "./helpers/dyn-t309-table";
// One editor and its two visitor pages at a time within the 110 s limit.
vi.setConfig({ maxConcurrency: 1 });
shard.index = 1;
await import("./dyn-t309-1-place.test");
