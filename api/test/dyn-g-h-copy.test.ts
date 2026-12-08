// Gap fix H, row 16: "Copy a value" may pick a hidden answer. The visitor sees dots with
// an eye; the value is read from page memory (L2) and never saved.
import { fileURLToPath } from "node:url";
import { Script, runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { mintPublicId } from "../src/leadgen/ids";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { group as actionGroup } from "../src/public/leadgen/dynamic/l4/button-action";
import { secretGroup } from "../src/public/leadgen/dynamic/l4/copy-secret";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb, env } from "./helpers/x06-a2-sqlite";

const ref = "answer:password";
const copyAction = { do: "copy", copied_label: "Copied!", hide_when_empty: true };
const button = (dyn: Record<string, unknown>) => ({ type: "ContinueButton", question_id: "copy-password", props: { label: "Copy", dyn } });

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4]);
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

describe("saved settings", () => {
  it("accepts Copy a value with a hidden answer and no text, and refuses it elsewhere", () => {
    const node = button({ button_action: copyAction, copy_secret: ref });
    expect(actionGroup.validate(copyAction, node)).toEqual([]);
    expect(secretGroup.validate(ref, node)).toEqual([]);
    expect(secretGroup.project(ref, node)).toBe(ref);
    expect(actionGroup.validate(copyAction, button({ button_action: copyAction })).map(issue => issue.path)).toEqual(["copy.text"]);
    expect(secretGroup.validate("ready:email", node).map(issue => issue.message)).toEqual(["Choose a hidden answer to copy."]);
    expect(secretGroup.validate(ref, button({ button_action: { do: "continue" } })).map(issue => issue.message))
      .toEqual(["Use a hidden answer only with Copy a value."]);
  });

  it("loads the masked-value pack only for buttons that copy a hidden answer", () => {
    const config = (dyn: Record<string, unknown>) => ({ sections: [{ section_public_id: "s", components: [{ type: "ContinueButton", dyn }] }] });
    expect(packsFor(config({ button_action: copyAction, copy_secret: ref }) as never).first).toEqual(["l4", "l4-secret"]);
    expect(packsFor(config({ button_action: copyAction }) as never).first).toEqual(["l4"]);
  });
});

