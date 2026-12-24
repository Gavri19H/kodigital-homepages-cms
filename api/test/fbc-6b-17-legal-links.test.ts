import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import publicRoutes from "../src/public/leadgen/runtime-routes";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call } from "./helpers/x06-a2-sqlite";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { addSite, createDb, hasSqlite, makeEnv, type SqliteDb } from "./helpers/x06-ai-kit";

const html = "Read Terms & Conditions, meet our partners, see details or visit Help. Terms & Conditions again. <em>Kept</em>";
const terms = { label: "Terms & Conditions", to: "site_page", page: "terms" };
const popup = { label: "partners", to: "popup", popup: mintPublicId("section") };
const disclosure = { label: "details", to: "text_popup", text: "Partners include <b>North</b> & South." };
const web = { label: "Help", to: "site_page", url: "http://help.example/guide?q=a&lang=en#terms" };
const links = [web, disclosure, terms, popup];
const legal = { links, link_colour: "brand_secondary" };

function note(settings?: unknown, text = html) {
  return { type: "LegalNote" as const, question_id: "legal_copy",
    props: { html: text, ...(settings === undefined ? {} : { dyn: { legal: settings } }) } };
}
const render = (part: ReturnType<typeof note>) => renderSectionComponents([part], getFunnelDesign());
const validate = (part: ReturnType<typeof note>) => validateSectionContent({ components: [part] });

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it("opts in only a LegalNote that stores the group, including when it first appears on a later screen", () => {
  expect(dynOptionGroups().find(group => group.key === "legal")).toMatchObject({
    // R6-P06 (r6-p06/index.ts) extends the group to a Text part with the Legal role (its pop-up text); readLegal still
    // refuses any other TextBlock (asserted below).
    lane: "legal", forTypes: ["LegalNote", "TextBlock"], packs: ["legal"],
  });
  const plain = toPublicComponent(note());
  const styled = toPublicComponent(note(legal));
  const config = (...parts: PublicSectionComponent[]) => ({
    sections: parts.map(part => ({ components: [part] })),
  }) as LeadgenPublicConfig;
  expect(usesDynamic(config(plain))).toBe(false);
  expect(packsFor(config(plain))).toEqual({ first: [], later: [] });
  expect(usesDynamic(config(styled))).toBe(true);
  expect(packsFor(config(styled)).first).toContain("legal");
  expect(packsFor(config(plain, styled)).first).not.toContain("legal");
  expect(packsFor(config(plain, styled)).later).toContain("legal");
  const body = { ...note(legal), type: "TextBlock" as const, props: { text: html, dyn: { legal } } };
  expect(validateSectionContent({ components: [body] }).ok).toBe(false);
  expect(toPublicComponent(body).dyn).toBeUndefined();
});

it("keeps the legacy LegalNote markup, validation result and public JSON byte-identical", () => {
  const part = note();
  function output() {
    return [render(part), JSON.stringify(validate(part)), JSON.stringify(toPublicComponent(part))];
  }
  expect(validate(part).ok).toBe(true);
  const registered = output();
  expect(registered[0]).toContain("&lt;em&gt;Kept&lt;/em&gt;");
  expect(toPublicComponent(part).dyn).toBeUndefined();
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  expect(output()).toEqual(registered);
});

it("projects the four destinations and all 14 theme roles without adding defaults", () => {
  const part = note({ links });
  expect(validate(part).errors).toEqual([]);
  expect(toPublicComponent(part).dyn?.legal).toEqual({ links });
  expect(render(part)).not.toContain("data-legal-link-colour");
  for (const link_colour of FUNNEL_TOKEN_ROLES) {
    const styled = note({ link_colour });
    expect(validate(styled).errors).toEqual([]);
    expect(toPublicComponent(styled).dyn?.legal).toEqual({ link_colour });
    expect(render(styled)).toContain(`data-legal-link-colour="${link_colour}"`);
  }
});

it("accepts all footer page types and the inclusive row and character limits", () => {
  const label = "📃".repeat(80);
  const url = "https://help.example/".padEnd(500, "x");
  const limits = [
    ...["terms", "privacy-policy", "contact", "legal", "do-not-sell"].map(page => ({ ...terms, label: page, page })),
    { ...web, label, url }, { ...disclosure, text: "📄".repeat(2000) }, popup,
    { ...web, label: "Help" }, { ...terms, label: "Terms" },
  ];
  const part = note({ links: limits }, limits.map(row => row.label).join(" "));
  expect(validate(part).errors).toEqual([]);
  expect(toPublicComponent(part).dyn?.legal).toEqual({ links: limits });
});

