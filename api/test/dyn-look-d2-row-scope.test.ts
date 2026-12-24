// Row placement ("Same row as the next part") is a part's own choice: a theme or a funnel never stores it. Sent straight to
// the server it is refused in a sentence, and what is stored stays as it was, byte for byte.
import { describe, expect, it } from "vitest";
import { stateToken } from "../src/admin/leadgen/looks-move/token";
import { checkLookKeys, validateLook, type Looks } from "../src/public/leadgen/look/shape";
import { bytes, call, db, funnelTheme, LG, pair, putSaved, putTheme, restore, saved, savedTheme, sentences, store } from "./helpers/dyn-look-d2-saves";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";

const rowOnly = "Set row placement on the part itself.";

// OL-47, ST-220 and the first line of P01-SHAPE-SMALL: "Row placement cannot be set on a theme or funnel".
describe("row placement on a theme or a funnel", () => {
  const keys = ["place.row", "place.row@desktop", "place.row@phone"];
  const looks = (key: string, value = "with_next") => ({ slot: { [key]: value } });

  it.each(keys)("%s is refused by name at every route that stores such a look", async key => {
    putTheme({ engine: "dyn", looks: { headline: { "text.size": 30 } } });
    const before = bytes();
    const replies = {
      savedTheme: await call("PATCH", savedTheme, { looks: looks(key) }),
      newTheme: await call("POST", `${LG}/themes`, { ...saved, id: undefined, name: "Other", looks: looks(key) }),
      funnelLooks: await call("PUT", funnelTheme, { looks: looks(key) }),
      wholeTheme: await call("PUT", funnelTheme, { theme_json: { theme_id: "sample", looks: looks(key) } }),
      restored: await restore({ engine: "dyn", looks: looks(key) }),
    };
    for (const [route, reply] of Object.entries(replies)) {
      expect.soft(reply.status, route).toBe(400);
      expect.soft(reply.body.fields, route).toEqual({ [`looks.slot.${key}`]: rowOnly });
    }
    expect(bytes()).toEqual(before);
  });

  it("is accepted on one part, set twice and taken back", async () => {
    const path = `${LG}/sections/${SEC.a}`;
    const content = JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string }).content_json);
    const stored = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string }).content_json).components[0].look;
    for (const value of ["own", "own", "with_next"]) {
      const components = [{ ...content.components[0], look: looks("place.row", value) }, ...content.components.slice(1)];
      expect((await call("PATCH", path, { content_json: { ...content, components } })).status).toBe(200);
      expect(stored()).toEqual(looks("place.row", value));
    }
    expect((await call("PATCH", path, { content_json: content })).status).toBe(200);
    expect(stored()).toBeUndefined();
  });

  it("stored from before stays savable beside other edits, can be cleared, and can't be changed", async () => {
    const old = looks("place.row", "own");
    putSaved({ looks: old });
    putTheme({ engine: "dyn", looks: old });
    const mine = { "text.size": 31 };
    expect((await call("PATCH", savedTheme, { looks: { headline: mine } })).body.item?.looks).toEqual({ ...old, headline: mine });
    // An editor that sends back the whole theme it read.
    expect((await call("PATCH", savedTheme, { looks: { ...old, headline: { "text.size": 32 } } })).status).toBe(200);
    expect((await call("PUT", funnelTheme, { looks: { headline: mine } })).status).toBe(200);
    expect((await call("PUT", funnelTheme, { theme_json: { looks: { ...old, headline: { "text.size": 33 } } } })).status).toBe(200);
    expect(JSON.parse(pair().theme_json!)).toEqual({ engine: "dyn", looks: { ...old, headline: { "text.size": 33 } } });
    // Undo puts the text from before back.
    expect((await restore({ engine: "dyn", looks: old })).status).toBe(200);
    expect(JSON.parse(pair().theme_json!)).toEqual({ engine: "dyn", looks: old });

    // So does the Undo of an applied page template, which sends the looks from before it.
    const { frame_config_json, theme_json } = pair();
    const undone = await call("POST", `${LG}/funnels/${FUNNEL}/apply-template`, { undo: { applied_template_id: null, revision: stateToken(frame_config_json, theme_json),
      frame_template_id: null, frame_config_json, looks: { ...old, headline: { "text.size": 34 } } } });
    expect([undone.status, undone.body.error]).toEqual([200, undefined]);
    expect(JSON.parse(pair().theme_json!)).toEqual({ engine: "dyn", looks: { ...old, headline: { "text.size": 34 } } });

    const before = bytes();
    for (const reply of [await call("PATCH", savedTheme, { looks: looks("place.row") }), await call("PUT", funnelTheme, { looks: looks("place.row") })]) {
      expect(reply.status).toBe(400);
      expect(sentences(reply)).toBe("looks.slot.place.row: " + rowOnly);
    }
    expect(bytes()).toEqual(before);

    expect((await call("PATCH", savedTheme, { looks: { slot: { "place.row": null } } })).body.item?.looks?.slot).toBeUndefined();
    expect((await call("PUT", funnelTheme, { looks: { slot: { "place.row": null } } })).status).toBe(200);
    expect(JSON.parse(pair().theme_json!)).toEqual({ engine: "dyn", looks: { headline: { "text.size": 34 } } });
  });
});

// "Save as new" and Duplicate send the whole stored record. dyn-look-slot-row-check7 proves that no page draws the key.
describe("a new theme made from a record with an old row placement", () => {
  const old = { "place.row": "own", "place.row@phone": "with_next" };
  it.each([
    ["is the only look", { slot: old }, undefined],
    ["stands beside others", { slot: { ...old, "box.pad.top": 3 }, headline: { "text.size": 31 } }, { slot: { "box.pad.top": 3 }, headline: { "text.size": 31 } }],
  ])("leaves it out when it %s", async (_name, looks, kept) => {
    putSaved({ looks });
    putTheme({ theme_id: "sample", engine: "dyn" });
    const source = store.get("lg-funnel-themes");
    const reply = await call("POST", `${LG}/themes`, { ...saved, looks, name: "Copy" });
    expect([reply.status, sentences(reply)]).toEqual([201, ""]);
    expect(reply.body.item.looks).toEqual(kept);
    expect(JSON.parse(store.get("lg-funnel-themes")!).sample).toEqual(JSON.parse(source!).sample);
  });

  it("leaves it out of what a funnel offers to save as new", async () => {
    putSaved({ looks: { slot: old } });
    putTheme({ theme_id: "sample", engine: "dyn", looks: { slot: { "place.row": "own" }, headline: { "text.size": 31 } } });
    const { as_new_theme: next } = (await call("GET", funnelTheme)).body;
    expect(next.record.looks).toEqual({ headline: { "text.size": 31 } });
    expect((await call("POST", `${LG}/themes`, { ...next.record, name: "Copy" })).body.item?.looks).toEqual({ headline: { "text.size": 31 } });
  });
});

// P01-SHAPE-SMALL: "a refused bad look names a real key, null look and empty role tested".
describe("a bad set of looks", () => {
  it.each([null, 5, "ab", [1]])("%j is refused once under the name it is stored by", looks => {
    expect(checkLookKeys(looks as unknown as Looks, "theme")).toStrictEqual({ kept: {},
      refused: [{ role: "looks", key: "looks", reason: "Looks must be a set of page elements, each with its own look settings." }] });
  });
  it("an element without settings is kept and is no fault", () => {
    expect(checkLookKeys({ headline: {} }, "funnel")).toStrictEqual({ kept: { headline: {} }, refused: [] });
    expect(validateLook({ headline: {} }, "funnel")).toEqual([]);
  });
});
