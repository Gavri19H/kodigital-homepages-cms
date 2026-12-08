// G-J2: admin previews ask for plain /media/ pictures (the admin host has no
// image resizing); visitor renders keep their /cdn-cgi/image/ addresses.
import { afterEach, expect, it } from "vitest";
import { configureImageTransforms } from "../src/env";
import { funnelImageAttrs } from "../src/public/leadgen/components/presets";
import * as images from "../src/public/templates/responsive-img";

afterEach(() => configureImageTransforms(undefined));

const card = () => funnelImageAttrs("/media/2026/12/07/a b.png", "Before", 32, 32);
const block = () => images.responsiveImg({ src: "2026/12/07/stage.png", alt: "Stage", width: 640, height: 360 });

it("renders answer-card and picture-block images with plain /media/ inside the admin preview scope", () => {
  const scoped = images.withPlainMediaUrls(() => ({ card: card(), block: block() }));
  expect(scoped.card).toBe('src="/media/2026/12/07/a%20b.png" alt="Before" width="32" height="32"');
  expect(scoped.block).toContain('src="/media/2026/12/07/stage.png"');
  expect(scoped.block).not.toContain("srcset");
  expect(JSON.stringify(scoped)).not.toContain("/cdn-cgi/");
});

it("keeps the visitor addresses byte-identical before, after and outside the scope", () => {
  const before = { card: card(), block: block() };
  expect(before.card).toContain('src="/cdn-cgi/image/height=64,fit=scale-down,format=auto,quality=75/media/2026/12/07/a%20b.png"');
  expect(before.block).toContain("/cdn-cgi/image/width=1280,quality=75,format=auto/media/2026/12/07/stage.png");
  images.withPlainMediaUrls(() => card());
  expect({ card: card(), block: block() }).toEqual(before);
  expect(() => images.withPlainMediaUrls(() => { throw new Error("render failed"); })).toThrow("render failed");
  expect({ card: card(), block: block() }).toEqual(before);
});

it("refuses an asynchronous render so the scope can never leak into another request", async () => {
  const pending = Promise.resolve("<p></p>");
  expect(() => images.withPlainMediaUrls(() => pending)).toThrow("synchronous");
  await pending;
  expect(card()).toContain("/cdn-cgi/image/");
});

it("leaves a worker with transforms turned off on plain /media/ either way", () => {
  configureImageTransforms("off");
  expect(card()).toBe(images.withPlainMediaUrls(card));
  expect(card()).not.toContain("/cdn-cgi/");
});
