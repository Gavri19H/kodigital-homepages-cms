import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { readAnswerToast, toastStyle, validateAnswerToast } from "../src/public/leadgen/dynamic/r6-p11/toast-model";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const sections: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
type Question = LeadgenComponentNode & { props: { dyn: Record<string, unknown> } };
const walk01 = sections.find(row => row.id === 84)!;
function question(id = walk01.id): Question {
  const parts: Question[] = JSON.parse(sections.find(row => row.id === id)!.content_json).components;
  return parts.find(part => part.props?.dyn?.after_answer)!;
}
const appearance = { bar_colour: "own_0f1f3d", icon_colour: "own_369fff", text_size_px: 13 };
const bar = { look: "solid", corners: "rounded", position: "bottom", width: "full", height: "custom", height_px: 46, ...appearance };
const entry = "part-answer-toast";
const script = new Script(inspectorClientScript());
function open(node: Question, sectionPublicId = walk01.public_id) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: 16, sectionPublicId }, { entries: [entry] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    populate(entry: string, node: Question): void;
    collect(node: Question): { record: Question; changed: boolean };
  } };
  script.runInNewContext({ document, window, Event });
  const panel = window.__LG_INSPECTOR__;
  panel.populate(entry, node);
  const field = (id: string) => document.querySelector(`[data-insp-control="${entry}/style/${id}"] [data-insp-input]`)!;
  return { document, field, save: () => panel.collect(node) };
}

it("Walk 01 opens untouched and Save writes no toast settings", () => {
  const node = question();
  const before = JSON.stringify(node);
  const { save } = open(node);
  const result = save();
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(before);
});

it("sets, reopens and clears the three toast rows without changing the question or messages", () => {
  const node = question();
  const before = structuredClone(node);
  const editor = open(node);
  const bg = editor.field("bar-colour"), icon = editor.field("icon-colour"), size = editor.field("text-size");
  for (const select of [bg, icon]) {
    expect(select?.value).toBe("");
    expect(select.querySelectorAll("option").map(option => option.value)).toEqual(expect.arrayContaining([...FUNNEL_TOKEN_ROLES]));
    Object.assign(select, { dispatchEvent: (event: Event) => !select.fire(event.type).defaultPrevented });
  }
  const hex = bg.closest("[data-insp-control]")!.querySelector("[data-insp-hex]")!;
  hex.value = "#0F1F3D";
  hex.fire("change");
  expect(bg.value).toBe(appearance.bar_colour);
  icon.value = "accent";
  icon.fire("change");
  size.value = "13";
  size.fire("input");
  editor.document.querySelector('[data-r6-toast-look="solid"]')!.click();
  const result = editor.save();
  expect(result.changed).toBe(true);
  expect(result.record.props.dyn).toEqual({ ...before.props.dyn, answer_toast: { ...appearance, icon_colour: "accent", look: "solid" } });
  const reopened = open(result.record);
  expect(reopened.field("bar-colour").value).toBe(appearance.bar_colour);
  expect(reopened.field("bar-colour").closest("[data-insp-control]")!.querySelector("[data-insp-hex]")!.value.toLowerCase()).toBe("#0f1f3d");
  expect(reopened.field("icon-colour").value).toBe("accent");
  expect(reopened.field("text-size").value).toBe("13");
  expect(reopened.save().changed).toBe(false);
  for (const id of ["bar-colour", "icon-colour", "text-size"]) {
    const input = reopened.field(id);
    input.value = "";
    input.fire("change");
  }
  expect(reopened.save().record.props.dyn).toEqual({ ...before.props.dyn, answer_toast: { look: "solid" } });
});

