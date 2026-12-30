import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, type StudioSectionView, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const copy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { content_json: string }[] = JSON.parse(readFileSync(existsSync(snapshot) ? snapshot : copy, "utf8"));
function tree(nodes: LeadgenComponentNode[]): LeadgenComponentNode[] {
  return nodes.flatMap(node => [node, ...tree(node.children ?? [])]);
}
const components = rows.flatMap(row => tree(JSON.parse(row.content_json).components));
const entries: Record<string, string> = { name: "NameFieldsGroup", address: "AddressAutocompleteQuestion",
  zip: "ZIPInputQuestion", dropdown: "DropdownQuestion", car: "ImageCardAnswerGrid", contact: "Stack", button: "ContinueButton" };
function fixture(entry: string): LeadgenComponentNode {
  const node = components.find(item => item.type === entries[entry === "amount" ? "zip" : entry]
    && (entry !== "car" || item.props?.choice_source === "vehicle")
    && (entry !== "contact" || item.children?.map(c => c.type).join() === "NameFieldsGroup,EmailInputQuestion,PhoneInputQuestion")
    && (entry !== "name" || item.props?.fields)
    && (entry !== "dropdown" || item.choices?.length));
  if (!node) throw new Error("Missing saved " + entry);
  const result = structuredClone(node);
  if (entry === "amount") {
    const from = SECTION_STUDIO_SCRIPT.indexOf("  var ACCEPT_FORMAT_TYPE =");
    const to = SECTION_STUDIO_SCRIPT.indexOf("  function inlineEditKeyFor(", from);
    new Script(SECTION_STUDIO_SCRIPT.slice(from, to) + "\nsetAcceptFormat(node, 'currency')").runInNewContext({ node: result, afterModelChange() {} });
  }
  return result;
}

const scripts = new Script(dynInspectorGroups().filter(group => ["choice_look", "after_answer"].includes(group.key))
  .map(group => "(function(){" + group.script + "}());").join("\n") + "\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
interface Client {
  studio: object;
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
}
function open(entry: string, node: LeadgenComponentNode, live = false) {
  const id = "part-" + entry;
  const document = miniDocument('<html><head></head><body>' + renderInspectorV2({ sectionPublicId: null, quoteId: null, live }, { entries: [id] }) + '</body></html>');
  const groups: Record<string, unknown> = {};
  const state = { content: { components: [node] }, continue_mode: "button" };
  const client: Client = scripts.runInNewContext({ document, state, selectedNode: () => node,
    window: { addEventListener() {}, confirm: () => true, __LG_STUDIO_DYN__: { _groups: groups, group(key: string, value: unknown) { groups[key] = value; } } } });
  client.studio = { selected: () => node, state: () => state, on() {} };
  client.select(node);
  function field(suffix: string) {
    const row = document.querySelector('[data-insp-control="' + id + "/" + suffix + '"]')!;
    expect(row.hasAttribute("data-insp-pending"), suffix).toBe(false);
    return row;
  }
  return { client, field };
}
function setPath(node: object, path: string, value: unknown) {
  const keys = path.split(".");
  let target = node as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) target = (target[key] ??= {}) as Record<string, unknown>;
  target[keys.at(-1)!] = value;
}

