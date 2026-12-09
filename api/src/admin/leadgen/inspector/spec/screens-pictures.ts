import type { SpecFile } from "../types";

const entries = ["fn-ai-pictures"] as const;
const covers = [
  "fn-ai-pictures/create/describe-the-picture-once",
  "fn-ai-pictures/create/how-many",
  "fn-ai-pictures/create/what-changes-between-them",
  "fn-ai-pictures/create/style-the-cms-ai-image-presets",
  "fn-ai-pictures/create/shape-and-size",
  "fn-ai-pictures/create/cost",
  "fn-ai-pictures/create/btns-9",
  "fn-ai-pictures/results/created",
  "fn-ai-pictures/results/btns-2",
  "fn-ai-pictures/results/change-only-this-picture",
  "fn-ai-pictures/upload-and-library/add-a-picture",
] as const;

// L6b-31 supplies the crop controls, library search and labelled library list.
const pending = [
  "fn-ai-pictures/size-and-crop/crop-to-the-box",
  "fn-ai-pictures/size-and-crop/btns-3",
  "fn-ai-pictures/size-and-crop/checks",
  "fn-ai-pictures/upload-and-library/search-the-library-same-search-as-the-cms-media-page",
  "fn-ai-pictures/upload-and-library/library",
] as const;

export const spec: SpecFile = {
  lane: "6b",
  entries,
  bindings: {
    [covers[0]]: {
      kind: "widget",
      widget: "ai-pictures",
      covers,
      owns: ["choices.$row.imageMediaId", "choices.$row.image_alt"],
    },
  },
  pending,
  pendingReasons: Object.fromEntries(pending.map(id => [id, "widget control not built yet (lane 6b widget task)"])),
};
