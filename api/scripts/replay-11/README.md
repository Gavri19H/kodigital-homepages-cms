# Replay harness for ticket #11 (old code vs new code, same visitors, same partner replies)

Everything runs on this computer. Row files (`/Users/tal/work/kodigital/cms-fixes/replay-11/rows/`) and all outputs
(`/Users/tal/work/kodigital/cms-fixes/replay-11/out/`) stay outside the repo. Ports: old 8811 (second old copy 8911),
new 8711, fake partner 8792. Never use 8788.

## The three real runs (one command each; about 3 minutes each)

Run from `/Users/tal/work/kodigital/wt-11/api`. `OUT=/Users/tal/work/kodigital/cms-fixes/replay-11/out`.

```bash
cd /Users/tal/work/kodigital/wt-11/api
OUT=/Users/tal/work/kodigital/cms-fixes/replay-11/out
# 1. OLD: base code, database built from all base migrations + the live rows
npx tsx scripts/replay-11/run.ts --name old --code /Users/tal/work/kodigital/wt-11-base/api --port 8811 --db $OUT/db-old --out $OUT/runs --load
# 2. NEW: this branch; rows loaded under the base schema first, then 0097 applied on top (like the release)
npx tsx scripts/replay-11/run.ts --name new --code /Users/tal/work/kodigital/wt-11/api --port 8711 --db $OUT/db-new --out $OUT/runs --load --base-code /Users/tal/work/kodigital/wt-11-base/api
# 3. ROLLBACK: base code on a copy of the freshly migrated new database (kept as db-new-pristine by step 2)
npx tsx scripts/replay-11/run.ts --name rollback --code /Users/tal/work/kodigital/wt-11-base/api --port 8811 --db $OUT/db-rollback --out $OUT/runs --copy-from $OUT/db-new-pristine
```

Compare (exit code 1 on any failure; add `--diffs` to print every difference):

```bash
npx tsx scripts/replay-11/compare.ts --a $OUT/runs/old --b $OUT/runs/new
npx tsx scripts/replay-11/compare.ts --a $OUT/runs/old --b $OUT/runs/rollback --rollback   # also lists the record differences
```

Planted failure (R4): load the new side again with one local change, then compare only the paths that show cards.
The brief for the harness proof used the old code; with the real new code use the share column of 0097:

```bash
npx tsx scripts/replay-11/run.ts --name planted --code /Users/tal/work/kodigital/wt-11/api --port 8711 --db $OUT/db-planted --out $OUT/runs --load --base-code /Users/tal/work/kodigital/wt-11-base/api --only home-normal,home-click-back-again --sql "UPDATE leadgen_auction_bucket_shares SET show_at_most = 1 WHERE bucket_id IN (SELECT id FROM leadgen_auction_buckets WHERE auction_id = 1)"
npx tsx scripts/replay-11/compare.ts --a $OUT/runs/old --b $OUT/runs/planted --only home-normal,home-click-back-again   # must FAIL on cards HTML
```
(old-vs-old proof: `--sql "UPDATE leadgen_auctions SET banner_slots_count = 1, max_total_carriers = 1 WHERE id = 1"`.)

## Files

- `load.ts` build a database from migrations + the live rows, point every offer at the fake partner, add the made-up "no Bucket match" auction.
- `fake-partner.ts` serves the logged partner replies per offer in id order; modes normal / timeout / empty per path.
- `worker.mjs` starts the worker like `wrangler dev` and captures the analytics events locally (nothing leaves the computer).
- `drive.ts` walks every path in `paths.json` (page, attempt, auction, click, funnel again) and saves what happened.
- `compare.ts` normalises ids, times and durations, then compares; prints the table.
- `run.ts` runs one side end to end and stops everything it started.
- `paths.json` the paths (answers and names only; no live row data).
