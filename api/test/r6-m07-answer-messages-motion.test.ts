// M07 (full editor, release 6): answer messages and answer motion on 19 question parts, bound through the std() hook
// spec/std/M07.ts onto existing stored keys (K5a-05/06 limit reveal and gap, K5a-10/21 answer motion, K5a-20 and
// after_answer.messages). Driven through the real inspector client on parts copied verbatim from the production
// snapshot F/prod-snapshot-3 (section ids beside each part); Amount and Question group have no stored part there and
// start from their Add-part tile. Every row: shows the stored value, an edit writes only its key, an untouched open
// writes nothing, nothing is stored by default, and the section validator refuses a bad value.
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ABSENT_IS_DEFAULT } from "../src/admin/leadgen/inspector/catalogue-defaults";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { QUESTION_TILES } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import {
  REQUIRED_FIELDS, validateSectionContent, type LeadgenComponentNode,
} from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = LeadgenComponentNode;
type Dyn = Record<string, unknown>;
// Parts copied from F/prod-snapshot-3 leadgen_sections.json (read-only production export), by section id.
const REAL: Record<string, { section: number; node: Node }> = {
 "email": {
  "section": 62,
  "node": {
   "type": "EmailInputQuestion",
   "question_id": "q_email",
   "internal_field": "car_email",
   "required": true,
   "props": {
    "label": "Email"
   }
  }
 },
 "phone": {
  "section": 62,
  "node": {
   "type": "PhoneInputQuestion",
   "question_id": "q_phone",
   "internal_field": "car_phone",
   "required": true,
   "props": {
    "label": "Phone",
    "phone_format": {
     "mask": {
      "pattern": "3 3 4"
     }
    },
    "format": "phone"
   }
  }
 },
 "name": {
  "section": 62,
  "node": {
   "type": "NameFieldsGroup",
   "question_id": "q_name",
   "required": true,
   "props": {
    "fields": [
     "car_first_name",
     "car_last_name"
    ]
   }
  }
 },
 "number": {
  "section": 71,
  "node": {
   "internal_field": "heightCm",
   "answer_type": "number",
   "type": "NumberInputQuestion",
   "question_id": "q_mxdwn3xs_iijc",
   "props": {
    "label": "Height",
    "min": 100,
    "max": 250,
    "dyn": {
     "units": {
      "pair": "cm_ftin",
      "start": "b"
     },
     "number_look": {
      "look": "big"
     },
     "choice_look": {
      "label": "hidden"
     }
    }
   },
   "required": true
  }
 },
 "date": {
  "section": 50,
  "node": {
   "internal_field": "field_mtplis7y_ik90",
   "required": true,
   "answer_type": "string",
   "type": "DateQuestion",
   "question_id": "q_mtplis7y_ik90",
   "props": {
    "label": "Date Of Birth",
    "format": "date"
   }
  }
 },
 "free_text": {
  "section": 21,
  "node": {
   "internal_field": "field_mvnslr7m_3dzy",
   "required": true,
   "answer_type": "string",
   "type": "FreeTextQuestion",
   "question_id": "q_mvnslr7m_3dzy",
   "props": {
    "placeholder": "Business Name"
   }
  }
 },
 "zip": {
  "section": 54,
  "node": {
   "type": "ZIPInputQuestion",
   "question_id": "q_zip",
   "internal_field": "address_zip",
   "required": true,
   "props": {
    "placeholder": "ZIP code"
   }
  }
 },
 "address": {
  "section": 10,
  "node": {
   "required": true,
   "internal_field": "address",
   "answer_type": "object",
   "type": "AddressAutocompleteQuestion",
   "question_id": "q_muv6ls98_gc7e",
   "props": {
    "fields": [
     {
      "field": "zip",
      "mode": "manual",
      "validation": "zip5"
     }
    ],
    "icon": "location"
   }
  }
 },
 "slider": {
  "section": 49,
  "node": {
   "internal_field": "field_mt79tch4_9wt5",
   "required": false,
   "answer_type": "number",
   "type": "NumberRangeQuestion",
   "question_id": "q_mt79tch4_9wt5",
   "props": {
    "defaultValue": 10000,
    "default": 10000,
    "currency_affix": true,
    "min": 1000,
    "max": 1000000
   }
  }
 },
 "dropdown": {
  "section": 15,
  "node": {
   "internal_field": "field_msrdb5kx_eb3i",
   "required": true,
   "choices": [
    {
     "label": "Starting a business",
     "value": "starting_a_business",
     "analytics_id": "starting_a_business"
    },
    {
     "label": "Expanding a business",
     "value": "expanding_a_business",
     "analytics_id": "expanding_a_business"
    },
    {
     "label": "Buying Equipment or inventory",
     "value": "buying_equipment_or_inventory",
     "analytics_id": "buying_equipment_or_inventory"
    },
    {
     "label": "Refinancing debt",
     "value": "refinancing_debt",
     "analytics_id": "refinancing_debt"
    },
    {
     "label": "Hiring employees",
     "value": "hiring_employees",
     "analytics_id": "hiring_employees"
    },
    {
     "label": "Marketing",
     "value": "marketing",
     "analytics_id": "marketing"
    },
    {
     "label": "Working capital",
     "value": "working_capital",
     "analytics_id": "working_capital"
    },
    {
     "label": "Other",
     "value": "other",
     "analytics_id": "other"
    }
   ],
   "answer_type": "enum",
   "type": "DropdownQuestion",
   "question_id": "q_msrdb5kx_eb3i",
   "props": {
    "placeholder": "Select One"
   }
  }
 },
 "choice": {
  "section": 5,
  "node": {
   "internal_field": "field_mrrwg0xm_amfn",
   "required": true,
   "choices": [
    {
     "label": "1",
     "value": "1",
     "analytics_id": "1"
    },
    {
     "label": "2",
     "value": "2",
     "analytics_id": "2"
    },
    {
     "label": "3",
     "value": "3",
     "analytics_id": "3"
    },
    {
     "label": "4+",
     "value": "4+",
     "analytics_id": "4+"
    }
   ],
   "answer_type": "enum",
   "type": "ButtonAnswerGroup",
   "question_id": "q_mrrwg0xm_amfn"
  }
 },
 "icon_messages": {
  "section": 72,
  "node": {
   "internal_field": "commitment",
   "required": true,
   "choices": [
    {
     "label": "Yes, I can do that!",
     "value": "absolutely",
     "analytics_id": "absolutely",
     "icon": "💪"
    },
    {
     "label": "I think so",
     "value": "think_so",
     "analytics_id": "think_so",
     "icon": "🙌"
    },
    {
     "label": "I'm not sure yet",
     "value": "not_sure",
     "analytics_id": "not_sure",
     "icon": "🤔"
    }
   ],
   "answer_type": "enum",
   "type": "IconCardAnswerGrid",
   "question_id": "q_mxdwnq4j_fge6",
   "props": {
    "label": "Commitment",
    "dyn": {
     "after_answer": {
      "then": "message_move",
      "delay_ms": 1200,
      "messages": {
       "absolutely": {
        "text": "That energy is exactly what gets results. Let's go!"
       },
       "think_so": {
        "text": "That's more than enough. Most women start exactly where you are."
       },
       "not_sure": {
        "text": "That's completely okay — our plan starts with just 10 minutes. You'll build up naturally."
       }
      }
     },
     "choice_look": {
      "label": "hidden"
     }
    }
   },
   "design_overrides": {
    "columns": 1
   }
  }
 },
 "picture_messages": {
  "section": 85,
  "node": {
   "internal_field": "ageGroup",
   "required": true,
   "choices": [
    {
     "label": "30–39",
     "value": "30-39",
     "analytics_id": "30-39",
     "imageMediaId": "2026/12/07/d0280c04-e833-439b-bc40-a1a87fa76cc8.png",
     "image_alt": "Age 30–39"
    },
    {
     "label": "40–49",
     "value": "40-49",
     "analytics_id": "40-49",
     "imageMediaId": "2026/12/07/e3e87794-f205-40a1-a74e-ab4cc6f2eac8.png",
     "image_alt": "Age 40–49"
    },
    {
     "label": "50–59",
     "value": "50-59",
     "analytics_id": "50-59",
     "imageMediaId": "2026/12/07/c496f3b9-72ac-4b00-a57a-a2917df2347a.png",
     "image_alt": "Age 50–59"
    },
    {
     "label": "60+",
     "value": "60+",
     "analytics_id": "60+",
     "imageMediaId": "2026/12/07/c496f3b9-72ac-4b00-a57a-a2917df2347a.png",
     "image_alt": "Age 60+"
    }
   ],
   "answer_type": "enum",
   "type": "ImageCardAnswerGrid",
   "question_id": "q_mxdwzz9f_khjl",
   "props": {
    "label": "Age group",
    "dyn": {
     "after_answer": {
      "then": "message_move",
      "delay_ms": 1700,
      "messages": {
       "30-39": {
        "text": "Prime time to build habits."
       },
       "40-49": {
        "text": "Your metabolism responds fast."
       },
       "50-59": {
        "text": "Walking is perfect for your phase."
       },
       "60+": {
        "text": "Movement is the best medicine."
       }
      }
     },
     "choice_look": {
      "label": "hidden",
      "phone_cols": 2
     }
    }
   },
   "design_overrides": {
    "columns": 2
   }
  }
 },
 "multi": {
  "section": 91,
  "node": {
   "internal_field": "stressSymptoms",
   "choices": [
    {
     "label": "Stubborn belly fat",
     "value": "belly_fat",
     "analytics_id": "belly_fat"
    },
    {
     "label": "Night cravings",
     "value": "night_cravings",
     "analytics_id": "night_cravings"
    },
    {
     "label": "Chronic stress",
     "value": "chronic_stress",
     "analytics_id": "chronic_stress"
    },
    {
     "label": "Constant fatigue",
     "value": "fatigue",
     "analytics_id": "fatigue"
    },
    {
     "label": "Mood swings",
     "value": "mood_swings",
     "analytics_id": "mood_swings"
    }
   ],
   "answer_type": "array",
   "type": "MultiChoiceCardGroup",
   "question_id": "q_mxdxjicx_k7om",
   "props": {
    "label": "Stress symptoms",
    "dyn": {
     "answer_media": {
      "place": "left",
      "size": "m",
      "items": {
       "belly_fat": {
        "kind": "emoji",
        "emoji": "🫃"
       },
       "night_cravings": {
        "kind": "emoji",
        "emoji": "🌙"
       },
       "chronic_stress": {
        "kind": "emoji",
        "emoji": "😤"
       },
       "fatigue": {
        "kind": "emoji",
        "emoji": "😴"
       },
       "mood_swings": {
        "kind": "emoji",
        "emoji": "🎢"
       }
      }
     },
     "choice_look": {
      "label": "hidden"
     }
    },
    "min": 1
   },
   "required": true,
   "design_overrides": {
    "columns": 1
   }
  }
 },
 "yes_no": {
  "section": 4,
  "node": {
   "internal_field": "field_muv6sanm_1nmn",
   "answer_type": "boolean",
   "type": "TwoButtonYesNo",
   "question_id": "q_muv6sanm_1nmn",
   "required": true,
   "props": {
    "selected_marker": "wash"
   }
  }
 },
 "tick_box": {
  "section": 100,
  "node": {
   "internal_field": "termsAccepted",
   "answer_type": "boolean",
   "type": "TwoButtonYesNo",
   "question_id": "q_mxdxro6j_3l0k",
   "props": {
    "label": "Terms agreement",
    "yesLabel": "I understand and agree to the Terms & conditions and Privacy Policy",
    "defaultValue": true,
    "dyn": {
     "tick_box": {
      "must_tick": true
     }
    }
   }
  }
 },
 "contact": {
  "section": 43,
  "node": {
   "type": "Stack",
   "question_id": "q_msygrr88_l7r8",
   "children": [
    {
     "required": true,
     "answer_type": "object",
     "type": "NameFieldsGroup",
     "question_id": "q_msygrr88_b216"
    },
    {
     "internal_field": "field_msygrr88_5u7q",
     "required": true,
     "answer_type": "string",
     "type": "EmailInputQuestion",
     "question_id": "q_msygrr88_5u7q",
     "props": {
      "label": "E-mail"
     }
    },
    {
     "internal_field": "field_msygrr88_h6j5",
     "required": true,
     "answer_type": "string",
     "type": "PhoneInputQuestion",
     "question_id": "q_msygrr88_h6j5",
     "props": {
      "label": "Phone",
      "phone_format": {
       "mask": {
        "pattern": "3 3 4"
       }
      },
      "format": "phone"
     }
    }
   ]
  }
 },
 "car": {
  "section": 56,
  "node": {
   "type": "ButtonAnswerGroup",
   "question_id": "q_year",
   "internal_field": "car_year",
   "required": true,
   "design_overrides": {
    "columns": 4
   },
   "props": {
    "choice_source": "vehicle",
    "vehicle_asks": "year",
    "vehicle_make_field": "car_make",
    "vehicle_year_cards": 12,
    "vehicle_other_label": "Older year"
   }
  }
 },
 "icon_move": {
  "section": 73,
  "node": {
   "internal_field": "walkingHistory",
   "required": true,
   "choices": [
    {
     "label": "Not really",
     "value": "never",
     "analytics_id": "never",
     "icon": "🌱"
    },
    {
     "label": "I used to, but stopped",
     "value": "lapsed",
     "analytics_id": "lapsed",
     "icon": "😬"
    },
    {
     "label": "Sometimes",
     "value": "occasionally",
     "analytics_id": "occasionally",
     "icon": "🚶"
    },
    {
     "label": "Yes, almost daily",
     "value": "regularly",
     "analytics_id": "regularly",
     "icon": "👟"
    }
   ],
   "answer_type": "enum",
   "type": "IconCardAnswerGrid",
   "question_id": "q_mxdwoiwb_ks9o",
   "props": {
    "label": "Walking history",
    "dyn": {
     "answer_media": {
      "place": "left",
      "size": "m"
     },
     "after_answer": {
      "then": "move_after",
      "delay_ms": 700
     },
     "choice_look": {
      "label": "hidden"
     }
    }
   },
   "design_overrides": {
    "columns": 1
   }
  }
 }
};

