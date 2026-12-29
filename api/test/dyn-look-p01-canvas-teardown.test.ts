import { studioEvents } from "./helpers/mini-dom";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { beforeAll, expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { canvasRoute } from "../src/public/leadgen/dynamic/r6-p12/canvas";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

let script: string;
const segments = [{ label: "Start", screens: ["section"] }];
beforeAll(async () => {
  ensureDynamicRegistered();
  const app = new Hono<{ Bindings: Env }>().get("/canvas.js", canvasRoute.handler);
  const packs = await app.request("/canvas.js");
  script = await packs.text() + "\n" + inspectorClientScript();
});

async function mount(mode?: "play" | "layout") {
  const part = { type: "InPageProgress", question_id: "steps",
    props: { look: "down_page", current_step_from: "fixed", current: 1, step_names: ["First", "Second"] } };
  const document = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>' +
    '<div class="studio-play-surface"><iframe title="Play this screen"></iframe></div>' +
    '<script id="lg-section-data">' + JSON.stringify({ content: { components: [part] } }) + '</script>' +
    renderInspectorV2({ live: false, sectionPublicId: "section", quoteId: 41 }, { entries: ["part-in-page-progress"] }));
  const host = '<div data-lg-dyn="InPageProgress" data-lg-dyn-id="steps"></div>';
  const canvas = miniDocument('<section id="lg-studio-canvas-render">' + host + '</section>');
  const region = canvas.querySelector("section")!;
  Object.assign(region, { isConnected: true });
  Object.assign(document.querySelector("iframe")!, {
    contentDocument: canvas, contentWindow: { matchMedia: () => ({ matches: false }) },
  });

  // Mini DOM has no observer. Deliver the registered child-list callback on append
  // and surface its exceptions in the test instead of as unhandled microtasks.
  const errors: unknown[] = [];
  const observers = new Set<() => void>();
  class MutationObserver {
    constructor(private callback: () => void) {}
    observe(target: MiniNode, options: { childList?: boolean }) {
      if (target === region && options.childList) observers.add(this.callback);
    }
    disconnect() { observers.delete(this.callback); }
  }
  const append = region.appendChild.bind(region);
  region.appendChild = child => {
    const node = append(child);
    const callbacks = [...observers];
    queueMicrotask(() => {
      for (const callback of callbacks) {
        try { callback(); } catch (error) { errors.push(error); }
      }
    });
    return node;
  };

  const requests: string[] = [];
  const posts: unknown[] = [];
  const source = { frames: [{ postMessage: (data: unknown) => posts.push(data) }] };
  Object.assign(document.querySelector(".studio-play-surface iframe")!, { contentWindow: source, isConnected: true });
  const listeners: ((event: unknown) => void)[] = [];
  const frames: (() => void)[] = [];
  const window = {
    addEventListener(type: string, listener: (event: unknown) => void) {
      if (type === "message") listeners.push(listener);
    },
    requestAnimationFrame: mode === "layout" ? (draw: () => void) => frames.push(draw) : undefined,
  };
  const inspector = runInNewContext(script + "\nwindow.__LG_INSPECTOR__", {
    window, document, MutationObserver, EventTarget, Event, CustomEvent, performance, clearTimeout, queueMicrotask,
    console: { ...console, warn: (_message: string, error: unknown) => errors.push(error) },
    fetch: async (url: string) => {
      requests.push(url);
      const settings = mode === "play" && url.includes("/progress?") ? { sections: { segments } } : {};
      return { ok: true, json: async () => ({ settings }) };
    },
  });
  // Bind the layout widget's child-list observer before editing the draft.
  const section = { public_id: "section", content: { components: [part] } };
  if (mode === "layout") {
    inspector.studio = { ...studioEvents, state: () => section, draftSection: () => section };
    for (const draw of frames.splice(0)) draw();
  }
  // All responses resolve in microtasks. Drain the turn before changing the canvas.
  await setImmediate();
  expect(errors).toEqual([]);
  expect(region.textContent).toContain("First");
  requests.length = 0;
  const root = document.querySelector("[data-insp-root]")!;
  return { root, requests, posts, async play() {
    for (const listener of listeners) listener({ source, data: { type: "lg-play-running" } });
    await setImmediate();
    if (errors.length) throw errors[0];
  }, async replace() {
    // A newly pinned part needs the quote's flow settings, even with progress cached.
    if (mode === "layout") Object.assign(part.props, { dyn: { stick: { to: "top" } } });
    region.removeChild(region.children[0]!);
    const next = region.appendChild(miniDocument(host).querySelector("div")!);
    await setImmediate();
    for (const draw of frames.splice(0)) draw();
    await setImmediate();
    if (errors.length) throw errors[0];
    return next;
  } };
}

it("leaves the canvas untouched when the inspector root disappears after Save", async () => {
  const { root, requests, replace } = await mount();
  root.parentNode!.removeChild(root);
  const next = await replace();
  expect(requests).toEqual([]);
  expect(next.innerHTML).toBe("");
});

it("ignores a late Play handshake after the inspector root disappears", async () => {
  const { root, requests, posts, play } = await mount("play");
  root.parentNode!.removeChild(root);
  await play();
  expect(requests).toEqual([]);
  expect(posts).toEqual([]);
});

it("sends the current quote's progress to the running Play frame while mounted", async () => {
  const { root, requests, posts, play } = await mount("play");
  root.setAttribute("data-insp-quote-id", "42");
  await play();
  expect(requests).toEqual(["/api/admin/leadgen/dyn/l6/progress?quote=42"]);
  expect(posts).toEqual([{ type: "lg-p12-play-progress", segments }]);
});

it("ignores a pinned layout change after the inspector root disappears", async () => {
  const { root, requests, posts, replace } = await mount("layout");
  root.parentNode!.removeChild(root);
  await replace();
  expect(requests).toEqual([]);
  expect(posts).toEqual([]);
});

it("fetches the pinned layout's flow on canvas replacement while mounted", async () => {
  const { requests, replace } = await mount("layout");
  await replace();
  expect(requests).toEqual(["/api/admin/leadgen/dyn/l12/flow?quote_id=41"]);
});

it("paints the replacement with the current inspector quote while mounted", async () => {
  const { root, requests, replace } = await mount();
  // A fresh quote avoids the initial paint's cached responses.
  root.setAttribute("data-insp-quote-id", "42");
  const next = await replace();
  expect(requests).toEqual([
    "/api/admin/leadgen/dyn/l6/progress?quote=42",
    "/api/admin/leadgen/dyn/l1/variables?quote_id=42",
  ]);
  expect(next.querySelectorAll("[data-lg-inpage-label]").map(label => label.textContent)).toEqual(["First", "Second"]);
});
