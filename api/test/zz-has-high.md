# SMALL · which anchors have more than 500 descendants?

**The 51 body calls ask four questions.** They split into 48 A, two B and one C. Three server flags cover all four questions. In particular, 73, 87 and 109 ask about page type even though the other call in each arm depends on a child. Removing just the A arms leaves all three body tests live.

The 225 logs give about 60,137 attached document nodes and 48,763 nodes including the inspector root before the first colour press. The larger CDP counter also includes detached nodes and other documents. Only attached descendants of the actual anchor enter the cutoffs. A large anchor can have a false answer, including a studio body tested for a quote editor.

## Before startup · source audit

**107 candidate calls, 40 distinct questions** in the emitted SMALL markup. A contributes 49 calls and 5 questions, B 17 and 10, C 41 and 28. Three questions cross letters. The studio-or-quote test spans A and B, studio spans A and C, and a direct value button spans B and C.

This inventory uses a browser-free count of the server markup and a review of the anchor paths. The three checkout slots each have about 1,132 descendants, their controls 1,136 and a fieldset 740. That puts even generic control, slot and div tests in scope. The drawer has about 738 and the library about 540. Startup can replace children, add bars, move controls and change visibility. The settled table below takes precedence when available.

Numbers are one-based SIZE call numbers in numeric arm order from `zz-has-back.md`, then left to right. Letters follow `zz-has-abc.md`. Each question is the positive argument of one `:has()`, ignoring insignificant spacing and attribute quoting. Keep negation, target selectors, other conditions and cascade weight. The names below are proposed replacements. Initialize flags at render and clear them when the condition stops holding.

| Letter | SIZE calls | Relative test | Simplest replacement |
|---|---|---|---|
| A | 42–43, 45–52, 59–61, 214 | `[data-builder]` | Emit `body[data-page-builder]` wherever the server emits the builder wrapper. |
| A | 44, 53–58 | `[data-builder] #lg-quote-editor` | Emit `body[data-page-quote]` only for a quote editor inside the builder. |
| A | 62–72, 75–86, 89 | `[data-builder-studio],[data-builder] #lg-quote-editor` | Reuse `body:is([data-page-studio],[data-page-quote])`. No fourth page flag is needed. |
| A | 108, 111–112 | `[data-builder-studio]` | Emit `body[data-page-studio]` in the studio route. Keep the selector for the target inside it. |
| A | 163 | `input[name=auction_mode]` | Give the auction fieldset `.auction-mode` in its template. |
| B | 16–17 | `> [data-part-rows]` | Set `.has-part-rows` on the control when the rows renderer installs its direct child. |
| B | 73, 87 | `[data-builder-studio],[data-builder] #lg-quote-editor` | Reuse `body:is([data-page-studio],[data-page-quote])`. No fourth page flag is needed. |
| B | 126 | `>[data-insp-widget-slot]>.lg-qpanel` | Mark the owning control `.panel-slot` when its widget mounts a direct `.lg-qpanel`. |
| B | 329 | `>legend` | Emit `.with-legend` on fieldsets built with a direct legend. |
| B | 396–397, 424–425 | `> [data-l1-value-button]` | Have the value picker mark the button’s immediate parent `.value-owner` when it inserts or removes the button. |
| B | 419 | `[data-maps-enabled-toggle]` | Give the slot `.maps-toggle` at the maps widget mount. |
| B | 423, 426 | `>.form-label` | Emit `.with-label` on the wrapper that gets the direct label. Update it when compact layout moves that label. |
| B | 451 | `>ol` | Use `[data-insp-widget-slot] > ol` when styling the list. Mark list slots at mount for styles on the slot itself. |
| B | 452–453 | `>button[data-insp-option="← 4 px"]` | Give the slot `.nudge-controls` when rendering the left nudge option. Avoid selecting by the button text. |
| B | 469 | `>[data-p06-outline]` | Give the slot `.outline-action` when it mounts the outline button. |
| C | 21–22 | `[data-studio-module="different-here"]:not([hidden])` | Toggle `[data-here-open]` on the studio root alongside the module’s `hidden` write. Use that ancestor for the inspector too. |
| C | 33 | `[data-part-palette][open]` | Mirror the palette’s native `toggle` on its library aside with `.palette-open`. |
| C | 39 | `[data-insp-entry]:not([hidden]) [data-developer-link]` | Have entry selection set `.has-developer-link` on the root when a shown entry supplies the link. |
| C | 40 | `[data-insp-entry]:not([hidden]) [data-insp-tab]:not([hidden],[data-insp-tab="Content"])` | On entry or tab change, flag the root `.non-content-tab` when a shown entry has a shown non-Content tab. |
| C | 92, 94–95 | `:is(input[type=checkbox],[role=switch])` | Give the slot `.switch-slot` when rendering a checkbox or assigning the switch role. |
| C | 93, 96 | `table,pre` | Set `.wide-content` at widget render for slots with tables or preformatted blocks. Retain the other exclusions. |
| C | 109 | `[data-builder-studio]` | Emit `body[data-page-studio]` in the studio route. Keep the selector for the target inside it. |
| C | 155 | `[data-insp-live-notice]:not([hidden])` | Update `[data-notice-open]` on the studio alongside the notice’s `hidden` write. |
| C | 156–159 | `[data-funnel-panel]:not([hidden])` | Mirror the funnel panel’s `hidden` state once as `[data-funnel-open]` on the studio. Reuse it for the grid and inspector. |
| C | 175–176, 179–182 | `>[data-studio-drawer-panel=validation]:not([hidden])` | Expose `[data-drawer-view=validation]` on the drawer while the validation panel is shown. |
| C | 375 | `[data-insp-control$="/question-label-on-the-page"]:not([hidden]) [data-insp-option]` | Set `[data-question-options]` directly on the car phone settings row when the question-label row shows options. |
| C | 377 | `[data-insp-control$="/show-each-answer-s-small-line-under-its-label"]:not([hidden]) input` | Set `[data-subtitle-input]` on the car phone settings row when the subtitle row shows an input. |
| C | 389 | `>[data-plain-value]` | Have the plain-value renderer toggle `.plain-value` on the control alongside the readout. |
| C | 427 | `>button[aria-pressed]+button[aria-pressed]` | Mark `.pressed-pair` on the immediate button group when rendering adjacent buttons with `aria-pressed`, including false. |
| C | 434 | `>table:last-child` | Add `.ends-in-table` to the wrapper when placing the table. Clear it when appending an alert. |
| C | 435, 439 | `>button+button` | Add `.button-pair` on the action row when rendering adjacent buttons. |
| C | 436 | `>button:is([aria-pressed],[data-l1-value-button])` | Flag `.has-special-action` when a direct button gains `aria-pressed` or a value picker marker. |
| C | 437 | `>button` | Mark `.button-row` at button insertion and clear it when the last direct button leaves. |
| C | 438 | `>[data-l1-value-button]` | Have the value picker mark the button’s immediate parent `.value-owner` when it inserts or removes the button. |
| C | 440 | `>:not(button,output)` | Mark `.actions-only` when all element children are buttons or outputs. Use it for the negated test. |
| C | 441 | `>button:is([role=tab],[aria-pressed],[data-l1-value-button])` | Flag `.tagged-action` for a direct tab, pressed-state or value button. Keep the tab variant distinct. |
| C | 447 | `>button:last-child` | Give the action wrapper `.ends-in-button` when its last element is a button. Refresh after preview insertion. |
| C | 448 | `>input:last-child` | Give the input wrapper `.ends-in-input` when its last element is an input. Refresh after chip insertion. |
| C | 449 | `>select+button+button` | Target `select + button + button` under the same permitted wrappers. |
| C | 456 | `[data-insp-list],.lg-choice-list` | Flag `.list-control` on the control at list mount and clear it on replacement. |
| C | 463 | `[data-insp-entry]:not([hidden])` | Set `.entry-open` on the inspector cell in the entry show and hide path. |
| C | 470 | `>.form-label~[data-choice-bar]` | Have the bar renderer mark `.labelled-bar` on the control if a label precedes the bar. Clear it on removal. |
| C | 471 | `[data-frame-panel]:not([hidden])` | Mirror the frame panel’s `hidden` write as `[data-frame-open]` on its inspector cell. |

