import { isPendingMediaRef } from "../../../view-models/media-url";
import { SLIDE_TIMES } from "../l3/options";
import type { DynIssue } from "../registry";

export interface StorySlide {
  picture?: string;
  text: string;
  time?: number;
}

export interface StoryProps {
  slides: StorySlide[];
  look?: "big_text" | "full_screen_photo" | "card";
  story_bars?: boolean;
  logo_photo_slides?: "shown" | "hidden";
  text_comes?: "slide" | "fades_up_after";
  /** Set by the save of an own number for the text size (look-panel/plan-route.ts). A number saved before has no mark and stays undrawn. */
  text_size_drawn?: true;
  photo_motion?: "still" | "slow_zoom";
  visitor_can?: ("tap_skip" | "swipe")[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Same storage-key rule as the Ring picture (l6/visual-model.ts:375–378).
function isPictureKey(value: unknown): value is string {
  return typeof value === "string" && value.length <= 300 && value.trim() === value
    && !isPendingMediaRef(value) && !/^[a-z][a-z\d+.-]*:/i.test(value) && !/[\\?#]/.test(value)
    && value.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
}

export function readStoryProps(props: unknown, issues?: DynIssue[]): StoryProps {
  const result: StoryProps = { slides: [] };
  const issue = (path: string, message: string) => issues?.push({ code: "invalid_story", path, message });
  if (!isRecord(props)) {
    issue("props", "Add a table with 1 to 50 slides.");
    return result;
  }
  for (const key of Object.keys(props)) {
    if (key === "look") {
      const look = props.look;
      if (look === "big_text" || look === "full_screen_photo" || look === "card") result.look = look;
      else issue("props.look", "Choose Big text, Full-screen photo, or Card for the Story look.");
    } else if (key === "story_bars") {
      if (typeof props.story_bars === "boolean") result.story_bars = props.story_bars;
      else issue("props.story_bars", "Choose whether to show story bars at the top.");
    } else if (key === "logo_photo_slides") {
      const logo = props.logo_photo_slides;
      if (logo === "shown" || logo === "hidden") result.logo_photo_slides = logo;
      else issue("props.logo_photo_slides", "Choose Shown or Hidden for the logo on photo slides.");
    } else if (key === "text_comes") {
      const timing = props.text_comes;
      if (timing === "slide" || timing === "fades_up_after") result.text_comes = timing;
      else issue("props.text_comes", "Choose With the slide or Fades up after it for the Story text.");
    } else if (key === "text_size_drawn") {
      if (props.text_size_drawn === true) result.text_size_drawn = true;
      else issue("props.text_size_drawn", "Type the size of the Story text again.");
    } else if (key === "photo_motion") {
      const motion = props.photo_motion;
      if (motion === "still" || motion === "slow_zoom") result.photo_motion = motion;
      else issue("props.photo_motion", "Choose Still or Slow zoom for the Story photo.");
    } else if (key === "visitor_can") {
      const value = props.visitor_can;
      const choices: unknown[] | undefined = Array.isArray(value) && value.length <= 2 ? [...value] : undefined;
      if (choices && choices.every(choice => choice === "tap_skip" || choice === "swipe")
        && new Set(choices).size === choices.length) {
        result.visitor_can = choices;
      } else issue("props.visitor_can", "Choose Tap to skip ahead, Swipe, both, or neither. Choose each option only once.");
    } else if (key !== "slides" && key !== "dyn") {
      issue("props." + key, `The Story has no setting named '${key}'.`);
    }
  }
  const rows = props.slides;
  if (!Array.isArray(rows) || !rows.length || rows.length > 50) {
    issue("props.slides", Array.isArray(rows) && rows.length > 50
      ? "Slide 51 is over the limit. Keep up to 50 slides." : "Add between 1 and 50 slides.");
    return result;
  }
  for (const [index, row] of rows.entries()) {
    const path = `props.slides[${index}]`;
    const label = `Slide ${index + 1}`;
    if (!isRecord(row)) {
      issue(path, `${label} needs text and a time.`);
      continue;
    }
    for (const key of Object.keys(row)) {
      if (key !== "picture" && key !== "text" && key !== "time") issue(path + "." + key, `${label} has no field named '${key}'.`);
    }
    const { text, picture } = row;
    const validText = typeof text === "string" && text.trim() !== "" && [...text].length <= 500;
    const time = SLIDE_TIMES.find(value => value === row.time);
    if (!validText) issue(path + ".text", `${label} needs text of up to 500 characters.`);
    if (time === undefined && (Object.hasOwn(row, "time") || !validText)) issue(path + ".time", `Choose how long ${label} stays from the list.`);
    const slidePicture = isPictureKey(picture) ? picture : undefined;
    if (Object.hasOwn(row, "picture") && !slidePicture) issue(path + ".picture", `Choose a picture for ${label} from the media library.`);
    if (validText && (time !== undefined || !Object.hasOwn(row, "time"))) {
      result.slides.push({ text, ...(time !== undefined && { time }), ...(slidePicture && { picture: slidePicture }) });
    }
  }
  return result;
}
