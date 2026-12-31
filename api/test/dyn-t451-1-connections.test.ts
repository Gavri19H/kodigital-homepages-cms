import { describe, it, expect } from "vitest";
import type { Page } from "playwright";
import { inPlace } from "./helpers/dyn-t227-page";
import { startT40, post, cell, edit, done, save, type Obj } from "./helpers/dyn-t40-kit";
import { design } from "./helpers/dyn-t451-design";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";

const platform = "T451.1-1 P09:R8-065 ";
const path = "/media-platforms";
const endpoint = "**/api/admin/leadgen/media-platforms**";
const site = "[data-l11-site]";
const panel = '[data-panel="dyn-connectors"]';
const token = "taboola";
const address = "https://example.com/s2s?cid={click_id}&v={value}&cur={currency}&ev={event_name}";
const older = { platform: token, postback_url_template: address, event_name: "Signup", value_multiplier: 1.5 };
const details = (p: Page) => p.locator(site);
const button = (p: Page, name: RegExp) => details(p).getByRole("button", { name }).filter({ visible: true }).first();
const input = (p: Page, name: RegExp) => details(p).getByLabel(name).filter({ visible: true }).first();
const event = (p: Page) => input(p, /^Event( name)?$/i);
const submit = (p: Page) => button(p, /^Save$/i);
async function expand(p: Page) {
  const fold = details(p);
  await fold.locator("summary").click();
  await fold.locator("[data-l11-postbacks]").getByText("Postbacks", { exact: true }).first().waitFor({ timeout: 5000 });
}
async function change(p: Page) {
  const row = details(p).getByText(token, { exact: true }).first();
  await row.waitFor({ timeout: 5000 });
  const edit = button(p, /^Edit\b/i);
  if (await edit.isVisible()) await edit.click();
  else await row.click();
  expect(await event(p).isVisible(), "Open saved Taboola → expected Event name").toBe(true);
}
for (const [i, width] of [390, 1280].entries()) {
  describe("piece " + (17 + i), () => {
    it("T451.1-3 P07:R7-254 open Connections " + width, () => inPlace(width, "connections", {}, async (_w,p) => {
      expect.soft(await p.locator("[data-l11-test-link]").count(), "Open Connections → expected no empty test link").toBe(0);
      await design(p, panel, "connections");
    }), 90000);

    it(platform + "add, edit and use the platform in Post " + width, async () => {
      const t = await startT40();
      try {
        const q = await t.funnel({password:false}), p = await t.operator(width);
        t.put(q,[post],[cell("email_given","join")]);
        await t.connectors(p,q);
        await expand(p);
        const add = button(p,/^\+?\s*Add(?: platform| postback)?$/i);
        expect(await add.isVisible(), "Open Postbacks → expected + Add").toBe(true);
        await add.click();
        const name = input(p,/^Platform$/i);
        if (await name.evaluate((el:any) => el.tagName === "SELECT")) await name.selectOption(token);
        else await name.fill(token);
        await input(p,/^(Postback( address| URL)?|Address)$/i).fill(address);
        await event(p).fill("Signup");
        await input(p,/^(Value )?multiplier$/i).fill("1.5");
        await design(p,site,"new-postback",true);
        const read = () => t.send("GET",path + "/" + token).then(r => r.media_platform);
        await submit(p).click();
        await expect.poll(read).toMatchObject(older);
        await t.connectors(p,q); await expand(p); await change(p);
        expect(await event(p).inputValue()).toBe("Signup");
        const longest = "Conversion" + "W".repeat(50);
        await event(p).fill(longest);
        await input(p,/^(Value )?multiplier$/i).fill("2");
        await input(p,/^(Postback( address| URL)?|Address)$/i).fill(address + "&origin=editor");
        await design(p, site, "edited-postback",true);
        await submit(p).click();
        await expect.poll(read).toMatchObject({event_name:longest, value_multiplier:2, postback_url_template:address + "&origin=editor"});
        await t.connectors(p,q);
        await edit(p,"Post");
        const selector = p.locator("[data-l11-editor]:visible").getByLabel(/^Platform$/i);
        await selector.selectOption(token);
        await done(p); await save(p);
        await expect.poll(async () => JSON.stringify((await t.stored(q)).connectors)).toContain(token);
        await t.connectors(p,q); await edit(p,"Post");
        expect(await selector.inputValue()).toBe(token);
      } finally { await t.close(); }
    },120000);

    it("T451.3-12 P09:R8-061 Google Ads label and offer check in the saved plan " + width, async () => {
      const t = await startT40();
      try {
        const q = await t.funnel({password:false}), p = await t.operator(width);
        const google = { id:post.id, name:"Adler", kind:"google_ads", google_ads:{tag_id:"AW-1234567890"} };
        const purchase = cell("purchase","purchase_action",[{name:"transaction_id",source:{const:"Order1"}}]);
        t.put(q,[google],[purchase]);
        const checks: Obj[] = [];
        p.on("request", r => { if (r.url().endsWith("/conversions/double-count-check")) checks.push(r.postDataJSON()); });
        await t.connectors(p,q);
        await edit(p,"Adler");
        const tag = p.locator('[name="tag_id"]:visible');
        await tag.fill("AW-1234567891");
        await tag.blur();
        await expect.poll(() => JSON.stringify(checks), { message:"Change Google tag → expected a check for the saved label" }).toContain("purchase_action");
        expect.soft(checks.some(r => r.google_ads?.some((g:Obj) => g.tag_id === "AW-1234567891" && g.label === "purchase_action"))).toBe(true);
        await design(p,"[data-l11-editor]","google-ads");
      } finally { await t.close(); }
    },90000);
  });
  describe("piece " + (19 + i), () => {
    for (const fault of ["refused","lost answer","another window","twice","offline","server error"]) {
      it(platform + fault + " " + width, async () => {
        const t = await startT40();
        try {
          const q = await t.funnel(), p = await t.operator(width);
          const saved = (await t.send("POST",path,older)).media_platform;
          const byId = path + "/" + saved.id;
          const persisted = async () => (await t.send("GET",byId)).media_platform.event_name;
          await t.connectors(p,q); await expand(p); await change(p);
          expect(await event(p).inputValue()).toBe("Signup");
          await event(p).fill("Payment");
          if (fault === "another window") await t.send("PATCH",byId,{event_name:"Different"});
          const traffic:string[] = [];
          let offline = fault === "offline" || fault === "server error";
          let writes = 0;
          await p.route(endpoint, async r => {
            const req = r.request(), method = req.method();
            traffic.push(method);
            if (method === "GET") return offline ? r.abort() : r.fallback();
            writes++;
            if (writes === 1 && fault === "refused") return r.fulfill({status:400,json:{error:"D1_ERROR"}});
            if (offline) return fault === "offline" ? r.abort() : r.fulfill({status:503,body:"D1_ERROR"});
            if (writes === 1 && fault === "lost answer") {
              const res = await t.ask(new URL(req.url()).pathname,{method,headers:req.headers(),body:req.postData()});
              if (!res.ok) return r.fulfill({status:res.status,body:await res.text()});
              return r.abort();
            }
            return r.fallback();
          });
          if (fault === "twice") await submit(p).evaluate((b:any) => { b.click(); b.click(); });
          else await submit(p).click();
          const words = () => details(p).innerText();
          if (fault === "another window") {
            await expect.poll(words).toContain(CHANGED_ELSEWHERE);
            expect(await persisted()).toBe("Different");
            expect(await event(p).inputValue()).toBe("Payment");
            return;
          }
          if (fault === "refused" || offline) {
            await expect.poll(words).toContain(offline ? "Save not confirmed. Try again." : "Not saved. Try again.");
            expect(await words()).not.toContain("D1_ERROR");
            expect(await persisted()).toBe("Signup");
            expect(await event(p).inputValue()).toBe("Payment");
            const start = traffic.length, readFirst = offline;
            offline = false;
            await submit(p).focus(); await p.keyboard.press("Space");
            await expect.poll(persisted).toBe("Payment");
            if (readFirst) expect(traffic[start]).toBe("GET");
            expect(writes).toBe(2);
          } else {
            await expect.poll(persisted).toBe("Payment");
            if (fault === "lost answer") {
              await expect.poll(() => traffic.includes("GET") || words().then(s => s.includes("Save not confirmed."))).toBe(true);
              if (await submit(p).isEnabled({timeout:500}).catch(() => false)) await submit(p).click();
              await expect.poll(() => traffic.includes("GET")).toBe(true);
              await expect.poll(words).not.toContain("Save not confirmed.");
            }
            expect(writes, "Save → expected a single write").toBe(1);
          }
          await t.connectors(p,q); await expand(p); await change(p);
          expect(await event(p).inputValue()).toBe("Payment");
        } finally { await t.close(); }
      },90000);
    }
  });
}
