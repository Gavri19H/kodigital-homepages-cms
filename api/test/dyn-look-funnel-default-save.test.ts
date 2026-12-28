import { expect, it } from "vitest";
import { adminCall, b3Setup, THEMES_KEY } from "./helpers/dyn-look-b3";
import { builderStyles } from "../src/admin/leadgen/builder-design";

it("keeps the builder's navy focus outline on offer fields", () => {
  expect(builderStyles).toContain(":is(input,select,textarea):focus-visible:focus-visible:focus-visible{outline:2px solid var(--a-navy)");
  expect(builderStyles).not.toContain("& :focus-visible{outline:2px solid #8CA9CE");
});

const width = "box.border.width";
const duration = "motion.in.duration_ms";
const enter = "motion.in.type";
async function theme(shared?: object) {
  const h = await b3Setup();
  h.reset();
  const ref = { theme_id: h.themeId };
  if (shared) {
    const records = JSON.parse(h.themesJson);
    records[h.themeId].looks = shared;
    h.store.set(THEMES_KEY, JSON.stringify(records));
  }
  const original = h.themesNow();
  return {
    ref, draw: () => h.draw(h.a),
    seed: (data: object) => h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(JSON.stringify({ ...ref, ...data }), h.a.id),
    async put(body: object) {
      const result = await adminCall(h.env, "PUT", `/funnels/${h.a.public_id}/theme`, body);
      expect(result.status, result.text.slice(0, 400)).toBe(200);
      expect(h.themesNow()).toBe(original);
      return h.themeJson(h.a);
    },
  };
}

it("writes an edited default through the existing funnel look, leaving unrelated duplicates alone", async () => {
  const { ref, seed, put } = await theme();
  const looks = { answer_card: { [width]: 2 }, page: { [duration]: 250, [enter]: "pop" } };
  const dyn = { motion: { speed: "calm", enter: "slide" } };
  seed({ looks, dyn, button_defaults: { border_width_px: 4 } });
  expect(await put({ theme_json: { ...ref, button_defaults: { border_width_px: 5 } } }))
    .toEqual({ ...ref, dyn, looks: { ...looks, answer_card: { [width]: 5 } } });
  expect(await put({ theme_json: { ...ref, dyn: { motion: { speed: "normal", enter: "slide" } } } }))
    .toEqual({ ...ref, dyn: { motion: { enter: "slide" } }, looks: { answer_card: { [width]: 5 }, page: { [duration]: 400, [enter]: "pop" } } });
});

it("clears only the old leaf for a changed look, even on a partial PUT", async () => {
  const { ref, seed, put } = await theme();
  const looks = { page: { [duration]: 250, [enter]: "pop" } };
  const dyn = { motion: { speed: "calm", enter: "slide" } };
  seed({ looks, dyn });
  expect(await put({ looks })).toEqual({ ...ref, looks, dyn });
  expect(await put({ looks: { page: { [enter]: "none" } } })).toEqual({
    ...ref, looks: { page: { [duration]: 250, [enter]: "none" } }, dyn: { motion: { speed: "calm" } },
  });
});


it("overrides a shared look locally and keeps unrelated legacy settings as drawn", async () => {
  const { ref, seed, put, draw } = await theme({ page: { [duration]: 250 } });
  const dyn = { motion: { speed: "calm", enter: "slide" } };
  seed({ dyn });
  const before = await draw();
  expect(await put({ theme_json: { ...ref, dyn } })).toEqual({ ...ref, dyn });
  expect(await draw()).toEqual(before);
  expect(await put({ theme_json: { ...ref, dyn: { motion: { speed: "normal", enter: "slide" } } } }))
    .toEqual({ ...ref, dyn: { motion: { enter: "slide" } }, looks: { page: { [duration]: 400 } } });
});

it("keeps the original fields if no look competes", async () => {
  const { ref, put } = await theme();
  const theme_json = { ...ref, button_defaults: { border_width_px: 5 } };
  expect(await put({ theme_json })).toEqual(theme_json);
});