// Seed the non-default on a copy of the exported component, then exercise the actual rendered control and collector.
const edits = [
  ["name", "style/question-label-on-the-page", "props.dyn.field_appearance.label", "show", "hide", "Show", "Hide"],
  ["amount", "style/look", "props.dyn.field_appearance.look", "sign", "above", "Box with sign", "Label above"],
  ["dropdown", "style/look", "props.dyn.field_appearance.look", "arrow", "closed", "Box with arrow", "Closed box"],
  ["name", "content/first-name/icon-in-the-box", "props.firstIcon", "home", "star"],
  ["name", "content/last-name/icon-in-the-box", "props.lastIcon", "shield", "calendar"],
  ["address", "content/icon-in-the-box", "props.icon", "location", "car"],
  ["zip", "content/icon-in-the-box", "props.icon", "person", "star"],
  ["amount", "content/lowest", "props.min", -13, -2.5],
  ["amount", "content/highest", "props.max", 99999, 43210],
  ["name", "style/look", "props.dyn.field_appearance.look", "underline", "inside", "Underline", "Label inside"],
  ["address", "style/look", "props.dyn.field_appearance.look", "inside", "box", "Label inside", "Box only"],
  ["zip", "style/look", "props.dyn.field_appearance.look", "box", "underline", "Box only", "Underline"],
  ["button", "style/more-style/alignment", "props.dyn.button_style.align", "left", "right", "Left", "Right"],
  ["button", "style/more-style/shadow", "props.dyn.button_style.shadow", "none", "soft", "None", "Soft"],
  ["dropdown", "animation/when-the-list-opens", "props.dyn.answer_motion.list_opens", "fade", "slide_down", "Fade", "Slide down"],
  ["amount", "content/icon-in-the-box", "props.dyn.field_appearance.icon", "home", "star"],
  ["amount", "style/more-style/icon-colour", "props.dyn.field_appearance.icon_colour", "brand_primary", "accent"],
  ["zip", "style/more-style/icon-colour", "props.dyn.field_appearance.icon_colour", "text_muted", "accent"],
  ["dropdown", "style/more-style/icon-colour", "props.dyn.field_appearance.icon_colour", "text_muted", "accent"],
  ["car", "style/more-style/icon-colour", "props.dyn.field_appearance.icon_colour", "brand_primary", "accent"],
  ["car", "style/more-style/answer-text-colour", "props.choice_text.text_color_role", "brand_primary", "accent"],
  ["contact", "action/name-in-reports", "question_key", "Contact details", "Your details"],
] as const;
it.each(edits)("reopens %s/%s and changes only %s", (entry, suffix, path, start, end, oldCaption?, caption?) => {
  const id = "part-" + entry + "/" + suffix;
  expect(PENDING_CONTROLS[id]).toBeUndefined();
  const node = fixture(entry);
  setPath(node, path, start);
  expect(entryForNode(node)).toBe("part-" + entry);
  const { client, field } = open(entry, node);
  const row = field(suffix);
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  if (oldCaption && caption) {
    expect(row.querySelector('[data-insp-option="' + oldCaption + '"]')?.getAttribute("aria-pressed")).toBe("true");
    row.querySelector('[data-insp-option="' + caption + '"]')!.click();
  } else {
    const input = row.querySelector("select") ?? row.querySelector("input")!;
    expect(input.value).toBe(String(start));
    input.value = String(end);
    input.fire("change");
  }
  const expected = structuredClone(node);
  setPath(expected, path, end);
  expect(client.collect(node)).toEqual({ changed: true, record: expected });
  expect(validateSectionContent({ components: [expected] }).errors).toEqual([]);
});

it("resolves the saved three-child Contact without claiming ordinary Stacks", () => {
  const contact = fixture("contact");
  expect(entryForNode(contact)).toBe("part-contact");
  const oneBox: LeadgenComponentNode = { ...contact, children: contact.children!.slice(0, 1) };
  expect(entryForNode(oneBox)).not.toBe("part-contact");
});

it("keeps a legacy dropdown default on open, writes its real choice value, and clears only the superseded default", () => {
  const node = fixture("dropdown");
  const [first, second] = node.choices!;
  node.props = { ...node.props, default: first!.value };
  const { field, client } = open("dropdown", node);
  const pick = field("content/pre-picked-answer").querySelector("select")!;
  expect(pick.value).toBe(String(first!.value));
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  pick.value = String(second!.value);
  pick.fire("change");
  const props: Record<string, unknown> = { ...node.props, defaultValue: second!.value };
  delete props.default;
  expect(client.collect(node)).toEqual({ changed: true, record: { ...node, props } });
});

it("accepts Other… currency and clears an emptied numeric bound without touching its neighbour", () => {
  const node = fixture("amount");
  node.props = { ...node.props, currency: "CAD", min: -10, max: 1000 };
  const { field, client } = open("amount", node);
  const custom = field("content/currency-sign").querySelector("input")!;
  expect(custom.value).toBe("CAD");
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  custom.value = "CHF";
  custom.fire("input");
  const bound = field("content/lowest").querySelector("input")!;
  bound.value = "";
  bound.fire("input");
  const props: Record<string, unknown> = { ...node.props, currency: "CHF" };
  delete props.min;
  expect(client.collect(node)).toEqual({ changed: true, record: { ...node, props } });
});

it("keeps both saved name keys locked in the raw editor on a live section", () => {
  const node = fixture("name");
  const { field, client } = open("name", node, true);
  const raw = field("content/advanced/raw-part-data");
  raw.querySelector("[data-raw-edit]")!.click();
  const editor = raw.querySelector("[data-raw-editor]")!;
  editor.value = JSON.stringify({ ...node, props: { ...node.props, fields: ["replacement", "last"] } });
  raw.querySelector("[data-raw-apply]")!.click();
  expect(raw.querySelector("[data-raw-status]")?.textContent).toMatch(/Unlock/);
  expect(client.collect(node)).toEqual({ changed: false, record: node });
});

