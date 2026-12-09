import { isPendingMediaRef } from "../../../view-models/media-url";
import { SLIDE_TIMES } from "../l3/options";
import type { DynIssue } from "../registry";

export interface StorySlide {
  picture?: string;
  text: string;
  time: number;
}

export interface StoryProps {
  slides: StorySlide[];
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
    if (key !== "slides" && key !== "dyn") issue("props." + key, `The Story has no setting named '${key}'.`);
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
    if (time === undefined) issue(path + ".time", `Choose how long ${label} stays from the list.`);
    const slidePicture = isPictureKey(picture) ? picture : undefined;
    if (Object.hasOwn(row, "picture") && !slidePicture) issue(path + ".picture", `Choose a picture for ${label} from the media library.`);
    if (validText && time !== undefined) result.slides.push(slidePicture ? { text, time, picture: slidePicture } : { text, time });
  }
  return result;
}
