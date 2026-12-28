// T336.4: a colour picked for the page frame (Background, Free text, Redirect) is the one the visitor sees.
import { describe, it } from "vitest";
import { inWorld } from "./helpers/dyn-t127-page";
import { look } from "./helpers/dyn-t336-frame";
describe("T336 frame", () => { for (const place of ["Layout Background", "Layout Free text", "Layout Redirect"]) it(`find: ${place}`, { timeout: 280_000 }, () => inWorld(1280, {}, w => look(w, place))); });
