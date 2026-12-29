import "../src/admin/router";
import { phaseKeys, checkOf } from "../scripts/dyn-look/check7";
import { openKit } from "./helpers/t02-nothing-lost";
import { next } from "./helpers/dyn-look-editor-page";
import { sample, samples, names, line } from "./helpers/dyn-t431-states";
import { describe, expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { ROLES } from "../src/public/leadgen/look/roles";
import { validateLook } from "../src/public/leadgen/look/shape";

const offered = (role: string, key: string) =>
  lookPanelRole(role).tabs.some(tab => tab.keys.some(item => item.key === key));

describe("piece 1", () => {
  it("T431.1-2 P04:ST-147 foldout and pinned bar", () => {
    for (const [role, key] of [["group_box", "state.open.fill"], ["pinned_bar", "state.stuck.fill"]] as const)
      expect.soft(offered(role, key), `Open ${role} states, expected ${key} offered`).toBe(true);
  });

  it("T431.1-3 P04:ST-151 group and dropdown", () => {
    for (const role of ["group_box", "input"])
      expect.soft(offered(role, "state.open.fill"), `Open ${role} states, expected Open fill`).toBe(true);
  });

  for (const [id, role, key] of [[2, "pinned_bar", "state.stuck.fill"], [3, "group_box", "state.open.fill"], [3, "input", "state.open.fill"]] as const) {
    it(`T431.1-${id} ${names[id]} Check 7 ${role}`, () => {
      const def = ROLES.find(r => r.id === role)!;
      expect(phaseKeys(def).keys.includes(key) && !!checkOf(key), `Check 7 ${role}, expected ${key} in readings`).toBe(true);
    });
  }
  it("T431.1-4 P04:OM-10 picture press", () => {
    for (const key of ["state.pressed.filter", "state.pressed.time_ms"])
      expect.soft(offered("answer_picture", key), `Press picture, expected ${key} offered`).toBe(true);
  });

  const tick = "state.picked.tick";
  const target = (role: string, part: string) => {
  const def = ROLES.find(r => r.id === role)!;
  expect.soft(def.elements.some(e => e.part === part && !!e.tick),
    `Pick ${part}, expected a drawable ${role} tick`).toBe(true);
  expect.soft(offered(role, tick), `Open ${role}, expected picked tick`).toBe(true);
  expect.soft(phaseKeys(def).keys.includes(tick), `Check 7 on ${role}, expected picked tick measured`).toBe(true);
};

  it("T431.1-1 P06:NT-05 checked box", () => target("answer_tick", "part-tick-box"));
  it("T431.1-7 fault:B165 picked unit", () => {
    for (const part of ["number", "choice", "picture-answers", "multi-select"]) target("unit_switch", "part-" + part);
  });
  it("T431.1-6 P05:OM2-05 only drawable ticks", () => {
    target("answer_card", "part-picture-answers");
    const extra = ROLES.filter(r => offered(r.id, tick) && !r.elements.some(e => e.tick)).map(r => r.id);
    expect.soft(extra.join(", "), "Open picked mark, expected no offers without tick targets").toBe("");
    const card = ROLES.find(r => r.id === "answer_card")!;
    // Remove the renderer's label without changing its offer. Check 7 must still try the key or report the fault.
    const broken = { ...card, elements: card.elements.map(({ tick: _, ...e }) => e) };
    let result: string;
    try { result = phaseKeys(broken).keys.includes(tick) ? "measured" : "silently omitted"; }
    catch (error) { result = String(error); }
    expect(result, "Remove picked tick label, expected measurement or explicit tick error").toMatch(/measured|tick/i);
  });
  it("T431.1-5 P04:ST-153 nine state effect controls", () => {
    const absent: string[] = [];
    for (const pair of ["answer_card.picked", "answer_card.hover", "button.pressed", "button.hover",
      "button.off", "input.wrong", "unit_switch.picked", "answer_tick.picked", "group_box.open"]) {
      const [role, state] = pair.split(".") as [string, string];
      const key = "state." + state + ".effect";
      const control = lookPanelRole(role).tabs.flatMap(t => t.keys).find(k => k.key === key)?.control;
      if (control?.kind !== "select" || !["none", "pop", "glow", "tick", "shake", "pulse", "zoom"].every(v => control.options.includes(v)))
        absent.push(pair);
    }
    expect(absent.join(", "), "Open States, expected effect choices on all nine").toBe("");
  });
  it("T431.1-8 P04:OM-16 wrong answer", () => {
    const missing = ["answer_card", "answer_text", "answer_picture", "answer_tick", "answer_list"]
      .filter(role => !offered(role, "state.wrong.fill"));
    expect(missing.join(", "), "Open wrong answer, expected fill on every answer role").toBe("");
  });
  it("T431.1-4 P04:OM-10 store and measure inversion", () => {
    const key = "state.pressed.filter";
    const issues = validateLook({ answer_picture: { [key]: "invert", "state.pressed.time_ms": 300 } }, "part");
    expect.soft(issues.length, "Store 300 ms inversion, expected accepted").toBe(0);
    expect(checkOf(key), "Check 7 after press, expected a filter reading").toBeDefined();
  });
});

describe("piece 4", () => {
  const entries: Record<string, string> = { group_box: "foldout", input: "dropdown", unit_switch: "number", answer_tick: "tick-box" };
  for (const [n, role, values] of samples) {
    it(`T431.1-${n} ${names[n]} ${role} section Save and A/B`, async () => {
      const kit = await openKit({ seedOffers: false });
      try {
        const node = sample(role === "pinned_bar" ? "foldout" : entries[role] ?? "picture-answers");
        if (role === "pinned_bar") {
          node.props = { dyn: { stick: { to: "top" } } };
        }
        const q = await kit.quote("States", [{ headline: "Choose", parts: [node, next()] }]);
        const section = q.sections[0]!;
        await kit.send("PATCH", "/sections/" + section, { content_json: { components: [{ ...node, look: { [role]: values } }, next()] } });
        const fork = await kit.send("POST", "/variants/" + q.variant + "/fork", { arm: { start: true, share_bp: 0 } });
        const slot = kit.database.prepare("SELECT s.public_id id FROM leadgen_sections s JOIN leadgen_funnel_variant_sections l ON l.section_id=s.id JOIN leadgen_funnel_variants v ON v.id=l.variant_id WHERE v.public_id=?").get(fork.public_id);
        expect(fork.public_id).not.toBe(q.variant);
        expect(kit.stored(slot.id)[0]?.look?.[role], "Read A/B copy after Save").toMatchObject(values);
      } catch (error) { throw new Error("Save " + role + " and fork saw " + line(error) + ", expected saved state in both versions"); }
      finally { await kit.close(); }
    });
  }
});
