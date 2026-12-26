import { setImmediate } from "node:timers/promises";
import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { LEADGEN_ICONS } from "../src/public/leadgen/components/icons.generated";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { L4_EXTRA_ICONS } from "../src/public/leadgen/dynamic/l4/icons";
import type { ButtonAction, ButtonDo } from "../src/public/leadgen/dynamic/l4/shared/types";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4]);
});
afterEach(__resetDynamicRegistryForTests);

const definition = () => dynInspectorGroups().find(group => group.key === "button_action")!;
const options = (select: MiniNode) => select.querySelectorAll("option").map(o => [o.value, o.textContent]);
const screenUrl = "/api/admin/leadgen/dyn/screens?quote_id=";
const priceUrl = "/api/admin/leadgen/dyn/l8/checkout-sources";
const noPrices = "No price lists found — add an extra price list to the product offer first.";

type Button = { type?: string; children?: Button[]; props?: { label?: string; dyn?: { button_action?: ButtonAction; sibling?: boolean } } };
type Handler = (node: Button, root: MiniNode) => void;

function studio(search = "", full = false) {
  const { html, script: older, v2Script } = definition(), script = full ? v2Script! : older;
  const document = miniDocument(`<body><select data-frame-pick-quote>
    <option value=""></option><option value="preview">Preview</option></select>
    <main><div data-dyn-group="button_action">${html()}</div></main></body>`);
  const root = document.querySelector("[data-dyn-group]")!;
  const field = (name: string) => root.querySelector(`[data-l4="${name}"]`)!;
  const register = vi.fn<(_key: string, handlers: { populate: Handler; collect: Handler }) => void>();
  const location = { search };
  const state = { public_id: "this-screen", content: { components: [] as Button[] } };
  function walkTree(list: Button[], depth: number, visit: (node: Button) => void) {
    for (const node of list) {
      visit(node);
      if (node.children) walkTree(node.children, depth + 1, visit);
    }
  }
  const fetch = vi.fn(async (_url: string) => Response.json({ screens: [], offers: [] }));
  new Script(script).runInNewContext({ document, window: { __LG_STUDIO_DYN__: { group: register }, location },
    state, walkTree, fetch, URL, URLSearchParams, Event });
  const handlers = register.mock.calls[0]![1];
  const copy = field("copy-text");
  // mini-dom implements bubbling with fire(). Keep the picker's local repaint local.
  let bubbles = true;
  copy.addEventListener("input", event => { if (!bubbles) event.stopPropagation(); });
  Object.assign(copy, { dispatchEvent(event: Event) {
    bubbles = event.bubbles;
    copy.fire(event.type);
    bubbles = true;
  } });
  return {
    document, root, field, fetch, register, location, state,
    frame: document.querySelector("[data-frame-pick-quote]")!,
    picker: root.querySelector("[data-dyn-var-target]")!,
    note: root.querySelector("[data-l4-list-note]")!,
    populate: (node: Button) => handlers.populate(node, root),
    collect: (node: Button) => handlers.collect(node, root),
    choose(action: ButtonDo) { field("action").value = action; field("action").fire("change"); },
  };
}

it("registers Button action on the Content tab for Continue buttons", () => {
  expect(definition()).toMatchObject({
    lane: "l4", key: "button_action", target: { kind: "component", forTypes: ["ContinueButton"] },
    tab: "content", title: "Button action",
  });
});

