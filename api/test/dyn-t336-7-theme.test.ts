// T336.4: Track, Focus colour and Crossed price colour of the theme are the ones the visitor sees.
import { describe, it } from "vitest";
import { inWorld } from "./helpers/dyn-t127-page";
import { look } from "./helpers/dyn-t336-frame";
describe("T336 theme", () => { for (const place of ["Settings Chart colours", "Settings Part and motion defaults", "Settings Part and motion defaults / Fields", "Settings Part and motion defaults / Checkout plans"]) it(`find: ${place}`, { timeout: 280_000 }, () => inWorld(1280, {}, w => look(w, place))); });
