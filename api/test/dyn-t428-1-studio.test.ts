import { describe, it } from "vitest";
import { SEC, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { approved, diff, operator, section, studio } from "./helpers/dyn-t428-copy";
import { report } from "./helpers/dyn-t428-screen";
import { having } from "./helpers/dyn-look-s6-dom";

describe("piece 3", () => {
  it("T428.2-6 P08:HO-105", async () => {
    const db = seed(), oracle = seed(), faults: string[] = [];
    try {
      const before = storedState(db);
      const panel = await studio(db);
      const original = await panel.preview("before"), edited = await panel.preview("after");
      if (panel.writes().length || diff(db, before).length) faults.push("stored before Save");
      if (having(panel.root, "data-copy-rule").length !== 3 || having(panel.root, "data-copy-exception").length !== 5)
        faults.push("expected three rules and five exceptions, saw " + panel.message());
      if (!original || original.components[1].look || edited?.components[1].look?.headline?.["text.size"] !== 20)
        faults.push("expected second heading unchanged Before and 20 After");
      const result = await operator(oracle);
      if (!result.ok || result.sent !== 6) faults.push("operator expected six applied records, saw " + result.sent);
      await panel.save(undefined, true);
      const changed = diff(db, storedState(oracle, { versions: false }), false);
      if (changed.length) faults.push("differs from apply-proposal in " + changed);
      if (!panel.writes().length) faults.push("expected a write on Save");
      // Read a fresh copy of the saved part in a second version, with its own section id.
      const copyId = "lgs_" + "92".padStart(26, "0");
      db.prepare(`INSERT INTO leadgen_sections(id, public_id, section_name, activity, vertical, headline_text, content_json)
        SELECT 92, ?, section_name, activity, vertical, headline_text, content_json FROM leadgen_sections WHERE id=61`).run(copyId);
      db.prepare(`INSERT INTO leadgen_funnel_variants(id,public_id,funnel_id,variant_label,traffic_allocation_bp)
        VALUES(92,?,61,'B',0)`).run("lgn_" + "92".padStart(26, "0"));
      db.prepare("INSERT INTO leadgen_funnel_variant_sections(variant_id,section_id,position) VALUES(92,92,0)").run();
      const read = await routerFetch(db)(ADMIN + "/api/admin/leadgen/sections/" + copyId);
      const copied = await read.json() as { content_json: any };
      const value = typeof copied.content_json === "string" ? JSON.parse(copied.content_json) : copied.content_json;
      if (value?.components?.[1]?.look?.headline?.["text.size"] !== 20) faults.push("copied part in version B lost the second heading size");
      report("Import → Before → After → Save twice", faults);
    } finally { db.close(); oracle.close(); }
  });

  for (const failure of ["refused", "offline", "server", "lost", "late"] as const)
    it("T428.2-7 P08:SS-S6-09 " + failure, async () => {
      const db = seed(), oracle = seed(), faults: string[] = [];
      try {
        const panel = await studio(db);
        await panel.preview("after");
        if (failure === "late") {
          const other = approved();
          other.theme = {};
          other.parts = other.parts.filter(x => x.section === SEC.c);
          other.parts[0]!.value = "right";
          other.counts.rules = other.counts.themeKeys = 0;
          other.counts.exceptions = other.counts.partKeys = 1;
          if (!(await operator(db, other)).ok) throw new Error("Second window Save failed before the conflict");
        }
        const before = storedState(db);
        await panel.save(failure, true);
        const line = panel.status();
        if (failure !== "late" && panel.writes().length !== 1) faults.push("expected one atomic Save after two presses, saw " + panel.writes().length);
        if (failure !== "lost" && diff(db, before).length) faults.push("expected no partial save, changed " + diff(db, before));
        if (failure === "late") {
          if (!/changed|reload|another|out of date/i.test(line)) faults.push("expected stale warning, saw " + line);
        } else {
          const expected = failure === "refused" ? "Not saved. Try again." : "Save not confirmed. Try again.";
          if (line !== expected) faults.push("saw " + line + " expected " + expected);
          if (!(await operator(oracle)).ok) throw new Error("Operator failed to save reference");
          const saved = storedState(oracle, { versions: false });
          if (failure === "lost" && diff(db, saved, false).length) faults.push("lost answer left only part of proposal");
          const n = panel.events.length;
          await panel.save();
          const retry = panel.events.slice(n);
          if (failure !== "refused" && !retry[0]?.startsWith("read ")) faults.push("expected read first, saw " + retry[0]);
          if (retry.filter(s => s.startsWith("write ")).length !== (failure === "lost" ? 0 : 1))
            faults.push("expected only missing write on retry, saw " + retry);
          if (diff(db, saved, false).length || panel.status().includes("Try again")) faults.push("retry failed to reconcile " + diff(db, saved, false));
        }
        report("Save twice with " + failure + " then recover", faults);
      } finally { db.close(); oracle.close(); }
    });
});

import { ADMIN, FUNNEL, routerFetch } from "./helpers/dyn-look-s6-apply";

describe("piece 4", () => {
  it("T428.2-11 P08:ST-117", async () => {
    const db = seed(), faults: string[] = [];
    try {
      const original = storedState(db);
      const res = await routerFetch(db)(ADMIN + "/api/admin/leadgen/funnels/" + FUNNEL + "/duplicate",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!res.ok) throw new Error("Duplicate returned " + res.status + " expected a saved funnel");
      const target = String(storedState(db).funnels[1]!.public_id);
      // A duplicated layout may share its old sections. Give its copies
      // independent identities in reverse id order, keeping screen order.
      const ids = [83, 82, 81].map(n => "lgs_" + String(n).padStart(26, "0"));
      const variant = (db.prepare("SELECT id FROM leadgen_funnel_variants WHERE funnel_id<>61").get() as {id:number}).id;
      for (const [i, key] of ids.entries()) {
        db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
          SELECT ?, ?, section_name, activity, vertical, headline_text, content_json FROM leadgen_sections WHERE id=?`).run(83-i,key,61+i);
        db.prepare("UPDATE leadgen_funnel_variant_sections SET section_id=? WHERE variant_id=? AND position=?").run(83-i,variant,i);
      }
      const panel = await studio(db, approved(), ids[0]!, target);
      const preview = await panel.preview("after");
      const sizes = (c: any) => c?.components.map((x: any) => x.look?.headline?.["text.size"]).join(",");
      if (sizes(preview) !== "24,20") faults.push("preview saw " + sizes(preview) + " expected 24,20");
      await panel.save();
      if (sizes(section(db, ids[0]!)) !== "24,20" ||
          section(db, ids[1]!).components[0].look?.headline?.["text.weight"] !== 700 ||
          section(db, ids[2]!).components[0].look?.headline?.["text.align"] !== "center")
        faults.push("expected 24,20 then 700 then center on the copy, saw " + panel.status());
      const touched = diff(db, original);
      if (touched.length) faults.push("source changed " + touched);
      report("Duplicate → After → Save in screen and part order", faults);
    } finally { db.close(); }
  });
});