it("binds Question Grid rows to their saved children and the existing per-question editors", () => {
  const spec = SPEC_FILES.find(s => s.entries.includes("part-question-group"))!;
  const host = "part-question-group/content/questions-in-this-group";
  expect(spec.bindings[host]).toMatchObject({ kind: "widget", owns: ["children"],
    covers: [host, "part-question-group/content/per-question", "part-question-group/content/show-how-many-when"] });
});

it("preserves a legacy icon colour until the person picks a different role", () => {
  const node = fixture("zip");
  setPath(node, "design_overrides.iconColor", "brand_primary");
  const { field, client } = open("zip", node);
  const picker = field("style/more-style/icon-colour").querySelector("select")!;
  expect(picker.value).toBe("brand_primary");
  expect(client.collect(node)).toEqual({record:node, changed:false});
  picker.value = "accent";
  picker.fire("change");
  const {record, changed} = client.collect(node);
  expect(changed).toBe(true);
  expect(record.design_overrides?.iconColor).toBeUndefined();
  expect(record.props?.dyn).toMatchObject({field_appearance:{icon_colour:"accent"}});
});

it("reads the Address lookup default and preserves a saved provider until explicitly switched to Google Maps", () => {
  const node = fixture("address");
  node.props = {...node.props, provider:"previous-service"};
  const { field, client } = open("address", node);
  const picker = field("content/lookup-service").querySelector("select")!;
  expect(picker.value).toBe("previous-service");
  expect(picker.querySelectorAll("option").map(option=>option.textContent)).toContain("Google Maps");
  expect(client.collect(node)).toEqual({record:node, changed:false});
  picker.value = "google";
  picker.fire("change");
  expect(client.collect(node)).toEqual({record:{...node,props:{...node.props,provider:"google"}},changed:true});
});

it("uses the saved Name slots for reporting, independently of how many boxes are drawn", () => {
  const node = fixture("name");
  const names = node.props!.fields as string[];
  const {field, client} = open("name", node);
  const controls = field("action/save-the-answer-as").querySelectorAll("input");
  expect(controls.map(c=>c.value)).toEqual(names);
  expect(client.collect(node).changed).toBe(false);
  controls[0]!.value="visitor_given_name";
  controls[0]!.fire("input");
  expect(client.collect(node).record).toEqual({...node,props:{...node.props,fields:["visitor_given_name",names[1]]}});
});

it.each([
  ["name","content/boxes","First only","props.dyn.field_appearance.boxes","first"],
  ["car","style/picked-answer-looks","Outline","props.dyn.field_appearance.marker","outline"],
  ["car","style/question-label-on-the-page","Hide","props.dyn.choice_look.label","hidden"],
] as const)("changes the %s %s catalogue choice and reopens it", (entry, suffix, label, path, stored) => {
  const node=fixture(entry);
  const {field,client}=open(entry,node);
  expect(client.collect(node).changed).toBe(false);
  field(suffix).querySelector('[data-insp-option="'+label+'"]')!.click();
  const expected=structuredClone(node);
  setPath(expected,path,stored);
  expect(client.collect(node)).toEqual({record:expected,changed:true});
  expect(validateSectionContent({components:[expected]}).errors).toEqual([]);
  expect(open(entry,expected).field(suffix).querySelector('[data-insp-option="'+label+'"]')?.getAttribute("aria-pressed")).toBe("true");
});

it("saves a vehicle subtitle toggle without changing its source or its database choices", () => {
  const node=fixture("car");
  const {field,client}=open("car",node);
  const toggle=field("style/show-each-answer-s-small-line-under-its-label").querySelector("input")!;
  expect(client.collect(node).changed).toBe(false);
  toggle.checked = true;
  toggle.fire("change");
  const expected=structuredClone(node);
  setPath(expected,"props.dyn.field_appearance.subtitles",true);
  expect(client.collect(node)).toEqual({record:expected,changed:true});
  expect(validateSectionContent({components:[expected]}).errors).toEqual([]);
});

