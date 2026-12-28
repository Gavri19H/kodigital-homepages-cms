import { it } from "vitest";
import { finders } from "./helpers/dyn-t337";
// The first look only: it goes out before the final version.
it("T337 finders 1", () => finders(1), 270000);
it("T337 finders 2", () => finders(2), 270000);
it("T337 finders 3", () => finders(3), 270000);
