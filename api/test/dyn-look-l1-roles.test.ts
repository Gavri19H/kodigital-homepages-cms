// L1 (S2-2.2): the role registry. Owner: "the sections are, in the CMS logic, a designless card, and the theme define
// the design language". One file per role (look/roles/<role>.ts) says where a designless element is drawn; the
// registry (look/roles.ts) lists them in look-shape order and answers declareElements(partType) for the drawing code.
// Checks: the 44 roles = the shape's roles in the same order (shape.v2.json read here, not through the module); every
// role file's id equals its file name and roles/index.ts lists every file; owners match the shape; the five frame roles
// of draw-api §5 carry frame: true; declareElements over a fake registry resolves "&" per element and filters by part.
// `planted`: registries with a duplicate id, a role missing from the shape list, a shape role without a file and an
// unknown state name must throw.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  LOOK_ROLES, ROLES, declareElements, roleById, roleSelectors, type RoleDef,
} from "../src/public/leadgen/look/index";
import { roleRegistry } from "../src/public/leadgen/look/roles";

const API = fileURLToPath(new URL("..", import.meta.url));
const LOOK = join(API, "src/public/leadgen/look");
const ROLES_DIR = join(LOOK, "roles");
const RAW = JSON.parse(readFileSync(join(LOOK, "shape.v2.json"), "utf8")) as {
  roles: { id: string; owner: string }[];
};
const SHAPE_IDS = RAW.roles.map(r => r.id);
const FRAME_ROLES = ["page", "column", "progress_row", "header_row", "footer_row"]; // draw-api §5
const NOT_ROLE_FILES = new Set(["index.ts", "_template.ts"]);

const def = (id: string, more: Partial<RoleDef> = {}): RoleDef => ({ id, label: id, owner: "S2", elements: [], ...more });

describe("role registry (L1)", () => {
  it("has the 51 shape roles (v2), in shape order", () => {
    expect(SHAPE_IDS).toHaveLength(51);
    expect(ROLES.map(r => r.id)).toEqual(SHAPE_IDS);
    expect([...LOOK_ROLES]).toEqual(SHAPE_IDS);
  });

  it("has one file per role, named after its id, and roles/index.ts lists every file", async () => {
    const files = readdirSync(ROLES_DIR).filter(f => f.endsWith(".ts") && !NOT_ROLE_FILES.has(f)).sort();
    expect(files).toEqual(SHAPE_IDS.map(id => `${id}.ts`).sort());
    for (const file of files) {
      const { role } = await import(/* @vite-ignore */ pathToFileURL(join(ROLES_DIR, file)).href) as { role: RoleDef };
      expect(role.id, file).toBe(file.slice(0, -3));
      expect(roleById(role.id), file).toEqual(role);
    }
    const index = readFileSync(join(ROLES_DIR, "index.ts"), "utf8");
    expect(index).not.toMatch(/from "\.\/_template"/);
  });

  it("owners match the shape; labels are plain words; frame roles are marked", () => {
    for (const [i, role] of ROLES.entries()) {
      expect(role.owner, role.id).toBe(RAW.roles[i]!.owner);
      expect(role.label, role.id).toMatch(/^[A-Z][a-z]*(?:[ -][a-z]+)*$/);
      if (FRAME_ROLES.includes(role.id)) for (const el of role.elements) expect(["frame", "page"], `${role.id} ${el.selector}`).toContain(el.part);
      expect(Array.isArray(role.elements), role.id).toBe(true);
    }
    expect(new Set(ROLES.map(r => r.label)).size).toBe(ROLES.length);
  });

  it("declareElements resolves \"&\" per element and filters by part (fake registry)", () => {
    const reg = roleRegistry([
      def("card", {
        elements: [{ part: "part-choice", selector: ".grid > .card" }, { part: "part-choice", selector: ".group > .btn" }],
        states: { picked: '&.sel, &[aria-checked="true"]', hover: "&:hover" },
      }),
      def("card_text", { elements: [{ part: "part-choice", selector: ".card-title" }, { part: "part-text", selector: "p" }] }),
      def("row", { elements: [{ part: "frame", selector: ".row" }], states: { off: "&[hidden]" } }),
    ], ["card", "card_text", "row"]);
    expect(reg.declareElements("part-choice")).toEqual([
      { role: "card", selector: ".grid > .card",
        states: { picked: '.grid > .card.sel, .grid > .card[aria-checked="true"]', hover: ".grid > .card:hover" } },
      { role: "card", selector: ".group > .btn",
        states: { picked: '.group > .btn.sel, .group > .btn[aria-checked="true"]', hover: ".group > .btn:hover" } },
      { role: "card_text", selector: ".card-title" },
    ]);
    expect(reg.declareElements("part-text")).toEqual([{ role: "card_text", selector: "p" }]);
    expect(reg.declareElements("frame")).toEqual([{ role: "row", selector: ".row", states: { off: ".row[hidden]" } }]);
    expect(reg.declareElements("part-unknown")).toEqual([]);
    expect(reg.roleSelectors("card")).toEqual([".grid > .card", ".group > .btn"]);
    expect(reg.roleSelectors("nope")).toEqual([]);
    expect(reg.roleById("row")?.elements.map(e => e.part)).toEqual(["frame"]);
    expect(reg.roleById("nope")).toBeUndefined();
  });

  it("the shipped declareElements and roleSelectors agree with the role files", () => {
    const parts = new Set(ROLES.flatMap(r => r.elements.map(e => e.part)));
    for (const part of parts) {
      const want = ROLES.flatMap(r => r.elements.filter(e => e.part === part).map(e => ({ role: r.id, selector: e.selector })));
      const got = declareElements(part);
      expect(got.map(({ role, selector }) => ({ role, selector })), part).toEqual(want);
      for (const el of got) for (const sel of Object.values(el.states ?? {})) expect(sel, `${part} ${el.role}`).not.toContain("&");
    }
    for (const role of ROLES) expect(roleSelectors(role.id)).toEqual(role.elements.map(e => e.selector));
    console.log(`roles_count=${ROLES.length} roles_parts=${parts.size} roles_elements=${ROLES.reduce((n, r) => n + r.elements.length, 0)}`);
  });
});