<!-- settled -->
## Settled BASE above 500

The 225 logs have no per-call census. The first successful size run fills this section from its opening BASE and also prints it as `HIGH` lines. The offline load check uses synthetic boundary values and leaves this section alone.
<!-- settled -->

## Reading the experiment

* The default run brackets all seven switches with BASE, H at the start and H, BASE at the end. `SWITCHES=BIG5000,BIG500,BIG50,REST500,ONE-BODY,ONE-PANEL,ONE-ROW` also accepts subsets. Start comparisons require both panel and page SAME against the corresponding opening BASE trial. Colour and Reset share the initial marks. AFTER is diagnostic.
* The first settled BASE before the colour press supplies all 477 sizes once. Each query includes the path through the carrier, expands nested parents and isolates the relevant selector-list branch. It keeps earlier ancestor conditions and static qualifications, drops the carrier’s relational tests and ignores the later target. Hidden elements count. A missing anchor gives three zeros. A leaf counts as an anchor with zero descendants. Sums count overlap once per matching anchor.
* `SIZE | number | file:line | letter | anchors | biggest | sum` sorts by biggest, then sum, then number. Paths start at `api/src/admin/leadgen/`. `OVER` counts calls strictly above each threshold. BIG freezes only those calls. REST500 freezes the complement, including exactly 500. As in the earlier subsets, subframes stay at H.
* ONE-BODY restores call 111 (arm 103, studio body). ONE-PANEL restores call 39 (arm 036, inspector root). ONE-ROW restores 50 single-call arms with matching anchors below 50, preferring non-leaves in call order. `GIVE BACK` lists the chosen numbers.
* Compare the largest gap and long-task sum for colour and Reset against both controls. If BIG500 tracks H, REST500 tracks BASE and a single large add-back restores the gap while 50 small ones do not, that supports the anchor-size hypothesis. A matching anchor alone does not establish that the engine evaluated the test, scanned the whole subtree or used a particular cache.