const node = (key: string): Node => structuredClone(REAL[key]!.node);
function fromTile(entryId: string): Node {
  const tile = QUESTION_TILES.find(item => item.entryId === entryId)!;
  if (tile.defaultType === "QuestionGrid") {
    // Same starter as test/fbc-3-38: the tile's two independent questions.
    return {
      type: "QuestionGrid", question_id: "grid",
      children: tile.childTypes!.map((type, i) => ({ type, question_id: "q" + i, internal_field: "answer" + (i + 1), props: { label: "Question " + (i + 1) } })),
    } as Node;
  }
  return {
    type: tile.defaultType, question_id: "m07",
    ...(REQUIRED_FIELDS[tile.defaultType as keyof typeof REQUIRED_FIELDS]?.internalField && { internal_field: "field_m07" }),
    ...(tile.defaultProps && { props: structuredClone(tile.defaultProps) }),
  } as Node;
}
const PART: Record<string, () => Node> = {
  "part-address": () => node("address"), "part-amount": () => fromTile("part-amount"), "part-car": () => node("car"),
  "part-choice": () => node("choice"), "part-contact": () => node("contact"), "part-date": () => node("date"),
  "part-dropdown": () => node("dropdown"), "part-email": () => node("email"), "part-free-text": () => node("free_text"),
  "part-multi-select": () => node("multi"), "part-name": () => node("name"), "part-number": () => node("number"),
  "part-phone": () => node("phone"), "part-picture-answers": () => node("picture_messages"),
  "part-question-group": () => fromTile("part-question-group"), "part-slider": () => node("slider"),
  "part-tick-box": () => node("tick_box"), "part-yes-no": () => node("yes_no"), "part-zip": () => node("zip"),
};

