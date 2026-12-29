import { describe, it, expect } from "vitest";
import frame from "../src/public/leadgen/look/map/theme-frame.json";
import { role as strip } from "../src/public/leadgen/look/roles/brand_strip";
import { role as footer } from "../src/public/leadgen/look/roles/footer_row";
import { role as image } from "../src/public/leadgen/look/roles/frame_image";

describe("piece 1", () => {
  for (const [name, suffix, role] of [
    ["T427.2-9 P06:CP-E75", "background/colour", "frame_background"],
    ["T427.2-9 P06:CP-E75", "back-button/where", "back_button"],
    ["T427.2-10 P05:TR-039", "content-area/width-on-desktop", "frame_background"],
    ["T427.2-14 P06:ST-166", "images/alignment", "frame_image"],
  ] as const) it(name + " maps " + suffix, () => {
    const row = frame.find(r => r.control.endsWith("/" + suffix));
    const looks = row?.role === role && row.kind === "look" ? row.look : [];
    expect(looks.length, "Pick " + suffix + " → " + JSON.stringify(row?.look) + ", expected a " + role + " look").toBeGreaterThan(0);
  });
  for (const role of [strip, footer, image]) it("T427.2-16 P06:ST-217 " + role.id, () => {
    expect(role.elements.some(e => e.selector?.trim()), "Apply " + role.id + " → no target, expected a frame selector").toBe(true);
  });
});

import bars from "../src/public/leadgen/look/map/part-bars-chart.json";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL("../src/public/leadgen/look/map/", import.meta.url));
const controls = readdirSync(dir).filter(name => name.endsWith(".json") && !name.startsWith("_"))
  .flatMap(name => JSON.parse(readFileSync(dir + name, "utf8")));
const links = (role: string, key: RegExp) => controls.filter(c =>
  c.role === role && c.look?.some((s: string) => key.test(s)) ||
  c.binding?.fields?.some((f: any) => f.role === role && key.test(f.key)));
describe("piece 8", () => {
  for (const role of ["popup", "back_button", "group_box"])
    it("T427.2-21 P06:ST-160 " + role, () => {
      expect(links(role, /^place\.region$/).length, "Open "+role+" → no region binding, expected place.region").toBeGreaterThan(0);
    });
  for (const [key, role, look] of [
    ["T427.2-11 P06:ST-167", "frame_image", /^place\..*(slot|region|position)/],
    ["T427.2-13 P06:NT-31", "footer_row", /^place\.frame_align$/],
    ["T427.2-14 P06:ST-166", "body_text", /^place\.frame_align$/],
    ["T427.2-18 P06:ST-212", "footer_row", /^text\.list_style$/],
  ] as const) it(key+" "+role+" "+look.source,()=>{
    expect(links(role,look).length,"Pick "+role+" → no binding, expected "+look.source).toBeGreaterThan(0);
  });
  it("T427.2-18 P06:ST-212 separate colour on each bar",()=>{
    expect(bars.some(row => (row.binding as {fields?: {key:string,path:string}[]}).fields?.some(f => f.key === "box.bar_colour" && f.path === "props.bars.items.$row.colour"))).toBe(true);
  });
});
