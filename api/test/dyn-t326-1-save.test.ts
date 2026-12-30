import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { afterAll, beforeAll, describe, it } from "vitest";
import { newStage } from "./helpers/dyn-t156-title";
import { settle } from "./helpers/dyn-t288-pieces";
import { answers, line, pressAndHear } from "./helpers/dyn-t308-pieces";
import { title, run } from "./helpers/dyn-t326-rows";
import { cases, equal, fresh, keysNow, link, lists, openEditor, pick, receiver, renameBox } from "./helpers/dyn-t326-destination";
import { add, field, load, place, saveValue, select, start, stored, type At, type Box } from "./helpers/dyn-t326-values";
import type { Stage, Tab, Obj } from "./helpers/t39-stage";

const screens = ["partners","name","address","variable","text","subtitle"];
const actions = ["refused","lost","other window","twice","leave","copy","offline","5xx"] as const;
type Action = typeof actions[number];
for (const [i,screen] of screens.entries()) for (const [j,width] of [390,1280].entries()) {
  describe("piece " + (37 + i * 2 + j), () => {
    let s: Stage;
    beforeAll(async () => {
      s = await newStage();
      if (i === 0) await receiver(s);
    }, 60_000);
    afterAll(async () => { await s?.close(); });
    for (const [k,action] of actions.entries()) {
      const step = "panel-" + screen + " → Save → " + action;
      it(title(k < 6 ? 22 + k : 23,width,step), () => run(step, () => trial(s,i,width,action)), 60_000);
    }
  });
}

async function trial(s: Stage, i: number, width: number, action: Action) {
  const t = cases[i === 1 ? 1 : 0]!, partner = i === 0;
  const box: Box = i === 4 ? "Text" : i === 5 ? "Subtitle" : "Title";
  const q = i < 3 ? await fresh(s,t.part) : undefined;
  const at: At = q ? {section:q.sections[0]!, quote:q.id} : await place(s);
  const path = "/sections/" + at.section;
  const mine = (method: string, url: string) => method === "PATCH" && url.endsWith(path);
  const open = async () => {
    if (!q) return start(s,width,at,box);
    const p = await openEditor(s,q,width) as Tab;
    await pick(p,t);
    return p;
  };
  const change = async (p: Tab, other = false) => {
    if (!q) return add(p,box,other ? "Today" : "Device type");
    if (partner) return link(p,t,other ? 1 : 0);
    return renameBox(p,0,other ? "other_home" : "applicant");
  };
  const draft = async (p: Tab) => {
    if (!q) return field(p,box).inputValue();
    if (partner) return lists(p).evaluateAll(es => es.map((e:any) => e.selectedOptions?.[0]?.text ?? e.querySelector("[aria-pressed=true]")?.innerText));
    return keysNow(p);
  };
  const state = () => s.db.prepare("SELECT content_json,headline_text,subheadline_text,dyn_json FROM leadgen_sections WHERE public_id=?").get(at.section);
  const p = await open();
  try {
    const before = state();
    const wire = await answers(s,p,mine, () => Response.json({error:"private_storage_detail"},{status:422}));
    // T308 installs the broken response reader on navigation.
    if (action === "lost") {
      if (q) {
        await p.reload();
        await p.locator("[data-outline-path]:visible").first().waitFor();
        await pick(p,t);
      } else await load(p,at,box);
    }
    await change(p);
    const typed = await draft(p), button = p.locator("#lg-section-save");
    if (action === "copy") {
      await saveValue(p);
      await copy(s,p,at,i,box);
      return;
    }
    if (action === "leave") {
      let warning = "";
      p.removeAllListeners("dialog");
      p.once("dialog", async d => { warning = d.type(); await d.dismiss(); });
      await p.reload({timeout:5000}).catch(() => {});
      equal("cancel leaving unsaved", warning, "beforeunload");
      equal("no silent Save", wire.asked.length, 0);
      equal("unchanged storage",state(),before);
      equal("draft after cancel",await draft(p),typed);
      return;
    }
    if (action === "other window") {
      const second = await open();
      try { await change(second,true); await saveValue(second); }
      finally { await second.context().close(); }
      const remote = state();
      await button.click();
      await settle(p);
      const all = p.getByRole("button",{name:"Save for all",exact:true});
      if (await all.isVisible()) await all.click();
      await line(p,"Changed in another window. Copy your change, reload, then save again.").first().waitFor();
      equal("second window retained",state(),remote);
      equal("first window retains draft",await draft(p),typed);
      equal("stale Save cannot succeed",wire.asked.some(r => r.status >= 200 && r.status < 300),false);
      return;
    }
    if (action === "twice") {
      wire.way = "late";
      const loaded = waitForSectionSaved(p, 15000);
      await button.dblclick();
      const all = p.getByRole("button",{name:"Save for all",exact:true});
      if (await all.isVisible()) await all.dblclick();
      await settle(p);
      wire.release();
      await loaded;
    } else if (action === "refused") {
      wire.way = "refused";
      const msg = "Not saved. Try again.";
      equal("refused Save " + msg,await pressAndHear(p,button,mine,line(p,msg)),"");
      equal("private detail",await p.getByText(/private_storage_detail/).count(),0);
      equal("unchanged",state(),before);
      equal("typed stays",await draft(p),typed);
      await saveValue(p);
    } else if (action === "lost") {
      wire.way = "lost";
      const originalPage = await p.locator("html").elementHandle();
      const msg = line(p,"Save not confirmed. Try again.");
      const saved = waitForSectionSaved(p, 15000);
      await button.click();
      const all = p.getByRole("button",{name:"Save for all",exact:true});
      await settle(p);
      if (await all.isVisible()) await all.click();
      await Promise.any([saved, msg.first().waitFor()]);
      // A successful read reloads the editor. Its Save button starts a new edit.
      if (await msg.isVisible() &&
          await originalPage!.evaluate(e => e.isConnected).catch(() => false)) await button.click();
      await saved;
      equal("lost confirmation clears",await msg.count(),0);
    } else {
      let down = true;
      const trace: string[] = [];
      await p.route(u => u.pathname.endsWith(path), async route => {
        const verb = route.request().method();
        trace.push(verb);
        if (!down) return route.fallback();
        if (action === "offline") await route.abort("failed");
        else await route.fulfill({status:503,json:{error:"private_storage_detail"}});
      });
      await button.click();
      await settle(p);
      const all = p.getByRole("button",{name:"Save for all",exact:true});
      if (await all.isVisible()) await all.click();
      const msg = line(p,"Save not confirmed. Try again.");
      await msg.first().waitFor({timeout:5000});
      equal("draft after lost connection",await draft(p),typed);
      equal("message stays",await msg.count(),1);
      trace.length = 0;
      down = false;
      await saveValue(p);
      equal("retry reads before sending",trace.slice(0,2),["GET","PATCH"]);
    }
    equal("exactly one stored Save",wire.asked.filter(r => r.status >= 200 && r.status < 300).length,1);
    if (q) {
      await p.reload();
      await p.locator("[data-outline-path]:visible").first().waitFor();
      await pick(p,t);
      if (partner) await (await import("./helpers/dyn-t326-destination")).expand(p);
      equal("reload destination",await draft(p),typed);
    } else equal("reload stored variable",stored(s,at,box),["ready:device_type"]);
  } finally { await p.context().close(); }
}

