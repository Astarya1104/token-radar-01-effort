# Token Radar — where a week of farm effort is worth most

A pre-token DeFi radar over make.fun's `token-radar-01` snapshot. It does not just rank protocols by an
implied value; it ranks the reader's actual question — **which protocol deserves a week of farm effort,
and why this one and not the one below it** — and it publishes the uncertainty behind every number.

## What it produces

`node --experimental-strip-types main.ts --input <snapshot.json>` writes, under `MAKEFUN_OUTPUT_DIR`
(default `out`):

| file | what it is |
| --- | --- |
| `board.json` | the board: every included row with its value rank, its interval, its effort rank, its comparables and its farm plan |
| `data.js` | the whole dataset in one `window.RADAR` script, so the dashboard renders with no fetch and no network |
| `dashboard/` | the six source files (`index.html`, `app.css`, `app.js`, `board.js`, `model.js`, `method.js`) that render from `data.js` |
| `dossier.json` | the vendor-format dossier the gate reads |
| `screenshots/` | the three PNGs (board, detail, method) |

## The two claims, and how they differ

1. **Value rank** — a ridge regression on the snapshot's own comparables: `log(market cap)` from `log TVL`,
   `log age`, the seven-day change, `log chain count` and category indicators, its penalty chosen by
   five-fold cross-validation. Its honest score is the out-of-fold rank correlation with a bootstrap
   interval; the in-sample figure is printed only because it is labelled in-sample. Every row carries a
   **low** and a **high** implied value from the fit's own residual spread, so the board says *between
   $40M and $310M* rather than *$118M*.
2. **Effort rank** — the same reward potential (implied value × the odds a token arrives) divided by a
   cost proxy derived from the snapshot: the protocol's own chain count, its category, the plan's step
   count and whether it must bridge. Two protocols with the same implied value but very different effort
   are not the same recommendation, and the board separates them.

## Run order

```sh
# 1. build the board, the data and the dashboard copy
node --experimental-strip-types main.ts --input <snapshot.json>

# 2. render the three screenshots from the built dashboard (needs playwright once: npm i)
node --experimental-strip-types shots.ts --out out

# 3. re-run the build so the dossier picks the screenshots up
node --experimental-strip-types main.ts --input <snapshot.json>

# 4. check the real files against the snapshot
node --experimental-strip-types verify.ts --out out --input <snapshot.json>
```

`verify.ts` reads only the files a run wrote and the snapshot: it checks the row count, that the ranks are
1..n, that no protocol holding a token reached the board, that the watchlist is covered, that the page's
own source makes no network call, that the dossier and screenshots are inside their caps, and that two runs
are byte-identical.

## What this radar cannot know

Printed on the page itself, in the "What this cannot know" view:

- the snapshot is **one day**; it cannot see a protocol's direction, only its level;
- it cannot see a **team's intent** — a high score is not a promise of a token, and the odds are a stated
  rule, not a fitted one;
- a high score is **not a recommendation to deposit**; the plans name what a week costs and what can be
  withdrawn, and the reader decides.

## Licence

MIT. See `LICENSE`.

## Live status

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Astarya1104/token-radar-01-effort/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Astarya1104/token-radar-01-effort/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
