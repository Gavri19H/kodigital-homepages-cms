import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import * as catalogue from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, std } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import * as pending from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { LEADGEN_GAP_TOKENS, validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as keys from "../src/public/leadgen/dynamic/keys";
import * as registry from "../src/public/leadgen/dynamic/registry";

// Specs may resolve their standard bindings as soon as the modules load.
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(() => { ensureDynamicRegistered(); });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => { vi.unstubAllGlobals(); });

function claims(bindings: Readonly<Record<string, Binding>>, id: string): boolean {
  return Object.hasOwn(bindings, id) ||
    Object.values(bindings).some(binding => binding.kind === "widget" && binding.covers.includes(id));
}

it.each(["unlisted", "blank reason"] as const)(
  "rejects a new drawing with no binding (%s), even if its spec automatically marks it pending", reason => {
    const fake: CatalogueControl = {
      id: "part-button/content/w0f-fake-drawn-control", label: "W0F fake drawn control",
      t: "text", tab: "Content", groupPath: [], isNew: true,
    };
    const owner = SPEC_FILES.find(spec => spec.entries.includes("part-button"))!;
    const copy = catalogue.CATALOGUE.map(entry => entry.id === "part-button"
      ? { ...entry, controls: [...entry.controls, fake] } : entry);
    vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue(copy);
    if (reason === "blank reason") {
      vi.spyOn(pending, "PENDING_CONTROLS", "get").mockReturnValue({ ...pending.PENDING_CONTROLS, [fake.id]: "  " });
    }
    const input = { catalogue: copy, specs: SPEC_FILES, widgets: inspectorWidgets(), keys: keys.ALL_KEYS, liveSections: [],
      // contract ENGINE §8 rule 4, L10-25 (ab594a71). The Flow validator needs v: 1 and the audience picker needs a saved link.
      liveQuoteAreas: [{ area: "flow", json: { v: 1, links: [{ id: "intro", section: "welcome", who: "returning" }] } }] };
    const missing = [expect.objectContaining({ check: 1, lane: owner.lane, entry: "part-button", control: fake.id })];
    expect(checkConformance(input)).toEqual(missing);

    const automatic = allControlsOf(owner.entries).filter(id => !claims(owner.bindings, id));
    expect(automatic).toContain(fake.id);
    const specs = SPEC_FILES.map(spec => spec === owner ? { ...spec, pending: automatic } : spec);
    expect(checkConformance({ ...input, specs })).toEqual(missing);
  },
);

it.each(["part-answer-toast", "part-popup", "part-exit-offer"])(
  "records why the shared timeline cannot cover the unbound appearance control on %s", entryId => {
    const id = entryId + "/animation/how-it-appears";
    const entry = catalogue.CATALOGUE.find(item => item.id === entryId)!;
    const control = entry.controls.find(item => item.id === id)!;
    expect(control.options?.map(option => option.label)).toContain("Rise from the bottom");
    const spec = SPEC_FILES.find(item => item.entries.includes(entryId))!;
    if (claims(spec.bindings, id)) {
      expect(Object.hasOwn(pending.PENDING_CONTROLS, id)).toBe(false);
    } else {
      expect(claims(std(entryId), id)).toBe(false);
      expect(pending.PENDING_CONTROLS[id]).toContain("Rise from the bottom");
    }
  },
);

const spacingId = "part-button/style/more-style/space-above-and-below-overrides-the-section-gap";
const tokens = ["none", ...LEADGEN_GAP_TOKENS];

function installSpacingValidator(accepted: readonly string[], forTypes: registry.DynOptionGroupDef["forTypes"] = "*"): void {
  const group: registry.DynOptionGroupDef = {
    lane: "l3", key: "spacing", forTypes, packs: [], project: value => value,
    validate(value) {
      const token = (value as { space_above_below?: string } | null)?.space_above_below;
      return token && accepted.includes(token) ? [] : [
        { code: "invalid_spacing", path: "space_above_below", message: "Unsupported spacing value" },
      ];
    },
  };
  const others = registry.dynOptionGroups().filter(item => item.key !== group.key);
  vi.spyOn(registry, "dynOptionGroups").mockReturnValue([...others, group]);
}

function saveSpacing(token: string) {
  const props = { label: "Next", dyn: { spacing: { space_above_below: token } } };
  return validateSectionContent({ components: [{ type: "ContinueButton", question_id: "next", props }] }).errors;
}

it("withholds spacing when the registered validator refuses even one drawn choice", () => {
  installSpacingValidator(tokens.filter(token => token !== "xl"));
  expect(saveSpacing("l")).toEqual([]);
  expect(saveSpacing("xl")).toContainEqual(expect.objectContaining({
    code: "invalid_spacing", path: "components[0].props.dyn.spacing.space_above_below",
  }));
  expect(std("part-button")[spacingId]).toBeUndefined();
});

it("keeps Button spacing pending when the validator accepts only another component type", () => {
  installSpacingValidator(tokens, ["TextBlock"]);
  expect(saveSpacing("m")).toContainEqual(expect.objectContaining({
    code: "unknown_dynamic_option", path: "components[0].props.dyn.spacing",
  }));
  expect(std("part-button")[spacingId]).toBeUndefined();
});

it("binds accepted spacing choices only while their stored key is registered", () => {
  installSpacingValidator(tokens);
  for (const token of tokens) expect(saveSpacing(token)).toEqual([]);
  expect(std("part-button")[spacingId]).toMatchObject({ kind: "scalar", key: "K6a-01", absentOption: "Section gap" });

  const withoutSpacing = keys.ALL_KEYS.filter(key => key.id !== "K6a-01");
  vi.spyOn(keys, "ALL_KEYS", "get").mockReturnValue(withoutSpacing);
  expect(std("part-button")[spacingId]).toBeUndefined();
});