it.each([84, 85, 81])("publishes the styled answer toast on Walk section %i and draws it in Studio", id => {
  const part = question(id);
  part.props.dyn.answer_toast = bar;
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
  expect(toPublicComponent(part).dyn?.answer_toast).toEqual(bar);
  const draw = () => renderSectionComponents([part], getFunnelDesign());
  expect(draw()).not.toContain("data-r6-toast-preview");
  const preview = miniDocument(withPlainMediaUrls(draw)).querySelector("[data-r6-toast-preview]")!;
  expect(preview.parentNode?.getAttribute("style")).toContain("width:100vw");
  expect(preview.getAttribute("style")).toContain("max-width:min(28rem,calc(100% - 40px))");
  expect(preview.getAttribute("style")?.toLowerCase()).toContain("--lg-dyn-toast-bg:#0f1f3d");
  expect(preview.getAttribute("style")).toContain("font-size:13px");
  expect(preview.getAttribute("style")?.toLowerCase()).toContain("--lg-dyn-toast-icon:#369fff");
  expect(preview.querySelector('[aria-hidden="true"]')?.textContent).toBe("✓");
  Object.assign(part.props.dyn.after_answer!, { icon: "none" });
  const withoutIcon = miniDocument(withPlainMediaUrls(draw)).querySelector("[data-r6-toast-preview]")!;
  expect(withoutIcon.querySelector('[aria-hidden="true"]')).toBeNull();
});

it("supports every theme role on both axes and keeps bare toast styles unchanged", () => {
  expect(toastStyle({ width: "full" }, false)).toBe("width:100%;max-width:100%;box-sizing:border-box");
  for (const role of FUNNEL_TOKEN_ROLES) {
    const settings = { bar_colour: role, icon_colour: role };
    const toast = readAnswerToast(settings);
    expect(toast).toEqual(settings);
    expect(toastStyle(toast!, true)).toContain(`--lg-dyn-toast-bg:var(--lg-dyn-role-${role}`);
    expect(toastStyle(toast!, true)).toContain(`--lg-dyn-toast-icon:var(--lg-dyn-role-${role}`);
  }
});

it.each([
  ["bar_colour", "red"], ["bar_colour", "own_fff"], ["icon_colour", "accent;display:none"],
  ["text_size_px", "13"], ["text_size_px", 13.5], ["text_size_px", -1], ["text_size_px", 999],
] as const)("rejects invalid %s = %s and drops it from projection", (key, value) => {
  const settings = { look: "solid", [key]: value };
  expect(validateAnswerToast(settings)).toEqual([expect.objectContaining({ code: "invalid_answer_toast", path: key })]);
  expect(readAnswerToast(settings)).toEqual({ look: "solid" });
});

it("styles the live message in the shared visitor and Play pack", async () => {
  const part = question();
  part.props.dyn.answer_toast = { ...bar, leave: "stays" };
  const comp = toPublicComponent(part);
  const document = miniDocument('<head></head><body><div id="lg-funnel-root"><main class="lg-content"><div id="question"></div></main>' +
    '<div data-l2-toast="bottom" role="status">You\'re never walking alone here.</div></div></body>');
  const source = document.querySelector("[data-l2-toast]")!;
  Object.assign(source.style, { setProperty: vi.fn() });
  document.createElement = tag => Object.defineProperty(new MiniNode(tag), "id", { writable: true });
  Object.assign(document.head!, { append: (node: MiniNode) => document.head!.appendChild(node) });
  // Mini DOM has no :not() selector. Supply L2's active node for the pack's source lookup.
  const query = document.querySelector;
  document.querySelector = selector => selector.startsWith("[data-l2-toast]:not(") ? source : query(selector);
  type Hooks = { decorateComponent(component: typeof comp, element: MiniNode): void; answer(key: string): void };
  const register = vi.fn<(id: string, hooks: Hooks) => void>();
  vi.stubGlobal("window", { __LG_DYN__: { register } });
  vi.stubGlobal("document", document);
  await vi.importActual("../src/public/leadgen/dynamic/r6-p11/client/pack");
  const hooks = register.mock.calls[0]![1];
  hooks.decorateComponent(comp, document.getElementById("question")!);
  hooks.answer(comp.internal_field!);
  await Promise.resolve();
  const styled = document.querySelector("[data-r6-toast]")!;
  expect(styled?.textContent).toBe(source.textContent);
  expect(styled.getAttribute("role")).toBe("status");
  expect(styled.hasAttribute("data-r6-toast-tick")).toBe(true);
  expect(styled.style.cssText?.toLowerCase()).toContain("--lg-dyn-toast-bg:#0f1f3d");
  expect(styled.style.cssText?.toLowerCase()).toContain("--lg-dyn-toast-icon:#369fff");
  expect(styled.style.cssText).toContain("font-size:13px");
  expect(styled.style.cssText).toContain("min-height:46px");
  expect(styled.style.cssText).toContain("calc(100% - 40px)");
  expect(document.head!.textContent).toContain("background:var(--lg-dyn-toast-icon)");
});