// Use the production initializer used by the existing Studio dropdown binding tests. Structural tools mutate
// the selected record or containing list synchronously and therefore need the real Studio collectSection path.
let studioScript: Script;
function studio(entry:string, component:LeadgenComponentNode) {
  const data: StudioSectionView = {public_id:"P04-section", section_name:"Questions", status:"active", activity:"Insurance",
    vertical:"Car", headline_text:"Details", subheadline_text:null, continue_mode:"button",address_validation_enabled:false,
    content:{components:[component]}};
  const render=engine.renderInspectorV2;
  const limited=vi.spyOn(engine,"renderInspectorV2").mockImplementation(ctx=>render(ctx,{entries:["part-"+entry]}));
  let html;
  try { html=renderSectionStudio(data,{status:"ok",publishable:true,required_fields_total:0,required_mapped_total:0,required_missing_total:0},
    "",false,0,false,[],{sectionPublicId:data.public_id, quoteId:null, live:false}); } finally { limited.mockRestore(); }
  const document=miniDocument('<html><head></head><body>'+html+'<script id="lg-section-data" type="application/json">'+
    JSON.stringify(data).replace(/</g,"\\u003c")+'</script></body></html>');
  // Native grid controls receive the same bubbling events and select collections
  // as their visible inspector mirrors.
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    Object.defineProperty(el, "dispatchEvent", {value: (event: Event) => !el.fire(event.type).defaultPrevented});
    if (tag.toLowerCase() === "select") Object.defineProperty(el, "options", {get: () => el.querySelectorAll("option")});
    return el;
  };
  if (!studioScript) {
    const until=SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
    studioScript=new Script(SECTION_STUDIO_SCRIPT.slice(0,until) +
      "return { select:selectComponent, collect:collectSection, starter:insertQuestionsOnOneScreen, selected:selectedNode }; }());");
  }
  const ui=studioScript.runInNewContext({document,Event,URL,URLSearchParams,fetch:async()=>Response.json({}),setTimeout:vi.fn(),clearTimeout:vi.fn(),
    window:{location:{search:"?inspector=2",href:"https://studio.test/"},addEventListener(){},confirm:()=>true}}) as {
      select(id:string):void; collect():{content_json:string};starter():void;selected():LeadgenComponentNode;
    };
  ui.select(component.question_id);
  return {ui,document,section:()=>JSON.parse(ui.collect().content_json).components as LeadgenComponentNode[],
    field:(suffix:string)=>document.querySelector('[data-insp-control="part-'+entry+'/'+suffix+'"]')!};
}

it.each(["amount","zip","address"])("swaps %s to Email through the real Studio and retains its unique answer mapping", entry => {
  const node=fixture(entry);
  const {field,section}=studio(entry,node);
  const picker=field("content/kind-of-answer").querySelector("select")!;
  expect(picker.querySelectorAll("option")).toHaveLength(8);
  expect(section()).toEqual([node]);
  picker.value="email";
  picker.fire("change");
  const [result]=section();
  expect(result).toMatchObject({type:"EmailInputQuestion",question_id:node.question_id, props:{format:"email"}});
  expect(result!.internal_field).toBeTruthy();
  expect(validateSectionContent({components:[result!]}).errors).toEqual([]);
});

it("toggles dropdown search in Studio without changing choices, stored value, or sibling props", () => {
  const node=fixture("dropdown");
  const {field,section}=studio("dropdown",node);
  const toggle=field("content/search-inside-the-list").querySelector("input")!;
  expect(section()).toEqual([node]);
  toggle.checked=true;
  toggle.fire("change");
  expect(section()).toEqual([{...node,type:"SearchableDropdownQuestion"}]);
});

it("ungroups the actual stored Contact without dropping or renaming any answer", async () => {
  const node=fixture("contact");
  const {field,section}=studio("contact",node);
  expect(section()).toEqual([node]);
  field("content/group-tools").querySelectorAll("button").find(b=>b.textContent==="Ungroup")!.click();
  expect(section()).toEqual(node.children);
  const { savedParts } = await import("./helpers/catalogue-saved-parts");
  const grouped = await savedParts([node]);
  const separate = await savedParts(section());
  expect(separate.html).not.toBe(grouped.html);
  expect(separate.nodes.map(n=>n.type)).toEqual(node.children!.map(n=>n.type));
});

it("edits the actual Studio QuestionGrid starter and shows its move and condition rows", () => {
  const {ui,field,section}=studio("question-group",fixture("zip"));
  ui.starter();
  const grid=ui.selected();
  const [first]=grid.children!;
  const list=field("content/questions-in-this-group");
  const label=list.querySelector('[data-grid-q-field="label"]')!;
  expect(label.value).toBe(first!.props?.label);
  label.value="Is this your car?";
  label.fire("input");
  label.fire("change");
  const edited=()=>section().find(n=>n.type==="QuestionGrid")!;
  expect(edited().children![0]!.props?.label).toBe("Is this your car?");
  // The two covered rows carry Studio's own per-question move buttons and dependency rows. Reorder and condition edits
  // are driven in Chromium (B/R6/P04/drive.mjs gridReorder, gridCondition): this fake DOM does not replay the engine's
  // mirrored-row forwarding.
  expect(field("content/show-how-many-when").querySelectorAll('[aria-label="Trigger question"]').length).toBeGreaterThan(0);
  expect(field("content/per-question").querySelectorAll("button").some(button => button.textContent === "↓")).toBe(true);
});

