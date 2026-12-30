# SMALL selector audit by update time

**81 A, 150 B, 209 C.** The 231 A+B arms use **106 distinct boolean attributes** for 243 calls. A uses 30, B uses 81 and they share `data-has-studio-or-quote`, `data-has-input-inside`, `data-has-sole-screen`, `data-has-label-child`, `data-has-checkbox-child`.

The five most used in A+B are `data-has-studio-or-quote` × 26, `data-has-checkbox-child` × 18, `data-has-builder` × 14, `data-has-quote-builder` × 7, `data-has-label-child` × 7. Counts are calls, including both copies of the checkbox test in 381. Each distinct relative test gets one name across anchors. Quotes and insignificant whitespace do not distinguish tests. Tag restrictions, combinators and negations matter. These are proposed names, independent of the temporary numbered marks in the harness.

## How to read the rows

IDs and CSS locations follow `zz-has-back.md` in emission order. Paths start at `api/src/admin/leadgen/`. Commas after a line number refer to more lines in that file. The writer column names representative construction or mutation sites. For browser state it identifies the control that receives the native change. For shared controls, every renderer of that shape would need the same mark.

* A means the server can mark the page, screen or fixed control when emitting it. B means a render, mount or row replacement must write the mark, including clearing it on a reused parent. C means keep the test live. The C names describe the state that a replacement would have to track.
* Mark the anchor when the relative test is true, even inside `:not()`. Keep all surrounding conditions live. Marks, anchors and writers follow the calls in selector order. A single anchor applies to every listed call unless separated by a slash. The latest changing test sets the letter for the entire arm. For example, 070 and 083 need both the body flag and a rendered child flag.

## Conservative calls

* 003–008 and 116 cover containers where even transient buttons can change the answer. 009, 287 and 423 can gain a neighbouring note. 025, 102 and 259 include asynchronous messages or conditional chips. Some writers may never reach a particular anchor in SMALL.
* 087–089 can gain a switch role on reveal. 130 follows a board row between tabs, whereas 273–274 and 279–280 target Settings and Name outside the board’s covered tabs (inspector/spec/funnel-screens/fn-board.ts:11–20). Keep those on the mount path. 179 moves between two live entries. 194–195 have multiple checkbox wrappers and no confirmed direct match in the current template, so recheck on render. 224, 252, 328 and 433 can lose their bar on fit or visibility changes. 254 can lose its details on resize. 327 depends on the first visible setting and a dot. 365 tests a node inserted when an input is disabled. 419 can gain a mirror select on resize.
* 397 and 404–406 ask about presence, including adjacent children. Flipping true to false alone is harmless. A first attribute write, a newly inserted child or a removed button can matter. Some candidate groups are excluded outside the test. Keep C pending a tighter proof. The same caution applies to last-child and adjacency tests 403, 411 and 412.
* 023, 024 and 297 use the shell draw boundary. 400 and 402 can change inside the existing switch on unit selection. 436–439 depend on button construction while 440 can gain a preview on the first token.

## Measurements

Use `SWITCHES=H-only-A,H-only-B,H-only-AB,H-only-C,H-A,H-B,H-C` or run `SWITCHES=HALVE-AB` alone. The H-only modes freeze the named sets. H minus a letter restores it. H-C and H-only-AB are equivalent. BASE and H open each run, H and BASE close it. Subframes stay at H for subsets. The original marks span the colour and Reset pair. The initial panel and page must match the corresponding first BASE trial. AFTER comparisons are diagnostic.

HALVE-AB tries only A+B first. A pass requires all four paired medians within ±15% of opening H. On success only A+B is split. On a valid miss the search starts from H with separate A+B and C halves. Each probe subtracts from the last accepted set. An invalid probe stops the search without accepting it. A time-limited result is an upper bound. This audit makes no new browser timing or post-edit equivalence claim.

## All 440 arms

