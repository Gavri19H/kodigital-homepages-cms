import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { matchingNewPart, olderPartSummary, typeMap } from "../src/admin/leadgen/inspector/spec/parts-layout";
import {
  rewriteRetiredNodeToPrimitive, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const examples: { node: LeadgenComponentNode; summary: string }[] = [
  {
    node: { type: "HeaderBar", question_id: "header", props: {
      logoMediaId: "brand.svg", logoAlt: "Our brand", back: true, backLabel: "Go back",
      secure: false, secureText: "Secure", cta: { label: "Call us", tel: "+1 555 0100" },
    } },
    summary: "Logo “brand.svg”, Logo description “Our brand”, Back on, Back label “Go back”, " +
      "Secure badge off, Secure badge text “Secure”, Button “Call us”, Phone number “+1 555 0100”",
  },
  {
    node: { type: "FooterBar", question_id: "footer", props: {
      legalHtml: "<p>Terms &amp; conditions</p>", trustMessages: ["Licensed", "Insured"],
      links: [{ label: "Privacy", href: "/privacy" }, { label: "Contact", href: "#contact" }],
    } },
    summary: "Legal text “Terms & conditions”, Trust line “Licensed”, Trust line “Insured”, " +
      "Link “Privacy”, Link address “/privacy”, Link “Contact”, Link address “#contact”",
  },
  {
    node: { type: "StepIndicator", question_id: "counter", props: { steps: 5, current: 2 } },
    summary: "Step 2 of 5",
  },
  {
    node: { type: "ProgressBar", question_id: "progress", props: { mode: "step", step: 1, totalSteps: 4, label: "Your progress" } },
    summary: "Show progress as “Steps”, Step 1 of 4, Label “Your progress”",
  },
  {
    node: { type: "HeaderLogo", question_id: "logo", props: { logoMediaId: "brand.png", siteName: "Acme", accent: "Quotes" } },
    summary: "Logo picture “brand.png”, Site name “Acme”, Accent text “Quotes”",
  },
  {
    node: { type: "BackButton", question_id: "back", props: { label: "Previous question" } },
    summary: "Label “Previous question”",
  },
  {
    node: { type: "DisclosureLink", question_id: "disclosure", props: { label: "Disclosure", panelHtml: "<p>Offers may vary.</p>" } },
    summary: "Link label “Disclosure”, Pop-up text “Offers may vary.”",
  },
  {
    node: { type: "BackgroundPanel", question_id: "panel", props: { background: "wash", gradient: "accent", imageMediaId: "sky.jpg" },
      children: [{ type: "TextBlock", question_id: "caption", props: { role: "body", text: "Your options" } }] },
    summary: "Background “Soft fill”, Gradient “Accent”, Picture “sky.jpg”",
  },
  {
    node: { type: "AutoAdvanceButton", question_id: "next", props: { label: "Next question" },
      design_overrides: { buttonBackground: "brand_primary", buttonText: "#FFFFFF" } },
    summary: "Label “Next question”, Button colour “Brand primary”, Text colour “#FFFFFF”",
  },
  {
    node: { type: "SuccessState", question_id: "success", props: { heading: "All set", message: "We will call shortly.", icon: "✓" } },
    summary: "Heading “All set”, Message “We will call shortly.”, Icon “✓”",
  },
  {
    node: { type: "ReassuranceBadge", question_id: "reassurance", props: { icon: "★", text: "Rated by customers" } },
    summary: "Icon “★”, Text “Rated by customers”",
  },
  {
    node: { type: "SecureFormBadge", question_id: "secure", props: {
      text: "Secure form", icon: "🔒", items: ["Encrypted", { icon: "✓", text: "Verified" }],
    } },
    summary: "Icon “🔒”, Text “Secure form”, 2 items (Encrypted, ✓ Verified)",
  },
  {
    node: { type: "ValidationError", question_id: "error", props: { text: "Please enter your postcode." } },
    summary: "Text “Please enter your postcode.”",
  },
];

const olderTypes = new Set(examples.map(({ node }) => node.type));
function olderNodesFromCopy(): LeadgenComponentNode[] {
  const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  if (!existsSync(copy)) return [];
  const rows: { content_json: string }[] = JSON.parse(readFileSync(copy, "utf8"));
  const found: LeadgenComponentNode[] = [];
  function visit(nodes: LeadgenComponentNode[]) {
    for (const node of nodes) {
      if (olderTypes.has(node.type)) found.push(node);
      if (node.children) visit(node.children);
    }
  }
  for (const row of rows) visit((JSON.parse(row.content_json) as LeadgenSectionContent).components);
  return found;
}

const nodes = [...olderNodesFromCopy(), ...examples.map(({ node }) => node)];

it.each(examples)("describes the stored $node.type in plain words", ({ node, summary }) => {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(olderPartSummary(node)).toBe(summary);
  expect(olderPartSummary({ type: node.type, question_id: node.question_id })).toBe("Nothing stored");
  expect(olderPartSummary({ ...node, props: {} })).toBe("Nothing stored");
});

it("explicitly routes the thirteen older types and leaves both trust types to their own tile", () => {
  const explicitlyOlder = Object.keys(typeMap).filter(type => typeMap[type] === "part-older");
  expect(explicitlyOlder.sort()).toEqual([...olderTypes].sort());
  expect(typeMap).not.toHaveProperty("TrustBar");
  expect(typeMap).not.toHaveProperty("LogoStrip");
  expect(CATALOGUE.find(entry => entry.id === "part-older")?.readOnly).toBe(true);
});

it("opens every older type in the real inspector and collects the original bytes without a touch", () => {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-older"] }));
  const inspector: {
    select(node: LeadgenComponentNode): void;
    collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
    changes(): unknown[];
  } = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } });
  const panel = document.querySelector('[data-insp-entry="part-older"]')!;
  for (const node of nodes) {
    const before = JSON.stringify(node);
    expect(entryForNode(node)).toBe("part-older");
    inspector.select(node);
    expect(panel.hidden).toBe(false);
    const summary = olderPartSummary(node);
    expect(summary).not.toBe("");
    expect(summary).not.toMatch(/\[object Object\]|"\w+":|\b(?:logoMediaId|logoAlt|backLabel|secureText|legalHtml|trustMessages|totalSteps|panelHtml|imageMediaId|buttonBackground|buttonText)\b/);
    const saved = inspector.collect(node);
    expect(saved.changed).toBe(false);
    expect(inspector.changes()).toEqual([]);
    expect(JSON.stringify(saved.record)).toBe(before);
    expect(JSON.stringify(node)).toBe(before);
  }
});

