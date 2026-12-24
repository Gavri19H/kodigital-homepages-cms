import { TEXT_SIZE_PX } from "../../components/typography";
import { SLIDE_CHANGE_TIMES } from "../l3/options";
import { registerDynOptionGroup, type DynIssue } from "../registry";

export interface StorySettings {
  text_size?: "large" | "extra_large" | number;
  last_slide?: "stop" | "loop";
  transition_s?: number;
}

export function readStorySettings(value: unknown, issues?: DynIssue[]): StorySettings {
  const result: StorySettings = {};
  function invalid(path: string, message: string) {
    issues?.push({ code: "invalid_story_settings", path, message });
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    invalid("", "Choose settings for this Story.");
    return result;
  }
  for (const [key, v] of Object.entries(value)) {
    switch (key) {
      case "text_size":
        if (v === "large" || v === "extra_large" || (typeof v === "number" && v >= TEXT_SIZE_PX.min && v <= TEXT_SIZE_PX.max)) result.text_size = v;
        else invalid(key, `Choose Large or Extra large for the Story text, or enter ${TEXT_SIZE_PX.min} to ${TEXT_SIZE_PX.max} pixels.`);
        break;
      case "last_slide":
        if (v === "stop" || v === "loop") result.last_slide = v;
        else invalid(key, "Choose Stop or Loop at the last slide.");
        break;
      case "transition_s":
        if (SLIDE_CHANGE_TIMES.some(time => time === v)) result.transition_s = v as number;
        else invalid(key, "Choose a slide change time from the list.");
        break;
      default:
        invalid(key, `Story has no setting named '${key}'.`);
    }
  }
  return result;
}

export function registerStoryOptions(): void {
  registerDynOptionGroup({
    lane: "r6-p08", key: "story_settings", forTypes: ["Story"], packs: [],
    validate(value) {
      const issues: DynIssue[] = [];
      readStorySettings(value, issues);
      return issues;
    },
    project: value => readStorySettings(value),
    serverAttrs(value) {
      const settings = readStorySettings(value);
      const attrs: Record<string, string> = {};
      if (settings.last_slide === "loop") attrs["data-lg-show-as"] = "story-loop";
      if (settings.transition_s !== undefined) attrs.style = `--lg-dyn-motion-ms:${settings.transition_s * 1000}ms`;
      return attrs;
    },
    valuePacks: value => readStorySettings(value).last_slide === "loop" ? ["r6-p08-story"] : [],
  });
}