| ID | CSS source | Class | Writer and update | Mark on | Proposed attribute and relative test |
|---:|---|:---:|---|---|---|
| 001 | `ui-section-studio.ts:4493` | C | ui-section-studio.ts:17751 toggle click | `row .lg-choice-style` | `data-has-style-open` `> .lg-choice-style-panel:not([hidden])` |
| 002 | `dynamic/l6/inspector.ts:59` | C | dynamic/var-picker.ts:310,325 renderChips on input | `control [data-l6-value]` | `data-has-var-clear` `[data-dyn-var-clear]` |
| 003 | `inspector/layout.ts:158` | C | look-panel/shell.ts:562,566 draw plus dynamic/var-picker.ts:325 clear button on input | `row/fold [data-insp-empty]` | `data-has-control-inside` `input, select, textarea, button, dialog, [role="dialog"]` |
| 004 | `inspector/layout.ts:159` | C | look-panel/shell.ts:562,566 draw plus dynamic/var-picker.ts:325 clear button on input | `row/fold [data-insp-empty]` | `data-has-control-inside` `input, select, textarea, button, dialog, [role="dialog"]` |
| 005 | `inspector/layout.ts:160` | C | look-panel/shell.ts:562,566 draw plus dynamic/var-picker.ts:325 clear button on input | `row/fold [data-insp-empty]` | `data-has-control-inside` `input, select, textarea, button, dialog, [role="dialog"]` |
| 006 | `inspector/layout.ts:161` | C | look-panel/shell.ts:562,566 draw plus dynamic/var-picker.ts:325 clear button on input | `row/fold [data-insp-empty]` | `data-has-control-inside` `input, select, textarea, button, dialog, [role="dialog"]` |
| 007 | `inspector/layout.ts:161` | C | look-panel/shell.ts:562,566 draw plus dynamic/var-picker.ts:325 clear button on input<br>inspector/render.ts:272 renderFieldBody · dynamic/l2/units.ts:15 unitsHtml | `row/fold [data-insp-empty] / control .form-label or legend` | `data-has-control-inside` `input, select, textarea, button, dialog, [role="dialog"]`<br>`data-has-field-inside` `input, select, textarea` |
| 008 | `inspector/layout.ts:162` | C | look-panel/shell.ts:562,566 draw plus dynamic/var-picker.ts:325 clear button on input | `row/fold [data-insp-empty]` | `data-has-control-inside` `input, select, textarea, button, dialog, [role="dialog"]` |
| 009 | `inspector/layout.ts:163` | C | inspector/render.ts:244,247 unit · inspector/engine.ts:1195,1205 availability note<br>inspector/render.ts:244,246,247 price unit · inspector/engine.ts:1195,1205 sibling note excluding alerts | `control number input / price input` | `data-has-next-span` `+ span:not([hidden])`<br>`data-has-next-unit` `+ span:not([hidden], [role="alert"])` |
| 010 | `inspector/layout.ts:166` | B | dynamic/l2/units.ts:15 unitsHtml · dynamic/l6/inspector.ts:10 radioGroup · inspector/widgets/r6/p16.ts:142 load | `control label` | `data-has-radio-child` `> input[type="radio"]` |
| 011 | `inspector/layout.ts:167` | B | dynamic/l2/units.ts:15 unitsHtml · dynamic/l6/inspector.ts:10 radioGroup · inspector/widgets/r6/p16.ts:142 load | `control label` | `data-has-radio-child` `> input[type="radio"]` |
| 012 | `inspector/layout.ts:169` | C | dynamic/l2/units.ts:316 checked and native selection | `control label` | `data-has-radio-on` `> input[type="radio"]:checked` |
| 013 | `inspector/layout.ts:170` | C | dynamic/l2/units.ts:15 native keyboard focus | `control label` | `data-has-radio-focus` `> input[type="radio"]:focus-visible` |
| 014 | `inspector/layout.ts:172` | B | inspector/widgets/r6/p13.ts:686 p13DrawRows | `row inspector control` | `data-has-part-rows` `> [data-part-rows]` |
| 015 | `inspector/layout.ts:172` | B | inspector/widgets/r6/p13.ts:686 p13DrawRows | `row inspector control` | `data-has-part-rows` `> [data-part-rows]` |
| 016 | `inspector/layout.ts:173` | B | inspector/widgets/r6/p13.ts:686 p13DrawRows | `row inspector control` | `data-has-part-rows` `> [data-part-rows]` |
| 017 | `inspector/layout.ts:174` | B | inspector/widgets/r6/p13.ts:686 p13DrawRows | `row inspector control` | `data-has-part-rows` `> [data-part-rows]` |
| 018 | `look-panel/style.ts:10` | C | look-panel/panel.ts:198 expanded | `control [data-look-kind]` | `data-has-kind-open` `> [aria-expanded="true"]` |
| 019 | `look-panel/style.ts:18` | C | looks-copy/studio.ts:630,645 root.hidden | `whole page .studio-root` | `data-has-here-visible` `[data-studio-module="different-here"]:not([hidden])` |
| 020 | `look-panel/style.ts:19` | C | looks-copy/studio.ts:630,645 root.hidden | `panel root .studio-cell-inspector` | `data-has-here-visible` `[data-studio-module="different-here"]:not([hidden])` |
| 021 | `look-panel/style.ts:21` | C | inspector/engine.ts:1708 panel.hidden · look-panel/panel.ts:143 kind | `panel root template host` | `data-has-defaults-visible` `[data-insp-entry="part-defaults"]:not([hidden]) [data-look-kind]` |
| 022 | `look-panel/style.ts:22` | C | look-panel/panel.ts:151 status text | `control look save` | `data-has-next-status` `+ [data-look-status]:not(:empty)` |
| 023 | `look-panel/style.ts:35` | B | look-panel/shell.ts:219,566 input in draw | `control [data-look-input]` | `data-has-colour-inside` `[data-look-control="colour"]` |
| 024 | `look-panel/style.ts:36` | B | look-panel/shell.ts:219,289,311,566 input in draw | `row key or preset` | `data-has-complex-look` `[data-look-control="colour"], [data-look-control="switch"], [data-look-control="object"]` |
| 025 | `studio/messages.ts:102` | C | studio/messages.ts:37 panelNote rewrites kind on existing element | `row studio note` | `data-has-next-plain` `+.studio-note.is-plain` |
| 026 | `studio/outline.ts:121` | C | studio/outline.ts:839,2073 rename and renderIssues | `row outline line` | `data-has-outline-extra` `>[data-outline-issue],>[data-outline-name-editor]` |
| 027 | `studio/outline.ts:131` | B | studio/outline.ts:601,609 drawParts | `control outline row` | `data-has-outline-text` `[data-outline-words],[data-outline-number]` |
| 028 | `studio/outline.ts:142` | C | studio/outline.ts:1019,1025 syncSelection | `row outline line` | `data-has-child-selected` `>[data-outline-selected]` |
| 029 | `studio/outline.ts:144` | C | studio/outline.ts:1019,1025 syncSelection | `row outline line` | `data-has-child-selected` `>[data-outline-selected]` |
| 030 | `studio/outline.ts:144` | C | studio/outline.ts:1019,1025 syncSelection | `row outline line` | `data-has-child-selected` `>[data-outline-selected]` |
| 031 | `studio/outline.ts:146` | C | ui-section-studio.ts:4152 native details · studio/workspace.ts:556 | `panel root library` | `data-has-palette-open` `[data-part-palette][open]` |
| 032 | `studio/add-part.ts:376` | C | studio/add-part.ts:336 native focus · studio/workspace.ts:556 | `part palette` | `data-has-search-focus` `[data-part-search]:focus` |
| 033 | `studio/preview.ts:105` | C | studio/preview.ts:873 status text | `control preview controls` | `data-has-preview-empty` `[data-preview-status]:empty` |
| 034 | `studio/preview.ts:106` | C | studio/preview.ts:875 retry.hidden<br>studio/preview.ts:873 status text | `control preview controls` | `data-has-retry-hidden` `[data-preview-retry][hidden]`<br>`data-has-preview-empty` `[data-preview-status]:empty` |
| 035 | `studio/preview.ts:107` | C | studio/preview.ts:875 retry.hidden | `control preview controls` | `data-has-retry-hidden` `[data-preview-retry][hidden]` |
| 036 | `studio/play.ts:545` | C | inspector/engine.ts:583,1708 link and panel.hidden | `panel root [data-insp-root]` | `data-has-developer-visible` `[data-insp-entry]:not([hidden]) [data-developer-link]` |
| 037 | `studio/play.ts:546` | C | inspector/engine.ts:1708,2721 panel and tab visibility | `panel root [data-insp-root]` | `data-has-extra-tab` `[data-insp-entry]:not([hidden]) [data-insp-tab]:not([hidden],[data-insp-tab="Content"])` |
| 038 | `looks-copy/studio.ts:978` | C | looks-copy/here-panel.ts:55,58 mark adds/removes on edit | `row [data-look-key]` | `data-has-here-dot` `[data-here-dot]` |
| 039 | `builder-design.ts:47` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 040 | `builder-design.ts:47` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 041 | `builder-design.ts:47` | A | ui.ts:270 builder wrapper · ui-quotes.ts:1364 quote root | `whole page body` | `data-has-quote-builder` `[data-builder] #lg-quote-editor` |
| 042 | `builder-design.ts:55` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 043 | `builder-design.ts:56` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 044 | `builder-design.ts:57` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 045 | `builder-design.ts:59` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 046 | `builder-design.ts:60` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 047 | `builder-design.ts:61` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 048 | `builder-design.ts:62` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 049 | `builder-design.ts:63` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 050 | `builder-design.ts:63` | A | ui.ts:270 builder wrapper · ui-quotes.ts:1364 quote root | `whole page body` | `data-has-quote-builder` `[data-builder] #lg-quote-editor` |
| 051 | `builder-design.ts:64` | A | ui.ts:270 builder wrapper · ui-quotes.ts:1364 quote root | `whole page body` | `data-has-quote-builder` `[data-builder] #lg-quote-editor` |
| 052 | `builder-design.ts:65` | A | ui.ts:270 builder wrapper · ui-quotes.ts:1364 quote root | `whole page body` | `data-has-quote-builder` `[data-builder] #lg-quote-editor` |
| 053 | `builder-design.ts:66` | A | ui.ts:270 builder wrapper · ui-quotes.ts:1364 quote root | `whole page body` | `data-has-quote-builder` `[data-builder] #lg-quote-editor` |
| 054 | `builder-design.ts:67` | A | ui.ts:270 builder wrapper · ui-quotes.ts:1364 quote root | `whole page body` | `data-has-quote-builder` `[data-builder] #lg-quote-editor` |
| 055 | `builder-design.ts:68` | A | ui.ts:270 builder wrapper · ui-quotes.ts:1364 quote root | `whole page body` | `data-has-quote-builder` `[data-builder] #lg-quote-editor` |
| 056 | `builder-design.ts:69` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 057 | `builder-design.ts:70` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 058 | `builder-design.ts:71` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 059 | `builder-design.ts:73` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 060 | `builder-design.ts:75` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 061 | `builder-design.ts:76` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 062 | `builder-design.ts:77` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 063 | `builder-design.ts:78` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 064 | `builder-design.ts:79` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 065 | `builder-design.ts:80` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 066 | `builder-design.ts:81` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 067 | `builder-design.ts:82` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 068 | `builder-design.ts:83` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 069 | `builder-design.ts:84` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 070 | `builder-design.ts:85` | B | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote<br>dynamic/var-picker.ts:85,96 renderList (416) | `whole page body / control picker button` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor`<br>`data-has-var-screen` `.var-screen` |
| 071 | `builder-design.ts:86` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 072 | `builder-design.ts:87` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 073 | `builder-design.ts:88` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 074 | `builder-design.ts:89` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 075 | `builder-design.ts:90` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 076 | `builder-design.ts:91` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 077 | `builder-design.ts:92` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 078 | `builder-design.ts:93` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 079 | `builder-design.ts:95` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 080 | `builder-design.ts:96` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 081 | `builder-design.ts:97` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 082 | `builder-design.ts:98` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 083 | `builder-design.ts:99` | B | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote<br>dynamic/var-picker.ts:237 sampleFor | `whole page body / control preview div` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor`<br>`data-has-output-child` `>output` |
| 084 | `builder-design.ts:100` | A | ui-section-studio.ts:4145 studio · ui.ts:270 and ui-quotes.ts:1364 quote | `whole page body` | `data-has-studio-or-quote` `[data-builder-studio],[data-builder] #lg-quote-editor` |
| 085 | `builder-design.ts:103` | C | dynamic/l3/container.ts:54 native keyboard focus | `control label` | `data-has-radio-focus` `>input[type=radio]:focus-visible:focus-visible` |
| 086 | `builder-design.ts:110` | C | studio/outline.ts:525 drawLine label receives native focus | `row outline line` | `data-has-row-focus` `>[data-outline-row]:focus-visible` |
| 087 | `builder-design.ts:119` | C | inspector/widgets/r6/p02.ts:738 exclusiveControl · inspector/layout.ts:324,345 studioShape assigns switch role after visibility filtering<br>inspector/widgets/r6/p07.ts:395,408 populate · ui-section-studio.ts:3915 renderStudioDrawer | `control widget slot` | `data-has-switch-inside` `:is(input[type=checkbox],[role=switch])`<br>`data-has-table-or-pre` `table,pre` |
| 088 | `builder-design.ts:120` | C | inspector/widgets/r6/p02.ts:738 exclusiveControl · inspector/layout.ts:324,345 studioShape assigns switch role after visibility filtering | `control widget slot` | `data-has-switch-inside` `:is(input[type=checkbox],[role=switch])` |
| 089 | `builder-design.ts:121` | C | inspector/widgets/r6/p02.ts:738 exclusiveControl · inspector/layout.ts:324,345 studioShape assigns switch role after visibility filtering<br>inspector/widgets/r6/p07.ts:395,408 populate · ui-section-studio.ts:3915 renderStudioDrawer | `control widget slot` | `data-has-switch-inside` `:is(input[type=checkbox],[role=switch])`<br>`data-has-table-or-pre` `table,pre` |
| 090 | `builder-design.ts:156` | B | inspector/render.ts:272 renderFieldBody · dynamic/l2/units.ts:15 unitsHtml | `control label` | `data-has-choice-inside` `input[type=checkbox],input[type=radio]` |
| 091 | `builder-design.ts:215` | C | looks-copy/studio.ts:415,758 error retry insertion | `control alert` | `data-has-retry-child` `>button[data-look-retry]` |
| 092 | `builder-design.ts:221` | C | ui-section-studio.ts:5441 copy.hidden | `control live text` | `data-has-copy-available` `+ [data-insp-edit-copy]:not([hidden])` |
| 093 | `builder-design.ts:223` | C | ui-section-studio.ts:5401,5412 cancel.hidden | `row live notice` | `data-has-cancel-visible` `[data-insp-save-cancel]:not([hidden])` |
| 094 | `builder-design.ts:229` | A | quotes-tabs/activation.ts:339 renderActivationPanel | `control label` | `data-has-site-toggle` `>[data-site-enabled]` |
| 095 | `builder-design.ts:271` | A | studio/workspace.ts:15,16 workspaceHeader · ui-quotes.ts:1297 quoteEditorHtml | `control topbar or head child` | `data-has-next-unsaved` `+.studio-unsaved` |
| 096 | `builder-design.ts:285` | A | studio/preview.ts:86 page frame label | `control label` | `data-has-input-inside` `input` |
| 097 | `builder-design.ts:286` | A | studio/preview.ts:86 page frame label | `control label` | `data-has-preview-frame` `[data-preview-frame]` |
| 098 | `builder-design.ts:308` | C | ui-section-studio.ts:5401,5412 cancel.hidden | `row live notice` | `data-has-cancel-visible` `[data-insp-save-cancel]:not([hidden])` |
| 099 | `builder-design.ts:318` | C | ui-section-studio.ts:4977,5243 error.hidden | `row section feedback` | `data-has-section-error` `#lg-section-error:not([hidden])` |
| 100 | `builder-design.ts:319` | C | ui-section-studio.ts:5408,5458 usageFailure.hidden | `row section feedback` | `data-has-usage-error` `[data-usage-failure]:not([hidden])` |
| 101 | `builder-design.ts:324` | A | ui-section-studio.ts:4145 renderSectionStudio | `whole page body` | `data-has-studio` `[data-builder-studio]` |
| 102 | `builder-design.ts:328` | C | ui-section-studio.ts:4145 renderSectionStudio<br>studio/workspace.ts:377,389,405,417 async usage list and retry (nested) | `whole page body / row usage list` | `data-has-studio` `[data-builder-studio]`<br>`data-has-usage-action` `>p+button` |
| 103 | `builder-design.ts:330` | A | ui-section-studio.ts:4145 renderSectionStudio | `whole page body` | `data-has-studio` `[data-builder-studio]` |
| 104 | `builder-design.ts:336` | A | ui-section-studio.ts:4145 renderSectionStudio | `whole page body` | `data-has-studio` `[data-builder-studio]` |
| 105 | `builder-design.ts:371` | C | ui-section-studio.ts:12009,12030 updateCanvasToolbar | `control selection toolbar` | `data-has-toolbar-live` `[data-toolbar-cluster]:not([hidden]),[data-add-question]:not([hidden])` |
| 106 | `builder-design.ts:372` | C | studio/play.ts:618,644 host class | `whole page builder desk` | `data-has-playing` `.studio-play-host,[data-studio-canvas][hidden]` |
| 107 | `builder-design.ts:384` | C | ui-section-studio.ts:12009,12030 updateCanvasToolbar | `control canvas controls` | `data-has-choice-tools` `[data-toolbar-cluster=choice]:not([hidden]),[data-add-question]:not([hidden])` |
| 108 | `builder-design.ts:385` | C | ui-section-studio.ts:12009,12030 updateCanvasToolbar | `control canvas controls` | `data-has-choice-tools` `[data-toolbar-cluster=choice]:not([hidden]),[data-add-question]:not([hidden])` |
| 109 | `builder-design.ts:386` | C | ui-section-studio.ts:12009,12030 updateCanvasToolbar | `control selection toolbar` | `data-has-choice-tools` `[data-toolbar-cluster=choice]:not([hidden]),[data-add-question]:not([hidden])` |
| 110 | `builder-design.ts:403` | B | studio/outline.ts:528 drawLine | `row outline path div` | `data-has-outline-count` `[data-outline-count]` |
| 111 | `builder-design.ts:444` | C | ui-section-studio.ts:12009,12030 updateCanvasToolbar | `control canvas controls` | `data-has-choice-tools` `[data-toolbar-cluster=choice]:not([hidden]),[data-add-question]:not([hidden])` |
| 112 | `builder-design.ts:447` | C | ui-section-studio.ts:12009 addQuestion.hidden<br>ui-section-studio.ts:12015 addAnswer.hidden | `control selection toolbar` | `data-has-add-question` `[data-add-question]:not([hidden])`<br>`data-has-add-answer` `[data-add-answer]:not([hidden])` |
| 113 | `builder-design.ts:535` | C | inspector/native-host.ts:603,620,1068,1069 status role, text and visibility | `control host save` | `data-has-alert-text` `>[role=alert]:not([hidden],:empty)` |
| 114 | `builder-design.ts:539` | A | inspector/native-host.ts:82 native entries · inspector/screen-host.ts:72 renderScreenNav | `tab screen list` | `data-has-sole-screen` `[data-insp-screen]:only-child` |
| 115 | `builder-design.ts:547` | A | inspector/render.ts:227,404 renderFieldBody in native rows · inspector/native-host.ts:82 | `row native inspector control` | `data-has-widget-slot` `[data-insp-widget-slot]` |
| 116 | `builder-design.ts:551` | C | inspector/render.ts:372,389 covered rows · inspector/adapter.ts:483 move · dynamic/var-picker.ts:325 transient button risk | `row inspector control` | `data-has-covered-action` `a,[data-insp-option],button,input,select,textarea` |
| 117 | `builder-design.ts:552` | B | quotes-tabs/funnel.ts:876 renderBuilderPanel · inspector/widgets/funnel-board.ts:300 mount.place | `row inspector control` | `data-has-panel-slot` `>[data-insp-widget-slot]>.lg-qpanel` |
| 118 | `builder-design.ts:555` | C | quotes-tabs/funnel.ts:1310,1323 updatePublishReasons | `fold .builder-why` | `data-has-publish-reason` `.lg-publish-why` |
| 119 | `builder-design.ts:563` | C | inspector/screen-host.ts:179 canSave<br>inspector/screen-host.ts:188,230 status.hidden | `control host save` | `data-has-save-disabled` `[data-insp-host-save]:disabled`<br>`data-has-status-hidden` `[data-insp-host-status][hidden]` |
| 120 | `builder-design.ts:565` | C | inspector/quote-offer-screens.ts:512,513 showButtons on tab change<br>inspector/screen-host.ts:179 canSave<br>inspector/screen-host.ts:188,230 status.hidden | `panel root builder head` | `data-has-single-screen` `.lg-insp-screens[data-single-screen]`<br>`data-has-save-disabled` `[data-insp-host-save]:disabled`<br>`data-has-status-hidden` `[data-insp-host-status][hidden]` |
| 121 | `builder-design.ts:567` | B | inspector/screen-host.ts:72 renderScreenNav · inspector/spec/screens-engine.ts:92 quoteScreensScript appends | `tab screen list` | `data-has-sole-screen` `[data-insp-screen]:only-child` |
| 122 | `builder-design.ts:585` | C | inspector/engine.ts:1660,1708 panel.hidden | `panel root inspector host` | `data-has-board-visible` `[data-insp-entry=fn-board]:not([hidden])` |
| 123 | `builder-design.ts:634` | C | quotes-tabs/funnel.ts:1105,1113 showMsg retry sentence | `control quote error` | `data-has-span-child` `>span` |
| 124 | `builder-design.ts:643` | C | inspector/engine.ts:1660,1708 panel.hidden<br>inspector/screen-host.ts:188,230 status.hidden | `panel root host / builder head` | `data-has-board-visible` `[data-insp-entry=fn-board]:not([hidden])`<br>`data-has-status-hidden` `[data-insp-host-status][hidden]` |
| 125 | `builder-design.ts:648` | C | inspector/engine.ts:1660,1708 panel.hidden | `panel root inspector host` | `data-has-board-visible` `[data-insp-entry=fn-board]:not([hidden])` |
| 126 | `builder-design.ts:649` | C | ui-quotes.ts:208 status flag<br>inspector/quote-offer-screens.ts:512,513 showButtons on tab change<br>inspector/screen-host.ts:179 canSave | `panel root builder head` | `data-has-elsewhere` `[data-elsewhere]`<br>`data-has-single-screen` `.lg-insp-screens[data-single-screen]`<br>`data-has-save-disabled` `[data-insp-host-save]:disabled` |
| 127 | `builder-design.ts:653` | A | quotes-tabs/themes.ts:520,2129 renderThemeCanvasPane and renderThemesScreen | `control site selector div` | `data-has-theme-site` `>span>#lg-theme-site-select` |
| 128 | `builder-design.ts:690` | C | inspector/screen-host.ts:188,206,230 save status role and visibility | `control host save` | `data-has-alert-visible` `>[role=alert]:not([hidden])` |
| 129 | `builder-design.ts:691` | C | inspector/screen-host.ts:212,225,227 save refusal · dynamic/l11/connectors-ui.ts:296 | `control save alert` | `data-has-refused` `[data-l11-refused]` |
| 130 | `builder-design.ts:700` | C | inspector/widgets/funnel-board.ts:42,43,48 follow moves home on tab click · inspector/spec/funnel-screens/fn-board.ts:11,12 tabs | `tab board tab` | `data-has-board-shell` `.lg-board-shell` |
| 131 | `builder-design.ts:701` | B | quotes-tabs/funnel.ts:879,6763 renderBuilderPanel and refreshBoard · inspector/widgets/funnel-board.ts:300,308 mount.place and unmount | `row inspector control` | `data-has-board-shell` `.lg-board-shell` |
| 132 | `builder-design.ts:705` | C | quotes-tabs/funnel.ts:1783 panel class | `whole page quote editor` | `data-has-themes-active` `>[data-panel=themes].active` |
| 133 | `builder-design.ts:706` | C | quotes-tabs/funnel.ts:1783 panel class | `whole page quote editor` | `data-has-themes-active` `>[data-panel=themes].active` |
| 134 | `builder-design.ts:740` | C | quotes-tabs/funnel.ts:2721 override radio | `control override label` | `data-has-checked` `:checked` |
| 135 | `builder-design.ts:768` | C | quotes-tabs/funnel.ts:3170 swatch class | `row pick row` | `data-has-selected-swatch` `.selected` |
| 136 | `builder-design.ts:769` | C | quotes-tabs/funnel.ts:3141 reset.disabled | `row pick row` | `data-has-reset-disabled` `>[data-role-reset]:disabled` |
| 137 | `builder-design.ts:842` | A | ui-theme-manager.ts:880,881 topbar · inspector/screen-host.ts:83 hostSave | `panel root theme shell` | `data-has-theme-save` `>.tm-topbar-v2 [data-insp-host-save]` |
| 138 | `builder-design.ts:843` | A | ui-theme-manager.ts:880,881 topbar · inspector/screen-host.ts:83 hostSave | `panel root theme shell` | `data-has-theme-save` `>.tm-topbar-v2 [data-insp-host-save]` |
| 139 | `builder-design.ts:858` | C | builder-design.ts:29 device selection | `control canvas div` | `data-has-mobile-frame` `[data-builder-viewport=mobile]` |
| 140 | `builder-design.ts:870` | C | ui-section-studio.ts:5425 notice.hidden | `whole page [data-builder-studio]` | `data-has-live-notice` `[data-insp-live-notice]:not([hidden])` |
| 141 | `builder-design.ts:885` | C | inspector/studio-panel.ts:35,103 panel.hidden | `whole page [data-builder-studio]` | `data-has-funnel-visible` `[data-funnel-panel]:not([hidden])` |
| 142 | `builder-design.ts:886` | C | inspector/studio-panel.ts:35,103 panel.hidden | `whole page [data-builder-studio]` | `data-has-funnel-visible` `[data-funnel-panel]:not([hidden])` |
| 143 | `builder-design.ts:887` | C | inspector/studio-panel.ts:35,103 panel.hidden | `panel root .studio-cell-inspector` | `data-has-funnel-visible` `[data-funnel-panel]:not([hidden])` |
| 144 | `builder-design.ts:896` | C | inspector/studio-panel.ts:35,103 panel.hidden | `whole page builder grid` | `data-has-funnel-visible` `[data-funnel-panel]:not([hidden])` |
| 145 | `builder-design.ts:949` | B | dynamic/l8/ui-offers.ts:136 radios · ui-offers.ts:658 renderModeRadios · inspector/widgets/r6/p16.ts:142 load | `control label` | `data-has-radio-child` `>input[type=radio]` |
| 146 | `builder-design.ts:955` | C | dynamic/l3/container.ts:54 native radio · ui-offers.ts:1248 mode change | `control label` | `data-has-radio-on` `>input[type=radio]:checked` |
| 147 | `builder-design.ts:957` | C | inspector/engine.ts:1189,1207 owner disabled · dynamic/l2/units.ts:26 kept radio | `control label` | `data-has-radio-disabled` `>input[type=radio]:disabled` |
| 148 | `builder-design.ts:958` | A | ui-offers.ts:658,2183 mode inputs | `fold fieldset` | `data-has-auction-mode` `input[name=auction_mode]` |
| 149 | `builder-design.ts:959` | A | ui-offers.ts:658,2183 mode inputs | `control label` | `data-has-auction-mode` `input[name=auction_mode]` |
| 150 | `builder-design.ts:960` | A | ui-offers.ts:658,2183 mode inputs | `control label` | `data-has-auction-mode` `input[name=auction_mode]` |
| 151 | `builder-design.ts:961` | C | ui-offers.ts:658,1248 native mode selection | `control label` | `data-has-auction-on` `input[name=auction_mode]:checked` |
| 152 | `builder-design.ts:962` | C | ui-offers.ts:658,1248 radio and mode change | `control label` | `data-has-radio-on` `>input[type=radio]:checked` |
| 153 | `builder-design.ts:979` | C | ui-auctions.ts:2556,2566 runOfferSearch | `row inspector control` | `data-has-search-empty` `#lg-a-offer-results:empty` |
| 154 | `builder-design.ts:982` | B | ui-offers.ts:714,715 mode fieldset · inspector/widgets/offers-legacy.ts:109 mount | `row inspector control` | `data-has-slot-legend` `>[data-insp-widget-slot]>fieldset>legend` |
| 155 | `builder-design.ts:987` | A | inspector/render.ts:838 renderTabStrip | `tab .studio-tabs` | `data-has-fourth-tab` `[data-insp-tab-btn]:nth-child(4)`<br>`data-has-fifth-item` `:nth-child(5)` |
| 156 | `builder-design.ts:992` | A | inspector/render.ts:838 renderTabStrip | `tab .studio-tabs` | `data-has-fourth-item` `:nth-child(4)` |
| 157 | `builder-design.ts:1007` | B | inspector/widgets/r6/p16.ts:140,142 load | `control label` | `data-has-select-child` `>select` |
| 158 | `builder-design.ts:1038` | C | ui-section-studio.ts:22688,22705 payload preview text | `row inspector control` | `data-has-payload-empty` `>[data-insp-widget-slot]>[data-studio-payload-preview]:empty` |
| 159 | `builder-design.ts:1041` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 160 | `builder-design.ts:1042` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 161 | `builder-design.ts:1043` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 162 | `builder-design.ts:1044` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 163 | `builder-design.ts:1045` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 164 | `builder-design.ts:1046` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 165 | `builder-design.ts:1047` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 166 | `builder-design.ts:1048` | C | ui-section-studio.ts:20357 drawer selection | `panel root studio drawer` | `data-has-validation-visible` `>[data-studio-drawer-panel=validation]:not([hidden])` |
| 167 | `builder-design.ts:1098` | B | dynamic/l12/flow-tab.ts:864 registerL12FlowTab · dynamic/l12/flow-tab.ts:468,471 syncRuleRow | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 168 | `builder-design.ts:1106` | B | inspector/render.ts:291 renderFieldBody · dynamic/l12/flow-editor.ts:248 choiceBar | `control chips` | `data-has-sixth-button` `>button:nth-child(6)` |
| 169 | `builder-design.ts:1124` | B | inspector/screen-host.ts:83 hostSave · dynamic/l12/flow-editor.ts:54,55,92 placeFlow adds separate bar | `control host save` | `data-has-host-save` `[data-insp-host-save]` |
| 170 | `builder-design.ts:1125` | C | dynamic/l12/flow-tab.ts:802 failed load | `panel root dyn-flow` | `data-has-flow-unloaded` `[data-l12-unloaded]` |
| 171 | `builder-design.ts:1128` | C | dynamic/l12/flow-tab.ts:63,83,684 save text | `control flow save` | `data-has-flow-empty` `[data-l12-status]:empty` |
| 172 | `builder-design.ts:1130` | C | inspector/screen-host.ts:188,212,230 status · dynamic/l12/flow-tab.ts:83,684 | `control host save` | `data-has-message-visible` `p:not([hidden],:empty)` |
| 173 | `builder-design.ts:1132` | C | inspector/screen-host.ts:230 visibility · dynamic/l12/flow-tab.ts:64,84 saved | `control host save` | `data-has-unsaved-message` `p:not([hidden],:empty,[data-l12-saved])` |
| 174 | `builder-design.ts:1155` | C | inspector/quote-offer-screens.ts:269 otherSites | `row test links` | `data-has-has-link` `[data-has-link]` |
| 175 | `builder-design.ts:1165` | B | inspector/render.ts:227 renderFieldBody · inspector/spec/screens-engine.ts:61,96 quoteScreensScript | `row inspector control` | `data-has-flow-slot` `>[data-insp-widget-slot="funnel-board"]` |
| 176 | `builder-design.ts:1167` | C | inspector/engine.ts:2721 tab.hidden | `part fn-visits` | `data-has-progress-tab` `[data-insp-tab="Progress"]:not([hidden])` |
| 177 | `builder-design.ts:1168` | C | inspector/engine.ts:2721 tab.hidden | `part fn-visits` | `data-has-links-tab` `[data-insp-tab="Links to a screen"]:not([hidden])` |
| 178 | `builder-design.ts:1169` | C | inspector/engine.ts:2721 tab.hidden | `part fn-visits` | `data-has-source-tab` `[data-insp-tab="From the link"]:not([hidden])` |
| 179 | `builder-design.ts:1171` | C | inspector/widgets/funnel-board.ts:284,288 refreshFunnelBlock moves shared form · dynamic/l12/flow-editor.ts:90 placeFlow | `row inspector control` | `data-has-flow-inside` `[data-l12-flow]` |
| 180 | `builder-design.ts:1173` | C | dynamic/l12/flow-tab.ts:864 native checkbox | `part from-link` | `data-has-ads-on` `[name=ads]:checked` |
| 181 | `builder-design.ts:1196` | C | dynamic/l12/flow-editor.ts:264,267 syncBackChoice | `control select` | `data-has-back-visible` `+ [data-l12-back-choice]:not([hidden])` |
| 182 | `builder-design.ts:1208` | B | dynamic/l12/flow-editor.ts:203 screen | `control select` | `data-has-next-chips` `+ .lg-insp-chips` |
| 183 | `builder-design.ts:1215` | C | dynamic/l12/flow-tab.ts:460,473 syncRuleRow replaces choices on field change | `control rule choices` | `data-has-seventh-label` `>label:nth-child(7)` |
| 184 | `builder-design.ts:1230` | C | dynamic/l12/flow-tab.ts:665,666 add and remove click | `fold table` | `data-has-prefill-row` `[data-l12-prefill] tr` |
| 185 | `builder-design.ts:1242` | C | dynamic/l12/flow-tab.ts:480 range selection | `row link rule` | `data-has-from-visible` `[name=rule_from]:not([hidden])` |
| 186 | `builder-design.ts:1323` | C | inspector/screen-host.ts:212,225,227 save refusal · dynamic/l11/connectors-ui.ts:296 | `control host status` | `data-has-refused` `[data-l11-refused]` |
| 187 | `builder-design.ts:1327` | C | quotes-tabs/funnel.ts:1783 panel class | `whole page quote editor` | `data-has-connectors-active` `>[data-panel=dyn-connectors].active` |
| 188 | `builder-design.ts:1338` | B | dynamic/l11/inline-plan.ts:73 grid.mountPlan | `part nested descendant` | `data-has-plan-mounted` `.plan-mounted` |
| 189 | `builder-design.ts:1348` | C | inspector/screen-host.ts:212,225,227 save refusal · dynamic/l11/connectors-ui.ts:296 | `panel root event plan` | `data-has-refused` `[data-l11-refused]` |
| 190 | `builder-design.ts:1350` | B | dynamic/l11/inline-plan.ts:73 grid.mountPlan | `part nested descendant` | `data-has-plan-mounted` `.plan-mounted` |
| 191 | `builder-design.ts:1353` | C | inspector/screen-host.ts:212,225,227 save refusal · dynamic/l11/connectors-ui.ts:296 | `control host save` | `data-has-refused` `[data-l11-refused]` |
| 192 | `builder-design.ts:1354` | C | inspector/screen-host.ts:212,225,227 save refusal · dynamic/l11/connectors-ui.ts:296 | `control save paragraph` | `data-has-refused` `[data-l11-refused]` |
| 193 | `builder-design.ts:1356` | C | inspector/screen-host.ts:212,225,227 save refusal · dynamic/l11/connectors-ui.ts:296 | `panel root builder head` | `data-has-refused` `[data-l11-refused]` |
| 194 | `builder-design.ts:1454` | B | quotes-tabs/element-panels.ts:24,37 elementField and sw · quotes-tabs/templates.ts:951 toggleControl (different wrappers, verify nesting) | `control .form-label` | `data-has-checkbox-type` `>[type=checkbox]` |
| 195 | `builder-design.ts:1455` | B | quotes-tabs/element-panels.ts:24,37 elementField and sw · quotes-tabs/templates.ts:951 toggleControl (different wrappers, verify nesting) | `control .form-label` | `data-has-checkbox-type` `>[type=checkbox]` |
| 196 | `builder-design.ts:1487` | C | quotes-tabs/funnel.ts:1783 panel class · inspector/quote-offer-screens.ts:486 templateView | `whole page quote editor` | `data-has-templates-active` `>[data-panel=templates].active:not([data-template-mode=settings])` |
| 197 | `builder-design.ts:1488` | C | quotes-tabs/funnel.ts:1783 panel class · inspector/quote-offer-screens.ts:486 templateView | `whole page quote editor` | `data-has-templates-active` `>[data-panel=templates].active:not([data-template-mode=settings])` |
| 198 | `builder-design.ts:1617` | A | ui.ts:270,296 builder wrapper · ui-section-studio.ts:4145 | `whole page body` | `data-has-builder` `[data-builder]` |
| 199 | `builder-design.ts:1625` | C | ui-section-studio.ts:5200,5229 findings.hidden | `panel root confirm dialog` | `data-has-findings-visible` `[data-insp-save-findings]:not([hidden])` |
| 200 | `builder-design.ts:1673` | C | ui-quotes.ts:1212 check · inspector/quote-offer-screens.ts:525 host moves on tab change | `panel root activation` | `data-has-publish-check` `#lg-publish-check` |
| 201 | `builder-design.ts:1674` | B | inspector/widgets/publish.ts:27,28 widget roots · inspector/adapter.ts:483 legacyWidget.move | `row inspector control` | `data-has-publish-controls` `#lg-publish-check,#lg-publish-status` |
| 202 | `builder-design.ts:1679` | C | quotes-tabs/check-list.ts:189 preflight result | `control publish check` | `data-has-blocked` `>[data-preflight-state=blocked]` |
| 203 | `builder-design.ts:1680` | C | quotes-tabs/check-list.ts:126,189 level and preflight result | `control publish check` | `data-has-pass-warning` `>[data-preflight-state=pass] [data-level=warning]` |
| 204 | `builder-design.ts:1715` | C | quotes-tabs/funnel.ts:9348,9641 card.hidden | `row publish confirm parent` | `data-has-confirm-visible` `>#lg-publish-confirm:not([hidden])` |
| 205 | `builder-design.ts:1721` | C | quotes-tabs/funnel.ts:4183,4184,4186 type changes field classes | `row form group` | `data-has-hidden-field` `>:is(select,input,textarea).lg-hidden` |
| 206 | `builder-design.ts:1728` | C | quotes-tabs/element-panels.ts:37 native checkbox<br>quotes-tabs/element-panels.ts:401,402 error insertion | `control switch / dependent field` | `data-has-switch-off` `>input:not(:checked)`<br>`data-has-element-refusal` `.lg-el-refused` |
| 207 | `builder-design.ts:1738` | C | quotes-tabs/templates.ts:928 native segment radio · quotes-tabs/funnel.ts:3446 | `control segment item` | `data-has-checked` `:checked` |
| 208 | `builder-design.ts:1745` | B | inspector/own-colours.ts:73 colourTools | `control colour` | `data-has-own-colour` `>[data-insp-own]` |
| 209 | `builder-design.ts:1788` | C | quotes-tabs/element-panels.ts:64 native select · quotes-tabs/funnel.ts:3791 fillPageTarget | `control page target` | `data-has-page-range` `option[value=range]:checked` |
| 210 | `builder-design.ts:1789` | C | quotes-tabs/element-panels.ts:64 native select · quotes-tabs/funnel.ts:3791 fillPageTarget | `control page target` | `data-has-page-list` `option[value=list]:checked` |
| 211 | `builder-design.ts:1794` | C | quotes-tabs/element-panels.ts:139 native block type | `row block` | `data-has-heading-block` `[data-ft-block-type]>option[value=heading]:checked` |
| 212 | `builder-design.ts:1797` | C | quotes-tabs/funnel.ts:4637,4647 add/remove rows | `fold conditions` | `data-has-multiple-conditions` `[data-cta-cond-row]~[data-cta-cond-row]` |
| 213 | `builder-design.ts:1801` | C | quotes-tabs/element-panels.ts:193 native back style | `row form group` | `data-has-back-hidden` `[data-frame-key="back.style"]>option[value=hidden]:checked` |
| 214 | `builder-design.ts:1803` | C | quotes-tabs/element-panels.ts:88 native logo source | `row form group` | `data-has-manual-logo` `[data-frame-key="header.logo_source"]>option[value=manual]:checked` |
| 215 | `builder-design.ts:1805` | C | quotes-tabs/element-panels.ts:206 native link source | `row form group` | `data-has-manual-links` `[data-footer-block-linksource]>option[value=manual]:checked` |
| 216 | `builder-design.ts:1806` | C | quotes-tabs/element-panels.ts:206 native link source | `row form group` | `data-has-picked-links` `[data-footer-block-linksource]>option[value=picked]:checked` |
| 217 | `builder-design.ts:1807` | C | quotes-tabs/element-panels.ts:209 native logo source | `row form group` | `data-has-own-logo` `[data-footer-block-logosource]>option[value=manual]:checked` |
| 218 | `builder-design.ts:1808` | C | quotes-tabs/element-panels.ts:212 native social source | `row form group` | `data-has-manual-social` `[data-footer-social-source]>option[value=manual]:checked` |
| 219 | `builder-design.ts:1809` | C | quotes-tabs/element-panels.ts:202 native block type | `row block` | `data-has-social-block` `[data-footer-block-type]>option[value=socials]:checked` |
| 220 | `builder-design.ts:1850` | C | inspector/spec/screens-theme.ts:2631 aria-pressed | `control group` | `data-has-follows-template` `>[data-insp-option="Follow the template"][aria-pressed=true]` |
| 221 | `builder-design.ts:1852` | A | inspector/render.ts:377,404 renderControlRow | `row progress toggle` | `data-has-label-child` `>.form-label` |
| 222 | `builder-design.ts:1895` | C | dynamic/l11/plan-script.ts:256,264 filter · dynamic/l11/inline-plan.ts:248 | `fold table` | `data-has-visible-row` `>tbody:not([hidden])>tr:not([hidden])` |
| 223 | `builder-design.ts:1918` | B | dynamic/l11/plan-script.ts:282,283,286,287 renderGrid | `control [role=img]` | `data-has-next-span-any` `+span` |
| 224 | `builder-design.ts:1926` | C | inspector/layout.ts:44,81,98,104 listBar fits, hides or removes | `control select` | `data-has-choice-bar` `+[data-choice-bar]` |
| 225 | `builder-design.ts:1935` | B | dynamic/l11/plan-script.ts:293 renderGrid | `control connector div` | `data-has-plan-when` `.plan-when` |
| 226 | `builder-design.ts:1940` | C | dynamic/l11/inline-plan.ts:105,131 menu.open | `control table header` | `data-has-menu-open` `details[open]` |
| 227 | `builder-design.ts:1941` | B | dynamic/l11/inline-plan.ts:121 menu · dynamic/l11/plan-script.ts:240 renderGrid | `control table header` | `data-has-header-menu` `.builder-menu` |
| 228 | `builder-design.ts:1962` | B | dynamic/l11/inline-plan.ts:183,184,223 switches and shapeForm | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 229 | `builder-design.ts:1984` | C | dynamic/l11/inline-plan.ts:27 copy dialog · dynamic/l11/plan-script.ts:1197,1198 showModal | `row inspector control` | `data-has-copy-open` `>* .plan-copy[open]` |
| 230 | `builder-design.ts:1985` | C | dynamic/l11/inline-plan.ts:27 copy dialog · dynamic/l11/plan-script.ts:1197,1198 showModal | `row inspector control` | `data-has-copy-open` `>* .plan-copy[open]` |
| 231 | `builder-design.ts:2005` | C | dynamic/l11/inline-plan.ts:68 copyCells · dynamic/l11/plan-script.ts:1088 result text | `row tr` | `data-has-copy-result` `td:nth-child(5):not(:empty)` |
| 232 | `builder-design.ts:2023` | C | quotes-tabs/funnel.ts:8859 library.hidden | `panel root board shell` | `data-has-library-visible` `#lg-screen-library:not([hidden])` |
| 233 | `builder-design.ts:2027` | C | quotes-tabs/funnel.ts:8859 library.hidden | `panel root board shell` | `data-has-library-visible` `#lg-screen-library:not([hidden])` |
| 234 | `builder-design.ts:2035` | C | quotes-tabs/funnel.ts:7110 conditional message | `panel root board` | `data-has-conflict` `>[data-page-conflict]` |
| 235 | `builder-design.ts:2060` | C | quotes-tabs/funnel.ts:7297,7346,7847 menu anchor | `control section chip` | `data-has-board-opener` `[data-board-opener]` |
| 236 | `builder-design.ts:2061` | C | quotes-tabs/funnel.ts:7297,7346,7847 menu anchor | `control section chip` | `data-has-board-opener` `[data-board-opener]` |
| 237 | `builder-design.ts:2074` | C | quotes-tabs/funnel.ts:7297,7346,7847 menu anchor | `part page card` | `data-has-board-opener` `[data-board-opener]` |
| 238 | `builder-design.ts:2075` | C | quotes-tabs/funnel.ts:7297,7346,7847 menu anchor | `control section chip` | `data-has-board-opener` `[data-board-opener]` |
| 239 | `builder-design.ts:2095` | C | quotes-tabs/funnel.ts:8859 library.hidden | `panel root board shell` | `data-has-library-visible` `#lg-screen-library:not([hidden])` |
| 240 | `builder-design.ts:2115` | B | quotes-tabs/funnel.ts:561,894,6763 renderBoardMenus in refreshBoard | `control menu item` | `data-has-menu-name` `.lg-menu-name` |
| 241 | `builder-design.ts:2138` | A | ui.ts:263,270 menuFirst · ../templates/layout.ts:355 | `tab leadgen tabs` | `data-has-mobile-menu` `>.mobile-menu-btn` |
| 242 | `builder-design.ts:2139` | A | ui.ts:263,270 menuFirst · ../templates/layout.ts:355 | `tab leadgen tabs` | `data-has-mobile-menu` `>.mobile-menu-btn` |
| 243 | `builder-design.ts:2140` | A | ui.ts:263,270 menuFirst · ../templates/layout.ts:355 | `tab leadgen tabs` | `data-has-mobile-menu` `>.mobile-menu-btn` |
| 244 | `builder-design.ts:2184` | C | inspector/native-host.ts:620,621,1068,1069 hostStatus | `panel root builder head` | `data-has-host-message` `.lg-insp-host-save>[data-insp-host-status]:not([hidden],:empty)` |
| 245 | `builder-design.ts:2193` | C | inspector/native-host.ts:603,621,1068,1069 hostStatus | `panel root builder head` | `data-has-host-alert` `.lg-insp-host-save>[role=alert]:not([hidden],:empty)` |
| 246 | `builder-design.ts:2219` | B | dynamic/l8/ui-offers.ts:174,175 productCard | `control label` | `data-has-price-field` `[name=regular],[name=first]` |
| 247 | `builder-design.ts:2221` | B | dynamic/l8/ui-offers.ts:181,182 productCard | `control label` | `data-has-period-field` `[name=count],[name=unit]` |
| 248 | `builder-design.ts:2240` | B | dynamic/l8/ui-offers.ts:372,378 fold | `fold card` | `data-has-more-child` `>.builder-more` |
| 249 | `builder-design.ts:2246` | B | dynamic/l8/ui-offer-settings.ts:184,185,186 renderPaymentSettings · inspector/widgets/offers-legacy.ts:109 mount | `control label` | `data-has-payment-field` `> :is([name=plan_source],[name=identity],[name=app_api_base])` |
| 250 | `builder-design.ts:2248` | B | dynamic/l8/ui-offers.ts:131,173 checkbox in productCard · dynamic/l8/ui-offer-settings.ts:129 purchaseLabelRow | `control choices` | `data-has-checkbox-inside` `input[type=checkbox]` |
| 251 | `builder-design.ts:2249` | B | dynamic/l8/ui-offers.ts:131,173 checkbox in productCard · dynamic/l8/ui-offer-settings.ts:129 purchaseLabelRow | `control label` | `data-has-checkbox-inside` `input[type=checkbox]` |
| 252 | `builder-design.ts:2254` | C | inspector/layout.ts:44,81,98,104 listBar fits, hides or removes | `control select` | `data-has-choice-bar` `+[data-choice-bar]` |
| 253 | `builder-design.ts:2273` | A | dynamic/l8/ui-offer-keys.ts:31 ID table | `fold table wrapper` | `data-has-id-check` `>[data-l8-id-check]` |
| 254 | `builder-design.ts:2278` | C | dynamic/l8/ui-offer-script.ts:969,973,988 fitIdRows on resize | `row tr` | `data-has-details-inside` `details` |
| 255 | `builder-design.ts:2279` | C | dynamic/l8/ui-offer-script.ts:992 row click | `row tr` | `data-has-open-inside` `[open]` |
| 256 | `builder-design.ts:2293` | B | ui-offers.ts:638 renderOffersTable · inspector/widgets/offers-legacy.ts:109 mount | `row inspector control` | `data-has-offers-list` `.leadgen-offers-list` |
| 257 | `builder-design.ts:2297` | C | inspector/native-host.ts:192 checked and native input | `row inspector control` | `data-has-cap-off` `input:not(:checked)` |
| 258 | `builder-design.ts:2316` | A | inspector/widgets/r6/p17-ids.ts:33 action · inspector/render.ts:299 renderFieldBody | `control button group` | `data-has-offer-schema` `[data-insp-action=p17-offer-schema]` |
| 259 | `builder-design.ts:2322` | C | ui-payload-builder.ts:668 template · ui-payload-builder.ts:3224 fillChips on value change | `control help text` | `data-has-payload-chip` `.lg-pb-chip` |
| 260 | `builder-design.ts:2327` | A | ui-offers.ts:2602 renderCapPanel | `fold fieldset` | `data-has-cap-search` `#lg-cap-fallback-search` |
| 261 | `builder-design.ts:2328` | B | ui-offers.ts:2557 renderRegionPanel · inspector/widgets/offers-legacy.ts:109 mount | `fold card` | `data-has-region-rows` `>#lg-region-rows` |
| 262 | `builder-design.ts:2351` | A | inspector/render.ts:272 renderFieldBody | `row inspector control` | `data-has-toggle-child` `>.lg-insp-toggle` |
| 263 | `builder-design.ts:2377` | A | ui-offers.ts:658,2183 mode inputs | `fold fieldset` | `data-has-auction-name` `[name=auction_mode]` |
| 264 | `builder-design.ts:2378` | A | ui-offers.ts:658,2183 mode inputs | `control label` | `data-has-auction-name` `[name=auction_mode]` |
| 265 | `builder-design.ts:2379` | A | ui-offers.ts:658,2183 mode inputs | `control label` | `data-has-auction-name` `[name=auction_mode]` |
| 266 | `builder-design.ts:2380` | A | ui-offers.ts:658,2183 mode inputs | `control label` | `data-has-auction-name` `[name=auction_mode]` |
| 267 | `builder-design.ts:2381` | A | ui-offers.ts:658,2183 mode ID by index | `control label` | `data-has-mode-two` `#lg-edit-mode-2,#lg-offer-mode-2` |
| 268 | `builder-design.ts:2382` | C | ui-offers.ts:2183,2902 native selection | `control label` | `data-has-mode-on` `[name=auction_mode]:checked` |
| 269 | `builder-design.ts:2387` | C | ui-offers.ts:658,2183 native keyboard focus | `control label` | `data-has-mode-focus` `[type=radio]:focus-visible` |
| 270 | `builder-design.ts:2388` | B | ui-offers.ts:2085 renderPlacementEditorRow | `control label` | `data-has-placement-radio` `[name=placement_default]` |
| 271 | `builder-design.ts:2389` | C | ui-offers.ts:2085 native radio | `control label` | `data-has-default-placement` `[name=placement_default]:checked` |
| 272 | `builder-design.ts:2393` | B | ui-payload-builder.ts:1368 renderResponseParsingPanel · inspector/widgets/offers-legacy.ts:109 mount | `fold inspector group` | `data-has-parse-rows` `#lg-parse-rows` |
| 273 | `builder-design.ts:2419` | B | quotes-tabs/funnel.ts:879,6763 renderBuilderPanel and refreshBoard · inspector/widgets/funnel-board.ts:300,308 mount.place and unmount | `tab board tab` | `data-has-board-shell` `.lg-board-shell` |
| 274 | `builder-design.ts:2419` | B | quotes-tabs/funnel.ts:879,6763 renderBuilderPanel and refreshBoard · inspector/widgets/funnel-board.ts:300,308 mount.place and unmount | `tab board tab` | `data-has-board-shell` `.lg-board-shell` |
| 275 | `builder-design.ts:2452` | B | ../../public/leadgen/dynamic/r6-p15/board-ab-editor.ts:342 r6-p15-2.mount | `row inspector control` | `data-has-ref-copy` `[data-ref-copy]` |
| 276 | `builder-design.ts:2453` | B | ../../public/leadgen/dynamic/r6-p15/board-ab-editor.ts:342 r6-p15-2.mount | `row inspector control` | `data-has-ref-copy` `[data-ref-copy]` |
| 277 | `builder-design.ts:2454` | B | ../../public/leadgen/dynamic/r6-p15/board-ab-editor.ts:342 r6-p15-2.mount | `row inspector control` | `data-has-ref-copy` `[data-ref-copy]` |
| 278 | `builder-design.ts:2462` | C | inspector/engine.ts:2721 tab.hidden | `part fn-board` | `data-has-board-tab` `:is([data-insp-tab="Settings"],[data-insp-tab="Name"]):not([hidden])` |
| 279 | `builder-design.ts:2464` | B | quotes-tabs/funnel.ts:879,6763 renderBuilderPanel and refreshBoard · inspector/widgets/funnel-board.ts:300,308 mount.place and unmount | `tab board tab` | `data-has-board-shell` `.lg-board-shell` |
| 280 | `builder-design.ts:2464` | B | quotes-tabs/funnel.ts:879,6763 renderBuilderPanel and refreshBoard · inspector/widgets/funnel-board.ts:300,308 mount.place and unmount | `tab board tab` | `data-has-board-shell` `.lg-board-shell` |
| 281 | `studio/section-view.ts:74` | B | inspector/layout.ts:859 studioRows · studio/outline.ts:1000 paintPartTitle | `part builder group` | `data-has-title-child` `>b` |
| 282 | `studio/section-view.ts:89` | C | dynamic/l1/studio-vars.ts:699,789 appendTokens after preview text reset | `control variable preview` | `data-has-many-tokens` `[data-l1-chip]~[data-l1-chip]` |
| 283 | `studio/section-view.ts:91` | C | dynamic/l1/studio-vars.ts:699,789 appendTokens after preview text reset | `control variable preview` | `data-has-many-tokens` `[data-l1-chip]~[data-l1-chip]` |
| 284 | `studio/section-view.ts:96` | C | dynamic/l1/studio-vars.ts:699,789 appendTokens after preview text reset | `control variable preview` | `data-has-many-tokens` `[data-l1-chip]~[data-l1-chip]` |
| 285 | `studio/section-view.ts:99` | C | looks-copy/studio.ts:411,418 timingFailures | `control timing inside` | `data-has-timing-error` `[data-timing-alert]` |
| 286 | `studio/section-view.ts:105` | C | ui-section-studio.ts:5401,5412 save prompt | `row live notice` | `data-has-save-actions` `:is([data-insp-save-all],[data-insp-save-cancel]):not([hidden])` |
| 287 | `studio/section-view.ts:138` | C | inspector/render.ts:244 suffix · inspector/engine.ts:1193,1205 changing availability note | `control number input` | `data-has-next-help` `+.form-help` |
| 288 | `studio/section-view.ts:139` | B | ui-section-studio.ts:2659 required condition fieldset · inspector/adapter.ts:483 legacyWidget.move | `fold fieldset` | `data-has-legend-child` `>legend` |
| 289 | `studio/section-view.ts:155` | B | dynamic/l4/timing-inspector.ts:9 choice · inspector/layout.ts:303 shapeRadios (outer form only) | `control label` | `data-has-radio-child` `>input[type=radio]` |
| 290 | `studio/section-view.ts:156` | C | dynamic/l4/timing-inspector.ts:90 checked | `control label` | `data-has-radio-on` `>input[type=radio]:checked` |
| 291 | `studio/section-view.ts:157` | B | dynamic/l2/units.ts:15 unitsHtml · inspector/layout.ts:303 shapeRadios (outer form only) | `control label` | `data-has-radio-child` `>input[type=radio]` |
| 292 | `studio/section-view.ts:157` | A | dynamic/l4/timing-inspector.ts:9 choice | `control radio group` | `data-has-move-on` `[data-l4=move-on]` |
| 293 | `studio/section-view.ts:166` | C | inspector/engine.ts:1423,1442 showField · inspector/layout.ts:986,992,998 tidyBody | `row held look wrapper` | `data-has-visible-toggle` `>[data-insp-type=toggle]:not([hidden],[data-insp-empty],[data-insp-off],[data-studio-blank])` |
| 294 | `studio/section-view.ts:175` | C | looks-copy/here-panel.ts:55,58 mark adds/removes on edit | `row [data-look-key]` | `data-has-here-dot` `[data-here-dot]` |
| 295 | `studio/section-view.ts:176` | C | looks-copy/part-panel.ts:341 attachShortcut · inspector/engine.ts:1423,1442 showField<br>looks-copy/here-panel.ts:55,58 mark adds/removes on edit | `row [data-look-key]` | `data-has-original-visible` `[data-part-shortcut=original]:not([hidden])`<br>`data-has-here-dot` `[data-here-dot]` |
| 296 | `studio/section-view.ts:177` | C | inspector/widgets/r6/p06.ts:225 change · dynamic/l3/text-image.ts:53 native checkbox<br>looks-copy/here-panel.ts:55,58 mark adds/removes on edit | `tab Animation / row motion key` | `data-has-count-off` `[data-insp-control$="/count-up-when-shown"] input:not(:checked)`<br>`data-has-here-dot` `[data-here-dot]` |
| 297 | `studio/section-view.ts:183` | B | look-panel/shell.ts:219,566 input in draw | `control [data-look-input]` | `data-has-colour-inside` `[data-look-control=colour]` |
| 298 | `studio/section-view.ts:185` | C | looks-copy/here-panel.ts:55,58 mark adds/removes on edit | `row [data-look-key]` | `data-has-here-dot` `[data-here-dot]` |
| 299 | `studio/section-view.ts:185` | C | looks-copy/part-panel.ts:429,434,589,594 oneControl sync | `row one control` | `data-has-here-dot` `[data-here-dot]` |
| 300 | `studio/section-view.ts:201` | C | ui-section-studio.ts:14364,14396 choice and vehicle class | `control segmented group` | `data-has-active-button` `>button.active` |
| 301 | `studio/section-view.ts:202` | C | ui-section-studio.ts:14364,14396 choice and vehicle class | `control segmented group` | `data-has-active-button` `>button.active` |
| 302 | `studio/section-view.ts:204` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 303 | `studio/section-view.ts:205` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 304 | `studio/section-view.ts:205` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 305 | `studio/section-view.ts:211` | B | inspector/own-colours.ts:119,120 colourTools | `control inspector colour` | `data-has-studio-colour` `[data-studio-colour]` |
| 306 | `studio/section-view.ts:212` | B | inspector/own-colours.ts:119,120 colourTools | `control inspector colour` | `data-has-studio-colour` `[data-studio-colour]` |
| 307 | `studio/section-view.ts:218` | C | inspector/widgets/r6/p06.ts:96,131 colour.hidden | `control studio colour` | `data-has-hidden-select` `>select[hidden]` |
| 308 | `studio/section-view.ts:226` | C | inspector/own-colours.ts:153,157 validation text | `control studio or look colour` | `data-has-output-text` `output:not(:empty)` |
| 309 | `studio/section-view.ts:233` | C | inspector/engine.ts:1194,1205 availability · inspector/layout.ts:898 explanation | `row switch` | `data-has-unavailable-note` `>[data-insp-unavailable-reason]:not([data-studio-explanation])` |
| 310 | `studio/section-view.ts:239` | B | ui-section-studio.ts:2659 required condition fieldset · inspector/adapter.ts:483 legacyWidget.move | `fold fieldset` | `data-has-legend-child` `>legend` |
| 311 | `studio/section-view.ts:243` | B | inspector/render.ts:404 renderControlRow · inspector/widgets/r6/p13.ts:164 default-on mount | `row toggle` | `data-has-labelled-check-slot` `>.form-label + [data-insp-widget-slot] input[type=checkbox]` |
| 312 | `studio/section-view.ts:245` | B | inspector/render.ts:227 renderFieldBody · inspector/widgets/r6/p13.ts:164 default-on mount | `row toggle` | `data-has-check-slot` `>[data-insp-widget-slot] input[type=checkbox]` |
| 313 | `studio/section-view.ts:246` | B | inspector/widgets/r6/p13.ts:164 default-on mount · inspector/widgets/r6/p07.ts:388 populate | `control widget slot` | `data-has-checkbox-inside` `input[type=checkbox]` |
| 314 | `studio/section-view.ts:251` | C | ui-section-studio.ts:18281,18312 fieldsWrap.hidden | `row inspector control` | `data-has-other-hidden` `[data-other-fields][hidden]` |
| 315 | `studio/section-view.ts:254` | C | inspector/layout.ts:489 box.open and native disclosure | `row address` | `data-has-closed-details` `details:not([open])` |
| 316 | `studio/section-view.ts:259` | B | inspector/widgets/list.ts:1202 children | `row studio pair` | `data-has-button-inside` `button` |
| 317 | `studio/section-view.ts:268` | B | inspector/layout.ts:859 studioRows · studio/outline.ts:1000 paintPartTitle | `part builder group` | `data-has-title-child` `>b` |
| 318 | `studio/section-view.ts:269` | B | inspector/layout.ts:859 studioRows · studio/outline.ts:1000 paintPartTitle | `part builder group` | `data-has-title-child` `>b` |
| 319 | `studio/section-view.ts:271` | B | studio/outline.ts:994 paintPartTitle | `control group title b` | `data-has-outline-words` `[data-outline-words]` |
| 320 | `studio/section-view.ts:283` | B | inspector/layout.ts:654 messageLabels · inspector/widgets/r6/p08.ts:100 renderRows | `fold table` | `data-has-message-or-column` `[data-message-label],[data-p08-column]` |
| 321 | `studio/section-view.ts:284` | B | inspector/layout.ts:654 messageLabels · inspector/widgets/r6/p08.ts:100 renderRows | `fold table` | `data-has-message-or-column` `[data-message-label],[data-p08-column]` |
| 322 | `studio/section-view.ts:285` | B | inspector/layout.ts:654 messageLabels · inspector/widgets/r6/p08.ts:100 renderRows | `fold table` | `data-has-message-or-column` `[data-message-label],[data-p08-column]` |
| 323 | `studio/section-view.ts:286` | B | inspector/layout.ts:654 messageLabels · inspector/widgets/r6/p08.ts:100 renderRows | `row tr` | `data-has-message-or-column` `[data-message-label],[data-p08-column]` |
| 324 | `studio/section-view.ts:287` | B | inspector/layout.ts:654 messageLabels · inspector/widgets/r6/p08.ts:100 renderRows | `row tr` | `data-has-message-or-column` `[data-message-label],[data-p08-column]` |
| 325 | `studio/section-view.ts:290` | B | inspector/widgets/r6/p08.ts:100 renderRows | `row tr` | `data-has-column-inside` `[data-p08-column]` |
| 326 | `studio/section-view.ts:291` | B | inspector/widgets/r6/p08.ts:100 renderRows | `row tr` | `data-has-column-inside` `[data-p08-column]` |
| 327 | `studio/section-view.ts:297` | C | inspector/layout.ts:831,832 mark checks first visible row and dot<br>look-panel/shell.ts:548,600 lookTabs and draw | `row [data-look-key]` | `data-has-repeat-label` `[data-fold-repeat]`<br>`data-has-desktop-inside` `[data-look-desktop]` |
| 328 | `studio/section-view.ts:309` | C | inspector/layout.ts:44,81,98,104 listBar fits, hides or removes | `control select` | `data-has-choice-bar` `+[data-choice-bar]` |
| 329 | `studio/section-view.ts:319` | C | ui-section-studio.ts:15629 wrap.hidden | `row inspector control` | `data-has-required-visible` `[data-reqcond-wrap]:not([hidden])` |
| 330 | `studio/section-view.ts:321` | B | inspector/render.ts:272 renderFieldBody · inspector/widgets/r6/p01.ts:345 mount · inspector/spec/parts-offers.ts:438 showSwitches | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 331 | `studio/section-view.ts:321` | A | studio/section-view.ts:26 sectionTitleField | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 332 | `studio/section-view.ts:322` | B | inspector/render.ts:227,404 renderFieldBody and renderControlRow · inspector/adapter.ts:483 move<br>inspector/render.ts:377,404 renderControlRow · inspector/render.ts:272 renderFieldBody | `row toggle / control toggle label` | `data-has-labelled-slot` `>.form-label + [data-insp-widget-slot]`<br>`data-has-label-child` `>.form-label` |
| 333 | `studio/section-view.ts:323` | B | inspector/render.ts:377,404 renderControlRow · inspector/render.ts:272 renderFieldBody<br>inspector/render.ts:272 renderFieldBody · inspector/spec/parts-offers.ts:442,619 showSwitches and draw | `row toggle` | `data-has-label-child` `>.form-label`<br>`data-has-toggle-label` `label.lg-insp-toggle>.form-label` |
| 334 | `studio/section-view.ts:324` | B | inspector/render.ts:272 renderFieldBody · inspector/spec/parts-offers.ts:442,619 showSwitches and draw | `row toggle` | `data-has-toggle-label` `label.lg-insp-toggle>.form-label` |
| 335 | `studio/section-view.ts:325` | B | inspector/render.ts:272 renderFieldBody · inspector/spec/parts-offers.ts:442,619 showSwitches and draw | `control widget slot` | `data-has-toggle-label` `label.lg-insp-toggle>.form-label` |
| 336 | `studio/section-view.ts:326` | B | inspector/render.ts:272 renderFieldBody · inspector/widgets/r6/p01.ts:345 mount · inspector/spec/parts-offers.ts:442,619 showSwitches and draw | `control toggle label` | `data-has-label-child` `>.form-label` |
| 337 | `studio/section-view.ts:335` | B | inspector/spec/screens-editor.ts:237 paletteTable | `fold table` | `data-has-screen-role` `[data-screen-role]` |
| 338 | `studio/section-view.ts:337` | C | studio/workspace.ts:163,164 native details | `row choice` | `data-has-answer-open` `[data-answer-more][open]` |
| 339 | `studio/section-view.ts:338` | B | inspector/layout.ts:654,752 messageLabels and studioRows · inspector/spec/screens-editor.ts:237 paletteTable | `fold table` | `data-has-labelled-table` `[data-stage-label],[data-message-label],[data-screen-role]` |
| 340 | `studio/section-view.ts:339` | B | inspector/layout.ts:654,752 messageLabels and studioRows | `fold table` | `data-has-stage-or-message` `[data-stage-label],[data-message-label]` |
| 341 | `studio/section-view.ts:340` | C | inspector/own-colours.ts:100,103 native focus<br>inspector/own-colours.ts:134,232 palette focus | `control studio or look colour` | `data-has-focus-inside` `:focus-visible`<br>`data-has-menu-focus` `[data-colour-menu] :focus-visible` |
| 342 | `studio/section-view.ts:343` | B | inspector/widgets/ai-pictures.ts:112,1517 renderAiPictures and addPictureActions | `row studio pair` | `data-has-picture-action` `>:is([data-picture-row-action],[data-ai-upload])` |
| 343 | `studio/section-view.ts:344` | B | inspector/widgets/ai-pictures.ts:112 renderAiPictures | `row studio pair` | `data-has-ai-upload` `>[data-ai-upload]` |
| 344 | `studio/section-view.ts:354` | B | ../../public/leadgen/dynamic/r6-p14/client/studio.ts:116 fieldEditor | `fold table` | `data-has-account-field` `[data-account-input]` |
| 345 | `studio/section-view.ts:355` | B | ../../public/leadgen/dynamic/r6-p14/client/studio.ts:116 fieldEditor | `fold table` | `data-has-account-field` `[data-account-input]` |
| 346 | `studio/section-view.ts:356` | B | ../../public/leadgen/dynamic/r6-p14/client/studio.ts:116 fieldEditor | `fold table` | `data-has-account-field` `[data-account-input]` |
| 347 | `studio/section-view.ts:357` | B | ../../public/leadgen/dynamic/r6-p14/client/studio.ts:116 fieldEditor | `fold table` | `data-has-account-field` `[data-account-input]` |
| 348 | `studio/section-view.ts:358` | B | ../../public/leadgen/dynamic/r6-p14/client/studio.ts:116 fieldEditor | `fold table` | `data-has-account-field` `[data-account-input]` |
| 349 | `studio/section-view.ts:370` | B | dynamic/l9/inspector-plans.ts:865,982 drawRows and drawDetails | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 350 | `studio/section-view.ts:372` | C | looks-copy/here-panel.ts:55,58 mark · looks-copy/part-panel.ts:594 sync | `row size pixels` | `data-has-here-dot` `[data-here-dot]` |
| 351 | `studio/section-view.ts:376` | B | ui-section-studio.ts:2861 vehicleSourceControlsHtml · inspector/adapter.ts:483 move | `control label` | `data-has-next-asks` `+ [data-vehicle-asks-group]` |
| 352 | `studio/section-view.ts:377` | C | inspector/engine.ts:1423,1442 showField · inspector/widgets/r6/p01.ts:337 options<br>dynamic/l2/choice-look.ts:10 html | `part or section entry / control label` | `data-has-question-options` `[data-insp-control$="/question-label-on-the-page"]:not([hidden]) [data-insp-option]`<br>`data-has-look-label` `[data-l2=look-label]` |
| 353 | `studio/section-view.ts:378` | C | inspector/engine.ts:1423,1442 showField · inspector/widgets/r6/p01.ts:345 toggle | `part or section entry` | `data-has-subtitle-input` `[data-insp-control$="/show-each-answer-s-small-line-under-its-label"]:not([hidden]) input` |
| 354 | `studio/section-view.ts:379` | C | dynamic/l2/choice-look.ts:65 visibility | `row inspector control` | `data-has-phone-cols` `[data-l2=look-phone-cols-field]:not([hidden])` |
| 355 | `studio/section-view.ts:381` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 356 | `studio/section-view.ts:391` | C | looks-copy/here-panel.ts:55,58 mark · looks-copy/part-panel.ts:594 sync | `row size pixels` | `data-has-here-dot` `[data-here-dot]` |
| 357 | `studio/section-view.ts:394` | B | dynamic/l3/text-image.ts:53 count-up markup · inspector/adapter.ts:483 legacyWidget.move | `row inspector control` | `data-has-check-inside` `.lg-check` |
| 358 | `studio/section-view.ts:395` | B | dynamic/l3/text-image.ts:53 count-up markup · inspector/adapter.ts:483 legacyWidget.move | `control widget slot` | `data-has-check-inside` `.lg-check` |
| 359 | `studio/section-view.ts:396` | B | dynamic/l9/inspector-plans.ts:40,43 plansSettingsHtml · ui-section-studio.ts:3537 renderStudioInspector | `row between` | `data-has-nested-check` `>.lg-check>input[type=checkbox]` |
| 360 | `studio/section-view.ts:398` | B | ../../public/leadgen/dynamic/r6-p05/iconlist-editor.ts:170 mount · dynamic/l9/inspector-plans.ts:863 drawRows | `fold table` | `data-has-items-or-plan` `[data-p05-items],[data-plan-key]` |
| 361 | `studio/section-view.ts:398` | B | ../../public/leadgen/dynamic/r6-p05/iconlist-editor.ts:170 mount · dynamic/l9/inspector-plans.ts:863 drawRows | `fold table` | `data-has-items-or-plan` `[data-p05-items],[data-plan-key]` |
| 362 | `studio/section-view.ts:399` | B | ../../public/leadgen/dynamic/r6-p05/iconlist-editor.ts:170 mount · dynamic/l9/inspector-plans.ts:863 drawRows | `fold table` | `data-has-items-or-plan` `[data-p05-items],[data-plan-key]` |
| 363 | `studio/section-view.ts:406` | B | dynamic/l9/inspector-plans.ts:863 drawRows | `fold table` | `data-has-plan-inside` `[data-plan-key]` |
| 364 | `studio/section-view.ts:407` | B | dynamic/l1/studio-vars.ts:491 valueLabel · dynamic/l9/inspector-plans.ts:863 drawRows | `control td` | `data-has-value-inside` `[data-l1-value-button]` |
| 365 | `studio/section-view.ts:410` | C | inspector/layout.ts:769,774,775 studioRows checks disabled input on tidy | `row inspector control` | `data-has-plain-value` `>[data-plain-value]` |
| 366 | `studio/section-view.ts:415` | B | inspector/widgets/r6/m01.ts:21,22,23 widget html | `control div` | `data-has-adjacent-buttons` `>button+button` |
| 367 | `studio/section-view.ts:417` | B | inspector/widgets/r6/p06.ts:93 renderPhraseTable | `fold table` | `data-has-phrase-how` `[data-p06-row-how]` |
| 368 | `studio/section-view.ts:418` | B | inspector/widgets/r6/p06.ts:93 renderPhraseTable | `fold table` | `data-has-phrase-how` `[data-p06-row-how]` |
| 369 | `studio/section-view.ts:419` | B | inspector/widgets/r6/p06.ts:93 renderPhraseTable | `fold table` | `data-has-phrase-how` `[data-p06-row-how]` |
| 370 | `studio/section-view.ts:420` | B | inspector/widgets/r6/p06.ts:93 renderPhraseTable | `fold table` | `data-has-phrase-how` `[data-p06-row-how]` |
| 371 | `studio/section-view.ts:426` | C | dynamic/l1/studio-vars.ts:1203,1207 render checks field value | `row inspector control` | `data-has-variable-span` `[data-l1-span]` |
| 372 | `studio/section-view.ts:429` | B | dynamic/l1/studio-vars.ts:491,557 valueLabel via relabelPickers | `control td, slot or div` | `data-has-value-child` `> [data-l1-value-button]` |
| 373 | `studio/section-view.ts:430` | B | dynamic/l1/studio-vars.ts:491,557 valueLabel via relabelPickers | `control value button parent` | `data-has-value-child` `> [data-l1-value-button]` |
| 374 | `studio/section-view.ts:437` | B | dynamic/l1/studio-vars.ts:388,397 decorate · inspector/adapter.ts:290 scoped target | `control label` | `data-has-variable-target` `>[data-dyn-var-target]` |
| 375 | `studio/section-view.ts:438` | B | dynamic/l1/studio-vars.ts:388,397 decorate · inspector/adapter.ts:290 scoped target | `control label` | `data-has-variable-target` `>[data-dyn-var-target]` |
| 376 | `studio/section-view.ts:443` | C | inspector/layout.ts:473,474 compactRows native details | `row plan key` | `data-has-plan-open` `[data-plan-copy][open]` |
| 377 | `studio/section-view.ts:448` | B | inspector/studio-screen-actions.ts:513 paintOrder | `fold timing list` | `data-has-draggable-item` `>li[draggable]` |
| 378 | `studio/section-view.ts:452` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html | `control form label or legend` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 379 | `studio/section-view.ts:464` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html<br>dynamic/l9/inspector-plans.ts:40,43 plansSettingsHtml · ui-section-studio.ts:3537 renderStudioInspector | `control label / row between` | `data-has-checkbox-child` `>input[type=checkbox]`<br>`data-has-nested-check` `>.lg-check>input[type=checkbox]` |
| 380 | `studio/section-view.ts:466` | B | dynamic/l9/inspector-plans.ts:40,43 plansSettingsHtml · ui-section-studio.ts:3537 renderStudioInspector | `row between` | `data-has-nested-check` `>.lg-check>input[type=checkbox]` |
| 381 | `studio/section-view.ts:467` | B | dynamic/l9/inspector-plans.ts:40,43 plansSettingsHtml · ui-section-studio.ts:3537 renderStudioInspector<br>inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html<br>inspector/render.ts:272 renderFieldBody · inspector/widgets/r6/p13.ts:164 default-on mount | `row between / control label / label / row toggle` | `data-has-nested-check` `>.lg-check>input[type=checkbox]`<br>`data-has-checkbox-child` `>input[type=checkbox]`<br>`data-has-checkbox-child` `>input[type=checkbox]`<br>`data-has-checkbox-inside` `input[type=checkbox]` |
| 382 | `studio/section-view.ts:470` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 383 | `studio/section-view.ts:471` | A | studio/section-view.ts:25,26 sectionTitleField | `row title` | `data-has-bound-toggle` `[data-bound-toggle]` |
| 384 | `studio/section-view.ts:472` | A | studio/section-view.ts:26 sectionTitleField | `control label` | `data-has-bound-child` `>[data-bound-toggle]` |
| 385 | `studio/section-view.ts:473` | A | dynamic/l3/container.ts:881 gap input | `row form group` | `data-has-gap-child` `>#lg-l3-limit-gap` |
| 386 | `studio/section-view.ts:498` | B | dynamic/l4/timing-inspector.ts:31 html · ui-section-studio.ts:18579 buildAddressRow | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 387 | `studio/section-view.ts:499` | B | inspector/render.ts:272 renderFieldBody · ui-section-studio.ts:18075 buildChoiceRow · dynamic/l4/timing-inspector.ts:31 html<br>dynamic/l9/inspector-plans.ts:40 plansSettingsHtml · ui-section-studio.ts:3537 renderStudioInspector | `control label / row between` | `data-has-checkbox-child` `>input[type=checkbox]`<br>`data-has-check-child` `>.lg-check` |
| 388 | `studio/section-view.ts:501` | B | ui-section-studio.ts:3537 renderStudioInspector · inspector/adapter.ts:483 legacyWidget.move | `row toggle` | `data-has-maps-inside` `[data-maps-enabled-toggle]` |
| 389 | `studio/section-view.ts:502` | B | ui-section-studio.ts:3537 renderStudioInspector · inspector/adapter.ts:483 legacyWidget.move | `row toggle` | `data-has-maps-inside` `[data-maps-enabled-toggle]` |
| 390 | `studio/section-view.ts:503` | B | ui-section-studio.ts:3537 renderStudioInspector · inspector/adapter.ts:483 legacyWidget.move | `control widget slot` | `data-has-maps-inside` `[data-maps-enabled-toggle]` |
| 391 | `studio/section-view.ts:504` | B | ui-section-studio.ts:3537 renderStudioInspector · inspector/adapter.ts:483 legacyWidget.move | `row between` | `data-has-maps-inside` `[data-maps-enabled-toggle]` |
| 392 | `studio/section-view.ts:505` | B | ui-section-studio.ts:3537 renderStudioInspector · inspector/adapter.ts:483 legacyWidget.move | `row between` | `data-has-maps-inside` `[data-maps-enabled-toggle]` |
| 393 | `studio/section-view.ts:505` | A | ui-section-studio.ts:3537 label markup | `control label` | `data-has-maps-child` `>[data-maps-enabled-toggle]` |
| 394 | `studio/section-view.ts:506` | B | inspector/layout.ts:479,481 compactRows<br>dynamic/l1/studio-vars.ts:491,557 valueLabel via relabelPickers | `control td, div or label` | `data-has-label-child` `>.form-label`<br>`data-has-value-child` `>[data-l1-value-button]` |
| 395 | `studio/section-view.ts:507` | B | dynamic/l1/studio-vars.ts:491,557 valueLabel via relabelPickers | `control value button parent` | `data-has-value-child` `>[data-l1-value-button]` |
| 396 | `studio/section-view.ts:508` | B | inspector/layout.ts:479,481 compactRows · inspector/render.ts:404 renderControlRow | `control td, div or label` | `data-has-label-child` `>.form-label` |
| 397 | `studio/section-view.ts:509` | C | inspector/layout.ts:324,360 studioShape regroups visible buttons · inspector/widgets/r6/p06.ts:208 first attribute write | `control div or span` | `data-has-pressed-pair` `>button[aria-pressed]+button[aria-pressed]` |
| 398 | `studio/section-view.ts:514` | B | inspector/widgets/list.ts:692 drawBody · inspector/render.ts:404 renderControlRow<br>dynamic/l9/inspector-plans.ts:40 plansSettingsHtml · ui-section-studio.ts:3537 renderStudioInspector | `row between` | `data-has-label-child` `>.form-label`<br>`data-has-input-inside` `input` |
| 399 | `studio/section-view.ts:520` | C | looks-copy/part-panel.ts:341 attachShortcut · inspector/engine.ts:1423,1442 showField | `row [data-look-key]` | `data-has-choices-visible` `[data-part-shortcut=choices]:not([hidden])` |
| 400 | `studio/section-view.ts:521` | C | look-panel/shell.ts:254,295,296,304 drawAlt on unit change | `control switch span` | `data-has-number-child` `>[data-look-control=number]` |
| 401 | `studio/section-view.ts:525` | C | looks-copy/part-panel.ts:632 sync hides controls · look-panel/shell.ts:562 draw | `control [data-look-input]` | `data-has-visible-child` `>:not([hidden])` |
| 402 | `studio/section-view.ts:526` | C | look-panel/shell.ts:254,295,296,304 drawAlt on unit change | `control look input descendant` | `data-has-number-inside` `[data-look-control=number]` |
| 403 | `studio/section-view.ts:527` | C | inspector/widgets/r6/p07.ts:408 populate · inspector/adapter.ts:151 inline alert can follow | `control div` | `data-has-table-last` `>table:last-child` |
| 404 | `studio/section-view.ts:528` | C | inspector/widgets/list.ts:941 drawValues · inspector/widgets/r6/p13.ts:401 nudge mount<br>inspector/layout.ts:324,360 studioShape moves pressed buttons · dynamic/l1/studio-vars.ts:491 valueLabel | `control widget slot` | `data-has-adjacent-buttons` `>button+button`<br>`data-has-special-button` `>button:is([aria-pressed],[data-l1-value-button])` |
| 405 | `studio/section-view.ts:532` | C | dynamic/var-picker.ts:310,325 clear button on value · looks-copy/studio.ts:415 retry<br>dynamic/l1/studio-vars.ts:491,557 valueLabel via relabelPickers | `row/fold button container (incl. div, details, fieldset)` | `data-has-button-child` `>button`<br>`data-has-value-child` `>[data-l1-value-button]` |
| 406 | `studio/section-view.ts:534` | C | inspector/widgets/list.ts:941 drawValues · inspector/widgets/r6/p13.ts:401 nudge mount<br>dynamic/l1/studio-vars.ts:782,784 preview insertion · inspector/adapter.ts:151 alert<br>inspector/layout.ts:324,360 studioShape moves pressed buttons · dynamic/l1/studio-vars.ts:491 valueLabel | `row button container (incl. slot, li, div)` | `data-has-adjacent-buttons` `>button+button`<br>`data-has-other-child` `>:not(button,output)`<br>`data-has-tagged-button` `>button:is([role=tab],[aria-pressed],[data-l1-value-button])` |
| 407 | `studio/section-view.ts:538` | B | look-panel/shell.ts:548,561,600 lookTabs and draw restore desktop | `row key or preset` | `data-has-desktop-child` `>button[data-look-desktop]` |
| 408 | `studio/section-view.ts:551` | C | looks-copy/studio.ts:411,418 timingFailures | `row timing part` | `data-has-timing-alert` `>[data-timing-alert]` |
| 409 | `studio/section-view.ts:553` | C | looks-copy/studio.ts:411,418 timingFailures | `control timing wait` | `data-has-timing-alert` `>[data-timing-alert]` |
| 410 | `studio/section-view.ts:554` | C | looks-copy/studio.ts:411,418 timingFailures<br>looks-copy/studio.ts:559 timing dot | `control timing wait` | `data-has-timing-alert` `>[data-timing-alert]`<br>`data-has-dot-child` `>[data-here-dot]` |
| 411 | `studio/section-view.ts:559` | C | dynamic/l1/studio-vars.ts:504,784 format and preview insertion<br>dynamic/var-picker.ts:303,306 inserted variables after input | `control div` | `data-has-button-last` `>button:last-child`<br>`data-has-input-last` `>input:last-child` |
| 412 | `studio/section-view.ts:561` | C | inspector/layout.ts:104 listBar inserts a span after the select · inspector/widgets/r6/p13.ts:401 buttons | `control slot, div, td or fieldset` | `data-has-select-actions` `>select+button+button` |
| 413 | `studio/section-view.ts:563` | B | inspector/widgets/list.ts:1194 children | `row studio pair` | `data-has-part-name` `>[data-part-name]` |
| 414 | `studio/section-view.ts:570` | B | inspector/studio-screen-actions.ts:499,542 paintOrder | `control widget slot` | `data-has-list-child` `>ol` |
| 415 | `studio/section-view.ts:574` | B | inspector/widgets/r6/p13.ts:397,400,401 nudge mount | `control widget slot` | `data-has-nudge-left` `>button[data-insp-option="← 4 px"]` |
| 416 | `studio/section-view.ts:575` | B | inspector/widgets/r6/p13.ts:397,400,401 nudge mount | `control widget slot` | `data-has-nudge-left` `>button[data-insp-option="← 4 px"]` |
| 417 | `studio/section-view.ts:577` | C | dynamic/l4/timing-inspector.ts:90 checked and native input | `control label` | `data-has-checked-input` `input:checked` |
| 418 | `studio/section-view.ts:581` | B | inspector/widgets/checkout.ts:75 checkoutCompare | `control label` | `data-has-compare-at` `>[data-l9-compare-at]` |
| 419 | `studio/section-view.ts:583` | C | inspector/layout.ts:207,213,394 mirror removes or creates a list on fit · ui-section-studio.ts:3290 choice list | `row inspector control` | `data-has-list-inside` `[data-insp-list],.lg-choice-list` |
| 420 | `studio/section-view.ts:594` | B | inspector/widgets/list.ts:916,930 drawValues | `row list item` | `data-has-paired-rows` `>.studio-pair+.studio-pair` |
| 421 | `studio/section-view.ts:596` | B | inspector/widgets/list.ts:120,924 inputField and drawValues | `row studio pair` | `data-has-only-value-input` `>input:only-of-type[data-insp-values]` |
| 422 | `studio/section-view.ts:600` | B | inspector/widgets/list.ts:120,924 inputField and drawValues | `row studio pair` | `data-has-only-value-input` `>input:only-of-type[data-insp-values]` |
| 423 | `studio/section-view.ts:603` | C | inspector/render.ts:244,247 unit · inspector/engine.ts:1195,1205 availability note | `control number input` | `data-has-next-span` `+span:not([hidden])` |
| 424 | `studio/section-view.ts:604` | B | dynamic/l4/timing-inspector.ts:9 choice · inspector/layout.ts:303 shapeRadios (outer form only) | `control label` | `data-has-radio-child` `>input[type=radio]` |
| 425 | `studio/section-view.ts:605` | C | dynamic/l4/timing-inspector.ts:90 checked | `control label` | `data-has-radio-on` `>input[type=radio]:checked` |
| 426 | `studio/section-view.ts:609` | C | inspector/engine.ts:1660,1708 panel.hidden | `panel root .studio-cell-inspector` | `data-has-entry-visible` `[data-insp-entry]:not([hidden])` |
| 427 | `studio/section-view.ts:621` | B | inspector/widgets/answers-table.ts:186,190,192 paintOnlyThis | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 428 | `studio/section-view.ts:622` | B | inspector/widgets/r6/m02.ts:30,57 html via installPartLook | `control button group` | `data-has-use-child` `>[data-m02-use]` |
| 429 | `studio/section-view.ts:622` | B | inspector/render.ts:299 renderFieldBody · inspector/widgets/r6/m02.ts:59 installPartLook | `control button group` | `data-has-action-pair` `>button[data-insp-action]+button[data-insp-action]` |
| 430 | `studio/section-view.ts:623` | B | inspector/widgets/r6/m02.ts:30,57 html and installPartLook | `control div or span` | `data-has-adjacent-buttons` `>button+button` |
| 431 | `studio/section-view.ts:625` | B | ui-section-studio.ts:18072,18075 buildChoiceRow · studio/workspace.ts:178 compactAnswerRow | `control label` | `data-has-checkbox-child` `>input[type=checkbox]` |
| 432 | `studio/section-view.ts:630` | B | inspector/widgets/r6/p06.ts:572,598 olderOutline | `control widget slot` | `data-has-outline-action` `>[data-p06-outline]` |
| 433 | `studio/section-view.ts:632` | C | inspector/layout.ts:44,81,98,104 listBar · inspector/render.ts:404 label | `row inspector control` | `data-has-labelled-bar` `>.form-label~[data-choice-bar]` |
| 434 | `studio/frame-element.ts:22` | C | studio/frame-element.ts:62,66 frameElementPanel.hidden | `panel root .studio-cell-inspector` | `data-has-frame-visible` `[data-frame-panel]:not([hidden])` |
| 435 | `sections-list-shared.ts:36` | C | sections-list-shared.ts:94,95 native placement selection | `control placement button` | `data-has-checked` `:checked` |
| 436 | `dynamic/l1/studio-vars.ts:532` | B | dynamic/l1/studio-vars.ts:495,500,504 valueLabel | `control choice cell` | `data-has-format-child` `> [data-l1-format-button]` |
| 437 | `dynamic/l1/studio-vars.ts:533` | B | dynamic/l1/studio-vars.ts:495,500,504 valueLabel | `control choice cell` | `data-has-format-child` `> [data-l1-format-button]` |
| 438 | `dynamic/l1/studio-vars.ts:532` | B | dynamic/l1/studio-vars.ts:495,500,504 valueLabel | `control choice cell` | `data-has-format-child` `> [data-l1-format-button]` |
| 439 | `dynamic/l1/studio-vars.ts:533` | B | dynamic/l1/studio-vars.ts:495,500,504 valueLabel | `control choice cell` | `data-has-format-child` `> [data-l1-format-button]` |
| 440 | `dynamic/l1/studio-vars.ts:1319` | C | dynamic/l1/studio-vars.ts:775,782,784 previewField first token | `control inserted variables` | `data-has-later-preview` `~ [data-l1-preview-for]` |
