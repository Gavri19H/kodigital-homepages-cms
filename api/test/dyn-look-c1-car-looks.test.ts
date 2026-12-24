// C1 · The Car question's four looks (S0-0065 point 3), drawn on the visitor page from a car list that has logos: as buttons, as cards and as pictures.
// Not a guard: it takes one picture of each and says which looks change it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { WIDTHS, close, dressed, goTo, html, opened, type Obj } from "./helpers/p06-element";
import { vehicleLogoFilename } from "../src/leadgen/vehicles/format";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import type { Check7Harness } from "./helpers/dyn-look-check7-pages";

const TIMEOUT = 300_000, OUT = join(process.env.P05_STATE ?? "proof-state", "car");
const KINDS = { buttons: "ButtonAnswerGroup", cards: "IconCardAnswerGrid", pictures: "ImageCardAnswerGrid" } as const;
const LOOKS = [undefined, "logo_tiles", "buttons", "dropdown", "list_circles"] as const;
const name = (kind: string, look?: string) => `${kind}-${(look ?? "none").replace("_", "-")}`;
const question = (kind: keyof typeof KINDS, look?: string): Obj => ({ type: KINDS[kind], question_id: "q_car", internal_field: "car_make", answer_type: "enum",
  choices: [{ label: "Toyota", value: "448", analytics_id: "448" }, { label: "Honda", value: "474", analytics_id: "474" }],
  props: { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [448, 474], ...look && { dyn: { choice_look: { car_look: look } } } } });
const CARS: Obj = {
  "vehicles/live.json": { snapshot: "2026-10-05" },
  "vehicles/2026-10-05/makes.json": { snapshot: "2026-10-05", makes: [
    { make_id: 460, name: "Ford", slug: "ford" }, { make_id: 474, name: "Honda", slug: "honda" }, { make_id: 448, name: "Toyota", slug: "toyota" }] },
};
let h: Check7Harness;
beforeAll(async () => {
  h = await dressed({}, {}, (Object.keys(KINDS) as (keyof typeof KINDS)[]).flatMap(kind => LOOKS.map(look => ({ name: name(kind, look), mode: "page" as const, components: [question(kind, look)] }))));
  resetVehicleStoreMemo();
  h.env.MEDIA = { get: async (key: string) => key in CARS ? { text: async () => JSON.stringify(CARS[key]), httpEtag: '"t"' } : null } as unknown as typeof h.env.MEDIA;
  // The logos are rows of the media table, found by their file name.
  const columns = h.db.prepare("PRAGMA table_info(media)").all() as { name: string; type: string; notnull: number; dflt_value: unknown }[];
  for (const slug of ["honda", "toyota"]) {
    const row: Obj = { filename: vehicleLogoFilename(slug), storage_key: `vehicles/${slug}.png` };
    for (const c of columns) if (c.notnull && c.dflt_value === null && !(c.name in row)) row[c.name] = /INT|REAL/i.test(c.type) ? 1000 + slug.length : `logo-${slug}`;
    h.db.prepare(`INSERT INTO media (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`).run(...Object.values(row) as string[]);
  }
  mkdirSync(OUT, { recursive: true });
}, TIMEOUT);
afterAll(close, TIMEOUT);

it.each((Object.keys(KINDS) as (keyof typeof KINDS)[]).flatMap(kind => WIDTHS.map(width => [kind, width] as const)))("%s at %i", async (kind, width) => {
  const shots: Record<string, Buffer> = {}, says: Record<string, unknown> = {};
  for (const look of LOOKS) {
    const page = await opened(await html(h, "page", name(kind, look)), width);
    try {
      const own = `[data-lg-section-id="${String(h.everyPart!.sections.find(s => s.section_name === name(kind, look))!.public_id)}"]`;
      await goTo(page, own);
      const part = page.locator(`${own} [data-lg-vehicle]`).filter({ visible: true }).first();
      await part.waitFor({ timeout: 5_000 });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(500);
      shots[look ?? "none"] = await part.screenshot({ path: join(OUT, `${name(kind, look)}-${width}.png`) });
      says[look ?? "none"] = await part.evaluate((el: any) => ({ mark: el.getAttribute("data-l2-look"), logos: el.querySelectorAll("img").length, buttons: [...el.querySelectorAll("button[data-lg-choice]")].filter((b: any) => b.offsetWidth).length }));
    } finally { await page.close(); }
  }
  for (const look of LOOKS.slice(1)) console.log(`car-look ${kind} ${width} ${look}: ${shots[look!]!.equals(shots.none!) ? "the same picture as with no look" : "another picture"} ${JSON.stringify(says[look!])}`);
  expect(Object.keys(shots)).toHaveLength(LOOKS.length);
}, TIMEOUT);
