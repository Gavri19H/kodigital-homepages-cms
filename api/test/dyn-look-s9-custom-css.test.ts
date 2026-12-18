// S9 F11 custom styling box (D3: "theme only, hidden by default, styles only (no scripts,
// no outside files), applied inside the funnel page only, newer engine only").
// The sanitizer is an allowlist: anything it does not understand is refused.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sanitizeCustomCss } from "../src/public/leadgen/dynamic/looks-css/sanitize";
import { customStylingExtra } from "../src/public/leadgen/dynamic/looks-css";
import { decideEngine, lookSaveRequests, planLookSave, validateLook } from "../src/public/leadgen/look";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import type { Looks } from "../src/public/leadgen/look/shape";
import { maskCode } from "../scripts/dyn-look/corpus-hashes";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

// ponytail: strips the progress-row markers S2 added after BASE under ruling X34 (data only, no visual change);
// CR-S9-12 asks S2's helper to own this "approved since BASE" list for every session.
const X34 = (s: string) => s.replace(/ data-lg-(?:progress-(?:label|track|fill)|step-on)(?:="")?(?=[\s>])/g, "");

// The scope root every rule is pinned under (interface/draw-api.md "scope root").
const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
type Sanitize = typeof sanitizeCustomCss;

// 12 refused kinds (S9 §5). Each kind lists its spellings; every spelling must be refused.
const ATTACKS: Record<string, string[]> = {
  "url(": [".a{background:url(//x.test/a.png)}", ".a{background:URL( 'a.png' )}", ".a{background:u/**/rl(a.png)}"],
  "image-set(": [".a{background:image-set('a.png' 1x)}", ".a{background:-webkit-image-set('a.png' 1x)}"],
  "@import": ["@import 'x.css';", "@IMPORT url(x.css);", ".a{color:red}@import 'x.css';"],
  "@font-face": ["@font-face{font-family:x;src:local(x)}"],
  "@namespace": ["@namespace svg 'http://www.w3.org/2000/svg';"],
  "expression(": [".a{width:expression(alert(1))}", ".a{width:EXPRESSION (1)}"],
  "javascript:": [".a{background:javascript:alert(1)}", ".a{--x:JavaScript:1}"],
  "behavior / -moz-binding": [".a{behavior:x.htc}", ".a{-moz-binding:x}"],
  "backslash": [".a{content:'\\75rl'}", ".a\\:b{color:red}"],
  "<": [".a{color:red}</style><script>x</script>", "a<b{color:red}"],
  "unbalanced braces": [".a{color:red", ".a{color:red}}", "@media (min-width:1px){.a{color:red}"],
  "over 20 KB": [`.a{color:red}/*${"x".repeat(20 * 1024)}*/`],
};

function acceptedAttacks(sanitize: Sanitize): string[] {
  const accepted: string[] = [];
  for (const [kind, inputs] of Object.entries(ATTACKS)) {
    for (const input of inputs) if (!("issues" in sanitize(input, SCOPE))) accepted.push(`${kind} :: ${input.slice(0, 60)}`);
  }
  return accepted;
}

// Paren-aware split, so the scope's own `:is(a,b)` is one selector.
function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === sep && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out.map(part => part.trim()).filter(Boolean);
}

// Every style-rule selector of the output, skipping @keyframes steps.
function selectors(css: string): string[] {
  const out: string[] = [];
  const stack: string[] = [];
  let prelude = "";
  for (const ch of css) {
    if (ch === "{") {
      const head = prelude.trim();
      const inKeyframes = stack.some(item => /^@keyframes\b/i.test(item));
      if (!head.startsWith("@") && !inKeyframes) out.push(...splitTop(head, ","));
      stack.push(head);
      prelude = "";
    } else if (ch === "}") { stack.pop(); prelude = ""; } else if (ch === ";") prelude = "";
    else prelude += ch;
  }
  return out;
}

function css(input: string): string {
  const result = sanitizeCustomCss(input, SCOPE);
  if ("issues" in result) throw new Error(`refused: ${JSON.stringify(result.issues)}`);
  return result.css;
}

