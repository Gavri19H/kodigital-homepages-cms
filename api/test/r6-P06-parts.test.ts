import { studioEvents } from "./helpers/mini-dom";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

type Node = LeadgenComponentNode;
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const sections: { id: number; content_json: string | null }[] = existsSync(snapshot)
  ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
function snapshotPart(sectionId: number, copy: Node): Node {
  if (!sections.length) return copy;
  const row = sections.find(section => section.id === sectionId)!;
  function find(nodes: Node[]): Node | undefined {
    for (const node of nodes) {
      if (node.question_id === copy.question_id) return node;
      const child = find(node.children || []);
      if (child) return child;
    }
  }
  const node = find(JSON.parse(row.content_json!).components);
  expect(node).toBeDefined();
  return node!;
}
const divider = snapshotPart(32, { type: "Spacer", question_id: "q_mslo5751_5any", props: { variant: "line" } });
const badge = snapshotPart(54, { type: "TextBlock", question_id: "q_trust", props: {
  role: "reassurance", text: "Free · No obligation · Your information is secure",
} });
const logo = { mediaId: "2026/08/18/fc0a5e52-3d12-4557-9113-19d69849f295.png", alt: "AllState", size: "m" };
const design = getFunnelDesign();
function open(node: Node, entry: string) {
  const throughTrust = entry === "part-text" && (node.props?.role === "reassurance" || node.props?.role === "secure_badge");
  const entries = throughTrust ? ["part-trust", entry] : [entry];
  const html = renderInspectorV2({ quoteId: null, live: true, sectionPublicId: null }, { entries });
  const document = miniDocument(html);
  const changed = vi.fn();
  const remove = vi.fn();
  const confirm = vi.fn(() => true);
  const siblings = [structuredClone(divider), node];
  const groups: Record<string, unknown> = {};
  const window = { addEventListener() {}, confirm, __LG_STUDIO_DYN__: {
    _groups: groups, group: (key: string, implementation: unknown) => { groups[key] = implementation; },
  } };
  const scope = { document, window };
  if (entry === "part-text") {
    const background = dynInspectorGroups().find(group => group.key === "text_look")!;
    runInNewContext("(function () {" + background.script + "})();", scope);
  }
  const api = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", scope);
  api.studio = { ...studioEvents, selected: () => node, state: () => ({ content: { components: siblings } }), remove, afterModelChange: changed };
  if (throughTrust) {
    const textPanel = document.querySelector('[data-insp-entry="part-text"]')!;
    Object.assign(textPanel, { insertBefore(child: MiniNode, before: MiniNode | null) {
      textPanel.appendChild(child);
      if (before) {
        textPanel.childNodes.pop();
        textPanel.childNodes.splice(textPanel.childNodes.indexOf(before), 0, child);
      }
      return child;
    } });
    api.select(node);
    document.querySelector('[data-insp-entry="part-trust"]')!.querySelector('[data-insp-view="part-text"]')!.click();
    expect(textPanel.hidden).toBe(false);
  } else api.select(node);
  const bytes = JSON.stringify(node);
  expect(api.collect(node)).toEqual({ changed: false, record: node });
  expect(api.canSave()).toBe(false);
  const field = (name: string) => {
    const row = document.querySelector('[data-insp-control="' + entry + '/' + name + '"]')!;
    expect(row.hasAttribute("data-insp-pending"), name).toBe(false);
    return row;
  };
  function result() {
    const edit = api.collect(node);
    expect(edit.changed).toBe(true);
    expect(JSON.stringify(node)).toBe(bytes);
    expect(validateSectionContent({ components: [edit.record] }).errors).toEqual([]);
    return edit.record;
  }
  return { field, result, siblings, changed, remove, confirm, api };
}

const look = { word_middle_line: "or", line: "thick", line_width: "short_centred", line_colour: "success" };
it.each([
  ["content/word-in-the-middle-of-the-line", "word_middle_line", "or", "and", "and"],
  ["style/line", "line", "Thick", "Dashed", "dashed"],
  ["style/line-width", "line_width", "Short, centred", "Full", "full"],
  ["style/line-colour", "line_colour", "success", "text_muted", "text_muted"],
] as const)("opens and changes just the stored divider setting %s", (id, key, current, pick, expected) => {
  const node = { ...divider, props: { ...divider.props, dyn: { divider_look: look } } };
  const ui = open(node, "part-divider");
  const row = ui.field(id);
  if (id === "content/word-in-the-middle-of-the-line") {
    const input = row.querySelector("input")!;
    expect(input.value).toBe(current);
    input.value = pick;
    input.fire("input");
  } else if (id === "style/line-colour") {
    const input = row.querySelector("select")!;
    expect(input.value).toBe(current);
    input.value = pick;
    input.fire("change");
  } else {
    expect(row.querySelector('[aria-pressed="true"]')!.textContent).toBe(current);
    row.querySelector('[data-insp-option="' + pick + '"]')!.click();
  }
  const next: Record<string, unknown> = { ...look, [key]: expected };
  expect(ui.result()).toEqual({ ...node, props: { ...node.props, dyn: { divider_look: next } } });
  const invalid = { ...node, props: { ...node.props, dyn: { divider_look: { ...look, [key]: [] } } } };
  expect(validateSectionContent({ components: [invalid] }).errors.some(e => e.path.endsWith(key))).toBe(true);
  expect(ui.api.seedNewPart("Spacer").dyn?.divider_look).toBeUndefined();
});

