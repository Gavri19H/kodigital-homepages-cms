// Release review MINOR-2: the "Hidden answer to copy" picker listed only hidden
// answers already saved in the quote. A question switched to hidden typing in
// the Studio is listed before saving, a plain hint explains an empty list, and
// saving "Copy a value" of a hidden answer needs no typed text. The inspector is
// the real Studio markup and script, with the Studio's own tree walker.
import { ok } from "node:assert/strict";
import { Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { SECTION_STUDIO_SCRIPT, studioTypeMeta } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2, l4]);
});
afterEach(__resetDynamicRegistryForTests);

function studioFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  ok(start >= 0, "Missing Studio function " + name);
  const firstLine = SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n", start));
  if (firstLine.endsWith("}")) return firstLine;
  const end = SECTION_STUDIO_SCRIPT.indexOf("\n  }", start);
  ok(end >= 0, "Missing end of Studio function " + name);
  return SECTION_STUDIO_SCRIPT.slice(start, end + "\n  }".length);
}

const question = (key: string, label: string, hidden: boolean): LeadgenComponentNode => ({
  type: "FreeTextQuestion", question_id: "q_" + key, question_key: key, internal_field: "field_" + key, answer_type: "string",
  props: { label, ...(hidden && { dyn: { hidden_typing: { min_length: 8 }, secret: true } }) },
}) as LeadgenComponentNode;
const copyButton = (): LeadgenComponentNode => ({
  type: "ContinueButton", question_id: "copy-password",
  props: { label: "Copy password", dyn: { button_action: { do: "copy", copy: { text: "" }, hide_when_empty: true } } },
}) as unknown as LeadgenComponentNode;

type Saved = { ref: string; label: string }[];

function studio(components: LeadgenComponentNode[], saved: Saved | null, quoteId = "27") {
  const { html, script } = dynInspectorGroups().find(entry => entry.key === "button_action")!;
  const document = miniDocument(
    `<body><input id="lg-section-name" value="Create account"><main><div data-dyn-group="button_action">${html()}</div></main></body>`);
  const root = document.querySelector("[data-dyn-group]")!;
  const field = (name: string) => root.querySelector(`[data-l4="${name}"]`)!;
  const register = vi.fn();
  const fetch = vi.fn(async (_url: string) => Response.json(saved ? { screens: [], secrets: saved } : { screens: [] }));
  const helpers = ["walkTree", "isContainerType", "typeMeta"].map(studioFunction).join("\n");
  new Script(helpers + "\n" + script).runInNewContext({
    document, window: { __LG_STUDIO_DYN__: { group: register }, location: { search: quoteId ? "?quote_id=" + quoteId : "" } },
    state: { public_id: "this", content: { components } }, studioMeta: { types: studioTypeMeta() },
    fetch, URL, URLSearchParams, Event,
  });
  const handlers = register.mock.calls[0]![1] as { populate(node: unknown, root: MiniNode): void; collect(node: unknown, root: MiniNode): void };
  Object.assign(field("copy-text"), { dispatchEvent: () => true });
  const select = field("copy-secret");
  const options = () => select.querySelectorAll("option").map(option => [option.value, option.textContent]);
  const hint = () => root.querySelector("[data-l4-secret-hint]")!;
  return {
    root, field, fetch, select, options, hint,
    populate: (node: unknown) => handlers.populate(node, root),
    collect: (node: unknown) => handlers.collect(node, root),
  };
}

describe("hidden answer picker in the Studio", () => {
  it("lists a question switched to hidden typing before the section is saved, and saves Copy without typed text", async () => {
    const password = question("password", "Password", true);
    const button = copyButton();
    const components = [question("name", "Name", false), password, button];
    // The quote holds no saved hidden answer yet.
    const ui = studio(components, null);
    ui.populate(button);
    await vi.waitFor(() => expect(ui.fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/screens?quote_id=27"));
    await vi.waitFor(() => expect(ui.options()).toEqual([["", "None"], ["answer:password", "Password"]]));
    expect(ui.select.disabled).toBe(false);
    expect(ui.hint().hidden).toBe(true);

    ui.select.value = "answer:password";
    ui.select.fire("change");
    expect(ui.root.querySelector("[data-l4-copy-value]")!.hidden).toBe(true);
    ui.collect(button);
    expect(button.props!.dyn).toEqual({ button_action: { do: "copy", hide_when_empty: true }, copy_secret: "answer:password" });
    // The section save accepts it: no "Enter 1 to 500 characters to copy."
    const saved = validateSectionContent({ components });
    expect(saved.errors).toEqual([]);
    expect(saved.ok).toBe(true);
  });

  it("keeps saved answers from other screens, uses this screen's edits, and drops an answer no longer hidden", async () => {
    const button = copyButton();
    const components = [question("password", "New password", true), question("pin", "PIN", false), button];
    const ui = studio(components, [
      { ref: "answer:repeat", label: "Repeat password" },
      { ref: "answer:pin", label: "PIN" },
      { ref: "answer:password", label: "Password" },
    ]);
    ui.populate(button);
    await vi.waitFor(() => expect(ui.options()).toEqual([
      ["", "None"], ["answer:repeat", "Repeat password"], ["answer:password", "New password"],
    ]));
  });

  it("lists this screen's hidden answers with no quote picked, labelled by the screen name when the question has none", () => {
    const button = copyButton();
    const unlabelled = { ...question("code", "", true), props: { dyn: { hidden_typing: {}, secret: true } } } as LeadgenComponentNode;
    const ui = studio([unlabelled, button], null, "");
    ui.populate(button);
    expect(ui.fetch).not.toHaveBeenCalled();
    expect(ui.options()).toEqual([["", "None"], ["answer:code", "Create account"]]);
    expect(ui.hint().hidden).toBe(true);
  });

  it("shows a plain hint when the quote and this screen have no hidden answers", async () => {
    const button = copyButton();
    const ui = studio([question("name", "Name", false), button], null);
    expect(ui.hint().hidden).toBe(true);
    ui.populate(button);
    await vi.waitFor(() => expect(ui.hint().hidden).toBe(false));
    expect(ui.hint().textContent).toBe('No hidden answers yet. Turn on "Hide what the visitor types" on a text question to copy its answer here.');
    expect(ui.options()).toEqual([["", "None"]]);
    // The typed value stays available for an ordinary copy.
    expect(ui.root.querySelector("[data-l4-copy-value]")!.hidden).toBe(false);

    // Switching to another action hides the hint.
    ui.field("action").value = "skip";
    ui.field("action").fire("change");
    expect(ui.hint().hidden).toBe(true);
  });
});