describe("planted", () => {
  it("a registry with a duplicate id throws", () => {
    expect(() => roleRegistry([...ROLES, ROLES[0]!])).toThrow(/"page" is defined twice/);
  });
  it("a role missing from LOOK_ROLES throws", () => {
    expect(() => roleRegistry(ROLES, LOOK_ROLES.filter(id => id !== "chip"))).toThrow(/"chip" is not a role of the look shape/);
    expect(() => roleRegistry([...ROLES, def("not_a_role")])).toThrow(/"not_a_role" is not a role of the look shape/);
  });
  it("a shape role without a file throws", () => {
    expect(() => roleRegistry(ROLES.filter(r => r.id !== "divider"))).toThrow(/no role file for "divider"/);
  });
  it("an unknown state name throws", () => {
    const bad = { ...def("a"), states: { clicked: "&:active" } } as unknown as RoleDef;
    expect(() => roleRegistry([bad], ["a"])).toThrow(/"a" has a state "clicked"/);
  });
});

// Element model v1 (draw-api §5; CR-S4-1, CR-S4-2, CR-S5-2; slice 3.4 follow-up 2). Added cases only.
describe("element model v1 (L1)", () => {
  const ids = ["card", "badge", "bar", "card_text"];
  const model = () => [
    def("card", { elements: [{ part: "part-choice", selector: ".card" }] }),
    def("badge", {
      elements: [{ part: "part-choice", selector: ".tick", pseudo: "::after" }, { part: "part-choice", selector: ".badge" }],
      states: { picked: "&.on, .card.sel .badge" },
    }),
    def("bar", { elements: [{ part: "frame", selector: ".frame-bar" }, { part: "page", selector: ".toast" },
      { part: "part-sticky", selector: ".sticky-bar" }] }),
    def("card_text", { elements: [{ part: "part-choice", selector: ".text", within: "card" }] }),
  ];

  it("declareElements returns frame/page elements under their place, keeps pseudo and within, and resolves ancestor states per element", () => {
    const reg = roleRegistry(model(), ids);
    expect(reg.declareElements("frame")).toEqual([{ role: "bar", selector: ".frame-bar" }]);
    expect(reg.declareElements("page")).toEqual([{ role: "bar", selector: ".toast" }]);
    expect(reg.declareElements("part-sticky")).toEqual([{ role: "bar", selector: ".sticky-bar" }]);
    expect(reg.declareElements("part-choice")).toEqual([
      { role: "card", selector: ".card" },
      { role: "badge", selector: ".tick", pseudo: "::after", states: { picked: ".tick.on" } },
      { role: "badge", selector: ".badge", states: { picked: ".badge.on, .card.sel .badge" } },
      { role: "card_text", selector: ".text", within: "card" },
    ]);
    expect(reg.roleSelectors("bar")).toEqual([".frame-bar", ".toast", ".sticky-bar"]);
    expect(ROLES.some(r => "frame" in r)).toBe(false);
  });

  it("refuses a within that names the role itself or no shape role", () => {
    const self = model().map(r => r.id === "card_text" ? { ...r, elements: [{ part: "part-choice", selector: ".text", within: "card_text" }] } : r);
    expect(() => roleRegistry(self, ids)).toThrow(/"card_text" has an element inside itself/);
    const unknown = model().map(r => r.id === "card_text" ? { ...r, elements: [{ part: "part-choice", selector: ".text", within: "nope" }] } : r);
    expect(() => roleRegistry(unknown, ids)).toThrow(/"card_text" has an element within "nope", which is not a role of the look shape/);
  });

  it("refuses an ancestor-state part that does not end with one of the role's element selectors", () => {
    for (const bad of [".card.sel .other", ".card.sel .badge-x", ".card.sel .badge .x", ".card.sel"]) {
      const reg = model().map(r => r.id === "badge" ? { ...r, states: { picked: `&.on, ${bad}` } } : r);
      expect(() => roleRegistry(reg, ids), bad).toThrow(/"badge" state "picked" has the part ".*" without "&" that does not end with one of the role's element selectors/);
    }
    for (const good of [".card.sel .badge", ".card.sel > .badge", ".x + .badge", ".badge"]) {
      const reg = model().map(r => r.id === "badge" ? { ...r, states: { picked: good } } : r);
      expect(() => roleRegistry(reg, ids), good).not.toThrow();
    }
  });

  it("refuses a pseudo-element written inside a selector", () => {
    const reg = model().map(r => r.id === "badge" ? { ...r, elements: [{ part: "part-choice", selector: ".tick::after" }] } : r);
    expect(() => roleRegistry(reg, ids)).toThrow(/"badge" has the element ".tick::after" with a pseudo-element in its selector/);
  });
});
