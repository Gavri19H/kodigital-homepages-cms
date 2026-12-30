import { readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { FUNNEL_DEFAULT_TARGETS } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { validateTheme, type ThemeJson } from "../src/public/leadgen/designs/theme";
import { lookQuestion } from "./helpers/funnel-look-question";
import { miniDocument } from "./helpers/mini-dom";

const useLook = "Use for whole funnel";
const resetLook = "Reset to theme";
const saved = "Saved as the funnel default.";
type Part = LeadgenComponentNode;
type Provider = {
  read(): ThemeJson | Promise<ThemeJson>;
  write(record: ThemeJson, paths: string[]): Promise<void> | void;
};
type Client = {
  studio?: { on: () => void; selected(): Part; state(): { public_id: string; content: { components: Part[] }; answer_maps: unknown[] } };
  select(part: Part | null): void;
  collect(part: Part): { changed: boolean; record: Part };
  changes(): { path: string }[];
  records(name: string, provider: Provider): void;
  collectOwners(): unknown[];
  saveOwners(): Promise<{ saved: unknown[]; failed: unknown[] }>;
};
type Section = { id: number; public_id: string; content_json: string };
type Funnel = { id: number; theme_json: string | null };

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL("./fixtures/" + name + ".json", import.meta.url), "utf8"));
}

function example(kind: "Button" | "Card" | "Headline") {
  if (kind === "Card") {
    // contract part-slides, L4-19. Screen 36's CardPanel opens Slides. This saved Card in B/B3a/data-37.json has motion to preserve.
    const { s37 } = fixture<{ s37: { public_id: string; components: Part[] } }>("dyn-g-t10-walk-screens");
    const part = s37.components.find(node => node.question_id === "q_mxdyqlzv_alen")!;
    expect(entryForNode(part)).toBe("part-card");
    return { part, sectionId: s37.public_id };
  }
  const section = fixture<Section[]>("fbc-8a-live-sections").find(item => item.id === 28)!;
  const part: Part = JSON.parse(section.content_json).components[kind === "Button" ? 3 : 0];
  return { part, sectionId: section.public_id };
}

function withLook(kind: "Button" | "Card") {
  const source = example(kind);
  const part = source.part;
  if (kind === "Button") {
    part.question_key = "next_step";
    part.props = { ...part.props, dyn: { button_look: { look: "soft", sub_line: "Keep this line" } } };
    part.design_overrides = { buttonBackground: "accent", buttonText: "text_primary" };
  } else {
    part.props = { ...part.props, background: "outline", radius: "md", shadow: "sm", padding: "l",
      dyn: { ...part.props?.dyn as object, card_colour: { colour: "accent", strength: "solid", text: "text_primary" } } };
  }
  return source;
}