it("clears only line settings on switching the saved divider to empty space", () => {
  const node = { ...divider, props: { ...divider.props, dyn: { divider_look: look, motion: { line_draws: "left" } } } };
  const ui = open(node, "part-divider");
  ui.field("content/kind").querySelector('[data-insp-option="Empty space"]')!.click();
  expect(ui.result().props?.dyn?.divider_look).toBeUndefined();
});

it("draws the saved divider word and strokes in the script-free canvas", () => {
  const node = { ...divider, props: { ...divider.props, dyn: { divider_look: look } } };
  expect(answerMediaPreviewCss([node])).toContain("attr(data-lg-divider-word)");
  expect(answerMediaPreviewCss([divider])).not.toContain("attr(data-lg-divider-word)");
  expect(withPlainMediaUrls(() => renderComponent(node, design))).toContain('data-lg-divider-word="or"');
});

// C-11: catalogue soft box model (20-content.js:139-141): a Background row and a separate Box shape row.
it("keeps the box background and size when the shape changes", () => {
  const node = { ...badge, props: { ...badge.props, role: "body", dyn: { text_look: {
    size: "large", box_shape: "pill", background: "soft_box_theme_colour",
  } } } };
  const ui = open(node, "part-text");
  const background = ui.field("style/background");
  const shape = ui.field("style/box-shape");
  expect(background.querySelectorAll("[data-l3-text-box]")).toHaveLength(0);
  expect(background.querySelectorAll("[data-insp-option]").map(chip => chip.getAttribute("data-insp-option")))
    .toEqual(["None", "Soft box in a theme colour"]);
  expect(shape.querySelectorAll("[data-insp-option]").map(chip => chip.getAttribute("data-insp-option"))).toEqual(["Box", "Pill"]);
  expect(background.querySelector('[aria-pressed="true"]')!.textContent).toBe("Soft box in a theme colour");
  expect(shape.querySelector('[aria-pressed="true"]')!.textContent).toBe("Pill");
  expect(shape.hidden).toBe(false);
  shape.querySelector('[data-insp-option="Box"]')!.click();
  expect(ui.result().props.dyn.text_look).toEqual({ size: "large", background: "soft_box_theme_colour" });
  shape.querySelector('[data-insp-option="Pill"]')!.click();
  expect(ui.api.collect(node)).toEqual({ changed: false, record: node });
  background.querySelector('[data-insp-option="None"]')!.click();
  expect(shape.hidden).toBe(true);
  expect(ui.result().props.dyn.text_look).toEqual({ size: "large" });
  background.querySelector('[data-insp-option="Soft box in a theme colour"]')!.click();
  expect(shape.hidden).toBe(false);
  // The shape row kept its Pill choice while hidden; what it shows is what is saved.
  expect(shape.querySelector('[aria-pressed="true"]')!.textContent).toBe("Pill");
  expect(ui.api.collect(node)).toEqual({ changed: false, record: node });
  shape.querySelector('[data-insp-option="Box"]')!.click();
  expect(ui.result().props.dyn.text_look).toEqual({ size: "large", background: "soft_box_theme_colour" });
  const fresh = ui.api.seedNewPart("TextBlock");
  expect(fresh.dyn?.text_look).toBeUndefined();
});

it("adds a soft box to plain text without any other setting and hides Box shape until then", () => {
  const node = { ...badge, props: { ...badge.props, role: "body" } } as Node;
  const ui = open(node, "part-text");
  const background = ui.field("style/background");
  const shape = ui.field("style/box-shape");
  expect(background.querySelector('[aria-pressed="true"]')!.textContent).toBe("None");
  expect(shape.hidden).toBe(true);
  background.querySelector('[data-insp-option="Soft box in a theme colour"]')!.click();
  expect(shape.hidden).toBe(false);
  expect(shape.querySelector('[aria-pressed="true"]')!.textContent).toBe("Box");
  shape.querySelector('[data-insp-option="Pill"]')!.click();
  expect(ui.result()).toEqual({ ...node, props: { ...node.props, dyn: { text_look: {
    background: "soft_box_theme_colour", box_shape: "pill",
  } } } });
  background.querySelector('[data-insp-option="None"]')!.click();
  expect(ui.api.collect(node)).toEqual({ changed: false, record: node });
});

