import { expect, it } from "vitest";
import { checkOf, compare, type Measured } from "../scripts/dyn-look/check7";

const saved = "#13579B", colour = "rgb(19, 87, 155)", old = "rgb(1, 2, 3)";
function button(n: number, picked: boolean, value: string, pseudo = ""): Measured {
  return { n, picked, pseudo, sel: "button" + pseudo, visible: true, selfHidden: false, after: [], sib: null,
    css: { color: value, "background-color": value }, roles: {} };
}
const before = [button(1, true, old), button(2, false, "rgb(4, 5, 6)")];
function result(els: Measured[], role = "unit_switch", key = "text.colour", base = before) {
  return compare(role, key, checkOf(key)!, saved, els, { look: { [key]: saved }, afterRole: null }, base, undefined);
}

it("keeps the picked button's own colour and applies the save to the others", () => {
  const correct = [button(2, false, colour), button(1, true, old)];
  expect(result(correct).ok).toBe(true);
  expect(result(correct, "unit_switch", "box.fill.colour").ok).toBe(true);
  expect(result([button(1, true, colour), button(2, false, colour)])).toMatchObject({
    ok: false, message: expect.stringMatching(/picked.*keep/i),
  });
  expect(result(before).ok).toBe(false);
  expect(result(correct, "button").ok).toBe(false);
  expect(result([button(1, true, colour)], "unit_switch", "state.picked.text_colour").ok).toBe(true);
  expect(result(correct, "unit_switch", "text.colour", [button(1, true, old, "::before")]).ok).toBe(false);
});

it("reports an all-picked drawing or the loss of the picked button", () => {
  expect(result([button(1, true, old), button(2, true, old)])).toMatchObject({
    ok: false, message: expect.stringMatching(/all .*picked/i),
  });
  expect(result([button(1, false, colour), button(2, false, colour)])).toMatchObject({
    ok: false, message: expect.stringMatching(/no .*picked/i),
  });
});

it("requires a picked button even when none was picked before saving", () => {
  expect(result([button(1, false, colour)], "unit_switch", "text.colour", [button(1, false, old)])).toMatchObject({
    ok: false, message: expect.stringMatching(/case needs .*picked/i),
  });
});
