import { studioPatchReply } from "./helpers/studio-patch-reply";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { matchingNewPart, olderPartSummary, typeMap } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { validateSectionContent, type LeadgenComponentNode as Part, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { miniDocument } from "./helpers/mini-dom";

const summaryId = "part-older/content/older-types-and-what-each-holds";
const actionId = "part-older/content/btns-4";
const noMatch = "No matching new part for this older type.";

const names: Partial<Record<Part["type"], string>> = {
  HeaderBar: "Header bar", FooterBar: "Footer bar", TrustBar: "Trust bar", LogoStrip: "Logo strip",
  StepIndicator: "Step counter", ProgressBar: "Progress bar", HeaderLogo: "Header logo", BackButton: "Back button",
  DisclosureLink: "Disclosure link", BackgroundPanel: "Background panel", AutoAdvanceButton: "Auto-continue button",
  SuccessState: "Success message", ReassuranceBadge: "Reassurance badge", SecureFormBadge: "Secure form badge",
  ValidationError: "Error message",
};

// The authored examples from fbc-4-07-older-parts, including the two trust types.
// Expected values come from the actual server helpers for each input.
const examples: Part[] = [
  { type: "HeaderBar", question_id: "header", props: {
    logoMediaId: "brand.svg", logoAlt: "Our brand", back: true, backLabel: "Go back",
    secure: false, secureText: "Secure", cta: { label: "Call us", tel: "+1 555 0100" },
  } },
  { type: "FooterBar", question_id: "footer", props: {
    legalHtml: "<p>Terms &amp; conditions</p>", trustMessages: ["Licensed", "Insured"],
    links: [{ label: "Privacy", href: "/privacy" }, { label: "Contact", href: "#contact" }],
  } },
  { type: "TrustBar", question_id: "trust" },
  { type: "LogoStrip", question_id: "logos", props: {
    logos: [{ mediaId: "a.svg", alt: "First partner" }, { mediaId: "b.svg", alt: "Second partner" }],
  } },
  { type: "StepIndicator", question_id: "counter", props: { steps: 5, current: 2 } },
  { type: "ProgressBar", question_id: "progress", props: { mode: "step", step: 1, totalSteps: 4, label: "Your progress" } },
  { type: "HeaderLogo", question_id: "logo", props: { logoMediaId: "brand.png", siteName: "Acme", accent: "Quotes" } },
  { type: "BackButton", question_id: "back", props: { label: "Previous question" } },
  { type: "DisclosureLink", question_id: "disclosure", props: { label: "Disclosure", panelHtml: "<p>Offers may vary.</p>" } },
  { type: "BackgroundPanel", question_id: "panel", props: { background: "wash", gradient: "accent", imageMediaId: "sky.jpg" },
    children: [{ type: "TextBlock", question_id: "caption", props: { role: "body", text: "Your options" } }] },
  { type: "AutoAdvanceButton", question_id: "next", props: { label: "Next question" },
    design_overrides: { buttonBackground: "brand_primary", buttonText: "#FFFFFF" } },
  { type: "SuccessState", question_id: "success", props: { heading: "All set", message: "We will call shortly.", icon: "✓" } },
  { type: "ReassuranceBadge", question_id: "reassurance", props: { icon: "★", text: "Rated by customers" } },
  { type: "SecureFormBadge", question_id: "secure", props: {
    text: "Secure form", icon: "🔒", items: ["Encrypted", { icon: "✓", text: "Verified" }],
  } },
  { type: "ValidationError", question_id: "error", props: { text: "Please enter your postcode." } },
];

const otherExamples: Part[] = [
  { type: "HeaderBar", question_id: "h", props: { back: false } },
  { type: "StepIndicator", question_id: "s", props: { steps: 6 } },
  { type: "ProgressBar", question_id: "p", props: { mode: "percent", percent: 0 } },
  { type: "DisclosureLink", question_id: "d", props: { html: "See <b>terms</b>." } },
  { type: "BackButton", question_id: "b", props: { old_editor_option: { value: 1 } } },
  { type: "FooterBar", question_id: "legal", props: {
    legalHtml: '<p><a href="/terms" title="A > B">Terms</a> &amp; privacy.</p><p>Read<br>more.</p>',
  } },
  { type: "FooterBar", question_id: "legal", props: { links: [], trustMessages: [] } },
  { type: "SecureFormBadge", question_id: "secure", props: { items: [{ label: "Licensed" }, { old_format: { enabled: true } }] } },
  { type: "SecureFormBadge", question_id: "secure", props: { items: [] } },
];

function partsFromSectionCopy(): Part[] {
  const file = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  if (!existsSync(file)) return [];
  const rows: { content_json: string }[] = JSON.parse(readFileSync(file, "utf8"));
  const parts: Part[] = [];
  function visit(nodes: Part[]) {
    for (const node of nodes) {
      if (names[node.type]) parts.push(node);
      if (node.children) visit(node.children);
    }
  }
  for (const row of rows) visit((JSON.parse(row.content_json) as LeadgenSectionContent).components);
  return parts;
}

type Summary = (record: Part) => { rows: string[][] };
type Action = (ctx: { record: Part; studio: { insert: ReturnType<typeof vi.fn> } }) => void;
let summary: Summary;
let action: Action;
let copiedParts: Part[];
beforeAll(() => {
  const readonly = vi.fn<(name: string, fn: Summary) => void>();
  const registerAction = vi.fn<(name: string, fn: Action) => void>();
  const document = miniDocument("<div data-insp-root></div>");
  runInNewContext(studioRecordsScript(), {
    document, window: { __LG_INSPECTOR__: { readonly, action: registerAction }, alert: vi.fn() },
  });
  expect(readonly.mock.calls.map(([name]) => name)).toContain("older-summary");
  expect(registerAction.mock.calls.map(([name]) => name)).toContain("older-add-matching");
  summary = readonly.mock.calls.find(([name]) => name === "older-summary")![1];
  action = registerAction.mock.calls.find(([name]) => name === "older-add-matching")![1];
  copiedParts = partsFromSectionCopy();
});

function expectParity(part: Part) {
  const original = JSON.stringify(part);
  const match = matchingNewPart(part);
  expect(summary(part).rows, original).toEqual([[names[part.type], olderPartSummary(part)]]);
  const insert = vi.fn();
  action({ record: part, studio: { insert } });
  expect(insert.mock.calls, original).toEqual(match ? [[match.type, { where: "after", ref: part.question_id }, null, match.props]] : []);
  expect(JSON.stringify(part)).toBe(original);
}

it("binds both catalogue controls and covers every catalogue name and older type-map entry", () => {
  expect(spec.bindings[summaryId]).toEqual({ kind: "readonly", source: "computed", describe: "older-summary" });
  expect(spec.bindings[actionId]).toEqual({ kind: "action", action: "older-add-matching" });
  expect(spec.pending).not.toContain(summaryId);
  expect(spec.pending).not.toContain(actionId);
  const table = CATALOGUE.find(entry => entry.id === "part-older")!.controls.find(control => control.id === summaryId)!;
  const { rows } = table.drawn as { rows: string[][] };
  expect(examples.map(part => names[part.type]).sort()).toEqual(rows.map(row => row[0]).sort());
  for (const [type, entry] of Object.entries(typeMap)) {
    if (entry === "part-older") expect(examples.some(part => part.type === type), type).toBe(true);
  }
});

it.each(examples)("matches the server for stored, absent and empty $type settings", part => {
  expectParity(part);
  expectParity({ type: part.type, question_id: part.question_id });
  expectParity({ ...part, props: {} });
  for (const example of [...otherExamples, ...copiedParts]) {
    if (example.type === part.type) expectParity(example);
  }
});

it("matches partial media, panels, role labels, and badge rows without seeding stored values", () => {
  for (const type of ["HeaderBar", "HeaderLogo"] as const) {
    expectParity({ type, question_id: "unpicked", props: { logoMediaId: " __pending__ ", logoUrl: "/logo" } });
  }
  for (const look of ["card", "wash", "ghost", "page", "primary", "accent", "saved-look"]) {
    expectParity({ type: "BackgroundPanel", question_id: "look",
      props: { background: look, gradient: look, imageMediaId: " __pending__ " } });
  }
  for (const role of [...FUNNEL_TOKEN_ROLES, "#12AB34", "saved-role"]) {
    expectParity({ type: "AutoAdvanceButton", question_id: "role", props: { label: "Next" },
      design_overrides: { buttonBackground: role, buttonText: role } });
  }
  expectParity({ type: "SecureFormBadge", question_id: "blank", props: { icon: "", text: "", items: [null] } });
  expectParity({ type: "SecureFormBadge", question_id: "items", props: { items: [false, "  ", { icon: "✓", label: " Safe " }] } });
  expectParity({ type: "BackButton", question_id: "empty", props: { text: "  ", other: {}, list: [], label: null } });
});

it("uses the server's text for paragraphs, breaks, entities, comments and old disclosure fields", () => {
  const copies = [
    '<h4>Fees&nbsp;&amp; limits</h4><div><a title="A > B">one</a><br/>two</div><p>three</p>',
    "<ul><li>Fran&ccedil;ois &amp;amp; Co.</li><li>&#x1F512; &#39;safe&#39; &lt;i&gt; &bogus;</li></ul>",
    "<p>Visible<!-- hidden > text --> copy</p><?skip?><script>text</script><br>more",
    "Literal 2 < 3 &gt; 1 <!-- unfinished comment",
  ];
  for (const html of copies) {
    expectParity({ type: "FooterBar", question_id: "footer", props: { legalHtml: html } });
    expectParity({ type: "DisclosureLink", question_id: "primary", props: { panelHtml: html, html: "Old copy" } });
    expectParity({ type: "DisclosureLink", question_id: "legacy", props: { panelHtml: null, html } });
  }
  expectParity({ type: "DisclosureLink", question_id: "blank", props: { panelHtml: "", html: "Older words" } });
});

function block(script: string, start: string, end: string) {
  const from = script.indexOf(start);
  const to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio script at " + start);
  return script.slice(from, to);
}

const storedBadge: Part = {
  type: "ReassuranceBadge", question_id: "stored_badge", props: { icon: "★", text: "  Rated by customers  ", old_option: { kept: 1 } },
};

function openStudio(older: Part) {
  const next: Part = { type: "TextBlock", question_id: "next", props: { role: "body", text: "Another part" } };
  const view: StudioSectionView = {
    public_id: "lgs_older", section_name: "Older content", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Stored section", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [{ type: "Stack", question_id: "group", children: [older, next] }] },
  };
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_missing_total: 0,
    required_mapped_total: 0, required_fields_total: 0 }, "", false, 0, false, [],
  { live: true, sectionPublicId: view.public_id, quoteId: null });
  const document = miniDocument(html + '<script type="application/json" id="lg-section-data">'
    + JSON.stringify(view).replace(/</g, "\\u003c") + "</script>");
  const script = SECTION_STUDIO_SCRIPT;
  // Use the shipped V2 bootstrap, tree lookup, node factory, relative insertion, history, collector and Save click.
  // The offscreen painters and HTTP reply are stand-ins, as in inspector-engine-ext-studio-api.
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_, init) => studioPatchReply(view.public_id!, init!));
  const paint = ["applyCanvasDecoration", "renderBreadcrumb", "populateInspector", "renderInspectorMapping",
    "renderScopeHeader", "updateCanvasToolbar", "renderSaveProblems", "renderZeroOffersWarning", "renderIssues",
    "renderMapsBanner", "renderMapsJobRiskBanner", "renderBoundChips", "updatePaletteBindItems",
    "renderBindBanner", "renderOverrideDecorations", "scheduleCanvasRender", "loadOffers"];
  const window = { addEventListener() {}, location: { search: "", href: "" } };
  const api = runInNewContext([
    "(function () {",
    block(script, "  var dataEl =", "  function segStyle("),
    block(script, "  function nodeRowId(", "  function setRowPhones("),
    block(script, "  function clearNodeRow(", "  function countRowMembersInList("),
    block(script, "  function cloneJson(", "  // --- FIX 4b:"),
    block(script, "  function bindForType(", "  function internalFieldsOf("),
    block(script, "  function slugify(", "  function moveNodeTo("),
    block(script, "  function afterModelChange(", "  // --- R4a E3-NEW-7"),
    block(script, "  function showRefusal(", "  function updatePendingUi("),
    block(script, "  function selectComponent(", "  // §6.2/§6.4 per-choice selection:"),
    block(script, "  function confirmSaveMigrationLoss(", "  // §8.2 save-time warning"),
    block(script, "  var saveBtn =", "  var archiveBtn ="),
    "  inspectorApi.studio.select(storedId); historyReset(); return inspectorApi;",
    "}());",
  ].join("\n"), { document, window, fetch, URLSearchParams, storedId: older.question_id,
    deleteSelectedWithUndo: vi.fn(), computeIssues: vi.fn(), reopenQuery: () => "",
    ...Object.fromEntries(paint.map(name => [name, vi.fn()])),
  }) as {
    collect(node: Part): { record: Part; changed: boolean };
    changes(): unknown[];
    studio: { selected(): Part; state(): { content: LeadgenSectionContent }; on(event: string, fn: () => void): void;
      undo(): boolean; redo(): boolean };
  };
  const panel = document.querySelector('[data-insp-entry="part-older"]')!;
  expect(panel.hidden).toBe(false);
  const table = panel.querySelector(`[data-insp-control="${summaryId}"]`)!;
  expect(table.hasAttribute("data-insp-readonly")).toBe(true);
  expect(table.querySelector("tbody")!.children.map(row => row.children.map(cell => cell.textContent)))
    .toEqual([[names[older.type], olderPartSummary(older)]]);
  const add = panel.querySelector(`[data-insp-control="${actionId}"] [data-insp-action="older-add-matching"]`)!;
  expect([add.textContent, add.disabled]).toEqual(["Add the matching new part", false]);
  const changed = vi.fn();
  api.studio.on("change", changed);
  return { view, document, fetch, api, add, changed, original: JSON.stringify(older) };
}

