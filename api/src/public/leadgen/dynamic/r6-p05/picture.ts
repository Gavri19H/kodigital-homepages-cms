import { escAttr } from "../../../templates/esc";
import { mediaUrl } from "../../../view-models/media-url";
import { registerDynOptionGroup, type DynIssue } from "../registry";

export const pictureShapes = { square: "1 / 1", "4_3": "4 / 3", "16_9": "16 / 9", tall_3_4: "3 / 4" } as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function issue(path: string, message: string): DynIssue {
  return { path, code: "invalid_picture_settings", message };
}
function validateAi(value: unknown): DynIssue[] {
  if (!record(value)) return [issue("", "Choose how to create the picture.")];
  const problems: DynIssue[] = [];
  for (const [key, setting] of Object.entries(value)) {
    if (key === "make") {
      if (setting !== "one" && setting !== "set") problems.push(issue(key, "Choose One picture or A set."));
    } else if (key === "count") {
      if (typeof setting !== "number" || !Number.isInteger(setting) || setting < 1 || setting > 8) {
        problems.push(issue(key, "Choose 1 to 8 pictures."));
      }
    } else if (key === "shape") {
      if (typeof setting !== "string" || !Object.hasOwn(pictureShapes, setting)) problems.push(issue(key, "Choose a picture shape."));
    } else problems.push(issue(key, "Remove the unknown picture creation setting."));
  }
  return problems;
}
function previewVideo(value: unknown, node: Record<string, unknown>, html: string): string {
  if (html.includes("data-p05-manual-video")) return html;
  const props = node.props;
  const media = record(props) && record(props.dyn) ? props.dyn.media : undefined;
  if (value !== false || !record(media)) return html;
  if (media.kind === "moving") {
    return html.replace(/<img\b[^<>]*>/, image => '<details data-p05-manual-moving><summary>Play moving picture</summary>' + image + '</details>');
  }
  if (media.kind !== "video" || typeof media.video !== "string") return html;
  const src = mediaUrl(media.video);
  if (!src) return html;
  const poster = /<img\b[^<>]*\ssrc="([^"]+)"/.exec(html)?.[1];
  const alt = record(props) && typeof props.alt === "string" ? ` aria-label="${escAttr(props.alt)}"` : "";
  const video = `<video class="lg-image-block-img" data-p05-manual-video style="display:block;width:100%" controls playsinline preload="none" src="${escAttr(src)}"` +
    (media.loop === false ? "" : " loop") + (poster ? ` poster="${poster}"` : "") + alt + `></video>`;
  return html.replace(/(<div\b[^<>]*\bdata-component-type="ImageBlock"[^<>]*>)[\s\S]*?(<\/div>)$/, (_, open, close) => open + video + close);
}
export function registerPicture(): void {
  registerDynOptionGroup({
    lane: "r6-p05", key: "picture_ai", forTypes: ["ImageBlock"], packs: [], validate: validateAi,
    // The visitor sees the selected library image. Generation preferences stay in Studio.
    project: () => undefined,
  });
  registerDynOptionGroup({
    lane: "r6-p05", key: "picture_playback", forTypes: ["ImageBlock"], packs: ["r6-p05-picture"],
    validate: value => typeof value === "boolean" ? [] : [issue("", "Choose whether the video plays by itself with sound off.")],
    project: value => value === false ? { manual: true } : undefined,
    serverAttrs: value => value === false ? { "data-p05-manual": "" } : {} as Record<string, string>,
    previewMarkup: previewVideo,
  });
}