function page(source: ReturnType<typeof example>, confirmed = true, otherParts: Part[] = []) {
  const { part, sectionId } = source;
  const entry = entryForNode(part)!;
  // W0/live-copy funnel 12, quote 10, variant 14, section 28. Both stored JSON columns
  // in these checked-in extracts are byte-for-byte copies of the W0 rows.
  const row = { ...fixture<Funnel[]>("fbc-8a-live-themes").find(item => item.id === 12)!,
    public_id: "lgf_01KZK2R2SX8V0ND50WESS5JR28", quote_id: 10 };
  const theme: ThemeJson = JSON.parse(row.theme_json!);
  expect(theme.button_defaults?.fill).toBe("fill");
  const url = "/api/admin/leadgen/funnels/" + row.public_id;
  const themeUrl = url + "/theme";
  let stored = structuredClone(theme);
  let failure = "";
  let pendingPut: Promise<void> | undefined;
  const requests: { method: string; url: string; body?: unknown }[] = [];
  async function fetch(path: string, options: RequestInit = {}) {
    const method = options.method || "GET";
    const body = typeof options.body === "string" ? JSON.parse(options.body) : undefined;
    requests.push({ url: path, method, body });
    if (path === url && method === "GET") return Response.json({ ...row, theme_json: stored });
    if (path === themeUrl && method === "PUT") {
      if (pendingPut) {
        const gate = pendingPut;
        pendingPut = undefined;
        await gate;
      }
      if (failure) return Response.json({ error: failure }, { status: 409 });
      const accepted = validateTheme(body.theme_json);
      if (!accepted.theme) return Response.json({ error: "Validation failed", problems: accepted.problems }, { status: 400 });
      stored = accepted.theme;
    } else if (path !== themeUrl || method !== "GET") throw new Error("Unexpected request " + method + " " + path);
    return Response.json({ theme: stored, effective_tokens: {}, problems: [] });
  }
  const entries = [...new Set([entry, ...otherParts.map(node => entryForNode(node)!)])];
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: row.quote_id, sectionPublicId: sectionId }, { entries }));
  // The stored-value dot removes itself on Reset.
  const create = document.createElement.bind(document);
  document.createElement = tag => {
    const node = create(tag);
    return Object.assign(node, { remove() { node.parentNode?.removeChild(node); } });
  };
  const confirm = vi.fn(() => confirmed);
  const messages: string[] = [];
  const notify = (message: string) => { messages.push(message); };
  const section = { public_id: sectionId, content: { components: [part, ...otherParts] }, answer_maps: [] };
  let selectedId = part.question_id;
  const selectedNode = () => section.content.components.find(node => node.question_id === selectedId)!;
  const markDirty = vi.fn();
  const window = { addEventListener() {}, __studio: lookQuestion(confirm), location: { search: "?inspector=2&funnel=" + row.public_id }, confirm, alert: notify } as
    { addEventListener(): void; __studio: ReturnType<typeof lookQuestion>; location: { search: string }; confirm: typeof confirm; alert: typeof notify; __LG_INSPECTOR__: Client };
  const context = createContext({ document, window, URLSearchParams, setTimeout, clearTimeout, fetch, confirm, alert: notify, showRefusal: notify,
    selectedNode, markDirty });
  new Script(inspectorClientScript()).runInContext(context);
  const client = window.__LG_INSPECTOR__;
  const providers = new Map<string, Provider>();
  const register = client.records;
  client.records = (name, provider) => {
    providers.set(name, provider);
    if (name === "funnel-theme") vi.spyOn(provider, "write");
    register(name, provider);
  };
  new Script(studioRecordsScript()).runInContext(context);
  client.studio = { on: vi.fn(), selected: selectedNode, state: () => section }; // ui-section-studio.ts:4716–4737
  function open(node: Part) {
    selectedId = node.question_id;
    client.select(node);
    const panel = document.querySelector(`[data-insp-entry="${entryForNode(node)}"]`)!;
    expect(panel.hidden).toBe(false);
    panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
    expect(panel.querySelector('[data-insp-tab="Style"]')!.hidden).toBe(false);
    return panel;
  }
  let panel = open(part);
  const button = (caption: string) => panel.querySelectorAll("button").find(el => el.textContent === caption);
  const field = (path: string) => panel.querySelector(`[data-insp-control="${panel.getAttribute("data-insp-entry")}/${path}"]`)!;
  const provider = providers.get("funnel-theme")!;
  const puts = () => requests.filter(call => call.method === "PUT");
  const feedback = () => [...messages, document.querySelector("[data-insp-root]")!.textContent].join("\n");
  function holdNextPut() {
    let release!: () => void;
    pendingPut = new Promise(resolve => { release = resolve; });
    return release;
  }
  function saveSelectedPart() {
    // collectSection installs a changed part into the tree without reopening the panel (ui-section-studio.ts:20641).
    const node = selectedNode();
    const collected = client.collect(node);
    if (collected.changed) section.content.components[section.content.components.indexOf(node)] = collected.record;
    return selectedNode();
  }
  return { part, entry, client, button, confirm, provider, field, puts, requests, feedback, theme, themeUrl,
    stored: () => stored, failWith: (reason: string) => { failure = reason; },
    select: (node: Part) => { panel = open(node); }, holdNextPut, saveSelectedPart, markDirty };
}

