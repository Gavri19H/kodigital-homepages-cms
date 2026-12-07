import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { MediaOptions } from "../src/public/leadgen/dynamic/l3/options";
import { MEDIA_PENDING_REF, mediaUrl } from "../src/public/view-models/media-url";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(ensureDynamicRegistered);
afterEach(() => vi.unstubAllGlobals());

const clip = "2026/12/07/dance.webm";
const picture = "2026/12/07/poster.gif";

function imageBlock(media?: MediaOptions, alt = "") {
  return {
    type: "ImageBlock" as const, question_id: "dance",
    props: { source: "media", logoMediaId: picture, alt, ...(media && { dyn: { media } }) },
  };
}

type Binding = {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
};

function inspector() {
  const group = dynInspectorGroups().find(group => group.key === "media")!;
  const { root } = miniDocument(group.html());
  const register = vi.fn<(key: string, binding: Binding) => void>();
  const openMediaPicker = vi.fn<(target: { input: MiniNode; onpick(): void }) => void>();
  runInNewContext(group.script, { window: { __LG_STUDIO_DYN__: { group: register } }, openMediaPicker, Event });
  const [key, binding] = register.mock.calls[0]!;
  expect(key).toBe(group.key);
  const fileLabel = root.querySelector("label[for]")!;
  const file = root.querySelector("#" + fileLabel.getAttribute("for"))!;
  const radios = root.querySelectorAll('input[type="radio"]');
  const loop = root.querySelector('input[type="checkbox"]')!;
  const choose = root.querySelector("button")! as MiniNode & { onclick(): void };
  return { group, root, binding, openMediaPicker, fileLabel, file, radios, loop, choose };
}

describe("ImageBlock Media inspector", () => {
  it("registers the Content group with labelled controls and an ES5 script", () => {
    const { group, fileLabel, file, radios, loop, choose } = inspector();
    expect(group).toMatchObject({ lane: "l3", target: { kind: "component", forTypes: ["ImageBlock"] }, tab: "content", title: "Media" });
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(radios.map(radio => radio.closest("label")!.textContent.trim())).toEqual(["Picture", "Video", "Moving picture"]);
    expect(new Set(radios.map(radio => radio.getAttribute("name"))).size).toBe(1);
    expect(fileLabel.textContent).toBe("Video file");
    expect(file.getAttribute("type")).toBe("text");
    expect(file.hasAttribute("readonly")).toBe(true);
    expect(choose.textContent).toBe("Choose video");
    expect(loop.closest("label")!.textContent.trim()).toBe("Play in a loop");
  });

  const cases: { name: string; media?: MediaOptions }[] = [
    { name: "Picture" },
    { name: "Video with the default loop", media: { kind: "video", video: clip } },
    { name: "Video with looping off", media: { kind: "video", video: clip, loop: false } },
    { name: "Video with looping explicitly on", media: { kind: "video", video: clip, loop: true } },
    { name: "Moving picture", media: { kind: "moving" } },
    { name: "Moving picture with stored video settings", media: { kind: "moving", video: clip, loop: false } },
  ];
  it.each(cases)("round-trips $name through the inspector and the section save gate", ({ media }) => {
    const { binding, root, radios, file, loop, choose } = inspector();
    const node = imageBlock(media);
    const original = structuredClone(node);
    binding.populate(node, root);
    expect(radios.filter(radio => radio.checked).map(radio => radio.value)).toEqual([media?.kind ?? "picture"]);
    for (const control of [file, loop, choose]) expect(!!control.closest("[hidden]")).toBe(media?.kind !== "video");
    expect(file.value).toBe(media?.video ?? "");
    expect(loop.checked).toBe(media?.loop !== false);
    binding.collect(node, root);
    expect(node).toStrictEqual(original);
    expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true, errors: [] });
  });

  it.each(["mp4", "WEBM", "MoV"])("accepts a .%s clip at save", extension => {
    const node = imageBlock({ kind: "video", video: `2026/12/07/lesson.${extension}` });
    expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true, errors: [] });
  });

  it.each([picture, "2026/12/07/lesson.mp4.png", "2026/12/07/lesson"])(
    "reports the Video file field when saving %s as a video", video => {
      const node = imageBlock({ kind: "video", video });
      expect(validateSectionContent({ components: [node] })).toMatchObject({
        ok: false,
        errors: [{ path: "components[0].props.dyn.media.video", message: "Choose an MP4, WebM, or MOV video file." }],
      });
    },
  );

  it("preserves the public source of a previously saved clip with an extensionless key", () => {
    const media = { kind: "video", video: "2026/12/07/lesson" } as const;
    expect(toPublicComponent(imageBlock(media)).dyn?.media).toEqual(media);
  });

  it("collects a video pick through the group's bubbling change event and clears it on Picture", () => {
    const { binding, root, radios, file, loop, choose, openMediaPicker } = inspector();
    const node = imageBlock();
    binding.populate(node, root);
    root.addEventListener("change", () => binding.collect(node, root));
    function select(kind: string) {
      for (const radio of radios) radio.checked = radio.value === kind;
      radios.find(radio => radio.checked)!.fire("change");
    }
    select("video");
    expect(choose.closest("[hidden]")).toBeNull();
    expect(loop.checked).toBe(true);
    choose.onclick();
    expect(openMediaPicker).toHaveBeenCalledTimes(1);
    const [target] = openMediaPicker.mock.calls[0]!;
    expect(target.input).toBe(file);
    // The Studio picker assigns input.value before it calls onpick.
    target.input.value = clip;
    Object.assign(file, { dispatchEvent(event: Event) {
      expect(event.bubbles).toBe(true);
      file.fire(event.type);
    } });
    target.onpick();
    expect(node.props.dyn?.media).toEqual({ kind: "video", video: clip });
    loop.checked = false;
    loop.fire("change");
    expect(node.props.dyn?.media.loop).toBe(false);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    select("picture");
    expect(node.props).not.toHaveProperty("dyn");
    expect(choose.closest("[hidden]")).toBeTruthy();
    select("video");
    expect(file.value).toBe("");
    expect(loop.checked).toBe(true);
    select("moving");
    expect(node.props.dyn?.media).toEqual({ kind: "moving" });
    Object.assign(node.props.dyn!, { compare: { right: picture } });
    select("picture");
    expect(node.props.dyn).toEqual({ compare: { right: picture } });
  });
});

