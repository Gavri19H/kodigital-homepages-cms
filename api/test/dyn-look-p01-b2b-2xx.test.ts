import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { miniDocument } from "./helpers/mini-dom";

// S0 B2b r5 F4 · Top Save must acknowledge every 2xx, including an empty 204.
// Edit one control at a time so a rejected frame cannot mask the theme result.
describe.each([
  { owner: "frame", value: "bare" },
  { owner: "theme", value: "round" },
])("Top Save · $owner", ({ owner, value }) => {
  async function save(status: number) {
    const boot = {
      funnel_public_id: "example", selected_variant: "control", selected_variant_is_control: true,
      frame: { frame_config: { section_slot: { card: "card" } } }, sections: [],
    };
    const document = miniDocument(`<html><head></head><body>
      <div id="lg-quote-editor" data-funnel-public-id="example" data-variant-public-id="control">
        <button id="lg-variant-save">Save</button>
        <p id="lg-quote-ok" hidden></p><p id="lg-quote-error" hidden></p>
        <select id="frame" data-frame-key="section_slot.card"><option value="card">Card</option><option value="bare">None</option></select>
        <select id="theme" data-theme-key="scales.radius"><option value="">Inherit</option><option value="round">Round</option></select>
        <script id="lg-quote-data" type="application/json">${JSON.stringify(boot)}</script>
      </div></body></html>`);
    const window = {
      location: { hash: "#tab=templates", search: "?inspector=2&funnel=example" },
      addEventListener() {}, clearTimeout() {}, setTimeout() { return 1; },
    };
    const base = "/api/admin/leadgen/funnels/example";
    const writes: string[] = [];
    async function fetch(url: string, init?: RequestInit) {
      if (init?.method === "PUT") {
        writes.push(url);
        if (status === 204) return new Response(null, { status });
        return Response.json(status === 503 ? { error: "Try again." } : { problems: [] }, { status });
      }
      if (url === base + "/theme") return Response.json({ theme: {} });
      throw new Error("Unexpected request " + url);
    }
    runInNewContext(QUOTE_EDITOR_SCRIPT_V2, {
      window, document, Event, FormData, URLSearchParams, setTimeout: window.setTimeout, fetch,
    });
    const field = (id: string) => document.querySelector("#" + id)!;
    // Native replaceChildren accepts strings as text nodes alongside the retry span.
    const alert = field("lg-quote-error");
    const replace = alert.replaceChildren.bind(alert);
    alert.replaceChildren = (...children) => replace(...children.map(child =>
      typeof child === "string" ? document.createTextNode(child) : child));
    const control = field(owner);
    control.value = value;
    control.fire("input");
    control.fire("change");
    field("lg-variant-save").click();
    await settle();
    expect(writes).toEqual([base + "/" + owner]);
    const visible = (id: string) => field(id).hidden ? null : field(id).textContent;
    return { success: visible("lg-quote-ok"), error: visible("lg-quote-error") };
  }

  it.each([204, 201])("shows Saved. without unsaved names after %i", async status => {
    expect(await save(status)).toEqual({ success: "Saved.", error: null });
  });

  it("reports an unconfirmed save without showing success after 503", async () => {
    const result = await save(503);
    expect(result.success).toBeNull();
    const panel = owner === "frame" ? "templates" : "themes";
    expect(result.error).toBe(`Unsaved changes in ${panel}. Save not confirmed. Try again.`);
  });
});
