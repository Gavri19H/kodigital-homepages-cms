# Checks over every row of the editor's catalogue

## Check 4: shown = stored = visitor's page (`shown-saved-page.cjs`)
`node api/scripts/looks-checks/shown-saved-page.cjs <version folder> ["Button,Title"] [3/8] [--width=390] [--rows=text in the id]`; without the list every row, without a width 390 and 1280.
Steps: a named value, Reset, an exact value with Enter, emptied; the first number row of each kind also without Enter ("left"). Each is saved and read again in the editor, in SQLite and on the page.
More: `--out=file` (one line per finished row; the same command goes on after it), `--until=minutes`, `--slow=3` (the page's processor), `k/16 --count` (the shares, no browser), `--join=folder` (all result files as one count).
The version may be older than this copy: editor, server and page come from its folder, the program and the test helpers from here. A dead browser is opened again and the row tried once more; then the row is `LOST`.
Output: `WRONG` with part, setting, width, step, shown, stored, page; `NOT CHECKABLE` with the reason; then `COUNT` and `TIME`. Exit 0 right, 1 wrong, 2 rows lost or nothing checked, 3 rows left.
A line "page" under NOT CHECKABLE: shown and stored are right, but the sample part draws nothing that depends on the row; `COUNT` gives these rows as `nothing drawn`, not as right.
Canvas and page are read at the same width (at 1280 the check presses the canvas's Desktop), so a size that changes must be equal in both, without a tolerance.
The check's own proof: `node api/scripts/looks-checks/planted.cjs <version folder>`; nine planted faults, one line each, `HOLDS` = red with the plant and green without.

## Check 5: a second step left open (`unfinished-step.cjs`)
`node api/scripts/looks-checks/unfinished-step.cjs <version folder> [parts,with,commas] [k/n] [--width=390] [--rows=text in the id]`; without parts every row, at 390 and 1280.
Every menu, picker, palette and window in a row is opened, half used, and left by Escape, a click beside and another row; then Save. After that each one is left open while Save is pressed.
`WRONG`: Save changed the value, was refused because of the step, or the row shows the half step under "Saved.". `NOT CHECKABLE` with `row` counts as a row; with a step's name only that step or way wasn't checked.
Exit code: 0 all right, 1 something wrong, 2 nothing checked. On a Mac a list's own menu doesn't hear Escape from a test, so there the cursor is taken off it instead.