it.each([
  ["unknown option", { links, extra: true }, "extra"],
  ["free colour", { link_colour: "#123456" }, "link_colour"],
  ["non-table links", { links: {} }, "links"],
  ["empty table", { links: [] }, "links"],
  ["eleven rows", { links: Array(11).fill(terms) }, "links"],
  ["non-object row", { links: [null] }, "links[0]"],
  ["unknown row field", { links: [{ ...terms, target: "_blank" }] }, "links[0]"],
  ["absent words", { links: [{ ...terms, label: "Missing" }] }, "links[0].label"],
  ["blank words", { links: [{ ...terms, label: " " }] }, "links[0].label"],
  ["overlong words", { links: [{ ...terms, label: "a".repeat(81) }] }, "links[0].label"],
  ["missing destination", { links: [{ label: web.label, to: "site_page" }] }, "links[0]"],
  ["page and screen", { links: [{ ...terms, popup: popup.popup }] }, "links[0]"],
  ["URL and page", { links: [{ ...web, page: terms.page }] }, "links[0]"],
  ["URL and screen", { links: [{ ...popup, url: web.url }] }, "links[0]"],
  ["URL and text", { links: [{ ...disclosure, url: web.url }] }, "links[0]"],
  ["page on a text pop-up", { links: [{ ...terms, to: "text_popup" }] }, "links[0]"],
  ["unknown destination kind", { links: [{ ...terms, to: "other" }] }, "links[0]"],
  ["non-legal page type", { links: [{ ...terms, page: "about" }] }, "links[0].page"],
  ["pop-up path", { links: [{ ...popup, popup: "/not-a-section" }] }, "links[0].popup"],
  ["overlong pop-up id", { links: [{ ...popup, popup: "a".repeat(65) }] }, "links[0].popup"],
  ["blank panel", { links: [{ ...disclosure, text: " " }] }, "links[0].text"],
  ["overlong panel", { links: [{ ...disclosure, text: "x".repeat(2001) }] }, "links[0].text"],
] as const)("rejects %s on save and omits the invalid group from the public config", (_name, settings, path) => {
  const part = note(settings, html + "a".repeat(81));
  const result = validate(part);
  expect(result.ok).toBe(false);
  expect(result.errors.some(issue => issue.path.includes("props.dyn.legal." + path))).toBe(true);
  expect(toPublicComponent(part).dyn).toBeUndefined();
});

const invalidUrls = ["javascript:alert(1)", "data:text/plain,bad", "//elsewhere.example", "/terms",
  "#terms", "mailto:help@example.test", "https://", "https://help.example/\npage", web.url.padEnd(501, "x")];
it.each(invalidUrls)("rejects the web address %s", url => {
  const part = note({ links: [{ ...web, url }] });
  expect(validate(part).errors.map(error => error.path)).toContainEqual(expect.stringContaining("links[0].url"));
  expect(toPublicComponent(part).dyn).toBeUndefined();
});