// The browser module is typechecked in tsconfig.runtime. Drive its hooks here
// with the public projection and the HTML produced by the ImageBlock preset.
type VisitorHooks = {
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
  screenEnter(index: number, section: object, el: MiniNode): void;
  screenLeave(index: number, section: object): void;
};
const { mediaHooks, originalMediaPath } = await vi.importActual<{
  mediaHooks: VisitorHooks; originalMediaPath(src: string): string;
}>("../src/public/leadgen/dynamic/l3/client/media");

function visitor(...nodes: LeadgenComponentNode[]) {
  const sections = nodes.map(node => `<section hidden>${renderImageBlock(node, defaultFunnelDesign)}</section>`).join("");
  const document = miniDocument(`<html><head></head><body>${sections}</body></html>`);
  const createVideo = vi.fn((tag: string) => {
    expect(tag).toBe("video");
    const video = document.createElement(tag);
    return Object.assign(video, {
      play: vi.fn(async () => {}), pause: vi.fn(), remove: () => video.parentNode?.removeChild(video),
    });
  });
  vi.stubGlobal("document", { ...document,
    createElement: (tag: string) => tag === "style" ? document.createElement(tag) : createVideo(tag),
  });
  const screens = document.querySelectorAll("section");
  const blocks = document.querySelectorAll(".lg-image-block");
  function decorate() {
    nodes.forEach((node, i) => mediaHooks.decorateComponent(toPublicComponent(node), blocks[i]!));
  }
  return { document, screens, blocks, createVideo, decorate };
}

