import type { ButtonAction } from "./types";

type DevicePlatform = "ios" | "android" | "other";

export function devicePlatform(ua: string, platform: string, maxTouchPoints: number): DevicePlatform {
  if (/iPhone|iPad|iPod/i.test(ua) || (platform === "MacIntel" && maxTouchPoints > 1)) return "ios";
  return /Android/i.test(ua) ? "android" : "other";
}

export function pickLink(links: NonNullable<ButtonAction["links"]>, platform: DevicePlatform): string {
  return links[platform] || links.other;
}
