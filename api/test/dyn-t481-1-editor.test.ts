import { afterAll, beforeAll, describe, expect } from "vitest";
import { proof } from "./helpers/dyn-t481-cases";
import { world, open, hit, named, rest, stands, EDITOR } from "./helpers/dyn-t325";

describe("piece 3", () => {
  for (const width of [390, 1280]) proof(4, width, "rename bucket, cut success, edit again without reload → second PATCH stored", async () => {
    const w = await world();
    try {
      const { p, a } = await open(w, width, EDITOR + "/admin/leadgen/auction/" + w.auction + "/edit",
        (m, path) => m === "PATCH" && path.includes("/buckets/"));
      await named(p, "Who goes where").last().click();
      await rest(p);
      const choose = p.locator("[data-bucket-edit]:visible").first();
      const id = await choose.getAttribute("data-bucket-edit");
      await choose.click();
      await stands(p, "#lg-bk-form");
      const box = p.locator("#lg-bk-name");
      const read = () => w.rows("SELECT name FROM leadgen_auction_buckets WHERE public_id = ?", id)[0]?.name;
      const save = () => hit(p.locator("#lg-bk-form"), /^Save( bucket)?$/);
      await box.fill("Owners north");
      a.way = "lost";
      await save();
      await rest(p);
      expect(read()).toBe("Owners north");
      expect(a.asked.map(x => x.status)).toEqual([200]);
      if (!await box.isVisible()) await choose.click();
      await box.fill("Owners south");
      await save();
      await rest(p);
      expect([a.asked.map(x => x.status), read()]).toEqual([[200, 200], "Owners south"]);
    } finally { await w.close(); }
  });
});

import { editSection, openStage, type Tab } from "./helpers/t39-stage";
import { openAt, answers, settle } from "./helpers/dyn-t229-pieces";
import { setup, type Room } from "./helpers/dyn-t350-page";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const visibleText = (p: Tab, name: string) => p.getByText(name, { exact: true }).filter({ visible: true }).first();
const buttonNamed = (p: Tab, name: string) => p.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
async function layer(p: Tab, id: string) {
  const item = p.locator('[data-outline-qid="' + id + '"] [data-outline-words]').first();
  if (!await item.isVisible()) await p.locator('[data-rail-tab="layers"]').click();
  await item.click();
  await settle(p);
}
async function field(p: Tab, value: string, index = 0) {
  const inputs = p.locator(".studio-cell-inspector :is(input,textarea):visible");
  const values = await inputs.evaluateAll(nodes => nodes.map(n => (n as HTMLInputElement).value));
  const match = values.map((v, i) => v === value ? i : -1).filter(i => i >= 0)[index];
  if (match === undefined) throw Error("expected editable " + value + ", saw " + JSON.stringify(values));
  return inputs.nth(match);
}