type Page = ReturnType<typeof page>;
function expectUnchanged(ui: Page, original: Part) {
  expect(ui.client.collect(ui.part)).toEqual({ record: original, changed: false });
  expect(ui.part).toEqual(original);
  expect(ui.client.changes()).toEqual([]);
  expect(ui.client.collectOwners()).toEqual([]);
}

function expectWritePaths(ui: Page, paths: string[]) {
  expect(ui.provider.write).toHaveBeenCalledOnce();
  expect([...vi.mocked(ui.provider.write).mock.calls[0]![1]].sort()).toEqual(paths.sort());
}

describe("Look for the whole funnel", () => {
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it("promotes the Button's open, unsaved Look and its own colours in one theme PUT", async () => {
    const ui = page(withLook("Button"));
    const original = structuredClone(ui.part);
    ui.field("style/look").querySelector('[data-insp-option="Outline"]')!.click();
    ui.button(useLook)!.click();
    await nextTurn();
    const expected = { ...ui.theme, button_defaults: { ...ui.theme.button_defaults, fill: "outline",
      background_role: "accent", text_role: "text_primary" } };
    expect(ui.puts()).toEqual([{ method: "PUT", url: ui.themeUrl, body: { theme_json: expected } }]);
    expect(ui.confirm).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^Use this look for every button in this funnel\? Parts with their own look keep it\.$/i));
    expectWritePaths(ui, ["button_defaults.fill", "button_defaults.background_role", "button_defaults.text_role"]);
    expect((await ui.provider.read())).toEqual(expected);
    expect(ui.feedback()).toContain(saved);
    expect(ui.part).toEqual(original);
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.dyn.button_look.look"]);
    expect(ui.client.collectOwners()).toEqual([]);
  });

  it("removes a target with an absent part source and retains the loaded theme parent", async () => {
    const ui = page(example("Button"));
    const original = structuredClone(ui.part);
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.puts()).toEqual([{ method: "PUT", url: ui.themeUrl,
      body: { theme_json: { ...ui.theme, button_defaults: {} } } }]);
    expectWritePaths(ui, ["button_defaults.fill"]);
    expectUnchanged(ui, original);
  });

  it("promotes and keeps editing the installed record when section Save leaves the Button panel open", async () => {
    const ui = page(withLook("Button"));
    const original = structuredClone(ui.part);
    ui.field("style/look").querySelector('[data-insp-option="Outline"]')!.click();
    const installed = ui.saveSelectedPart();
    expect(installed).not.toBe(ui.part);
    expect(installed).toHaveProperty("props.dyn.button_look.look", "outline");
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.puts()).toHaveLength(1);
    expect(ui.stored().button_defaults?.fill).toBe("outline");
    ui.button(resetLook)!.click();
    ui.field("style/look").querySelector('[data-insp-option="Filled"]')!.click();
    const expected = { ...installed, design_overrides: {}, props: { ...installed.props,
      dyn: { button_look: { look: "fill", sub_line: "Keep this line" } } } };
    expect(ui.client.collect(installed)).toEqual({ record: expected, changed: true });
    expect(ui.part).toEqual(original);
    expect(ui.puts()).toHaveLength(1);
  });

  it("leaves the part and the funnel untouched when confirmation is declined", async () => {
    const ui = page(withLook("Button"), false);
    const original = structuredClone(ui.part);
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.confirm).toHaveBeenCalledOnce();
    expect(ui.requests).toEqual([]);
    expect(ui.stored()).toEqual(ui.theme);
    expectUnchanged(ui, original);
  });

  it("reports a failed PUT, keeps the acknowledged record intact and can retry", async () => {
    const ui = page(withLook("Button"));
    const original = structuredClone(ui.part);
    const before = await ui.provider.read();
    const reason = "The funnel changed while you were editing.";
    ui.failWith(reason);
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.puts()).toHaveLength(1);
    expect(ui.feedback()).toContain(reason);
    expect(ui.feedback()).not.toContain(saved);
    expect(before).toEqual(ui.theme);
    expect(await ui.provider.read()).toEqual(ui.theme);
    expect(ui.stored()).toEqual(ui.theme);
    expectUnchanged(ui, original);
    ui.failWith("");
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.puts()[1]).toEqual(ui.puts()[0]);
    expect(ui.feedback()).toContain(saved);
  });

  // FULL-U1 (sweep B2 ii): a part-only Text link look is never sent (the theme gate refuses it); the reason is shown.
  it("never sends a part-only Text link look; says which looks the funnel default can store", async () => {
    const ui = page(withLook("Button"));
    const original = structuredClone(ui.part);
    ui.field("style/look").querySelectorAll("[data-insp-option]")
      .find(option => option.getAttribute("data-insp-option") === "Text link")!.click();
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.puts()).toHaveLength(0);
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(validateTheme({ button_defaults: { fill: "text_link" } } as unknown as ThemeJson).theme).toBeNull();
    expect(ui.feedback()).toContain("the funnel default is Filled, Outline or Soft");
    expect(ui.feedback()).not.toContain(saved);
    expect(await ui.provider.read()).toEqual(ui.theme);
    expect(ui.stored()).toEqual(ui.theme);
    expect(ui.part).toEqual(original);
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.dyn.button_look.look"]);
  });

  it("promotes the Card's colour, radius and shadow through the same funnel provider", async () => {
    const ui = page(withLook("Card"));
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.puts()).toEqual([{ method: "PUT", url: ui.themeUrl, body: { theme_json: { ...ui.theme,
      card_defaults: { background_role: "accent", radius: "md", shadow: "sm" } } } }]);
    expect(ui.confirm).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^Use this look for every card in this funnel\? Custom looks stay\. Exact card corners go\.$/i));
    expectWritePaths(ui, ["card_defaults.background_role", "card_defaults.radius", "card_defaults.shadow"]);
  });

  it("keeps both confirmed defaults when selection changes while the Button PUT is pending", async () => {
    const card = withLook("Card").part;
    const ui = page(withLook("Button"), true, [card]);
    const release = ui.holdNextPut();
    ui.button(useLook)!.click();
    await nextTurn();
    expect(ui.puts()).toHaveLength(1);
    ui.select(card);
    ui.button(useLook)!.click();
    await nextTurn();
    release();
    await nextTurn();
    const buttonTheme = { ...ui.theme, button_defaults: { ...ui.theme.button_defaults,
      fill: "soft", background_role: "accent", text_role: "text_primary" } };
    const both = { ...buttonTheme, card_defaults: { background_role: "accent", radius: "md", shadow: "sm" } };
    expect(ui.puts().map(item => item.body)).toEqual([{ theme_json: buttonTheme }, { theme_json: both }]);
    expect(ui.stored()).toEqual(both);
    expect(await ui.provider.read()).toEqual(both);
    expect(ui.client.changes()).toEqual([]);
  });

  it("cancels an unsaved-only Button look without creating a stored path or a parent", async () => {
    const source = example("Button");
    const original = structuredClone(source.part);
    const ui = page(source);
    ui.field("style/look").querySelector('[data-insp-option="Outline"]')!.click();
    const colour = ui.field("style/colour").querySelector("select")!;
    colour.value = "accent";
    colour.fire("change");
    expect(ui.client.changes().map(edit => edit.path).sort())
      .toEqual(["design_overrides.buttonBackground", "props.dyn.button_look.look"]);
    ui.markDirty.mockClear();
    ui.button(resetLook)!.click();
    expectUnchanged(ui, original);
    expect(ui.markDirty).not.toHaveBeenCalled();
    expect(colour.value).toBe("Theme: Button");
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(ui.requests).toEqual([]);
  });

  for (const kind of ["Button", "Card"] as const) {
    it(`opens and saves an untouched ${kind} with no requests or changed paths`, async () => {
      const source = withLook(kind);
      const original = structuredClone(source.part);
      const ui = page(source);
      expectUnchanged(ui, original);
      expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
      expect(ui.requests).toEqual([]);
      expect(ui.markDirty).not.toHaveBeenCalled();
    });

    it(`resets every stored ${kind} look source while preserving unrelated data and its loaded parents`, async () => {
      const source = withLook(kind);
      const original = structuredClone(source.part);
      const ui = page(source);
      const expected = example(kind).part;
      if (kind === "Button") {
        expected.question_key = "next_step";
        expected.props = { ...expected.props, dyn: { button_look: { sub_line: "Keep this line" } } };
        expected.design_overrides = {};
        ui.field("style/look").querySelector('[data-insp-option="Outline"]')!.click();
      } else {
        expected.props = { ...expected.props, padding: "l" };
      }
      ui.markDirty.mockClear();
      ui.button(resetLook)!.click();
      expect(ui.markDirty).toHaveBeenCalledOnce();
      const result = ui.client.collect(ui.part);
      expect(result).toEqual({ record: expected, changed: true });
      expect(ui.part).toEqual(original);
      expect(ui.client.collectOwners()).toEqual([]);
      const listed = FUNNEL_DEFAULT_TARGETS[ui.entry]!.flatMap(target => target.clears);
      const storedPaths = [...new Set(listed)].filter(path => {
        return path.split(".").reduce<unknown>((parent, key) =>
          parent && typeof parent === "object" ? (parent as Record<string, unknown>)[key] : undefined, original) !== undefined;
      });
      expect(ui.client.changes().map(change => change.path).sort()).toEqual(storedPaths.sort());
      // Compare against the captured part's validation result, including its original conditional context.
      const validation = (part: Part) => validateSectionContent({ components: [part] }).errors;
      expect(validation(result.record)).toEqual(validation(example(kind).part));
      if (kind === "Button") {
        expect(ui.field("style/colour").querySelector("select")!.value).toBe("Theme: Button");
        expect(ui.field("style/look").querySelector('[aria-pressed="true"]')).toBeNull();
        ui.field("style/look").querySelector('[data-insp-option="Filled"]')!.click();
        const edited = ui.client.collect(ui.part).record;
        expect(edited).toEqual({ ...expected, props: { ...expected.props,
          dyn: { button_look: { sub_line: "Keep this line", look: "fill" } } } });
        ui.button(resetLook)!.click();
        expect(ui.client.collect(ui.part)).toEqual({ record: expected, changed: true });
      }
      // Studio flushes the selected part into its section tree when moving to another panel.
      ui.client.select(null);
      expect(ui.part).toEqual(expected);
      ui.select(ui.part);
      expect(ui.client.collect(ui.part).record).toEqual(expected);
      expect(ui.client.changes().map(change => change.path).sort()).toEqual(storedPaths);
      await nextTurn();
      expect(ui.requests).toEqual([]);
    });
  }

  it("leaves an unmapped part untouched when the funnel look controls are unavailable", async () => {
    const source = example("Headline");
    const original = structuredClone(source.part);
    const ui = page(source);
    expect(FUNNEL_DEFAULT_TARGETS[ui.entry]).toBeUndefined();
    for (const caption of [useLook, resetLook]) {
      const button = ui.button(caption);
      // Slice M02 gives every part kind "Look for the whole funnel" (r6-m02, quote area part_looks); its buttons act
      // only on a press after a confirm, so opening the part shows them and still writes and requests nothing.
      if (button?.closest(".lg-insp-m02")) continue;
      if (button) {
        expect(button.closest("[hidden]")).not.toBeNull();
        button.click();
      }
    }
    await nextTurn();
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(ui.requests).toEqual([]);
    expectUnchanged(ui, original);
  });
});
