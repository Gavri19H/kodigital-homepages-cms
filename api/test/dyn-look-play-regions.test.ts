import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { module as play } from "../src/admin/leadgen/studio/play";
import admin from "../src/admin/router";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

it("Play keeps the visitor's frame regions in order with one Back inside the footer", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  const bindings = env(db);
  async function fetch(url: string, init: RequestInit) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(url, init, bindings, ctx);
    await Promise.all(promises);
    return response;
  }
  type Entity = { id: number; public_id: string };
  type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[] };
  async function save<T = Entity>(path: string, body: object, method = "POST") {
    const response = await fetch("/api/admin/leadgen" + path, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const result = await response.json();
    expect(response.ok, path + " " + JSON.stringify(result)).toBe(true);
    return result as T;
  }
  const quote = await save<Quote>("/quotes", { quote_name: "Play regions", activity: "quote_funnel", verticals: ["finance"] });
  const funnel = quote.funnels[0]!;
  await markNewerEngine(db, funnel.public_id);
  const content = { components: [{ type: "ContinueButton", question_id: "next", props: { label: "Continue" } }] };
  const screen = await save("/sections", { section_name: "Example", activity: "quote_funnel", vertical: "finance",
    headline_text: "Example", content_json: content });
  await save("/variants/" + funnel.variants[0]!.public_id, { sections: [{ section_id: screen.id }] }, "PUT");
  await save("/funnels/" + funnel.public_id + "/frame", { frame_config_json: {
    version: 1, template: "centered", header: { enabled: true }, progress: { style: "bar", position: "under_header" },
    brand_logos: { enabled: true, layout: "row", slot: "above_section", items: [{ url: "/media/logo.png", alt: "Logo" }] },
    images: [{ id: "photo", slot: "below_section", url: "/media/photo.png", alt: "Photo" }],
    footer: { enabled: true, show_on: "all" }, back: { style: "arrow_only", position: "footer" },
  } }, "PUT");

  const document = miniDocument(`<div data-play>${play.html({ sectionPublicId: screen.public_id, quoteId: quote.id, live: true })}</div>
    <div data-studio-module="preview"><select data-preview-in><option value="${funnel.public_id}">Example</option></select>
    <button data-preview-device="mobile" aria-pressed="true"></button></div><div class="studio-cell-canvas"></div>`);
  const studio = { on() {}, state: () => screen, draftSection: () => ({ content, headline_text: "Example" }) };
  let played!: ReturnType<typeof miniDocument>;
  class DOMParser {
    parseFromString(html: string) {
      const doc = miniDocument(html);
      // Capture the assembled document when Play serializes it for the sandbox.
      Object.defineProperty(doc.documentElement, "outerHTML", { get() { played = doc; return doc.root.innerHTML; } });
      return doc;
    }
  }
  runInNewContext(play.script, { document, DOMParser, AbortController, window: {
    fetch, addEventListener() {}, __LG_INSPECTOR__: {
      on() {}, module(_key: string, impl: { mount(root: MiniNode, api: typeof studio): void }) {
        impl.mount(document.querySelector("[data-play]")!, studio);
      },
    },
  } });
  document.querySelector("[data-play-screen]")!.click();
  await vi.waitFor(() => expect(played, document.querySelector("[data-play-status]")!.textContent).toBeDefined());
  const shell = played.getElementById("lg-funnel-root")!;
  expect(shell.children.filter(child => child.classList.contains("lg-frame-region"))
    .map(child => child.getAttribute("data-frame-region")))
    .toEqual(["logo", "progress", "brand_logos", "section_slot", "image", "footer"]);
  expect(shell.querySelectorAll(".lg-frame-slot [data-lg-section]")).toHaveLength(1);
  expect(played.querySelectorAll("[data-lg-back]")).toHaveLength(1);
  expect(shell.querySelector(".lg-frame-footer [data-lg-back]")).not.toBeNull();
});