it("opens the saved badge glyph and draws None without reviving the implicit checkmark", () => {
  const node = { ...badge, props: { ...badge.props, icon: "🔒" } };
  const ui = open(node, "part-text");
  const row = ui.field("content/icon-before-the-text-reassurance-secure-badge");
  expect(row.querySelector('[aria-pressed="true"]')!.textContent).toBe("Emoji");
  row.querySelector('[data-p06-pick="None"]')!.click();
  const next = ui.result();
  expect(next).toEqual({ ...node, props: { ...node.props, icon: "" } });
  expect(renderComponent(next, design)).not.toContain(">✓</span>");
  expect(validateSectionContent({ components: [{ ...node, props: { ...node.props, icon: {} } }] }).errors.length).toBeGreaterThan(0);
  const body = { ...badge, props: { role: "body", text: "Secure" } };
  const bodyUi = open(body, "part-text");
  bodyUi.field("content/role").querySelector('[data-insp-option="Secure badge"]')!.click();
  const dependent = bodyUi.field("content/icon-before-the-text-reassurance-secure-badge");
  expect(dependent.querySelector('[data-p06-glyph]')!.value).toBe("🔒");
  expect(bodyUi.result().props).toEqual({ role: "secure_badge", text: "Secure" });
});

it("changes just one line of a kept success message", () => {
  const node: Node = { ...badge, type: "SuccessState", props: { heading: "Finished", message: badge.props!.text, icon: "✓" } };
  const ui = open(node, "part-older");
  const row = ui.field("content/still-editable-on-four-older-types/text");
  const input = row.querySelector('[data-p06-older="message"]')!;
  expect(input.value).toBe(badge.props!.text);
  input.value = "All done";
  input.fire("input");
  expect(ui.result()).toEqual({ ...node, props: { ...node.props, message: "All done" } });
  const secure = { ...node, type: "SecureFormBadge" as const, props: { text: "Remove this line" } };
  const secureUi = open(secure, "part-older");
  const secureInput = secureUi.field("content/still-editable-on-four-older-types/text").querySelector("textarea")!;
  secureInput.value = "";
  secureInput.fire("input");
  expect(secureUi.result().props.text).toBe("");
  expect(renderComponent(secureUi.result(), design)).not.toContain(design.secureFormBadge.exampleCopy);
  for (const type of ["ReassuranceBadge", "SecureFormBadge", "ValidationError"] as const) {
    const kept = { ...node, type, props: { text: badge.props!.text } };
    const editor = open(kept, "part-older");
    const text = editor.field("content/still-editable-on-four-older-types/text").querySelector('[data-p06-older="text"]')!;
    expect(text.value).toBe(badge.props!.text);
    text.value = "Saved copy";
    text.fire("input");
    expect(editor.result()).toEqual({ ...kept, props: { text: "Saved copy" } });
  }
});

it("moves the selected older part and honours cancellation before deleting it", async () => {
  const node: Node = { ...badge, type: "SuccessState", props: { message: badge.props!.text } };
  const ui = open(node, "part-older");
  const row = ui.field("action/in-the-outline");
  row.querySelector('[data-p06-outline="move"]')!.click();
  row.querySelector('[data-p06-outline="up"]')!.click();
  expect(ui.siblings[0]).toBe(node);
  const { savedParts } = await import("./helpers/catalogue-saved-parts");
  const result = await savedParts(ui.siblings);
  expect(result.nodes.map(part => part.type)).toEqual(ui.siblings.map(part => part.type));
  expect(result.html).not.toEqual((await savedParts([...ui.siblings].reverse())).html);
  expect(ui.changed).toHaveBeenCalledTimes(1);
  ui.confirm.mockReturnValue(false);
  row.querySelector('[data-p06-outline="delete"]')!.click();
  expect(ui.remove).not.toHaveBeenCalled();
  ui.confirm.mockReturnValue(true);
  row.querySelector('[data-p06-outline="delete"]')!.click();
  expect(ui.remove).toHaveBeenCalledWith(node.question_id);
});

