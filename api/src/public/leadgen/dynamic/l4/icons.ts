import { LEADGEN_ICONS, leadgenIconSvg } from "../../components/icons.generated";

const BUTTON_ICON_PX = 20;

function glyph(path: string): string {
  return `<svg width="${BUTTON_ICON_PX}" height="${BUTTON_ICON_PX}" viewBox="0 0 24 24" fill="currentColor"><path d="${path}"/></svg>`;
}

export const L4_EXTRA_ICONS: Record<string, string> = {
  apple: glyph("M12 7c0-2.8 2-4.8 5-5-.1 2.8-2 4.9-5 5Zm.2 1.2c2 0 3.1-1.5 5.4-.9 1.2.3 2.1 1 2.8 2-2.7 1.6-3 5.3.3 7-1 2.7-2.8 5.7-4.8 5.7-1.4 0-2.1-.9-3.6-.9s-2.3.9-3.5.9c-2.6 0-5.7-5.8-5.7-9.8C3.1 9.4 5 7 7.9 7c2.1 0 2.9 1.2 4.3 1.2Z"),
  "google-play": glyph("M4 3.8 12.2 12 4 20.2V3.8Zm1.8-1.1 10.7 6.2-3.2 2.2-7.5-8.4Zm8.5 9.3 3.6-2.5 3.5 2c.4.2.4.8 0 1l-3.5 2-3.6-2.5Zm-1 1 3.2 2.2-10.7 6.1 7.5-8.3Z"),
  copy: glyph("M7 2h12a2 2 0 0 1 2 2v13h-2V4H7V2ZM5 6h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm0 2v12h10V8H5Z"),
  // The catalogue's "Arrow →" Button icon.
  "arrow-right": glyph("M4 11h12.2l-5.6-5.6L12 4l8 8-8 8-1.4-1.4 5.6-5.6H4v-2Z"),
};

export function buttonIconSvg(name: unknown): string | undefined {
  if (typeof name !== "string" || name === "none") return undefined;
  if (Object.hasOwn(L4_EXTRA_ICONS, name)) return L4_EXTRA_ICONS[name];
  if (Object.hasOwn(LEADGEN_ICONS, name)) return leadgenIconSvg(name, BUTTON_ICON_PX);
}