it("returns just the real rewrite's type and props for the two badges and no match for the other eleven", () => {
  for (const node of nodes) {
    const before = JSON.stringify(node);
    const match = matchingNewPart(node);
    if (node.type === "ReassuranceBadge" || node.type === "SecureFormBadge") {
      const rewritten = rewriteRetiredNodeToPrimitive(node);
      expect(rewritten.type).toBe("TextBlock");
      expect(match).toStrictEqual({ type: rewritten.type, props: rewritten.props });
      expect(match?.props).not.toBe(node.props);
    } else {
      expect(match).toBeNull();
    }
    expect(JSON.stringify(node)).toBe(before);
  }
});

it("keeps both original logos when asking what new part the CMS would add", () => {
  const strip: LeadgenComponentNode = { type: "LogoStrip", question_id: "logos", props: {
    logos: [{ mediaId: "a.svg", alt: "First partner" }, { mediaId: "b.svg", alt: "Second partner" }],
  } };
  expect(validateSectionContent({ components: [strip] }).errors).toEqual([]);
  const before = JSON.stringify(strip);
  expect(matchingNewPart(strip)).toStrictEqual({ type: "ImageBlock", props: { source: "auto_logo" } });
  expect(JSON.stringify(strip)).toBe(before);
  expect(matchingNewPart({ type: "TrustBar", question_id: "trust" })).toBeNull();
});

it("describes partial settings, zero progress and the old disclosure copy without filling defaults", () => {
  expect(olderPartSummary({ type: "HeaderBar", question_id: "h", props: { back: false } })).toBe("Back off");
  expect(olderPartSummary({ type: "StepIndicator", question_id: "s", props: { steps: 6 } })).toBe("Total steps 6");
  expect(olderPartSummary({ type: "ProgressBar", question_id: "p", props: { mode: "percent", percent: 0 } }))
    .toBe("Show progress as “Percent”, 0% complete");
  expect(olderPartSummary({ type: "DisclosureLink", question_id: "d", props: { html: "See <b>terms</b>." } }))
    .toBe("Pop-up text “See terms.”");
  expect(olderPartSummary({ type: "BackButton", question_id: "b", props: { old_editor_option: { value: 1 } } }))
    .toBe("Other stored settings");
});

it("shows the words and paragraph breaks in rich copy without exposing the markup", () => {
  const footer: LeadgenComponentNode = { type: "FooterBar", question_id: "legal", props: {
    legalHtml: '<p><a href="/terms" title="A > B">Terms</a> &amp; privacy.</p><p>Read<br>more.</p>',
  } };
  expect(validateSectionContent({ components: [footer] }).errors).toEqual([]);
  expect(olderPartSummary(footer)).toBe("Legal text “Terms & privacy. Read more.”");
  expect(olderPartSummary({ ...footer, props: { links: [], trustMessages: [] } })).toBe("Nothing stored");
});

it("counts every stored badge item even when an old row has no display text", () => {
  const badge: LeadgenComponentNode = { type: "SecureFormBadge", question_id: "secure", props: {
    items: [{ label: "Licensed" }, { old_format: { enabled: true } }],
  } };
  expect(validateSectionContent({ components: [badge] }).errors).toEqual([]);
  expect(olderPartSummary(badge)).toBe("2 items (Licensed)");
  expect(olderPartSummary({ ...badge, props: { items: [] } })).toBe("0 items");
});