it("changes Show on a saved reassurance badge without changing badge copy or logo rows", () => {
  const node = { ...badge, props: { ...badge.props, dyn: { trust_look: { show: "logos", logos: [logo] } } } };
  const ui = open(node, "part-trust");
  const field = ui.field("content/show");
  expect(field.querySelector('[aria-pressed="true"]')!.textContent).toBe("Logos");
  field.querySelector('[data-p06-pick="Both"]')!.click();
  const next = ui.result();
  expect(next).toEqual({ ...node, props: { ...node.props, dyn: { trust_look: { show: "both", logos: [logo] } } } });
  const html = withPlainMediaUrls(() => renderComponent(next, design));
  expect(html).toContain("AllState");
  expect(html).toContain(badge.props!.text as string);
  expect(toPublicComponent(next).dyn?.trust_look).toMatchObject({ show: "both" });
  expect(validateSectionContent({ components: [{ ...node, props: { ...node.props, dyn: { trust_look: { show: "bad" } } } }] }).errors.length).toBeGreaterThan(0);
});

it("can change a configured Walk badge to body text and retain its other text settings", () => {
  const node = { ...badge, props: { ...badge.props, icon: "🔒",
    dyn: { trust_look: { show: "logos", logos: [logo] }, text_look: { background: "soft_box_theme_colour" } } } };
  const ui = open(node, "part-text");
  ui.field("content/role").querySelector('[data-insp-option="Body"]')!.click();
  const { icon, ...kept } = node.props;
  expect(ui.result()).toEqual({ ...node, props: { ...kept, role: "body", dyn: { text_look: { background: "soft_box_theme_colour" } } } });
});

it("edits one description in the legacy logo list without changing per-logo data", () => {
  const node: Node = { ...badge, type: "LogoStrip", props: { logos: [logo, { ...logo, size: "s", alt: "Other" }] } };
  const ui = open(node, "part-trust");
  const input = ui.field("content/logos").querySelectorAll('[data-p06-logo-alt]')[1]!;
  expect(input.value).toBe("Other");
  input.value = "Second company";
  input.fire("input");
  expect(ui.result()).toEqual({ ...node, props: { logos: [logo, { ...logo, size: "s", alt: "Second company" }] } });
});

it("changes strip-wide height without changing individual logo sizes", () => {
  const node: Node = { ...badge, type: "LogoStrip", props: {
    logos: [logo], dyn: { trust_look: { logo_colour: "greyed_out", logo_height: "l" } },
  } };
  const ui = open(node, "part-trust");
  const row = ui.field("style/logo-height");
  expect(row.querySelector('[aria-pressed="true"]')!.textContent).toBe("Large");
  row.querySelector('[data-insp-option="Medium"]')!.click();
  const next = ui.result();
  expect(next.props).toEqual({ logos: [logo], dyn: { trust_look: { logo_colour: "greyed_out", logo_height: "m" } } });
  expect(withPlainMediaUrls(() => renderComponent(next, design))).toContain('data-lg-trust-height="m"');
  expect(ui.api.seedNewPart("LogoStrip").dyn?.trust_look?.logo_height).toBeUndefined();
});

it("offers an explicit Large height on a section strip whose picture already has a Large frame size", () => {
  const node: Node = { ...badge, type: "LogoStrip", props: { logos: [{ ...logo, size: "l" }] } };
  const ui = open(node, "part-trust");
  const row = ui.field("style/logo-height");
  expect(row.querySelector('[aria-pressed="true"]')!.textContent).toBe("Medium");
  row.querySelector('[data-insp-option="Large"]')!.click();
  expect(ui.result().props).toEqual({ ...node.props, dyn: { trust_look: { logo_height: "l" } } });
});

it("adds the first logo on a saved badge using the media picker and preserves its original badge copy", () => {
  const ui = open(badge, "part-trust");
  const beforePacks = packsFor({ sections: [{ components: [toPublicComponent(badge)] }] } as unknown as Parameters<typeof packsFor>[0]);
  expect(beforePacks.first).not.toContain("r6-p06-trust");
  ui.api.studio.openMediaPicker = (target: { input: { value: string }; onpick(): void }) => {
    target.input.value = logo.mediaId;
    target.onpick();
  };
  const row = ui.field("content/logos");
  row.querySelector("[data-p06-logo-add]")!.click();
  const description = row.querySelector("[data-p06-logo-alt]")!;
  description.value = logo.alt;
  description.fire("input");
  const next = ui.result();
  const added = { mediaId: logo.mediaId, alt: logo.alt };
  expect(next).toEqual({ ...badge, props: { ...badge.props, dyn: { trust_look: { logos: [added] } } } });
  const projected = toPublicComponent(next);
  expect(packsFor({ sections: [{ components: [projected] }] } as unknown as Parameters<typeof packsFor>[0]).first).toContain("r6-p06-trust");
  const canvas = withPlainMediaUrls(() => renderComponent(next, design));
  expect(canvas).toContain('data-lg-trust-show="both"');
  expect(canvas).toContain(logo.mediaId);
  expect(canvas).toContain(badge.props!.text as string);
  const invalid = { ...next, props: { ...badge.props, dyn: { trust_look: { logos: [{ mediaId: 7 }] } } } };
  expect(validateSectionContent({ components: [invalid] }).errors.map(e => e.path)).toContain("components[0].props.dyn.trust_look.logos[0].mediaId");
});