it("renders the named actions, labelled fields, picker and checkbox defaults", () => {
  const doc = miniDocument(definition().html());
  expect(options(doc.querySelector('select[data-l4="action"]')!)).toEqual([
    ["continue", "Continue (today)"], ["go_to", "Go to a screen"], ["skip", "Skip this question"],
    ["link", "Open a link"], ["copy", "Copy a value"], ["popup_open", "Open a pop-up"],
    ["popup_close", "Close the pop-up"], ["price_list", "Apply a price list"],
    ["scroll", "Scroll to a part on this screen"],
  ]);
  for (const [tag, key, label] of [
    ["select", "action", "Action"], ["select", "screen", "Screen"], ["select", "popup", "Pop-up"],
    ["select", "price-list", "Price list"], ["select", "icon", "Icon"], ["input", "link-ios", "Link on iPhone"],
    ["input", "link-android", "Link on Android"], ["input", "link-other", "Link elsewhere"],
    ["input", "copy-text", "Value to copy"], ["input", "copied-label", "Label after copying"],
  ]) {
    const control = doc.querySelector(`${tag}[data-l4="${key}"]`)!;
    expect(doc.querySelector(`label[for="${control.id}"]`)!.textContent).toBe(label);
  }
  expect(doc.querySelector('[data-l4="link-other"]')!.hasAttribute("required")).toBe(true);
  expect(doc.querySelector('[data-l4="copied-label"]')!.getAttribute("placeholder")).toBe("Copied");
  expect(doc.querySelector('#l4-copy-text[data-l4="copy-text"]')).toBeTruthy();
  expect(doc.querySelector('button[data-dyn-var-target="l4-copy-text"]')!.textContent).toBe("+ Variable");
  for (const [key, label, checked] of [
    ["link-new-tab", "Open in a new tab", false],
    ["copy-hide-empty", "Hide the button when there is nothing to copy", true],
    ["price-close", "Also close the pop-up", true],
  ] as const) {
    const checkbox = doc.querySelector(`input[type="checkbox"][data-l4="${key}"]`)!;
    expect([checkbox.closest("label")!.textContent.trim(), checkbox.checked]).toEqual([label, checked]);
  }
  expect(doc.querySelectorAll('input[type="radio"][data-l4="icon-place"]').map(radio =>
    [radio.value, radio.closest("label")!.textContent.trim()])).toEqual([
    ["left", "Before the label"], ["right", "After the label"],
  ]);
  expect(doc.querySelector('[data-inspector-field="label"]')).toBeNull();
});

it("renders every selectable catalog icon and names the extra icons", () => {
  const items = options(miniDocument(definition().html()).querySelector('select[data-l4="icon"]')!);
  expect(items.map(([value]) => value)).toEqual([
    "", ...Object.keys(LEADGEN_ICONS).filter(name => name !== "none"), ...Object.keys(L4_EXTRA_ICONS),
  ]);
  expect(items).toEqual(expect.arrayContaining([
    ["", "No icon"], ["apple", "Apple"], ["google-play", "Google Play"], ["copy", "Copy"],
  ]));
});

it("compiles the served script and registers its handlers with a single shared picker at the end", () => {
  expect(studio().register).toHaveBeenCalledExactlyOnceWith("button_action", {
    populate: expect.any(Function), collect: expect.any(Function),
  });
  const { script } = definition();
  expect(script).not.toMatch(/[^\x00-\x7f]/);
  const picker = VAR_PICKER_SCRIPT.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  expect(script.endsWith(picker)).toBe(true);
  expect(script.indexOf(picker)).toBe(script.lastIndexOf(picker));
});

it("shows only the selected action's fields and removes plain Continue without disturbing other settings", () => {
  const ui = studio();
  const legacy: Button = {};
  ui.populate(legacy);
  ui.collect(legacy);
  expect(legacy).toEqual({});
  const button: Button = { props: { label: "Next", dyn: { sibling: true,
    button_action: { do: "copy", copy: { text: "Hello" }, icon: { name: "copy", place: "right" } },
  } } };
  ui.populate(button);
  expect(ui.field("icon").value).toBe("copy");
  expect(ui.root.querySelector('[data-l4="icon-place"][value="right"]')!.checked).toBe(true);
  for (const action of ["continue", "go_to", "skip", "link", "copy", "popup_open", "popup_close", "price_list"] as const) {
    ui.choose(action);
    for (const block of ui.root.querySelectorAll("[data-l4-fields]")) {
      expect(block.hidden).toBe(block.getAttribute("data-l4-fields") !== action);
    }
    if (action === "skip" || action === "continue" || action === "popup_close") {
      ui.collect(button);
      expect(button.props!.dyn!.button_action).toEqual({ do: action, icon: { name: "copy", place: "right" } });
    }
  }
  ui.choose("continue");
  ui.field("icon").value = "";
  ui.field("icon").fire("change");
  expect(ui.root.querySelector("[data-l4-icon-position]")!.hidden).toBe(true);
  ui.collect(button);
  expect(button).toEqual({ props: { label: "Next", dyn: { sibling: true } } });
});

