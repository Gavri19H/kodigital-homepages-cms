// START probes from p01-core-check and p01-undo-record. Keep the ordinary
// PUT as a control so a broken fixture cannot pass as a restore refusal.
import { describe, expect, it } from "vitest";
import { checkLookKeys } from "../src/public/leadgen/look/shape";
import { LOOK_VERSION } from "../src/admin/leadgen/record-etag";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";

const base = ADMIN + "/api/admin/leadgen/funnels/" + FUNNEL;
function session() {
  const db = seed();
  const send = routerFetch(db);
  const stored = () => db.prepare("SELECT theme_json, frame_config_json, updated_at FROM leadgen_funnels WHERE public_id=?")
    .get(FUNNEL) as {theme_json: string | null, frame_config_json: string | null};
  async function open(path: string) {
    const r = await send(base + path, {headers: LOOK_VERSION});
    expect(r.status, "open " + path).toBe(200);
    const tag = r.headers.get("ETag");
    expect(tag).toBeTruthy();
    return tag!;
  }
  async function put(path: string, body: object, revision?: string) {
    const headers = new Headers({...LOOK_VERSION, "Content-Type": "application/json"});
    headers.set("If-Match", revision ?? await open(path));
    return send(base + path, {method:"PUT", headers, body:JSON.stringify(body)});
  }
  return {db, stored, open, put};
}

const inline = {
  version: 1, palette: {text_primary: "#623187"},
  controls: {button_size:"s", field_height:"large", field_look:"underline", field_label:"inside_field"},
  typography: {body:"manrope", headline_weight:500, base_px:20.5, headline_px:48, line_height:"airy", small_labels:"as_written"},
  dyn: {popups:{panel_colour:"#336699"}},
};
describe("piece 1", () => {
  it("T434.1-2 order:29 Save ten settings without a saved theme and reopen", async () => {
    const {db, stored, open, put} = session();
    try {
      const first = await open("/theme");
      const old = stored();
      const bad = await put("/theme", {theme_json:{...inline, controls:{field_height:"giant"}}}, first);
      expect(bad.status, "Save invalid height should be refused").toBe(400);
      expect(stored()).toEqual(old);
      const save = () => put("/theme", {theme_json:inline}, first);
      const saved = await save();
      expect(saved.status, "Save inline settings returned " + saved.status + ", expected 200 for all ten").toBe(200);
      const once = stored();
      expect(JSON.parse(once.theme_json!)).toMatchObject(inline);
      expect((await save()).status, "second press with old revision").toBe(412);
      expect(stored()).toEqual(once);
      const tag = await open("/theme");
      expect(tag).not.toBe(first);
      const other = {...inline, typography:{...inline.typography, headline_px:44}};
      expect((await put("/theme",{theme_json:other},tag)).status).toBe(200);
      expect((await put("/theme",{theme_json:inline},tag)).status).toBe(412);
      expect(JSON.parse(stored().theme_json!)).toMatchObject(other);
    } finally {db.close();}
  });

  it("T434.3-22 order:39 reject malformed input at looks and keep unknown role names", () => {
    for (const bad of [null, [], false, 12, "headline"]) {
      const result = checkLookKeys(bad as unknown as Parameters<typeof checkLookKeys>[0], "theme");
      expect.soft(result.refused.map(r => r.key).join(","), "Check " + JSON.stringify(bad) + " returned " +
        JSON.stringify(result.refused.map(r => r.key)) + ", expected looks").toBe("looks");
      expect.soft(result.kept).toEqual({});
    }
    expect(checkLookKeys({unknown:{}}, "theme").refused.map(r => r.key)).toEqual(["unknown"]);
  });

  it("T434.3-23 P01:P01-REG-RESTORE-CHECKS Restore refuses the same bad theme as Save before either column changes", async () => {
    const failures: string[] = [];
    const invalid = {
      theme_id:{theme_id:"missing-theme"},
      dyn:{version:1, dyn:{popups:{panel_colour:"not-a-colour"}}},
      roles:{theme_id:"missing-theme", roles:{brand_primary:123}},
      engine:{version:1, engine:"wrong"},
      part_looks:{version:1, part_looks:{junk:true}},
      looks:{version:1, looks:{headline:{"text.size":-3}}},
    };
    for (const [field, theme_json] of Object.entries(invalid)) {
      const {db,stored,put} = session();
      try {
        const before = stored();
        const normal = await put("/theme",{theme_json});
        const undo = await put("/frame",{restore:{frame_config_json:null, theme_json:JSON.stringify(theme_json)}});
        if (normal.status !== 400 || undo.status !== 400 || JSON.stringify(stored()) !== JSON.stringify(before))
          failures.push(field + " Save " + normal.status + " Restore " + undo.status + (stored().theme_json === before.theme_json ? "" : " wrote data"));
      } finally {db.close();}
    }
    expect(failures.join(", "), "Save and Restore should both refuse with 400 and leave both records untouched").toBe("");
  });
});
import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { vi } from "vitest";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { miniDocument } from "./helpers/mini-dom";

