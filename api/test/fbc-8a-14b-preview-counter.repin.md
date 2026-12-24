# fbc-8a-14b re-pin (R6-INT3, conductor ruling C-10)

The six "matches the entire a1019481 response with …" scenarios are dyn pages: the `dyn_counter` frame
(missing table, missing row, legacy hide_on, invalid placement, invalid sibling setting) or a saved quote
progress counter (progress label enabled). Since W2-D the live dyn page wraps the answer hover rules in
`@media (hover:hover)`, and since R6-INT3 both previews run the live page's dyn-page check, so they wrap
them too. Classic and flag-off pins are not touched.

The test still compares the full a1019481 response. The only allowed difference is that wrap on
`preview.css`, and the test asserts it: exactly 2 wrapped rules, none in the a1019481 css, the css with
the wrap removed equals the a1019481 css, and the whole response with the a1019481 css put back equals the
a1019481 bytes.

Measured on all 12 runs (6 scenarios x variant/section surface): every key except `preview.css` is equal;
each response grows by 44 bytes (2 x `@media (hover:hover){` + `}`); and `diff` on the css (split after
each `}`) shows the same 6 changed lines in all 12:

```
174c174,175
< [data-funnel-design="default-funnel"] .lg-btn.lg-btn-answer:hover{border-color:#1B3A5C;background:var(--lg-answer-bg, #F2F6FA)}
---
> @media (hover:hover){[data-funnel-design="default-funnel"] .lg-btn.lg-btn-answer:hover{border-color:#1B3A5C;background:var(--lg-answer-bg, #F2F6FA)}
> }
222c223,224
< [data-funnel-design="default-funnel"] .lg-card:hover{border-color:#1B3A5C;background:var(--lg-answer-bg, #F2F6FA)}
---
> @media (hover:hover){[data-funnel-design="default-funnel"] .lg-card:hover{border-color:#1B3A5C;background:var(--lg-answer-bg, #F2F6FA)}
> }
```

Byte sizes (a1019481 / now): section 89086 / 89130 (progress label enabled 90331 / 90375);
variant 92705 / 92749 (progress label enabled 93120 / 93164).

## A1 (FULL-FB, P15 adjacent defect A1)

The Studio canvas (section surface, `frame_context`) now draws the same `#lg-dyn-theme` sheet a visitor's dynamic
page loads (`serve.ts dynamicPageCss`: dyn theme vars and group rules, the dyn answer-page rules, frame dyn css,
the dimmed-Continue rule and the timer bar), appended after the chrome css, so the editor shows the saved theme's
toast, motion, button corners, Stays for and link colour. It is the second allowed difference, on the section
surface only: the test cuts `preview.css` at the first `:root{--lg-dyn-`, asserts the cut part ends with
`DYN_DIMMED_BUTTON_CSS` and that the a1019481 css has no such block, then applies the W2-D check to the part before
it. The variant surface is unchanged (asserted: no `:root{--lg-dyn-` block). Classic and flag-off pins are not
touched (a classic page is not a dyn page, so it gets no sheet).

## B5 (S0's yes of 24 December, REQUESTS row on test/fbc-8a-14b-preview-counter.test.ts:148)

The variant preview now draws the same `#lg-dyn-theme` sheet as the section surface (the A1 rule above), because it is
meant to show what the visitor of that version gets. The test asks both surfaces the same two questions; every line after
them is unchanged. `dyn-look-b5-apply-undo.test.ts` compares the sheet with the visitor page's, letter for letter, and
shows that a version on the older engine has none.

Measured on all 12 runs: every key except `preview.css` is equal, and the variant surface grows by exactly what the section
surface grows by: 44 bytes (the W2-D wrap) plus the sheet.

| Scenario | Sheet | Variant, a1019481 / now | Section, a1019481 / now |
|---|---|---|---|
| missing table, missing row, invalid placement, invalid sibling setting | 5370 | 92705 / 98178 | 89086 / 94559 |
| legacy hide_on | 5586 | 92705 / 98397 | 89086 / 94778 |
| progress label enabled | 5586 | 93120 / 98812 | 90331 / 96023 |

(Whole responses in characters; line ends and quotes inside the sheet count twice there, as JSON writes them.)