// Use the editor's part copy and the funnel's variant API on the saved section.
async function copy(s: Stage,p: Tab,at: At,i: number,box: Box) {
  const parts = () => s.stored(at.section);
  const type = i < 3 ? cases[i === 1 ? 1 : 0]!.part.type : box === "Text" ? "TextBlock" :
    box === "Title" ? "QuestionHeadline" : "Subheadline";
  const original = parts().find((n:Obj) => n.type === type)!;
  const data = (n: Obj) => i === 1 ? n.props.fields : i < 3 ? n.internal_field : n.props?.dyn?.vars;
  if (i < 3 || box === "Text") {
    if (i < 3) await pick(p,cases[i === 1 ? 1 : 0]!);
    else await select(p,box);
    await p.keyboard.press("Escape");
    const active = p.locator("[data-outline-row=part]:visible").filter({hasText: i === 1 ? /Name/i : i < 3 ? /Address/i : /Own words/}).first();
    await active.click();
    await p.keyboard.press("ControlOrMeta+d");
    await settle(p);
    await saveValue(p);
    const both = parts().filter((n:Obj) => n.type === type);
    equal("Duplicate part",both.length,2);
    equal("original stored field", data(both[0]!), data(original));
    if (i === 0 || i === 2) {
      const copied = String(data(both[1]!));
      equal("duplicate has its own address key", copied.startsWith(String(data(original)) + "_c") && copied.length > String(data(original)).length + 2, true);
    } else equal("duplicate stored field",data(both[1]!),data(original));
  }
  const quote = await s.send("GET","/quotes/" + at.quote);
  const source = quote.funnels[0].variants[0].public_id;
  const variant = await s.send("POST","/variants/" + source + "/fork",{ arm: { share_bp: 5000, start: true } });
  const id = variant.public_id ?? variant.variant?.public_id;
  equal("new arm", !!id && id !== source, true);
  // Fork returns the new arm read back with its ordered section links.
  equal("fork source", variant.forked_from, source);
  equal("A/B section", variant.sections.some((link: Obj) => link.section_public_id === at.section), true);
  if (i >= 3) equal("A/B value",stored(s,at,box),["ready:device_type"]);
  else equal("A/B field",data(parts().find((n:Obj) => n.type === type)!),data(original));
}
