# Check 4 on GitHub: 16 shares
One share (K = 1 to 16; from the root of the copy that holds the checks; VERSION = folder of the version to check, this copy or an older one):
`node api/scripts/looks-checks/shown-saved-page.cjs "$VERSION" $K/16 --out="$OUT/check4-$K-of-16.tsv" --until=33`

- Exit: 0 all right; 1 something wrong; 2 rows lost to a dead browser, or nothing checked; 3 ended by --until, `LEFT` names the rows that are left. Only 0 is green; rows that can't be checked, or draw nothing, don't change it and stand in COUNT.
- An emptied row whose box goes away because it goes back to "Not set" is right; if it shows anything else then, it is WRONG.
- Release 2 at d2e62ad12a is not green: Button Size at 390 is WRONG at exact and left (13 px stored, 52 px drawn), a fault of the page. The share that holds it ends with exit 1 until the page is repaired.
- Going on: the same command with the same file does only what is left, and tries lost rows again. A file of another version, program or share is refused, so files written before this commit are not gone on with.
- Without a browser: `... "$VERSION" 1/16 --count` shows the shares and that each row stands in exactly one.
- Time: 1931 rows open (live: 1924), so 121 rows at 2 widths a share: 30 min at 7.5 s each on a Mac. With the processor slowed 3 times the row Button Label took 25 s: at that speed a share needs about 100 min, so 3 to 4 starts, or 64 shares (K/64). A row whose first number draws nothing gets a second one, at exact and at left: Button Size took 112 s at 390 on a Mac. Job limit: timeout-minutes 40 (33, at most 1 more for the row in work, installation).

What the machine needs besides api's packages (`npm ci` in api) and the browser:
- Node 22.13 or newer (node:sqlite without a switch); deploy.yml has 22.23.4, proved here with 24.12.0 only.
- Browser and its system libraries and fonts: `npx playwright install --with-deps chromium` in api.
- git, and both folders as git checkouts (depth 1 is enough): the file's first line holds the version's commit.
- Files of this copy: api/scripts, api/test (helpers, fixtures, cloudflare-workers-shim.ts, github-limits.ts), api/src. Of the version's folder: api/src and api/migrations.
- An older version needs api/node_modules of its own: `npm ci` there, or a link to this copy's when package-lock.json is the same.
- Environment: no variable, no secret, no outside address. One Chromium per share; one share per machine.

Result files: tab-separated, line 1 = version, program, widths, share; line 2 = names (part, setting, width, step, verdict, shown, stored, page, reason); then one line per row and width, written when the row is done. Several steps stand in one column, divided by ` // `. Verdict: RIGHT, WRONG, NOTHING DRAWN, NOT CHECKABLE, LOST. If a row stands twice, the last line counts. Upload the file with `if: always()`.

Joining: all 16 files into one folder (subfolders are fine), then
`node api/scripts/looks-checks/shown-saved-page.cjs "$VERSION" --join="$FOLDER" --out=check4.tsv`
It prints the wrong and lost rows, one count, and every row that no file holds. Same exit codes: green only when all rows are there and right.

Known false reds:
- Text, "Highlight words" (`part-text/.../btns-1`), steps named and exact: "the edit is lost" is false there. Its lists only prepare the button "Highlight selected words", so Save rightly has nothing to send.

# Check 5 on GitHub: 96 shares
`node api/scripts/looks-checks/unfinished-step.cjs "$VERSION" $K/96 --out="$OUT/check5-$K-of-96.tsv" --until=33`
Machine, result files, going on, `--count`, joining (`unfinished-step.cjs "$VERSION" --join="$FOLDER" --out=check5.tsv`) and exit codes are those of check 4 above. Files of check 4 and check 5 go into folders of their own: a join refuses the other's.

Run these three first, as the Linux trial; check 5 has never run on Linux. Each with `--width=390`, and each must end with exit 0:
1. A plain list: `--rows=part-button/action/on-tap`
2. A window: `--rows=part-button/content/label`
3. A palette: `--rows=part-button/style/disabled-fill`

- What the first one shows: whether Escape closes a list there. Off the Mac no arrow is pressed in an open list, because closing it keeps the arrowed choice. That was read in Chromium's source and planted with a made-up list, not seen on Linux. If "Escape doesn't close it" comes for a list, look at the check before the product.
- Time per row and width on this Mac under load: Label about 29 s, Disabled fill about 88 s, 14 s on average.
- Shares: 1931 open rows at 2 widths are 3862 x 14 s = 15 hours on a Mac, so 32 shares of 28 min. At a third of that speed it is 45 hours: 96 shares of 28 min, or 32 shares started 3 times. Take the trial's times against the ones above before choosing. The minutes that `--count` prints are check 4's (7.5 s a row), about half of check 5's.

Known limits:
- One thing may take 15 s and one row 6 min; a row that needs longer is LOST. A fault found before a row is lost stands in its LOST line as "WRONG before that"; the exit code stays 2. Disabled fill at a third of the speed is about 4.5 min.
- On a Mac a list's and a colour picker's Escape is not tried; a line says so for each. Only a run on Linux proves it.
- A row that stayed empty, or with a step that doesn't open, is not right: it stands in COUNT under NOT CHECKABLE by that reason, and doesn't turn a share red. Read these two numbers.
- A window that covers the page can't be left by a click beside or by another row, and one that covers Save can't be left open; a line says so for each, and COUNT gives the rows of the second kind as "left open not tried".
- The visitor's page is not asked; that is check 4.
