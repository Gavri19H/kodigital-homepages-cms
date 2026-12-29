import { it, expect } from "vitest";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { call } from "./helpers/x06-a2-sqlite";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";

it("saving a Car dropdown preserves the field width and its picked height", async () => {
 const db = seed();
 await markNewerEngine(db, FUNNEL);
 const components = ["s","m","l","full",{custom_px:252}].map((width,i)=>({ type: "DropdownQuestion", question_id: "q_car_"+i, internal_field: "car_"+i, required: false, answer_type: "enum", choices: [], props: { choice_source: "vehicle", vehicle_asks: "make" },design_overrides:{size:{width, height_shown: true, height: "small"}} }));
 const res = await call(db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: [...components,{type:"ContinueButton",question_id:"q_next",props:{label:"Next"}}] } });
 expect(res.status,JSON.stringify(res.json).slice(0,300)).toBe(200);
 const stored = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
 const saved = JSON.parse(stored.content_json).components;
 const vehicle = { makes: [{ make_id: 1, name: "Toyota", slug: "toyota" }], logos: {}, default_featured: [1] };
 components.forEach((part, i) => {
   expect(saved[i].design_overrides.size.width).toEqual(part.design_overrides.size.width);
   const html = renderComponent(saved[i], defaultFunnelDesign, 1, {
     ctx: { headline_text: "", subheadline_text: null, vehicle }, errorBoundFields: new Set(), answerKeyClaims: new Map(),
   } as never);
   const select = html.match(/<select[^>]*>/)?.[0];
   expect(select).toContain("width:" + ["300px", "384px", "480px", "100%", "252px"][i]);
   expect(select).toContain("min-height:44px");
 });
});