describe("visitor media", () => {
  it("registers the media hooks in the L3 pack", async () => {
    const { partHooks } = await vi.importActual<{ partHooks: VisitorHooks[] }>("../src/public/leadgen/dynamic/l3/client/parts");
    expect(partHooks).toContain(mediaHooks);
  });

  it.each([
    "/cdn-cgi/image/width=960,fit=scale-down,format=auto,quality=75/media/a.gif",
    "/media/a.gif",
    "/media/library/cdn-cgi/image/original/a.gif",
  ])("recovers the original media path from %s", src => {
    const url = new URL(src, "https://visitor.example");
    const expected = url.pathname.slice(url.pathname.indexOf("/media/"));
    expect(originalMediaPath(src)).toBe(expected);
    expect(new URL(originalMediaPath(src), url).pathname).toBe(expected);
  });

  it("leaves Picture intact and restores the moving picture's original source before screen entry", () => {
    const { screens, blocks, decorate, createVideo } = visitor(imageBlock(), imageBlock({ kind: "moving" }));
    const [still, moving] = blocks as [MiniNode, MiniNode];
    const original = still.innerHTML;
    decorate();
    expect(screens.every(screen => screen.hidden)).toBe(true);
    expect(still.innerHTML).toBe(original);
    const img = moving.querySelector('img[data-lg-media="moving"]')!;
    expect(img.getAttribute("src")).toBe(mediaUrl(picture));
    expect(img.hasAttribute("srcset")).toBe(false);
    expect(img.hasAttribute("sizes")).toBe(false);
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(createVideo).not.toHaveBeenCalled();
  });

  it("applies the responsive picture box to the rendered video and keeps the poster's dimensions and crop", () => {
    const { document, blocks, decorate } = visitor(imageBlock({ kind: "video", video: clip }));
    const block = blocks[0]!;
    const img = block.querySelector("img")!;
    img.setAttribute("width", "1280");
    img.setAttribute("height", "900");
    const crop = { aspectRatio: "64 / 45", objectFit: "cover", objectPosition: "center top" };
    Object.assign(img.style, crop);
    decorate();

    const video = block.querySelector("video")!;
    expect(video.getAttribute("width")).toBe("1280");
    expect(video.getAttribute("height")).toBe("900");
    expect(video.style).toMatchObject(crop);
    const { visible } = visiblePage(document.head!.textContent, block.innerHTML);
    const box = visible.find(el => el.tag === "video")!.style;
    expect(box.get("display")?.value).toBe("block");
    expect(box.get("max-width")?.value).toBe("100%");
    expect(box.get("height")?.value).toBe("auto");
  });

  it("uses the chosen clip and poster, plays by section, and restores the picture on error", () => {
    const videoOptions = { kind: "video", video: clip } as const;
    const { screens, blocks, decorate, createVideo } = visitor(
      imageBlock(videoOptions), imageBlock({ ...videoOptions, loop: false }, "Dance lesson"),
    );
    const img = blocks[0]!.querySelector("img")!;
    const original = blocks[0]!.innerHTML;
    decorate();
    decorate();
    expect(createVideo).toHaveBeenCalledTimes(2);
    const first = createVideo.mock.results[0]!.value!;
    const second = createVideo.mock.results[1]!.value!;
    expect(blocks[0]!.querySelector('video[data-lg-media="video"]')).toBe(first);
    expect(first.getAttribute("src")).toBe(mediaUrl(clip));
    expect(first.getAttribute("poster")).toBe(img.getAttribute("src"));
    expect(first).toMatchObject({ className: img.className, preload: "none", autoplay: true, muted: true, playsInline: true, loop: true });
    expect(first.hasAttribute("muted")).toBe(true);
    expect(first.getAttribute("aria-hidden")).toBe("true");
    expect(second).toMatchObject({ loop: false });
    expect(second.hasAttribute("aria-hidden")).toBe(false);
    expect(second.getAttribute("aria-label")).toBe("Dance lesson");
    expect(img.hidden).toBe(true);
    expect(blocks[0]!.querySelector("img")).toBe(img);
    expect(second.play).not.toHaveBeenCalled();
    expect(second.pause).toHaveBeenCalledTimes(1);
    second.pause.mockClear();
    first.pause.mockClear();
    first.play.mockRejectedValueOnce(new Error("Playback unavailable"));
    mediaHooks.screenEnter(0, {}, screens[0]!);
    expect(first.play).toHaveBeenCalledTimes(1);
    expect(second.play).not.toHaveBeenCalled();
    mediaHooks.screenLeave(0, {});
    expect(first.pause).toHaveBeenCalledTimes(1);
    expect(second.pause).not.toHaveBeenCalled();
    mediaHooks.screenEnter(1, {}, screens[1]!);
    expect(second.play).toHaveBeenCalledTimes(1);
    mediaHooks.screenLeave(1, {});
    expect(second.pause).toHaveBeenCalledTimes(1);
    mediaHooks.screenEnter(0, {}, screens[0]!);
    expect(first.play).toHaveBeenCalledTimes(2);
    first.fire("error");
    expect(blocks[0]!.innerHTML).toBe(original);
    expect(img.hidden).toBe(false);
    mediaHooks.screenLeave(0, {});
    expect(first.pause).toHaveBeenCalledTimes(1);
  });

  it("can play a clip before a poster is picked and restores the preset's placeholder on error", () => {
    const node = imageBlock({ kind: "video", video: clip });
    node.props.logoMediaId = MEDIA_PENDING_REF;
    const { blocks, screens, decorate, createVideo } = visitor(node);
    const placeholder = blocks[0]!.firstChild;
    decorate();
    const video = createVideo.mock.results[0]!.value!;
    expect(blocks[0]!.querySelector("video")).toBe(video);
    expect(video.getAttribute("src")).toBe(mediaUrl(clip));
    expect(video.hasAttribute("poster")).toBe(false);
    mediaHooks.screenEnter(0, {}, screens[0]!);
    expect(video.play).toHaveBeenCalledTimes(1);
    video.fire("error");
    expect(blocks[0]!.firstChild).toBe(placeholder);
    mediaHooks.screenLeave(0, {});
  });
});