it("checks every device link inline and commits the complete valid action together", () => {
  const button: Button = { props: { dyn: { button_action: { do: "skip" } } } };
  const ui = studio();
  ui.populate(button);
  ui.choose("link");
  ui.collect(button);
  expect(ui.field("link-other").getAttribute("aria-invalid")).toBe("true");
  // contract C17, L3-03
  expect(button.props!.dyn!.button_action).toEqual({ do: "skip" });
  ui.field("link-other").value = "/download";
  for (const [device, value] of [
    ["ios", "//outside.example"], ["android", "http://example.org"], ["ios", "https://"],
    ["android", "/\\outside.example"], ["ios", "  "],
  ] as const) {
    const input = ui.field("link-" + device);
    input.value = value;
    ui.collect(button);
    expect(ui.root.querySelector("#l4-link-error")!.hidden).toBe(false);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(button.props!.dyn!.button_action!.links).toEqual({ [device]: value, other: "/download" });
    input.value = "";
  }
  ui.field("link-ios").value = "https://apps.apple.com/app";
  ui.field("link-new-tab").checked = true;
  ui.collect(button);
  expect(ui.root.querySelector("#l4-link-error")!.hidden).toBe(true);
  expect(button.props!.dyn!.button_action).toEqual({ do: "link", links: { ios: "https://apps.apple.com/app", other: "/download" }, new_tab: true });
  ui.populate(button);
  expect(ui.field("link-other").value).toBe("/download");
  expect(ui.field("link-new-tab").checked).toBe(true);
});

it("explains why another plain Continue is hidden and clears the notice when its action changes", () => {
  const first: Button = { type: "ContinueButton" };
  const second: Button = { type: "ContinueButton" };
  const ui = studio();
  ui.state.content.components = [{ type: "Stack", children: [first] }, second];
  const note = ui.root.querySelector("[data-l4-extra-continue]")!;
  ui.populate(first);
  expect(note.hidden).toBe(true);
  ui.populate(second);
  expect(note.hidden).toBe(false);
  expect(note.textContent).toContain("Choose a different action");
  ui.choose("skip");
  ui.collect(second);
  expect(note.hidden).toBe(true);
  expect(second.props!.dyn!.button_action).toEqual({ do: "skip" });
});

it("says nothing about being hidden on the only or first button when the panel holds a copy of it", () => {
  const ui = studio("", true);
  ui.state.content.components = [{ type: "ContinueButton", question_id: "one" }, { type: "ContinueButton", question_id: "two" }] as unknown as Button[];
  const note = ui.root.querySelector("[data-l4-extra-continue]")!;
  ui.populate({ type: "ContinueButton", question_id: "one" } as Button);
  expect(note.hidden).toBe(true);
  ui.populate({ type: "ContinueButton", question_id: "two" } as Button);
  expect(note.hidden).toBe(false);
});