function withDyn(base: Node, key: string, value: unknown): Node {
  const copy = structuredClone(base);
  const props = (copy.props ??= {}) as Record<string, unknown>;
  const dyn = (props.dyn ??= {}) as Dyn;
  if (value === undefined) delete dyn[key];
  else dyn[key] = structuredClone(value);
  return copy;
}
const dynOf = (part: Node): Dyn => ((part.props as { dyn?: Dyn } | undefined)?.dyn ?? {});
const valid = (part: Node) => validateSectionContent({ components: [part] }).errors;

type Field = { hidden: boolean; querySelector(s: string): Field | null; querySelectorAll(s: string): Field[]; getAttribute(n: string): string | null;
  click(): void; fire(t: string): void; value: string; disabled: boolean; textContent: string };
type Inspector = { select(node: Node): void; collect(node: Node): { changed: boolean; record: Node } };
function open(entry: string, part: Node) {
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [entry] }));
  // The shared variable-chip editor (dynamic/l2/message-chips.ts) reads two element members the mini DOM lacks.
  const proto = Object.getPrototypeOf(document.querySelector("[data-insp-root]")) as object;
  if (!("lastElementChild" in proto)) {
    Object.defineProperty(proto, "lastElementChild", { get(this: { children: unknown[] }) { return this.children.at(-1) ?? null; } });
    Object.defineProperty(proto, "setSelectionRange", { value() {} });
    Object.defineProperty(proto, "dispatchEvent", { value(this: Field, event: { type: string }) { this.fire(event.type); return true; } });
  }
  class Event { constructor(readonly type: string) {} }
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {}, Event }) as Inspector;
  inspector.select(part);
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`) as unknown as Field;
  const pressed = (id: string) => field(id).querySelectorAll('[data-insp-option][aria-pressed="true"]').map(b => b.getAttribute("data-insp-option"));
  const pick = (id: string, option: string) => field(id).querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === option)!.click();
  return { inspector, field, pressed, pick };
}
function type(input: Field, text: string) {
  input.value = text;
  input.fire("input");
}

// The 45 rows of slice M07 (B/R6/full-editor-plan/briefs/slice-ids.json "M07"), by control suffix.
const M07_CONTROLS: Readonly<Record<string, readonly string[]>> = {
  "animation/when-the-answer-is-wrong": [
    "part-amount", "part-car", "part-contact", "part-date", "part-dropdown", "part-email", "part-free-text",
    "part-multi-select", "part-name", "part-number", "part-phone", "part-question-group", "part-zip",
  ],
  "animation/when-the-answer-is-valid": ["part-amount", "part-email", "part-free-text", "part-name", "part-phone", "part-zip"],
  "animation/answers-come-in": ["part-car", "part-choice", "part-multi-select", "part-picture-answers"],
  "animation/gap-between-answers": ["part-car", "part-choice", "part-multi-select", "part-picture-answers"],
  "action/message-after-the-answer/message-when-the-answer-is-valid": [
    "part-address", "part-amount", "part-date", "part-email", "part-free-text", "part-name", "part-number", "part-phone",
    "part-question-group", "part-slider", "part-tick-box", "part-zip",
  ],
  "action/message-after-an-answer/message-per-answer": [
    "part-car", "part-choice", "part-dropdown", "part-multi-select", "part-picture-answers", "part-yes-no",
  ],
};
const ALL_IDS = Object.entries(M07_CONTROLS).flatMap(([suffix, entries]) => entries.map(entry => `${entry}/${suffix}`));
// FULL-INT: M07 hunks H1 (Stack answer motion) and H2 (car answer ids) applied and the car table has its vehicle
// answer picker, so no row waits any more (was: Contact wrong-motion, car message per answer).
const WAITING: string[] = [];
const bindings: Record<string, Binding> = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings));

it("binds all 45 M07 rows to their stored keys (no row waits on a validator)", () => {
  expect(ALL_IDS).toHaveLength(45);
  const catalogueIds = new Set(CATALOGUE.flatMap(entry => engine.allControlsOf([entry.id])));
  for (const id of ALL_IDS) expect(catalogueIds.has(id), id).toBe(true);
  const keyOf = (id: string) => ALL_KEYS.find(key => key.backs.includes(id))?.id;
  for (const id of ALL_IDS.filter(id => !WAITING.includes(id))) {
    const binding = bindings[id]!;
    expect(binding, id).toBeDefined();
    const suffix = id.slice(id.indexOf("/") + 1);
    if (suffix.includes("message-")) {
      expect(binding).toMatchObject({ kind: "widget", owns: ["props.dyn.after_answer"], covers: [id] });
    } else {
      expect(binding.kind, id).toBe("scalar");
      expect((binding as { key: string }).key, id).toBe(keyOf(id));
    }
    for (const file of SPEC_FILES) {
      expect(file.pending, id).not.toContain(id);
      expect(file.pendingReasons?.[id], id).toBeUndefined();
    }
    expect(PENDING_CONTROLS[id], id).toBeUndefined();
  }
  for (const id of WAITING) {
    expect(bindings[id], id).toBeUndefined();
    const file = SPEC_FILES.find(spec => spec.pending.includes(id))!;
    expect(file.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  }
  expect(inspectorWidgets().map(def => def.id)).toEqual(expect.arrayContaining(["r6-m07", "r6-m07-2"]));
});

it("passes conformance for every bound M07 row", () => {
  const problems = checkConformance({ catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: [] });
  expect(problems.filter(problem => problem.control !== null && ALL_IDS.includes(problem.control))).toEqual([]);
});

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
it.skipIf(!existsSync(snapshot) && process.env.REQUIRE_LIVE_COPY !== "1")("passes conformance on every stored part of the production snapshot", () => {
  const rows = JSON.parse(readFileSync(snapshot, "utf8")) as { id: number; content_json: string }[];
  const problems = checkConformance({ catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: rows });
  expect(problems.filter(problem => problem.control !== null && ALL_IDS.includes(problem.control))).toEqual([]);
}, 60_000); // 130 stored sections through every part binding: about 4 s alone, longer beside other suites.

describe.each([
  ["animation/when-the-answer-is-wrong", "wrong", "Shake", "shake"],
  ["animation/when-the-answer-is-valid", "valid", "Tick appears", "tick_appears"],
] as const)("%s", (suffix, field, onLabel, onValue) => {
  const entries = M07_CONTROLS[suffix]!.filter(entry => !WAITING.includes(`${entry}/${suffix}`));
  // X9 (conductor ruling): a row in catalogue-defaults.ts ABSENT_IS_DEFAULT (the visitor code reads absent as None,
  // dynamic/l2/client/choice-look.ts `if (motion.valid === "tick_appears")`) shows None pressed when absent, picking
  // None writes nothing, and back to None from a stored motion gives the original bytes. Other rows: nothing pressed.
  it.each(entries)("%s: absent shows the default (catalogue-default rows: None) or nothing picked, an untouched open writes nothing, each pick writes only its key", entry => {
    const id = `${entry}/${suffix}`;
    const isDefault = ABSENT_IS_DEFAULT.has(id as never);
    const base = PART[entry]!();
    expect(dynOf(base).answer_motion).toBeUndefined();
    const before = JSON.stringify(base);
    const first = open(entry, base);
    expect(first.field(id).hidden).toBe(false);
    expect(first.pressed(id)).toEqual(isDefault ? ["None"] : []);
    expect(first.inspector.collect(base).changed).toBe(false);
    expect(JSON.stringify(base)).toBe(before);
    if (isDefault) {
      first.pick(id, "None");
      expect(first.inspector.collect(base).changed).toBe(false);
      expect(JSON.stringify(first.inspector.collect(base).record)).toBe(before);
    }

    first.pick(id, onLabel);
    const on = first.inspector.collect(base);
    expect(on.changed).toBe(true);
    expect(on.record).toEqual(withDyn(base, "answer_motion", { [field]: onValue }));
    expect(valid(on.record)).toEqual([]);

    // Reopened, the saved value shows; None stores "none" and keeps every sibling setting.
    const saved = withDyn(base, "answer_motion", { [field]: onValue, ...(field === "wrong" ? {} : { wrong: "shake" }) });
    const again = open(entry, saved);
    expect(again.pressed(id)).toEqual([onLabel]);
    expect(again.inspector.collect(saved).changed).toBe(false);
    again.pick(id, "None");
    const off = again.inspector.collect(saved);
    // A catalogue-default row removes its key (None is the absent value); the sibling setting stays.
    expect(off.record).toEqual(withDyn(base, "answer_motion", isDefault
      ? (field === "wrong" ? undefined : { wrong: "shake" })
      : { [field]: "none", ...(field === "wrong" ? {} : { wrong: "shake" }) }));
    expect(valid(off.record)).toEqual([]);
    if (isDefault) {
      // Default -> another value -> back to None in one open gives the original record bytes.
      const back = open(entry, base);
      back.pick(id, onLabel);
      expect(back.inspector.collect(base).record).toEqual(withDyn(base, "answer_motion", { [field]: onValue }));
      back.pick(id, "None");
      expect(JSON.stringify(back.inspector.collect(base).record)).toBe(before);
    }
  });
  it("the validator refuses an unknown motion", () => {
    expect(valid(withDyn(PART[entries[0]!]!(), "answer_motion", { [field]: "wobble" })).length).toBeGreaterThan(0);
  });
});

describe("answers come in + gap between answers (K5a-05/06)", () => {
  const entries = M07_CONTROLS["animation/answers-come-in"]!;
  it.each(entries)("%s: All together is absent; One after another and a gap write only the limit group; All together clears it", entry => {
    const reveal = `${entry}/animation/answers-come-in`;
    const gap = `${entry}/animation/gap-between-answers`;
    const base = PART[entry]!();
    expect(dynOf(base).limit).toBeUndefined();
    const view = open(entry, base);
    expect(view.pressed(reveal)).toEqual(["All together"]);
    expect(view.field(gap).hidden).toBe(true);
    expect(view.inspector.collect(base).changed).toBe(false);
    view.pick(reveal, "One after another");
    expect(view.field(gap).hidden).toBe(false);
    const stepped = view.inspector.collect(base).record;
    expect(stepped).toEqual(withDyn(base, "limit", { reveal: "one_by_one" }));
    expect(valid(stepped)).toEqual([]);

    const again = open(entry, stepped);
    expect(again.pressed(reveal)).toEqual(["One after another"]);
    const input = again.field(gap).querySelector("[data-insp-input]")!;
    expect(input.value).toBe("0.4");
    type(input, "0.8");
    const spaced = again.inspector.collect(stepped).record;
    expect(spaced).toEqual(withDyn(base, "limit", { reveal: "one_by_one", gap_s: 0.8 }));
    expect(valid(spaced)).toEqual([]);

    const back = open(entry, spaced);
    expect(back.field(gap).querySelector("[data-insp-input]")!.value).toBe("0.8");
    back.pick(reveal, "All together");
    // The whole limit group goes; a part that had no other dyn setting keeps the empty props.dyn the edit made.
    const together = back.inspector.collect(spaced).record;
    expect(together).toEqual(Object.keys(dynOf(base)).length ? base : withDyn(base, "limit", undefined));
    expect(valid(together)).toEqual([]);
  });
  it("the validator refuses a gap under 0.1 s and a gap without One after another", () => {
    expect(valid(withDyn(node("choice"), "limit", { reveal: "one_by_one", gap_s: 0.05 })).length).toBeGreaterThan(0);
    expect(valid(withDyn(node("choice"), "limit", { gap_s: 0.5 })).length).toBeGreaterThan(0);
  });
});

describe("message when the answer is valid (K5a-20)", () => {
  const suffix = "action/message-after-the-answer/message-when-the-answer-is-valid";
  const message = { text: "Nice, {{v:s1}}!", spans: { s1: { var: "answer:first_name" } } };
  it.each(M07_CONTROLS[suffix]!)("%s: shows the saved message with its variable, edits and clears only message_valid", entry => {
    const id = `${entry}/${suffix}`;
    const base = PART[entry]!();
    expect(dynOf(base).after_answer).toBeUndefined();
    const view = open(entry, base);
    const box = view.field(id).querySelector("[data-m07-message]")!;
    expect(box.value).toBe("");
    expect(view.inspector.collect(base).changed).toBe(false);
    type(box, "Great, thanks!");
    const written = view.inspector.collect(base).record;
    expect(written).toEqual(withDyn(base, "after_answer", { message_valid: { text: "Great, thanks!" } }));
    expect(valid(written)).toEqual([]);

    // A saved message keeps its picked variable through an untouched open and a text edit.
    const saved = withDyn(base, "after_answer", { message_valid: message });
    expect(valid(saved)).toEqual([]);
    const again = open(entry, saved);
    const field = again.field(id).querySelector("[data-m07-message]")!;
    expect(field.value).toBe(message.text);
    expect(again.inspector.collect(saved).changed).toBe(false);
    // With a variable picked the box shows as text + chip; the author edits the literal text before the chip.
    const parts = again.field(id).querySelector(".l2-message-parts")!;
    expect(parts.hidden).toBe(false);
    type(parts.querySelectorAll("textarea")[0]!, "Well done, ");
    const edited = again.inspector.collect(saved).record;
    expect(edited).toEqual(withDyn(base, "after_answer", { message_valid: { ...message, text: "Well done, {{v:s1}}!" } }));
    expect(valid(edited)).toEqual([]);

    // Clearing the message removes it (and the after-answer group it alone made).
    const cleared = open(entry, saved);
    const chips = cleared.field(id).querySelector(".l2-message-parts")!;
    // Removing the chip turns the box back into plain text; emptying it clears the setting.
    chips.querySelector("[data-l2-token]")!.click();
    const plain = cleared.field(id).querySelector("[data-m07-message]")!;
    expect(plain.value).toBe("Nice, !");
    expect(chips.hidden).toBe(true);
    type(plain, "");
    const removed = cleared.inspector.collect(saved).record;
    // C-31 item 4 (X1): a removal also drops the parents it empties: the opened record's after_answer group and the
    // props.dyn it leaves empty go (never saved as {}); the props object the opened record had stays.
    expect(removed).toEqual(Object.keys(dynOf(base)).length ? base : { ...base, props: { ...(base.props as object) } });
    if (!Object.keys(dynOf(base)).length) expect(removed.props as object).not.toHaveProperty("dyn");
    expect(valid(removed)).toEqual([]);
  });
  it("keeps every other after-answer setting of the part", () => {
    const entry = "part-email";
    const id = `${entry}/${suffix}`;
    const saved = withDyn(node("email"), "after_answer", { then: "go_to", go_to: { "*": "lgs_next" }, icon: "tick" });
    expect(valid(saved)).toEqual([]);
    const view = open(entry, saved);
    type(view.field(id).querySelector("[data-m07-message]")!, "Thanks!");
    expect(view.inspector.collect(saved).record).toEqual(
      withDyn(node("email"), "after_answer", { then: "go_to", go_to: { "*": "lgs_next" }, icon: "tick", message_valid: { text: "Thanks!" } }));
  });
  it("the validator refuses an empty or over-long message", () => {
    expect(valid(withDyn(node("email"), "after_answer", { message_valid: { text: " " } })).length).toBeGreaterThan(0);
    expect(valid(withDyn(node("email"), "after_answer", { message_valid: { text: "x".repeat(301) } })).length).toBeGreaterThan(0);
  });
});

describe("message per answer (after_answer.messages)", () => {
  const suffix = "action/message-after-an-answer/message-per-answer";
  // The car question's answers come from the vehicle list (its own test below), not node.choices.
  const bound = M07_CONTROLS[suffix]!.filter(entry => !WAITING.includes(`${entry}/${suffix}`) && entry !== "part-car");
  function rows(view: ReturnType<typeof open>, entry: string) {
    return view.field(`${entry}/${suffix}`).querySelector("[data-m07-rows]")!.querySelectorAll("[data-m07-answer]").map(answer => ({
      answer: answer.textContent, field: (answer as unknown as { parentNode: Field }).parentNode.querySelector("[data-m07-message]")!,
    }));
  }
  it("shows each stored message of picture answers (section 85) and edits or clears only that answer's message", () => {
    const entry = "part-picture-answers";
    const saved = node("picture_messages");
    const config = dynOf(saved).after_answer as { then: string; messages: Record<string, { text: string }> };
    const view = open(entry, saved);
    const list = rows(view, entry);
    const choices = saved.choices as { label: string; value: string }[];
    expect(list.map(row => row.answer)).toEqual(choices.map(choice => choice.label));
    for (const [i, row] of list.entries()) {
      expect(row.field.value).toBe(config.messages[choices[i]!.value]?.text ?? "");
      expect(row.field.disabled).toBe(false);
    }
    expect(view.inspector.collect(saved).changed).toBe(false);
    type(list[0]!.field, "Prime time, edited.");
    const edited = view.inspector.collect(saved).record;
    const expected = structuredClone(config);
    expected.messages[choices[0]!.value] = { text: "Prime time, edited." };
    expect(edited).toEqual(withDyn(saved, "after_answer", expected));
    expect(valid(edited)).toEqual([]);

    const clear = open(entry, saved);
    type(rows(clear, entry)[1]!.field, "");
    const cleared = structuredClone(config);
    delete cleared.messages[choices[1]!.value];
    expect(clear.inspector.collect(saved).record).toEqual(withDyn(saved, "after_answer", cleared));
  });
  it.each(bound)("%s: rows follow the answers; off until After an answer shows a message; then writes only messages", entry => {
    const base = PART[entry]!();
    const plain = withDyn(base, "after_answer", undefined);
    const view = open(entry, plain);
    const list = rows(view, entry);
    expect(list.length).toBeGreaterThan(0);
    for (const row of list) expect(row.field.disabled).toBe(true);
    expect(view.field(`${entry}/${suffix}`).querySelector("[data-m07-mode-note]")!.hidden).toBe(false);
    expect(view.inspector.collect(plain).changed).toBe(false);

    const staying = withDyn(base, "after_answer", { then: "message_stay", messages: {} });
    delete (dynOf(staying).after_answer as Dyn).messages;
    const on = open(entry, staying);
    const fields = rows(on, entry);
    for (const row of fields) expect(row.field.disabled).toBe(false);
    type(fields[fields.length - 1]!.field, "Good choice!");
    const written = on.inspector.collect(staying).record;
    const value = entry === "part-yes-no" ? "false" : String((base.choices as { value: unknown }[]).at(-1)!.value);
    expect(written).toEqual(withDyn(base, "after_answer", { then: "message_stay", messages: { [value]: { text: "Good choice!" } } }));
    expect(valid(written)).toEqual([]);
  });
  it("leaves the moving section 73 untouched: its messages stay off while it moves on after a delay", () => {
    const saved = node("icon_move");
    const view = open("part-choice", saved);
    for (const row of rows(view, "part-choice")) expect(row.field.disabled).toBe(true);
    expect(view.inspector.collect(saved).changed).toBe(false);
  });
  it("the validator refuses a message for an answer the part does not have", () => {
    expect(valid(withDyn(node("choice"), "after_answer", { then: "message_stay", messages: { nope: { text: "Hi" } } })).length).toBeGreaterThan(0);
  });
  it("car (Year, section 56): the picker adds a year answer, its message writes only messages and validates", () => {
    const entry = "part-car";
    const id = `${entry}/${suffix}`;
    const staying = withDyn(node("car"), "after_answer", { then: "message_stay", messages: { "2019": { text: "Nice ride" } } });
    const view = open(entry, staying);
    const box = view.field(id).querySelector("[data-m07-vehicle]")!;
    expect(box.hidden).toBe(false);
    expect(rows(view, entry).map(row => [row.answer, row.field.value])).toEqual([["2019", "Nice ride"]]);
    expect(view.inspector.collect(staying).changed).toBe(false);
    const year = box.querySelector("[data-m07-vehicle-pickers]")!.querySelector("input")!;
    year.value = "21";
    box.querySelector("[data-m07-vehicle-add]")!.click();
    expect(box.querySelector("[data-m07-vehicle-status]")!.textContent).toBe("Enter a four-digit year.");
    year.value = "2021";
    box.querySelector("[data-m07-vehicle-add]")!.click();
    const list = rows(view, entry);
    expect(list.map(row => row.answer)).toEqual(["2019", "2021"]);
    expect(view.inspector.collect(staying).changed).toBe(false); // an added empty row writes nothing
    type(list[1]!.field, "Almost new!");
    const written = view.inspector.collect(staying).record;
    expect(written).toEqual(withDyn(node("car"), "after_answer", { then: "message_stay",
      messages: { "2019": { text: "Nice ride" }, "2021": { text: "Almost new!" } } }));
    expect(valid(written)).toEqual([]);
    expect(valid(withDyn(node("car"), "after_answer", { then: "message_stay", messages: { soon: { text: "Hi" } } })).length).toBeGreaterThan(0);
  });
});
