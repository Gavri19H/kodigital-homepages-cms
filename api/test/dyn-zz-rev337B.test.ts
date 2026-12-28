// Reviewer 2 of T337: what the batch's own rows can't see. Never committed.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { bodyOf, N, sizeOf, withSave, type SaveRow } from "./helpers/dyn-t337-save";
import { settle } from "./helpers/dyn-t247-pieces";
import { API } from "./helpers/t39-stage";
const OUT = process.env.HOME + "/looks-d2/runs/t337/revB/";
const head = async (r: SaveRow) => String((await r.w.s.send("GET", r.section)).headline_text);
const theirSize = async (r: SaveRow, v: string) => { const x = await r.f.read(); bodyOf(x).props.cycle.size = v; await r.seed({ content_json: x.content_json }); };
const all = (r: SaveRow) => r.p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
/** Holds one method of the section back for ms; `code` answers it instead. */
const slow = async (r: SaveRow, method: string, ms: number, code = 0) => {
  const at = (u: URL) => u.pathname === API + r.section;
  const h = async (route: any) => {
    if (route.request().method() !== method) return route.fallback();
    await new Promise(x => setTimeout(x, ms));
    return code ? route.fulfill({ status: code, contentType: "application/json", body: '{"error":"words of the server"}' }) : route.fallback();
  };
  await r.p.route(at, h); return () => r.p.unroute(at, h);
};
describe.skipIf(!hasSqlite)("rev337B", () => {
  for (const width of [390, 1280]) {
    it("keys " + width, () => withSave("REV-keys", "cycle", width, async (r, t) => {
      const { p } = r; await r.choose("Small");
      await p.screenshot({ path: `${OUT}panel-changed-${width}.png` });
      const off = await slow(r, "PATCH", 1200, 400);
      const end = async (what: string) => { await p.waitForTimeout(2500); await settle(p); const f = await r.focus(); t.is(what, "Save", `${f}; off ${await r.saveButton.isDisabled()}; ${N(await r.said())}; PATCHes ${r.patches().length}`, f === "Save"); };
      await r.saveButton.focus(); await p.keyboard.press("Space"); await p.waitForTimeout(150);
      t.note("after Space on Save the hand is", await r.focus() + "; question " + await all(r).count());
      await p.screenshot({ path: `${OUT}question-${width}.png` });
      if (await all(r).count()) { await all(r).first().focus(); await p.keyboard.press("Space"); }
      await end("one Space, refused after 1.2 s");
      await p.screenshot({ path: `${OUT}refused-${width}.png` });
      const twice = async (what: string, second: () => Promise<unknown>) => {
        await r.saveButton.focus(); await p.keyboard.press("Space"); await p.waitForTimeout(150);
        if (await all(r).count()) { await all(r).first().focus(); await p.keyboard.press("Space"); }
        await p.waitForTimeout(200); await second(); await end(what);
      };
      await twice("Space twice, refused after 1.2 s", () => p.keyboard.press("Space"));
      await twice("Space, then Shift alone", () => p.keyboard.press("Shift"));
      await r.saveButton.click(); await p.waitForTimeout(150);
      if (await all(r).count()) await all(r).first().dblclick(); await end("mouse twice, refused after 1.2 s");
      await r.saveButton.click(); await p.waitForTimeout(150);
      const cancel = p.getByRole("button", { name: "Cancel", exact: true }).filter({ visible: true });
      if (await cancel.count()) { await cancel.first().focus(); await p.keyboard.press("Space"); await p.waitForTimeout(300); const f = await r.focus(); t.is("Cancel by Space", "Save", f); }
      else t.note("Cancel", "no question was asked");
      await off();
    }), 150_000);

    it("lost " + width, () => withSave("REV-lost", "cycle", width, async (r, t) => {
      const lose = async (v: string, fault: "lost" | "500" = "lost") => { await r.seed(r.body); await r.seed({ headline_text: "Ours" }); await r.reload(); await r.choose(v); r.fault = fault; await r.hit(); r.fault = ""; };
      const done = async (sent: string) => `stored ${await r.stored()}, headline ${await head(r)}, shown ${await r.shown()}, says ${N(await r.said())}, ${sent}`;
      const judge = async (what: string, size: string, headline: string, sent: string) => t.is(what, `${size}, ${headline}`, await done(sent), await r.stored() === size && await head(r) === headline);
      await lose("Small"); await r.choose("Medium"); await judge("lost, another pick, Save", "Medium", "Ours", await r.hit());
      await lose("Small"); await r.choose("Large"); await judge("lost, back to the first size, Save", "Large", "Ours", await r.hit());
      await lose("Small"); await r.seed({ headline_text: "Theirs" }); await judge("lost, their headline, Save", "Small", "Theirs", await r.hit());
      await lose("Small"); await r.seed({ headline_text: "Theirs" }); await r.choose("Medium");
      let sent = await r.hit(), now = await r.stored(), saw = await done(sent);
      t.is("lost, their headline, another pick: theirs kept, ours stored or told", "Theirs", saw, await head(r) === "Theirs" && (now === "Medium" || /another window|reload/i.test(saw)));
      await lose("Small"); await theirSize(r, "medium"); sent = await r.hit(); saw = await done(sent);
      t.is("lost, they changed the same size: told, theirs kept", "Medium told", saw, await r.stored() === "Medium" && /another window|reload/i.test(saw));
      await lose("Small", "500"); await theirSize(r, "medium"); sent = await r.hit(); saw = await done(sent);
      t.is("500, they changed the same size: told, theirs kept", "Medium told", saw, await r.stored() === "Medium" && /another window|reload/i.test(saw));
      await lose("Small", "500"); await r.seed({ headline_text: "Theirs" }); await judge("500, their headline, Save", "Small", "Theirs", await r.hit());
      for (const code of [401, 404]) {
        await lose("Small"); const off = await slow(r, "GET", 0, code); sent = await r.hit(); saw = await done(sent); await off();
        t.note(`lost, the reading answers ${code}`, saw, "SEEN"); await judge(`lost, reading ${code}, then Save`, "Small", "Ours", await r.hit());
      }
      // The line is bad: the reading takes 2 s and the operator goes on picking.
      await lose("Small"); const off = await slow(r, "GET", 2000), was = r.p.url();
      await r.saveButton.click(); await r.p.waitForTimeout(150); if (await all(r).count()) await all(r).first().click();
      await r.p.waitForTimeout(500); await r.choose("Medium").catch(e => t.note("pick while it reads", String(e).slice(0, 150), "SEEN"));
      await r.p.waitForTimeout(4000); await off();
      if (!await r.control.count()) await r.open();
      saw = await done(r.log.slice(-6).map(x => x.method + " " + x.status).join(" > "));
      t.is("picked while it reads: Medium is still picked, or stored", "Medium", saw + (was === r.p.url() ? "" : " page moved"), await r.shown() === "Medium");
    }), 280_000);
  }
});