it.each([false, true])("M3 rejects an invalid inspector link on Save with a previously valid link of %s", async savedLink => {
  const db = createDb("0084");
  try {
    const button = {
      type: "ContinueButton", question_id: "download",
      props: savedLink ? { label: "Download", dyn: { button_action: { do: "link" as const, links: { other: "/app" } } } }
        : { label: "Download" },
    };
    const section = {
      section_name: "Downloads", activity: "quote_funnel", vertical: "life", headline_text: "Download the app",
      content: { components: [button] },
    };
    const initialContent = structuredClone(section.content);
    const endpoint = "/api/admin/leadgen/sections";
    const created = await call(db, "POST", endpoint, section);
    expect(created.status).toBe(201);
    expect(created.json.content_json).toEqual(initialContent);
    const url = endpoint + "/" + created.json.public_id;
    const ui = studio();
    ui.populate(button);
    ui.choose("link");
    ui.field("link-other").value = "http://insecure.example";
    ui.collect(button);

    const result = await call(db, "PATCH", url, { content_json: JSON.stringify(section.content) });
    expect(result).toEqual({
      status: 400, json: { error: "Validation failed", fields: {
        "content.components[0].props.dyn.button_action.links.other": "Enter an HTTPS address or a site path starting with a single slash.",
      } },
    });
    expect(button.props.dyn?.button_action.links.other).toBe("http://insecure.example");
    expect(ui.field("link-other").getAttribute("aria-invalid")).toBe("true");
    expect(ui.root.querySelector("#l4-link-error")!.textContent).toBe("Enter an HTTPS address or a site path starting with a single slash.");
    const stored = await call(db, "GET", url);
    expect(stored.status).toBe(200);
    expect(stored.json.content_json).toEqual(created.json.content_json);
  } finally {
    db.close();
  }
});

it("inserts a picked answer in the copy value and stores only spans whose tokens remain", async () => {
  const ui = studio("?quote_id=27");
  const button: Button = { props: { dyn: { button_action: { do: "copy", copied_label: "Done", hide_when_empty: false,
    copy: { text: "{{v:s1}} / {{v:s2}}", spans: { s1: { var: "ready:name", format: "short" }, s2: { var: "answer:old" } } },
  } } } };
  ui.populate(button);
  const copy = ui.field("copy-text");
  expect(copy.value).toBe("{{v:s1}} / {{v:s2}}");
  expect(ui.field("copied-label").value).toBe("Done");
  expect(ui.field("copy-hide-empty").checked).toBe(false);
  copy.value = "{{v:s1}} / ";
  // Supply native selection and dialog methods used by the shared picker.
  Object.assign(copy, { selectionStart: null, selectionEnd: null,
    insertAdjacentElement: (_where: string, row: MiniNode) => copy.parentNode!.appendChild(row) });
  const dialog = ui.document.querySelector("dialog")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  ui.fetch.mockResolvedValueOnce(Response.json({ groups: [{ group: "Answers", items: [{ id: "answer:email", label: "Your email" }] }] }));
  ui.picker.click();
  // Copy a value also lists the quote's hidden answers (gap fix row 16).
  expect(ui.fetch.mock.calls.map(([url]) => url)).toEqual([screenUrl + "27", "/api/admin/leadgen/dyn/variables?quote_id=27"]);
  await vi.waitFor(() => expect(dialog.querySelector("[data-dyn-var-list] button")!.textContent).toBe("Your email"));
  dialog.querySelector("[data-dyn-var-list] button")!.click();
  ui.collect(button);
  expect(button.props!.dyn!.button_action).toEqual({
    do: "copy", copied_label: "Done", hide_when_empty: false, copy: { text: "{{v:s1}} / {{v:s3}}",
      spans: { s1: { var: "ready:name", format: "short" }, s3: { var: "answer:email" } } },
  });
});

