Redraw predates the slowdown. Release, live and parent all refresh **123 Email Input fields** per normal colour commit, with lower measured cost on live.

Under `api/src/admin/leadgen`, Studio calls `looks-copy/here-panel.ts:65–74` → `look-panel/shell.ts:40` per role. Unqualified lines below are shell.ts.

| Path | release d4cf41d50 | live a79bca325 | parent dd9b1fa58 |
|---|---|---|---|
| looks-copy/studio.ts → hereTabs | 833–844 | 253–267 | 352–358 |
| look-panel/panel.ts → lookTabs | 183 | 173 | 178 |
| colour, list/toggle, number, switch, group change → done | 233–241,253,266,306,329–331 | 203–207,219,232,268,291 | 224–228,240,253,289,312 |
| stock field → context callback → set | 366→404→102 | 328→366→84 | 349→387→102 |
| helper list/chips → context callback | 381,394–396 | 343,356–358 | 364,377–379 |
| built-in / seconds → set | 574,582 | 514 | 546 |
| chip → set per pick, Reset per held key | 341→522,606 | 303→467,536 | 324→494,571 |
| **redraw** from shadow set, set, blur, released | 116,136,160,179 | 98,115,139,155 | 116,133,157,173 |
| hold → release timer, redraw → refreshers | 207–208→198,143–147 | 183–184→174,122–126 | 201–202→192,140–144 |
| tab, preset, field registration | 485,537,607 | 447,482,537 | 468,509,572 |
| draw → empty → clear, render → field | 566→568→66,586→366 | 506→508→60,519→328 | 538→540→66,551→349 |
| desktop, initial draw (direct) | 603,609 | 533,539 | 568,574 |

**Calls, all three.** Hex + Tab (1), its single-key Reset (2) and Email border width each normally run one set. While held, redraw runs twice (set queues, release flushes), otherwise once. Either way **one pass**. Multiple sets coalesce only while held. Editing, drag or detachment may defer to blur or cancel. Readback can queue too (615/545/580). Moved rows inherit hold (part-panel.ts:991–992/absent/369–370). Reset can separately remount all fields (studio.ts release 236,896–897, parent 179,373–374). Choice height (3) uses inspector/engine.ts:2652–2674/2212–2221/2397–2406, zero direct redraws under answer_text (studio.ts:692–728). Actual call/reload counts are unlogged.

**Scope.** Since `cb4d8c4ed1` (shell.ts:62,247, `git log -S'refreshers.push(draw)'`), one array refreshes summaries, multi-key presets and fields across tabs. Rivals and shared minima can change together. No visibility filter. `0165f68305` added deferral. Running lookPanelRole(rowsFor → rowFor) on each revision and excluding paired chip keys (plan-route.ts:251/221/237, shell.ts:547/489/519) gives 123 fields per tested role, including hidden/detached rows. Email adds six tab and seven model preset callbacks, five presets sharing fields.

**211-trace SMALL 1/1.** HAS TRIGGERS at 1.5 s shows released → redraw on live (6995–7001). Span removal events rose from 308 to 7,123. Release also shows 5,756 span and 2,010 button insertion events (6686–6693). These are :has invalidations with overlapping style rounds (zz-trace-why.test.ts:1113–1127). Plain 5 s gap/sum rose from 98.1/153.9 to 691.8/1542.7 ms. 204 LIVE used the old control. `f4e319e32` added listBar. Its isolated cost remains unknown.

**R · release.** Compare per mount the full key/device, role, scope, labelled control tree (choices, ranges, units, colour roles), local and inherited values including phone fallback, held keys, minimum and note. Input/change invalidates even without set. Recompute chip matches. Stock kinds use field (kinds/index.ts:93–101). Hooks bypass reuse.

* Other reads include host/document, Studio mode, draft, twin, presets, originals/notes and fixed English vocabulary. Construction checks parent/children, assigned hex/selection and ARIA presence (41–79,219–232,566–597). Answer chips check height eligibility and original numbers (507–508). No locale or geometry lookup in draw.
* Rebuild `place.align`, `motion.in.type`, `motion.loop.effect` where present (**3/123 Email, 1/123 Choice answer_text**), plus Text’s text.size/weight/font/line_height and size.min_height/max_width. Legacy buttons, numbers, labels, units, source, pending choice, Reset/dot and desktop state feed these (part-panel.ts:365–719).
* Still live are partial hex, focus and dots (here-panel.ts:34–79), original pixels, mapped options, chip titles, pressed/disabled and height (part-panel.ts:319–335,792–872,995–999), sources, pending/saved edits and errors (studio.ts:170–237,738–872,896–907,950–972), palette, oldColours, inherited role, code, option labels, disabled, fonts, widths, visibility and fit (inspector/layout.ts:31–101,472–534,624–695,970–1014, own-colours.ts:56–201).
* Risks include lost caret, drafts or open lists, stale listener captures after Reset/undo/role changes, and stale colour or fit after theme/width changes. New plans recreate listeners.

**B** prepares buttons, captions, pressed/disabled state and handlers detached. Replace children once on count change, insert a new bar once, then check overflow. Same-count updates stay in place. Offers share this helper.

Compare independent BASE labels with `SNAP_COMPARE=a,b` before variants. Browser equality and speed remain unverified.
