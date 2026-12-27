// T127 row 2: every setting of Layout and Settings as at 95e46a291 (INVENTORY.md and a walk on that version), known by the path it stores.
// [words of today, stored path, how many choices it offers (0: a switch or a text), its name where the path can't be seen or is another one, its kind]
export type Setting = readonly [string, RegExp | null, number, RegExp?, RegExp?];
const p = (path: string) => new RegExp("(^|\\.)" + path.replace(/\./g, "\\.").replace(/\*/g, "[^.]*") + "$");
export const TABLE: Record<string, readonly Setting[]> = {
  "Background and Back button": [
    ["Colour of the page", p("background.role"), 14], ["Background image", null, 0, /background image|^picture|^image|choose/i], ["Style", p("frame_background.place.variant"), 3], ["Width on desktop", p("section_slot.max_width_px"), 0], ["Side margin on phones", p("mobile.side_margin_px"), 0],
    ["Alignment of the content", null, 0, /align/i], ["Card around the questions", p("section_slot.card"), 3], ["Padding", p("section_slot.padding"), 4], ["Benefit bar", p("benefit_bar.enabled"), 0], ["A benefit's icon", p("benefit_bar.items.0.icon"), 8], ["A benefit's words", p("benefit_bar.items.0.text"), 0],
    ["Look of Back", p("back_button.place.variant"), 6], ["Where Back stands", p("back.position"), 6], ["Label of Back", p("back.label"), 0], ["Back on the first screen", p("back.history_fallback"), 0],
  ],
  "Header and logo": [
    ["Show the header", p("header_row.box.visible"), 0], ["Which logo", p("header.logo_source"), 3], ["Logo size", /(^|\.)(header_logo\.place\.variant|header\.logo_size)$/, 3], ["Logo size on phones", /(header_logo\.place\.variant@phone|mobile\.logo_size)$/, 4], ["Row height", /header\.row_height_px$|header_row\.size\.[^.]+$/, 0, /height/i], ["Alignment", p("header_row.place.content_align"), 3],
    ["Brand name", p("header_name.box.visible"), 0], ["The brand name's words", null, 0, /name|words/i, /text/], ["Stays on top", p("header.sticky"), 0], ["Background", p("header_row.box.fill.colour"), 14], ["Tagline", p("header.tagline_source"), 0], ["Own tagline", p("header.tagline"), 0], ["Secure badge", p("header_badge.box.visible"), 0], ["Badge text", p("header.secure_badge.text"), 0],
    ["Header call button", p("header.cta.enabled"), 0], ["Its label", p("header.cta.label"), 0], ["Its phone number", p("header.cta.tel"), 0], ["Its link", p("header.cta.href"), 0], ["Disclosure link in the header", p("header.disclosure_link"), 0],
  ],
  Progress: [
    ["Style", p("progress.style"), 8], ["Marker", p("progress.icon"), 7], ["First step's name", p("steps.sections.segments.0.label"), 0], ["Second step's name", p("steps.sections.segments.1.label"), 0], ["Variable in a step", null, 0, /variable/i], ["Remove a step", null, 0, /^remove/i], ["Add a step", null, 0, /^\+? ?add( a)?( step)?$/i],
    ["Screens without the count", p("steps.counter.hide_on.*"), 0], ["Screens without the bar", p("steps.sections.hide_on.*"), 0], ["Hide outside steps", p("steps.sections.hide_unmapped"), 0], ["Count the current screen", p("steps.sections.count_current"), 0], ["Fills by", null, 2, /fill/i], ["Step look", null, 3, /step look|look|segments/i], ["Counter in the header", null, 3, /^Step 5 of 52$/], ["Its side", null, 2, /side|where|counter/i], ["Its total", null, 0, /total/i, /number|text/], ["Its start", null, 0, /start|offset/i, /number|text/],
    ["Colour", p("progress_fill.box.fill.colour"), 14], ["Track", p("theme.dyn.visuals.track"), 14], ["Label", p("progress_label.place.variant"), 0], ["Active steps", p("progress_label.state.picked.text_colour"), 14], ["Upcoming steps", p("progress_label.state.upcoming.text_colour"), 14], ["Alignment", p("progress_row.text.align"), 3], ["Position", p("progress_row.place.region"), 4],
    ["Position on phones", p("progress_row.place.region@phone"), 3], ["Thickness", p("progress_track.size.height"), 3], ["Width", p("progress_row.size.row_width"), 2], ["Width on desktop", p("progress_row.size.width@desktop"), 0], ["Stays on top", p("progress.sticky"), 0], ["Sticky height", p("progress_row.state.stuck.min_height"), 0], ["Sticky space above", p("progress_row.state.stuck.above"), 0], ["Sticky padding", p("progress_row.state.stuck.pad_y"), 0],
  ],
  Disclosure: [
    ["Show", p("disclosure.enabled"), 0], ["Where", p("legal_text.place.region"), 4], ["Link label", p("disclosure.link_label"), 0], ["Text", p("disclosure.text"), 0], ["An entry's place", p("disclosure.entries.0.location"), 2], ["An entry's mode", null, 2, /mode|opens/i], ["An entry's label", p("disclosure.entries.0.link_label"), 0], ["An entry's alignment", p("disclosure.entries.0.align"), 3], ["An entry's text", p("disclosure.entries.0.text"), 0],
  ],
  "Logos and images": [
    ["Show", p("brand_logos.enabled"), 0], ["Layout", p("brand_strip.place.variant"), 2], ["Where", p("brand_strip.place.brand_slot"), 4], ["Alignment", p("brand_strip.place.frame_align"), 3], ["Show on", p("brand_logos.pages.mode"), 4], ["A logo's address", p("brand_logos.items.0.url"), 0], ["A logo's alt text", p("brand_logos.items.0.alt"), 0], ["A logo's size", /brand_\w+\..*siz/, 3, /size/i],
    ["An image's address", p("images.0.url"), 0], ["An image's alt text", p("images.0.alt"), 0], ["An image's place", p("images.0.slot"), 4], ["An image's size", /image\w*\..*siz/, 3, /size/i], ["An image's alignment", /images\.0\.align$|frame_align\.items\.\w+$/, 3], ["Hover caption", p("images.0.tooltip"), 0], ["An image's screens", p("images.0.pages.mode"), 4],
    ["Portrait", null, 8, /portrait/i], ["Generate", null, 0, /^generate/i], ["Trust logos", p("trust_strip.enabled"), 0], ["Trust logos from", p("trust_strip.source"), 2],
  ],
  Footer: [
    ["Show", p("footer.enabled"), 0], ["Background", p("footer_row.box.fill.colour"), 14], ["Text", p("footer_row.text.colour"), 14], ["Links", p("footer.palette_scope.link"), 14], ["Font", p("footer_row.text.font"), 12], ["Text size", p("footer.typography_scope.size"), 4], ["Underline", p("footer.link_underline"), 0], ["Between links", p("footer.link_separator"), 0], ["Space between blocks", p("footer.block_gap"), 5],
    ["Hide on phones", p("footer.hide_on_mobile"), 0], ["A block's kind", p("footer.blocks.0.type"), 9], ["A block's alignment", null, 3, /align/i], ["A block's text", p("footer.blocks.0.text"), 0],
  ],
  "Buttons and free text": [
    ["A button's place", p("cta_slots.0.slot"), 4], ["A button's label", null, 0, /label|text|phone/i], ["Its phone", p("cta_slots.0.tel"), 0], ["Its link", p("cta_slots.0.href"), 0], ["Its alignment", p("cta_slots.0.align"), 3], ["A condition's match", null, 2, /match/i], ["A condition's field", p("cta_slots.0.condition.when"), 5], ["Its comparison", p("cta_slots.0.condition.op"), 2], ["Its value", p("cta_slots.0.condition.value"), 0],
    ["A text's place", p("free_text.0.slot"), 4], ["A text's alignment", /body_text\.place\.frame_align\.items\.\w+$|free_text\.0\.align$/, 3], ["A text's size", /free_text\.0\.typography\.size$|body_text\.text\.size/, 5], ["A text's colour", null, 14, /colou?r/i], ["A text's screens", null, 4, /show on|screens|pages/i], ["A block's type", null, 3, /type|block/i], ["A block's words", p("free_text.0.blocks.0.html"), 0],
  ],
  Redirect: [
    ...["badge_on", "badge_text", "headline", "message_on", "message", "countdown_line", "stay_label", "shadow", "show_seconds", "only_headline", "only_message", "only_link"].map(k => [k, p("redirect." + k), 0] as const),
    ...["background_role", "border_role", "badge_role", "badge_bg_role", "headline_role", "text_role", "animation_role", "track_role"].map(k => [k, p("redirect." + k), 14] as const),
    ["Corners", p("info_card.box.corner_preset"), 3], ["Headline size", p("redirect.headline_size"), 3], ["Animation", p("redirect.animation"), 5], ["Animation size", p("redirect.animation_size"), 3], ["Preview of the banner", null, 0, /banner/i], ["Preview of the animation", null, 0, /preview.*animation|animation only/i], ["Reset", null, 0, /^reset/i],
  ],
};