// Boot the actual pack registry on the renderer's markup. Mini-DOM lacks HTMLAnchorElement.href
// reflection and the dataset getter, both of which are supplied by the browser.
async function visitor(part: ReturnType<typeof note>, projected = toPublicComponent(part)) {
  const plain = { ...note(), question_id: "plain_copy" };
  const name = { type: "FreeTextQuestion" as const, question_id: "name", question_key: "given_name",
    internal_field: "first_name", answer_type: "string" as const };
  const parts = projected.dyn?.vars ? [name, part, plain] : [part, plain];
  const doc = miniDocument(`<html><head></head><body><section>${renderSectionComponents(parts, getFunnelDesign())}</section></body></html>`);
  const root = doc.querySelector('[data-question-id="legal_copy"]')!;
  const section = doc.querySelector("section")!;
  for (const host of section.querySelectorAll("[data-question-id]")) Object.assign(host, { dataset: {} });
  const create = doc.createElement;
  const assignedHrefs: string[] = [];
  doc.createElement = tag => {
    const element = create(tag);
    if (tag === "a") Object.defineProperty(element, "href", {
      set(value: string) { assignedHrefs.push(value); element.setAttribute("href", value); },
    });
    return element;
  };
  const win = new EventTarget() as EventTarget & {
    __LG_DYN__: { actions: Record<string, (arg: unknown) => void>; c(name: string, ...args: unknown[]): void };
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("Node", class extends MiniNode { static TEXT_NODE = 3; });
  vi.stubGlobal("Element", MiniNode);
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  if (projected.dyn?.vars) await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/legal/client/pack");
  const openPopup = vi.fn();
  win.__LG_DYN__.actions[ACTION_OPEN_POPUP] = openPopup;
  const answers = { first_name: "Robin" };
  const screen = { components: parts.map(node => node === part ? projected : toPublicComponent(node)) };
  const boot = () => win.__LG_DYN__.c("boot", { config: { sections: [screen] }, sectionEl: () => section,
    current: () => 0, answers: () => answers });
  boot();
  return { doc, root, boot, assignedHrefs, openPopup, answers, runtime: win.__LG_DYN__, screen, section };
}

it("links the first matching words in reading order and keeps the disclosure and its state on repeat hydration", async () => {
  const { doc, root, boot, assignedHrefs, openPopup } = await visitor(note(legal));
  const anchors = root.querySelectorAll("a");
  expect(anchors.map(a => [a.textContent, a.getAttribute("href"), a.getAttribute("target")])).toEqual([
    [terms.label, "/lg/dyn/legal/page?type=terms", null], [web.label, web.url, null],
  ]);
  expect(assignedHrefs).toContain(web.url);
  const button = root.querySelector("button")!;
  expect(button.textContent).toBe(popup.label);
  expect(button.getAttribute("type")).toBe("button");
  const details = root.querySelector("details.lg-disclosure-wrap")!;
  expect(details.children.map(el => el.tagName)).toEqual(["SUMMARY", "DIV"]);
  expect(details.querySelector("summary.lg-disclosure")?.textContent).toBe(disclosure.label);
  expect(details.querySelector("div.lg-disclosure-panel")?.textContent).toBe(disclosure.text);
  // FULL-FF P06: the note's rich copy is drawn as the safe html the editor allows (here <em>), never as literal tags.
  expect(root.querySelector("em")?.textContent).toBe("Kept");
  expect(root.querySelector("b")).toBeNull();
  expect(root.textContent).toBe(html.replace(disclosure.label, disclosure.label + disclosure.text).replace(/<\/?em>/g, ""));
  expect(doc.querySelector('[data-question-id="plain_copy"]')?.innerHTML).toBe(miniDocument(render(note())).querySelector(".lg-legal")?.innerHTML);
  expect(doc.head?.textContent).toContain('[data-legal-link-colour="brand_secondary"]{--lg-legal-link-colour:var(--lg-dyn-role-brand_secondary,');
  expect(doc.head?.textContent).toMatch(/text-decoration:\s*underline/);
  expect(root.querySelectorAll(".lg-legal-link").map(link => link.textContent))
    .toEqual([terms.label, popup.label, disclosure.label, web.label]);
  details.setAttribute("open", "");
  boot();
  expect(root.querySelector("details[open]")).toBe(details);
  expect(root.querySelectorAll("a")).toHaveLength(2);
  expect(root.querySelectorAll(".lg-legal-link")).toHaveLength(4);
  button.click();
  expect(openPopup.mock.calls).toEqual([[{ section: popup.popup, via: "link" }]]);
});

// FULL-FF P06: LegalNote html saved as rich text (the older editor's bold / italic / links / paragraphs).
const rich = '<p>Read about our <strong>partners</strong> and our sponsors.</p><script src="x.js"></script>' +
  '<p>See <a href="javascript:alert(1)" onclick="x()">Help</a> or <a href="/terms">our terms</a>.</p><img src=x onerror=alert(1)>';
const richLinks = { links: [
  { label: "partners", to: "text_popup", text: "Partner notice." },
  { label: "sponsors", to: "text_popup", text: "Sponsor notice." },
  { label: "terms", to: "site_page", page: "terms" },
] };
function noteHtml(markup: string) {
  return miniDocument(`<html><body>${markup}</body></html>`).querySelector(".lg-legal")!;
}

it("draws a linked note's rich copy as safe html for visitors and keeps legacy and lanes-off notes escaped", () => {
  const markup = render(note(richLinks, rich));
  expect(markup).toContain("<p>Read about our <strong>partners</strong> and our sponsors.</p>");
  expect(markup).toContain('<a href="/terms">our terms</a>');
  expect(markup).not.toMatch(/<script|onerror|onclick|javascript:|<img/i);
  expect(markup).not.toContain("&lt;p&gt;");
  expect(noteHtml(markup).querySelectorAll("p")).toHaveLength(2);
  // No legal group (classic) or the lanes off: today's escaped text, byte for byte.
  expect(render(note(undefined, rich))).toContain("&lt;p&gt;Read about our &lt;strong&gt;");
  const on = render(note(richLinks, rich));
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  expect(render(note(richLinks, rich))).toBe(render(note(undefined, rich)));
  expect(on).not.toBe(render(note(undefined, rich)));
});

it("draws the script-free preview of a rich note with its disclosures inside the text, outside its own links", () => {
  const part = note({ links: [...richLinks.links, { label: "our terms", to: "text_popup", text: "Never inside a link." }] }, rich);
  const markup = withPlainMediaUrls(() => render(part));
  // A browser closes an open <p> at <details>: the paragraph holding a disclosure is a block with p margins instead.
  expect(markup).toContain('<div data-lg-legal-p style="margin:1em 0">Read about our <strong><details');
  expect(markup).toContain("<p>See <a>Help</a> or");
  const root = noteHtml(markup);
  const previews = root.querySelectorAll("[data-lg-legal-preview]");
  expect(previews.map(details => details.querySelector("summary")?.textContent)).toEqual(["partners", "sponsors"]);
  expect(root.querySelector("strong details summary")?.textContent).toBe("partners");
  expect(previews[1]!.querySelector(".lg-disclosure-panel")?.textContent).toBe("Sponsor notice.");
  // An unsafe address is dropped from the copy's own link (its words stay); the safe one keeps its href.
  expect(root.querySelectorAll("a").map(a => [a.textContent, a.getAttribute("href")])).toEqual([["Help", null], ["our terms", "/terms"]]);
  expect(markup).not.toMatch(/<script|onerror|javascript:/i);
});

it("links the words of a rich note in place for visitors and replaces the preview disclosures on repeat", async () => {
  const { root, boot } = await visitor(note(richLinks, rich));
  expect(root.querySelectorAll("p")).toHaveLength(2);
  expect(root.querySelector("strong details.lg-disclosure-wrap summary")?.textContent).toBe("partners");
  expect(root.querySelectorAll("details").map(d => d.querySelector(".lg-disclosure-panel")?.textContent))
    .toEqual(["Partner notice.", "Sponsor notice."]);
  // "terms" sits inside the copy's own link, so it is not linked again (links never nest).
  expect(root.querySelectorAll("a").map(a => [a.textContent, a.getAttribute("href")])).toEqual([["Help", null], ["our terms", "/terms"]]);
  expect(root.textContent).toBe("Read about our partnersPartner notice. and our sponsorsSponsor notice..See Help or our terms.");
  expect(root.textContent).not.toContain("<");
  boot();
  expect(root.querySelectorAll("details")).toHaveLength(2);
  expect(root.querySelectorAll("[data-lg-legal-row]")).toHaveLength(2);
});

it("keeps live answer spans inside and beside linked words when the variable pack refills the note", async () => {
  const label = "{{v:name}}'s terms";
  const base = note({ links: [{ ...terms, label }] }, `Hello {{v:name}}. Read ${label}.`);
  const part = { ...base, props: { ...base.props, dyn: { ...base.props.dyn!, vars: { spans: { name: { var: "answer:given_name" } } } } } };
  const { root, answers, runtime, screen, section } = await visitor(part);
  function expectTerms(name: string) {
    expect(root.textContent).toBe(`Hello ${name}. Read ${name}'s terms.`);
    expect(root.querySelector("a")?.textContent).toBe(`${name}'s terms`);
    expect(root.querySelectorAll("[data-lg-var]")).toHaveLength(2);
    expect(root.querySelector("a [data-lg-var]")?.textContent).toBe(name);
  }
  await Promise.resolve();
  expectTerms("Robin");
  for (const name of ["", "Jo"]) {
    answers.first_name = name;
    runtime.c("answer", "given_name", name);
    await Promise.resolve();
    expectTerms(name);
  }
  runtime.c("screenEnter", 0, screen, section);
  await Promise.resolve();
  expectTerms("Jo");
});

it("rechecks web addresses in the pack before assigning href and leaves rejected words readable", async () => {
  const labels = invalidUrls.map((_, i) => `Help(${i})`);
  const part = note({ links: labels.map(label => ({ ...web, label })) }, labels.join(" · "));
  const projected = toPublicComponent(part);
  projected.dyn = { legal: { links: labels.map((label, i) => ({ ...web, label, url: invalidUrls[i] })) } };
  const { root, assignedHrefs } = await visitor(part, projected);
  expect(root.querySelectorAll("a")).toHaveLength(0);
  expect(assignedHrefs).toEqual([]);
  expect(root.textContent).toBe(part.props.html);
});

describe.skipIf(!hasSqlite)("legal links on the CMS routes", () => {
  let db: SqliteDb;
  beforeEach(() => { db = createDb(); });
  afterEach(() => { db.close(); });

  const addPopup = () => db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, 'Partners', 'quote_funnel', 'finance', 'Partners', '{"components":[]}', 'popup')`).run(popup.popup);

  it("preserves all four links and the role on the stored LegalNote through an admin section PATCH", async () => {
    addPopup();
    const sections = "/api/admin/leadgen/sections";
    const created = await call(db, "POST", sections, {
      section_name: "Legal line", activity: "quote_funnel", vertical: "finance", headline_text: "Agreement",
      content_json: { components: [note()] },
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const patch = { content_json: JSON.stringify({ components: [note(legal)] }) };
    const path = sections + "/" + created.json.id;
    const saved = await call(db, "PATCH", path, patch);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(created.json.id) as { content_json: string };
    expect(JSON.parse(row.content_json).components).toEqual([note(legal)]);
    const changes = db.prepare("SELECT total_changes() AS n");
    const before = changes.get();
    expect((await call(db, "PATCH", path, patch)).status).toBe(200);
    expect(changes.get()).toEqual(before);
  });

  it("keeps a link to a pop-up deleted since on another edit, and refuses a new link to a deleted pop-up", async () => {
    addPopup();
    const sections = "/api/admin/leadgen/sections";
    const created = await call(db, "POST", sections, {
      section_name: "Legal line", activity: "quote_funnel", vertical: "finance", headline_text: "Agreement",
      content_json: { components: [note(legal)] },
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(popup.popup);
    const change = (part: ReturnType<typeof note>) => call(db, "PATCH", sections + "/" + created.json.id, { content_json: { components: [part] } });
    const stored = () => (db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(created.json.id) as { content_json: string }).content_json;
    // The same words for an archived pop-up and a deleted one, as at an answer and at the end of a part (dyn-look-b6-destinations).
    const says = "A link opens a pop-up that is archived or no longer exists. Choose another one.", at = "components[0].props.dyn.legal.links[3].popup";

    const edited = note(legal, html + " New words.");
    const saved = await change(edited);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json.problems).toContainEqual({ path: at, scope: "component", severity: "warning", message: says });
    expect(JSON.parse(stored()).components).toEqual([edited]);

    const before = stored();
    const refused = await change(note({ ...legal, links: [web, disclosure, terms, { ...popup, popup: mintPublicId("section") }] }));
    expect([refused.status, refused.json.fields]).toEqual([400, { ["content." + at]: says }]);
    expect(stored()).toBe(before);
  });

  it("redirects the same link to each serving site's sole published page and returns 404 for missing or ambiguous picks", async () => {
    const env = makeEnv(db);
    for (const id of ["north", "south"]) {
      addSite(db, id, id, "finance");
      db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(id, id + ".example");
    }
    const page = db.prepare("INSERT INTO pages (site_id, slug, title, content_json, page_type, status) VALUES (?, ?, 'Legal', '{}', ?, ?)");
    page.run("north", "our-agreement", "terms", "published");
    page.run("north", "draft-agreement", "terms", "draft");
    page.run("south", "conditions-of-use", "terms", "published");
    page.run("north", "about-us", "about", "published");
    const get = (site: string, type: string) => publicRoutes.request(`https://${site}.example/lg/dyn/legal/page?type=${type}`, {}, env);
    for (const [site, slug] of [["north", "our-agreement"], ["south", "conditions-of-use"]] as const) {
      const response = await get(site, "terms");
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe("/" + slug);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
    page.run("north", "other-agreement", "terms", "published");
    for (const [site, type] of [["north", "terms"], ["south", "privacy-policy"], ["north", "about"], ["north", ""], ["unknown", "terms"]] as const) {
      const response = await get(site, type);
      expect(response.status).toBe(404);
      expect(response.headers.get("Location")).toBeNull();
    }
    expect((await get("south", "terms")).headers.get("Location")).toBe("/conditions-of-use");
  });
});
