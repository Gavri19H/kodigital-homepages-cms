import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { miniDocument } from "./helpers/mini-dom";
import { API, type Obj, type Stage } from "./helpers/t39-stage";
import { choices, control, focus, screen, stage, type Choice } from "./helpers/dyn-t361";

let s: Stage;
beforeAll(async () => { s = await stage(); });
afterAll(async () => { await s?.close(); });
const presets = "/component-presets";

// dyn-look-studio-drive with the real GET/POST behind the saved-looks widget (R6 M01).
function panel(c: Choice, part: Obj) {
  const entry = control(c).split("/")[0]!;
  const view = { public_id: "example", section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "Keep my words", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [part] } };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: [entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: view.public_id, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(html + '<script id="lg-section-data" type="application/json">' + JSON.stringify(view) + '</script>');
  const posts: Obj[] = [];
  const fetch = (url: string, init: Obj = {}) => {
    if (url !== API + presets) return new Promise(() => {});
    if (init.method === "POST") posts.push(JSON.parse(init.body));
    return s.ask(url, { ...init, method: init.method ?? "GET" });
  };
  const ui = runInNewContext(SECTION_STUDIO_SCRIPT.split("  // --- first paint")[0] + `
    selectComponent(state.content.components[0].question_id);
    return window.__LG_INSPECTOR__; }());`, { document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    URL, URLSearchParams, setTimeout() {}, clearTimeout() {}, fetch });
  const draft = (): Obj => structuredClone(ui.collect(ui.studio.selected()).record);
  const field = (selector: string) => document.querySelector(`[data-insp-entry="${entry}"] ${selector}`)!;
  const action = (name: string) => field("[data-m01-" + name + "]");
  const status = () => action("status").textContent;
  return {
    draft, posts, status,
    choose() { field(`[data-insp-control="${control(c)}"] [data-insp-option="${c.label}"]`).click(); },
    async save(name: string) {
      action("save").click();
      action("name").value = name;
      action("save-confirm").click();
      await vi.waitFor(() => expect(status()).toContain("Saved “" + name + "”"));
      return posts[0]!;
    },
    async open() {
      action("apply").click();
      await vi.waitFor(() => expect(status()).not.toContain("Loading"));
    },
    pick(name: string) { action("looks").value = name; action("looks").fire("change"); },
  };
}

const source = (c: Choice): Obj => c.part === "Title"
  ? { type: "QuestionHeadline", question_id: "source", bind: "section_headline" }
  : { type: "ContinueButton", question_id: "source", props: { label: "Start" } };

it.each(choices)("T361.1-1 $part $label alone survives POST and GET as one setting", async c => {
  const p = panel(c, source(c));
  p.choose();
  const before = p.draft();
  expect(before.props.dyn).toEqual(c.part === "Title" ? { title_appearance: { size: c.value } } : { button_look: { look: c.value } });
  const posted = await p.save(c.label);
  expect(posted).toEqual({ name: c.label, component_type: before.type, props_subset: {}, overrides: {},
    look: c.part === "Title" ? { size: c.value } : { look: c.value } });
  expect(p.status()).toContain("(1 setting)");
  expect((await s.send("GET", presets)).items).toContainEqual(expect.objectContaining(posted));
  expect(p.draft()).toEqual(before);
}, 20000);

it.each(focus)("T361.1-2 $part opening and picking nothing has no writes, old looks still apply", async c => {
  const part = source(c), p = panel(c, part), name = "Earlier " + c.part;
  await s.send("POST", presets, { name, component_type: part.type, overrides: { featureColor: "accent" }, props_subset: {} });
  await p.open();
  p.pick("");
  expect(p.draft()).toEqual(part);
  expect(p.posts).toEqual([]);
  p.pick(name);
  expect(p.draft()).toEqual({ ...part, design_overrides: { featureColor: "accent" } });
}, 20000);

it.each([
  { was: { size: "large" }, want: { size: "large" }, over: { size_px: 21 } },
  { was: { size: "large", size_px: 22 }, want: { size_px: 22 }, over: { size: "medium" } },
])("T361.1-1 Title saved before with $was copies its drawn size only", async ({ was, want, over }) => {
  const c = choices[0], name = "Old " + JSON.stringify(was);
  const title = (appearance: Obj) => ({ ...source(c), props: { dyn: { title_appearance: appearance } } });
  const posted = await panel(c, title(was)).save(name);
  expect(posted.look).toEqual(want);
  const p = panel(c, title({ ...over, line: true }));
  await p.open();
  p.pick(name);
  expect(p.draft()).toEqual(title({ ...want, line: true }));
}, 20000);

it.each(choices)("T361.1-2 $part $label replaces just its setting through section Save and reload", async c => {
  const one = await screen(s, c, "apply-" + c.value.replace("_", "-"));
  const path = "/sections/" + one.id, index = c.part === "Title" ? 0 : 1;
  const parts = s.stored(one.id), target = parts[index]!;
  target.props = { ...target.props, dyn: c.part === "Title" ? { title_appearance: { line: true } }
    : { button_look: { width: "full", sub_line: "Keep this", look: c.value === "soft" ? "fill" : "soft" } } };
  if (c.part === "Title") target.look = { headline: { "text.size": 19, "text.weight": 700 } };
  s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({ components: parts }), one.id);
  const view = (await s.send("GET", path + "?look_view=1")).content_json;
  const p = panel(c, view.components[index]);
  const from = panel(c, source(c));
  from.choose();
  const name = "Apply " + c.label;
  await from.save(name);
  await p.open();
  p.pick(name);
  expect(p.status()).toContain("1 setting changed");
  view.components[index] = p.draft();
  await s.send("PATCH", path, { content_json: view }, { "X-Lg-Look-Read-Back": "1" });
  if (c.part === "Title") target.look.headline["text.size"] = c.px;
  else target.props.dyn.button_look.look = c.value;
  expect(s.stored(one.id)).toEqual(parts);
  const again = panel(c, (await s.send("GET", path + "?look_view=1")).content_json.components[index]);
  await again.open();
  again.pick(name);
  expect(again.status()).toContain("already has");
  const saved = await again.save("Reload " + c.label);
  expect(again.status()).toContain("(1 setting)");
  expect(saved.look).toEqual(c.part === "Title" ? { size: c.value } : { look: c.value });
}, 20000);

it.each([
  ["QuestionHeadline", { size: "small" }], ["QuestionHeadline", { size_px: 999 }],
  ["QuestionHeadline", { size: "large", size_px: 22 }],
  ["ContinueButton", { sub_line: "words" }], ["ContinueButton", { look: "unknown" }],
  ["ContinueButton", { look: { label: "words" } }], ["GridContainer", { look: "outline" }],
])("T361.1-1 %s rejects invalid or unrelated look values %j", async (component_type, look) => {
  const result = await s.ask(API + presets, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Invalid", component_type, look }) });
  expect(result.status).toBe(400);
});
