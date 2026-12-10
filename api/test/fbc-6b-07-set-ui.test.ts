import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, hasSqlite, installFakeAi, makeEnv } from "./helpers/x06-ai-kit";

const site = "picture-site";
const labels = ["18–29", "30–39", "40–49", "50+"];
const description = "A cyclist in soft morning light";
const style = "Pencil <drawing>";
const source = inspectorWidgets().find(widget => widget.id === "ai-pictures")!.source;

function studioCode(start: string, end: string) {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start);
  const to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio code at " + start);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}

function button(root: MiniNode, label: string) {
  const el = root.querySelectorAll("button").find(node => node.textContent.trim() === label && !node.closest("[hidden]"));
  if (!el) throw new Error("Missing visible button " + label);
  return el;
}

interface SetRequest {
  site_id: string;
  presetId: number | string;
  set: { kind: string; id: string; count: number; index: number; description: string; variant: string; change?: string };
}

describe.skipIf(!hasSqlite)("review pictures in the Studio picker", () => {
  let db: ReturnType<typeof createDb>;
  let env: ReturnType<typeof makeEnv> & { LEADGEN_PERSONA_MONTHLY_QUOTA?: string };
  let ai: ReturnType<typeof installFakeAi>;
  let presetId: number;
  let pickerTemplate: MiniNode, siteTemplate: MiniNode;

  beforeAll(() => {
    // Only this shared dialog and the Studio site selector take part in a
    // picture pick. Clone the real markup for each run, without mounting the
    // rest of the Studio (and every unrelated inspector control) each time.
    const page = miniDocument(renderSectionStudio({
      public_id: "section", section_name: "Pictures", status: "active", activity: "", vertical: "",
      headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
      content: { components: [] },
    }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 },
    "", false, 0, true, [], { sectionPublicId: "section", quoteId: null, live: true }));
    pickerTemplate = page.getElementById("lg-media-picker")!.cloneNode(true);
    siteTemplate = page.querySelector("[data-frame-pick-site]")!.cloneNode(true);
  });

  beforeEach(() => {
    db = createDb();
    addSite(db, site, "Picture site", "finance");
    env = makeEnv(db);
    ai = installFakeAi(() => ({ status: 400 }));
    db.prepare("INSERT INTO leadgen_persona_quota (site_id, period_ym, used) VALUES (?, strftime('%Y%m','now'), 12)").run(site);
    presetId = Number(db.prepare("INSERT INTO prompt_presets (slug, name, category, prompt_template) VALUES (?, ?, 'image', ?)")
      .run("pencil", style, "Draw in pencil for {{brand_name}}.").lastInsertRowid);
  });

  afterEach(() => { ai.restore(); db.close(); });

  function editor(names = labels, frameSite = site) {
    if (source.kind !== "script") throw new Error("Expected the registered pictures widget");
    const part = {
      type: "ImageCardAnswerGrid" as const, question_id: "ages", props: { helper: "Original copy" },
      choices: names.map((label, i) => ({
        label, value: "twin", analytics_id: "answer-" + i, imageMediaId: "original/" + i,
        ...(i === 1 ? {} : { image_alt: "  Handwritten " + i + "  " }),
      })),
    };
    const original = structuredClone(part);
    const document = miniDocument("<main data-insp-root></main>");
    const picker = document.root.appendChild(pickerTemplate.cloneNode(true));
    const siteSelect = document.root.appendChild(siteTemplate.cloneNode(true));
    const option = document.createElement("option");
    option.value = site;
    siteSelect.appendChild(option);
    siteSelect.value = frameSite;
    const row = document.createElement("div");
    row.innerHTML = source.html();
    document.querySelector("[data-insp-root]")!.appendChild(row);
    const estimates: Array<{ body: { count?: number; set?: SetRequest["set"] }; send(): Promise<void> }> = [];
    const pictures: Array<{ body: SetRequest; send(): Promise<void> }> = [];
    const keys: string[] = [];
    // The widget can reach only these in-process admin routes. The handler's
    // separate provider fetch is always the x06 fake, including error cases.
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      const path = url.split("?")[0];
      if (["/api/admin/ai/presets", "/api/admin/sites", "/api/admin/media", "/api/admin/media/upload"].includes(path!)) {
        return admin.request(url, init, env);
      }
      if (path !== "/api/admin/ai/image" || init?.method !== "POST") throw new Error("Unexpected widget request " + url);
      const body = JSON.parse(String(init.body));
      const estimating = body.estimate || body.preview;
      return new Promise<Response>(resolve => {
        (estimating ? estimates : pictures).push({ body, async send() {
          const response = await admin.request(url, init, env);
          if (!estimating && response.ok) keys.push((await response.clone().json() as { storage_key: string }).storage_key);
          resolve(response);
        } });
      });
    });
    const widget = vi.fn(), onInput = vi.fn(), inspector = { widget, onInput };
    const studio = runInNewContext([
      source.script,
      // ENGINE-EXT C11/C12, L1-X10/L1-X12 (adapted by L6b-INT2-1)
      studioCode("  var studioListeners =", "  // Register before"),
      // INT-M19 gate fix: 1874574f (L1-29 Save guard) reads studioSaveButton and guardInspectorSave in the inspectorApi block.
      studioCode("  var studioSaveButton =", "  if (studioSaveButton) {"),
      studioCode("  var inspectorApi = window.__LG_INSPECTOR__", "  var studioBooted"),
      studioCode("  function markDirty()", "\n"),
      "function afterModelChange() { markDirty(); }",
      studioCode("  function trimStr(", "\n  function "),
      studioCode("  function clearChildren(", "\n  function "),
      studioCode("  function findChoice(", "  function selectedChoiceKey("),
      studioCode("  var mediaPickTarget = null;", "  // --- §5.4 Move to funnel layout"),
      studioCode("  // Media picker chrome.", "  // §6.1.3 keyboard:"),
      "inspectorApi.studio",
    ].join("\n"), {
      document, window: { __LG_INSPECTOR__: inspector }, inspectorApi: inspector, fetch, FormData, crypto,
      state: { public_id: "section" },
      selectedNode: () => part, findRef: (qid: string) => qid === part.question_id && { node: part },
      selectComponent: vi.fn(), deleteSelectedWithUndo: vi.fn(), computeIssues: vi.fn(),
      renderDirtyIndicator: vi.fn(), renderChoiceEditor: vi.fn(),
    });
    const client = widget.mock.calls[0]![1];
    const ctx = { owner: "part", row: 1, live: true, controlId: "part-picture-answers/content/pictures" };
    client.mount(row, ctx);
    client.populate(part, row, ctx);
    button(row, "Create with AI").click();
    const prompt = picker.querySelector("#lg-media-ai-prompt")!;
    const create = picker.querySelector("#lg-media-ai-generate")!;
    function describeSet() {
      button(picker, "One for each answer (" + names.length + ")").click();
      prompt.value = description;
      prompt.fire("input");
    }
    async function start() {
      describeSet();
      await vi.waitFor(() => expect(estimates.length).toBeGreaterThan(0));
      await estimates.at(-1)!.send();
      await vi.waitFor(() => expect(create.disabled).toBe(false));
      button(picker, style).click();
      create.click();
    }
    async function finishImage(i: number) {
      await vi.waitFor(() => expect(pictures).toHaveLength(i + 1));
      await pictures[i]!.send();
    }
    function scratch() {
      const draft = structuredClone(original);
      client.collect(draft, row, ctx);
      return draft;
    }
    const tiles = () => picker.querySelectorAll("[data-ai-tile]");
    const clear = () => expect(part).toEqual(original);
    return { part, original, picker, prompt, create, fetch, onInput, keys, estimates, pictures, describeSet,
      start, finishImage, tiles, clear, scratch, studio, document };
  }

  it("shows the estimate first, streams four styled answers, redoes only one and applies the reviewed set on Use all", async () => {
    const ui = editor();
    expect(ui.create.disabled).toBe(true);
    ui.describeSet();
    await vi.waitFor(() => expect(ui.estimates).toHaveLength(1));
    expect(ui.estimates[0]!.body).toMatchObject({ estimate: true, count: 4, site_id: site });
    expect(ui.create.disabled).toBe(true);
    ui.create.click();
    expect(ai.imagePrompts).toEqual([]);
    await ui.estimates[0]!.send();
    await vi.waitFor(() => expect(ui.create.disabled).toBe(false));
    expect(ui.picker.querySelector("[data-ai-cost]")!.textContent).toMatch(/4 pictures.*12 of 50/i);
    expect(button(ui.picker, "Match this funnel’s pictures").disabled).toBe(true);
    expect(ui.picker.querySelector("drawing")).toBeNull();
    expect(ui.picker.querySelector("[data-ai-variation]")!.textContent).toContain(labels.join(", "));
    const [presetUrl] = ui.fetch.mock.calls.find(([url]) => url.startsWith("/api/admin/ai/presets"))!;
    const filters = new URL(presetUrl, "https://test.invalid").searchParams;
    expect([filters.get("category"), filters.get("active_only")]).toEqual(["image", "true"]);
    button(ui.picker, style).click();
    ui.create.click();
    ui.create.click();
    expect(ui.tiles().map(tile => tile.textContent)).toEqual(labels.map(label => expect.stringContaining(label)));
    expect(ui.tiles().filter(tile => tile.textContent.includes("Creating…"))).toHaveLength(4);
    for (let i = 0; i < labels.length; i++) {
      await ui.finishImage(i);
      await vi.waitFor(() => expect(ui.tiles()[i]!.querySelector("img")!.getAttribute("src")).toBe("/media/" + ui.keys[i]));
      ui.clear();
    }
    const id = ui.pictures[0]!.body.set.id;
    ui.pictures.forEach(({ body }, index) => {
      expect(String(body.presetId)).toBe(String(presetId));
      expect(body).toMatchObject({ site_id: site, set: { kind: "answers", id, index, variant: labels[index], count: 4, description } });
    });
    ui.tiles()[2]!.querySelector("button")!.click();
    const change = ui.picker.querySelector("[data-ai-change]")!;
    change.value = "Turn slightly left";
    change.fire("input");
    button(ui.picker, "Redo this one").click();
    await ui.finishImage(4);
    expect(ui.pictures[4]!.body.set).toEqual({ ...ui.pictures[2]!.body.set, change: "Turn slightly left" });
    expect(String(ui.pictures[4]!.body.presetId)).toBe(String(presetId));
    expect(ai.imagePrompts).toHaveLength(5);
    expect(ai.imagePrompts.every(text => text.includes("Draw in pencil for Picture site."))).toBe(true);
    const reviewed = [ui.keys[0], ui.keys[1], ui.keys[4], ui.keys[3]];
    await vi.waitFor(() => expect(ui.tiles().map(tile => tile.querySelector("img")?.getAttribute("src")))
      .toEqual(reviewed.map(key => "/media/" + key)));
    ui.clear();
    expect(ui.scratch()).toEqual(ui.original);
    expect(ui.onInput).not.toHaveBeenCalled();
    button(ui.picker, "Use all 4").click();
    const expected = structuredClone(ui.original);
    expected.choices.forEach((choice, i) => { choice.imageMediaId = reviewed[i]!; });
    expected.choices[1]!.image_alt = labels[1];
    expect(ui.part).toEqual(expected);
    expect(ui.scratch().choices[1]).toEqual(expected.choices[1]);
    expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
  });

  it("cancels queued pictures and lets the operator use a completed picture by itself", async () => {
    const ui = editor();
    await ui.start();
    await ui.finishImage(0);
    await vi.waitFor(() => expect(ui.pictures).toHaveLength(2));
    button(ui.picker, "Cancel").click();
    await ui.finishImage(1);
    await vi.waitFor(() => expect(ui.tiles()[1]!.querySelector("img")).toBeTruthy());
    expect(ui.tiles().slice(2).every(tile => tile.textContent.includes("Cancelled"))).toBe(true);
    expect(ui.pictures).toHaveLength(2);
    ui.clear();
    ui.tiles()[1]!.querySelector("button")!.click();
    button(ui.picker, "Use this one").click();
    const expected = structuredClone(ui.original);
    Object.assign(expected.choices[1]!, { imageMediaId: ui.keys[1], image_alt: labels[1] });
    expect(ui.part).toEqual(expected);
  });

  it("keeps other pictures after a refusal and stages an upload and a library replacement until Use", async () => {
    const ui = editor();
    await ui.start();
    await ui.finishImage(0);
    env.LEADGEN_PERSONA_MONTHLY_QUOTA = "13";
    await ui.finishImage(1);
    delete env.LEADGEN_PERSONA_MONTHLY_QUOTA;
    await ui.finishImage(2);
    await ui.finishImage(3);
    await vi.waitFor(() => expect(ui.tiles()[3]!.querySelector("img")).toBeTruthy());
    const refused = ui.tiles()[1]!;
    expect(refused.textContent).toContain("You've reached this site's monthly limit of 13");
    expect(button(refused, "Try again").disabled).toBe(false);
    button(refused, "Upload my own").click();
    const file = ui.picker.querySelector("#lg-media-upload-file")!;
    Object.assign(file, { files: [new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])], "mine.png", { type: "image/png" })] });
    file.fire("change");
    await vi.waitFor(() => expect(ui.tiles()[1]!.querySelector("img")).toBeTruthy());
    const uploaded = ui.tiles()[1]!.querySelector("img")!.getAttribute("src")!;
    ui.clear();
    ui.tiles()[2]!.querySelector("button")!.click();
    button(ui.picker, "Pick from the library").click();
    await vi.waitFor(() => expect(ui.picker.querySelector("[data-media-pick]")).toBeTruthy());
    ui.picker.querySelector('[data-media-pick="' + ui.keys[0] + '"]')!.click();
    ui.clear();
    expect(ui.onInput).not.toHaveBeenCalled();
    button(ui.picker, "Use all 4").click();
    expect(ui.part.choices.map(choice => choice.imageMediaId)).toEqual([ui.keys[0], uploaded.slice("/media/".length), ui.keys[0], ui.keys[2]]);
  });

  it("discards a late picture and the remaining queue when the operator opens another answer", async () => {
    const ui = editor();
    await ui.start();
    await vi.waitFor(() => expect(ui.pictures).toHaveLength(1));
    ui.picker.querySelector("#lg-media-picker-close")!.click();
    ui.studio.openMediaPicker({ qid: ui.part.question_id, value: { index: 3, value: "twin" } });
    await ui.finishImage(0);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(ui.pictures).toHaveLength(1);
    expect(ui.tiles()).toHaveLength(0);
    expect(ui.create.disabled).toBe(true);
    ui.clear();
  });

  it("waits for the one-picture estimate when the count changes and keeps a failed redo until it is retried", async () => {
    const ui = editor();
    ui.describeSet();
    button(ui.picker, "One picture").click();
    expect(ui.estimates.map(call => call.body.count)).toEqual([4, 1]);
    await ui.estimates[0]!.send();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(ui.create.disabled).toBe(true);
    await ui.estimates[1]!.send();
    await vi.waitFor(() => expect(ui.create.disabled).toBe(false));
    expect(ui.picker.querySelector("[data-ai-cost]")!.textContent).toMatch(/1 picture.*12 of 50/);
    button(ui.picker, style).click();
    ui.create.click();
    await ui.finishImage(0);
    expect(ui.pictures[0]!.body.set).toMatchObject({ count: 1, index: 0, variant: labels[1] });
    await vi.waitFor(() => expect(ui.tiles()[0]!.querySelector("img")).toBeTruthy());
    env.LEADGEN_PERSONA_MONTHLY_QUOTA = "13";
    button(ui.picker, "Redo this one").click();
    await ui.finishImage(1);
    await vi.waitFor(() => expect(button(ui.tiles()[0]!, "Try again").disabled).toBe(false));
    expect(ui.tiles()[0]!.querySelector("img")!.getAttribute("src")).toBe("/media/" + ui.keys[0]);
    expect(ui.picker.querySelector("[data-ai-redo-cost]")!.textContent).toContain("13 of 13");
    ui.clear();
    delete env.LEADGEN_PERSONA_MONTHLY_QUOTA;
    button(ui.tiles()[0]!, "Try again").click();
    await ui.finishImage(2);
    await vi.waitFor(() => expect(ui.tiles()[0]!.querySelector("img")!.getAttribute("src")).toBe("/media/" + ui.keys[1]));
    expect(ui.pictures.map(call => call.body.set)).toEqual(Array(3).fill(ui.pictures[0]!.body.set));
    ui.clear();
    button(ui.picker, "Use this one").click();
    const expected = structuredClone(ui.original);
    Object.assign(expected.choices[1]!, { imageMediaId: ui.keys[1], image_alt: labels[1] });
    expect(ui.part).toEqual(expected);
  });

  it("uses the selected CMS site and the read-only set preview above the plain estimate's 12-picture limit", async () => {
    addSite(db, "second-site", "Another site", "finance");
    const ui = editor(Array.from({ length: 13 }, (_, i) => "Answer " + i), "");
    ui.describeSet();
    const choose = ui.picker.querySelector("#lg-ai-site")!;
    await vi.waitFor(() => expect(choose.textContent).toContain("Picture site"));
    expect(choose.value).toBe("");
    expect(ui.create.disabled).toBe(true);
    choose.value = site;
    choose.fire("change");
    await vi.waitFor(() => expect(ui.estimates).toHaveLength(1));
    expect(ui.estimates[0]!.body).toMatchObject({ site_id: site, preview: true, set: { kind: "answers", count: 13 } });
    await ui.estimates[0]!.send();
    await vi.waitFor(() => expect(ui.create.disabled).toBe(false));
    expect(ui.picker.querySelector("[data-ai-cost]")!.textContent).toMatch(/13 pictures.*12 of 50/);
    expect(ai.imagePrompts).toHaveLength(0);
    ui.clear();
  });

  it("preflights Use all when the Studio has rebuilt the list and removed a duplicate-valued answer", async () => {
    const ui = editor();
    await ui.start();
    for (let i = 0; i < labels.length; i++) await ui.finishImage(i);
    await vi.waitFor(() => expect(button(ui.picker, "Use all 4").disabled).toBe(false));
    ui.part.choices = structuredClone(ui.part.choices.slice(1));
    const beforeUse = structuredClone(ui.part);
    button(ui.picker, "Use all 4").click();
    expect(ui.part).toEqual(beforeUse);
    expect(ui.picker.querySelector("#lg-media-picker-status")!.textContent).toMatch(/answer|target/i);
    expect(ui.onInput).not.toHaveBeenCalled();
  });
});
