import { describe, it, expect } from "vitest";
import { go, next, openStage, until, words } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
import { judge, picture } from "./helpers/cms-design";

// dyn-l7-tab's library and trigger choices, dyn-l7-condition's typed answer,
// mounted through the full editor as in dyn-t454-1-popups.
for (const [i, width] of [390, 1280].entries()) describe("piece " + (2 + i), () => {
  it(`T467.1-24 P10:R7-424 add, save and reopen all Pop-ups triggers ${width}`, async () => {
    const s = await openStage();
    let action = "open Pop-ups";
    try {
      const first = await s.section("Membership", [{ type: "ButtonAnswerGroup", question_id: "member",
        question_key: "membership", internal_field: "membership_status", answer_type: "enum",
        props: { label: "Are you already a member?" }, choices: [
          { value: "new", label: "New visitor" }, { value: "member", label: "Already a member" },
        ] }, next()]);
      const popup = await s.section("Membership details", [words("Your plan"), next()], { display_mode: "popup" });
      const f = await s.funnel("Membership", first, [await s.section("End", [words("Thanks"), next(2)])]);
      const id = s.rowId("leadgen_quotes", f.id);
      s.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (?,?,?)")
        .run(id, "variables", JSON.stringify({ v: 1, samples: {}, calcs: [], timers: ["offer", "second"].map(id =>
          ({ id, label: id + " deadline", seconds: 60, start: "offer" })) }));
      const stored = () => {
        const row = s.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area='popups' AND quote_id=?").get(id) as { json: string } | undefined;
        return row ? JSON.parse(row.json).rules : [];
      };
      const p = await s.open(width, 900);
      const root = p.locator("[data-l7-quote]");
      const add = root.locator("[data-l7-add]"), save = root.locator("[data-l7-save]");
      const status = root.locator("[data-l7-status]"), rules = root.locator("[data-l7-rule]");
      const open = async () => {
        await go(p, f.edit);
        await until(p, add, () => openPlace(p, "dyn-popups"));
        await root.locator("[data-l7-add]:enabled").waitFor();
      };
      await open();
      const triggers = [
        { kind: "after_answer", question: "membership", value: "member" },
        { kind: "leave" }, { kind: "leave_pointer" }, { kind: "back_press" },
        { kind: "time_on_screen", seconds: 37 }, { kind: "timer_end", timer: "timer:second" },
        { kind: "condition", condition: { when: "membership_status", op: "eq", value: "member" } },
        { kind: "manual" },
      ];
      const box = p.locator("#lg-l7-cond");
      for (const { kind } of triggers) {
        action = "add " + kind;
        await add.click();
        const row = rules.last();
        await row.locator('[name="popup"]').selectOption(popup);
        await row.locator('[name="kind"]').selectOption(kind);
        if (kind === "after_answer") {
          await row.locator('[name="question"]').selectOption("membership");
          await row.locator('[name="value"]').selectOption({ label: "Already a member" });
        }
        if (kind === "time_on_screen") await row.locator('[name="seconds"]').fill("37");
        if (kind === "timer_end") {
          const timer = row.locator('[name="timer"]');
          await timer.selectOption("timer:second");
          const options = await timer.locator("option").evaluateAll((els: any[]) => els.map(e => e.value).filter(Boolean));
          expect.soft(options.sort(), "timer picker must only list Values timers").toEqual(["timer:offer", "timer:second"]);
        }
        if (kind === "condition") {
          if (!await box.locator(".lg-rb-field").count()) await box.getByRole("button", { name: /add condition/i }).click();
          await box.locator(".lg-rb-field").selectOption("membership_status");
          await box.locator(".lg-rb-op").selectOption("eq");
          await box.locator(".lg-rb-answer").selectOption({ label: "Already a member" });
          await box.locator("[data-l7-cond-done]").click();
        }
      }
      const expected = triggers.map(trigger => ({ trigger, popup }));
      const pattern = "**/dyn/l7/settings?*";
      const press = async () => {
        await save.click();
        await root.locator('[data-l7-save]:not([aria-busy="true"])').waitFor();
        return (await status.innerText()).trim();
      };
      action = "refuse Save";
      await p.route(pattern, r => r.fulfill({ status: 422, json: { issues: [{ message: "INTERNAL_SQL" }] } }), { times: 1 });
      expect.soft(await press(), action).toBe("Not saved. Try again.");
      expect.soft(stored(), action).toEqual([]);
      expect.soft(await rules.count(), action + " keeps draft").toBe(8);
      action = "retry Save";
      expect(await press(), action).toBe("Saved");
      const put = p.sent.filter(x => x.method === "PUT" && x.path.includes("/dyn/l7/settings")).at(-1)!;
      expect(put.status, action).toBe(200);
      expect(JSON.parse(put.body).rules, "submitted triggers").toMatchObject(expected);
      expect(stored(), "persisted rules").toEqual(JSON.parse(put.body).rules);
      action = "reopen saved rules";
      await open();
      for (const [j, trigger] of triggers.entries()) {
        const row = rules.nth(j);
        expect.soft(await row.locator('[name="popup"]').inputValue(), trigger.kind).toBe(popup);
        expect.soft(await row.locator('[name="kind"]').inputValue(), trigger.kind).toBe(trigger.kind);
        if (trigger.question) {
          expect(await row.locator('[name="question"]').inputValue()).toBe(trigger.question);
          expect(await row.locator('[name="value"] option:checked').innerText()).toBe("Already a member");
        }
        if (trigger.timer) {
          await row.locator("[data-l7-trigger-set]").click();
          expect(await row.locator('[name="timer"]').inputValue()).toBe(trigger.timer);
        }
        if (trigger.condition) {
          await row.locator("[data-l7-trigger-set]").click();
          expect(await box.locator(".lg-rb-field").inputValue()).toBe(trigger.condition.when);
          expect(await box.locator(".lg-rb-op").inputValue()).toBe("eq");
          expect(await box.locator(".lg-rb-answer option:checked").innerText()).toBe("Already a member");
          await box.locator("[data-l7-cond-done]").click();
        }
      }
      const seconds = rules.locator('[name="seconds"]');
      expect(await seconds.inputValue()).toBe("37");
      await picture(p, "t467-rules-" + width);
      expect.soft(await judge(p, { root: "[data-l7-quote]" })).toEqual([]);
      for (const fault of ["offline", "503", "lost"]) {
        action = "Save " + fault;
        const value = { offline: 38, "503": 39, lost: 40 }[fault]!;
        await seconds.fill(String(value));
        const seen: string[] = [];
        let down = true;
        await p.route(pattern, async r => {
          const req = r.request(), u = new URL(req.url());
          seen.push(req.method());
          if (!down || (fault === "lost" && req.method() === "GET")) return r.fallback();
          if (fault === "503") return r.fulfill({ status: 503, body: "INTERNAL_SQL" });
          if (fault === "lost") await s.ask(u.pathname + u.search, { method: "PUT", headers: req.headers(), body: req.postData() });
          await r.abort();
        });
        const message = await press();
        down = false;
        if (fault !== "lost") {
          expect.soft(message, action).toBe("Save not confirmed. Try again.");
          expect.soft(await seconds.inputValue(), action).toBe(String(value));
          await press();
          expect.soft(seen, "second Save reads before writing").toEqual(["PUT", "GET", "GET", "PUT"]);
        } else {
          expect.soft(seen, "confirm lost reply without duplicate write").toEqual(["PUT", "GET"]);
          expect.soft(message, action).not.toMatch(/try again|not confirmed/i);
        }
        expect.soft(stored()[4]?.trigger.seconds, action).toBe(value);
        await p.unroute(pattern);
      }
    } catch (error) {
      throw new Error(action + " expected working rule controls and persisted choices, saw " + String(error).replace(/\s+/g, " ").slice(0, 450));
    } finally { await s.close(); s.db.close(); }
  }, 60_000);
});
