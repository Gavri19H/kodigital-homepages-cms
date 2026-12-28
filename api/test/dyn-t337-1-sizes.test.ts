import { it } from "vitest";
import { finders } from "./helpers/dyn-t337";
if (process.env.T337_FIND) it("T337 finders", () => finders(process.env.T337_FIND!), 270000);
