// FULL-FK (ruling C-25): the served Studio page loads the full-editor inspector widgets from a content-hashed chunk
// file (<script src="/api/admin/leadgen/inspector-widgets.<hash>.js">) just before its inline Studio script, which
// runs the chunk's code inside the inspector closure. Tests that execute the served Studio script load the chunk the
// same way: they GET the page's own chunk URL through the admin router and run the file first, in the same global.
import { expect } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import type { MiniNode } from "./mini-dom";

const CHUNK_URL = /^\/api\/admin\/leadgen\/inspector-widgets\.[0-9a-f]{8}\.js$/;

/** The chunk file the served Studio page loads, fetched from the page's own <script src> through the admin router. */
export async function servedWidgetChunk(document: { querySelectorAll(selector: string): MiniNode[] }, env: Env): Promise<string> {
  const scripts = document.querySelectorAll("script");
  const tags = scripts.filter(node => CHUNK_URL.test(node.getAttribute("src") ?? ""));
  expect(tags, "the served Studio page loads one widget chunk").toHaveLength(1);
  // The browser runs the chunk before the page's inline Studio script (the last script).
  expect(scripts.indexOf(tags[0]!)).toBeLessThan(scripts.length - 1);
  const response = await admin.request(tags[0]!.getAttribute("src")!, { method: "GET" }, env);
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
  return response.text();
}
