// Binding metadata is safe to import while the inspector registries are still being assembled.
export const IDS = ["r6-p04", "r6-p04-2", "r6-p04-3"] as const;

export function questionField(id: string, use: string, path: string, otherPaths: readonly string[] = []) {
  return { kind: "widget", widget: IDS[0], covers: [id], owns: [path, ...otherPaths], config: { use, path } } as const;
}
export function questionTool(id: string, use: string) {
  return { kind: "widget", widget: IDS[2], covers: [id], owns: [], config: { use } } as const;
}

export const fieldLook = {
  kind: "scalar", owner: "part", key: "KR6-P04-03", path: "props.dyn.field_appearance.look", absentOption: "Label above",
  valueMap: [
    { option: "Label above", stored: "above" }, { option: "Label inside", stored: "inside" },
    { option: "Box only", stored: "box" }, { option: "Underline", stored: "underline" },
  ],
} as const;

/** olderFirst: the page draws a colour in the older place over the newer one. */
export function iconColour(id: string, inherited: string, olderFirst = false) {
  return { ...questionField(id, "icon-colour", "props.dyn.field_appearance.icon_colour", ["design_overrides.iconColor"]),
    config: { use: "icon-colour", path: "props.dyn.field_appearance.icon_colour", inherited, olderFirst } } as const;
}