describe("piece 5", () => {
  for (const width of [390, 1280]) describe(String(width), () => {
    let r: Room, p: Tab, id: string;
    beforeAll(async () => {
      const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
      r = await setup(s, "Studio", width);
      id = await s.section("Travel", [
        { type: "TextBlock", question_id: "intro", props: { role: "body", text: "Ask" } },
        { type: "Stack", question_id: "group", props: { gap_px: 2 }, children: [
          { type: "TextBlock", question_id: "inside", props: { role: "body", text: "Your route" } }] },
        { type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel",
          answer_type: "enum", required: false, props: { label: "Travel" },
          choices: ["Car","Train"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() })) },
        { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
      ]);
      for (const f of [r.east, r.west]) {
        await s.pages(f.variants[0].public_id, [id]);
        await markNewerEngine(s.db as never, f.public_id);
      }
      p = await openAt(s, editSection(id, r.quote), width, "[data-outline-current-section]");
    }, 120_000);
    afterAll(async () => { await r?.s.close(); });
    const read = () => JSON.parse((r.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as {content_json:string}).content_json);
    const save = async () => {
      await buttonNamed(p,"Save").click();
      await buttonNamed(p,"Save for all").click();
      await settle(p);
    };
    const cancel = async () => { if (await buttonNamed(p,"Cancel").isVisible()) await buttonNamed(p,"Cancel").click(); };
    proof(5,width,"type Tell us and press Save → box, Layers and canvas agree behind shared question",async () => {
      await layer(p,"intro");
      const box = await field(p,"Ask");
      await box.fill("Tell us");
      await buttonNamed(p,"Save").click();
      try {
        await buttonNamed(p,"Save for all").waitFor();
        const canvas = await Promise.all(p.frames().slice(1).map(f => f.locator("body").innerText()));
        expect([await box.inputValue(),await p.locator('[data-outline-qid="intro"]').first().innerText(),canvas.join(" ")])
          .toEqual(["Tell us",expect.stringContaining("Tell us"),expect.stringContaining("Tell us")]);
        expect(read().components[0].props.text).toBe("Ask");
      } finally { await cancel(); }
    });
    proof(7,width,"Add a part inside → shared confirmation names East and West and Save for all",async () => {
      await layer(p,"group");
      await buttonNamed(p,"Add a part inside").click();
      await p.locator('[data-part-where="inside"]').waitFor();
      await visibleText(p,"Text").click();
      await buttonNamed(p,"Save").click();
      try {
        const dialog = p.locator('[role=dialog]:visible,dialog:visible').last();
        const words = await dialog.innerText();
        for (const name of ["Save for every funnel?", "East", "West", "Save for all", "Cancel"]) expect(words).toContain(name);
        await buttonNamed(p,"Save for all").click();
        await expect.poll(() => read().components[1].children.length).toBe(2);
      } finally { await cancel(); }
    });
    proof(6,width,"Save with warning → focus restored, Save disabled until new typing",async () => {
      await layer(p,"intro");
      const box = p.locator(".studio-cell-inspector textarea:visible").first();
      await box.fill("Tell us more");
      await save();
      await p.getByText(/Saved .*thing.*worth checking/).first().waitFor();
      await settle(p);
      const button = buttonNamed(p,"Save");
      expect(read().components[0].props.text).toBe("Tell us more");
      expect(await button.isDisabled()).toBe(true);
      expect(await p.evaluate(() => document.activeElement !== document.body)).toBe(true);
      await box.focus();
      expect(await button.isDisabled()).toBe(true);
      await box.press("End");
      await box.press("Space");
      await expect.poll(() => button.isEnabled()).toBe(true);
    });
    for (const n of [8,9]) proof(n,width,n === 8 ? "lost Car value and ID, remote Train rename → retry keeps both without warning" :
      "remote Car rename then local rename, Save, Undo → remote name restored",async () => {
      await p.reload();
      await p.locator("[data-outline-current-section]").waitFor();
      await layer(p,"choice");
      await visibleText(p,"Car").click();
      const a = await answers(r.s,p,(method,path) => method === "PATCH" && path.endsWith("/sections/"+id));
      const old = read().components[2].choices[0];
      const value = "road" + n;
      const box = await field(p,old.value);
      if (n === 8) {
        const analytics = await field(p,old.analytics_id,1);
        await analytics.fill("by_road");
      }
      await box.fill(value);
      if (n === 8) a.way = "lost";
      await save();
      await expect.poll(() => read().components[2].choices[0].value).toBe(value);
      const content = read();
      const other = n === 8 ? "Express" : "Sedan";
      content.components[2].choices[n === 8 ? 1 : 0].label = other;
      await r.s.send("PATCH","/sections/"+id,{content_json:content});
      if (n === 9) {
        await (await field(p,"Car")).fill("Taxi");
      }
      await save();
      if (n === 8) {
        expect(await p.locator("body").innerText()).not.toMatch(/changed in another window|conflict|not saved/i);
        expect(read().components[2].choices).toMatchObject([{value, analytics_id:"by_road"},{label:other}]);
        expect(a.asked.filter(x => x.status === 200)).toHaveLength(1);
      } else {
        await expect.poll(() => read().components[2].choices[0].label).toBe("Taxi");
        await p.getByRole("button",{name:/^Undo/}).first().click();
        expect(await (await field(p,other)).inputValue()).toBe(other);
        await save();
        await expect.poll(() => read().components[2].choices[0]).toMatchObject({label:other,value});
      }
    });
  });
});