it("shows an added badge beside the existing logos on a LogoStrip", () => {
  const node: Node = { ...badge, type: "LogoStrip", props: { logos: [logo] } };
  const ui = open(node, "part-trust");
  expect(ui.field("content/show").querySelector('[aria-pressed="true"]')!.textContent).toBe("Both");
  const badges = ui.field("content/badges");
  expect(badges.hidden).toBe(false);
  const add = badges.querySelectorAll("button").find(item => item.textContent.startsWith("+ Add"))!;
  add.click();
  const copy = badges.querySelector('[aria-label="Text 1"]')!;
  copy.value = badge.props!.text as string;
  copy.fire("input");
  const next = ui.result();
  expect(next.props.logos).toEqual([logo]);
  expect(next.props.dyn.trust_look).toEqual({ badges: [expect.objectContaining({ text: badge.props!.text })] });
  const canvas = withPlainMediaUrls(() => renderComponent(next, design));
  expect(canvas).toContain("lg-trust-extra-badges");
  expect(canvas).toContain(badge.props!.text as string);
  expect(canvas).toContain(logo.mediaId);
  expect(toPublicComponent(next).dyn?.trust_look).toMatchObject({ badges: [{ text: badge.props!.text }] });
});

it("runs both lazy packs on the same visitor screen and draws the stored title style and logos", async () => {
  const title: Node = { type: "QuestionHeadline", question_id: "q_title", props: {
    text: "Safe steps", dyn: { highlight: { words: ["Safe"] }, title_appearance: { word_styles: [{ words: "Safe", how: "underlined" }] } },
  } };
  const trust = { ...badge, props: { ...badge.props, dyn: { trust_look: { logos: [logo], show: "both" } } } };
  const parts = [toPublicComponent(title), toPublicComponent(trust)];
  const { first } = packsFor({ sections: [{ components: parts }] } as unknown as Parameters<typeof packsFor>[0]);
  expect(first).toEqual(expect.arrayContaining(["r6-p06", "r6-p06-trust"]));
  const doc = miniDocument('<html><head></head><body><section data-lg-section="walk">' +
    renderComponent(title, design) + renderComponent(trust, design) + "</section></body></html>");
  const sectionHost = doc.querySelector("[data-lg-section]")!;
  const createElement = doc.createElement;
  doc.createElement = tag => {
    const element = createElement(tag);
    if (tag === "style") Object.defineProperty(element, "id", {
      get: () => element.getAttribute("id") ?? "",
      set: (id: string) => element.setAttribute("id", id),
    });
    return element;
  };
  const titleHost = doc.querySelector('[data-question-id="q_title"]')!;
  const badgeHost = doc.querySelector('[data-question-id="' + badge.question_id + '"]')!;
  Object.assign(badgeHost, {
    insertAdjacentHTML(_position: string, html: string) {
      const template = doc.createElement("div");
      template.innerHTML = html;
      [...template.childNodes].forEach(child => badgeHost.appendChild(child));
    },
  });
  type Visitor = { __LG_DYN__?: { c(name: string, ...args: unknown[]): void } };
  const browser: Visitor = {};
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", Object.assign(doc, { head: doc.querySelector("head") }));
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/r6-p06/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/r6-p06/client/pack-trust");
  browser.__LG_DYN__!.c("decorateSection", { headline: "Safe steps" }, sectionHost);
  browser.__LG_DYN__!.c("decorateComponent", parts[0], titleHost);
  browser.__LG_DYN__!.c("decorateComponent", parts[1], badgeHost);
  browser.__LG_DYN__!.c("decorateComponent", parts[1], badgeHost);
  expect(titleHost.querySelector("strong.lg-text-hl")?.style.textDecoration).toBe("underline");
  expect(badgeHost.querySelector(".lg-trust-extra-logos")?.querySelectorAll("img").map(img => img.getAttribute("alt"))).toEqual([logo.alt]);
  expect(badgeHost.querySelector(".lg-badge-text")?.textContent).toBe(badge.props!.text);
});
