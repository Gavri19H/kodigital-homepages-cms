import { TEXT_SIZE_PX } from "../../../../../public/leadgen/components/typography";
import { KEYS_7A } from "../../../../../public/leadgen/dynamic/keys/7a";
import { std } from "../../engine";
import type { ScalarBinding, ValueMapEntry, WidgetBinding } from "../../types";
import type { EntrySpecPart } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

const entry = "part-story";
const values = entry + "/content/values-from-answers";
// content-schema.ts:2495–2504,4166–4179 accepts width and report name on Story.
// The pull-up group in dynamic/l3/options.ts:643–648 only applies to containers.
const standard = Object.fromEntries(Object.entries(std(entry)).filter(([, binding]) =>
  binding.kind !== "scalar" || !binding.forTypes || binding.forTypes.includes("Story")));
const deck = "props.dyn.show_as";
const settings = "props.dyn.story_settings";
const slides = entry + "/content/slides";

function storyWidget(suffix: string, mode: string, owns: string[]): WidgetBinding {
  return { kind: "widget", widget: "r6-p08-3", owner: "part", forTypes: ["Story"],
    covers: [entry + suffix], owns, config: { mode } };
}

// A chip that represents the effective default can also have that value explicitly stored. The
// widget retains that distinction when the selected chip is clicked, including any sibling duration.
function single(suffix: string, path: string, options: Record<string, string | null>, clears: string[] = []): WidgetBinding {
  const owns = path.startsWith(deck + ".") ? [deck, ...clears.filter(key => !key.startsWith(deck + "."))] : [path];
  return { ...storyWidget(suffix, "single", owns), config: { mode: "single", path, options, clears } };
}

// R7-175 #7: a size of the person's own beside the named ones.
function withPixels(binding: WidgetBinding): WidgetBinding {
  return { ...binding, config: { ...binding.config, pixels: TEXT_SIZE_PX } };
}

function storyKey(id: string, valueMap: ValueMapEntry[], absentOption?: string): ScalarBinding {
  const key = KEYS_7A.find(def => def.id === id);
  if (!key || key.record !== "part-type:Story") throw new Error("Missing Story key " + id);
  return { kind: "scalar", owner: "part", forTypes: ["Story"], key: key.id, path: key.path, valueMap, absentOption,
    ...(key.drawnStart !== undefined && { seed: "drawn" }) };
}

export const part: EntrySpecPart = {
  entry,
  bindings: {
    ...standard,
    [slides]: { kind: "widget", widget: "r6-p08", owner: "part", forTypes: ["Story"],
      covers: [slides], owns: ["props.slides"], config: { mode: "story-rows" } },
    [entry + "/style/shows-progress-with"]: storyWidget("/style/shows-progress-with", "progress", ["props.story_bars", deck]),
    [entry + "/style/text-size"]: withPixels(single("/style/text-size", settings + ".text_size", { Large: "large", "Extra large": "extra_large" })),
    [entry + "/animation/each-slide-stays"]: {
      kind: "scalar", owner: "part", forTypes: ["Story"], path: deck + ".autoplay_s", key: "existing:" + deck + ".autoplay_s",
      absentOption: "3", number: { min: 1, max: 30, step: 0.1 }, parent: { path: deck, value: { mode: "slides" } },
    },
    [entry + "/animation/slide-change"]: single("/animation/slide-change", deck + ".transition", {
      "Funnel default": null, Fade: "fade", "Slide across": "across", "Leave upward": "up",
    }, [deck + ".transition_s", settings + ".transition_s"]),
    [entry + "/animation/slide-change-takes"]: storyWidget("/animation/slide-change-takes", "duration", [deck + ".transition_s", settings + ".transition_s"]),
    [entry + "/animation/wait-before-the-first-slide"]: storyWidget("/animation/wait-before-the-first-slide", "wait", [deck]),
    [entry + "/animation/at-the-last-slide"]: single("/animation/at-the-last-slide", settings + ".last_slide", { Stop: "stop", Loop: "loop" }),
    [entry + "/action/visitor-can"]: storyWidget("/action/visitor-can", "gestures", ["props.visitor_can", deck]),
    // dynamic/l1/vars-option.ts:73–85 accepts this part's picked spans.
    [values]: { kind: "widget", widget: "values", owns: ["props.dyn.vars"], covers: [values] },
    // dynamic/story/model.ts:40–43.
    [entry + "/style/look"]: storyKey("K7a-69", [
      { option: "Big text", stored: "big_text" }, { option: "Full-screen photo", stored: "full_screen_photo" },
      { option: "Card", stored: "card" },
    ]),
    // dynamic/story/model.ts:47–50 and render.ts:13. An absent logo setting hides the logo.
    [entry + "/style/logo-on-photo-slides"]: storyKey("K7a-64", [
      { option: "Shown", stored: "shown" }, { option: "Hidden", stored: "hidden" },
    ], "Hidden"),
    // dynamic/story/model.ts:51–54 and client/pack.ts:242. Only fades_up_after delays the caption.
    [entry + "/animation/text-comes-in"]: storyKey("K7a-65", [
      { option: "With the slide", stored: "slide" }, { option: "Fades up after it", stored: "fades_up_after" },
    ], "With the slide"),
    // dynamic/story/model.ts:55–58. The Story photo uses K7a-66. Picture's timeline owns K7b-03.
    [entry + "/animation/photo"]: storyKey("K7a-66", [
      { option: "Still", stored: "still" }, { option: "Slow zoom", stored: "slow_zoom" },
    ]),
  },
  pendingReasons: mechanismRows(entry, {}, "INLINE"),
  typeMap: { Story: entry },
};