it("filters screens and pop-ups and shares the closest, URL or preview quote with the variable picker", async () => {
  const ui = studio("?quote_id=from%20url");
  const button: Button = { props: { dyn: { button_action: { do: "go_to", screen: "missing" } } } };
  const screens = [{ id: "one", name: "Welcome", headline: "", popup: false },
    { id: ui.state.public_id, name: "Current screen", headline: "", popup: false },
    { id: "two", name: "", headline: "Exit offer", popup: true }];
  ui.fetch.mockImplementation(async () => Response.json({ screens }));
  ui.frame.value = "preview";
  const owner = ui.root.parentNode!;
  owner.setAttribute("data-lg-quote-id", "17");
  ui.populate(button);
  expect(ui.picker.getAttribute("data-quote-id")).toBe("17");
  expect(ui.fetch).toHaveBeenLastCalledWith(screenUrl + "17");
  expect(ui.field("screen").value).toBe("missing");
  await vi.waitFor(() => expect(options(ui.field("screen"))).toEqual([
    ["", "Choose a screen"], ["one", "Welcome"], [ui.state.public_id, "Current screen"],
  ]));
  expect(ui.note.textContent).toBe("Choose another screen in this quote for this button.");
  expect(ui.field("screen").value).toBe("");
  ui.collect(button);
  expect(button.props!.dyn!.button_action).toEqual({ do: "go_to", screen: "" });
  ui.field("screen").value = "one";
  ui.field("screen").fire("change");
  expect(ui.note.hidden).toBe(true);
  ui.collect(button);
  expect(button.props!.dyn!.button_action).toEqual({ do: "go_to", screen: "one" });

  owner.removeAttribute("data-lg-quote-id");
  ui.choose("popup_open");
  expect(ui.fetch).toHaveBeenLastCalledWith(screenUrl + "from%20url");
  expect(ui.picker.getAttribute("data-quote-id")).toBe("from url");
  await vi.waitFor(() => expect(options(ui.field("popup"))).toEqual([["", "Choose a pop-up"], ["two", "Exit offer"]]));
  ui.field("popup").value = "two";
  ui.collect(button);
  expect(button.props!.dyn!.button_action).toEqual({ do: "popup_open", popup: "two" });

  ui.location.search = "";
  ui.frame.fire("change");
  expect(ui.picker.getAttribute("data-quote-id")).toBe("preview");
  expect(ui.fetch).toHaveBeenLastCalledWith(screenUrl + "preview");
  ui.frame.value = "";
  ui.frame.fire("change");
  await setImmediate();
  expect(ui.fetch.mock.calls.filter(([url]) => url.startsWith(screenUrl))).toHaveLength(3);
  expect(ui.note.textContent).toBe("Pick the quote in the preview bar to list its pop-ups.");
  expect(options(ui.field("popup"))).toContainEqual(["two", "Saved pop-up"]);
  expect(ui.field("popup").value).toBe("two");
  expect(ui.picker.getAttribute("data-quote-id")).toBe("");
});

it("preserves an unavailable saved pop-up and distinguishes a failed lookup from an empty list", async () => {
  const ui = studio("?quote_id=17");
  const button: Button = { props: { dyn: { button_action: { do: "popup_open", popup: "terms" } } } };
  ui.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  ui.populate(button);
  await setImmediate();
  expect(ui.note.textContent).toBe("Could not load pop-ups for this quote.");
  const popup = ui.field("popup");
  expect(popup.value).toBe("terms");
  expect(popup.querySelector('option[value="terms"]')!.disabled).toBe(true);
  ui.collect(button);
  expect(button.props!.dyn!.button_action!.popup).toBe("terms");
});

it("keeps the current screen selectable and retains a different saved screen on a failed lookup", async () => {
  const ui = studio("?quote_id=17");
  const current = { id: ui.state.public_id, name: "Current screen", popup: false };
  const button: Button = { props: { dyn: { button_action: { do: "go_to", screen: current.id } } } };
  const screen = ui.field("screen");
  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [current] }));
  ui.populate(button);
  expect(screen.value).toBe(current.id);
  await vi.waitFor(() => expect(options(screen)).toContainEqual([current.id, current.name]));
  expect(screen.querySelector(`option[value="${current.id}"]`)!.disabled).toBe(false);
  expect(ui.note.hidden).toBe(true);
  ui.collect(button);
  expect(button.props!.dyn!.button_action!.screen).toBe(current.id);

  button.props!.dyn!.button_action!.screen = "elsewhere";
  ui.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  ui.populate(button);
  await vi.waitFor(() => expect(ui.note.textContent).toBe("Could not load the screens for this quote."));
  ui.collect(button);
  expect(button.props!.dyn!.button_action!.screen).toBe("elsewhere");
});