describe("admin", () => {
  it("lists the quote's hidden answers only when it has some", async () => {
    const sqlite = createDb("0084");
    try {
      const db = env(sqlite).DB;
      const quote = mintPublicId("quote");
      await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Q', 'quote_funnel', '[]')")
        .bind(quote).run();
      const content = { components: [
        { type: "FreeTextQuestion", question_id: "pw", question_key: "password", internal_field: "pw_field",
          props: { label: "Password", dyn: { hidden_typing: { min_length: 8 }, secret: true } } },
        { type: "FreeTextQuestion", question_id: "name", question_key: "name", props: { label: "Name" } },
      ] };
      const section = mintPublicId("section");
      await db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, headline_text, activity, vertical, content_json)
        VALUES (1, ?, 'Create account', '', 'quote_funnel', 'life', ?)`).bind(section, JSON.stringify(content)).run();
      const empty = await call(sqlite, "GET", "/api/admin/leadgen/dyn/screens?quote_id=17");
      expect(empty.json).toEqual({ screens: [] });
      await db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (17, 1, 0)").run();
      const listed = await call(sqlite, "GET", "/api/admin/leadgen/dyn/screens?quote_id=" + quote);
      expect(listed.json).toEqual({
        screens: [{ id: section, name: "Create account", headline: "", popup: false }],
        secrets: [{ ref, label: "Password" }],
      });
    } finally {
      sqlite.close();
    }
  });

  function studio(secrets: { ref: string; label: string }[]) {
    const { html, script } = dynInspectorGroups().find(entry => entry.key === "button_action")!;
    const document = miniDocument(`<body><main><div data-dyn-group="button_action">${html()}</div></main></body>`);
    const root = document.querySelector("[data-dyn-group]")!;
    const field = (name: string) => root.querySelector(`[data-l4="${name}"]`)!;
    const register = vi.fn();
    const fetch = vi.fn(async (_url: string) => Response.json({ screens: [], secrets }));
    new Script(script).runInNewContext({ document, window: { __LG_STUDIO_DYN__: { group: register }, location: { search: "?quote_id=27" } },
      state: { public_id: "this", content: { components: [] } }, walkTree: () => undefined, fetch, URL, URLSearchParams, Event });
    const handlers = register.mock.calls[0]![1] as { populate(node: unknown, root: MiniNode): void; collect(node: unknown, root: MiniNode): void };
    Object.assign(field("copy-text"), { dispatchEvent: () => true });
    return { root, field, fetch, populate: (node: unknown) => handlers.populate(node, root), collect: (node: unknown) => handlers.collect(node, root) };
  }

  it("picks a hidden answer from a list, hides the typed value and saves it beside the action", async () => {
    const ui = studio([{ ref, label: "Password" }]);
    const node = button({ button_action: { do: "copy", copy: { text: "old" }, hide_when_empty: true } });
    ui.populate(node);
    const select = ui.field("copy-secret");
    await vi.waitFor(() => expect(select.querySelectorAll("option").map(o => [o.value, o.textContent]))
      .toEqual([["", "None"], [ref, "Password"]]));
    expect(ui.fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/screens?quote_id=27");
    expect(ui.root.querySelector("[data-l4-copy-value]")!.hidden).toBe(false);
    select.value = ref;
    select.fire("change");
    expect(ui.root.querySelector("[data-l4-copy-value]")!.hidden).toBe(true);
    ui.collect(node);
    expect(node.props.dyn).toEqual({ button_action: { do: "copy", hide_when_empty: true }, copy_secret: ref });

    // Reopening shows the saved choice; choosing None returns to the typed value.
    ui.populate(node);
    await vi.waitFor(() => expect(select.value).toBe(ref));
    select.value = "";
    select.fire("change");
    expect(ui.root.querySelector("[data-l4-copy-value]")!.hidden).toBe(false);
    ui.field("copy-text").value = "WALK";
    ui.collect(node);
    expect(node.props.dyn).toEqual({ button_action: { do: "copy", copy: { text: "WALK" }, hide_when_empty: true } });
  });

  it("drops the hidden answer when the action changes", () => {
    const ui = studio([]);
    const node = button({ button_action: copyAction, copy_secret: ref });
    ui.populate(node);
    ui.field("action").value = "skip";
    ui.collect(node);
    expect(node.props.dyn).toEqual({ button_action: { do: "skip" } });
  });
});

const build = (file: string) => buildSync({
  entryPoints: [fileURLToPath(new URL("../src/public/leadgen/dynamic/l4/client/" + file, import.meta.url))],
  bundle: true, format: "iife", target: "es2019", write: false,
}).outputFiles[0]!.text;

describe("visitor", () => {
  type Hooks = { boot(engine: unknown): void; decorateSection?(section: unknown, el: MiniNode): void;
    decorateComponent(comp: unknown, el: MiniNode): void; screenEnter(index: number, section: unknown, el: MiniNode): void };

  function page(secret: { value?: string }) {
    const document = miniDocument("<html><head></head><body><section><button class=\"lg-btn\"><span class=\"lg-btn-label\">Copy</span></button></section></body></html>");
    const el = document.querySelector("button")!;
    const section = document.querySelector("section")!;
    // mini-dom has no insertBefore; the browser's DOM does.
    Object.assign(section, { insertBefore(node: MiniNode, before: MiniNode) {
      section.appendChild(node);
      section.childNodes.splice(section.childNodes.indexOf(node), 1);
      section.childNodes.splice(section.childNodes.indexOf(before), 0, node);
      return node;
    } });
    Object.assign(el, { replaceChild(next: MiniNode, current: MiniNode) {
      el.childNodes[el.childNodes.indexOf(current)] = next;
      next.parentNode = el;
      current.parentNode = null;
      return current;
    } });
    const hooks: Record<string, Hooks> = {};
    const runtime = {
      register: (name: string, registered: Hooks) => { hooks[name] = registered; },
      actions: { "l2.secret": ({ use }: { use(value?: string): void }) => use(secret.value) },
      emit: vi.fn(), c: vi.fn(), vars: vi.fn(),
    };
    const writeText = vi.fn(async (_text: string) => undefined);
    const window = { __LG_DYN__: runtime, document, navigator: { clipboard: { writeText }, userAgent: "", platform: "", maxTouchPoints: 0 },
      location: { assign: vi.fn() }, open: vi.fn(), setTimeout, clearTimeout };
    const context = { ...window, window };
    runInNewContext(build("pack-secret.ts"), context);
    runInNewContext(build("pack.ts"), context);
    const comp = { type: "ContinueButton", question_id: "copy-password", props: { label: "Copy" },
      dyn: { button_action: copyAction, copy_secret: ref } };
    const engine = { config: { sections: [{ section_public_id: "s", components: [comp] }] }, answers: () => ({}), current: () => 0 };
    for (const name of ["l4-secret", "l4"]) {
      hooks[name]!.boot(engine);
      hooks[name]!.decorateSection?.(engine.config.sections[0], document.querySelector("section")!);
      hooks[name]!.decorateComponent(comp, el);
    }
    const row = () => document.querySelector(".lg-l4-secret")!;
    return { document, el, hooks, row, writeText,
      enter: () => { for (const name of ["l4-secret", "l4"]) hooks[name]!.screenEnter(0, engine.config.sections[0], section); } };
  }

  it("shows the hidden answer as 8 to 14 dots with an eye and copies it from page memory", async () => {
    const secret = { value: "" as string | undefined };
    const ui = page(secret);
    expect(ui.row().hidden).toBe(true);
    ui.enter();
    expect(ui.el.hidden).toBe(true);
    secret.value = "walk2026";
    ui.enter();
    expect(ui.row().hidden).toBe(false);
    expect(ui.el.parentNode!.childNodes.indexOf(ui.row())).toBe(ui.el.parentNode!.childNodes.indexOf(ui.el) - 1);
    const [dots, eye] = ui.row().childNodes as MiniNode[];
    expect(dots!.textContent).toBe("•".repeat(8));
    expect(eye!.getAttribute("aria-label")).toBe("Show");
    expect(eye!.getAttribute("aria-pressed")).toBe("false");
    eye!.click();
    expect(dots!.textContent).toBe("walk2026");
    expect(eye!.getAttribute("aria-label")).toBe("Hide");
    eye!.click();
    expect(dots!.textContent).toBe("•".repeat(8));
    secret.value = "a-very-long-password-indeed";
    ui.enter();
    expect(dots!.textContent).toBe("•".repeat(14));
    expect(ui.document.getElementById("lg-dyn-l4-secret")!.textContent).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);

    ui.el.click();
    await vi.waitFor(() => expect(ui.writeText).toHaveBeenCalledWith("a-very-long-password-indeed"));
    // Nothing is written to the page or storage.
    expect(JSON.stringify(ui.document.body!.attrs)).not.toContain("walk2026");
  });
});