it("inserts exactly one matching part after a nested stored badge and preserves the old node's bytes", () => {
  const ui = openStudio(storedBadge);
  const old = ui.api.studio.selected();
  const components = ui.api.studio.state().content.components;
  const siblings = components[0]!.children!;
  const next = siblings[1];
  ui.add.click();
  expect(components).toHaveLength(1);
  expect(siblings).toHaveLength(3);
  expect(siblings[0]).toBe(old);
  expect(siblings[2]).toBe(next);
  const inserted = siblings[1]!;
  expect({ type: inserted.type, props: inserted.props }).toEqual(matchingNewPart(old));
  expect(inserted.question_id).toBeTruthy();
  expect(new Set(siblings.map(node => node.question_id)).size).toBe(3);
  expect(ui.changed).toHaveBeenCalledOnce();
  expect(JSON.stringify(old)).toBe(ui.original);
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("keeps an items-only secure badge and restores its exact matching sibling in one Undo and Redo", () => {
  const secure: Part = { type: "SecureFormBadge", question_id: "stored_secure",
    props: { items: [{ icon: "✓", text: "Encrypted" }] } };
  expect(validateSectionContent({ components: [secure] }).errors).toEqual([]);
  const ui = openStudio(secure);
  const { studio } = ui.api;
  const content = () => studio.state().content;
  const before = JSON.stringify(content());
  const match = matchingNewPart(secure);
  expect(match).toStrictEqual({ type: "TextBlock", props: { role: "secure_badge" } });
  const readSiblingOnChange = vi.fn(() => JSON.stringify(content().components[0]!.children![1]!.props));
  studio.on("change", readSiblingOnChange);
  function expectSiblings() {
    const siblings = content().components[0]!.children!;
    expect(siblings).toHaveLength(3);
    expect(JSON.stringify(siblings[0])).toBe(ui.original);
    const inserted = siblings[1]!;
    expect({ type: inserted.type, props: { ...inserted.props } }).toStrictEqual(match);
    expect(siblings[2]!.question_id).toBe("next");
  }
  ui.add.click();
  expectSiblings();
  expect(readSiblingOnChange).toHaveLastReturnedWith(JSON.stringify(match!.props));
  const after = JSON.stringify(content());
  expect(studio.undo()).toBe(true);
  expect(JSON.stringify(content())).toBe(before);
  expect(studio.undo()).toBe(false);
  expect(studio.redo()).toBe(true);
  expectSiblings();
  expect(JSON.stringify(content())).toBe(after);
  expect(studio.redo()).toBe(false);
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("shows the plain no-match message and leaves the section and pending changes alone", () => {
  const ui = openStudio({ type: "BackButton", question_id: "stored_back", props: { label: "Return", old_option: { kept: 1 } } });
  const before = JSON.stringify(ui.api.studio.state().content);
  ui.add.click();
  const refusal = ui.document.querySelector("[data-studio-drop-refusal]")!;
  expect([refusal.hidden, refusal.textContent]).toEqual([false, noMatch]);
  expect(JSON.stringify(ui.api.studio.state().content)).toBe(before);
  expect(ui.api.changes()).toEqual([]);
  expect(ui.changed).not.toHaveBeenCalled();
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("sends the original content bytes when the stored section is opened and saved without touching the badge", async () => {
  const ui = openStudio(storedBadge);
  const old = ui.api.studio.selected();
  expect(ui.api.collect(old)).toEqual({ changed: false, record: old });
  expect(ui.api.changes()).toEqual([]);
  const saved = vi.fn();
  ui.api.studio.on("saved", saved);
  const save = ui.document.getElementById("lg-section-save")!;
  save.click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(ui.fetch).toHaveBeenCalledTimes(1);
  const [url, request] = ui.fetch.mock.calls[0]!;
  expect([url, request?.method]).toEqual(["/api/admin/leadgen/sections/lgs_older", "PATCH"]);
  const body = JSON.parse(String(request?.body)) as { content_json: string };
  expect(body.content_json).toBe(JSON.stringify(ui.view.content));
  expect(ui.api.studio.selected()).toBe(old);
  expect(JSON.stringify(old)).toBe(ui.original);
  expect(ui.api.changes()).toEqual([]);
  expect(ui.changed).not.toHaveBeenCalled();
});

it("offers a new in-page bar beside an older progress bar without replacing it", () => {
  const part = { type: "ProgressBar", question_id: "old", props: { mode: "percent", percent: 25 } } as Part;
  const insert = vi.fn();
  action({ record: part, studio: { insert } });
  expect(insert).toHaveBeenCalledWith("InPageProgress", { where: "after", ref: "old" }, null, expect.objectContaining({ look: "bar" }));
  expect(matchingNewPart(part)?.type).toBe("InPageProgress");
});

it.each([
  ["StepIndicator", {steps:5, current:2}, "InPageProgress", {look:"dots", current:2}],
  ["HeaderLogo", {logoMediaId:"brand.png", siteName:"Acme"}, "ImageBlock", {source:"media", logoMediaId:"brand.png", alt:"Acme"}],
  ["HeaderLogo", {}, "ImageBlock", {source:"auto_logo"}],
] as const)("adds a matching sibling for %s in one click", (type,props,replacement,values) => {
  const part = { type, question_id:"old", props } as Part;
  const insert = vi.fn();
  action({record:part,studio:{insert}});
  expect(insert).toHaveBeenCalledExactlyOnceWith(replacement, {where:"after",ref:"old"}, null, expect.objectContaining(values));
  expectParity(part);
});