it("A30 Walk 01 follows the saved theme's bottom placement and omits the sample in Play", () => {
  const part = question();
  const { position: _, ...inherited } = bar;
  part.props.dyn.answer_toast = inherited;
  const theme = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/kv/lg-funnel-themes.json", import.meta.url), "utf8"));
  const dyn = theme["thm_new-theme-2"].dyn;
  expect(dyn.toast.place).toBe("bottom");
  const draw = (runtime: boolean) => withPlainMediaUrls(() => renderSectionComponents([part], getFunnelDesign(), {
    headline_text: "", subheadline_text: null, preview: { runtime, theme: dyn },
  }));
  expect(draw(false)).toContain('data-r6-toast-preview="bottom"');
  expect(draw(false)).toContain("max-width:min(28rem,calc(100% - 40px))");
  expect(draw(true)).not.toContain("data-r6-toast-preview");
});

it("X2 A30 Walk 22 exposes Width in Style and draws a full pinned bar with 20px gutters", () => {
  const node = question(81);
  node.props.dyn.answer_toast = { position: "bottom", look: "solid", ...appearance };
  const editor = open(node);
  expect(editor.save().changed).toBe(false);
  const width = '[data-insp-control="part-answer-toast/style/width-in-its-row"]';
  const field = editor.document.querySelector(width);
  expect(field?.hidden).toBe(false);
  field!.querySelector('[data-insp-option="Full"]')!.click();
  const saved = editor.save().record;
  expect(toPublicComponent(saved).dyn?.answer_toast).toMatchObject({ width: "full", ...appearance });
  const reopened = open(saved);
  expect(reopened.save().changed).toBe(false);
  expect(reopened.document.querySelector(width + ' [aria-pressed="true"]')?.textContent).toBe("Full");
  const style = toastStyle(readAnswerToast(saved.props.dyn.answer_toast)!, false);
  expect(style).toContain("width:100%;max-width:min(28rem,calc(100% - 40px))");
  const preview = withPlainMediaUrls(() => renderSectionComponents([saved], getFunnelDesign()));
  expect(preview).toContain("width:100%;max-width:min(28rem,calc(100% - 40px))");
  reopened.document.querySelector(width + ' [data-insp-option="Auto"]')!.click();
  expect(reopened.save().record).toEqual(node);
});

it("R7 Z A30 Walk 22 pins Full within the column without setting any colours or text size", () => {
  const walk22 = sections.find(section => section.id === 81)!;
  const node = question(walk22.id);
  expect(node.props.dyn.answer_toast).toBeUndefined();
  const editor = open(node, walk22.public_id);
  expect(editor.save().changed).toBe(false);
  editor.document.querySelector('[data-insp-option="Full"]')!.click();
  editor.document.querySelector('[data-insp-option="Bottom of the screen"]')!.click();
  const saved = editor.save().record;
  const toast = toPublicComponent(saved).dyn?.answer_toast;
  expect(toast).toEqual({ width: "full", position: "bottom" });
  expect(open(saved, walk22.public_id).save().changed).toBe(false);

  // 20px each side at 390 (350px), capped at 28rem at 1280 (448px).
  const width = "width:100%;max-width:min(28rem,calc(100% - 40px));box-sizing:border-box";
  expect(toastStyle(readAnswerToast(toast)!, false)).toContain(width);
  const draw = (studio: boolean, runtime: boolean) => withPlainMediaUrls(() => renderSectionComponents([saved], getFunnelDesign(), {
    headline_text: "", subheadline_text: null, preview: { studio, runtime },
  }));
  const preview = '[data-r6-toast-preview="bottom"]';
  const pinned = miniDocument(draw(true, false)).querySelector(preview)!;
  expect(pinned.getAttribute("style")).toContain("position:fixed");
  expect(pinned.getAttribute("style")).toContain(width);
  expect(miniDocument(draw(false, false)).querySelector(preview)?.parentNode?.getAttribute("style")).toContain("width:100vw");
  expect(draw(true, true)).not.toContain("data-r6-toast-preview");
});
