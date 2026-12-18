import { ok } from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it } from "vitest";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";

afterEach(__resetDynamicRegistryForTests);

it("registers the L2 options on their supported component types", () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2]);

  const singleChoice = ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid"];
  const expectedTypes: Record<string, string[]> = {
    answer_media: [...singleChoice, "MultiChoiceCardGroup", "TwoButtonYesNo"], // contract E06, L5a-12
    answer_sets: [...singleChoice, "TwoButtonYesNo", "MultiChoiceCardGroup", "DropdownQuestion", "SearchableDropdownQuestion"], // CR-S8-9 (CONTRACT §8 F8)
    picture: ["ImageBlock"], // contract §7, L6b-19
    only_this: ["MultiChoiceCardGroup"],
    answer_order: [...singleChoice, "MultiChoiceCardGroup"], // contract E07, L5a-03
    answer_motion: [ // contract K5a-10/K5a-18, L5a-07
      ...singleChoice, "MultiChoiceCardGroup", "TwoButtonYesNo", "DropdownQuestion", "SearchableDropdownQuestion",
      "FreeTextQuestion", "NumberInputQuestion", "CurrencyInputQuestion", "EmailInputQuestion", "PhoneInputQuestion",
      "DateQuestion", "ZIPInputQuestion", "AddressAutocompleteQuestion", "NameFieldsGroup", "QuestionGrid",
      "Stack", // M07 H1 (integration brief step 10): Contact (a Stack of its three boxes) shakes when wrong
    ],
    after_answer: [
      ...singleChoice, "TwoButtonYesNo", "MultiChoiceCardGroup", "DropdownQuestion", "SearchableDropdownQuestion",
      "NumberInputQuestion", "NumberRangeQuestion", "DateQuestion", "EmailInputQuestion", "PhoneInputQuestion",
      "NameFieldsGroup", "AddressAutocompleteQuestion", "ZIPInputQuestion", "FreeTextQuestion", "CurrencyInputQuestion", "QuestionGrid",
    ],
    units: ["NumberInputQuestion"],
    live_value: ["NumberInputQuestion"],
    number_look: ["NumberInputQuestion", "CurrencyInputQuestion"], // contract K5b-09, L5b-10
    hidden_typing: ["FreeTextQuestion"],
    secret: ["FreeTextQuestion"],
    tick_box: ["TwoButtonYesNo"],
    linked_words: ["TwoButtonYesNo", "TextBlock"],
    // T8: every labelled answer part can hide its question label.
    choice_look: [
      ...singleChoice, "MultiChoiceCardGroup", "TwoButtonYesNo", "NumberRangeQuestion", "DropdownQuestion",
      "SearchableDropdownQuestion", "FreeTextQuestion", "NumberInputQuestion", "CurrencyInputQuestion",
      "EmailInputQuestion", "PhoneInputQuestion", "DateQuestion", "ZIPInputQuestion", "AddressAutocompleteQuestion",
    ],
    choice_units: [...singleChoice, "MultiChoiceCardGroup"],
  };
  const groups = dynOptionGroups();
  expect(groups.map(group => group.key).sort()).toEqual(Object.keys(expectedTypes).sort());
  for (const { key, lane, packs, forTypes } of groups) {
    expect(lane, key).toBe("l2");
    const expectedPacks = key === "answer_media" ? ["l2-media"]
      : key === "picture" ? ["l3-picture"] // contract §7, L6b-19
      : key === "hidden_typing" || key === "secret" ? ["l2-secret", "l2-secret-guard"]
      : key === "units" || key === "choice_units" ? ["l1", "l2-units"]
      : key === "after_answer" ? ["l1", "l2"]
      : key === "number_look" || key === "live_value" ? ["l2-units"]
      : key === "choice_look" || key === "answer_motion" ? ["l2-choice"] : ["l2"]; // contract K5a-08, L5a-06a
    expect(packs, key).toEqual(expectedPacks);
    expect([...forTypes].sort(), key).toEqual(expectedTypes[key]?.sort());
  }
});

it.each(["l2", "l2-choice", "l2-media", "l2-secret", "l2-secret-guard", "l2-units"])("loads the generated %s pack within its byte budget and registers it once", name => {
  const js = LG_DYN_PACKS[name]?.js;
  ok(typeof js === "string", `Expected a generated ${name} pack`);
  expect(Buffer.byteLength(js)).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);

  const calls: [string, string[]][] = [];
  const styles: { id: string; textContent: string }[] = [];
  runInNewContext(js, {
    window: { __LG_DYN__: {
      register(pack: string, hooks: object) { calls.push([pack, Object.keys(hooks)]); },
    } },
    document: { createElement: () => ({}), head: { append: (style: typeof styles[number]) => styles.push(style) } },
  });
  expect(calls).toEqual([[name, expect.any(Array)]]);
  expect(styles.map(style => style.id)).toEqual([`lg-dyn-${name}`]);
  expect(styles[0]?.textContent.includes("[data-l2-units]")).toBe(name === "l2-units");
  expect(styles[0]?.textContent.includes("[data-l2-reveal]")).toBe(name === "l2-secret");
  const css = styles[0]!.textContent;
  for (const match of css.matchAll(/var\(--lg-dyn-role-([a-z_]+)/g)) expect(FUNNEL_TOKEN_ROLES).toContain(match[1]);
  expect(css).not.toMatch(/#[a-f0-9]{3,8}\b|rgba?\(|\bopacity\s*:\s*[.\d]/i);
});
