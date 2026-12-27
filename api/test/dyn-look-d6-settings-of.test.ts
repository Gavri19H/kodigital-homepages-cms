// R8-125 "Quote-level panel not called Funnel": the menu reads the same for a lead quote and a funnel.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb;
beforeEach(() => { db = createDb(); });
afterEach(() => db.close());

async function open(activity: string) {
  const call = (path: string, init = {}) => admin.request(path, init, env(db));
  const made = await call("/api/admin/leadgen/quotes", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ quote_name: "Car & home", activity, verticals: ["insurance"] }) });
  expect(made.status, await made.clone().text()).toBe(201);
  const { id } = await made.json() as { id: number };
  const page = await call(`/admin/leadgen/quotes/${id}/edit`);
  expect(page.status).toBe(200);
  return miniDocument(await page.text());
}

it.each(["quote_funnel", "main"])("names the menu after the funnel, activity %s", async activity => {
  const document = await open(activity);
  const menu = document.querySelector(".lg-editor-head .builder-context")!;
  expect(menu.querySelector("[data-quote-settings-title]")!.textContent).toBe("Settings of Car & home");
  expect(menu.querySelector("summary")!.textContent).toBe("⋯");
  expect(menu.querySelector("summary")!.getAttribute("aria-label")).toBe("Settings");
});

it("follows a rename", async () => {
  const document = await open("quote_funnel");
  const title = document.getElementById("lg-quote-title")!, heading = document.querySelector("[data-quote-settings-title]")!;
  let changed = () => {};
  const observe = vi.fn();
  const MutationObserver = function (run: () => void) { changed = run; return { observe }; };
  const script = document.querySelectorAll("script").map(node => node.textContent).join("\n")
    .match(/\(function \(\) \{\n  var title = document\.getElementById\('lg-quote-title'\);\n  var heading[\s\S]*?\}\)\(\);/)![0];
  runInNewContext(script, { document, MutationObserver, window: { MutationObserver } });
  expect(observe).toHaveBeenCalledWith(title, { childList: true });
  title.textContent = "Boat";
  changed();
  expect(heading.textContent).toBe("Settings of Boat");
});
