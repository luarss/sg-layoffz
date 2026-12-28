# IMPOSSIBLE.md

Checks from an ambitious run that could not pass honestly. Each entry records what was asked, why it would have had to be faked, and what would unblock it.

## 2026-12-07: validate.ts rejects headcounts not found in cached source text (issue #30, Step 0)

**Diagnosis: missing-check.** The pipeline does not cache source text anywhere, so the check has no input to run against.

- Scrapers keep a 300–500 character `snippet` in memory (`scripts/scrape-common.ts`, `scripts/scrape-sources.ts`, `scripts/search.ts`). `data/review-queue.csv` does not persist that column. `scripts/review.ts` strips it again on promotion.
- `layoffs.csv` `notes` is LLM-written prose. It is not a verbatim quote. The `[gn:…]` tag is a truncated, normalised headline. Matching a headcount against either would be grounding the model in its own output.
- If the check ran as a hard error, it would have to fail all 195 confirmed SG headcounts. It could only pass by exempting all of them. Either way it would be fake.

**What shipped instead (honest subset):**
- `data/source-quotes.csv` (`source_link,quote`) is the cache.
- `ungrounded-headcount` is an advisory warning. It fires when a confirmed row's `jobs_cut_sg` does not appear in a cached quote for its normalised URL.
- The `validate` summary prints coverage, `headcount grounding: X of Y confirmed SG headcounts have cached source text`. The gap stays visible instead of reading as a pass.

**To unblock the full check:**
1. Fill `data/source-quotes.csv` with verbatim quotes. The `jobs_cut_sg` backfill in #30 is the natural producer.
2. ~~Have the scrape/triage path write the snippet for every accepted row with a headcount into the cache, and add the file to the Scheduled Scrape auto-commit `file_pattern`.~~ Done 2026-12-07: `ingestCandidates` caches each new candidate's verbatim headline + snippet when it contains a number. layoffsg.com candidates are excluded because their text is a third-party summary.
3. ~~Once coverage is near 100%, promote `ungrounded-headcount` to a hard error. Also add a "confirmed headcount with no cached text" warning for new rows only, so the baseline gate stops new ungrounded rows from landing.~~ Done 2026-12-28 (issue #54): coverage is 132 of 132. `ungrounded-headcount` is a hard error. `uncached-headcount` warns when a confirmed row has a Singapore headcount and no cached quote; the triage guard holds such a candidate back and `--baseline` blocks it. Grounding also accepts a count that the source spells as a word (two to twenty, and the tens).

**Status: resolved.** The check now runs as first asked.
