// Item 76, review: a tick on a role that draws none was offered before, so it can be stored. Stored, it stays savable as it
// is beside every other edit, a rename and an undo, and can be cleared; a new or changed one is refused.
import { describe, expect, it } from "vitest";
import { initialIssueCount } from "../src/admin/leadgen/ui-section-studio";
import { call, db, funnelTheme, LG, pair, putSaved, putTheme, restore, saved, savedTheme, sentences } from "./helpers/dyn-look-d2-saves";
import { SEC } from "./helpers/dyn-look-s6-apply";

type Obj = Record<string, any>;
const section = `${LG}/sections/${SEC.a}`;
const content = (): Obj => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string }).content_json);
const put = (value: Obj) => db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(value), SEC.a);
const withLook = (from: Obj, look: Obj | undefined, at = 0): Obj =>
  ({ ...from, components: from.components.map((part: Obj, i: number) => i === at ? { ...part, look } : part) });
const refusal = (state: string) => new RegExp(`button\\.state\\.${state}\\.tick: .*tick is not offered on the button`, "i");

describe.each(["hover", "pressed", "off", "picked"])("a stored tick for %s on a button", state => {
  const key = `state.${state}.tick`, old = { button: { [key]: "show" } };
  const beside = { ...old, headline: { "text.size": 31 } };

  it("on a part: an unrelated edit, a rename and an undo are saved, it can be cleared, a new one is refused", async () => {
    const plain = content(), before = withLook(plain, old);
    put(before);
    expect(initialIssueCount(before as never)).toBe(0);
    const save = async (body: Obj, stored: Obj) => {
      const reply = await call("PATCH", section, body);
      expect([reply.status, sentences(reply)]).toEqual([200, ""]);
      expect(content()).toEqual(stored);
    };
    await save({ section_name: "Renamed" }, before);
    const edited = withLook(plain, beside);
    await save({ content_json: edited }, edited);
    await save({ content_json: before }, before);
    // The other key of the same element, and a part moved to another place.
    const second = withLook(plain, { button: { ...old.button, "text.size": 20 } });
    await save({ content_json: second }, second);
    await save({ content_json: plain }, plain);

    const again = await call("PATCH", section, { content_json: before });
    expect(again.status).toBe(400);
    expect(sentences(again)).toMatch(refusal(state));
    expect(content()).toEqual(plain);
  });

  it("on a part: a changed value is refused, and so is a new fault beside the stored one", async () => {
    const plain = content(), before = withLook(plain, old);
    put(before);
    for (const look of [{ button: { [key]: "none" } }, { button: { [key]: "junk" } }, { ...old, button: { ...old.button, "text.size": 9999 } }]) {
      expect((await call("PATCH", section, { content_json: withLook(plain, look) })).status, JSON.stringify(look)).toBe(400);
      expect(content()).toEqual(before);
    }
  });

  it("on a saved theme", async () => {
    putSaved({ looks: old });
    const looks = async (body: Obj) => {
      const reply = await call("PATCH", savedTheme, body);
      expect([reply.status, sentences(reply)]).toEqual([200, ""]);
      return reply.body.item.looks;
    };
    expect(await looks({ name: "Renamed" })).toEqual(old);
    expect(await looks({ ...saved, id: undefined, name: "Whole", looks: old })).toEqual(old);
    expect(await looks({ looks: beside })).toEqual(beside);
    expect(await looks({ looks: { ...old, headline: null } })).toEqual(old);
    const changed = await call("PATCH", savedTheme, { looks: { button: { [key]: "none" } } });
    expect([changed.status, refusal(state).test(sentences(changed))]).toEqual([400, true]);
    expect(await looks({ looks: { button: null } })).toBeUndefined();
    const again = await call("PATCH", savedTheme, { looks: old });
    expect([again.status, refusal(state).test(sentences(again))]).toEqual([400, true]);
  });

  it("on a funnel", async () => {
    const text = JSON.stringify({ engine: "dyn", looks: old });
    putTheme(text);
    const stored = async (reply: Awaited<ReturnType<typeof call>>) => {
      expect([reply.status, sentences(reply)]).toEqual([200, ""]);
      return JSON.parse(pair().theme_json!).looks;
    };
    expect(await stored(await call("PUT", funnelTheme, { looks: { headline: { "text.size": 31 } } }))).toEqual(beside);
    expect(await stored(await call("PUT", funnelTheme, { theme_json: { looks: { ...old, headline: { "text.size": 32 } } } }))).toEqual({ ...old, headline: { "text.size": 32 } });
    expect(await stored(await restore(text))).toEqual(old);
    expect(pair().theme_json).toBe(text);
    const changed = await call("PUT", funnelTheme, { looks: { button: { [key]: "none" } } });
    expect([changed.status, refusal(state).test(sentences(changed))]).toEqual([400, true]);
    expect((await call("PUT", funnelTheme, { looks: { button: null } })).status).toBe(200);
    for (const again of [await call("PUT", funnelTheme, { looks: old }), await call("PUT", funnelTheme, { theme_json: { looks: old } })]) {
      expect([again.status, refusal(state).test(sentences(again))]).toEqual([400, true]);
    }
  });
});
