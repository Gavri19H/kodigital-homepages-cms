import type { DynIssue, DynOptionGroupDef } from "../registry";
import { isSafeLinkUrl } from "./shared/linked-words";
import { L2_KEYS, type LinkedWords, type TickBox } from "./shared/types";

type TickBoxSettings = TickBox & { look?: "switch" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readTickBox(value: unknown): TickBoxSettings | DynIssue {
  if (!isRecord(value) || typeof value.must_tick !== "boolean") {
    return { code: "invalid_tick_box", path: "must_tick", message: "Choose whether the box must be ticked." };
  }
  const { must_tick, must_tick_text, look } = value;
  if (must_tick_text !== undefined && (typeof must_tick_text !== "string" || [...must_tick_text].length > 120)) {
    return { code: "invalid_tick_box", path: "must_tick_text", message: "Enter a message of up to 120 characters." };
  }
  if (look !== undefined && look !== "switch") {
    return { code: "invalid_tick_box", path: "look", message: "Choose a tick box look from the list." };
  }
  const tick: TickBoxSettings = { must_tick };
  if (value.initial !== undefined) {
    if (typeof value.initial !== "boolean") return { code: "invalid_tick_box", path: "initial", message: "Choose the starting tick." };
    tick.initial = value.initial;
  }
  if (must_tick_text !== undefined) tick.must_tick_text = must_tick_text;
  if (look !== undefined) tick.look = look;
  return tick;
}

function invalidLink(path: string, message: string): DynIssue {
  return { code: "invalid_linked_words", path, message };
}

function readLinkedWords(value: unknown, node: Record<string, unknown>): LinkedWords | DynIssue {
  const props = isRecord(node.props) ? node.props : {};
  let text = props.text;
  if (node.type === "TwoButtonYesNo") {
    if (!isRecord(props.dyn) || !isRecord(props.dyn[L2_KEYS.tickBox])) {
      return invalidLink("", "Linked words on a yes/no question need the tick box.");
    }
    text = typeof props.yesLabel === "string" ? props.yesLabel : "Yes";
  }
  if (!isRecord(value) || !Array.isArray(value.links) || value.links.length < 1 || value.links.length > 10) {
    return invalidLink("links", "Choose 1 to 10 links.");
  }

  const links: LinkedWords["links"] = [];
  for (const [index, entry] of value.links.entries()) {
    const path = `links[${index}]`;
    if (!isRecord(entry)) return invalidLink(path, "Choose words and a link destination.");
    const { words, url, popup } = entry;
    if (typeof words !== "string" || !words.trim() || [...words].length > 80) {
      return invalidLink(`${path}.words`, "Enter 1 to 80 characters for the linked words.");
    }
    if (typeof text !== "string" || !text.includes(words)) {
      return invalidLink(`${path}.words`, `The words "${words}" are not in the text.`);
    }
    if ((url !== undefined) === (popup !== undefined)) {
      return invalidLink(path, "Choose exactly one web address or pop-up.");
    }
    if (url !== undefined) {
      if (!isSafeLinkUrl(url)) return invalidLink(`${path}.url`, "Enter an HTTPS web address or a site path.");
      links.push({ words, url });
    } else {
      if (typeof popup !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(popup)) {
        return invalidLink(`${path}.popup`, "Choose a pop-up section.");
      }
      links.push({ words, popup });
    }
  }
  return { links };
}

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: L2_KEYS.tickBox,
    forTypes: ["TwoButtonYesNo"],
    packs: ["l2"],
    validate(value) {
      const tick = readTickBox(value);
      return "code" in tick ? [tick] : [];
    },
    project(value) {
      const tick = readTickBox(value);
      return "code" in tick ? undefined : tick;
    },
  },
  {
    lane: "l2",
    key: L2_KEYS.linkedWords,
    forTypes: ["TwoButtonYesNo", "TextBlock"],
    packs: ["l2"],
    validate(value, node) {
      const linked = readLinkedWords(value, node);
      return "code" in linked ? [linked] : [];
    },
    project(value, node) {
      const linked = readLinkedWords(value, node);
      return "code" in linked ? undefined : linked;
    },
  },
];
