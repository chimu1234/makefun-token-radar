[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/chimu1234/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/chimu1234/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — which protocol's token would be worth the most?

A token-launch radar for make.fun's "Build the best token launch radar" bounty. It reads a sealed snapshot of every protocol DefiLlama tracks, ranks the ones that record no token yet by what their launch would be worth, and hands in a web dashboard with the board, a detail view for every protocol, a filter, and the steps to farm each one.

Bounty: https://make.fun/bounty/token-radar-01 — $1,325 total, 10 places, 1st $1,000. Entry fee $0.
Deadline: **2026-12-14 18:00 Beijing**.

## The model (radar-3)

The implied value follows only from the snapshot's own figures — never from a hardcoded list of names. The size curve and the token odds are fitted on the protocols that already trade:

```
implied = 10^(2.81 + 0.55 × log10 TVL) × odds × (1 + growth × 0.50) × maturity × chains
odds = logistic(TVL, age, chains), blended 50/50 with the 0.272 long-run token rate
P25–P75 = implied × 0.32 to implied × 3.96
```

- **Size curve** — a log-log fit on the 144 live protocols: bigger books earn more, at a falling multiple.
- **Token odds** — the logistic odds a protocol ever launches, pulled 50/50 toward the long-run rate old protocols actually reach.
- **Growth** — the 7-day TVL change, clamped to −60%…+120%.
- **Maturity** — 0.60 + up to 0.40 for up to 3 years running with no token.
- **Chains** — +3% per extra chain, up to 4.

Out-of-sample (70/30, seed 42): the size curve misses by ×1.19, 38% of live values fall in the P25–P75 band, token-odds Brier 0.1565, AUC 0.6966. The odds model is the weaker part — AUC 0.70, below the top entries' 0.80–0.84 — and the range is wide because the curve's residual spread is about 10×.

The board covers all 40 watchlist protocols plus every rankable pre-token protocol below the $50M floor — 226 rows — and sets the 24 biggest live-token protocols aside with the market's own values, never mixed into the ranking. The dashboard's model sandbox re-runs the formula live, so any reader can check the numbers.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Reads `/input/snapshot.json` by default and writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory only — never back into the repository. Node 22.18 or later, standard library only, no network.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