it("preserves a saved destination across preview quote changes until the operator picks a replacement", async () => {
  const ui = studio();
  const button: Button = { props: { dyn: { button_action: { do: "go_to", screen: "welcome" } } } };
  const current = { id: "welcome", name: "Welcome", popup: false };
  const replacement = { id: "offers", name: "Your offers", popup: false };
  const frameOption = ui.document.createElement("option");
  frameOption.value = "other-quote";
  ui.frame.appendChild(frameOption);
  ui.frame.value = "preview";
  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [current] }));
  ui.populate(button);
  await vi.waitFor(() => expect(options(ui.field("screen"))).toContainEqual(["welcome", "Welcome"]));

  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [replacement] }));
  ui.frame.value = "other-quote";
  ui.frame.fire("change");
  await vi.waitFor(() => expect(options(ui.field("screen"))).toContainEqual(["offers", "Your offers"]));
  const unavailable = ui.field("screen").querySelector('option[value="welcome"]')!;
  expect(unavailable.textContent).toBe("Saved screen (unavailable in this preview)");
  expect(unavailable.disabled).toBe(true);
  expect(ui.note.textContent).toContain("unavailable in this preview");
  // A tab change collects the active group even though the operator only changed the preview.
  ui.collect(button);
  expect(button.props!.dyn!.button_action).toEqual({ do: "go_to", screen: "welcome" });

  ui.field("screen").value = "offers";
  ui.field("screen").fire("change");
  ui.collect(button);
  expect(ui.note.hidden).toBe(true);
  expect(button.props!.dyn!.button_action).toEqual({ do: "go_to", screen: "offers" });
});

it("keeps a late screen response from replacing another quote's options or selection", async () => {
  const ui = studio("?quote_id=old");
  let finish!: (result: Response) => void;
  ui.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  ui.populate({ props: { dyn: { button_action: { do: "go_to", screen: "old" } } } });
  const latest: Button = { props: { dyn: { button_action: { do: "go_to", screen: "new" } } } };
  ui.location.search = "?quote_id=new";
  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [{ id: "new", name: "New screen", popup: false }] }));
  ui.populate(latest);
  await vi.waitFor(() => expect(options(ui.field("screen"))).toContainEqual(["new", "New screen"]));
  finish(Response.json({ screens: [{ id: "old", name: "Old screen", popup: false }] }));
  await setImmediate();
  expect(options(ui.field("screen"))).toEqual([["", "Choose a screen"], ["new", "New screen"]]);
  ui.collect(latest);
  expect(latest.props!.dyn!.button_action).toEqual({ do: "go_to", screen: "new" });
});

it("picks every kind of price list once by key and retains the saved selection on failure", async () => {
  const ui = studio();
  const button: Button = {};
  ui.populate(button);
  ui.fetch.mockResolvedValueOnce(Response.json({ auctions: [], offers: [
    { price_lists: [{ key: "base", name: "Regular prices", kind: "sale" }, { key: "exit", name: "Exit discount", kind: "extra" }] },
    { price_lists: [{ key: "exit", name: "Another exit discount", kind: "extra" }, { key: "promo", name: "Spring sale", kind: "code" }] },
  ] }));
  ui.choose("price_list");
  expect(ui.fetch).toHaveBeenCalledExactlyOnceWith(priceUrl);
  await vi.waitFor(() => expect(options(ui.field("price-list"))).toEqual([
    ["", "Choose a price list"], ["base", "Regular prices"], ["exit", "Exit discount"], ["promo", "Spring sale"],
  ]));
  ui.field("price-list").value = "exit";
  expect(ui.field("price-close").checked).toBe(true);
  ui.field("price-close").checked = false;
  ui.collect(button);
  expect(button.props!.dyn!.button_action).toEqual({ do: "price_list", list: "exit", close_popup: false });

  ui.fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
  ui.populate(button);
  expect(ui.field("price-list").value).toBe("exit");
  await vi.waitFor(() => expect(ui.note.textContent).toBe(noPrices));
  expect(ui.note.hidden).toBe(false);
  expect(options(ui.field("price-list"))).toEqual([["", "Choose a price list"], ["exit", "Saved price list"]]);
  expect(ui.field("price-close").checked).toBe(false);
  ui.collect(button);
  expect(button.props!.dyn!.button_action!.list).toBe("exit");
});
