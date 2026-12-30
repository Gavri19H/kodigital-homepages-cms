// @ts-nocheck -- execute the page's own cut-out source with port doubles, without a browser.
// S0:BACKDROP-FADE-ALONE-CLOSING. Red until that row is repaired: a pop-up with only its own "Backdrop fade" opens with it, but closes
// without it and after the old time. Until then it fails with
//   expected [ undefined, 400 ] to deeply equal [ [ 'lg-dyn-l7-out', 920 ], 920 ]
// Any other words mean that something else broke. The case and its helpers come unchanged from dyn-t323-10-causes.test.ts (its D cases
// stay there); only the helper sectionFns is shorter. RUN (from api): npx vitest run test/dyn-backdrop-fade-alone-closing.test.ts
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-editor";
import { collect, load, touch, resolveRowPath } from "../src/admin/leadgen/inspector/binder";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { sheetField } from "../src/public/leadgen/dynamic/l7/sheet";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { isPopupShape } from "../src/public/leadgen/dynamic/l7/popups-model";
import { isSheetDuration } from "../src/public/leadgen/dynamic/l7/sheet-settings";

const file = path => readFileSync(new URL(path, import.meta.url), "utf8");
const copy = process.env.T323_COPY;
const source = (name, side = "admin") => file((copy ? "./.try/" + copy : "../src") + "/" + side + "/leadgen/" + name + ".ts");
const visitor = name => source(name, "public");
function cut(text, start, end) {
  const i = text.indexOf(start), j = text.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw Error("Missing source boundary " + start + " … " + end);
  return text.slice(i, j);
}
function run(code, scope = {}) {
  return Function(...Object.keys(scope), '"use strict";\n' + code)(...Object.values(scope));
}
// Only strip TS syntax from private functions. Never load the application entry point.
function ts(code, scope = {}) {
  const js = transformSync("function probe() {\n" + code.replace(/^export /gm, "") + "\n}", { loader: "ts" }).code;
  return run(js + "\nreturn probe()", scope);
}

const eng = source("inspector/engine"), handler = source("sections-handlers"), popup = visitor("dynamic/l7/client/popup");
const part = (a, b) => cut(eng, "function " + a + "(", "function " + b + "(");
const id = "lgs_second";
const controls = CATALOGUE.find(e => e.id === "screen-settings").controls;
const control = label => controls.find(c => c.label === label);
function element() {
  const nodes = new Map(), buttons = [];
  return {
    buttons, style: {}, closest: () => null, getAttribute(key) { return this[key]; },
    setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
    appendChild(n) { return n; }, addEventListener(k, f) { this[k] = f; },
    querySelector(k) { if (!nodes.has(k)) nodes.set(k, element()); return nodes.get(k); },
    querySelectorAll(k) { if (k !== "[data-insp-option]") throw Error(k); return buttons; },
    set innerHTML(html) {
      const child = this.firstChild = element();
      for (const [, label] of html.matchAll(/data-insp-option="([^"]*)"/g)) child.buttons.push(Object.assign(element(), { label }));
    },
  };
}
const document = { createElement: element };
const sectionFns = ts(cut(handler, "function isRecord(", "function trimmedString") +
  cut(handler, "function parseObjectColumn(", "function parseTransformColumn") +
  cut(source("offers-handlers"), "function parseJsonColumn", "export async function readJsonBody") +
  cut(handler, "function sectionRowToApi", "function availableOfferRowToApi") +
  cut(handler, "function hasButtonTimingFields", "// Omitted settings keep") +
  "return {sectionRowToApi, parseDynamicSectionFields}", { dynSectionFields: () => [sheetField] });
const scalar = run(part("cloneRecord", "put") + part("scalarValue", "listedOption") +
  "return scalarValue", { resolveRowPath, activeRow: undefined });
function section(picks, opened = {}) {
  const state = load(opened, { live: false }), values = {};
  for (const [label, value] of Object.entries(picks)) {
    const { id } = control(label);
    touch(state, id);
    values[id] = value;
  }
  const draft = collect(state, spec.bindings, key => values[key], () => { throw Error("unexpected widget"); });
  const errors = {}, stored = sectionFns.parseDynamicSectionFields(draft.record, errors);
  expect(errors).toEqual({});
  const read = sectionFns.sectionRowToApi(stored);
  return { draft, stored, read, shown(label) {
    const binding = spec.bindings[control(label).id];
    return scalar(binding, read, binding.path).value;
  } };
}
const asPopup = { "Show as": "A pop-up" };

// Run the actual L7 theme reader, shape selection, host attachment, generated motion
// rules and close timer. CSSOM and time are input ports, not browser measurements.
function dialogFor(data, theme = {}) {
  const fallbackSeconds = parseFloat(motionThemeCssVars({})["--lg-dyn-motion-ms"]) / 1000 + "s";
  const settings = { shape: "sheet", ...theme }, vars = popupsThemeGroup.cssVars(settings);
  let ms;
  const host = Object.assign(element(), { children: [], appendChild(child) { this.children.push(child); return child; },
    classList: { add(name) { host.className += " " + name; } } });
  const el = Object.assign(element(), { style: {} });
  const doc = { ...document, getElementById: () => element(), body: { style: {} }, createComment: element };
  const getComputedStyle = () => ({ getPropertyValue: key => vars[key] ?? "", animationDuration: fallbackSeconds });
  const window = { getComputedStyle, clearTimeout() {}, setTimeout(_fn, time) { ms = time; } };
  const section = { ...data, section_public_id: id };
  const result = ts(cut(popup, "const closeMs =", "function dialog(") +
    cut(popup, "const corners =", "function desktopQuery") + cut(popup, "function lookMotion(", "function revealComponents") +
    cut(popup, "export function close(reason", "export function closeFromAction") +
    "let active, under, rule; " + cut(popup, "const settings = theme();", "  const space = ") +
    "close('escape'); return {styles, popup, shape}", {
      isPopupShape, isSheetDuration, document: doc, getComputedStyle, window, dialog: () => host, engine: { current: () => 0, config: {} },
      index: 1, source: "manual", section, sectionPublicId: id, el, parent: { replaceChild() {} }, CSS: { escape: encodeURIComponent },
      finishClose() { ms = 0; },
    });
  const css = host.children.map(el => el.textContent).join("");
  return { ...result, host, el, css, ms };
}
function motion(picks, theme = {}) {
  const s = section({ ...asPopup, ...picks });
  const d = dialogFor(s.read, theme);
  const times = [...d.css.matchAll(/backdrop\{animation:(\S+) (\d+)ms/g)].map(m => [m[1], Number(m[2])]);
  console.log("D", s.stored, s.shown("Backdrop fade"), times, d.ms);
  return { d, times };
}
it("D1 standalone fade controls opening and (if intended) closing", () => {
  const { times, d } = motion({ "Backdrop fade": "920" });
  expect(times[0]).toEqual(["lg-dyn-l7-shade-in", 920]);
  expect([times[1], d.ms]).toEqual([["lg-dyn-l7-out", 920], 920]);
});
