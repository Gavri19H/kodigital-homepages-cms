import type { CatalogueControl, CatalogueEntry } from "../../src/admin/leadgen/inspector/types";

type Members = Record<string, Record<string, string>>;
export interface StyleLayout {
  labels: Record<string, string>;
  captions: Record<string, string>;
  parts: Members;
  panels: Record<string, Members>;
}

// Captions are separate from the stable option labels used by bindings,
// actions and saved defaults. Keep shared choices consistent across panels.
const shortCaptions: Record<string, string> = {
  "Stuck to the bottom": "Bottom",
  "Stuck to the top": "Top",
  "Picture on the right": "Picture right",
  "Show above the answers": "Above answers",
  "Photo with label bar": "Photo and bar",
  "Round photo rising above": "Raised round photo",
  "Label on the photo": "Label on photo",
  "Label under the photo": "Label below photo",
  "List with tick boxes": "Tick box list",
  "Stepper − 3 +": "Stepper",
  "From – To boxes": "From/to boxes",
  "Bubble over the handle": "Bubble above handle",
  "One box with calendar": "Calendar field",
  "Calendar on the page": "Inline calendar",
  "By the visitor’s country": "By visitor country",
  "Yes / No buttons": "Yes/no buttons",
  "Label left, answer right": "Label on left",
  "With a line under": "Underlined",
  "Same as the others": "Match others",
  "Keep side by side": "Side by side",
  "Fades into the page": "Fade into page",
  "Hidden until their turn": "Hide upcoming steps",
  "A colour per bar": "Colour per bar",
  "End of the row": "Row end",
  "Pick a theme colour": "Choose theme colour",
  "Top of the screen": "Top",
  "Bottom of the screen": "Bottom",
  "Card over dimmed page": "Dimmed backdrop",
  "Sheet on phones, card on desktop": "Sheet on phones",
  "Ignore for this funnel": "Ignore here",
  "Upload a font file": "Upload font",
  "Step 5 of 52": "Step 5/52",
  "Choose from the library": "Browse library",
  "Under the header, left": "Below header, left",
  "Bar above the header": "Above header",
  "A range of screens": "Screen range",
  "Site settings (trust logos)": "Site trust logos",
  "Site settings (legal links)": "Site legal links",
  "Logo on a bar": "Logo on bar",
  "Test two templates (A/B)…": "Compare templates…",
  "Test against another theme…": "Compare themes…",
  "Hide on this screen": "Hide here",
  "Circle on the left": "Circle on left",
  "Big digits, small cents": "Small cents",
  "Struck in a colour": "Coloured strikethrough",
  "Band above the card": "Band above card",
  "Narrow card on desktop": "Narrow on desktop",
  "Under the Pay button": "Below Pay button",
};

// Assign ids before editing captions or moving fields. A chip row's items
// are its binding inputs, never additional rows. Keep the original ids for
// the binder, change history, defaults and coverage inventory.
export function applyStyleLayout(entries: CatalogueEntry[], layout: StyleLayout): CatalogueEntry[] {
  const names: Record<string, string> = {
    width: "Width", height: "Height", minHeight: "Minimum", heightDesktop: "Desktop",
    size: "Size", corners: "Radius", gap: "Gap", column: "Column", inset: "Inset",
    extend: "Past padding", border: "Border colour", alpha: "Opacity",
  };
  for (const entry of entries) {
    const fields = new Map<string, CatalogueControl>();
    function index(rows: readonly CatalogueControl[]) {
      for (const row of rows) {
        fields.set(row.id, row);
        if (row.items) index(row.items);
        if (row.t === "note" || !(row.tab === "Style" || entry.id.startsWith("theme-") ||
            entry.id === "part-defaults" || entry.id === "screen-settings" && row.tab === "Look")) continue;
        row.label = layout.labels[row.label] ?? row.label;
        if (row.options) row.options = row.options.map(option => {
          if (option.label === "Custom (drag the edge)") return { ...option, label: "Custom" };
          const caption = row.id === "part-button/style/position" && option.label === "After the parts"
            ? "In flow" : shortCaptions[option.label] ?? layout.captions[option.label];
          return caption ? { ...option, caption } : option;
        });
      }
    }
    index(entry.controls);
    function nest(tab: string, links: Members, required: boolean) {
      for (const [parent, axes] of Object.entries(links)) {
        const row = fields.get(tab + "/" + parent);
        for (const [key, leaf] of Object.entries(axes)) {
          const member = fields.get(tab + "/" + leaf);
          if (!member || !row || member.inline) {
            if (required) throw Error("Missing or repeated style binding " + tab + "/" + leaf);
            continue;
          }
          member.inline = key;
          member.label = names[key] ?? member.label;
          row.items = [...row.items ?? [], member];
        }
      }
    }
    for (const [tab, links] of Object.entries(layout.panels)) {
      if (tab.startsWith(entry.id + "/")) nest(tab, links, true);
    }
    if (entry.kind === "part") nest(entry.id + "/style", layout.parts, false);
    function rows(list: readonly CatalogueControl[]): CatalogueControl[] {
      return list.filter(c => !c.inline).map(c => c.t === "group" ? { ...c, items: rows(c.items ?? []) } : c);
    }
    entry.controls = rows(entry.controls);
  }
  return entries;
}
