import { describe, expect, it } from "vitest";
import { WIDTHS, type Width } from "../scripts/dyn-look/check7";
import { THEME_RECORD_ROLE_KEYS } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY as THEMES_KEY } from "../src/public/leadgen/designs/theme-store";
import { ROLES } from "../src/public/leadgen/look";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import {
  PLACES, PROGRESS, drawPlace, progressOf, saveLook, type Check7Harness, type Place, type Progress,
} from "./helpers/dyn-look-check7-pages";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";

const stateRoles = ROLES.filter(r => r.elements.length && Object.keys(r.states ?? {}).length);
const hidden = { "box.visible": false };
const section = { public_id: "selected", content_json: '{"components":[]}' };
const stopPlay = new Error("Captured the Play request before assembly");
const input = (frame: string) => ({ funnel: { frame_config_json: frame } } as Check7Harness["input"]);

// Width identifies a separate load. Check 7 sets the viewport outside drawPlace.
type Load = { place: Place; role?: string; progress?: Progress; width?: Width; expectedSection?: string };

// The page takes a record directly. The admin renderers read the theme from the same KV as the PATCH handler.
function harness() {
  const { kv, store } = makeKvStub();
  const record = {
    id: "sample", name: "Sample", roles: Object.fromEntries(THEME_RECORD_ROLE_KEYS.map(k => [k, "#345678"])),
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  };
  const themesJson = JSON.stringify({ sample: record, other: { ...record, id: "other" } });
  store.set(THEMES_KEY, themesJson);
  let frame = "original";
  const seen: { place: Place; theme: unknown; frame: unknown; section?: unknown; stored?: string }[] = [];
  const beforeProgress: (string | undefined)[] = [];
  const h: Check7Harness = {
    env: buildEnv(makeFakeDb().db, kv), store, themesJson, themeId: record.id, record,
    db: {
      prepare: () => ({
        get() { beforeProgress.push(store.get(THEMES_KEY)); return { frame_config_json: frame }; },
        run(value) { frame = String(value); return {}; }, all: () => [],
      }),
      close() {},
    },
    funnel: { id: 1, public_id: "funnel", quote_id: 1 }, variant: { public_id: "variant", funnel_design_id: null },
    input: input(frame), progress: { bar: { frame: "bar", input: input("bar") }, steps: { frame: "steps", input: input("steps") } },
    // With no candidates, sectionFor falls back to the selected section. Only the first probe needs a candidate.
    sections: [], section, canvasShell: '<div class="studio-canvas-render" id="lg-studio-canvas-render"></div></body></html>',
    today: {
      page(bundle, theme) {
        seen.push({ place: "page", theme, frame: bundle.funnel.frame_config_json, stored: store.get(THEMES_KEY) });
        return "";
      },
    } as Check7Harness["today"],
    admin: {
      async preview(_db, env, body) {
        seen.push({ place: body.theme_id ? "canvas" : "preview", theme: await getThemeRecord(env.CACHE, record.id),
          frame, section: body.section_public_id });
        return "{}";
      },
      async play(_db, env, body) {
        seen.push({ place: "play", theme: await getThemeRecord(env.CACHE, record.id), frame, section: body.section_public_id });
        throw stopPlay;
      },
    },
  };

  // Plant the previous save independently of saveLook, including a change outside the selected theme.
  function plant(role: string) {
    store.set(THEMES_KEY, JSON.stringify({ sample: { ...record, looks: { [role]: hidden } } }));
  }

  async function save(role: string, look: Check7Harness["record"]) {
    const saved = await saveLook(h, role, look);
    if (typeof saved === "string") throw new Error(saved);
    return saved;
  }

  async function check({ place, role, progress, width, expectedSection = section.public_id }: Load, supplied?: Check7Harness["record"]) {
    const theme = supplied ?? h.record;
    const expectedJson = supplied ? store.get(THEMES_KEY) : themesJson;
    const label = [role, place, width, progress].filter(Boolean).join(" ");
    const drawing = drawPlace(h, place, theme, role, progress);
    if (place === "play") await expect(drawing).rejects.toBe(stopPlay);
    else await drawing;
    const active = progress ?? progressOf(role);
    if (place === "page") expect(seen[0]?.theme, label).toBe(theme);
    expect(seen.splice(0), label).toEqual([{ place, theme, frame: active ?? "original",
      ...(place === "page" ? { stored: expectedJson } : { section: expectedSection }) }]);
    expect(beforeProgress.splice(0)).toEqual(active && place !== "page" ? [expectedJson] : []);
    expect(frame).toBe("original");
    expect(store.get(THEMES_KEY)).toBe(expectedJson);
  }
  return { h, plant, save, check };
}

describe("check 7 fixture theme at draw(null)", () => {
  it("clears a hidden look for every populated state role, place and width in either order", async () => {
    const loads = stateRoles.flatMap(({ id }) => PLACES.flatMap(place => WIDTHS.map(width => ({ id, place, width }))));
    expect(loads.length).toBeGreaterThan(0);
    for (const order of [loads, [...loads].reverse()]) {
      const { h, plant, check } = harness();
      for (const { id, place, width } of order) {
        plant(id);
        expect(h.store.get(THEMES_KEY), `${id} ${place} ${width}`).not.toBe(h.themesJson);
        await check({ place, role: id, width });
      }
    }
  });

  it("removes the previous role's save before measuring the next role", async () => {
    const { save, check } = harness();
    for (const place of PLACES) {
      const saved = await save("answer_card", hidden);
      await check({ place, role: "answer_card" }, saved);
      await check({ place, role: "answer_text" });
    }
  });

  it("restores the theme before the first section probe and leaves the selected section alone", async () => {
    const { h, plant, check } = harness();
    h.sections = [{ ...section, public_id: "first" }];
    plant("progress_track");
    await check({ place: "play", role: "progress_track", expectedSection: "first" });
    expect(h.section).toBe(section);
  });

  it("starts the bar and the following named steps clean across both widths", async () => {
    const stepsPlaces = ["canvas", "preview"] as const;
    const role = "progress_label";
    const loads = PROGRESS.flatMap(progress => (progress === "steps" ? stepsPlaces : PLACES)
      .flatMap(place => WIDTHS.map(width => ({ role, progress, place, width }))));
    for (const order of [loads, [...loads].reverse()]) {
      const { plant, save, check } = harness();
      plant(role);
      for (const load of order) {
        await check(load);
        await check(load, await save(role, hidden));
      }
    }
  });

  it("keeps saved redraws and caller-supplied records, including a separate copy of the fixture", async () => {
    const { h, save, check } = harness();
    const saved = await save("answer_text", { "text.size": 19 });
    for (const place of PLACES) await check({ place, role: "answer_text" }, saved);
    for (const caller of [{ ...h.record, name: "Custom" }, { ...h.record }]) {
      h.store.set(THEMES_KEY, JSON.stringify({ [h.themeId]: caller }));
      for (const place of PLACES) await check({ place }, caller);
    }
  });
});
