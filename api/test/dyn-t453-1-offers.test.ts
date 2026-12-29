import { describe, it, beforeAll, afterAll } from "vitest";
import { page, question, answer, UNREAD, UNSURE, spots, redLine, REFUSED } from "./helpers/dyn-t305";
import { inRow, until as waitForRule, world } from "./helpers/dyn-t249";
import { rest } from "./helpers/dyn-t257";
import { middle } from "./helpers/dyn-t285";
import { check, measure } from "./helpers/dyn-t453-screen";
import { design } from "./helpers/dyn-t229-design";
import { noteWindows, answer as respond } from "./helpers/dyn-t229-question";
import { EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { click, typeOver, until } from "./helpers/dyn-t03-rows";

const T = { timeout: 120_000 };
describe("piece 5", () => {
  for (const width of [390,1280]) {
    const title = "T453.1-12 S0:OFFER-RULES-WAIT-REST ";
    it(title + "overlap " + width, T, () => check("Delete Winter then No renters", async issues => {
      const w = await world({ full: true });
      try {
        const o = await page(w,width), { p } = o;
        await o.byHand();
        const first = inRow(p,"Winter","Delete"), second = inRow(p,"No renters","Delete");
        await middle(first);
        const other = await second.elementHandle({ timeout: 3000 });
        await first.click();
        const q = await question(p,"Winter",0);
        if (q.how !== "page") throw new Error("expected Winter CMS question, saw " + q.how);
        await other!.evaluate((el: any) => el.click());
        await p.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
        const dialogs = p.locator("dialog[open]");
        if (await dialogs.count() !== 1 || !/Winter/.test(await dialogs.first().innerText()))
          issues.push("saw " + JSON.stringify(await dialogs.allInnerTexts()) + ", expected only Winter");
        else {
          issues.push(...await design(p, "t453-rule", width, { root: "dialog[open]" }));
          await answer(p,"no").click();
        }
        if (o.h.writes().length) issues.push("Cancel wrote a rule");
      } finally { await w.close(); }
    }));
    it(title + "failed read " + width, T, () => check("Disable offline, then Disable another rule", async issues => {
      const w = await world({full:true});
      try {
        const o = await page(w,width), {p} = o;
        await o.byHand();
        o.net.down = true;
        await inRow(p,"Winter","Disable").click();
        await rest(o.h,4000);
        o.net.down = false;
        o.net.way = "held";
        try {
          await inRow(p,"No renters","Disable").click();
          if (!await waitForRule(p, () => o.net.waiting.length, Boolean, 4000)) throw new Error("second rule never sent");
          if ((await spots(p, UNREAD)).length) issues.push("saw " + UNREAD + " during the second write, expected no stale error");
        } finally { o.net.release(); }
        await rest(o.h,4000);
        if (w.one(w.renters)?.status !== "disabled") issues.push("No renters still enabled after success");
      } finally { await w.close(); }
    }));
    it(title + "same-name rules " + width, T, () => check("Duplicate one twin offline, copy the other, retry the first", async bad => {
      const w = await world({full:true});
      try {
        const db = w.s.db;
        db.prepare("UPDATE leadgen_funnel_rules SET rule_name = 'Winter' WHERE public_id = ?").run(w.renters);
        const o = await page(w,width), {p} = o;
        await o.byHand();
        const count = () => db.prepare("SELECT public_id FROM leadgen_funnel_rules").all().length;
        const initial = count();
        const copies = inRow(p,"Winter","Duplicate");
        if (await copies.count() !== 2) throw new Error("expected two distinct Winter rules");
        o.net.way = "dropped";
        await copies.first().click();
        await rest(o.h,4000);
        o.net.way = "right";
        await copies.nth(1).click();
        await rest(o.h,4000);
        if (count() !== initial+1) bad.push("the other twin did not get exactly one copy");
        await copies.first().click();
        await rest(o.h,4000);
        if (count() !== initial+2) bad.push("saw " + (count()-initial) + " new rules, expected a copy of each twin");
      } finally { await w.close(); }
    }));
    for (const way of ["refused","lost","dropped"] as const) it(title + way + " " + width, T, () => check("Duplicate Winter twice, " + way, async bad => {
      const w = await world({full:true});
      try {
        const o = await page(w,width), {p} = o;
        await o.byHand();
        const count = () => w.s.db.prepare("SELECT public_id FROM leadgen_funnel_rules").all().length;
        const before = count(), n = o.h.writes().length;
        o.net.way = way;
        const duplicate = inRow(p,"Winter","Duplicate");
        await duplicate.evaluate((el: any) => { el.click(); el.click(); });
        await rest(o.h,4000);
        if (o.h.writes().length !== n + 1) bad.push("sent " + (o.h.writes().length-n) + ", expected one write");
        if (count() !== before + Number(way === "lost")) bad.push("unexpected stored copy count " + (count()-before));
        if (way === "lost") {
          if ((await spots(p,UNSURE)).length) bad.push("stored copy still says " + UNSURE);
        } else {
          bad.push(...await redLine(p, way === "refused" ? REFUSED : UNSURE, 2500));
          o.net.way = "right";
          await duplicate.click();
          await rest(o.h,4000);
          if (count() !== before + 1) bad.push("retry left " + (count()-before) + " copies, expected one");
        }
      } finally { await w.close(); }
    }));
  }
});

let kit: Awaited<ReturnType<typeof openKit>>;
interface Set { offer: string; auction: string }
let made = 0;
async function set(): Promise<Set> {
  const n = ++made;
  const q = await kit.quote(`Boxes ${n}`, [{ headline: "One", parts: [{ type: "TextBlock", question_id: "x", props: { role: "body", text: "One" } }, { type: "ContinueButton", question_id: "y", props: { label: "Continue" } }] }]);
  const offer = String((await kit.send("POST", "/offers", { offer_name: `Boxed ${n}`, provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpc",
    bid_source: "static", calls_provider_api: 0, cap_enabled: 0, placements: ["p1"], static_bid_value: 1, static_bid_currency: "USD", static_order: 2 })).public_id);
  await kit.send("PATCH", `/offers/${offer}`, { cap_timezone: "UTC", cap_count_by: "clicks", region_rules: [{ dimension: "state", action: "exclude", values: ["CA"], priority: 7, enabled: true }] });
  const quote = kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id) as Obj;
  const auction = String((await kit.send("POST", "/auctions", { auction_name: `Boxed ${n}`, quote_id: quote.id })).public_id);
  await kit.send("PUT", `/auctions/${auction}/offers`, { offers: [{ offer_placement_id: (await kit.send("GET", `/offers/${offer}`)).placements[0].id, static_order: 2, enabled: true }] });
  return { offer, auction };
}
describe("piece 6", () => {
  beforeAll(async () => { kit = await openKit(); }, T.timeout);
  afterAll(async () => { await kit?.close(); });
  for (const width of [390,1280]) describe(String(width), () => {
    let p: Awaited<ReturnType<typeof kit.open>>, s: Set;
    const priority = () => p.locator("[data-rule-field=priority]:visible").first();
    async function openRegion() {
      await p.goto(EDITOR + "/admin/leadgen/offers/" + s.offer + "/edit");
      await until(p,priority(),() => click(p,'[data-insp-tab-btn="Who can get it"]'));
    }
    beforeAll(async () => {
      s = await set();
      p = await kit.open(width,1000);
      noteWindows(p);
      await openRegion();
    }, T.timeout);
    afterAll(async () => { await p?.context().close(); });
    it("T453.2-19 S0:REGION-RULE-REFUSED-THRICE " + width, T, () => check("Priority 1.5 › Save", async bad => {
      await typeOver(p,priority(),"1.5");
      await click(p,"[data-insp-host-save]");
      const error = p.getByText(/whole number|integer|0 or (higher|more)|1 or (higher|more)/i).filter({visible:true});
      await error.first().waitFor({timeout:4000});
      const words = await error.allInnerTexts();
      if (words.length !== 1) bad.push("saw " + JSON.stringify(words) + ", expected one refusal");
      const a = await priority().boundingBox(), b = await error.first().boundingBox();
      if (!a || !b || b.y < a.y + a.height - 1 || b.y > a.y + a.height + 12 || b.x > a.x + a.width || b.x + b.width < a.x)
        bad.push("refusal at " + JSON.stringify(b) + ", expected just under " + JSON.stringify(a));
      const style = await error.first().evaluate((el: any) => {
        const { getComputedStyle } = el.ownerDocument.defaultView;
        el.setAttribute("data-t453-error","");
        const c = getComputedStyle(el);
        return [c.color,c.fontSize,c.fontWeight,c.backgroundColor].join("/");
      });
      if (style !== "rgb(192, 57, 43)/11.5px/600/rgba(0, 0, 0, 0)") bad.push("saw " + style + ", expected CMS red 11.5/600 without fill");
      if (await priority().inputValue() !== "1.5") bad.push("refused value lost");
      bad.push(...await design(p,"t453-region",width,{root:"[data-t453-error]"}));
      await typeOver(p,priority(),"2");
      await click(p,"[data-insp-host-save]");
      await p.waitForTimeout(2000);
      await openRegion();
      if (await priority().inputValue() !== "2") bad.push("saved 2 did not survive reload");
    }));
    it("T453.2-22 S0:GREEN-MESSAGE-COVERS " + width, T, () => check("Show success over Who can get it", async bad => {
      await priority().scrollIntoViewIfNeeded();
      await p.evaluate("showToast('Changes saved', 'success')");
      const toast = p.getByText("Changes saved",{exact:true}).filter({visible:true}).first();
      await toast.waitFor({timeout:2000});
      await p.waitForTimeout(350);
      const seen = await toast.evaluate((el: any) => {
        const { getComputedStyle, innerWidth, innerHeight, document } = el.ownerDocument.defaultView;
        const box = el.closest(".toast") || el;
        box.setAttribute("data-t453-success","");
        const rect = box.getBoundingClientRect();
        const light = (color:string) => {
          const rgb = color.match(/\d+/g)!.slice(0,3).map(v => Number(v)/255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
          return .2126*rgb[0]! + .7152*rgb[1]! + .0722*rgb[2]! + .05;
        };
        let parent = el;
        while (parent && getComputedStyle(parent).backgroundColor === "rgba(0, 0, 0, 0)") parent = parent.parentElement;
        const r = light(getComputedStyle(el).color) / light(parent ? getComputedStyle(parent).backgroundColor : "rgb(255,255,255)");
        const covered = Array.from<any>(document.querySelectorAll("button,label,input,select,textarea,a,summary,[role=switch]")).filter(e => {
          if (box.contains(e) || e.contains(box) || !e.checkVisibility()) return false;
          const b = e.getBoundingClientRect();
          return b.width && b.height && b.right>rect.left && b.left<rect.right && b.bottom>rect.top && b.top<rect.bottom;
        }).map(e => (e.textContent || e.outerHTML).slice(0,50));
        return {contrast:Math.max(r,1/r), covered, outside:rect.right>innerWidth || rect.bottom>innerHeight || rect.left<0 || rect.top<0};
      });
      if (seen.contrast < 4.5 || seen.covered.length || seen.outside) bad.push(JSON.stringify(seen) + ", expected 4.5:1 or better and no overlap or clipping");
      bad.push(...await design(p,"t453-success",width,{root:"[data-t453-success]"}));
    }));
    for (const mode of ["refused","offline","elsewhere"] as const) it("T453.2-19 S0:REGION-RULE-REFUSED-THRICE " + mode + " " + width,T, () => check("Priority 9 › Save twice " + mode, async bad => {
      const url = (u:{pathname:string}) => u.pathname.endsWith("/offers/" + s.offer);
      const log: string[] = [];
      let fail = true;
      await p.route(url, route => {
        const method = route.request().method();
        log.push(method);
        if (!fail) return route.fallback();
        if (mode === "offline") return route.abort("internetdisconnected");
        if (method === "GET") return route.fallback();
        return route.fulfill({ status:mode === "elsewhere" ? 412 : 422, json:{error:"private server detail"} });
      });
      try {
        await typeOver(p,priority(),"9");
        await p.locator("[data-insp-host-save]").evaluate((el:any) => { el.click(); el.click(); });
        const line = mode === "offline" ? "Save not confirmed. Try again." : mode === "elsewhere" ? "Changed in another window. Copy your change, reload, then save again." : "Not saved. Try again.";
        const message = p.getByText(line,{exact:true}).filter({visible:true});
        await message.first().waitFor({timeout:4000}).catch(() => {});
        if (await message.count() !== 1 || await p.getByText("private server detail").filter({visible:true}).count())
          bad.push("saw " + JSON.stringify(await p.locator('[role=alert]:visible').allInnerTexts()) + ", expected only " + line);
        if (await priority().inputValue() !== "9") bad.push("typed priority lost");
        if (log.filter(m => m !== "GET").length !== 1) bad.push("double press sent " + log + ", expected one write");
        fail = false;
        if (mode !== "elsewhere") {
          log.length = 0;
          await click(p,"[data-insp-host-save]");
          await p.waitForTimeout(2000);
          if (mode === "offline" && log[0] !== "GET") bad.push("retry " + log + ", expected read first");
          if (log.filter(m => m !== "GET").length !== 1) bad.push("retry sent " + log + ", expected one write");
          await openRegion();
          if (await priority().inputValue() !== "9") bad.push("retry did not store Priority 9");
        }
      } finally {
        await p.unroute(url);
        await kit.send("PATCH","/offers/"+s.offer,{region_rules:[{dimension:"state",action:"exclude",values:["CA"],priority:7,enabled:true}]});
        await openRegion();
      }
    }));
    it("T453.1-9 S0:ASK-OFFERS " + width, T, () => check("Change Priority and close", async bad => {
      await typeOver(p,priority(),"8");
      const back = p.getByRole("link",{name:/^Back|^Offers|^‹/}).or(p.getByRole("button",{name:/^Back|^‹/})).filter({visible:true}).first();
      await back.click({timeout:4000});
      if (await measure(p,"discard",width,bad)) {
        bad.push(await respond(p,"Cancel"));
        if (await priority().inputValue() !== "8") bad.push("Cancel lost Priority 8");
      }
    }));
  });
});
