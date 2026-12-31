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
