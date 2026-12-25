# T15.1: the test kit proves the same as the old set-up

Runs of 25 and 26 December 2026. Test kit: commit c0e1b4e76. The copy of the test: commit 875ae93c1 (not to be merged).
Old file: `api/test/dyn-t11-skipped-reaches-nobody.test.ts`. Copy: the same name with `-kit`.

| File | What it is |
|---|---|
| `old-against-copy.diff` | The whole old test file against the whole copy. Only the opening differs; every line from `const VALUES` on is unchanged, so each `it` name and each `expect` line too. |
| `runs/unchanged-old.txt` | Old file, product unchanged: 30 of 30. |
| `runs/unchanged-copy1.*.txt`, `copy2`, `copy3` | Copy, product unchanged, three times in a row: 30 of 30 each. |
| `changes/a.diff`, `b.diff`, `c.diff` | What was changed in the product on purpose: (a) the clearing at Skip and the focus guard out, (b) only the guard out, (c) typed answers told at every key. |
| `runs/a-old.txt`, `runs/a-copy.*.txt` | (a): 27 red in both. |
| `runs/b-old.txt`, `runs/b-copy.*.txt` | (b): 6 red in both. |
| `runs/c-old.txt`, `runs/c-copy.*.txt` | (c): 3 red in both. |
| `partner-requests.txt` | Old and copy side by side: the red cases with their failing `expect` line, and whether the same requests reached the partners (ids and page address set aside). |

How to read them:
- Each run of the copy is in three pieces of 10 cases, `email`, `text` and `number`; vitest therefore counts the other 20 as skipped.
- The run files are vitest's own output with its colour codes. Two things are changed in them: the home folder and the Windows user folder are written as `~`; and the half-typed made-up address that ends in "example.co" is written "example(.)co" (6 places), because the check for real addresses stops at it.
- The old file doesn't use the kit. `unchanged-old` and `a-old` ran before the kit's last repairs, on the same product code.
- All addresses, partners and answers are made up.

Made afterwards from what was kept, without a new test run:
- The three product changes were not saved as diffs at the time. They were written again by the same script that made them for the runs.
- `partner-requests.txt` was written again by the same comparison from the saved results.

Not here, because it was not kept:
- The diff of the generated page scripts (`packs.generated.ts`) of (a), (b) and (c). `npm run build:leadgen-runtime` makes them from the changes above.