const themeUrl = "/api/admin/leadgen/funnels/funnel/theme";
const presetUrl = "/api/admin/leadgen/themes/thm_saved";
const themeReads = ["GET " + themeUrl, "GET " + presetUrl];

function openFunnel(readPreset: () => Response) {
  const document = miniDocument(`
    <div id="lg-quote-editor" data-funnel-public-id="funnel" data-variant-public-id="arm">
      <select data-theme-key="typography.display_size"><option value="">Inherit</option><option value="xl">Extra large</option></select>
      <button id="lg-variant-save">Save</button><div id="lg-quote-error" hidden></div>
    </div>
    <script type="application/json" id="lg-quote-data">{"theme":{"theme":{"theme_id":"thm_saved"}}}</script>`);
  const requests: string[] = [];
  const putBodies: RequestInit["body"][] = [];
  const confirm = vi.fn((_question: string) => false);
  const fetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    if (method === "GET" && url === "/api/admin/leadgen/frame-template-records") return Response.json({ items: [] });
    requests.push(method + " " + url);
    if (method === "GET" && url === themeUrl) return Response.json({ theme: { theme_id: "thm_saved" } });
    if (method === "GET" && url === presetUrl) return readPreset();
    if (method === "PUT" && url === themeUrl) {
      putBodies.push(init.body);
      return Response.json({});
    }
    throw new Error("Unexpected request " + method + " " + url);
  };
  runInNewContext(QUOTE_EDITOR_SCRIPT, { document, window: { confirm, location: { hash: "" }, addEventListener() {} }, fetch });
  const size = document.querySelector('[data-theme-key="typography.display_size"]')!;
  const button = document.getElementById("lg-variant-save")!;
  return {
    requests, putBodies, confirm, button, size, error: document.getElementById("lg-quote-error")!,
    editSize() { size.value = "xl"; size.fire("change"); },
    async save() { button.click(); await settle(); },
  };
}

describe("piece 3", () => {
  it("T434.1-8 P01:R5-45 cancel, then approve a theme copy with Card and Number looks", async () => {
    const item = {card_defaults:{padding_px:16}, dyn:{number_look:{look:"big"}}};
    const ui = openFunnel(() => Response.json({item}));
    ui.editSize();
    await ui.save();
    expect.soft(ui.requests,"Cancel copy should only read the theme").toEqual(themeReads);
    expect.soft(ui.confirm.mock.calls.length,"Save should ask once before the copy").toBe(1);
    expect.soft(ui.putBodies.length,"Cancel should not PUT").toBe(0);
    ui.confirm.mockReturnValue(true);
    await ui.save();
    expect.soft(ui.confirm.mock.calls.length,"Save again should ask before copying").toBe(2);
    expect(ui.putBodies).toHaveLength(1);
    const copied = JSON.parse(String(ui.putBodies[0])).theme_json;
    expect.soft(copied.card_defaults,"Save copy lost Card padding").toEqual(item.card_defaults);
    expect.soft(copied.dyn?.number_look,"Save copy lost Number look").toEqual(item.dyn.number_look);
    expect(copied.typography.display_size).toBe("xl");
  });
});