describe("S9 F11 custom styling box · sanitizer", () => {
  it("refuses all 12 attack kinds with a plain message", () => {
    expect(acceptedAttacks(sanitizeCustomCss)).toEqual([]);
    const refused = sanitizeCustomCss(".a{background:url(a.png)}", SCOPE);
    expect("issues" in refused && refused.issues.length > 0).toBe(true);
    if ("issues" in refused) for (const issue of refused.issues) expect(issue.message.length).toBeGreaterThan(0);
  });

  it("planted: a sanitizer that lets url( through is caught by the attack table", () => {
    const planted: Sanitize = (text, scope) => /url\(/i.test(text) ? { css: text } : sanitizeCustomCss(text, scope);
    expect(acceptedAttacks(planted).some(line => line.startsWith("url( ::"))).toBe(true);
  });

  it("pins every selector under the scope root, inside @media too", () => {
    const out = css(".a, h1 > b{color:red} @media (min-width:600px){.c:hover,[data-x]{color:blue}}");
    const found = selectors(out);
    expect(found.length).toBe(4);
    for (const selector of found) expect(selector.startsWith(SCOPE)).toBe(true);
  });

  it("never lets html, body or :root reach the whole page", () => {
    const out = css("html{color:red} body .x{margin:0} :root{--a:1} *{box-sizing:border-box}");
    const found = selectors(out);
    expect(found.length).toBe(4);
    for (const selector of found) {
      expect(selector.startsWith(SCOPE)).toBe(true);
      expect(selector.slice(SCOPE.length)).not.toMatch(/(^|[\s,>+~(])(html|body|:root)(?![\w-])/i);
    }
  });

  it("allows only @media and @keyframes at-rules (keyframe steps unscoped)", () => {
    for (const input of ["@supports (display:grid){.a{color:red}}", "@layer x{.a{color:red}}", "@container (min-width:1px){.a{color:red}}",
      "@page{margin:0}", "@charset 'utf-8';", "@property --x{syntax:'*';inherits:false}", "@-webkit-keyframes k{from{opacity:0}}"]) {
      expect("issues" in sanitizeCustomCss(input, SCOPE), input).toBe(true);
    }
    const out = css("@keyframes lg-x{from{opacity:0}50%{opacity:.5}to{opacity:1}} .a{animation:lg-x 1s}");
    expect(out).toMatch(/@keyframes lg-x\s*\{\s*from\s*\{/);
    expect(selectors(out)).toEqual([`${SCOPE} .a`]);
  });

  // ⏳ After S2's interface draft (draw-api.md): unset → visitor bytes identical to $BASE (I1 class);
  // set on an older-engine funnel → engine unchanged, CSS not emitted (I2 class); stored under the theme
  // `looks` key, never `dyn`/`display_mode`/`continue_timing` (+ planted dyn theme group); set on newer →
  // emitted in page, canvas, Play, preview (I4 class); refused on a part.
});

// ---- S9 §5 custom styling cases 6-10 (draw-api v1 §2/§4/§8, CR-S9-2, CR-S9-9) ----
type Fixture = ReturnType<typeof lookFixture>;
const PLACES = ["page", "canvas", "play", "preview"] as const;
const WIDTHS = [390, 1280] as const;
// A generic probe: one class only this file uses, inside and outside @media.
const PROBE = ".lg-s9-probe{color:#123456} @media (min-width:600px){.lg-s9-probe{margin:0 auto}}";
const withStyling = (engine: "dyn" | "classic", value = PROBE): Fixture =>
  lookFixture({ engine, theme: { looks: { custom_styling: value } as unknown as Looks } });
const themeDynOf = (fixture: Fixture): Record<string, unknown> | null =>
  ((fixture as { theme?: { dyn?: Record<string, unknown> } }).theme?.dyn) ?? null;
const engineOf = (fixture: Fixture) =>
  decideEngine({ config: (fixture as unknown as { config: LeadgenPublicConfig }).config, themeDyn: themeDynOf(fixture) });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("S9 §5 custom styling case 6 · theme looks unset → page bytes identical to base in all four places", () => {
  it("draws page, canvas, Play and preview byte-identical to base at 390 and 1280, both engines", async () => {
    for (const engine of ["dyn", "classic"] as const) {
      const fixture = lookFixture({ engine });
      for (const width of WIDTHS) {
        const drawn = await drawFourPlaces(fixture, width);
        for (const place of PLACES) expect(X34(maskCode(drawn[place]).text), `${engine} ${place} @${width}`).toBe(X34(await drawAtBase(fixture, place, width)));
      }
    }
  });
});

describe("S9 §5 custom styling case 7 · set on an older-engine funnel → engine unchanged, CSS not drawn", () => {
  it("keeps decideEngine at classic and draws none of the box in any of the four places", async () => {
    const plain = lookFixture({ engine: "classic" });
    const styled = withStyling("classic");
    expect(engineOf(plain)).toBe("classic");
    expect(engineOf(styled)).toBe("classic");
    const scoped = customStylingExtra.css(PROBE, SCOPE);
    for (const width of WIDTHS) {
      const without = await drawFourPlaces(plain, width);
      const withBox = await drawFourPlaces(styled, width);
      for (const place of PLACES) {
        expect(withBox[place], `${place} @${width}`).not.toContain("lg-s9-probe");
        expect(withBox[place], `${place} @${width}`).not.toContain(scoped);
        expect(withBox[place], `${place} @${width}`).toBe(without[place]);
      }
    }
  });
});

// Every place where a save's request bodies store something they must not, or miss the box.
const FORBIDDEN = new Set(["dyn", "display_mode", "continue_timing"]);
function storageProblems(requests: { body: unknown }[], value: string): string[] {
  const problems: string[] = [];
  let stored = false;
  const visit = (node: unknown, path: string[]): void => {
    if (Array.isArray(node)) { node.forEach((item, index) => visit(item, [...path, String(index)])); return; }
    if (node === null || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      const at = [...path, key];
      if (FORBIDDEN.has(key)) problems.push(`forbidden key at ${at.join(".")}`);
      if (key === "custom_styling") {
        if (path[path.length - 1] !== "looks") problems.push(`custom_styling outside looks at ${at.join(".")}`);
        else if (child === value) stored = true;
      }
      visit(child, at);
    }
  };
  requests.forEach((request, index) =>
    visit(typeof request.body === "string" ? JSON.parse(request.body) : request.body, [`#${index}`]));
  if (!stored) problems.push("custom_styling not stored at looks.custom_styling");
  return problems;
}

const SAVED_THEME = {
  id: "thm_s9_case8", name: "Case 8",
  roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 15 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

describe("S9 §5 custom styling case 8 · stored at looks.custom_styling, never under dyn/display_mode/continue_timing", () => {
  it("a saved-theme and a funnel-theme save put the box at looks.custom_styling with no engine key at any depth (+ planted dyn variant)", () => {
    const saves = [
      { scope: "theme" as const, targetId: SAVED_THEME.id, current: SAVED_THEME },
      { scope: "funnel" as const, targetId: "lgf_s9case8", current: { theme: { theme_id: SAVED_THEME.id }, frame: {} } },
    ];
    for (const save of saves) {
      const styling = lookSaveRequests(planLookSave({ ...save, rows: [], customStyling: PROBE }));
      const role = lookSaveRequests(planLookSave({ ...save, rows: [], role: "headline", changes: { "text.size": 28 } }));
      expect(storageProblems(styling, PROBE), save.scope).toEqual([]);
      expect(storageProblems(role, "").filter(problem => problem.startsWith("forbidden")), save.scope).toEqual([]);
    }
    // Planted: a plan that keeps the box as a theme group under dyn is reported by the same checker.
    const planted = [{ method: "PATCH" as const, url: `/themes/${SAVED_THEME.id}`, body: { dyn: { custom_styling: PROBE } } }];
    expect(storageProblems(planted, PROBE)).toEqual([
      "forbidden key at #0.dyn", "custom_styling outside looks at #0.dyn.custom_styling", "custom_styling not stored at looks.custom_styling",
    ]);
  });
});

describe("S9 §5 custom styling case 9 · set on a newer-engine funnel → drawn in all four places", () => {
  it("writes the same scoped CSS string in page, canvas, Play and preview at 390 and 1280", async () => {
    expect(customStylingExtra.key).toBe("custom_styling");
    expect(customStylingExtra.validate(PROBE)).toEqual([]);
    const scoped = customStylingExtra.css(PROBE, SCOPE);
    expect(scoped).toContain(`${SCOPE} .lg-s9-probe`);
    const styled = withStyling("dyn");
    expect(engineOf(styled)).toBe("dyn");
    for (const width of WIDTHS) {
      const drawn = await drawFourPlaces(styled, width);
      for (const place of PLACES) expect(drawn[place], `${place} @${width}`).toContain(scoped);
    }
  });
});

describe("S9 §5 custom styling case 10 · refused on a part", () => {
  it("validateLook refuses custom_styling on a part and accepts it on the saved theme and the funnel's own theme", () => {
    expect(validateLook({ custom_styling: "a{}" }, "part").length).toBeGreaterThan(0);
    expect(validateLook({ custom_styling: "a{}" }, "theme")).toEqual([]);
    expect(validateLook({ custom_styling: "a{}" }, "funnel")).toEqual([]);
  });
});
